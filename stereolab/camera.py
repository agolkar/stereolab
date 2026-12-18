"""Cattura delle due camere IMX219 con GStreamer (nvarguscamerasrc).

Le due camere stanno nella stessa pipeline, quindi i loro timestamp usano lo stesso orologio e si
possono confrontare. I sensori non hanno sincronizzazione hardware: ogni fotogramma sinistro viene
accoppiato al fotogramma destro piu' vicino nel tempo e la differenza viene riportata.
"""
import collections
import random
import threading
import time

import numpy as np

try:
    import gi

    gi.require_version("Gst", "1.0")
    gi.require_version("GstApp", "1.0")
    from gi.repository import Gst, GstApp  # noqa: E402,F401

    Gst.init(None)
except Exception as _exc:       # senza GStreamer resta la sola modalita' di prova con immagini registrate
    Gst, _GST_ERR = None, _exc


class StereoCamera:
    def __init__(self, width=820, height=616, left_id=0, right_id=1,
                 sensor_mode=3, sensor_w=1640, sensor_h=1232, fps=30, replay=None):
        self.replay = replay          # coppia di file (sinistra, destra) da ripetere al posto delle camere: per prove
        self.w, self.h = width, height
        self.left_id, self.right_id = left_id, right_id
        self.sensor_mode, self.sensor_w, self.sensor_h, self.fps = sensor_mode, sensor_w, sensor_h, fps
        self.max_dt = 0.5 * 1000.0 / fps + 1.0          # ms: oltre mezza cadenza non e' una coppia
        self.running = False
        self.dt_hist = collections.deque(maxlen=90)     # ms, sinistra meno destra
        self._cv = threading.Condition()
        self._q = [collections.deque(maxlen=4), collections.deque(maxlen=4)]
        self._last_pts = -1.0
        self._pipeline = None
        self._threads = []
        self._stop = threading.Event()
        self.manual = None            # None: esposizione automatica; altrimenti (tempo di posa in ms, guadagno)

    def _branch(self, idx, sensor_id):
        return (
            f"nvarguscamerasrc name=src{idx} sensor-id={sensor_id} sensor-mode={self.sensor_mode} ! "
            f"video/x-raw(memory:NVMM),width={self.sensor_w},height={self.sensor_h},framerate={self.fps}/1 ! "
            f"nvvidconv ! video/x-raw,width={self.w},height={self.h},format=BGRx ! "
            f"appsink name=s{idx} max-buffers=2 drop=true sync=false emit-signals=false"
        )

    def _replay_loop(self, stop):
        import cv2
        left, right = (cv2.resize(cv2.imread(p), (self.w, self.h)) for p in self.replay)
        t, lag = 0.0, random.uniform(0.5, 16.0)           # come le camere vere: ritardo fissato a ogni accensione
        while not stop.is_set():
            with self._cv:
                self._q[0].append((t, left))
                self._q[1].append((t + lag, right))
                self._cv.notify_all()
            t += 1000.0 / 15
            time.sleep(1.0 / 15)

    def start(self):
        if self.running:
            return
        if self.replay:
            with self._cv:
                for q in self._q:
                    q.clear()
                self._last_pts = -1.0
                self.dt_hist.clear()
            self._stop = threading.Event()
            self._threads = [threading.Thread(target=self._replay_loop, args=(self._stop,), daemon=True, name="replay")]
            self._threads[0].start()
            self.running = True
            return
        if Gst is None:
            raise RuntimeError(f"GStreamer non disponibile ({_GST_ERR})")
        desc = self._branch(0, self.left_id) + " " + self._branch(1, self.right_id)
        self._pipeline = Gst.parse_launch(desc)
        sinks = [self._pipeline.get_by_name("s0"), self._pipeline.get_by_name("s1")]
        with self._cv:
            for q in self._q:
                q.clear()
            self._last_pts = -1.0
            self.dt_hist.clear()
        self._stop = threading.Event()
        self._pipeline.set_state(Gst.State.PLAYING)
        self._threads = [
            threading.Thread(target=self._pull, args=(i, sinks[i], self._stop), daemon=True, name=f"cam{i}")
            for i in (0, 1)
        ]
        for t in self._threads:
            t.start()
        self.running = True
        if self.manual is not None:
            self._apply_exposure()

    def _apply_exposure(self):
        """Applica l'esposizione alle due camere, a pipeline accesa."""
        if self._pipeline is None:
            return
        for name in ("src0", "src1"):
            src = self._pipeline.get_by_name(name)
            if src is None:
                continue
            if self.manual is None:
                src.set_property("exposuretimerange", "13000 683709000")
                src.set_property("gainrange", "1 10.625")
                src.set_property("ispdigitalgainrange", "1 256")
            else:
                t_ns = int(self.manual[0] * 1e6)
                gain = self.manual[1]
                src.set_property("ispdigitalgainrange", "1 1")
                src.set_property("gainrange", f"{gain:.3f} {gain:.3f}")
                src.set_property("exposuretimerange", f"{t_ns} {t_ns}")

    def set_manual(self, t_ms, gain):
        """Stesso tempo di posa e stesso guadagno per le due camere, senza correzioni automatiche."""
        self.manual = (float(min(33.0, max(0.05, t_ms))), float(min(10.6, max(1.0, gain))))
        self._apply_exposure()

    def set_auto(self):
        self.manual = None
        self._apply_exposure()

    def stop(self):
        if not self.running:
            return
        self._stop.set()
        for t in self._threads:
            t.join(timeout=2.0)
        if self._pipeline is not None:
            self._pipeline.set_state(Gst.State.NULL)
        self._pipeline = None
        self.running = False
        with self._cv:
            self._cv.notify_all()

    def swap(self):
        """Scambia sinistra e destra (se i due cavi sono invertiti)."""
        was = self.running
        self.stop()
        self.left_id, self.right_id = self.right_id, self.left_id
        if was:
            self.start()

    def bus_error(self):
        if self._pipeline is None:
            return None
        msg = self._pipeline.get_bus().pop_filtered(Gst.MessageType.ERROR)
        if msg is None:
            return None
        err, debug = msg.parse_error()
        return (err.message if err else "errore GStreamer") + (f" ({debug})" if debug else "")

    def _pull(self, i, sink, stop):
        w, h = self.w, self.h
        while not stop.is_set():
            sample = sink.try_pull_sample(300 * Gst.MSECOND)
            if sample is None:
                continue
            buf = sample.get_buffer()
            ok, info = buf.map(Gst.MapFlags.READ)
            if not ok:
                continue
            try:
                stride = info.size // h
                a = np.frombuffer(info.data, np.uint8, count=stride * h).reshape(h, stride)
                frame = np.ascontiguousarray(a[:, : w * 4].reshape(h, w, 4)[:, :, :3])
            finally:
                buf.unmap(info)
            pts = buf.pts if buf.pts != Gst.CLOCK_TIME_NONE else int(time.monotonic() * 1e9)
            with self._cv:
                self._q[i].append((pts / 1e6, frame))
                self._cv.notify_all()

    def get_pair(self, timeout=1.0):
        """Restituisce (sinistra, destra, dt_ms) per la coppia piu' recente non ancora consegnata."""
        deadline = time.monotonic() + timeout
        with self._cv:
            while True:
                best = None
                for pl, fl in self._q[0]:
                    for pr, fr in self._q[1]:
                        newest = max(pl, pr)
                        if newest <= self._last_pts:
                            continue
                        d = pl - pr
                        if abs(d) > self.max_dt:
                            continue
                        key = (newest, -abs(d))
                        if best is None or key > best[0]:
                            best = (key, fl, fr, d)
                if best is not None:
                    self._last_pts = best[0][0]
                    self.dt_hist.append(best[3])
                    return best[1], best[2], best[3]
                rem = deadline - time.monotonic()
                if rem <= 0 or not self.running:
                    return None
                self._cv.wait(rem)

    def dt_stats(self):
        """Ritardo tipico tra i due scatti di una coppia (valore assoluto, ms) e sua oscillazione.

        I due sensori non hanno un segnale di sincronismo comune: la differenza di fase si fissa a
        ogni accensione e puo' valere da zero a mezza cadenza (circa 17 ms a 30 immagini al secondo).
        """
        if not self.dt_hist:
            return None, None
        a = np.abs(np.asarray(self.dt_hist))
        return float(a.mean()), float(a.std())

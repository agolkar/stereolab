"""Stereo Lab: server web del tutorial sulla camera stereo.

Usa solo cio' che JetPack installa: GStreamer, OpenCV, numpy, scipy, VPI e la libreria standard.
Un thread legge le coppie di immagini e calcola soltanto cio' che il browser sta guardando.
Senza browser collegati i sensori tornano in standby.
"""
import argparse
import collections
import json
import math
import mimetypes
import os
import signal
import sys
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlparse

import cv2
import numpy as np

from . import calib as C
from . import depth as D
from . import i18n as I
from .i18n import L
from .camera import StereoCamera
from .extra import Extra, VIEWS as EXTRA_VIEWS

W, H = 820, 616
SIZE = (W, H)
VIEWS = {"raw_left", "raw_right", "anaglyph_raw", "anaglyph_rect", "blink_raw", "blink_rect",
         "rect_left", "rect_right", "disparity", "depth", "calib_left", "calib_right"} | EXTRA_VIEWS
IDLE_S = 25.0        # senza browser collegati per questo tempo, i sensori vanno in standby
MAX_FPS = 15.0
JPEG_Q = 80
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
STATIC = os.path.join(ROOT, "static")
LEFT_BGR, RIGHT_BGR = (47, 64, 200), (154, 136, 17)   # rosso = sinistra, ciano = destra


def _json_default(o):
    if isinstance(o, (np.floating, np.integer)):
        return o.item()
    if isinstance(o, np.ndarray):
        return o.tolist()
    if isinstance(o, np.bool_):
        return bool(o)
    raise TypeError(type(o))


def dumps(o):
    return json.dumps(o, separators=(",", ":"), default=_json_default).encode()


def _label(img, text, color):
    cv2.rectangle(img, (0, 0), (150, 34), color, -1)
    cv2.putText(img, text, (10, 24), cv2.FONT_HERSHEY_SIMPLEX, 0.7, (255, 255, 255), 2, cv2.LINE_AA)
    return img


class Products:
    """Prodotti di una coppia di immagini, calcolati solo se richiesti."""

    def __init__(self, lab, left, right):
        self.lab, self.raw = lab, (left, right)
        self.rect_obj = lab.rect
        self._c = {}

    def _get(self, key, fn):
        if key not in self._c:
            self._c[key] = fn()
        return self._c[key]

    @property
    def rect(self):
        return self._get("rect", lambda: self.rect_obj.rectify(*self.raw))

    @property
    def gray_raw(self):
        return self._get("gray_raw", lambda: tuple(cv2.cvtColor(i, cv2.COLOR_BGR2GRAY) for i in self.raw))

    @property
    def gray(self):
        return self._get("gray", lambda: tuple(cv2.cvtColor(i, cv2.COLOR_BGR2GRAY) for i in self.rect))

    @property
    def disp(self):
        return self._get("disp", lambda: self.lab.matcher.compute(*self.gray))

    @property
    def chess(self):
        def run():
            self.lab.chess.process(*self.gray_raw)
            return self.lab.chess.draw(*self.raw)
        return self._get("chess", run)

    def has(self, key):
        return key in self._c

    def view(self, name):
        lab = self.lab
        if name == "raw_left":
            return self.raw[0]
        if name == "raw_right":
            return self.raw[1]
        if name == "rect_left":
            return self.rect[0]
        if name == "rect_right":
            return self.rect[1]
        if name == "anaglyph_raw":
            return D.anaglyph(*self.gray_raw)
        if name == "anaglyph_rect":
            return D.anaglyph(*self.gray)
        if name in ("blink_raw", "blink_rect"):
            pair = self.raw if name == "blink_raw" else self.rect
            i = int(time.monotonic() * 1.5) % 2
            return _label(pair[i].copy(), I.img(L("sinistra", "left") if i == 0 else L("destra", "right")),
                          LEFT_BGR if i == 0 else RIGHT_BGR)
        if name == "disparity":
            return D.colorize_disp(self.disp[0], lab.matcher.p["num_disp"])
        if name == "depth":
            r = self.rect_obj
            return D.colorize_depth(self.disp[0], r.f, r.Bm, lab.zmin, lab.zmax)
        if name == "calib_left":
            return self.chess[0]
        if name == "calib_right":
            return self.chess[1]
        return lab.x.view(self, name)


class Lab:
    def __init__(self, data_dir, replay=None):
        self.data_dir = data_dir
        os.makedirs(data_dir, exist_ok=True)
        self.cfg_path = os.path.join(data_dir, "config.json")
        self.cfg = dict(left_id=0, right_id=1, calib=None, matcher={}, zmin=0.3, zmax=5.0,
                        board=dict(cols=9, rows=6, square_mm=25.0))
        try:
            with open(self.cfg_path) as f:
                self.cfg.update(json.load(f))
        except (OSError, ValueError):
            pass
        self.cam = StereoCamera(W, H, self.cfg["left_id"], self.cfg["right_id"], replay=replay)
        self.store = C.CalibStore(SIZE, data_dir)
        src = self.cfg.get("calib")
        if src not in self.store.calibs:
            src = self.store.best()
        self.rect = self.store.rect(src)
        self.matcher = D.Matcher()
        self.matcher.set(**self.cfg.get("matcher", {}))
        self.zmin, self.zmax = float(self.cfg["zmin"]), float(self.cfg["zmax"])
        b = self.cfg["board"]
        self.chess = C.ChessCollector(SIZE, b["cols"], b["rows"], b["square_mm"])
        self.probes = []
        self.quick = dict(running=False, error=None, done=0, id=0)
        self.want_quick = False
        self.cv = threading.Condition()
        self.seq = 0
        self.jpegs = {}
        self.view_req = {}
        self.status = dict(cam=dict(ok=False, msg=L("In attesa di un browser", "Waiting for a browser")))
        self.last = None
        self.need_disp_until = 0.0
        self.exposure = dict(mode="auto", t_ms=None, gain=None, sat=0.0, p99=0.0)
        self._exp_prod, self._exp_t, self._diag_t = 33.0, 0.0, 0.0
        self.clients_last = 0.0
        self.running = True
        self._no_frames_since = None
        self.x = Extra(self)          # iterazioni 2 e 3: applicazioni, reti neurali, sensore inerziale
        self.thread = threading.Thread(target=self.loop, daemon=True, name="lab")

    # ------------------------------------------------------------ stato e configurazione
    def save_cfg(self):
        self.cfg.update(left_id=self.cam.left_id, right_id=self.cam.right_id, calib=self.rect.calib.source,
                        matcher=dict(self.matcher.p), zmin=self.zmin, zmax=self.zmax,
                        board=dict(cols=self.chess.cols, rows=self.chess.rows, square_mm=self.chess.square_mm))
        tmp = self.cfg_path + ".tmp"
        with open(tmp, "w") as f:
            json.dump(self.cfg, f, indent=1)
        os.replace(tmp, self.cfg_path)

    def touch(self):
        self.clients_last = time.monotonic()

    def set_calib(self, source):
        if source not in self.store.calibs:
            return False
        self.rect = self.store.rect(source)
        for p in self.probes:
            p["hist"].clear()
            p["dh"].clear()
        self.save_cfg()
        return True

    def set_probes(self, points):
        self.probes = [dict(x=float(x), y=float(y), hist=collections.deque(maxlen=20),
                            dh=collections.deque(maxlen=20))
                       for x, y in points[:2] if 0 <= x < W and 0 <= y < H]

    def _publish(self, status, jpegs=None):
        with self.cv:
            self.seq += 1
            if jpegs:
                for k, v in jpegs.items():
                    self.jpegs[k] = (self.seq, v)
            status["seq"] = self.seq
            self.status = status
            self.cv.notify_all()

    def _calib_info(self):
        info = self.rect.info()
        info["available"] = self.store.available()
        return info

    def set_exposure(self, mode):
        """auto: decide la camera. highlights: tempo di posa scelto per non bruciare le zone chiare."""
        if mode == "highlights":
            self._exp_prod = 33.0
            self.exposure.update(mode="highlights")
            self.cam.set_manual(33.0, 1.0)
        else:
            self.exposure.update(mode="auto", t_ms=None, gain=None)
            self.cam.set_auto()

    def _exposure_step(self, gl, gr, now):
        """Misura le zone bruciate e, in modalita' alte luci protette, regola posa e guadagno."""
        g = np.maximum(gl[::4, ::4], gr[::4, ::4])
        sat, p99 = float((g >= 250).mean()), float(np.percentile(g, 99))
        self.exposure.update(sat=sat, p99=p99)
        if self.exposure["mode"] != "highlights" or now - self._exp_t < 0.4:
            return
        self._exp_t = now
        prod = self._exp_prod                     # tempo di posa (ms) per guadagno
        if sat > 0.004:
            prod *= 0.6
        elif p99 < 185:
            prod *= min(1.5, 215.0 / max(p99, 20.0))
        prod = min(33.0 * 10.6, max(0.1, prod))
        if abs(prod - self._exp_prod) > 0.02 * self._exp_prod or self.exposure["t_ms"] is None:
            self._exp_prod = prod
            t, gain = min(33.0, prod), max(1.0, prod / 33.0)
            self.cam.set_manual(t, gain)
            self.exposure.update(t_ms=self.cam.manual[0], gain=self.cam.manual[1])

    def _base_status(self, cam):
        st = dict(cam=cam, calib=self._calib_info(), chess=self.chess.state(), quick=dict(self.quick),
                  exposure=dict(self.exposure),
                  matcher=dict(self.matcher.p, gpu_ok=self.matcher.gpu_ok),
                  range=dict(zmin=self.zmin, zmax=self.zmax), probes=[], size=[W, H])
        st.update(self.x.base_status())
        return st

    # ------------------------------------------------------------ ciclo di elaborazione
    def loop(self):
        fps, n, t_fps = 0.0, 0, time.monotonic()
        while self.running:
            now = time.monotonic()
            if now - self.clients_last > IDLE_S:
                if self.cam.running:
                    self.cam.stop()
                    self.set_exposure("auto")
                    self.x.standby()
                    self._publish(self._base_status(dict(ok=False, msg=L("Sensori in standby", "Sensors in standby"))))
                time.sleep(0.2)
                continue
            if not self.cam.running:
                self._publish(self._base_status(dict(ok=False, msg=L("Avvio delle camere", "Starting the cameras"))))
                try:
                    self.cam.start()
                    self._no_frames_since = time.monotonic()
                except Exception as exc:
                    self._publish(self._base_status(dict(ok=False, msg=I.join(L("Camere non disponibili: ", "Cameras not available: "), I.of(exc)))))
                    time.sleep(3)
                    continue
            self.x.tick(now)
            pair = self.cam.get_pair(timeout=1.0)
            if pair is None:
                if now - (self._no_frames_since or now) > 8.0:
                    err = self.cam.bus_error() or L("nessuna immagine dai sensori", "no images from the sensors")
                    self._publish(self._base_status(dict(ok=False, msg=I.join(
                        L("Camere ferme (", "Cameras stalled ("), err,
                        L("). Un altro programma le sta usando? Nuovo tentativo.", "). Is another program using them? Trying again.")))))
                    self.cam.stop()
                    time.sleep(2)
                continue
            self._no_frames_since = time.monotonic()
            try:
                fps, n, t_fps = self._process(pair, now, fps, n, t_fps)
            except Exception:                 # un errore su un'immagine non deve fermare il ciclo
                import traceback
                traceback.print_exc()
                sys.stderr.flush()
                self._publish(self._base_status(dict(ok=False, msg=L("Errore interno di elaborazione: vedi il registro", "Internal processing error: see the log"))))
                time.sleep(0.5)
        self.cam.stop()

    def _process(self, pair, now, fps, n, t_fps):
        t0 = time.perf_counter()
        left, right, _ = pair
        pr = Products(self, left, right)
        active = [v for v, t in list(self.view_req.items()) if now - t < 2.0]
        jpegs = {}
        for v in active:
            img = pr.view(v)
            if img is not None:
                jpegs[v] = cv2.imencode(".jpg", img, [cv2.IMWRITE_JPEG_QUALITY, JPEG_Q])[1].tobytes()
        if self.chess.running and not pr.has("chess"):
            self.chess.process(*pr.gray_raw)
        if pr.has("chess") or self.chess.running or self.exposure["mode"] != "auto":
            self._exposure_step(*pr.gray_raw, now)
        if self.chess.running and not all(self.chess.found) and now - self._diag_t > 2.0:
            # ultima coppia in cui la scacchiera non e' stata trovata: serve a capire perche'
            self._diag_t = now
            cv2.imwrite(os.path.join(self.data_dir, "diag_left.jpg"), left)
            cv2.imwrite(os.path.join(self.data_dir, "diag_right.jpg"), right)
        if self.want_quick:
            self._run_quick(left, right)
        st = self._base_status(None)
        r = pr.rect_obj
        if self.probes or now < self.need_disp_until or pr.has("disp"):
            st["probes"] = self._measure(pr.disp[0], r)
            if len(st["probes"]) == 2 and all(p["ok"] for p in st["probes"]):
                a, b = (np.median(np.asarray(p["hist"]), axis=0) for p in self.probes)
                st["length"] = float(np.linalg.norm(a - b))
        fused = self.x.after_frame(pr, st, now, active)
        if pr.has("disp"):
            disp, ms, used = pr.disp
            st["matcher"].update(ms=ms, used=used, valid=float((disp > 0).mean()))
        st["matcher"]["zmin_meas"] = r.f * r.Bm / self.matcher.p["num_disp"]
        n += 1
        if now - t_fps >= 1.0:
            fps, n, t_fps = n / (now - t_fps), 0, now
        dt, dt_std = self.cam.dt_stats()
        st["cam"] = dict(ok=True, left_id=self.cam.left_id, right_id=self.cam.right_id, dt=dt, dt_std=dt_std,
                         fps=fps, proc_ms=(time.perf_counter() - t0) * 1e3)
        self.last = dict(t=time.monotonic(), raw=pr.raw, rect=pr.rect if pr.has("rect") else None,
                         disp=pr.disp[0] if pr.has("disp") else None, rect_obj=r,
                         fused=fused["disp"] if fused else None)
        self._publish(st, jpegs)
        spare = 1.0 / MAX_FPS - (time.perf_counter() - t0)
        if spare > 0:
            time.sleep(spare)
        return fps, n, t_fps

    def _measure(self, disp, r):
        out = []
        for p in self.probes:
            m = D.probe_point(disp, p["x"], p["y"], r.f, r.Bm, r.cx, r.cy)
            if m is None:
                p["hist"].clear()
                p["dh"].clear()
                out.append(dict(x=p["x"], y=p["y"], ok=False))
                continue
            p["hist"].append((m["X"], m["Y"], m["z"]))
            p["dh"].append(m["disp"])
            h = np.asarray(p["hist"])
            rng = np.linalg.norm(h, axis=1)
            # valori mostrati: mediana delle ultime letture, cosi' distanza e profondita' restano coerenti
            m.update(x=p["x"], y=p["y"], ok=True, n=len(h), range_avg=float(np.median(rng)),
                     z_avg=float(np.median(h[:, 2])), disp_avg=float(np.median(p["dh"])),
                     noise=float(rng.std()) if len(h) >= 8 else None)
            out.append(m)
        return out

    def _run_quick(self, left, right):
        self.want_quick = False
        prev = self.store.calibs.get("quick")
        dcx = float(prev.meta.get("dcx_px", 0.0)) if prev is not None else 0.0
        try:
            cal = C.quick_align(left, right, SIZE, dcx)
        except C.SwapNeeded:
            self.cam.swap()
            for s in ("quick", "chess"):
                self.store.calibs.pop(s, None)
                try:
                    os.remove(self.store._path(s))
                except OSError:
                    pass
            self.rect = self.store.rect("nominal")
            self.save_cfg()
            self.want_quick = True      # riprova con le camere nell'ordine giusto
            return
        except ValueError as exc:
            self.quick = dict(running=False, error=I.of(exc), done=0, id=self.quick["id"])
            return
        except Exception as exc:        # qualunque altro errore arriva all'interfaccia, il ciclo prosegue
            self.quick = dict(running=False, error=I.join(L("Allineamento non riuscito: ", "Alignment failed: "), I.of(exc)), done=0, id=self.quick["id"])
            return
        self.store.set(cal)
        self.set_calib("quick")
        self.quick = dict(running=False, error=None, done=time.time(), id=self.quick["id"])

    def chess_done(self, cal):
        if cal.meta.get("swapped"):
            self.chess.error = L("Le due camere risultano scambiate. Premi Allineamento rapido, che le riordina, "
                                 "e ripeti la raccolta.",
                                 "The two cameras are swapped. Press Quick alignment, which reorders them, "
                                 "then repeat the collection.")
            return
        self.store.set(cal)
        self.set_calib("chess")

    def tare(self, known_range_m):
        """Taratura con una distanza nota: fissa la convergenza che l'allineamento rapido non vede.

        La distanza misurata con il metro tra la camera sinistra e il punto 1 dice quale disparita'
        quel punto dovrebbe avere. La differenza con la disparita' letta e' uno spostamento costante,
        corretto spostando in orizzontale il centro ottico della camera destra.
        """
        r = self.rect
        c = r.calib
        if c.source != "quick":
            return L("La taratura con una distanza nota si applica all'allineamento rapido.",
                     "The known-distance correction applies to the quick alignment.")
        if not self.probes or len(self.probes[0]["dh"]) < 5:
            return L("Fai clic su un punto con trama e attendi una lettura stabile, poi ripeti la taratura.",
                     "Click a textured point and wait for a stable reading, then repeat the correction.")
        if not 0.2 <= known_range_m <= 30:
            return L("Inserisci una distanza tra 0,2 e 30 metri.", "Enter a distance between 0.2 and 30 metres.")
        p = self.probes[0]
        d_meas = float(np.median(p["dh"]))
        cos = r.f / math.sqrt((p["x"] - r.cx) ** 2 + (p["y"] - r.cy) ** 2 + r.f ** 2)
        d_target = r.f * r.Bm / (known_range_m * cos)
        delta = d_meas - d_target
        if abs(delta) > 80:
            return L("La correzione richiesta supera 80 pixel: controlla la distanza inserita e il punto scelto.",
                     "The required correction exceeds 80 pixels: check the distance you entered and the chosen point.")
        K2 = c.K2.copy()
        K2[0, 2] -= delta * K2[0, 0] / r.f
        meta = dict(c.meta, dcx_px=float(K2[0, 2] - W / 2), tared=True, tare_range_m=float(known_range_m))
        self.store.set(C.Calib("quick", c.K1, c.D1, K2, c.D2, c.R, c.T, meta))
        self.set_calib("quick")
        return None

    def untare(self):
        c = self.store.calibs.get("quick")
        if c is None:
            return
        K2 = c.K2.copy()
        K2[0, 2] = W / 2
        meta = dict(c.meta, dcx_px=0.0, tared=False)
        meta.pop("tare_range_m", None)
        self.store.set(C.Calib("quick", c.K1, c.D1, K2, c.D2, c.R, c.T, meta))
        if self.rect.calib.source == "quick":
            self.set_calib("quick")

    # ------------------------------------------------------------ servizi per le richieste
    def wait_frame(self, need_disp=False, timeout=6.0):
        """Ultima coppia elaborata; se serve la disparita', la chiede al ciclo e aspetta."""
        self.touch()
        deadline = time.monotonic() + timeout
        with self.cv:
            while True:
                if need_disp:
                    self.need_disp_until = time.monotonic() + 3.0
                last = self.last
                if last is not None and time.monotonic() - last["t"] < 1.0 and \
                        (not need_disp or last["disp"] is not None):
                    return last
                rem = deadline - time.monotonic()
                if rem <= 0:
                    return None
                self.cv.wait(min(rem, 0.5))

    def cloud(self, step, zmax, src="stereo"):
        last = self.wait_frame(need_disp=True)
        if last is None:
            return None
        r = last["rect_obj"]
        rect = last["rect"] if last["rect"] is not None else r.rectify(*last["raw"])
        disp = last["fused"] if (src == "fused" and last.get("fused") is not None) else last["disp"]
        return D.make_cloud(disp, rect[0], r.f, r.Bm, r.cx, r.cy, step=step, zmin=0.15, zmax=zmax)

    def residual(self):
        last = self.wait_frame()
        if last is None:
            return None
        r = last["rect_obj"]
        rect = last["rect"] if last["rect"] is not None else r.rectify(*last["raw"])
        return dict(before=C.vertical_residual(*last["raw"]), after=C.vertical_residual(*rect),
                    source=r.calib.source)


LAB = None
_PLACEHOLDER = {}


def placeholder():
    """Immagine d'attesa, nella lingua dell'ultima pagina aperta."""
    lang = I.image_lang()
    if lang not in _PLACEHOLDER:
        img = np.full((H, W, 3), 32, np.uint8)
        cv2.putText(img, I.img(L("in attesa delle camere", "waiting for the cameras")), (250, H // 2),
                    cv2.FONT_HERSHEY_SIMPLEX, 0.8, (190, 190, 190), 1, cv2.LINE_AA)
        _PLACEHOLDER[lang] = cv2.imencode(".jpg", img)[1].tobytes()
    return _PLACEHOLDER[lang]


class Handler(BaseHTTPRequestHandler):
    server_version = "StereoLab/1.0"
    protocol_version = "HTTP/1.1"

    def log_message(self, fmt, *args):
        if "/stream/" in self.path or self.path.startswith(("/events", "/static/")):
            return
        sys.stderr.write(f"{self.address_string()} - {fmt % args}\n")

    # ---- risposte
    def _bytes(self, body, ctype, status=200, extra=None):
        self.send_response(status)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        for k, v in (extra or {}).items():
            self.send_header(k, v)
        self.end_headers()
        self.wfile.write(body)

    def _json(self, obj, status=200):
        self._bytes(dumps(obj), "application/json; charset=utf-8", status)

    def _file(self, name):
        path = os.path.normpath(os.path.join(STATIC, name))
        if not path.startswith(STATIC + os.sep) or not os.path.isfile(path):
            return self._bytes(b"non trovato / not found", "text/plain; charset=utf-8", 404)
        ctype = mimetypes.guess_type(path)[0] or "application/octet-stream"
        if ctype.startswith("text/") or ctype.endswith(("javascript", "json")):
            ctype += "; charset=utf-8"
        with open(path, "rb") as f:
            self._bytes(f.read(), ctype)

    def _open_stream(self, ctype):
        self.send_response(200)
        self.send_header("Content-Type", ctype)
        self.send_header("Cache-Control", "no-store")
        self.send_header("Connection", "close")
        self.end_headers()
        self.close_connection = True

    # ---- flussi
    def _stream(self, view):
        lab = LAB
        if view not in VIEWS:
            return self._bytes(b"vista sconosciuta", "text/plain; charset=utf-8", 404)
        self._open_stream("multipart/x-mixed-replace; boundary=frame")
        last, idle = lab.seq, 0
        try:
            while lab.running:
                lab.view_req[view] = time.monotonic()
                lab.touch()
                with lab.cv:
                    lab.cv.wait_for(lambda: lab.jpegs.get(view, (0, None))[0] > last, timeout=1.0)
                    seq, jpg = lab.jpegs.get(view, (0, None))
                if seq <= last:
                    idle += 1
                    if idle < 3:
                        continue
                    jpg, idle = placeholder(), 0
                else:
                    last, idle = seq, 0
                self.wfile.write(b"--frame\r\nContent-Type: image/jpeg\r\nContent-Length: %d\r\n\r\n" % len(jpg))
                self.wfile.write(jpg)
                self.wfile.write(b"\r\n")
                self.wfile.flush()
        except (BrokenPipeError, ConnectionResetError, OSError):
            pass

    def _events(self):
        lab = LAB
        self._open_stream("text/event-stream; charset=utf-8")
        last = -1
        try:
            while lab.running:
                lab.touch()
                with lab.cv:
                    lab.cv.wait_for(lambda: lab.seq != last, timeout=1.0)
                    seq, st = lab.seq, lab.status
                if seq == last:
                    self.wfile.write(b": attesa\n\n")
                else:
                    last = seq
                    self.wfile.write(b"data: " + dumps(st) + b"\n\n")
                self.wfile.flush()
                time.sleep(0.11)
        except (BrokenPipeError, ConnectionResetError, OSError):
            pass

    def _snapshot(self, view):
        lab = LAB
        if view not in VIEWS:
            return self._bytes(b"vista sconosciuta", "text/plain; charset=utf-8", 404)
        start = lab.seq
        deadline = time.monotonic() + 6.0
        while time.monotonic() < deadline:
            lab.view_req[view] = time.monotonic()
            lab.touch()
            with lab.cv:
                lab.cv.wait_for(lambda: lab.jpegs.get(view, (0, None))[0] > start, timeout=0.5)
                seq, jpg = lab.jpegs.get(view, (0, None))
            if seq > start:
                return self._bytes(jpg, "image/jpeg")
        self._bytes(b"nessuna immagine", "text/plain; charset=utf-8", 503)

    # ---- GET
    def do_GET(self):
        lab = LAB
        u = urlparse(self.path)
        q = {k: v[0] for k, v in parse_qs(u.query).items()}
        p = u.path
        try:
            if p == "/":
                self._file("index.html")
            elif p == "/target":
                self._file("target.html")
            elif p.startswith("/static/"):
                self._file(p[len("/static/"):])
            elif p == "/favicon.ico":
                self._bytes(b"", "image/x-icon", 204)
            elif p.startswith("/stream/"):
                self._stream(p[len("/stream/"):])
            elif p == "/events":
                self._events()
            elif p == "/api/status":
                lab.touch()
                self._json(lab.status)
            elif p == "/api/snapshot":
                self._snapshot(q.get("view", "raw_left"))
            elif p == "/api/epiline":
                raw = q.get("raw", "1") == "1"
                self._json(C.epiline(lab.rect, float(q["x"]), float(q["y"]), raw))
            elif p == "/api/errlog.csv":
                en = q.get("lang") == "en"
                name = "stereo-lab-error-law.csv" if en else "stereo-lab-legge-errore.csv"
                self._bytes(lab.x.errlog_csv("en" if en else "it"), "text/csv; charset=utf-8",
                            extra={"Content-Disposition": f'attachment; filename="{name}"'})
            elif p == "/api/residual":
                r = lab.residual()
                self._json(r if r else dict(error=L("nessuna immagine", "no image")), 200 if r else 503)
            elif p in ("/api/cloud.bin", "/api/cloud.ply"):
                ply = p.endswith(".ply")
                step = 1 if ply else int(min(8, max(1, int(q.get("step", 3)))))
                zmax = float(min(30.0, max(0.5, float(q.get("zmax", lab.zmax)))))
                c = lab.cloud(step, zmax, q.get("src", "stereo"))
                if c is None:
                    return self._json(dict(error=L("nessuna immagine", "no image")), 503)
                if ply:
                    name = time.strftime("stereo-lab-%Y%m%d-%H%M%S.ply")
                    self._bytes(D.cloud_ply(*c), "application/octet-stream",
                                extra={"Content-Disposition": f'attachment; filename="{name}"'})
                else:
                    self._bytes(D.cloud_binary(*c), "application/octet-stream")
            else:
                self._bytes(b"non trovato / not found", "text/plain; charset=utf-8", 404)
        except (BrokenPipeError, ConnectionResetError):
            pass
        except (KeyError, ValueError) as exc:
            self._json(dict(error=I.join(L("richiesta non valida: ", "invalid request: "), exc)), 400)

    # ---- POST
    def do_POST(self):
        lab = LAB
        p = urlparse(self.path).path
        try:
            n = int(self.headers.get("Content-Length", "0"))
            body = json.loads(self.rfile.read(n) or b"{}") if 0 < n < 65536 else {}
            lab.touch()
            if p == "/api/params":
                lab.matcher.set(**{k: body[k] for k in ("algo", "num_disp", "block", "uniq", "conf", "speckle", "half")
                                   if k in body})
                if "zmin" in body or "zmax" in body:
                    zmin = float(body.get("zmin", lab.zmin))
                    zmax = float(body.get("zmax", lab.zmax))
                    lab.zmin = min(max(0.1, zmin), 20.0)
                    lab.zmax = min(max(lab.zmin + 0.2, zmax), 30.0)
                lab.save_cfg()
                self._json(dict(ok=True, matcher=lab.matcher.p, zmin=lab.zmin, zmax=lab.zmax))
            elif p == "/api/lang":            # lingua delle scritte dentro le immagini: quella dell'ultima pagina aperta
                I.set_image_lang(str(body.get("lang")))
                self._json(dict(ok=True, lang=I.image_lang()))
            elif p == "/api/probes":
                lab.set_probes([(float(a), float(b)) for a, b in body.get("points", [])])
                self._json(dict(ok=True, n=len(lab.probes)))
            elif p == "/api/calib":
                self._json(dict(ok=lab.set_calib(str(body.get("source")))))
            elif p == "/api/quick":
                lab.quick = dict(running=True, error=None, done=0, id=lab.quick["id"] + 1)
                lab.want_quick = True
                self._json(dict(ok=True, id=lab.quick["id"]))
            elif p == "/api/tare":
                if body.get("reset"):
                    lab.untare()
                    self._json(dict(ok=True))
                else:
                    err = lab.tare(float(body["range_m"]))
                    self._json(dict(ok=err is None, error=err), 200 if err is None else 400)
            elif p == "/api/exposure":
                lab.set_exposure("highlights" if body.get("mode") == "highlights" else "auto")
                self._json(dict(ok=True, exposure=lab.exposure))
            elif p == "/api/swap":
                lab.cam.swap()
                lab.save_cfg()
                self._json(dict(ok=True))
            elif p == "/api/chess":
                ch, act = lab.chess, body.get("action")
                if "cols" in body:
                    cols, rows, sq = int(body["cols"]), int(body["rows"]), float(body["square_mm"])
                    if not (3 <= cols <= 20 and 3 <= rows <= 20 and cols != rows and 1 <= sq <= 500):
                        return self._json(dict(error=L(
                            "Scacchiera non valida: tra 3 e 20 angoli per lato, numeri diversi tra loro, lato tra 1 e 500 mm.",
                            "Invalid chessboard: 3 to 20 corners per side, two different numbers, square side 1 to 500 mm.")), 400)
                    ch.configure(cols, rows, sq)
                    lab.save_cfg()
                if act == "start":
                    ch.running, ch.error = True, None
                elif act == "stop":
                    ch.running = False
                elif act == "reset":
                    ch.reset()
                elif act == "undo":
                    ch.undo()
                elif act == "compute":
                    ch.running = False
                    if not ch.compute_async(lab.chess_done):
                        return self._json(dict(error=L(f"Servono almeno {ch.MIN_VIEWS} viste.", f"At least {ch.MIN_VIEWS} views are needed.")), 400)
                self._json(dict(ok=True, chess=ch.state()))
            else:
                res = lab.x.post(p, body)
                if res is None:
                    self._bytes(b"non trovato / not found", "text/plain; charset=utf-8", 404)
                else:
                    self._json(res, 200 if res.get("ok", True) else 400)
        except (BrokenPipeError, ConnectionResetError):
            pass
        except (KeyError, ValueError, TypeError) as exc:
            self._json(dict(error=I.join(L("richiesta non valida: ", "invalid request: "), exc)), 400)


def main():
    global LAB
    ap = argparse.ArgumentParser(description="Stereo Lab: tutorial sulla camera stereo IMX219-83")
    ap.add_argument("--host", default="0.0.0.0", help="indirizzi di ascolto, separati da virgola")
    ap.add_argument("--port", type=int, default=8090)
    ap.add_argument("--data", default=os.path.join(ROOT, "data"))
    ap.add_argument("--replay", default=None, help="cartella con left.jpg e right.jpg da usare al posto delle camere")
    args = ap.parse_args()

    replay = (os.path.join(args.replay, "left.jpg"), os.path.join(args.replay, "right.jpg")) if args.replay else None
    LAB = Lab(args.data, replay)
    LAB.thread.start()
    servers = []
    for host in [h.strip() for h in args.host.split(",") if h.strip()]:
        srv = ThreadingHTTPServer((host, args.port), Handler)
        srv.daemon_threads = True
        servers.append(srv)
        threading.Thread(target=srv.serve_forever, daemon=True).start()
        print(f"Stereo Lab in ascolto su http://{host}:{args.port}", flush=True)

    stop = threading.Event()

    def shutdown(_sig, _frm):
        stop.set()

    signal.signal(signal.SIGINT, shutdown)
    signal.signal(signal.SIGTERM, shutdown)
    stop.wait()
    print("Arresto: sensori in standby", flush=True)
    LAB.running = False
    with LAB.cv:
        LAB.cv.notify_all()
    LAB.thread.join(timeout=5)
    for srv in servers:
        threading.Thread(target=srv.shutdown, daemon=True).start()


if __name__ == "__main__":
    main()

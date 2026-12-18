"""Sensore inerziale ICM20948 della camera stereo, letto via I2C (pin 3 e 5 del connettore a 40 pin: bus 7).

Da accelerometro e giroscopio ricava la direzione "alto" nel sistema della camera, quindi inclinazione
e rollio. Il magnetometro non viene usato.

Il sensore viene letto solo mentre una pagina lo usa (set_active): a riposo sul bus I2C non passa nulla.
Per escluderlo del tutto: STEREOLAB_IMU=off ./stereo-lab.sh restart
"""
import json
import math
import os
import struct
import threading
import time

import numpy as np

from .i18n import L

BUSES, ADDRS = (7, 1), (0x68, 0x69)
ACC_LSB, GYRO_LSB = 16384.0, 131.0          # fondo scala +-2 g e +-250 gradi al secondo
# Orientamento del chip sulla scheda Waveshare: assi x e y opposti a quelli dell'immagine (x a destra,
# y in basso), asse z lungo l'asse ottico. Su questo esemplare da' inclinazione e rollio coerenti con gli
# spigoli verticali della scena entro pochi gradi; la verifica precisa si fa con tools/vertical_check.py.
DEFAULT_MAP = np.diag([-1.0, -1.0, 1.0])
UP_LEVEL, UP_DOWN = np.array([0.0, -1.0, 0.0]), np.array([0.0, 0.0, -1.0])


def _unit(v):
    n = float(np.linalg.norm(v))
    return v / n if n > 1e-9 else v


class Imu:
    def __init__(self, data_dir):
        self.path = os.path.join(data_dir, "imu_axes.json")
        self.ok, self.err, self.bus_no, self.addr = False, L("non ancora cercato", "not searched yet"), None, None
        self.M, self.custom = DEFAULT_MAP.copy(), False
        self._poses = {}
        try:
            with open(self.path) as f:
                self.M, self.custom = np.array(json.load(f)["M"], float), True
        except (OSError, ValueError, KeyError):
            pass
        self.lock = threading.Lock()
        self.acc = np.zeros(3)
        self.gyro = np.zeros(3)
        self.bias = np.zeros(3)
        self.up = np.array([0.0, 1.0, 0.0])     # direzione "alto" nel sistema del chip
        self.temp, self.hz, self.still = 0.0, 0.0, False
        self.present = False          # il sensore risponde sul bus
        self._want = False            # una pagina lo sta usando
        self._sim = False
        self._run = False
        self._thread = None

    # ------------------------------------------------------------ collegamento
    def start(self):
        """Cerca il sensore. La lettura continua parte solo su richiesta, con set_active."""
        if self._run or self.present:
            return
        if os.environ.get("STEREOLAB_IMU", "").lower() in ("off", "0", "no"):
            self.err = L("Sensore inerziale escluso all'avvio (STEREOLAB_IMU=off).",
                         "Inertial sensor disabled at start-up (STEREOLAB_IMU=off).")
            return
        sim = os.environ.get("STEREOLAB_IMU_SIM")      # solo per le prove senza sensore: direzione "alto" fissa, "x,y,z"
        if sim:
            up = np.array([float(v) for v in sim.split(",")])
            self.up, self.acc = _unit(self.M.T @ up), _unit(self.M.T @ up)
            self.present, self._sim, self.err, self.bus_no, self.addr = True, True, None, 0, 0
            self.still, self.hz, self.temp = True, 50.0, 25.0
            return
        try:
            import smbus2
        except ImportError:
            self.err = L("modulo smbus2 non installato", "smbus2 module not installed")
            return
        for bus in BUSES:
            for addr in ADDRS:
                try:
                    b = smbus2.SMBus(bus)
                    b.write_byte_data(addr, 0x7F, 0x00)             # banco di registri 0
                    if b.read_byte_data(addr, 0x00) != 0xEA:        # WHO_AM_I dell'ICM20948
                        b.close()
                        continue
                    self._configure(b, addr)
                    self._bus, self.bus_no, self.addr = b, bus, addr
                    self.present, self.err, self._run = True, None, True
                    self._thread = threading.Thread(target=self._loop, daemon=True, name="imu")
                    self._thread.start()
                    return
                except OSError:
                    continue
        self.err = L("Il sensore non risponde sul bus I2C. Collega SDA al pin 3 e SCL al pin 5 "
                     "del connettore a 40 pin, poi riavvia Stereo Lab.",
                     "The sensor does not answer on the I2C bus. Connect SDA to pin 3 and SCL to pin 5 "
                     "of the 40-pin header, then restart Stereo Lab.")

    @staticmethod
    def _configure(b, addr):
        b.write_byte_data(addr, 0x06, 0x01)       # sveglia, orologio automatico
        time.sleep(0.05)
        b.write_byte_data(addr, 0x07, 0x00)       # accelerometro e giroscopio accesi
        b.write_byte_data(addr, 0x7F, 0x20)       # banco 2
        b.write_byte_data(addr, 0x00, 0x0A)       # giroscopio: 1125 / 11 = 102 letture al secondo
        b.write_byte_data(addr, 0x01, 0x19)       # +-250 gradi/s, filtro passa-basso a 51 Hz
        b.write_byte_data(addr, 0x10, 0x00)
        b.write_byte_data(addr, 0x11, 0x0A)       # accelerometro: 102 letture al secondo
        b.write_byte_data(addr, 0x14, 0x19)       # +-2 g, filtro passa-basso a 50 Hz
        b.write_byte_data(addr, 0x7F, 0x00)       # banco 0
        time.sleep(0.05)

    def stop(self):
        self._run = False

    def set_active(self, want):
        """Accende o ferma la lettura continua. A riposo il bus I2C resta in silenzio."""
        want = bool(want) and self.present
        if want != self._want:
            self._want = want
            print(time.strftime("%H:%M:%S"), "sensore inerziale:", "lettura avviata" if want else "lettura fermata", flush=True)
        if self._sim:
            self.ok = want

    # ------------------------------------------------------------ lettura e filtro
    def _loop(self):
        t_prev, n, t_rate, first = time.monotonic(), 0, time.monotonic(), True
        fails = 0
        while self._run:
            if not self._want:                    # a riposo: nessuna lettura
                self.ok, first = False, True
                time.sleep(0.1)
                continue
            if first:
                t_prev, n, t_rate = time.monotonic(), 0, time.monotonic()
            try:
                d = self._bus.read_i2c_block_data(self.addr, 0x2D, 14)
                fails = 0
            except OSError:
                fails += 1
                if fails > 50:
                    self.ok, self.present, self._run = False, False, False
                    self.err = L("Il sensore ha smesso di rispondere: controlla i due fili.",
                                     "The sensor stopped answering: check the two wires.")
                time.sleep(0.02)
                continue
            ax, ay, az, gx, gy, gz, tr = struct.unpack(">7h", bytes(d))
            acc = np.array([ax, ay, az]) / ACC_LSB
            gyro = np.array([gx, gy, gz]) / GYRO_LSB
            now = time.monotonic()
            dt, t_prev = min(0.05, now - t_prev), now
            self._step(acc, gyro, dt, first)
            first = False
            with self.lock:
                self.acc, self.gyro, self.temp = acc, gyro, tr / 333.87 + 21.0
            self.ok = True
            n += 1
            if now - t_rate >= 1.0:
                self.hz, n, t_rate = n / (now - t_rate), 0, now
            time.sleep(0.018)                     # circa 50 letture al secondo

    def _step(self, acc, gyro, dt, first=False):
        """Filtro complementare: il giroscopio segue i movimenti rapidi, l'accelerometro corregge la deriva."""
        g = float(np.linalg.norm(acc))
        if first:
            self.up, self.bias = _unit(acc), gyro.copy()
            return
        still = abs(g - 1.0) < 0.06 and float(np.abs(gyro - self.bias).max()) < 2.5
        if still:                                  # da fermo si aggiorna lo zero del giroscopio
            self.bias += (gyro - self.bias) * min(1.0, dt / 4.0)
        w = np.radians(gyro - self.bias)
        up = self.up - np.cross(w, self.up) * dt   # un vettore fisso nel mondo, visto dal corpo che ruota
        if abs(g - 1.0) < 0.2:                     # l'accelerometro indica l'alto solo senza accelerazioni
            k = min(1.0, dt / 0.4)
            up = (1 - k) * up + k * (acc / g)
        self.up, self.still = _unit(up), still

    # ------------------------------------------------------------ assi del chip e assi della camera
    def set_pose(self, kind):
        """Taratura degli assi con due pose: camera dritta e in piano, poi camera puntata verso il pavimento."""
        if kind == "reset":
            self.M, self.custom, self._poses = DEFAULT_MAP.copy(), False, {}
            try:
                os.remove(self.path)
            except OSError:
                pass
            return None
        if not self.ok:
            return L("Sensore non collegato.", "Sensor not connected.")
        if not self.still:
            return L("Tieni ferma la camera mentre premi.", "Hold the camera still while you press.")
        self._poses[kind] = self.up.copy()
        if "level" in self._poses and "down" in self._poses:
            ua, ub = self._poses["level"], self._poses["down"]
            if abs(float(ua @ ub)) > 0.8:
                self._poses.pop(kind)
                return L("Le due pose sono troppo simili: tra l'una e l'altra la camera deve ruotare di circa 90 gradi.",
                         "The two poses are too similar: the camera must rotate by about 90 degrees between them.")
            t1 = _unit(ua)
            t2 = _unit(np.cross(ua, ub))
            t3 = np.cross(t1, t2)
            s1 = UP_LEVEL
            s2 = _unit(np.cross(UP_LEVEL, UP_DOWN))
            s3 = np.cross(s1, s2)
            self.M = np.outer(s1, t1) + np.outer(s2, t2) + np.outer(s3, t3)
            self.custom, self._poses = True, {}
            with open(self.path, "w") as f:
                json.dump(dict(M=self.M.tolist()), f)
        return None

    def up_cam(self):
        """Direzione "alto" nel sistema della camera (x a destra, y in basso, z in avanti)."""
        return _unit(self.M @ self.up)

    def status(self):
        if not self.ok:
            return dict(ok=False, present=self.present, idle=self.present, err=self.err, custom=bool(self.custom))
        u = self.up_cam()
        with self.lock:
            acc, gyro, temp = self.acc.copy(), self.gyro - self.bias, self.temp
        return dict(ok=True, present=True, idle=False, bus=self.bus_no, addr=self.addr, acc=acc.tolist(), gyro=gyro.tolist(), temp=float(temp),
                    g=float(np.linalg.norm(acc)), up=u.tolist(), hz=float(self.hz), still=bool(self.still),
                    roll=float(math.degrees(math.atan2(u[0], -u[1]))),
                    pitch=float(math.degrees(math.asin(max(-1.0, min(1.0, u[2]))))),
                    custom=bool(self.custom), poses=sorted(self._poses))

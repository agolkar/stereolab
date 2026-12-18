"""Calibrazione, allineamento rapido dalla scena, rettifica e geometria epipolare."""
import json
import math
import os
import threading
import time
from concurrent.futures import ThreadPoolExecutor

import cv2
import numpy as np
from scipy.optimize import least_squares

from .i18n import L, join, of

# Dati di targa del modulo Waveshare IMX219-83 Stereo Camera
PIXEL_UM = 1.12        # lato del pixel del sensore IMX219
SENSOR_W = 3280        # pixel in orizzontale a piena risoluzione
FOCAL_MM = 2.6         # focale della lente
BASELINE_MM = 60.0     # distanza tra i due sensori


def nominal_focal_px(width):
    """Focale in pixel alla risoluzione di lavoro, dai dati di targa."""
    return FOCAL_MM / (PIXEL_UM * 1e-3 * SENSOR_W / width)


class Calib:
    """Parametri di una coppia stereo. Convenzione OpenCV: x_destra = R x_sinistra + T, T in mm."""

    def __init__(self, source, K1, D1, K2, D2, R, T, meta=None):
        self.source = source
        self.K1, self.K2 = np.asarray(K1, float).reshape(3, 3), np.asarray(K2, float).reshape(3, 3)
        self.D1, self.D2 = np.asarray(D1, float).ravel(), np.asarray(D2, float).ravel()
        self.R, self.T = np.asarray(R, float).reshape(3, 3), np.asarray(T, float).reshape(3)
        self.meta = dict(meta or {})

    def to_dict(self, size):
        return dict(source=self.source, size=list(size), K1=self.K1.tolist(), D1=self.D1.tolist(),
                    K2=self.K2.tolist(), D2=self.D2.tolist(), R=self.R.tolist(), T=self.T.tolist(), meta=self.meta)

    @staticmethod
    def from_dict(d):
        return Calib(d["source"], d["K1"], d["D1"], d["K2"], d["D2"], d["R"], d["T"], d.get("meta"))


def nominal(size):
    w, h = size
    f = nominal_focal_px(w)
    K = [[f, 0, w / 2], [0, f, h / 2], [0, 0, 1]]
    return Calib("nominal", K, np.zeros(5), K, np.zeros(5), np.eye(3), [-BASELINE_MM, 0, 0],
                 dict(note="dati di targa: lenti ideali, camere perfettamente parallele"))


class Rect:
    """Rettifica: mappe di deformazione e geometria della coppia rettificata."""

    def __init__(self, calib, size):
        w, h = size
        c = calib
        self.calib, self.size = calib, size
        T = np.asarray(c.T, float).reshape(3, 1)      # colonna: richiesta dalle versioni recenti di OpenCV
        R1, R2, P1, P2, Q, _, _ = cv2.stereoRectify(c.K1, c.D1, c.K2, c.D2, size, c.R, T,
                                                    flags=cv2.CALIB_ZERO_DISPARITY, alpha=0)
        self.R1, self.R2, self.P1, self.P2, self.Q = R1, R2, P1, P2, Q
        self.m1 = cv2.initUndistortRectifyMap(c.K1, c.D1, R1, P1, size, cv2.CV_16SC2)
        self.m2 = cv2.initUndistortRectifyMap(c.K2, c.D2, R2, P2, size, cv2.CV_16SC2)
        self.f = float(P1[0, 0])
        self.cx, self.cy = float(P1[0, 2]), float(P1[1, 2])
        self.B_mm = float(-P2[0, 3] / P2[0, 0])
        self.Bm = self.B_mm / 1000.0
        # area dell'immagine che resta valida dopo la rettifica (alpha=1 conserva tutti i pixel sorgente)
        *_, roi1, roi2 = cv2.stereoRectify(c.K1, c.D1, c.K2, c.D2, size, c.R, T,
                                           flags=cv2.CALIB_ZERO_DISPARITY, alpha=1)
        self.valid_area = float(min(roi1[2] * roi1[3], roi2[2] * roi2[3]) / (w * h))
        self.rot_deg = float(np.degrees(np.linalg.norm(cv2.Rodrigues(c.R)[0])))
        self.hfov_deg = float(np.degrees(2 * math.atan(w / (2 * self.f))))
        self.hfov_raw_deg = float(np.degrees(2 * math.atan(w / (2 * c.K1[0, 0]))))

    def rectify(self, left, right):
        return (cv2.remap(left, self.m1[0], self.m1[1], cv2.INTER_LINEAR),
                cv2.remap(right, self.m2[0], self.m2[1], cv2.INTER_LINEAR))

    def info(self):
        c = self.calib
        d = dict(source=c.source, f=self.f, f_raw=float(c.K1[0, 0]), B_mm=self.B_mm, cx=self.cx, cy=self.cy,
                 hfov=self.hfov_raw_deg, rot_deg=self.rot_deg, valid_area=self.valid_area)
        d.update({k: v for k, v in c.meta.items() if isinstance(v, (int, float, str, bool, list))})
        return d


class CalibStore:
    """Le tre calibrazioni disponibili: nominale, rapida (dalla scena), scacchiera."""

    SOURCES = ("nominal", "quick", "chess")

    def __init__(self, size, data_dir):
        self.size, self.dir = size, data_dir
        os.makedirs(data_dir, exist_ok=True)
        self.calibs = {"nominal": nominal(size)}
        for s in ("quick", "chess"):
            p = self._path(s)
            if os.path.exists(p):
                try:
                    with open(p) as f:
                        d = json.load(f)
                    if tuple(d.get("size", ())) == tuple(size):
                        self.calibs[s] = Calib.from_dict(d)
                except (OSError, ValueError, KeyError):
                    pass

    def _path(self, source):
        return os.path.join(self.dir, f"calib_{source}.json")

    def set(self, calib):
        self.calibs[calib.source] = calib
        tmp = self._path(calib.source) + ".tmp"
        with open(tmp, "w") as f:
            json.dump(calib.to_dict(self.size), f, indent=1)
        os.replace(tmp, self._path(calib.source))

    def best(self):
        for s in ("chess", "quick", "nominal"):
            if s in self.calibs:
                return s

    def rect(self, source):
        return Rect(self.calibs[source], self.size)

    def available(self):
        return [s for s in self.SOURCES if s in self.calibs]


# ---------------------------------------------------------------- punti in comune tra le due immagini

_clahe = cv2.createCLAHE(2.0, (8, 8))


def _gray(img):
    return img if img.ndim == 2 else cv2.cvtColor(img, cv2.COLOR_BGR2GRAY)


def match_features(left, right):
    """Punti riconosciuti in entrambe le immagini (SIFT, test del rapporto e verifica reciproca)."""
    gl, gr = _clahe.apply(_gray(left)), _clahe.apply(_gray(right))
    sift = cv2.SIFT_create(nfeatures=0, contrastThreshold=0.02)
    k1, d1 = sift.detectAndCompute(gl, None)
    k2, d2 = sift.detectAndCompute(gr, None)
    empty = np.zeros((0, 2))
    if d1 is None or d2 is None or len(k1) < 8 or len(k2) < 8:
        return empty, empty
    bf = cv2.BFMatcher()
    good = [p[0] for p in bf.knnMatch(d1, d2, k=2) if len(p) == 2 and p[0].distance < 0.75 * p[1].distance]
    back = {m.queryIdx: m.trainIdx for m in bf.match(d2, d1)}
    good = [m for m in good if back.get(m.trainIdx) == m.queryIdx]
    if not good:
        return empty, empty
    p1 = np.float64([k1[m.queryIdx].pt for m in good])
    p2 = np.float64([k2[m.trainIdx].pt for m in good])
    return p1, p2


def vertical_residual(left, right):
    """Di quanti pixel lo stesso dettaglio sta piu' in alto o piu' in basso nelle due immagini."""
    p1, p2 = match_features(left, right)
    if len(p1) < 20:
        return dict(n=int(len(p1)), dy=None, dx=None)
    dy = p1[:, 1] - p2[:, 1]
    dx = p1[:, 0] - p2[:, 0]
    return dict(n=int(len(p1)), dy=float(np.median(np.abs(dy))), dy_signed=float(np.median(dy)),
                dx=float(np.median(dx)))


class SwapNeeded(Exception):
    """Le due camere risultano scambiate (la sinistra e' collegata come destra)."""


def quick_align(left, right, size, dcx=0.0):
    """Allineamento rapido dalla scena, senza scacchiera.

    Parte dai dati di targa e cerca come e' messa la camera destra rispetto alla sinistra, in modo
    che ogni dettaglio stia alla stessa altezza nelle due immagini.
    La convergenza delle due camere (e lo spostamento orizzontale del centro ottico, che ha lo stesso
    effetto) sposta tutte le disparita' di una quantita' costante e l'altezza dei punti la lascia
    invisibile: per questo le distanze assolute restano indicative. `dcx` e' quello spostamento, in
    pixel, quando una taratura con una distanza nota lo ha misurato.
    """
    w, h = size
    p1, p2 = match_features(left, right)
    if len(p1) < 40:
        raise ValueError(L(f"Pochi dettagli in comune tra le due immagini ({len(p1)}). "
                           "Inquadra una scena con più trama e più luce.",
                           f"Too few details in common between the two images ({len(p1)}). "
                           "Frame a scene with more texture and more light."))
    if np.median(p1[:, 0] - p2[:, 0]) < 0:
        raise SwapNeeded()
    f, cx, cy = nominal_focal_px(w), w / 2, h / 2
    K1 = np.array([[f, 0, cx], [0, f, cy], [0, 0, 1.0]])

    def unpack(x):
        K2 = np.array([[f * x[2], 0, cx + dcx], [0, f * x[2], cy + x[3]], [0, 0, 1.0]])
        return cv2.Rodrigues(np.array([x[0], 0.0, x[1]]))[0], K2

    def res(x, a, b):
        rot, K2 = unpack(x)
        ya = (a[:, 1] - cy) / f
        r = np.stack([(b[:, 0] - K2[0, 2]) / K2[0, 0], (b[:, 1] - K2[1, 2]) / K2[1, 1], np.ones(len(b))], 1) @ rot.T
        return (ya - r[:, 1] / r[:, 2]) * f

    # quattro incognite della camera destra rispetto alla sinistra: beccheggio, rollio, rapporto tra le
    # focali e spostamento verticale del centro ottico (la lente non e' mai centrata sul sensore)
    o = least_squares(res, [0.0, 0.0, 1.0, 0.0], args=(p1, p2), loss="cauchy", f_scale=1.0)
    inl = np.abs(res(o.x, p1, p2)) < 2.0
    if inl.sum() < 30:
        raise ValueError(L("Le due immagini non si lasciano allineare: pochi punti coerenti. Riprova su un'altra scena.",
                           "The two images cannot be aligned: too few consistent points. Try again on another scene."))
    o = least_squares(res, o.x, args=(p1[inl], p2[inl]), loss="soft_l1", f_scale=1.0)
    x = o.x
    err = float(np.median(np.abs(res(x, p1[inl], p2[inl]))))
    rot, K2 = unpack(x)             # rot porta i raggi della camera destra nell'assetto della sinistra
    R = rot.T
    T = -R @ np.array([BASELINE_MM, 0.0, 0.0])
    meta = dict(n_matches=int(len(p1)), n_inliers=int(inl.sum()), resid_px=err,
                pitch_deg=float(np.degrees(x[0])), roll_deg=float(np.degrees(x[1])), focal_ratio=float(x[2]),
                dcy_px=float(x[3]), dcx_px=float(dcx), tared=bool(dcx), date=time.strftime("%Y-%m-%d %H:%M"))
    return Calib("quick", K1, np.zeros(5), K2, np.zeros(5), R, T, meta)


# ---------------------------------------------------------------- calibrazione con scacchiera

class ChessCollector:
    TARGET = 20      # viste consigliate
    MIN_VIEWS = 8
    GRID = (8, 6)    # celle della mappa di copertura

    def __init__(self, size, cols=9, rows=6, square_mm=25.0):
        self.size = size
        self.cols, self.rows, self.square_mm = int(cols), int(rows), float(square_mm)
        self.lock = threading.Lock()
        self.views = []                      # coppie (angoli sinistra, angoli destra), ciascuno N x 2
        self.running = False
        self.msg = ""
        self.found = (False, False)
        self.computing = False
        self.result = None                   # Calib dopo il calcolo
        self.error = None
        self._last = (None, None)
        self._prev = None
        self._last_cap = 0.0
        self._flash = 0.0
        self._pool = ThreadPoolExecutor(2)

    def configure(self, cols, rows, square_mm):
        cols, rows = int(cols), int(rows)
        with self.lock:
            if (cols, rows) != (self.cols, self.rows):
                self.views = []
            self.cols, self.rows, self.square_mm = cols, rows, float(square_mm)

    def reset(self):
        with self.lock:
            self.views, self.result, self.error, self.msg = [], None, None, ""

    def undo(self):
        with self.lock:
            if self.views:
                self.views.pop()

    def _detect(self, gray, accurate=False):
        flags = cv2.CALIB_CB_NORMALIZE_IMAGE | (cv2.CALIB_CB_ACCURACY if accurate else 0)
        ok, corners = cv2.findChessboardCornersSB(gray, (self.cols, self.rows), flags=flags)
        return corners.reshape(-1, 2) if ok else None

    def process(self, gray_l, gray_r):
        """Cerca la scacchiera nelle due immagini e decide se raccogliere la vista."""
        fl = self._pool.submit(self._detect, gray_l)
        cr = self._detect(gray_r)
        cl = fl.result()
        self.found = (cl is not None, cr is not None)
        if cl is not None and cr is not None and \
                np.linalg.norm(cl[0] - cr[0]) > np.linalg.norm(cl[0] - cr[-1]):
            cr = cr[::-1].copy()             # stessa numerazione degli angoli nelle due immagini
        self._last = (cl, cr)
        if not self.running:
            self.msg = ""
            return
        if cl is None or cr is None:
            self._prev = None
            if cl is None and cr is None:
                self.msg = L("Scacchiera non visibile. Deve essere intera in entrambe le immagini.",
                             "Chessboard not visible. It must be whole in both images.")
            else:
                self.msg = (L("Scacchiera visibile solo a sinistra: portala nel campo di entrambe.",
                              "Chessboard visible on the left only: bring it into the field of both cameras.")
                            if cl is not None else
                            L("Scacchiera visibile solo a destra: portala nel campo di entrambe.",
                              "Chessboard visible on the right only: bring it into the field of both cameras."))
            return
        prev, self._prev = self._prev, cl
        if prev is None or np.abs(cl - prev).mean() > 4.0:
            self.msg = L("Tieni ferma la scacchiera.", "Hold the chessboard still.")
            return
        w = self.size[0]
        with self.lock:
            novel = all(np.linalg.norm(cl - v[0], axis=1).mean() > 0.06 * w for v in self.views)
        if not novel:
            self.msg = L("Posizione già raccolta: sposta o inclina la scacchiera.",
                         "Position already collected: move or tilt the chessboard.")
            return
        if time.monotonic() - self._last_cap < 0.7:
            return
        fl = self._pool.submit(self._detect, gray_l, True)
        ar = self._detect(gray_r, True)
        al = fl.result()
        if al is None or ar is None:
            return
        if np.linalg.norm(al[0] - cl[0]) > np.linalg.norm(al[-1] - cl[0]):
            al = al[::-1].copy()
        if np.linalg.norm(ar[0] - cr[0]) > np.linalg.norm(ar[-1] - cr[0]):
            ar = ar[::-1].copy()
        with self.lock:
            self.views.append((al.astype(np.float32), ar.astype(np.float32)))
            n = len(self.views)
        self._last_cap = time.monotonic()
        self._flash = self._last_cap + 0.35
        self.msg = L(f"Vista {n} raccolta.", f"View {n} collected.")

    def coverage(self):
        gx, gy = self.GRID
        w, h = self.size
        cov = np.zeros((2, gy, gx), bool)
        with self.lock:
            for v in self.views:
                for i in (0, 1):
                    ix = np.clip((v[i][:, 0] / w * gx).astype(int), 0, gx - 1)
                    iy = np.clip((v[i][:, 1] / h * gy).astype(int), 0, gy - 1)
                    cov[i, iy, ix] = True
        return cov

    def draw(self, left, right):
        """Disegna copertura, viste raccolte e scacchiera corrente sulle due immagini."""
        gx, gy = self.GRID
        w, h = self.size
        cov = self.coverage()
        out = []
        with self.lock:
            outlines = [[v[i][[0, self.cols - 1, -1, -self.cols]] for v in self.views] for i in (0, 1)]
        for i, img in enumerate((left, right)):
            img = img.copy()
            tint = img.copy()
            for yy in range(gy):
                for xx in range(gx):
                    if cov[i, yy, xx]:
                        cv2.rectangle(tint, (xx * w // gx, yy * h // gy),
                                      ((xx + 1) * w // gx - 1, (yy + 1) * h // gy - 1), (90, 200, 90), -1)
            img = cv2.addWeighted(tint, 0.28, img, 0.72, 0)
            for quad in outlines[i]:
                cv2.polylines(img, [quad.astype(np.int32).reshape(-1, 1, 2)], True, (200, 230, 200), 1, cv2.LINE_AA)
            c = self._last[i]
            if c is not None:
                cv2.drawChessboardCorners(img, (self.cols, self.rows), c.reshape(-1, 1, 2).astype(np.float32), True)
            if time.monotonic() < self._flash:
                cv2.rectangle(img, (0, 0), (w - 1, h - 1), (255, 255, 255), 14)
            out.append(img)
        return out

    def state(self):
        with self.lock:
            n = len(self.views)
        cov = self.coverage()
        res = None
        if self.result is not None:
            res = {k: v for k, v in self.result.meta.items()}
        return dict(running=self.running, cols=self.cols, rows=self.rows, square_mm=self.square_mm, count=n,
                    target=self.TARGET, min_views=self.MIN_VIEWS, found=list(self.found), msg=self.msg,
                    coverage=float(cov.mean()), computing=self.computing, result=res, error=self.error)

    def compute_async(self, on_done):
        with self.lock:
            if self.computing or len(self.views) < self.MIN_VIEWS:
                return False
            self.computing, self.error = True, None
            views = list(self.views)
        threading.Thread(target=self._compute, args=(views, on_done), daemon=True).start()
        return True

    def _compute(self, views, on_done):
        try:
            calib = self._solve(views)
            self.result = calib
            on_done(calib)
        except Exception as exc:  # il messaggio arriva all'interfaccia
            self.error = join(L("Calcolo non riuscito: ", "Computation failed: "), of(exc))
        finally:
            self.computing = False

    def _solve(self, views):
        cols, rows, sq = self.cols, self.rows, self.square_mm
        objp = np.zeros((rows * cols, 3), np.float32)
        objp[:, :2] = np.mgrid[0:cols, 0:rows].T.reshape(-1, 2) * sq
        il = [v[0].reshape(-1, 1, 2) for v in views]
        ir = [v[1].reshape(-1, 1, 2) for v in views]
        swapped = bool(np.median([float((a - b)[:, 0, 0].mean()) for a, b in zip(il, ir)]) < 0)
        if swapped:
            il, ir = ir, il
        flags = cv2.CALIB_FIX_K3

        def single(pts):
            r = cv2.calibrateCameraExtended([objp] * len(pts), pts, self.size, None, None, flags=flags)
            return r[0], r[1], r[2], r[-1].ravel()

        rms1, K1, D1, pv1 = single(il)
        rms2, K2, D2, pv2 = single(ir)
        pv = np.maximum(pv1, pv2)
        keep = pv < max(1.0, 2.5 * float(np.median(pv)))
        dropped = int((~keep).sum())
        if dropped and keep.sum() >= self.MIN_VIEWS:
            il = [p for p, k in zip(il, keep) if k]
            ir = [p for p, k in zip(ir, keep) if k]
            rms1, K1, D1, _ = single(il)
            rms2, K2, D2, _ = single(ir)
        else:
            dropped = 0
        crit = (cv2.TERM_CRITERIA_EPS + cv2.TERM_CRITERIA_MAX_ITER, 200, 1e-7)
        rms, K1, D1, K2, D2, R, T, _, _ = cv2.stereoCalibrate(
            [objp] * len(il), il, ir, K1, D1, K2, D2, self.size, flags=cv2.CALIB_FIX_INTRINSIC, criteria=crit)
        meta = dict(rms=float(rms), rms_left=float(rms1), rms_right=float(rms2), n_views=len(il),
                    n_dropped=dropped, baseline_mm=float(np.linalg.norm(T)), f_left=float(K1[0, 0]),
                    f_right=float(K2[0, 0]), k1_left=float(D1.ravel()[0]), k1_right=float(D2.ravel()[0]),
                    board=[cols, rows], square_mm=sq, swapped=swapped, date=time.strftime("%Y-%m-%d %H:%M"))
        return Calib("chess", K1, D1, K2, D2, R, T, meta)


# ---------------------------------------------------------------- linea epipolare

TICKS_M = (0.3, 0.5, 1.0, 2.0, 5.0)


def epiline(rect, x, y, raw):
    """Dove puo' trovarsi, nell'immagine destra, il punto (x, y) dell'immagine sinistra.

    Il raggio che attraversa il pixel viene percorso da vicino a lontano e proiettato nella camera
    destra. Le tacche indicano dove cadrebbe il punto a distanze note.
    """
    c = rect.calib
    depths = np.geomspace(0.12, 80.0, 70)

    if raw:
        pn = cv2.undistortPoints(np.float64([[[x, y]]]), c.K1, c.D1).reshape(2)
        rvec = cv2.Rodrigues(c.R)[0]

        def proj(zs):
            zs = np.asarray(zs, float)
            pts = np.stack([pn[0] * zs, pn[1] * zs, zs], 1) * 1000.0
            out, _ = cv2.projectPoints(pts.reshape(-1, 1, 3), rvec, c.T.reshape(3, 1), c.K2, c.D2)
            return out.reshape(-1, 2)
    else:
        def proj(zs):
            zs = np.asarray(zs, float)
            return np.stack([x - rect.f * rect.Bm / zs, np.full_like(zs, y)], 1)

    pts = proj(depths)
    ticks = [dict(z=z, x=float(p[0]), y=float(p[1])) for z, p in zip(TICKS_M, proj(TICKS_M))]
    inf = proj([1e7])[0]
    return dict(points=np.round(pts, 1).tolist(), ticks=ticks, inf=[float(inf[0]), float(inf[1])])

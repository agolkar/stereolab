"""Disparita', profondita', misura di punti e nuvola di punti."""
import math
import struct
import time

import cv2
import numpy as np

SIGMA_D = 0.25      # errore di corrispondenza ipotizzato, in pixel (un quarto di pixel)
INVALID = (38, 34, 32)   # colore dei pixel senza misura (BGR)

ALGOS = ("bm", "sgbm", "gpu")


class Matcher:
    """Tre modi di calcolare la disparita': block matching, SGBM (CPU) e SGM su GPU (NVIDIA VPI)."""

    def __init__(self):
        self.p = dict(algo="sgbm", num_disp=96, block=5, uniq=10, speckle=True, half=False, conf=50)
        self._cache = {}
        self.gpu_ok = None       # None: non ancora provata
        self.gpu_error = None
        self._vpi = None

    def set(self, **kw):
        p = self.p
        if kw.get("algo") in ALGOS:
            p["algo"] = kw["algo"]
        if "num_disp" in kw:
            p["num_disp"] = int(min(256, max(16, round(float(kw["num_disp"]) / 16) * 16)))
        if "block" in kw:
            p["block"] = int(min(31, max(3, int(kw["block"]) | 1)))
        lo, hi = {"bm": (5, 31), "sgbm": (3, 15)}.get(p["algo"], (3, 31))      # gli stessi limiti del cursore nella pagina
        p["block"] = int(min(hi, max(lo, p["block"])))
        if "uniq" in kw:
            p["uniq"] = int(min(40, max(0, int(kw["uniq"]))))
        if "conf" in kw:
            p["conf"] = int(min(99, max(0, int(kw["conf"]))))
        for k in ("speckle", "half"):
            if k in kw:
                p[k] = bool(kw[k])
        return p

    def _cpu(self, algo, nd, block, uniq, speckle):
        key = (algo, nd, block, uniq, speckle)
        m = self._cache.get(key)
        if m is None:
            self._cache.clear()
            sw, sr = (100, 2) if speckle else (0, 0)
            if algo == "bm":
                m = cv2.StereoBM_create(nd, max(5, block))
                m.setUniquenessRatio(uniq)
                m.setSpeckleWindowSize(sw)
                m.setSpeckleRange(sr)
                m.setDisp12MaxDiff(1)
                m.setTextureThreshold(10)
            else:
                b = min(11, block)
                m = cv2.StereoSGBM_create(0, nd, b, 8 * b * b, 32 * b * b, 1, 31, uniq, sw, sr,
                                          cv2.STEREO_SGBM_MODE_SGBM_3WAY)
            self._cache[key] = m
        return m

    def _gpu(self, gl, gr, nd, uniq, conf_pct):
        if self._vpi is None:
            import vpi
            self._vpi = vpi
        vpi = self._vpi
        h, w = gl.shape
        with vpi.Backend.CUDA:
            conf = vpi.Image((w, h), vpi.Format.U16)
            out = vpi.stereodisp(vpi.asimage(gl), vpi.asimage(gr), out_confmap=conf, maxdisp=nd,
                                 conftype=vpi.ConfidenceType.RELATIVE,
                                 uniqueness=(1.0 - uniq / 200.0) if uniq > 0 else -1.0)
            d = out.cpu().astype(np.float32) / 32.0
            c = conf.cpu()
        d[(d >= nd) | (c < conf_pct / 100.0 * 65535)] = 0
        return d

    def compute(self, gl, gr):
        """Disparita' in pixel (float32) alla risoluzione delle immagini; 0 dove non c'e' misura."""
        p = self.p
        t = time.perf_counter()
        algo, nd = p["algo"], p["num_disp"]
        if algo == "gpu" and self.gpu_ok is not False:
            try:
                d = self._gpu(gl, gr, nd, p["uniq"], p["conf"])
                self.gpu_ok = True
                return d, (time.perf_counter() - t) * 1e3, "gpu"
            except Exception as exc:       # GPU o VPI non disponibili: si prosegue con SGBM
                self.gpu_ok, self.gpu_error = False, str(exc)
        if algo == "gpu":
            algo = "sgbm"
        if p["half"]:
            h, w = gl.shape
            a = cv2.resize(gl, (w // 2, h // 2), interpolation=cv2.INTER_AREA)
            b = cv2.resize(gr, (w // 2, h // 2), interpolation=cv2.INTER_AREA)
            nd2 = max(16, int(math.ceil(nd / 2 / 16)) * 16)
            raw = self._cpu(algo, nd2, p["block"], p["uniq"], p["speckle"]).compute(a, b)
            d = cv2.resize(raw.astype(np.float32) / 8.0, (w, h), interpolation=cv2.INTER_NEAREST)
        else:
            raw = self._cpu(algo, nd, p["block"], p["uniq"], p["speckle"]).compute(gl, gr)
            d = raw.astype(np.float32) / 16.0
        d[d <= 0] = 0
        return d, (time.perf_counter() - t) * 1e3, algo


def colorize_disp(disp, num_disp):
    """Colori caldi: disparita' grande, oggetto vicino."""
    v = cv2.applyColorMap(np.clip(disp * (255.0 / num_disp), 0, 255).astype(np.uint8), cv2.COLORMAP_TURBO)
    v[disp <= 0] = INVALID
    return v


def colorize_depth(disp, f, b_m, zmin, zmax):
    """Scala lineare in metri tra zmin e zmax: rosso vicino, blu lontano."""
    with np.errstate(divide="ignore"):
        z = np.where(disp > 0, (f * b_m) / np.maximum(disp, 1e-6), 0)
    t = 1.0 - (z - zmin) / max(1e-6, zmax - zmin)
    v = cv2.applyColorMap(np.clip(t * 255.0, 0, 255).astype(np.uint8), cv2.COLORMAP_TURBO)
    v[(disp <= 0) | (z > zmax) | (z < zmin)] = INVALID
    return v


def anaglyph(gl, gr):
    """Rosso dalla camera sinistra, ciano dalla destra (occhiali rosso-ciano)."""
    # le due camere espongono ciascuna per conto proprio: si pareggia la luminosita' media
    gr = cv2.convertScaleAbs(gr, alpha=float(gl.mean()) / max(1.0, float(gr.mean())))
    out = np.empty(gl.shape + (3,), np.uint8)
    out[:, :, 2] = gl
    out[:, :, 1] = gr
    out[:, :, 0] = gr
    return out


def probe_point(disp, x, y, f, b_m, cx, cy, win=4):
    """Misura in un punto: disparita' mediana in un riquadro di 9 x 9 pixel, poi triangolazione."""
    h, w = disp.shape
    x, y = int(round(x)), int(round(y))
    if not (0 <= x < w and 0 <= y < h):
        return None
    patch = disp[max(0, y - win): y + win + 1, max(0, x - win): x + win + 1]
    valid = patch[patch > 0]
    if valid.size < 0.3 * patch.size:
        return None
    d = float(np.median(valid))
    z = f * b_m / d
    X, Y = (x - cx) * z / f, (y - cy) * z / f
    rng = math.sqrt(X * X + Y * Y + z * z)
    sigma_z = z * z / (f * b_m) * SIGMA_D
    return dict(disp=d, z=z, X=X, Y=Y, range=rng, sigma=sigma_z * rng / z,
                spread=float(1.4826 * np.median(np.abs(valid - d))), valid=float(valid.size / patch.size))


def make_cloud(disp, bgr, f, b_m, cx, cy, step=3, zmin=0.2, zmax=6.0):
    """Punti 3D (metri, x a destra, y in basso, z in avanti) con il colore dell'immagine sinistra."""
    d = disp[::step, ::step]
    h, w = d.shape
    with np.errstate(divide="ignore"):
        z = np.where(d > 0, (f * b_m) / np.maximum(d, 1e-6), 0).astype(np.float32)
    m = (z >= zmin) & (z <= zmax)
    v, u = np.nonzero(m)
    zz = z[m]
    pts = np.empty((zz.size, 3), np.float32)
    pts[:, 0] = (u * step - cx) * zz / f
    pts[:, 1] = (v * step - cy) * zz / f
    pts[:, 2] = zz
    rgb = np.ascontiguousarray(bgr[::step, ::step][m][:, ::-1])
    return pts, rgb


def cloud_binary(pts, rgb):
    """Formato per il browser: numero di punti, poi xyz float32, poi rgb uint8."""
    return struct.pack("<I", len(pts)) + pts.tobytes() + rgb.tobytes()


def cloud_ply(pts, rgb):
    """File PLY binario (Polygon File Format), apribile con CloudCompare, MeshLab o Blender."""
    n = len(pts)
    header = ("ply\nformat binary_little_endian 1.0\ncomment Stereo Lab, IMX219-83 su Jetson\n"
              f"element vertex {n}\nproperty float x\nproperty float y\nproperty float z\n"
              "property uchar red\nproperty uchar green\nproperty uchar blue\nend_header\n").encode()
    rec = np.empty(n, dtype=[("p", "<f4", 3), ("c", "u1", 3)])
    # convenzione piu' comune nei visualizzatori: y in alto, z verso l'osservatore
    rec["p"] = pts * np.array([1, -1, -1], np.float32)
    rec["c"] = rgb
    return header + rec.tobytes()

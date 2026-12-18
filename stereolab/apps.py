"""Diagnosi e applicazioni costruite sulla mappa di disparita':
perche' un pixel non ha misura, vista dall'alto, allarme di prossimita', piano d'appoggio, altezze, misura di un oggetto.
"""
import math

import cv2
import numpy as np

from . import i18n as I
from .depth import INVALID
from .i18n import L

C_BAND, C_LOW, C_AMB = (165, 120, 70), (175, 70, 175), (45, 185, 240)     # BGR: blu, magenta, giallo
C_STOP, C_WARN, C_FREE = (60, 60, 225), (40, 170, 240), (110, 190, 90)    # rosso, ambra, verde


def geometry(disp, f, bm, cx, cy):
    """Coordinate 3D di ogni pixel in metri: X a destra, Y in basso, Z in avanti."""
    h, w = disp.shape
    valid = disp > 0
    z = np.zeros((h, w), np.float32)
    z[valid] = (f * bm) / disp[valid]
    xs = ((np.arange(w, dtype=np.float32) - cx) / f)[None, :]
    ys = ((np.arange(h, dtype=np.float32) - cy) / f)[:, None]
    return xs * z, ys * z, z, valid


TEX_MIN = 2.0     # sotto questa trama una misura non e' affidabile: allarme e vista dall'alto la ignorano


def texture(gray):
    """Trama in orizzontale: variazione media di luminosita' lungo la riga, su un riquadro di 9 pixel."""
    gx = cv2.Sobel(gray, cv2.CV_16S, 1, 0, ksize=3)
    return cv2.boxFilter(np.abs(gx).astype(np.float32), -1, (9, 9))


def level_rotation(up):
    """Rotazione minima che porta la direzione "alto" misurata (sistema della camera) sulla verticale (0, -1, 0)."""
    up = np.asarray(up, float)
    up = up / np.linalg.norm(up)
    t = np.array([0.0, -1.0, 0.0])
    k = np.cross(up, t)
    s, c = float(np.linalg.norm(k)), float(up @ t)
    if s < 1e-9:
        return np.eye(3)
    k /= s
    K = np.array([[0, -k[2], k[1]], [k[2], 0, -k[0]], [-k[1], k[0], 0]])
    return np.eye(3) + s * K + (1 - c) * (K @ K)


def rotate(R, X, Y, Z):
    """Applica la rotazione R a ogni punto."""
    R = R.astype(np.float32)
    return tuple(R[i, 0] * X + R[i, 1] * Y + R[i, 2] * Z for i in range(3))


def cause_map(gray, disp, num_disp, tex_thr=6.0, tex=None):
    """Perche' un pixel non ha misura.

    blu:     fuori dal campo della camera destra (banda sul bordo sinistro)
    magenta: senza trama in orizzontale, nulla da confrontare lungo la riga
    giallo:  trama presente, misura scartata: motivo ripetuto, bordo visibile a un occhio solo, riflesso
    """
    if tex is None:
        tex = texture(gray)
    invalid = disp <= 0
    band = np.zeros(disp.shape, bool)
    band[:, :num_disp] = True
    low = tex < tex_thr
    c_band, c_low, c_amb = invalid & band, invalid & ~band & low, invalid & ~band & ~low
    out = cv2.cvtColor(cv2.convertScaleAbs(gray, alpha=0.6), cv2.COLOR_GRAY2BGR)
    out[c_band], out[c_low], out[c_amb] = C_BAND, C_LOW, C_AMB
    stats = dict(valid=float(1 - invalid.mean()), band=float(c_band.mean()), low=float(c_low.mean()),
                 amb=float(c_amb.mean()), risky=float((~invalid & low).mean()))
    return out, stats


def proximity(X, Y, Z, valid, half_w, stop, warn, plane=None):
    """Ostacolo piu' vicino nel corridoio davanti alla camera, largo 2 * half_w.

    Con un piano d'appoggio noto conta tutto cio' che sporge piu' di 5 cm dal piano.
    Senza piano conta la fascia tra 60 cm sopra e 30 cm sotto la camera. Y e' la verticale vera se i punti
    arrivano raddrizzati con il sensore inerziale, altrimenti l'asse verticale dell'immagine.
    """
    m = valid & (np.abs(X) < half_w) & (Z > 0.15)
    if plane is not None:
        hgt = plane["n"][0] * X + plane["n"][1] * Y + plane["n"][2] * Z + plane["d"]
        m &= (hgt > 0.05) & (hgt < 1.8)
    else:
        m &= (Y > -0.6) & (Y < 0.3)
    z = Z[m]
    if z.size < 200:
        return dict(nearest=None, state="libero", n=int(z.size)), m
    nearest = float(np.percentile(z, 2))
    state = "stop" if nearest < stop else ("attenzione" if nearest < warn else "libero")
    return dict(nearest=nearest, state=state, n=int(z.size)), m


def proximity_view(bgr, Z, mask, stop, warn):
    """Immagine sinistra con gli ostacoli del corridoio colorati: rosso entro la distanza di arresto, ambra entro quella di attenzione."""
    out = bgr.copy()
    red, amb = mask & (Z < stop), mask & (Z >= stop) & (Z < warn)
    out[red] = (0.45 * out[red] + 0.55 * np.array(C_STOP)).astype(np.uint8)
    out[amb] = (0.5 * out[amb] + 0.5 * np.array(C_WARN)).astype(np.uint8)
    return out


def topdown(X, Y, Z, valid, zmax, hfov_deg, zones=None, plane=None, size=(820, 616)):
    """Vista dall'alto: la camera e' in basso al centro e guarda verso l'alto. Archi: un metro ciascuno.

    Con un piano d'appoggio noto si disegna solo cio' che sporge dal piano, cosi' il pavimento non copre gli ostacoli.
    """
    w, h = size
    scale = h * 0.92 / zmax
    ox, oy = w / 2.0, h * 0.96
    m = valid & (Z < zmax) & (Z > 0.1)
    if plane is not None:
        hgt = plane["n"][0] * X + plane["n"][1] * Y + plane["n"][2] * Z + plane["d"]
        m &= (hgt > 0.04) & (hgt < 2.0)
    else:
        m &= (Y > -1.2) & (Y < 0.8)
    px = np.round(ox + X[m] * scale).astype(np.int32)
    py = np.round(oy - Z[m] * scale).astype(np.int32)
    ok = (px >= 0) & (px < w) & (py >= 0) & (py < h)
    acc = np.bincount(py[ok] * w + px[ok], minlength=w * h).reshape(h, w).astype(np.float32)
    acc = cv2.GaussianBlur(acc, (0, 0), 1.3)
    v = np.clip(np.log1p(acc) / math.log1p(6.0), 0, 1)
    img = np.empty((h, w, 3), np.float32)
    for c, (base, top) in enumerate(((23, 215), (19, 228), (14, 236))):
        img[:, :, c] = base + v * (top - base)
    img = img.astype(np.uint8)
    half = math.radians(hfov_deg / 2)
    grid = (96, 88, 80)
    for r in range(1, int(zmax + 1e-6) + 1):
        rad = int(round(r * scale))
        cv2.ellipse(img, (int(ox), int(oy)), (rad, rad), 0, -90 - math.degrees(half), -90 + math.degrees(half), grid, 1, cv2.LINE_AA)
        cv2.putText(img, f"{r} m", (int(ox) + 6, int(oy) - rad - 5), cv2.FONT_HERSHEY_SIMPLEX, 0.5, (175, 168, 160), 1, cv2.LINE_AA)
    for s in (-1, 1):
        cv2.line(img, (int(ox), int(oy)), (int(ox + s * zmax * scale * math.sin(half)), int(oy - zmax * scale * math.cos(half))), grid, 1, cv2.LINE_AA)
    if zones:
        hw, stop, warn = zones["half_w"], zones["stop"], zones["warn"]
        x0, x1 = int(ox - hw * scale), int(ox + hw * scale)
        for dist, col in ((warn, C_WARN), (stop, C_STOP)):
            y = int(oy - dist * scale)
            tint = img.copy()
            cv2.rectangle(tint, (x0, y), (x1, int(oy)), col, -1)
            img = cv2.addWeighted(tint, 0.16, img, 0.84, 0)
            cv2.line(img, (x0, y), (x1, y), col, 2, cv2.LINE_AA)
        far = int(oy - min(zmax, warn * 1.6) * scale)
        cv2.line(img, (x0, int(oy)), (x0, far), (150, 150, 150), 1, cv2.LINE_AA)
        cv2.line(img, (x1, int(oy)), (x1, far), (150, 150, 150), 1, cv2.LINE_AA)
        if zones.get("nearest") is not None:
            col = {"stop": C_STOP, "attenzione": C_WARN}.get(zones["state"], C_FREE)
            y = int(oy - zones["nearest"] * scale)
            cv2.line(img, (x0 - 14, y), (x1 + 14, y), col, 3, cv2.LINE_AA)
            cv2.putText(img, I.meters(zones['nearest']), (x1 + 20, y + 5), cv2.FONT_HERSHEY_SIMPLEX, 0.6, col, 2, cv2.LINE_AA)
    cv2.circle(img, (int(ox), int(oy)), 5, (60, 190, 245), -1, cv2.LINE_AA)
    return img


def fit_plane(X, Y, Z, valid, rng, zmax=4.0, iters=140):
    """Piano piu' esteso della scena (RANSAC). Risultato: normale n rivolta verso la camera e d, con n.p + d = altezza sul piano."""
    m = valid & (Z < zmax) & (Z > 0.15)
    P = np.stack([X[m], Y[m], Z[m]], 1)
    if len(P) < 1500:
        return None
    P = P[:: max(1, len(P) // 6000)].astype(np.float64)
    tol = np.maximum(0.012, 0.006 * P[:, 2] ** 2)        # il rumore di profondita' cresce con il quadrato della distanza
    idx = rng.integers(0, len(P), (iters, 3))
    a, b, c = P[idx[:, 0]], P[idx[:, 1]], P[idx[:, 2]]
    n = np.cross(b - a, c - a)
    norm = np.linalg.norm(n, axis=1)
    ok = norm > 1e-9
    n, a = n[ok] / norm[ok, None], a[ok]
    d = -(n * a).sum(1)
    counts = (np.abs(P @ n.T + d) < tol[:, None]).sum(0)
    k = int(np.argmax(counts))
    inl = np.abs(P @ n[k] + d[k]) < tol
    if inl.sum() < 400 or inl.mean() < 0.15:      # un piano d'appoggio occupa una buona parte della scena
        return None
    Q = P[inl]
    c0 = Q.mean(0)
    nn = np.linalg.svd(Q - c0, full_matrices=False)[2][2]
    dd = -float(nn @ c0)
    if dd < 0:                         # la camera (origine) deve stare dal lato positivo
        nn, dd = -nn, -dd
    return dict(n=nn, d=dd, inliers=float(inl.mean()), count=int(inl.sum()))


def plane_info(p):
    """Grandezze leggibili: distanza della camera dal piano e inclinazione dell'asse ottico rispetto al piano."""
    tilt = math.degrees(math.asin(min(1.0, abs(float(p["n"][2])))))
    return dict(ok=True, height=float(p["d"]), tilt_deg=tilt, inliers=p["inliers"],
                kind=L("piano orizzontale", "horizontal plane") if abs(p["n"][1]) > 0.6
                else L("piano verticale o inclinato", "vertical or tilted plane"))


def height_map(X, Y, Z, valid, p, hmax=0.5):
    """Altezza di ogni pixel sul piano, a colori da 0 a hmax. Il piano stesso e' grigio-verde."""
    hgt = (p["n"][0] * X + p["n"][1] * Y + p["n"][2] * Z + p["d"]).astype(np.float32)
    v = cv2.applyColorMap(np.clip(hgt * (255.0 / hmax), 0, 255).astype(np.uint8), cv2.COLORMAP_TURBO)
    v[np.abs(hgt) < 0.015] = (96, 112, 92)
    v[hgt <= -0.015] = (70, 64, 60)
    v[~valid] = INVALID
    return v, hgt


def measure_box(X, Y, Z, valid, hgt, p, click, f, cx, cy, hmin=0.02):
    """Misura l'oggetto appoggiato sul piano nel punto scelto: lunghezza, larghezza, altezza.

    L'oggetto e' l'insieme connesso di pixel che sporgono dal piano attorno al clic. La base e' il
    rettangolo di area minima che lo contiene, visto lungo la normale al piano.
    """
    mask = (valid & (hgt > hmin)).astype(np.uint8)
    num, lab = cv2.connectedComponents(mask, connectivity=4)
    x, y = int(round(click[0])), int(round(click[1]))
    h, w = mask.shape
    if not (0 <= x < w and 0 <= y < h):
        return None
    k = int(lab[y, x])
    if k == 0:                         # clic appena fuori: si cerca l'oggetto entro 12 pixel
        win = lab[max(0, y - 12): y + 13, max(0, x - 12): x + 13]
        vals = win[win > 0]
        if vals.size == 0:
            return None
        k = int(np.bincount(vals).argmax())
    comp = lab == k
    if comp.sum() < 150:
        return None
    P = np.stack([X[comp], Y[comp], Z[comp]], 1).astype(np.float64)
    hh = hgt[comp]
    n = np.asarray(p["n"], float)
    e1 = np.cross(n, [0.0, 0.0, 1.0])
    if np.linalg.norm(e1) < 1e-3:
        e1 = np.cross(n, [1.0, 0.0, 0.0])
    e1 /= np.linalg.norm(e1)
    e2 = np.cross(n, e1)
    uv = np.stack([P @ e1, P @ e2], 1).astype(np.float32)
    sub = np.ascontiguousarray(uv[:: max(1, len(uv) // 4000)]).reshape(-1, 1, 2)
    ang = cv2.minAreaRect(sub)[2]
    a = math.radians(ang)
    a1, a2 = np.array([math.cos(a), math.sin(a)]), np.array([-math.sin(a), math.cos(a)])
    s1, s2 = uv @ a1, uv @ a2
    lo1, hi1 = np.percentile(s1, (1, 99))
    lo2, hi2 = np.percentile(s2, (1, 99))
    height = float(np.percentile(hh, 95))
    length, width = sorted((float(hi1 - lo1), float(hi2 - lo2)), reverse=True)
    p0 = -p["d"] * n
    corners = []
    for hz in (0.0, height):
        for (u, v) in ((lo1, lo2), (hi1, lo2), (hi1, hi2), (lo1, hi2)):
            q = (u * a1[0] + v * a2[0]) * e1 + (u * a1[1] + v * a2[1]) * e2 + p0 + hz * n
            corners.append([float(f * q[0] / q[2] + cx), float(f * q[1] / q[2] + cy)] if q[2] > 0.05 else None)
    if any(c is None for c in corners):
        return None
    return dict(length=length, width=width, height=height, n=int(comp.sum()), corners=corners,
                dist=float(np.median(P[:, 2])))

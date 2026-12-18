#!/usr/bin/env python3
"""Verifica degli assi del sensore inerziale con la scena.

Gli spigoli verticali di una stanza (porte, armadi, pareti) convergono nell'immagine verso un punto di fuga.
La direzione di quel punto e' la verticale vista dalla camera, ricavata dalla sola immagine. Lo script la
confronta con la direzione "alto" data dal sensore: se l'angolo tra le due e' di pochi gradi, gli assi sono giusti.

Uso, a Stereo Lab acceso, con il capitolo 12 aperto in un browser (cosi' camere e sensore sono attivi)
e con la camera ferma davanti a spigoli verticali:
    python3 tools/vertical_check.py [http://127.0.0.1:8090]

English: checks the axes of the inertial sensor against the scene. The vertical edges of a room converge in the
image towards a vanishing point, whose direction is the vertical as seen by the camera. The script compares it with
the "up" direction given by the sensor: a few degrees between the two mean the axes are right.
Run it with Stereo Lab started and chapter 12 open in a browser, so that cameras and sensor are active.
"""
import json
import math
import sys
import urllib.request

import cv2
import numpy as np


def vertical_from_image(gray, f, cx, cy, seed=3):
    """Direzione della verticale nel sistema della camera (x a destra, y in basso, z in avanti), verso l'alto."""
    lsd = cv2.createLineSegmentDetector(cv2.LSD_REFINE_STD)
    segs = lsd.detect(gray)[0]
    if segs is None:
        return None
    segs = segs.reshape(-1, 4)
    d = segs[:, 2:] - segs[:, :2]
    length = np.hypot(d[:, 0], d[:, 1])
    ang = np.degrees(np.arctan2(np.abs(d[:, 0]), np.abs(d[:, 1])))       # 0: verticale nell'immagine
    keep = (length > 45) & (ang < 40)
    segs, length = segs[keep], length[keep]
    if len(segs) < 8:
        return None
    a = np.column_stack([(segs[:, 0] - cx) / f, (segs[:, 1] - cy) / f, np.ones(len(segs))])
    b = np.column_stack([(segs[:, 2] - cx) / f, (segs[:, 3] - cy) / f, np.ones(len(segs))])
    lines = np.cross(a, b)
    lines /= np.linalg.norm(lines, axis=1)[:, None]         # normale al piano che contiene il segmento e il centro ottico
    rng = np.random.default_rng(seed)
    best, best_score = None, -1.0
    for _ in range(600):
        i, j = rng.integers(0, len(lines), 2)
        v = np.cross(lines[i], lines[j])
        n = np.linalg.norm(v)
        if n < 1e-6:
            continue
        v /= n
        err = np.degrees(np.arcsin(np.clip(np.abs(lines @ v), 0, 1)))
        score = float(length[err < 1.0].sum())
        if score > best_score:
            best, best_score = v, score
    err = np.degrees(np.arcsin(np.clip(np.abs(lines @ best), 0, 1)))
    inl = err < 1.0
    v = np.linalg.svd(lines[inl] * length[inl, None], full_matrices=False)[2][2]
    if v[1] > 0:                                             # verso l'alto: y negativa
        v = -v
    return dict(up=v, segments=int(len(segs)), inliers=int(inl.sum()), segs=segs[inl])


def main():
    base = sys.argv[1] if len(sys.argv) > 1 else "http://127.0.0.1:8090"
    hint = ("Apri il capitolo 12 di Stereo Lab in un browser e riprova / "
            "open chapter 12 of Stereo Lab in a browser and try again.")
    try:
        st = json.load(urllib.request.urlopen(base + "/api/status", timeout=5))
        raw = urllib.request.urlopen(base + "/api/snapshot?view=rect_left", timeout=10).read()
    except (OSError, ValueError) as exc:
        print(f"Stereo Lab non risponde o le camere sono ferme / Stereo Lab does not answer or the cameras are idle ({exc}).")
        print(hint)
        return 1
    img = cv2.imdecode(np.frombuffer(raw, np.uint8), cv2.IMREAD_GRAYSCALE)
    c = st["calib"]
    res = vertical_from_image(img, c["f"], c["cx"], c["cy"])
    if res is None:
        print("Spigoli verticali insufficienti: inquadra una porta, un armadio o lo spigolo di una parete.")
        print("Not enough vertical edges: frame a door, a cabinet or the edge of a wall.")
        return 1
    u = res["up"]
    pitch, roll = math.degrees(math.asin(u[2])), math.degrees(math.atan2(u[0], -u[1]))
    print(f"Dall'immagine / from the image: inclinazione / pitch {pitch:+.1f}°, rollio / roll {roll:+.1f}° "
          f"({res['inliers']} spigoli concordi su / consistent edges out of {res['segments']})")
    imu = st.get("imu") or {}
    if not imu.get("ok"):
        err = imu.get("err")
        if isinstance(err, dict):
            err = f"{err.get('it')} / {err.get('en')}"
        print("Sensore inerziale non attivo / inertial sensor not active." + (f" {err}" if err else ""))
        print(hint)
        return 1
    print(f"Dal sensore / from the sensor: inclinazione / pitch {imu['pitch']:+.1f}°, rollio / roll {imu['roll']:+.1f}°")
    ang = math.degrees(math.acos(max(-1.0, min(1.0, float(np.dot(u, imu["up"]))))))
    print(f"Angolo tra le due verticali / angle between the two verticals: {ang:.1f}°.")
    print("Assi corretti / axes correct." if ang < 5 else
          "Assi da tarare: usa la taratura a due pose nel capitolo 12 / axes to calibrate: use the two-pose calibration in chapter 12.")
    return 0


if __name__ == "__main__":
    sys.exit(main())

"""Iterazioni 2 e 3: legge dell'errore, cause di mancata misura, applicazioni, reti neurali, sensore inerziale.

Tutto resta calcolato su richiesta: una funzione lavora solo se una vista la mostra o se la pagina
l'ha accesa come "funzione" (features).
"""
import json
import math
import os
import time

import cv2
import numpy as np

from . import apps as A
from . import depth as D
from . import i18n as I
from . import neural as N
from .i18n import L
from .imu import Imu

VIEWS = {"cause", "topdown", "prox", "height", "mono", "fused"}
FEATURES = {"objects", "prox", "plane", "cause", "mono", "imu"}
NO_NET = L("Rete non installata", "Network not installed")


def _note(img, text):
    """Immagine scurita con una riga di avviso, nella lingua dell'ultima pagina aperta."""
    out = cv2.convertScaleAbs(img, alpha=0.45)
    cv2.putText(out, I.img(text), (24, out.shape[0] // 2), cv2.FONT_HERSHEY_SIMPLEX, 0.7, (235, 235, 235), 2, cv2.LINE_AA)
    return out


class Extra:
    def __init__(self, lab):
        self.lab = lab
        self.features = set()
        self.app = dict(stop=0.6, warn=1.2, half_w=0.4, tex_thr=6.0, hmax=0.5, conf=0.35, top_zmax=5.0, level=True)
        self.box_click = None
        self.plane, self._plane_t, self._plane_miss = None, 0.0, 0
        self.rng = np.random.default_rng(7)
        self.yolo, self.yolo_err = None, None
        self.mono, self.mono_err = None, None
        self.imu = Imu(lab.data_dir)
        self.imu.start()
        self._views, self._views_t = (), 0.0
        self.errlog_path = os.path.join(lab.data_dir, "errlog.json")
        try:
            with open(self.errlog_path) as f:
                self.errlog = json.load(f)
        except (OSError, ValueError):
            self.errlog = []
        self.resync = dict(active=False, phase=None, tries=0, max=0, target=3.0, log=[], t=0.0)

    # ------------------------------------------------------------ grandezze di una coppia, calcolate una volta
    def geom(self, pr):
        r = pr.rect_obj
        return pr._get("geom", lambda: A.geometry(pr.disp[0], r.f, r.Bm, r.cx, r.cy))

    def tex(self, pr):
        return pr._get("tex", lambda: A.texture(pr.gray[0]))

    def cause(self, pr):
        return pr._get("cause", lambda: A.cause_map(pr.gray[0], pr.disp[0], self.lab.matcher.p["num_disp"],
                                                    self.app["tex_thr"], self.tex(pr)))

    def frame(self, pr):
        """Punti 3D per allarme e vista dall'alto: solo misure con un minimo di trama e, con il sensore
        inerziale attivo, sistema raddrizzato (Y lungo la verticale, Z distanza in orizzontale)."""
        def run():
            X, Y, Z, valid = self.geom(pr)
            R = None
            if self.app["level"] and self.imu.ok:      # ok: il sensore sta dando letture valide
                R = A.level_rotation(self.imu.up_cam())
                X, Y, Z = A.rotate(R, X, Y, Z)
            return X, Y, Z, valid & (self.tex(pr) >= A.TEX_MIN), R
        return pr._get("frame", run)

    def ground(self, pr, now, R):
        """Piano d'appoggio se e' un pavimento: orizzontale e sotto la camera, espresso nel sistema dei punti."""
        p = self.get_plane(pr, now)
        if p is None:
            return None
        n = p["n"] if R is None else R @ p["n"]
        if n[1] > (-0.6 if R is None else -0.9):
            return None
        return dict(n=n, d=p["d"])

    def get_plane(self, pr, now):
        """Piano d'appoggio, ricalcolato circa due volte al secondo e ammorbidito tra una stima e l'altra."""
        if now - self._plane_t > 0.45 and not pr.has("plane_done"):
            pr._c["plane_done"] = True
            self._plane_t = now
            new = A.fit_plane(*self.geom(pr), self.rng)
            if new is None:
                self._plane_miss += 1
                if self._plane_miss > 4:
                    self.plane = None
            else:
                self._plane_miss = 0
                old = self.plane
                if old is not None and float(old["n"] @ new["n"]) > 0.994 and abs(old["d"] - new["d"]) < 0.08:
                    n = 0.6 * old["n"] + 0.4 * new["n"]
                    new = dict(new, n=n / np.linalg.norm(n), d=0.6 * old["d"] + 0.4 * new["d"])
                self.plane = new
        return self.plane

    def prox(self, pr, now):
        def run():
            X, Y, Z, ok, R = self.frame(pr)
            ground = self.ground(pr, now, R)
            info, mask = A.proximity(X, Y, Z, ok, self.app["half_w"], self.app["stop"], self.app["warn"], ground)
            info.update(ground=ground is not None, level=R is not None)
            return info, mask
        return pr._get("prox", run)

    def heights(self, pr, now):
        def run():
            p = self.get_plane(pr, now)
            if p is None:
                return None
            X, Y, Z, valid = self.geom(pr)
            return A.height_map(X, Y, Z, valid, p, self.app["hmax"]) + (p,)
        return pr._get("heights", run)

    def rel(self, pr):
        """Uscita della rete a una sola camera sull'immagine sinistra rettificata."""
        def run():
            if self.mono is None and self.mono_err is None:
                try:
                    self.mono = N.MonoDepth()
                except Exception as exc:
                    self.mono_err = I.of(exc)
            return None if self.mono is None else self.mono.infer(pr.rect[0])
        return pr._get("rel", run)

    def fused(self, pr):
        def run():
            rel = self.rel(pr)
            return None if rel is None else N.fuse(rel, pr.disp[0])
        return pr._get("fused", run)

    def objects(self, pr):
        def run():
            if self.yolo is None and self.yolo_err is None:
                try:
                    self.yolo = N.Yolo()
                except Exception as exc:
                    self.yolo_err = I.of(exc)
            if self.yolo is None:
                return []
            dets = self.yolo.detect(pr.rect[0], self.app["conf"])[:20]
            disp, r = pr.disp[0], pr.rect_obj
            for d in dets:                       # distanza: disparita' mediana nella parte centrale del riquadro
                w, h = d["x2"] - d["x1"], d["y2"] - d["y1"]
                x1, x2 = int(d["x1"] + 0.25 * w), int(d["x2"] - 0.25 * w) + 1
                y1, y2 = int(d["y1"] + 0.25 * h), int(d["y2"] - 0.25 * h) + 1
                v = disp[y1:y2, x1:x2]
                v = v[v > 0]
                d["dist"] = float(r.f * r.Bm / np.median(v)) if v.size > 12 else None
            return dets
        return pr._get("objects", run)

    # ------------------------------------------------------------ viste
    def view(self, pr, name):
        lab, now, r = self.lab, time.monotonic(), pr.rect_obj
        if name == "cause":
            return self.cause(pr)[0]
        if name == "prox":
            info, mask = self.prox(pr, now)
            return A.proximity_view(pr.rect[0], self.frame(pr)[2], mask, self.app["stop"], self.app["warn"])
        if name == "topdown":
            zones = None
            if "prox" in self.features:
                info, _ = self.prox(pr, now)
                zones = dict(half_w=self.app["half_w"], stop=self.app["stop"], warn=self.app["warn"],
                             nearest=info["nearest"], state=info["state"])
            X, Y, Z, ok, R = self.frame(pr)
            return A.topdown(X, Y, Z, ok, self.app["top_zmax"], r.hfov_deg, zones, self.ground(pr, now, R))
        if name == "height":
            hm = self.heights(pr, now)
            return _note(pr.rect[0], L("Piano non trovato: inquadra un tavolo o il pavimento",
                                         "No plane found: frame a table or the floor")) if hm is None else hm[0]
        if name == "mono":
            rel = self.rel(pr)
            return _note(pr.rect[0], NO_NET) if rel is None else N.colorize_rel(rel)
        if name == "fused":
            fu = self.fused(pr)
            if fu is None:
                return _note(pr.rect[0], NO_NET if self.mono is None else
                             L("Poche misure stereo per l'aggancio", "Too few stereo measurements for the fit"))
            return D.colorize_depth(fu["disp"], r.f, r.Bm, lab.zmin, lab.zmax)
        return None

    # ------------------------------------------------------------ dopo ogni coppia: stato per la pagina
    def imu_needed(self):
        """Il sensore inerziale serve se una pagina lo chiede o se allarme e vista dall'alto vanno raddrizzati."""
        views = self._views if time.monotonic() - self._views_t < 2.0 else ()
        return "imu" in self.features or bool(
            self.app["level"] and ("prox" in self.features or {"prox", "topdown"} & set(views)))

    def standby(self):
        """Nessuna pagina aperta: funzioni spente e sensore inerziale a riposo."""
        self.features = set()
        self._views = ()
        self.imu.set_active(False)

    def after_frame(self, pr, st, now, active):
        self._views, self._views_t = tuple(active), time.monotonic()
        need = self.features | set(active)
        r = pr.rect_obj
        if "objects" in need:
            st["objects"] = self.objects(pr)
            st["yolo"] = dict(ok=self.yolo is not None, err=self.yolo_err, ms=self.yolo.ms if self.yolo else None,
                              path=self.yolo.path.replace(os.path.expanduser("~"), "~") if self.yolo else None)
        if need & {"prox", "topdown"} and ("prox" in need or "prox" in self.features):
            st["prox"] = dict(self.prox(pr, now)[0])
        if need & {"plane", "height"}:
            hm = self.heights(pr, now)
            st["plane"] = dict(ok=False) if hm is None else A.plane_info(hm[2])
            if hm is not None and self.box_click is not None:
                X, Y, Z, valid = self.geom(pr)
                box = A.measure_box(X, Y, Z, valid, hm[1], hm[2], self.box_click, r.f, r.cx, r.cy)
                st["box"] = dict(box or {}, ok=box is not None, x=self.box_click[0], y=self.box_click[1])
        if need & {"cause"}:
            st["cause"] = self.cause(pr)[1]
        if need & {"mono", "fused"}:
            fu = self.fused(pr)
            st["neural"] = dict(ok=self.mono is not None, err=self.mono_err, ms=self.mono.ms if self.mono else None)
            if fu is not None:
                st["neural"].update(a=fu["a"], b=fu["b"], rmse=fu["rmse"], inliers=fu["inliers"],
                                    dense=float((fu["disp"] > 0).mean()))
                for p in st.get("probes", []):      # nei punti scelti: profondita' dalla mappa densa
                    x, y = int(round(p["x"])), int(round(p["y"]))
                    d = float(fu["disp"][y, x])
                    p["fused_z"] = (r.f * r.Bm / d) if d > 0 else None
        return pr._c.get("fused")

    def base_status(self):
        """Parte dello stato che non dipende dalle immagini: resta disponibile anche a camere ferme."""
        rs = self.resync
        self.imu.set_active(self.imu_needed())
        return dict(imu=self.imu.status(), app=dict(self.app), features=sorted(self.features), errlog=self.errlog[-60:],
                    resync=dict(active=rs["active"], tries=rs["tries"], max=rs["max"], log=rs["log"][-10:], target=rs["target"]))

    # ------------------------------------------------------------ riavvio delle camere per cambiare il ritardo tra gli scatti
    def tick(self, now):
        rs, cam = self.resync, self.lab.cam
        if not rs["active"]:
            return
        if rs["phase"] == "restart":
            cam.stop()
            cam.start()
            rs.update(phase="measure", t=now + 2.2, tries=rs["tries"] + 1)
        elif now >= rs["t"]:
            dt, _ = cam.dt_stats()
            rs["log"].append(dt)
            if (dt is not None and dt <= rs["target"]) or rs["tries"] >= rs["max"]:
                rs["active"] = False
            else:
                rs["phase"] = "restart"

    # ------------------------------------------------------------ comandi dalla pagina
    def post(self, path, body):
        lab = self.lab
        if path == "/api/features":
            self.features = {f for f in body.get("set", []) if f in FEATURES}
            return dict(ok=True, features=sorted(self.features))
        if path == "/api/app":
            lim = dict(stop=(0.2, 5), warn=(0.3, 8), half_w=(0.1, 2), tex_thr=(1, 40), hmax=(0.05, 3), conf=(0.1, 0.9), top_zmax=(1, 15))
            for k, (lo, hi) in lim.items():
                if k in body:
                    self.app[k] = float(min(hi, max(lo, float(body[k]))))
            self.app["warn"] = max(self.app["warn"], self.app["stop"] + 0.1)
            if "level" in body:
                self.app["level"] = bool(body["level"])
            if "box" in body:
                b = body["box"]
                self.box_click = None if not b else (float(b[0]), float(b[1]))
            return dict(ok=True, app=self.app)
        if path == "/api/errlog":
            act = body.get("action")
            if act == "clear":
                self.errlog = []
            elif act == "undo":
                self.errlog = self.errlog[:-1]
            elif act == "add":
                if not lab.probes or len(lab.probes[0]["dh"]) < 10:
                    return dict(ok=False, error=L("Fai clic sul bersaglio e attendi una lettura stabile, poi registra.",
                                                  "Click the target and wait for a stable reading, then record."))
                p = lab.probes[0]
                h = np.asarray(p["hist"])
                rng = np.linalg.norm(h, axis=1)
                d = float(np.median(p["dh"]))
                r = lab.rect
                z = float(np.median(h[:, 2]))
                true_m = body.get("true_m")
                true_m = float(true_m) if true_m not in (None, "") else None
                if true_m is not None and not 0.1 <= true_m <= 30:
                    return dict(ok=False, error=L("La distanza vera deve stare tra 0,1 e 30 metri.",
                                                  "The true distance must be between 0.1 and 30 metres."))
                self.errlog.append(dict(
                    t=time.strftime("%H:%M:%S"), true_m=true_m, meas_m=float(np.median(rng)), z=z, disp=d,
                    noise=float(rng.std()), disp_noise=float(np.std(p["dh"])),
                    sigma=float(z * z / (r.f * r.Bm) * D.SIGMA_D), fB=float(r.f * r.Bm),
                    algo=lab.matcher.p["algo"], calib=r.calib.source))
            with open(self.errlog_path, "w") as f:
                json.dump(self.errlog, f)
            return dict(ok=True, n=len(self.errlog))
        if path == "/api/resync":
            tries = int(min(10, max(1, int(body.get("tries", 1)))))
            self.resync = dict(active=True, phase="restart", tries=0, max=tries, log=[],
                               target=float(body.get("target", 3.0)), t=0.0)
            return dict(ok=True)
        if path == "/api/imu":
            err = self.imu.set_pose(str(body.get("action")))
            return dict(ok=err is None, error=err, imu=self.imu.status())
        return None

    def errlog_csv(self, lang="it"):
        """Letture del capitolo 6. In italiano: punto e virgola e virgola decimale. In inglese: virgola e punto."""
        en = lang == "en"
        sep = "," if en else ";"
        head = ("time,true distance m,measured distance m,depth Z m,disparity px,noise m,disparity noise px,"
                "theoretical uncertainty m,algorithm,calibration" if en else
                "ora;distanza vera m;distanza misurata m;profondita Z m;disparita px;rumore m;rumore disparita px;"
                "incertezza teorica m;algoritmo;calibrazione")
        rows = [head]
        for e in self.errlog:
            f = lambda v, n=4: "" if v is None else (f"{v:.{n}f}" if en else f"{v:.{n}f}".replace(".", ","))
            rows.append(sep.join([e["t"], f(e["true_m"], 3), f(e["meas_m"]), f(e["z"]), f(e["disp"], 2), f(e["noise"]),
                                  f(e["disp_noise"], 3), f(e["sigma"]), e["algo"], e["calib"]]))
        return ("\n".join(rows) + "\n").encode("utf-8-sig")

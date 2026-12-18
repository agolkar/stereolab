"""Reti neurali con TensorRT, senza PyTorch.

- Yolo: riconoscimento di oggetti (80 classi COCO) da un motore TensorRT con uscita 84 x 8400.
- MonoDepth: profondita' da una sola immagine (Depth Anything V2 Small).

La memoria della GPU si gestisce con libcudart tramite ctypes: nessun pacchetto in piu'.
"""
import ctypes
import os
import time

import cv2
import numpy as np

from .i18n import L

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
MODELS = os.path.join(ROOT, "models")
# Il motore YOLO: quello indicato da STEREOLAB_YOLO_ENGINE, altrimenti models/yolo26n_fp32.engine
YOLO_PATHS = [p for p in (os.environ.get("STEREOLAB_YOLO_ENGINE"), os.path.join(MODELS, "yolo26n_fp32.engine")) if p]
MONO_ENGINE = os.path.join(MODELS, "depth_anything_v2_small.engine")
MONO_ONNX = os.path.join(MODELS, "depth_anything_v2_small.onnx")

COCO_IT = [c for c in (
    "persona,bicicletta,auto,moto,aereo,autobus,treno,camion,barca,semaforo,idrante,segnale di stop,parchimetro,"
    "panchina,uccello,gatto,cane,cavallo,pecora,mucca,elefante,orso,zebra,giraffa,zaino,ombrello,borsa,cravatta,"
    "valigia,frisbee,sci,snowboard,palla,aquilone,mazza da baseball,guanto da baseball,skateboard,tavola da surf,"
    "racchetta,bottiglia,calice,tazza,forchetta,coltello,cucchiaio,ciotola,banana,mela,panino,arancia,broccolo,"
    "carota,hot dog,pizza,ciambella,torta,sedia,divano,pianta,letto,tavolo,wc,schermo,portatile,mouse,telecomando,"
    "tastiera,telefono,microonde,forno,tostapane,lavello,frigorifero,libro,orologio,vaso,forbici,orsacchiotto,"
    "asciugacapelli,spazzolino").split(",")]
COCO_EN = [c for c in (
    "person,bicycle,car,motorcycle,airplane,bus,train,truck,boat,traffic light,fire hydrant,stop sign,parking meter,"
    "bench,bird,cat,dog,horse,sheep,cow,elephant,bear,zebra,giraffe,backpack,umbrella,handbag,tie,"
    "suitcase,frisbee,skis,snowboard,sports ball,kite,baseball bat,baseball glove,skateboard,surfboard,"
    "tennis racket,bottle,wine glass,cup,fork,knife,spoon,bowl,banana,apple,sandwich,orange,broccoli,"
    "carrot,hot dog,pizza,donut,cake,chair,couch,potted plant,bed,dining table,toilet,tv,laptop,mouse,remote,"
    "keyboard,cell phone,microwave,oven,toaster,sink,refrigerator,book,clock,vase,scissors,teddy bear,"
    "hair drier,toothbrush").split(",")]
assert len(COCO_IT) == 80 and len(COCO_EN) == 80


class TrtEngine:
    """Un motore TensorRT con forme fisse: memoria bloccata sul lato CPU, copia asincrona verso la GPU."""

    H2D, D2H = 1, 2

    def __init__(self, path):
        import tensorrt as trt        # qui, cosi' il resto del programma parte anche senza TensorRT
        cr = self.cr = ctypes.CDLL("libcudart.so")
        cr.cudaMalloc.argtypes = [ctypes.POINTER(ctypes.c_void_p), ctypes.c_size_t]
        cr.cudaHostAlloc.argtypes = [ctypes.POINTER(ctypes.c_void_p), ctypes.c_size_t, ctypes.c_uint]
        cr.cudaMemcpyAsync.argtypes = [ctypes.c_void_p, ctypes.c_void_p, ctypes.c_size_t, ctypes.c_int, ctypes.c_void_p]
        cr.cudaStreamCreate.argtypes = [ctypes.POINTER(ctypes.c_void_p)]
        cr.cudaStreamSynchronize.argtypes = [ctypes.c_void_p]
        self._logger = trt.Logger(trt.Logger.WARNING)
        with open(path, "rb") as f:
            self.engine = trt.Runtime(self._logger).deserialize_cuda_engine(f.read())
        if self.engine is None:
            raise RuntimeError(f"motore TensorRT non caricabile: {path}")
        self.ctx = self.engine.create_execution_context()
        self.stream = ctypes.c_void_p()
        self._ck(cr.cudaStreamCreate(ctypes.byref(self.stream)))
        names = [self.engine.get_tensor_name(i) for i in range(self.engine.num_io_tensors)]
        self.inputs = [n for n in names if self.engine.get_tensor_mode(n) == trt.TensorIOMode.INPUT]
        self.outputs = [n for n in names if n not in self.inputs]
        for n in self.inputs:           # ingressi a forma variabile: si usa la forma del profilo
            if -1 in tuple(self.engine.get_tensor_shape(n)):
                self.ctx.set_input_shape(n, tuple(self.engine.get_tensor_profile_shape(n, 0)[1]))
        self.host, self.dev = {}, {}
        for n in names:
            shape = tuple(self.ctx.get_tensor_shape(n))
            dtype = np.dtype(trt.nptype(self.engine.get_tensor_dtype(n)))
            nbytes = int(np.prod(shape)) * dtype.itemsize
            hptr, dptr = ctypes.c_void_p(), ctypes.c_void_p()
            self._ck(cr.cudaHostAlloc(ctypes.byref(hptr), nbytes, 0))
            self._ck(cr.cudaMalloc(ctypes.byref(dptr), nbytes))
            buf = (ctypes.c_byte * nbytes).from_address(hptr.value)
            self.host[n] = np.frombuffer(buf, dtype=dtype).reshape(shape)
            self.dev[n] = dptr
            self.ctx.set_tensor_address(n, dptr.value)

    @staticmethod
    def _ck(err):
        if err != 0:
            raise RuntimeError(f"errore CUDA {err}")

    def infer(self):
        cr = self.cr
        for n in self.inputs:
            self._ck(cr.cudaMemcpyAsync(self.dev[n], self.host[n].ctypes.data, self.host[n].nbytes, self.H2D, self.stream))
        if not self.ctx.execute_async_v3(self.stream.value):
            raise RuntimeError("inferenza TensorRT non riuscita")
        for n in self.outputs:
            self._ck(cr.cudaMemcpyAsync(self.host[n].ctypes.data, self.dev[n], self.host[n].nbytes, self.D2H, self.stream))
        self._ck(cr.cudaStreamSynchronize(self.stream))
        return self.host


class Yolo:
    """Riconoscimento di oggetti: riquadri in pixel dell'immagine data, con classe e confidenza."""

    def __init__(self, path=None):
        path = path or next((p for p in YOLO_PATHS if os.path.isfile(p)), None)
        if path is None:
            raise FileNotFoundError(L("motore YOLO non trovato: atteso in models/yolo26n_fp32.engine",
                                      "YOLO engine not found: expected at models/yolo26n_fp32.engine"))
        self.path = path
        self.e = TrtEngine(path)
        self.inp, self.out = self.e.inputs[0], self.e.outputs[0]
        self.in_h, self.in_w = self.e.host[self.inp].shape[2:]
        self.e.host[self.inp][:] = 114 / 255.0
        self.ms = 0.0

    def detect(self, bgr, conf=0.35, iou=0.45):
        t = time.perf_counter()
        h, w = bgr.shape[:2]
        r = min(self.in_w / w, self.in_h / h)
        nw, nh = round(w * r), round(h * r)
        px, py = (self.in_w - nw) // 2, (self.in_h - nh) // 2
        small = cv2.resize(bgr, (nw, nh), interpolation=cv2.INTER_LINEAR)
        roi = self.e.host[self.inp][0, :, py:py + nh, px:px + nw]
        for c, ch in enumerate(reversed(cv2.split(small))):          # BGR -> RGB, scala 0..1
            np.multiply(ch, np.float32(1 / 255.0), out=roi[c], dtype=np.float32)
        out = self.e.infer()[self.out][0]                            # (4 + 80, ancore)
        scores = out[4:]
        best = scores.max(0)
        keep = np.flatnonzero(best > conf)
        dets = []
        if keep.size:
            cls = scores[:, keep].argmax(0)
            sc = best[keep]
            b = out[:4, keep]
            bw, bh = b[2] / r, b[3] / r
            x, y = (b[0] - px) / r - bw / 2, (b[1] - py) / r - bh / 2
            boxes = np.stack([x, y, bw, bh], 1)
            idx = cv2.dnn.NMSBoxesBatched(boxes.tolist(), sc.tolist(), cls.tolist(), conf, iou)
            for k in np.asarray(idx).reshape(-1):
                x1, y1 = max(0.0, float(boxes[k, 0])), max(0.0, float(boxes[k, 1]))
                x2, y2 = min(float(w), float(boxes[k, 0] + boxes[k, 2])), min(float(h), float(boxes[k, 1] + boxes[k, 3]))
                c = int(cls[k])
                dets.append(dict(label=L(COCO_IT[c], COCO_EN[c]), cls=c, conf=float(sc[k]), x1=x1, y1=y1, x2=x2, y2=y2))
            dets.sort(key=lambda d: -d["conf"])
        self.ms = (time.perf_counter() - t) * 1e3
        return dets


class MonoDepth:
    """Profondita' da una sola immagine. Restituisce una mappa relativa: valori grandi = vicino.

    La rete non conosce i metri: la sua uscita e' legata alla disparita' vera da una scala e da uno
    spostamento ignoti, che cambiano da scena a scena.
    """

    MEAN = np.array([0.485, 0.456, 0.406], np.float32)
    STD = np.array([0.229, 0.224, 0.225], np.float32)

    def __init__(self, path=MONO_ENGINE):
        if not os.path.isfile(path):
            raise FileNotFoundError(L("rete non installata: esegui ./tools/install-neural.sh",
                                      "network not installed: run ./tools/install-neural.sh"))
        self.e = TrtEngine(path)
        self.inp, self.out = self.e.inputs[0], self.e.outputs[0]
        self.in_h, self.in_w = self.e.host[self.inp].shape[2:]
        self.ms = 0.0

    def infer(self, bgr):
        t = time.perf_counter()
        h, w = bgr.shape[:2]
        small = cv2.resize(bgr, (self.in_w, self.in_h), interpolation=cv2.INTER_AREA)
        buf = self.e.host[self.inp][0]
        for c, ch in enumerate(reversed(cv2.split(small))):          # BGR -> RGB, normalizzazione ImageNet
            np.multiply(ch, np.float32(1 / (255.0 * self.STD[c])), out=buf[c], dtype=np.float32)
            buf[c] -= self.MEAN[c] / self.STD[c]
        out = self.e.infer()[self.out]
        rel = np.asarray(out, np.float32).reshape(out.shape[-2], out.shape[-1])
        rel = cv2.resize(rel, (w, h), interpolation=cv2.INTER_LINEAR)
        self.ms = (time.perf_counter() - t) * 1e3
        return rel


def fuse(rel, disp, min_points=3000):
    """Lega la mappa relativa della rete alla disparita' misurata: disparita' = a * rete + b.

    I pixel con una misura stereo fissano a e b (minimi quadrati, due passate per scartare gli
    errori grossolani). Il risultato e' una disparita' densa, in pixel, anche dove la stereo non misura.
    """
    m = disp > 0
    n = int(m.sum())
    if n < min_points:
        return None
    step = max(1, n // 20000)
    x, y = rel[m][::step].astype(np.float64), disp[m][::step].astype(np.float64)
    keep = np.ones(len(x), bool)
    a = b = 0.0
    for _ in range(3):
        A = np.stack([x[keep], np.ones(int(keep.sum()))], 1)
        (a, b), *_ = np.linalg.lstsq(A, y[keep], rcond=None)
        r = y - (a * x + b)
        mad = float(np.median(np.abs(r[keep] - np.median(r[keep])))) * 1.4826
        keep = np.abs(r) < max(1.5, 2.5 * mad)
        if keep.sum() < 100:
            return None
    fused = (a * rel + b).astype(np.float32)
    fused[fused < 0.5] = 0
    rmse = float(np.sqrt(np.mean(r[keep] ** 2)))
    return dict(disp=fused, a=float(a), b=float(b), rmse=rmse, inliers=float(keep.mean()), n=n)


def colorize_rel(rel):
    """Mappa relativa a colori, vicino = caldo, tra il 2 e il 98 per cento dei valori."""
    lo, hi = np.percentile(rel[::4, ::4], (2, 98))
    v = np.clip((rel - lo) * (255.0 / max(1e-6, hi - lo)), 0, 255).astype(np.uint8)
    return cv2.applyColorMap(v, cv2.COLORMAP_TURBO)

"""Photo privacy on the server: the second check after the one in the browser.

The picture is decoded and encoded again, which drops all metadata, and people, faces, the lower
part of vehicles and number plates are averaged away. The original upload is never written to disk.
"""
from __future__ import annotations

import io
import math
import secrets
from functools import lru_cache
from pathlib import Path

import cv2
import numpy as np
from PIL import Image, ImageOps, UnidentifiedImageError

from .config import settings

MAX_BYTES, MAX_SIDE = 12_000_000, 1600
Image.MAX_IMAGE_PIXELS = 60_000_000
VEHICLES = {2, 3, 5, 7}


class PhotoError(ValueError):
    pass


@lru_cache
def _nets():
    d = settings().model_dir
    return (cv2.dnn.readNet(str(d / "person.onnx")), cv2.FaceDetectorYN.create(str(d / "face.onnx"), "", (320, 320), 0.6, 0.3, 200), cv2.dnn.readNet(str(d / "plate.onnx")))


def _letterbox(im: np.ndarray, w: int, h: int) -> tuple[np.ndarray, float]:
    k = min(w / im.shape[1], h / im.shape[0])
    out = np.full((h, w, 3), 114, np.uint8)
    r = cv2.resize(im, (max(1, round(im.shape[1] * k)), max(1, round(im.shape[0] * k))), interpolation=cv2.INTER_AREA)
    out[: r.shape[0], : r.shape[1]] = r
    return out, k


def people_and_vehicles(bgr: np.ndarray, threshold: float = 0.33) -> list[tuple[str, float, float, float, float]]:
    net = _nets()[0]
    box, k = _letterbox(cv2.cvtColor(bgr, cv2.COLOR_BGR2RGB), 416, 416)
    x = (box.astype(np.float32) - np.array([103.53, 116.28, 123.675], np.float32)) / np.array([57.375, 57.12, 58.395], np.float32)
    net.setInput(cv2.dnn.blobFromImage(x))
    outs = [o.reshape(-1, o.shape[-1]) for o in net.forward(net.getUnconnectedOutLayersNames())]
    found: list[tuple[str, float, list[float]]] = []
    for s in (8, 16, 32, 64):
        n = 416 // s
        c = next((o for o in outs if o.shape == (n * n, 80)), None)
        b = next((o for o in outs if o.shape == (n * n, 32)), None)
        if c is None or b is None:
            continue
        gx, gy = np.meshgrid(np.arange(n) * s + 0.5 * (s - 1), np.arange(n) * s + 0.5 * (s - 1))
        e = np.exp(b.reshape(-1, 4, 8))
        d = (e / e.sum(-1, keepdims=True)) @ np.arange(8) * s
        for cls in (0, *VEHICLES):
            for i in np.where(c[:, cls] >= threshold)[0]:
                x0, y0 = gx.ravel()[i] - d[i, 0], gy.ravel()[i] - d[i, 1]
                found.append(("person" if cls == 0 else "vehicle", float(c[i, cls]), [x0 / k, y0 / k, (d[i, 0] + d[i, 2]) / k, (d[i, 1] + d[i, 3]) / k]))
    out = []
    for kind in ("person", "vehicle"):
        f = [q for q in found if q[0] == kind]
        if f:
            for i in np.array(cv2.dnn.NMSBoxes([q[2] for q in f], [q[1] for q in f], threshold, 0.55)).ravel():
                out.append((kind, *f[i][2]))
    return out


def faces(bgr: np.ndarray) -> list[tuple[str, float, float, float, float]]:
    det = _nets()[1]
    h, w = bgr.shape[:2]
    k = min(1.0, 960 / max(h, w))
    small = cv2.resize(bgr, (max(16, round(w * k)), max(16, round(h * k)))) if k < 1 else bgr
    det.setInputSize((small.shape[1], small.shape[0]))
    _, f = det.detect(small)
    return [] if f is None else [("face", *(float(v) / k for v in r[:4])) for r in f]


def plates(bgr: np.ndarray, threshold: float = 0.6) -> list[tuple[str, float, float, float, float]]:
    """Extra pass. The model was trained on Chinese plates, so it may miss plates here: that is why vehicles are covered as well."""
    net, W, H = _nets()[2], 320, 240
    box, k = _letterbox(bgr, W, H)
    net.setInput(cv2.dnn.blobFromImage(box))
    loc, conf, iou = net.forward(["loc", "conf", "iou"])
    fm = [(math.ceil(H / s), math.ceil(W / s)) for s in (8, 16, 32, 64)]
    pri = np.array([[(j + 0.5) * s / W, (i + 0.5) * s / H, m / W, m / H] for (r, c), s, ms in zip(fm, (8, 16, 32, 64), ([10, 16, 24], [32, 48], [64, 96], [128, 192, 256])) for i in range(r) for j in range(c) for m in ms], np.float32)
    if len(pri) != len(loc.reshape(-1, loc.shape[-1])):
        return []
    loc, score = loc.reshape(len(pri), -1), np.sqrt(conf.reshape(len(pri), -1)[:, 1] * np.clip(iou.reshape(-1), 0, 1))
    q = (pri[:, None, :2] + loc[:, 4:12].reshape(-1, 4, 2) * 0.1 * pri[:, None, 2:]) * np.array([W, H]) / k
    keep = np.where(score >= threshold)[0]
    return [("plate", float(q[i, :, 0].min()), float(q[i, :, 1].min()), float(np.ptp(q[i, :, 0])), float(np.ptp(q[i, :, 1]))) for i in keep[:20]]


def cover(box: tuple[str, float, float, float, float]) -> tuple[float, float, float, float]:
    kind, x, y, w, h = box
    if kind == "face":
        return x - 0.35 * w, y - 0.45 * h, 1.7 * w, 1.8 * h
    if kind == "person":
        return x - 0.06 * w, y - 0.05 * h, 1.12 * w, 1.08 * h
    if kind == "vehicle":
        return x - 0.02 * w, y + 0.42 * h, 1.04 * w, 0.6 * h
    return x - 0.25 * w, y - 0.4 * h, 1.5 * w, 1.8 * h


def clean(data: bytes) -> tuple[bytes, int]:
    """A JPEG without metadata and without recognisable people or plates, and how many areas were hidden."""
    if len(data) > MAX_BYTES:
        raise PhotoError("The photo is larger than 12 MB.")
    try:
        im = Image.open(io.BytesIO(data))
        if im.format not in {"JPEG", "PNG", "WEBP", "MPO"}:
            raise PhotoError("Please send a JPEG, PNG or WebP picture.")
        im = ImageOps.exif_transpose(im).convert("RGB")
    except PhotoError:
        raise
    except (UnidentifiedImageError, OSError, ValueError, Image.DecompressionBombError) as e:
        raise PhotoError("This file is not a readable picture.") from e
    im.thumbnail((MAX_SIDE, MAX_SIDE))
    bgr = cv2.cvtColor(np.asarray(im), cv2.COLOR_RGB2BGR)
    H, W = bgr.shape[:2]
    n = 0
    for b in people_and_vehicles(bgr) + faces(bgr) + plates(bgr):
        x, y, w, h = cover(b)
        x0, y0, x1, y1 = max(0, int(x)), max(0, int(y)), min(W, int(x + w)), min(H, int(y + h))
        if x1 - x0 < 4 or y1 - y0 < 4:
            continue
        nx, ny = (int(np.clip(round(a), 2, 7)) for a in ((x1 - x0) / (y1 - y0) * 5, (y1 - y0) / (x1 - x0) * 5))
        tiny = cv2.resize(bgr[y0:y1, x0:x1], (nx, ny), interpolation=cv2.INTER_AREA)
        bgr[y0:y1, x0:x1] = cv2.resize(tiny, (x1 - x0, y1 - y0), interpolation=cv2.INTER_CUBIC)
        n += 1
    ok, jpg = cv2.imencode(".jpg", bgr, [cv2.IMWRITE_JPEG_QUALITY, 84])
    if not ok:
        raise PhotoError("The photo could not be saved.")
    return jpg.tobytes(), n


def store(jpg: bytes) -> str:
    d: Path = settings().photo_dir
    d.mkdir(parents=True, exist_ok=True)
    name = f"{secrets.token_hex(16)}.jpg"
    (d / name).write_bytes(jpg)
    return name

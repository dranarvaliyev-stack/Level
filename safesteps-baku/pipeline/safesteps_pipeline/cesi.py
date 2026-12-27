"""CESI arithmetic. Pure functions, unit-tested, mirrored by the backend and the web app."""
from __future__ import annotations

import numpy as np

from .config import load_shared

CFG = load_shared("cesi.json")
IDS = [i["id"] for i in CFG["indicators"]]
WEIGHTS = np.array([i["weight"] for i in CFG["indicators"]], "float64")


def curve(points, x):
    """Piecewise-linear score curve, flat beyond both ends."""
    p = np.asarray(points, "float64")
    return np.interp(x, p[:, 0], p[:, 1])


def combine(scores: np.ndarray, quality: np.ndarray | None = None, weights: np.ndarray = WEIGHTS) -> dict:
    """scores: (n, 8) with NaN where nothing is known.

    Missing indicators are counted at min(50, average of the known ones), so a gap in the data
    can lower a good result and can never lift a bad one. low/high show the score if every
    missing indicator turned out to be 0 or 100.
    """
    s = np.atleast_2d(np.asarray(scores, "float64"))
    w = np.asarray(weights, "float64")
    known = np.isfinite(s)
    cov = (known * w).sum(1) / w.sum() * 100
    with np.errstate(all="ignore"):
        mean_known = np.where(known, s, 0) @ w / np.where(known @ w > 0, known @ w, np.nan)
    fill = np.minimum(CFG["missing"]["cap"], mean_known)[:, None]
    total = np.where(known, s, fill) @ w / w.sum()
    low = np.where(known, s, 0) @ w / w.sum()
    high = np.where(known, s, 100) @ w / w.sum()
    need = np.all([known[:, IDS.index(r)] for r in CFG["missing"]["required"]], axis=0)
    ok = need & (cov >= CFG["missing"]["min_coverage"])
    out = {"score": np.where(ok, total, np.nan), "low": np.where(ok, low, np.nan), "high": np.where(ok, high, np.nan), "coverage": cov}
    if quality is not None:
        q = np.where(known, np.nan_to_num(np.atleast_2d(quality)), 0)
        out["confidence"] = q @ w / w.sum() * 100
    return out


def classify(score: float | None) -> str:
    if score is None or not np.isfinite(score):
        return "insufficient"
    return next(c["id"] for c in CFG["classes"] if score >= c["min"])

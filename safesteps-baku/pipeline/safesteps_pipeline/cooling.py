"""How much cooler is the ground under more trees, in Baku itself?

Ordinary least squares over urban blocks: summer surface temperature on canopy share, holding
constant elevation, distance to the sea, traffic exposure and district. Uncertainty from a
bootstrap that resamples whole neighbourhoods, because nearby blocks are not independent.
"""
from __future__ import annotations

import json

import geopandas as gpd
import numpy as np
import shapely

from .config import CRS, SHARED, WORK


def run() -> dict:
    e = gpd.read_parquet(WORK / "scored2.parquet")
    e = e[(e.u18 > 1) & e.lst.notna() & e.canopy.notna()].copy()
    mid = e.geometry.interpolate(0.5, normalized=True)
    coast = gpd.read_file(WORK / "land.gpkg").to_crs(CRS).geometry.iloc[0].boundary
    e["sea"] = shapely.distance(shapely.points(mid.x.values, mid.y.values), coast) / 1000
    X = np.c_[e.canopy, e.elev / 100, np.log1p(e.sea), e.traffic / 100, np.ones(len(e))]
    D = np.stack([(e.district == d).values for d in sorted(e.district.unique())[1:]], 1).astype(float)
    X = np.c_[X, D]
    y, w = e.lst.values, np.sqrt(e.length.clip(upper=400).values)

    def fit(ix):
        return np.linalg.lstsq(X[ix] * w[ix, None], y[ix] * w[ix], rcond=None)[0]

    b = fit(np.arange(len(e)))
    res = y - X @ b
    r2 = 1 - np.average(res**2, weights=w**2) / np.average((y - np.average(y, weights=w**2)) ** 2, weights=w**2)
    cell = (np.floor(mid.x / 1000) * 10000 + np.floor(mid.y / 1000)).values
    groups = {c: np.where(cell == c)[0] for c in np.unique(cell)}
    keys = list(groups)
    rng = np.random.default_rng(5)
    boot = [fit(np.concatenate([groups[keys[j]] for j in rng.integers(0, len(keys), len(keys))]))[0] for _ in range(150)]
    lo, hi = np.percentile(boot, [2.5, 97.5])
    out = {"lst_per_canopy_pct": round(float(b[0]), 4), "ci95": [round(float(lo), 4), round(float(hi), 4)], "blocks": int(len(e)), "neighbourhoods": len(keys), "r2": round(float(r2), 2)}
    print(out, "| per 100 m elevation", round(b[1], 2), "| sea", round(b[2], 2), "| traffic", round(b[3], 2))
    p = SHARED / "interventions.json"
    d = json.loads(p.read_text())
    d["local_cooling"] = out | {"note": "Estimated by the pipeline from Baku's own data: difference in summer surface temperature (degrees C) per percentage point of tree canopy, between blocks of the same district with the same elevation, distance to the sea and traffic. An association across places, not a measured effect of planting."}
    p.write_text(json.dumps(d, ensure_ascii=False, indent=2) + "\n")
    return out


if __name__ == "__main__":
    run()

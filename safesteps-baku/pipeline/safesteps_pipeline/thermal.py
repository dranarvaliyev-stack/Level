"""Landsat 8/9 summer land-surface temperature: median of clear June-August overpasses.

This is the temperature of the ground and roofs seen from space at about 11:20 local time.
It is not the air temperature a person feels, and every layer built from it says so.
"""
from __future__ import annotations

import sys
from concurrent.futures import ThreadPoolExecutor

import numpy as np
import rasterio
from rasterio.transform import from_origin
from rasterio.warp import Resampling, reproject
from rasterio.windows import from_bounds

from .config import CRS, GRID_BOUNDS, WORK
from .net import get, post_json

RES = 30
W = (GRID_BOUNDS[2] - GRID_BOUNDS[0]) // RES
H = (GRID_BOUNDS[3] - GRID_BOUNDS[1]) // RES
TR = from_origin(GRID_BOUNDS[0], GRID_BOUNDS[3], RES, RES)
PERIODS = {"2016_2018": (2016, 2017, 2018), "2024_2026": (2024, 2025, 2026)}
MAX_CLOUD = 10


def scenes(years) -> list[dict]:
    out = []
    for y in years:
        j = post_json("https://planetarycomputer.microsoft.com/api/stac/v1/search", {
            "collections": ["landsat-c2-l2"], "bbox": [49.6, 40.0, 50.35, 40.55],
            "datetime": f"{y}-06-01T00:00:00Z/{y}-08-31T23:59:59Z",
            "query": {"eo:cloud_cover": {"lt": MAX_CLOUD}, "platform": {"in": ["landsat-8", "landsat-9"]},
                      "landsat:collection_category": {"eq": "T1"}}, "limit": 100})
        out += [{"id": f["id"], "dt": f["properties"]["datetime"], "st": f["assets"]["lwir11"]["href"], "qa": f["assets"]["qa_pixel"]["href"]} for f in j["features"]]
    return sorted(out, key=lambda s: s["dt"])


def run(period: str) -> None:
    out = WORK / f"lst_{period}.tif"
    if out.exists():
        return
    token = get("https://planetarycomputer.microsoft.com/api/sas/v1/token/landsat-c2-l2").json()["token"]
    sc = scenes(PERIODS[period])
    print(period, len(sc), "scenes", flush=True)

    def one(s):
        def rd(href, resampling):
            with rasterio.open(f"/vsicurl/{href}?{token}") as src:
                win = from_bounds(*GRID_BOUNDS, transform=src.transform).round_offsets().round_lengths()
                a = src.read(1, window=win, boundless=True, fill_value=0)
                d = np.zeros((H, W), a.dtype)
                reproject(a, d, src_transform=src.window_transform(win), src_crs=src.crs, dst_transform=TR, dst_crs=CRS, resampling=resampling)
                return d
        st, qa = rd(s["st"], Resampling.nearest), rd(s["qa"], Resampling.nearest)
        # QA_PIXEL bits: 0 fill, 1 dilated cloud, 2 cirrus, 3 cloud, 4 cloud shadow
        bad = (qa & 0b11111) > 0
        c = st.astype("float32") * 0.00341802 + 149.0 - 273.15
        c[(st == 0) | bad | (c < 5) | (c > 75)] = np.nan
        return c

    env = dict(GDAL_DISABLE_READDIR_ON_OPEN="EMPTY_DIR", GDAL_HTTP_MAX_RETRY="4", GDAL_HTTP_RETRY_DELAY="1")
    with rasterio.Env(**env), ThreadPoolExecutor(6) as ex:
        stack = np.stack(list(ex.map(one, sc)))
    med = np.full((H, W), np.nan, "float32")
    for r in range(0, H, 256):
        with np.errstate(all="ignore"):
            med[r : r + 256] = np.nanmedian(stack[:, r : r + 256], axis=0)
    n = np.isfinite(stack).sum(axis=0)
    med[n < 3] = np.nan
    prof = dict(driver="GTiff", width=W, height=H, count=2, dtype="float32", crs=CRS, transform=TR, compress="deflate", predictor=3, tiled=True, nodata=np.nan)
    with rasterio.open(out, "w", **prof) as dst:
        dst.write(med, 1)
        dst.write(n.astype("float32"), 2)
        dst.update_tags(scenes=";".join(s["id"] for s in sc), n_scenes=str(len(sc)), first=sc[0]["dt"][:10], last=sc[-1]["dt"][:10])
    print(period, "median LST", np.nanpercentile(med, [2, 25, 50, 75, 98]).round(1), flush=True)


if __name__ == "__main__":
    import warnings

    warnings.filterwarnings("ignore", category=RuntimeWarning)
    for p in sys.argv[1:] or PERIODS:
        run(p)

"""Sentinel-2 summer composites for 2016-2026: true colour for the timeline, NDVI for vegetation.

Same season every year (1 July - 5 September). At that time natural steppe grass is dry, so what
stays green is irrigated or has deep roots: street trees, parks, gardens. That is the vegetation
that shades a walking child, and using one season keeps the years comparable.
"""
from __future__ import annotations

import sys
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor

import geopandas as gpd
import numpy as np
import rasterio
from rasterio.transform import from_origin
from rasterio.windows import Window
from shapely.geometry import box

from .config import CRS, GRID_BOUNDS, GRID_H, GRID_RES, GRID_W, WORK
from .net import get, post_json

YEARS = (2016, 2018, 2020, 2022, 2024, 2026)
BANDS = {"red": "B04", "green": "B03", "blue": "B02", "nir": "B08"}
SCENES_PER_TILE = 3
TRANSFORM = from_origin(GRID_BOUNDS[0], GRID_BOUNDS[3], GRID_RES, GRID_RES)
# Peninsula rectangle that the timeline shows, UTM 39N
SHOW = (376_500, 4_455_500, 451_000, 4_497_000)

GDAL_ENV = dict(
    GDAL_DISABLE_READDIR_ON_OPEN="EMPTY_DIR", CPL_VSIL_CURL_ALLOWED_EXTENSIONS=".tif",
    GDAL_HTTP_MAX_RETRY="5", GDAL_HTTP_RETRY_DELAY="1", VSI_CACHE="TRUE", GDAL_HTTP_MULTIPLEX="NO",
    GDAL_CACHEMAX=256,
)


def search_e84(year: int) -> dict[str, list[dict]]:
    j = post_json("https://earth-search.aws.element84.com/v1/search", {
        "collections": ["sentinel-2-l2a"], "bbox": [49.3, 39.95, 50.4, 40.55],
        "datetime": f"{year}-07-01T00:00:00Z/{year}-09-05T23:59:59Z",
        "query": {"eo:cloud_cover": {"lt": 5}}, "limit": 200,
    })
    tiles = defaultdict(dict)
    for f in j["features"]:
        p = f["properties"]
        code = p["grid:code"].replace("MGRS-", "")
        if code not in ("39TUE", "39TVE") or (p.get("s2:nodata_pixel_percentage") or 0) > 8:
            continue
        # after a reprocessing the same day appears twice: keep the newest baseline
        day = p["datetime"][:10]
        best = tiles[code].get(day)
        if best is None or str(p.get("s2:processing_baseline")) > best["baseline"]:
            offset = 0 if p.get("earthsearch:boa_offset_applied", True) else (-1000 if str(p.get("s2:processing_baseline")) >= "04.00" else 0)
            tiles[code][day] = {"id": f["id"], "day": day, "cloud": p["eo:cloud_cover"], "baseline": str(p.get("s2:processing_baseline")),
                                "offset": offset, "href": {b: f["assets"][b]["href"] for b in BANDS}}
    return {k: _spread(list(v.values())) for k, v in tiles.items()}


def _spread(scenes: list[dict]) -> list[dict]:
    """The clearest scenes, at most three, not from consecutive days."""
    out: list[dict] = []
    for s in sorted(scenes, key=lambda s: (round(s["cloud"], 1), s["day"])):
        if all(abs(np.datetime64(s["day"]) - np.datetime64(o["day"])) >= np.timedelta64(4, "D") for o in out):
            out.append(s)
        if len(out) == SCENES_PER_TILE:
            break
    return out


def search_pc(year: int) -> dict[str, list[dict]]:
    """2016 has no Level-2A on the AWS mirror, the Planetary Computer processed it with Sen2Cor."""
    j = post_json("https://planetarycomputer.microsoft.com/api/stac/v1/search", {
        "collections": ["sentinel-2-l2a"], "bbox": [49.3, 39.95, 50.4, 40.55],
        "datetime": f"{year}-07-01T00:00:00Z/{year}-09-05T23:59:59Z",
        "query": {"eo:cloud_cover": {"lt": 8}}, "limit": 200,
    })
    tiles = defaultdict(dict)
    for f in j["features"]:
        p = f["properties"]
        code = p["s2:mgrs_tile"]
        if code not in ("39TUE", "39TVE") or (p.get("s2:nodata_pixel_percentage") or 0) > 25:
            continue
        tiles[code][p["datetime"][:10]] = {"id": f["id"], "day": p["datetime"][:10], "cloud": p["eo:cloud_cover"],
                                            "baseline": str(p.get("s2:processing_baseline")), "offset": 0, "pc": True}
    return {k: _spread(list(v.values())) for k, v in tiles.items()}


def _blocks(size: int = 1024) -> list[tuple[int, int, int, int]]:
    d = gpd.read_file(WORK / "districts.gpkg").geometry.union_all().buffer(400)
    show = box(*SHOW)
    out = []
    for r in range(0, GRID_H, size):
        for c in range(0, GRID_W, size):
            h, w = min(size, GRID_H - r), min(size, GRID_W - c)
            x0, y1 = GRID_BOUNDS[0] + c * GRID_RES, GRID_BOUNDS[3] - r * GRID_RES
            b = box(x0, y1 - h * GRID_RES, x0 + w * GRID_RES, y1)
            if b.intersects(d) or b.intersects(show):
                out.append((r, c, h, w))
    return out


def _read(scene: dict, band: str, r: int, c: int, h: int, w: int) -> np.ndarray:
    """One block of one band on our grid, reflectance x 10000, 0 = no data."""
    x0, y1 = GRID_BOUNDS[0] + c * GRID_RES, GRID_BOUNDS[3] - r * GRID_RES
    if scene.get("pc"):
        a = _read_pc(scene, x0, y1 - h * GRID_RES, x0 + w * GRID_RES, y1, w, h, BANDS[band])
    else:
        with rasterio.open(scene["href"][band]) as src:
            win = src.window(x0, y1 - h * GRID_RES, x0 + w * GRID_RES, y1).round_offsets().round_lengths()
            a = src.read(1, window=Window(win.col_off, win.row_off, w, h), boundless=True, fill_value=0)
    a = a.astype("int32")
    return np.where(a > 0, np.clip(a + scene["offset"], 1, 20000), 0)


def _read_pc(scene, x0, y0, x1, y1, w, h, asset) -> np.ndarray:
    url = (f"https://planetarycomputer.microsoft.com/api/data/v1/item/bbox/{x0},{y0},{x1},{y1}/{w}x{h}.tif"
           f"?collection=sentinel-2-l2a&item={scene['id']}&assets={asset}&coord_crs=EPSG:32639&dst_crs=EPSG:32639"
           f"&resampling=nearest&return_mask=false")
    try:
        with rasterio.MemoryFile(get(url, timeout=90).content) as m, m.open() as src:
            return src.read(1)
    except Exception as e:  # block outside this tile
        if "404" in str(e) or "outside" in str(e).lower():
            return np.zeros((h, w), "uint16")
        raise


def composite(year: int) -> None:
    out = WORK / f"s2_{year}.tif"
    if out.exists():
        print(year, "exists")
        return
    tiles = search_pc(year) if year == 2016 else search_e84(year)
    scenes = [s for t in tiles.values() for s in t]
    print(year, {k: [(s["day"], s["cloud"].__round__(1)) for s in v] for k, v in tiles.items()}, flush=True)
    blocks = _blocks()
    prof = dict(driver="GTiff", width=GRID_W, height=GRID_H, count=5, dtype="int16", crs=CRS, transform=TRANSFORM,
                tiled=True, blockxsize=512, blockysize=512, compress="deflate", predictor=2, nodata=0, BIGTIFF="IF_SAFER")

    def one(b):
        r, c, h, w = b
        stack = {k: [] for k in BANDS}
        for s in scenes:
            code = "39TUE" if "39TUE" in s["id"] or "_T39TUE" in s["id"] else "39TVE"
            left = 300_000 if code == "39TUE" else 399_960
            x0 = GRID_BOUNDS[0] + c * GRID_RES
            if x0 + w * GRID_RES <= left or x0 >= left + 109_800:
                continue
            got = {k: _read(s, k, r, c, h, w) for k in BANDS}
            ok = np.all([g > 0 for g in got.values()], axis=0)
            for k in BANDS:
                stack[k].append(np.where(ok, got[k], np.nan).astype("float32"))
        if not stack["red"]:
            return b, None
        with np.errstate(all="ignore"):
            red, nir = np.stack(stack["red"]), np.stack(stack["nir"])
            ndvi = np.nanmedian((nir - red) / (nir + red), axis=0)
            med = [np.nanmedian(np.stack(stack[k]), axis=0) for k in BANDS]
        layers = [np.nan_to_num(m, nan=0).astype("int16") for m in med] + [np.where(np.isfinite(ndvi), np.round(ndvi * 10000), 0).astype("int16")]
        return b, np.stack(layers)

    with rasterio.Env(**GDAL_ENV), rasterio.open(out.with_suffix(".part.tif"), "w", **prof) as dst:
        with ThreadPoolExecutor(10 if year != 2016 else 6) as ex:
            for (r, c, h, w), arr in ex.map(one, blocks):
                if arr is not None:
                    dst.write(arr, window=Window(c, r, w, h))
        for i, n in enumerate([*BANDS, "ndvi_x10000"], 1):
            dst.set_band_description(i, n)
        dst.update_tags(scenes=";".join(s["id"] for s in scenes), dates=",".join(sorted({s["day"] for s in scenes})))
    out.with_suffix(".part.tif").rename(out)
    print(year, "done", len(blocks), "blocks", flush=True)


if __name__ == "__main__":
    for y in [int(a) for a in sys.argv[1:]] or YEARS:
        composite(y)

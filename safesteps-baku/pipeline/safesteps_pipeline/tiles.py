"""Raster map layers as PMTiles: one file per layer, read by the browser with range requests."""
from __future__ import annotations

import io
import math
import sys
from concurrent.futures import ProcessPoolExecutor

import geopandas as gpd
import mercantile
import numpy as np
import rasterio
import rasterio.warp
import shapely
from PIL import Image
from pmtiles.tile import Compression, TileType, zxy_to_tileid
from pmtiles.writer import Writer
from rasterio.enums import Resampling
from rasterio.vrt import WarpedVRT
from rasterio.windows import from_bounds

from .config import BBOX_WGS84, RAW, WEB_DATA, WORK
from .imagery import SHOW

SIZE = 512
Image.MAX_IMAGE_PIXELS = None


def ramp(stops):
    """Colour ramp from (value, '#rrggbb', alpha 0-1) stops, linear in between."""
    v = np.array([s[0] for s in stops], "float32")
    c = np.array([[int(s[1][i : i + 2], 16) for i in (1, 3, 5)] + [round(s[2] * 255)] for s in stops], "float32")

    def f(a):
        out = np.stack([np.interp(a, v, c[:, k]) for k in range(4)], -1)
        out[~np.isfinite(a)] = 0
        return out.round().astype("uint8")

    return f


RAMPS = {
    "pm25": ramp([(13, "#FFF6C2", 0.78), (16, "#FFD966", 0.8), (18.5, "#F79256", 0.82), (21, "#D9517D", 0.82), (23, "#8F3B95", 0.84), (26, "#4A1D7A", 0.86)]),
    "traffic": ramp([(0, "#FFF6C2", 0.0), (8, "#FFF0A8", 0.25), (25, "#FFD166", 0.6), (45, "#F79256", 0.72), (65, "#D9517D", 0.78), (82, "#8F3B95", 0.82), (100, "#4A1D7A", 0.86)]),
    "noise": ramp([(48, "#EDE3F6", 0.0), (52, "#DCCBEE", 0.3), (57, "#B99BDB", 0.5), (62, "#9470C4", 0.64), (68, "#6C44A5", 0.74), (78, "#3D1B6B", 0.84)]),
    "lst": ramp([(34, "#FFF3DC", 0.25), (39, "#FFE0B0", 0.55), (42, "#FFBE73", 0.68), (45, "#F98B3E", 0.76), (48, "#DE4B2C", 0.82), (52, "#8C1D1D", 0.88)]),
    "vegetation": ramp([(0, "#DDF4E8", 0.0), (6, "#C5EBD6", 0.25), (15, "#7FD1A6", 0.6), (30, "#2FAF79", 0.78), (55, "#0F7A55", 0.86), (90, "#0B3D32", 0.92)]),
    "vegchange": ramp([(-40, "#8A3B12", 0.92), (-18, "#C9743A", 0.8), (-7, "#E9C4A2", 0.4), (-4, "#FFFFFF", 0.0), (4, "#FFFFFF", 0.0), (7, "#A9DEC3", 0.4), (18, "#2FAF79", 0.8), (40, "#0B5D43", 0.92)]),
    "shade": ramp([(0, "#1B3A4B", 0.0), (15, "#1B3A4B", 0.12), (40, "#16324A", 0.4), (70, "#10263C", 0.62), (100, "#0A1A2B", 0.78)]),
    "canopy": ramp([(0, "#8FDDB4", 0.0), (1.4, "#8FDDB4", 0.0), (2, "#7CD6A7", 0.85), (5, "#35B884", 0.9), (9, "#138A5F", 0.94), (15, "#0B5D43", 0.97), (25, "#073A2C", 1.0)]),
}


CANOPY = np.array([[0, 0, 0, 0], [124, 214, 167, 215], [53, 184, 132, 230], [19, 138, 95, 242], [7, 72, 52, 250]], "uint8")  # 2, 4, 8, 14 m


def _prepare() -> None:
    """Small derived rasters and overviews that make low zooms fast."""
    p = WORK / "vegchange.tif"
    if not p.exists():
        with rasterio.open(WORK / "veg_2016.tif") as a, rasterio.open(WORK / "veg_2026.tif") as b, rasterio.open(WORK / "veg_2018.tif") as a2, rasterio.open(WORK / "veg_2024.tif") as b2:
            # two epochs at each end: single-year weather matters less
            d = (b.read(1).astype("int16") + b2.read(1) - a.read(1) - a2.read(1)) / 2
            with rasterio.open(p, "w", **(a.profile | dict(dtype="int8", nodata=None))) as o:
                o.write(d.round().clip(-100, 100).astype("int8"), 1)
    for n in ["veg_2026", "vegchange", "traffic_index", "noise_db", "shade_08", "shade_14", "shade_17", "lst_2024_2026"] + [f"s2_{y}" for y in (2016, 2018, 2020, 2022, 2024, 2026)]:
        with rasterio.open(WORK / f"{n}.tif", "r+") as d:
            if not d.overviews(1):
                d.build_overviews([2, 4, 8, 16], Resampling.average)
    if not (WORK / "dem_smooth.tif").exists():
        from scipy.ndimage import gaussian_filter, median_filter

        with rasterio.open(RAW / "dem" / "nasadem_baku.tif") as d:
            a = np.where(d.read(1) < -30, -28, d.read(1)).astype("float32")
            a = gaussian_filter(median_filter(a, 5), 1.6)
            with rasterio.open(WORK / "dem_smooth.tif", "w", **(d.profile | dict(dtype="float32", nodata=None))) as o:
                o.write(a, 1)
    z = np.load(RAW / "pm25" / "acag_baku.npz")
    v = np.nanmean(z["pm25"][-3:], axis=0)[::-1]
    la, lo = z["lat"], z["lon"]
    with rasterio.open(WORK / "pm25.tif", "w", driver="GTiff", width=v.shape[1], height=v.shape[0], count=1, dtype="float32", crs="EPSG:4326",
                       transform=rasterio.transform.from_bounds(lo[0] - 0.005, la[0] - 0.005, lo[-1] + 0.005, la[-1] + 0.005, v.shape[1], v.shape[0])) as o:
        o.write(v.astype("float32"), 1)


_land = None


def _landmask(b, size):
    """Thematic layers stop at the coast and at the city limits."""
    global _land
    if _land is None:
        _land = gpd.read_file(WORK / "districts.gpkg").to_crs(3857).geometry.union_all().buffer(60)
    from rasterio.features import rasterize
    from rasterio.transform import from_bounds as tfb

    g = _land.intersection(shapely.box(*b))
    if g.is_empty:
        return None
    return rasterize([g], out_shape=(size, size), transform=tfb(*b, size, size), dtype="uint8").astype(bool)


def _read(path, b, size, bands=(1,), resampling=Resampling.bilinear):
    from rasterio.transform import from_bounds as tfb

    with rasterio.open(path) as s:
        l, bt, r, tp = rasterio.warp.transform_bounds("EPSG:3857", s.crs, *b)
        if l > s.bounds.right or r < s.bounds.left or bt > s.bounds.top or tp < s.bounds.bottom:
            return None
        with WarpedVRT(s, crs="EPSG:3857", transform=tfb(*b, size, size), width=size, height=size, resampling=resampling) as v:
            return v.read(list(bands)).astype("float32")


def tile(args):
    layer, z, x, y = args
    b = mercantile.xy_bounds(x, y, z)
    b = (b.left, b.bottom, b.right, b.top)
    if layer.startswith("s2_"):
        a = _read(WORK / f"{layer}.tif", b, SIZE, (1, 2, 3), Resampling.cubic if z >= 12 else Resampling.average)
        if a is None or not (a[0] > 0).any():
            return None
        m = a.min(0) > 0
        rgb = np.clip((a / 1e4 - 0.028) / (0.30 - 0.028), 0, 1) ** (1 / 1.55)
        grey = rgb.mean(0, keepdims=True)
        rgb = np.clip(grey + (rgb - grey) * 1.12, 0, 1)
        img = np.moveaxis((rgb * 255).round().astype("uint8"), 0, -1)
        im = Image.fromarray(np.dstack([img, (m * 255).astype("uint8")])) if not m.all() else Image.fromarray(img)
        o = io.BytesIO(); im.save(o, "WEBP", quality=52, method=6)
        return z, x, y, o.getvalue()
    if layer == "terrain":
        a = _read(WORK / "dem_smooth.tif", b, 256, (1,), Resampling.bilinear)
        if a is None:
            return None
        v = np.round((np.where(a[0] == 0, -28, a[0]) + 32768) * 2) / 2  # half-metre steps
        rgb = np.dstack([v // 256, v % 256, (v % 1) * 256]).astype("uint8")
        o = io.BytesIO(); Image.fromarray(rgb).save(o, "WEBP", lossless=True, quality=90, method=5)
        return z, x, y, o.getvalue()
    mask = _landmask(b, SIZE)
    if mask is None or not mask.any():
        return None
    if layer == "canopy":
        out = np.zeros((SIZE, SIZE), "float32")
        for f in sorted((RAW / "canopy").glob("*.tif")):
            with rasterio.open(f) as s:
                if s.bounds.left > b[2] or s.bounds.right < b[0] or s.bounds.bottom > b[3] or s.bounds.top < b[1]:
                    continue
                w = from_bounds(*b, transform=s.transform)
                q = s.read(1, window=w, out_shape=(SIZE, SIZE), boundless=True, fill_value=0, resampling=Resampling.average if z < 15 else Resampling.nearest)
                out = np.maximum(out, q.astype("float32"))
        if z < 14:  # averaged heights: show share of canopy rather than height
            out = np.where(out > 0.45, 2 + out * 1.6, 0)
        a = out
    else:
        src = {"pm25": "pm25", "traffic": "traffic_index", "noise": "noise_db", "lst": "lst_2024_2026", "vegetation": "veg_2026", "vegchange": "vegchange", "shade08": "shade_08", "shade14": "shade_14", "shade17": "shade_17"}[layer]
        r = _read(WORK / f"{src}.tif", b, SIZE, (1,), Resampling.cubic_spline if layer == "pm25" else Resampling.bilinear)
        if r is None:
            return None
        a = r[0]
        if layer in ("lst", "pm25"):
            a = np.where(a > 5, a, np.nan)
    if layer == "canopy":  # five flat classes compress to half the size of a smooth ramp
        rgba = CANOPY[np.digitize(a, [2, 4, 8, 14])]
    else:
        rgba = RAMPS["shade" if layer.startswith("shade") else layer](a)
    rgba[~mask] = 0
    if not rgba[..., 3].any():
        return None
    o = io.BytesIO()
    if layer == "canopy":
        Image.fromarray(rgba).save(o, "WEBP", lossless=True, quality=90, method=5)
    else:
        Image.fromarray(rgba).save(o, "WEBP", quality=62, alpha_quality=62, method=4)
    return z, x, y, o.getvalue()


SPEC = {  # layer: (min zoom, max zoom), 512 px tiles
    **{f"s2_{y}": (8, 13) for y in (2016, 2018, 2020, 2022, 2024, 2026)},
    "pm25": (8, 11), "traffic": (9, 13), "noise": (9, 12), "lst": (8, 12), "vegetation": (9, 12), "vegchange": (9, 12),
    "shade08": (11, 13), "shade14": (11, 13), "shade17": (11, 13), "canopy": (10, 15), "terrain": (8, 12),
}


def build(layer: str, pool) -> None:
    z0, z1 = SPEC[layer]
    if layer.startswith("s2_"):
        c = gpd.GeoSeries([shapely.box(*SHOW)], crs=32639).to_crs(4326).total_bounds
        box = (max(c[0], 49.53), c[1], min(c[2], 50.42), c[3])
    else:
        box = BBOX_WGS84
    if layer == "canopy":
        # detail only where people live: tiles that touch a street
        e = gpd.read_parquet(WORK / "scored2.parquet", columns=["geometry"]).to_crs(4326).geometry.interpolate(0.5, normalized=True)
        jobs = {(layer, t.z, t.x, t.y) for z in range(z0, z1 + 1) for t in {mercantile.tile(p.x, p.y, z) for p in e.values}}
    else:
        jobs = {(layer, t.z, t.x, t.y) for t in mercantile.tiles(*box, zooms=range(z0, z1 + 1))}
    res = [r for r in pool.map(tile, sorted(jobs), chunksize=4) if r]
    res.sort(key=lambda r: zxy_to_tileid(r[0], r[1], r[2]))
    out = WEB_DATA / "raster" / f"{layer}.pmtiles"
    out.parent.mkdir(exist_ok=True, parents=True)
    with out.open("wb") as f:
        w = Writer(f)
        for z, x, y, data in res:
            w.write_tile(zxy_to_tileid(z, x, y), data)
        w.finalize({"tile_type": TileType.WEBP, "tile_compression": Compression.NONE, "min_zoom": z0, "max_zoom": z1,
                    "min_lon_e7": int(box[0] * 1e7), "min_lat_e7": int(box[1] * 1e7), "max_lon_e7": int(box[2] * 1e7), "max_lat_e7": int(box[3] * 1e7),
                    "center_zoom": 11, "center_lon_e7": int(49.87 * 1e7), "center_lat_e7": int(40.40 * 1e7)}, {"name": layer, "tileSize": 256 if layer == "terrain" else SIZE})
    print(f"{layer:11s} {len(res):5d} tiles {out.stat().st_size / 1e6:6.1f} MB", flush=True)


if __name__ == "__main__":
    import warnings

    warnings.filterwarnings("ignore")
    names = sys.argv[1:] or list(SPEC)
    _prepare()
    with ProcessPoolExecutor(4) as pool:
        for n in names:
            build(n, pool)

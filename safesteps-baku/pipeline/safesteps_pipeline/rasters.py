"""Raster surfaces on the 10 m grid: vegetation, canopy, traffic exposure, noise and shade."""
from __future__ import annotations

import math
import sys

import geopandas as gpd
import numpy as np
import rasterio
import shapely
from numba import njit, prange
from rasterio.features import rasterize
from rasterio.transform import from_origin
from rasterio.warp import Resampling, reproject, transform_bounds
from rasterio.windows import from_bounds as window_from_bounds
from scipy.ndimage import uniform_filter
from scipy.signal import oaconvolve

from .config import CRS, GRID_BOUNDS, GRID_H, GRID_RES, GRID_W, RAW, WORK, load_shared
from .imagery import TRANSFORM

PROF = dict(driver="GTiff", width=GRID_W, height=GRID_H, count=1, crs=CRS, transform=TRANSFORM, tiled=True,
            blockxsize=512, blockysize=512, compress="deflate", BIGTIFF="IF_SAFER")


def save(name: str, a: np.ndarray, **tags) -> None:
    a = np.asarray(a)
    with rasterio.open(WORK / f"{name}.tif", "w", **(PROF | dict(dtype=a.dtype.name, predictor=2 if a.dtype.kind in "iu" else 3))) as d:
        d.write(a, 1)
        d.update_tags(**{k: str(v) for k, v in tags.items()})


def load(name: str) -> np.ndarray:
    with rasterio.open(WORK / f"{name}.tif") as d:
        return d.read(1)


def disc_mean(a: np.ndarray, radius_m: float) -> np.ndarray:
    r = int(round(radius_m / GRID_RES))
    y, x = np.ogrid[-r : r + 1, -r : r + 1]
    k = (x * x + y * y <= r * r + r).astype("float32")
    return oaconvolve(a.astype("float32"), k / k.sum(), mode="same").clip(0, None).astype("float32")


YEARS = (2016, 2018, 2020, 2022, 2024, 2026)


def ndvi_anchors() -> dict:
    """Reference targets that should not change: bare ground and permanent dense parkland.

    2016 was processed with an older atmospheric correction and wet years lift every pixel a
    little. Each year's NDVI is stretched so that both reference targets match the 2018-2026 mean.
    """
    import json

    red, ndvi = [], []
    for y in YEARS:
        with rasterio.open(WORK / f"s2_{y}.tif") as d:
            a = d.read([1, 5], out_shape=(2, GRID_H // 5, GRID_W // 5), resampling=Resampling.nearest).astype("float32") / 1e4
        red.append(a[0]); ndvi.append(a[1])
    red, ndvi = np.stack(red), np.stack(ndvi)
    ok = (red > 0).all(0)
    bare = ok & (ndvi.max(0) < 0.16) & (ndvi.min(0) > 0.02) & (red.min(0) > 0.12)
    dense = ok & (ndvi.min(0) > 0.40)
    b = {y: float(np.median(ndvi[i][bare])) for i, y in enumerate(YEARS)}
    v = {y: float(np.median(ndvi[i][dense])) for i, y in enumerate(YEARS)}
    ref_b, ref_v = np.mean([b[y] for y in YEARS[1:]]), np.mean([v[y] for y in YEARS[1:]])
    out = {"bare": b, "dense": v, "ref_bare": float(ref_b), "ref_dense": float(ref_v), "n_bare": int(bare.sum()), "n_dense": int(dense.sum())}
    (WORK / "ndvi_anchors.json").write_text(json.dumps(out))
    return out


def vegetation() -> None:
    """Share of green vegetation from normalised NDVI (Carlson and Ripley 1997)."""
    an = ndvi_anchors()
    print("bare", {k: round(v, 3) for k, v in an["bare"].items()}, "dense", {k: round(v, 3) for k, v in an["dense"].items()}, an["n_bare"], an["n_dense"])
    for y in YEARS:
        with rasterio.open(WORK / f"s2_{y}.tif") as d:
            ndvi = d.read(5).astype("float32") / 1e4
            nir = d.read(4)
        gain = (an["ref_dense"] - an["ref_bare"]) / (an["dense"][y] - an["bare"][y])
        ndvi = (ndvi - an["bare"][y]) * gain + an["ref_bare"]
        frac = np.clip((ndvi - 0.10) / (0.75 - 0.10), 0, 1) ** 2
        frac[nir < 600] = 0  # water and deep shadow
        save(f"veg_{y}", (frac * 100).round().astype("uint8"))
    print("vegetation done")


def canopy() -> None:
    share = np.zeros((GRID_H, GRID_W), "float32")
    fine = 5  # 2 m sub-grid, then block mean
    for f in sorted((RAW / "canopy").glob("*.tif")):
        with rasterio.open(f) as src:
            b = transform_bounds(src.crs, CRS, *src.bounds)
            x0 = max(GRID_BOUNDS[0], math.floor(b[0] / 10) * 10); x1 = min(GRID_BOUNDS[2], math.ceil(b[2] / 10) * 10)
            y0 = max(GRID_BOUNDS[1], math.floor(b[1] / 10) * 10); y1 = min(GRID_BOUNDS[3], math.ceil(b[3] / 10) * 10)
            if x1 <= x0 or y1 <= y0:
                continue
            w, h = int((x1 - x0) / 10), int((y1 - y0) / 10)
            d = np.zeros((h * fine, w * fine), "uint8")
            reproject(rasterio.band(src, 1), d, dst_transform=from_origin(x0, y1, 10 / fine, 10 / fine), dst_crs=CRS, resampling=Resampling.nearest, num_threads=4)
            m = (d >= 2).reshape(h, fine, w, fine).mean(axis=(1, 3), dtype="float32")
            r, c = int((GRID_BOUNDS[3] - y1) / 10), int((x0 - GRID_BOUNDS[0]) / 10)
            share[r : r + h, c : c + w] = np.maximum(share[r : r + h, c : c + w], m)
    save("canopy_share", (share * 100).round().astype("uint8"))
    print("canopy done, share over grid", round(float(share.mean()) * 100, 2), "%")


def _road_flow() -> np.ndarray:
    """Vehicle-metres per cell from assumed flows by class. One-way carriageways carry half."""
    from .streets import CLASSES

    flow = load_shared("cesi.json")["traffic_assumed"]["flow"]
    r = gpd.read_parquet(WORK / "roads.parquet")
    r = r[~r.tunnel]
    acc = np.zeros((GRID_H, GRID_W), "float32")
    for c, g in r.groupby("cls"):
        f = flow.get(CLASSES[c], 0)
        for one, gg in g.groupby("oneway"):
            q = f * (0.5 if one and c <= 5 else 1)
            pts = shapely.get_coordinates(shapely.line_interpolate_point(*_samples(gg.geometry.values, 5.0)))
            col = ((pts[:, 0] - GRID_BOUNDS[0]) / GRID_RES).astype(int)
            row = ((GRID_BOUNDS[3] - pts[:, 1]) / GRID_RES).astype(int)
            ok = (col >= 0) & (col < GRID_W) & (row >= 0) & (row < GRID_H)
            np.add.at(acc, (row[ok], col[ok]), q * 5.0)
    return acc


def _samples(geoms, step):
    L = shapely.length(geoms)
    n = np.maximum(1, np.round(L / step).astype(int))
    idx = np.repeat(np.arange(len(geoms)), n)
    first = np.repeat(np.cumsum(n) - n, n)
    k = np.arange(n.sum()) - first
    return geoms[idx], (k + 0.5) / n[idx] * L[idx]


def traffic() -> None:
    """Relative exposure to exhaust: flow-weighted, exponential decay with distance."""
    cfg = load_shared("cesi.json")["air"]
    acc = _road_flow()
    D = cfg["traffic_decay_m"]
    R = 40
    y, x = np.ogrid[-R : R + 1, -R : R + 1]
    d = np.hypot(x, y) * GRID_RES
    k = np.exp(-d / D) * (d <= 400)
    # scale: standing at the kerb of an endless straight road with flow q gives q
    line = np.exp(-np.abs(np.arange(-R, R + 1)) * GRID_RES / D).sum() * GRID_RES
    e = oaconvolve(acc, (k / line).astype("float32"), mode="same").clip(0, None)
    idx = 1 - np.exp(-e / cfg["traffic_half_flow"] * math.log(2))
    save("traffic_index", (idx * 100).round().astype("uint8"))
    print("traffic index pct", np.percentile(idx[acc > 0] * 100, [5, 25, 50, 75, 95]).round())

    # noise: line sources, energy falls with 1/distance; level near 10 m follows CRTN (1988)
    from .streets import CLASSES

    r = gpd.read_parquet(WORK / "roads.parquet")
    r = r[~r.tunnel]
    flow = load_shared("cesi.json")["traffic_assumed"]["flow"]
    en = np.zeros((GRID_H, GRID_W), "float32")
    for (c, v, one), g in r.groupby(["cls", "speed", "oneway"]):
        q = max(1.0, flow.get(CLASSES[c], 0) * (0.5 if one and c <= 5 else 1))
        vv = max(20, v)
        hgv = 5 if c <= 4 else 1
        l10 = 42.2 + 10 * math.log10(q) + 33 * math.log10(vv + 40 + 500 / vv) + 10 * math.log10(1 + 5 * hgv / vv) - 68.8
        leq = l10 - 3
        pts = shapely.get_coordinates(shapely.line_interpolate_point(*_samples(g.geometry.values, 5.0)))
        col = ((pts[:, 0] - GRID_BOUNDS[0]) / GRID_RES).astype(int); row = ((GRID_BOUNDS[3] - pts[:, 1]) / GRID_RES).astype(int)
        ok = (col >= 0) & (col < GRID_W) & (row >= 0) & (row < GRID_H)
        np.add.at(en, (row[ok], col[ok]), 10 ** (leq / 10) * 5.0)
    R = 50
    y, x = np.ogrid[-R : R + 1, -R : R + 1]
    d2 = (np.hypot(x, y) * GRID_RES) ** 2 + 5.0**2
    # beyond spreading, ground and buildings take off about 4 dB per 100 m (CRTN soft ground plus screening)
    k = 1 / d2 * np.exp(-np.hypot(x, y) * GRID_RES / 100.0) * (np.hypot(x, y) <= R)
    al = np.hypot(np.arange(-R, R + 1) * GRID_RES, 10.0)
    ref = (1 / al**2 * np.exp(-al / 100.0)).sum() * GRID_RES  # straight road seen from 10 m
    lev = 10 * np.log10(oaconvolve(en, (k / ref).astype("float32"), mode="same").clip(1, None) + 10**4.0)
    save("noise_db", lev.round().astype("uint8"))
    print("noise dB on streets", np.percentile(lev[acc > 0], [5, 25, 50, 75, 95]).round())


# ---------------------------------------------------------------------------------------- shade
SH = 3  # metres per cell for the shade model


@njit(parallel=True, cache=True)
def _cast(h, base, dx, dy, tan_alt, cell, steps):
    H, W = h.shape
    out = np.zeros((H, W), np.uint8)
    for r in prange(H):
        for c in range(W):
            for k in range(1, steps):
                rr = int(r - dy * k + 0.5)
                cc = int(c + dx * k + 0.5)
                if rr < 0 or rr >= H or cc < 0 or cc >= W:
                    break
                if h[rr, cc] - base > k * cell * tan_alt:
                    out[r, c] = 1
                    break
    return out


def sun(hour_local: float, day: int = 152, lat: float = 40.4, lon: float = 49.87, tz: float = 4.0):
    """Altitude and azimuth (degrees, clockwise from north). Day 152 is 1 June."""
    b = 2 * math.pi * (day - 81) / 364
    eot = 9.87 * math.sin(2 * b) - 7.53 * math.cos(b) - 1.5 * math.sin(b)
    dec = math.radians(23.45 * math.sin(2 * math.pi * (284 + day) / 365))
    solar = hour_local + (4 * (lon - 15 * tz) + eot) / 60
    H = math.radians(15 * (solar - 12)); p = math.radians(lat)
    alt = math.asin(math.sin(p) * math.sin(dec) + math.cos(p) * math.cos(dec) * math.cos(H))
    az = math.degrees(math.atan2(math.sin(H), math.cos(H) * math.sin(p) - math.tan(dec) * math.cos(p))) + 180
    return math.degrees(alt), az % 360


def building_heights() -> gpd.GeoDataFrame:
    import pyarrow.parquet as pq

    out = WORK / "buildings.parquet"
    if out.exists():
        return gpd.read_parquet(out)
    t = pq.read_table(RAW / "overture" / "buildings_baku.parquet").to_pandas()
    g = gpd.GeoDataFrame(t[["height", "num_floors", "class", "subtype"]], geometry=shapely.from_wkb(t["geometry"].values), crs=4326)
    g["src"] = [s[0]["dataset"] if s is not None and len(s) else "" for s in t["sources"]]
    area = gpd.read_file(WORK / "districts.gpkg").to_crs(4326).geometry.union_all().buffer(0.003)
    shapely.prepare(area)
    g = g[shapely.intersects(area, g.geometry.values) & ~t["is_underground"].fillna(False).values.astype(bool)].to_crs(CRS)
    a = g.area
    h = g.height.where(g.height.between(2, 260))
    h = h.fillna(g.num_floors.where(g.num_floors.between(1, 80)) * 3.1 + 1)
    g["h_known"] = h.notna()
    # no height anywhere: small footprints are single-family houses, larger ones low blocks
    guess = np.select([a < 60, a < 250, a < 1000], [3.0, 4.5, 6.0], 8.0)
    g["h"] = np.where(h.notna(), h, guess).astype("float32")
    g = g[a > 12][["h", "h_known", "class", "subtype", "src", "geometry"]].reset_index(drop=True)
    g.to_parquet(out)
    print("buildings in study area", len(g), "with recorded height", int(g.h_known.sum()))
    return g


def shade() -> None:
    """Share of each 9 m cell in shade at 08:00, 14:00 and 17:00 on 1 June, from buildings and trees."""
    g = building_heights()
    tree = g.sindex
    times = {8: sun(8), 14: sun(14), 17: sun(17)}
    print("sun", {k: (round(a, 1), round(z)) for k, (a, z) in times.items()})
    W, H = (GRID_BOUNDS[2] - GRID_BOUNDS[0]) // 10, (GRID_BOUNDS[3] - GRID_BOUNDS[1]) // 10
    out = {k: np.zeros((H, W), "uint8") for k in times}
    e = gpd.read_parquet(WORK / "edges.parquet", columns=["geometry"])
    has = np.zeros((H // 300 + 1, W // 300 + 1), bool)
    b = e.geometry.bounds.values
    for x, y in ((b[:, 0], b[:, 1]), (b[:, 2], b[:, 3])):
        has[((GRID_BOUNDS[3] - y) / 3000).astype(int).clip(0, has.shape[0] - 1), ((x - GRID_BOUNDS[0]) / 3000).astype(int).clip(0, has.shape[1] - 1)] = True
    chm = [rasterio.open(f) for f in sorted((RAW / "canopy").glob("*.tif"))]
    chb = [transform_bounds(c.crs, CRS, *c.bounds) for c in chm]
    pad = 240
    for i, j in zip(*np.where(has)):
        x0, y1 = GRID_BOUNDS[0] + j * 3000, GRID_BOUNDS[3] - i * 3000
        bx = (x0 - pad, y1 - 3000 - pad, x0 + 3000 + pad, y1 + pad)
        n = int((3000 + 2 * pad) / SH)
        tr = from_origin(bx[0], bx[3], SH, SH)
        h = np.zeros((n, n), "float32")
        ix = tree.query(shapely.box(*bx))
        if len(ix):
            order = ix[np.argsort(g.h.values[ix])]
            h = rasterize(((geom, v) for geom, v in zip(g.geometry.values[order], g.h.values[order])), out_shape=(n, n), transform=tr, fill=0, dtype="float32")
        roof = h > 0
        can = np.zeros((n, n), "float32")
        for c, cb in zip(chm, chb):
            if cb[0] < bx[2] and cb[2] > bx[0] and cb[1] < bx[3] and cb[3] > bx[1]:
                t = np.zeros((n, n), "float32")
                reproject(rasterio.band(c, 1), t, dst_transform=tr, dst_crs=CRS, resampling=Resampling.nearest)
                can = np.maximum(can, t)
        can[(can < 2.5) | roof] = 0
        top = np.maximum(h, can)
        for k, (alt, az) in times.items():
            a = math.radians(az)
            tan = math.tan(math.radians(alt))
            steps = int(min(pad, 110 / tan) / SH)
            s = _cast(top, 1.3, math.sin(a), math.cos(a), tan, float(SH), steps)
            s[can > 0] = 1  # standing under a crown
            s = s.astype("float32")
            s[roof] = np.nan
            core = s[pad // SH : -pad // SH, pad // SH : -pad // SH]
            # 3 m cells to 10 m cells, open ground only
            yy = (np.arange(core.shape[0]) * SH // 10); xx = (np.arange(core.shape[1]) * SH // 10)
            key = (yy[:, None] * 300 + xx[None, :]).ravel()
            v = core.ravel(); ok = np.isfinite(v)
            num = np.bincount(key[ok], v[ok], minlength=90000); den = np.bincount(key[ok], minlength=90000)
            m = np.divide(num, den, out=np.zeros(90000), where=den > 0).reshape(300, 300)
            r0, c0 = i * 300, j * 300
            hh, ww = min(300, H - r0), min(300, W - c0)
            out[k][r0 : r0 + hh, c0 : c0 + ww] = (m[:hh, :ww] * 100).round().astype("uint8")
    for k, a in out.items():
        save(f"shade_{k:02d}", a, sun=f"{times[k][0]:.1f},{times[k][1]:.0f}")
        print("shade", k, "mean on built cells", round(float(a[a > 0].mean()), 1))


STEPS = {"vegetation": vegetation, "canopy": canopy, "traffic": traffic, "shade": shade}

if __name__ == "__main__":
    for s in sys.argv[1:] or STEPS:
        STEPS[s]()

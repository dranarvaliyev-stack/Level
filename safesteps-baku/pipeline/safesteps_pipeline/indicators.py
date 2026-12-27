"""Eight indicators for every block, each with the quality of the evidence behind it."""
from __future__ import annotations

import geopandas as gpd
import numpy as np
import pandas as pd
import rasterio
import shapely
from rasterio.warp import Resampling, reproject
from scipy.ndimage import gaussian_filter, uniform_filter
from scipy.sparse import coo_matrix
from scipy.sparse.csgraph import dijkstra
from shapely.strtree import STRtree

from .cesi import CFG, IDS, combine, curve
from .config import CRS, GRID_BOUNDS, GRID_H, GRID_RES, GRID_W, RAW, WORK
from .imagery import TRANSFORM
from .rasters import _samples, disc_mean, load
from .streets import CLASSES, FOOT_ONLY, MAJOR

Q = CFG["evidence_quality"]
PAVED = {"asphalt", "paved", "paving_stones", "concrete", "sett", "cobblestone", "concrete:plates", "concrete:lanes", "bricks", "tiles", "granite", "stone", "marble"}
UNPAVED = {"unpaved", "gravel", "ground", "dirt", "sand", "compacted", "fine_gravel", "earth", "grass", "pebblestone", "mud", "rock", "wood"}


class Sampler:
    """Mean of a raster along every edge, sampled each 10 m."""

    def __init__(self, geoms, step=10.0):
        g, d = _samples(geoms, step)
        pts = shapely.get_coordinates(shapely.line_interpolate_point(g, d))
        L = shapely.length(geoms)
        n = np.maximum(1, np.round(L / step).astype(int))
        self.eid = np.repeat(np.arange(len(geoms)), n)
        self.n = n
        self.xy = pts
        self.col = ((pts[:, 0] - GRID_BOUNDS[0]) / GRID_RES).astype(int).clip(0, GRID_W - 1)
        self.row = ((GRID_BOUNDS[3] - pts[:, 1]) / GRID_RES).astype(int).clip(0, GRID_H - 1)

    def mean(self, a):
        v = a[self.row, self.col].astype("float64") if a.ndim == 2 else a.astype("float64")
        ok = np.isfinite(v)
        s = np.bincount(self.eid[ok], v[ok], minlength=len(self.n))
        c = np.bincount(self.eid[ok], minlength=len(self.n))
        return np.divide(s, c, out=np.full(len(self.n), np.nan), where=c > 0)


def to_grid(path, band=1, resampling=Resampling.bilinear, dtype="float32", fill=np.nan):
    out = np.full((GRID_H, GRID_W), fill, dtype)
    with rasterio.open(path) as s:
        a = s.read(band).astype(dtype)
        if s.nodata is not None and not np.isnan(s.nodata):
            a[a == s.nodata] = fill
        reproject(a, out, src_transform=s.transform, src_crs=s.crs, dst_transform=TRANSFORM, dst_crs=CRS, src_nodata=np.nan, dst_nodata=np.nan, resampling=resampling, num_threads=4)
    return out


def pm25_cells(lon, lat):
    """Mean of the last three years of the satellite-derived grid. Nearest cell: the data are about 1 km."""
    z = np.load(RAW / "pm25" / "acag_baku.npz")
    p = np.nanmean(z["pm25"][-3:], axis=0)
    iy = np.abs(z["lat"][:, None] - np.asarray(lat)[None, :]).argmin(0) if len(lat) < 5000 else np.round((lat - z["lat"][0]) / 0.01).astype(int).clip(0, len(z["lat"]) - 1)
    ix = np.abs(z["lon"][:, None] - np.asarray(lon)[None, :]).argmin(0) if len(lon) < 5000 else np.round((lon - z["lon"][0]) / 0.01).astype(int).clip(0, len(z["lon"]) - 1)
    return p[iy, ix]


def parallel_footway(e: gpd.GeoDataFrame) -> np.ndarray:
    """Share of each road block that has a mapped footway running alongside (within 18 m, similar direction)."""
    foot = e[(e.cls.isin([CLASSES.index("footway"), CLASSES.index("pedestrian"), CLASSES.index("path")])) & (e.footway != "crossing")]
    segs, brg = [], []
    for g in foot.geometry.values:
        c = np.asarray(g.coords)
        for a, b in zip(c, c[1:]):
            segs.append(shapely.linestrings([a, b])); brg.append(np.degrees(np.arctan2(b[1] - a[1], b[0] - a[0])) % 180)
    segs, brg = np.array(segs), np.array(brg)
    tree = STRtree(segs)
    road = ~e.cls.isin(list(FOOT_ONLY)).values
    geoms = e.geometry.values[road]
    g, d = _samples(geoms, 12.0)
    p = shapely.line_interpolate_point(g, d)
    q = shapely.line_interpolate_point(g, np.minimum(d + 1.0, shapely.length(g)))
    p0 = shapely.line_interpolate_point(g, np.maximum(d - 1.0, 0))
    a, b = shapely.get_coordinates(p0), shapely.get_coordinates(q)
    dirn = np.degrees(np.arctan2(b[:, 1] - a[:, 1], b[:, 0] - a[:, 0])) % 180
    ip, js = tree.query(p, predicate="dwithin", distance=18.0)
    diff = np.abs(dirn[ip] - brg[js]); diff = np.minimum(diff, 180 - diff)
    hit = np.zeros(len(p), bool)
    hit[ip[diff < 28]] = True
    n = np.maximum(1, np.round(shapely.length(geoms) / 12.0).astype(int))
    eid = np.repeat(np.arange(len(geoms)), n)
    share = np.bincount(eid, hit, minlength=len(geoms)) / n
    out = np.zeros(len(e))
    out[road] = share
    return out


def crossing_distance() -> tuple[gpd.GeoDataFrame, dict]:
    """Along through roads: how far is the nearest mapped place to cross?

    Counts signals, marked crossings and unspecified mapped crossings, and foot bridges or
    underpasses that cut the road line.
    """
    r = gpd.read_parquet(WORK / "roads.parquet")
    r = r[(r.cls >= 1) & (r.cls <= MAJOR) & ~r.tunnel].reset_index(drop=True)
    P = gpd.read_parquet(WORK / "points.parquet")
    good = set(P[(P.kind == "crossing") & P.cross.isin(["signals", "marked", "unspecified"])].osm)
    e = gpd.read_parquet(WORK / "edges.parquet")
    sep = e[(e.cls.isin(list(FOOT_ONLY))) & ((e.tunnel.isin(["yes", "building_passage"])) | (e.bridge == "yes"))]
    ids, ix = {}, []
    U, V, W, xy = [], [], [], []
    for nodes, g in zip(r.nodes, r.geometry.values):
        c = np.asarray(g.coords)
        k = [ids.setdefault(int(n), len(ids)) for n in nodes]
        for a, b, p, q in zip(k, k[1:], c, c[1:]):
            U.append(a); V.append(b); W.append(max(0.1, float(np.hypot(*(p - q)))))
        for n, p in zip(k, c):
            if n >= len(xy):
                xy.append(tuple(p))
    n = len(ids)
    src = {ids[o] for o in good if o in ids}
    grade = 0
    st = STRtree(shapely.points(np.array(xy)))
    rt = STRtree(r.geometry.values)
    for g in sep.geometry.values:
        for h in rt.query(g, predicate="crosses"):
            pt = g.intersection(r.geometry.values[h])
            near = st.query_nearest(pt.centroid, max_distance=60)
            if len(near):
                src.add(int(near[0])); grade += 1
    m = coo_matrix((W + W, (U + V, V + U)), shape=(n, n)).tocsr()
    dist = dijkstra(m, indices=list(src), min_only=True)
    r["d"] = [np.array([dist[ids[int(o)]] for o in nodes]) for nodes in r.nodes]
    stats = {"crossing_points": len(src), "grade_separated_hits": grade}
    return r, stats


def run() -> None:
    e = gpd.read_parquet(WORK / "edges.parquet")
    n = len(e)
    S = Sampler(e.geometry.values)
    cls = np.array([CLASSES[c] for c in e.cls])
    foot = e.cls.isin(list(FOOT_ONLY)).values
    A = {}

    # ------------------------------------------------------------------ satellite and terrain values
    A["canopy"] = S.mean(disc_mean(load("canopy_share"), 25))
    A["veg"] = S.mean(disc_mean(load("veg_2026"), 50))
    A["veg16"] = S.mean(disc_mean(load("veg_2016"), 50))
    lst = to_grid(WORK / "lst_2024_2026.tif")
    A["lst"] = S.mean(lst); del lst
    for h in ("08", "14", "17"):
        A[f"shade{int(h)}"] = S.mean(uniform_filter(load(f"shade_{h}").astype("float32"), 3))
    A["traffic"] = S.mean(load("traffic_index"))
    A["db"] = S.mean(load("noise_db"))
    dem = to_grid(RAW / "dem" / "nasadem_baku.tif")
    dem = gaussian_filter(np.nan_to_num(dem, nan=-28.0), 4)
    gy, gx = np.gradient(dem, GRID_RES)
    zx, zy = gx[S.row, S.col], -gy[S.row, S.col]
    g, d = _samples(e.geometry.values, 10.0)
    a = shapely.get_coordinates(shapely.line_interpolate_point(g, np.maximum(d - 2, 0)))
    b = shapely.get_coordinates(shapely.line_interpolate_point(g, np.minimum(d + 2, shapely.length(g))))
    t = b - a; t /= np.maximum(np.hypot(t[:, 0], t[:, 1]), 1e-6)[:, None]
    A["slope"] = S.mean(np.abs(zx * t[:, 0] + zy * t[:, 1]) * 100)
    A["elev"] = S.mean(dem); del dem, gx, gy
    mid = gpd.GeoSeries(e.geometry.interpolate(0.5, normalized=True), crs=CRS).to_crs(4326)
    A["pm25"] = pm25_cells(mid.x.values, mid.y.values).astype("float64")
    pop = to_grid(RAW / "worldpop" / "aze_T_u18_2026.tif", resampling=Resampling.nearest)
    pop = np.where(np.isfinite(pop) & (pop > 0), pop, 0)
    A["u18"] = S.mean(disc_mean(pop, 100))  # children per 100 m WorldPop cell around the block
    del pop

    # ------------------------------------------------------------------ evidence from the map
    par = parallel_footway(e)
    A["parallel"] = par
    P = gpd.read_parquet(WORK / "points.parquet")
    lamps = STRtree(P[P.kind == "street_lamp"].geometry.values)
    near_lamp = np.zeros(n, "int32")
    i, _ = lamps.query(e.geometry.values, predicate="dwithin", distance=22.0)
    np.add.at(near_lamp, i, 1)
    calm = STRtree(P[P.kind == "traffic_calming"].geometry.values)
    calmed = np.zeros(n, bool); calmed[calm.query(e.geometry.values, predicate="dwithin", distance=40.0)[0]] = True

    # distance to a crossing, along the road
    r, cs = crossing_distance()
    dmap = {}
    for w, d in zip(r.way, r.d):
        dmap[w] = d
    from collections import defaultdict
    nd = defaultdict(lambda: np.inf)
    for nodes, d in zip(r.nodes, r.d):
        for o, v in zip(nodes, d):
            nd[int(o)] = min(nd[int(o)], v)
    N = pd.read_parquet(WORK / "nodes.parquet", columns=["osm"]).osm.values
    du = np.array([nd[int(o)] for o in N])
    L = e.length.values
    # farthest point of the block from a crossing reached at either end
    A["cross_m"] = np.where(e.cls.values <= MAJOR, np.minimum((du[e.u.values] + du[e.v.values] + L) / 2, 5000), np.nan)
    print("crossing network", cs)

    # ------------------------------------------------------------------ scores
    s = np.full((n, 8), np.nan); q = np.zeros((n, 8))
    k = {v: i for i, v in enumerate(IDS)}

    # road
    R = CFG["road"]
    v = e.speed.values.astype("float64")
    score = curve(R["speed"], v) - np.array([R["volume_penalty"].get(c, 0) for c in cls])
    score += np.where((par >= 0.5) & (e.cls.values <= 6), R["separate_footway_bonus"], 0)
    c = R["crossing"]; dm = A["cross_m"]
    thr = e.cls.values <= MAJOR
    score += np.where(thr, np.select([dm <= c["near_m"], dm <= c["ok_m"]], [c["near_controlled"], c["ok"]], c["gap"]), 0)
    lanes = pd.to_numeric(e.lanes, errors="coerce").fillna(0).values
    score += np.where(lanes >= 6, R["lanes"]["6"], np.where(lanes >= 4, R["lanes"]["4"], 0)) + np.where(calmed, 4, 0)
    ce = R["crossing_edge"]
    is_cross = (e.footway == "crossing").values
    kind = e.crossing.map({"traffic_signals": "signals", "marked": "marked", "uncontrolled": "marked", "zebra": "marked", "unmarked": "unmarked"}).fillna("unspecified")
    score = np.where(foot, R["traffic_free"], score)
    score = np.where(is_cross, [ce[x] for x in kind], score)
    s[:, k["road"]] = np.clip(score, 0, 100)
    bulk = (e.speed_src == "tagged").values & np.isin(cls, ["living_street", "service"])
    q[:, k["road"]] = np.where(foot, Q["mapped"], np.where(bulk, Q["bulk_tagged"], np.where(e.speed_src == "tagged", Q["mapped"], Q["assumed"])))

    # air
    a_ = CFG["air"]
    s[:, k["air"]] = a_["background_share"] * curve(a_["pm25"], A["pm25"]) + (1 - a_["background_share"]) * (100 - A["traffic"])
    q[:, k["air"]] = Q["modelled"]

    # sidewalk and accessibility: only where the map says something about walking space
    W = CFG["walk"]; B = W["base"]
    base = np.full(n, np.nan); wq = np.zeros(n)
    for cc in ("pedestrian", "footway", "path", "steps", "track"):
        base[cls == cc] = B[cc]; wq[cls == cc] = Q["mapped"]
    road = ~foot & (cls != "track")
    m = road & (par >= 0.5); base[m] = B["parallel_footway"]; wq[m] = Q["inferred"]
    sw = e[["sidewalk", "sidewalk:both", "sidewalk:left", "sidewalk:right"]].fillna("")
    both = sw["sidewalk"].isin(["both", "yes", "separate"]) | sw["sidewalk:both"].isin(["yes", "separate"]) | (sw["sidewalk:left"].isin(["yes", "separate"]) & sw["sidewalk:right"].isin(["yes", "separate"]))
    one = sw["sidewalk"].isin(["left", "right"]) | sw["sidewalk:left"].isin(["yes", "separate"]) | sw["sidewalk:right"].isin(["yes", "separate"])
    none = sw["sidewalk"].isin(["no", "none"]) | (sw["sidewalk:both"] == "no")
    for mask, val in ((none, "sidewalk_no"), (one, "sidewalk_one"), (both, "sidewalk_both")):
        mm = road & mask.values; base[mm] = B[val]; wq[mm] = Q["mapped"]
    surf = e.surface.fillna("").values
    mod = np.where(np.isin(surf, list(PAVED)), W["surface_paved"], np.where(np.isin(surf, list(UNPAVED)), W["surface_unpaved"], 0))
    mod = mod + e.smoothness.map(W["smoothness"]).fillna(0).values + e.wheelchair.map(W["wheelchair"]).fillna(0).values
    mod = mod + np.where(cls == "steps", 0, curve(W["slope_pct"], A["slope"]))
    s[:, k["walk"]] = np.clip(base + mod, 0, 100); q[:, k["walk"]] = wq

    # greenery
    G = CFG["green"]
    s[:, k["green"]] = G["canopy_share"] * curve(G["canopy_pct"], A["canopy"]) + (1 - G["canopy_share"]) * curve(G["vegetation_pct"], A["veg"])
    q[:, k["green"]] = Q["measured"]

    s[:, k["noise"]] = curve(CFG["noise"]["db"], A["db"]); q[:, k["noise"]] = Q["modelled"]

    lit = e.lit.fillna("").values
    li = np.where(np.isin(lit, ["yes", "24/7", "automatic"]), CFG["light"]["lit_yes"], np.where(lit == "no", CFG["light"]["lit_no"], np.where(near_lamp >= np.maximum(1, L / 45), CFG["light"]["lamps_mapped"], np.nan)))
    s[:, k["light"]] = li; q[:, k["light"]] = np.where(np.isfinite(li), Q["mapped"], 0)
    A["lamps"] = near_lamp

    H = CFG["heat"]
    shade = (A["shade14"] + A["shade17"]) / 2
    s[:, k["heat"]] = np.where(np.isfinite(A["lst"]), H["surface_share"] * curve(H["surface_temp_c"], np.nan_to_num(A["lst"], nan=45)) + (1 - H["surface_share"]) * curve(H["shade_pct"], shade), np.nan)
    q[:, k["heat"]] = np.where(np.isfinite(A["lst"]), 0.7, 0)  # half measured by satellite, half modelled shade

    # cleanliness: OSM can show a hazard, it can never show that a street is clean
    pl = gpd.read_parquet(WORK / "hazard_areas.parquet")
    c1 = STRtree(pl[pl.kind == "construction"].geometry.values); c2 = STRtree(pl[pl.kind != "construction"].geometry.values)
    con = np.zeros(n, bool); con[c1.query(e.geometry.values, predicate="dwithin", distance=40.0)[0]] = True
    was = np.zeros(n, bool); was[c2.query(e.geometry.values, predicate="dwithin", distance=60.0)[0]] = True
    C = CFG["clean"]
    s[:, k["clean"]] = np.select([con & was, con, was], [C["both"], C["construction_near"], C["waste_or_industrial_near"]], np.nan)
    q[:, k["clean"]] = np.where(con | was, Q["inferred"], 0)
    A["construction"] = con; A["industrial"] = was

    res = combine(s, q)
    for i, name in enumerate(IDS):
        e[f"s_{name}"] = s[:, i].round(1)
    for a_n, val in A.items():
        e[a_n] = val
    for a_n, val in res.items():
        e[a_n] = np.round(val, 1)
    e.to_parquet(WORK / "scored.parquet")

    km = L / 1000
    print("scored km", km[np.isfinite(res["score"])].sum().round(), "of", km.sum().round())
    print("CESI percentiles", np.nanpercentile(res["score"], [5, 25, 50, 75, 95]).round(1), "confidence", np.percentile(res["confidence"], [5, 50, 95]).round(1), "coverage", np.percentile(res["coverage"], [5, 50, 95]))
    for i, name in enumerate(IDS):
        ok = np.isfinite(s[:, i])
        print(f"  {name:6s} known on {km[ok].sum()/km.sum():6.1%} of km  median {np.nanmedian(s[:, i]):5.1f}  p10-p90 {np.nanpercentile(s[:, i], 10):.0f}-{np.nanpercentile(s[:, i], 90):.0f}")
    th = thr & (cls != "motorway")
    print("through roads km", km[th].sum().round(), "farther than 150 m from a mapped crossing", round(float(km[th & (dm > 150)].sum() / km[th].sum()) * 100, 1), "%")


if __name__ == "__main__":
    run()

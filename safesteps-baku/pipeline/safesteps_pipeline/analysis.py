"""School surroundings, crossing gaps, park access and district statistics."""
from __future__ import annotations

import json

import geopandas as gpd
import numpy as np
import pandas as pd
import shapely
from scipy.sparse import coo_matrix
from scipy.sparse.csgraph import dijkstra
from shapely.strtree import STRtree

from .cesi import CFG, IDS, WEIGHTS, classify, combine
from .config import CRS, DISTRICTS, GRID_BOUNDS, GRID_RES, RAW, WORK
from .indicators import Sampler, to_grid
from .rasters import disc_mean, load
from .streets import CLASSES, FOOT_ONLY, MAJOR

RADII = (250, 500, 1000)
PARK_MIN_HA = 0.5
WALK_15_MIN = 1000  # metres in 15 minutes at about 4 km/h, the pace of a primary-school child
POPULATED = 0.3  # children per 100 m cell: below this a road is outside built-up areas


def network():
    e = gpd.read_parquet(WORK / "scored.parquet")
    N = pd.read_parquet(WORK / "nodes.parquet")
    n = len(N)
    L = e.length.values
    m = coo_matrix((np.r_[L, L], (np.r_[e.u, e.v], np.r_[e.v, e.u])), shape=(n, n)).tocsr()
    return e, N, m


def add_history(e: gpd.GeoDataFrame) -> gpd.GeoDataFrame:
    S = Sampler(e.geometry.values)
    for y in (2018, 2020, 2022, 2024):
        e[f"veg{y % 100}"] = S.mean(disc_mean(load(f"veg_{y}"), 50))
    e["veg26"] = e["veg"]
    e["lst16"] = S.mean(to_grid(WORK / "lst_2016_2018.tif"))
    # the two thermal periods had different weather: compare each block with the city's own median
    land = np.isfinite(e.lst) & np.isfinite(e.lst16)
    e["lst_change"] = np.where(land, (e.lst - np.nanmedian(e.lst[land])) - (e.lst16 - np.nanmedian(e.lst16[land])), np.nan)
    return e


def entrances(s: gpd.GeoDataFrame, N: pd.DataFrame) -> list[np.ndarray]:
    """Network nodes where a child steps out of the school: close to the grounds, else the nearest one."""
    main = N[N.main]
    pts = shapely.points(main.x.values, main.y.values)
    t = STRtree(pts)
    ids = main.index.values
    out = []
    for g in s.geometry.values:
        edge = g.buffer(12) if g.geom_type != "Point" else g
        k = t.query(edge, predicate="dwithin", distance=25.0 if g.geom_type != "Point" else 35.0)
        if not len(k):
            k = t.query_nearest(g)
        out.append(ids[k])
    return out


def surroundings(e, sel, w) -> dict:
    """Length-weighted picture of a set of blocks."""
    x = e.iloc[sel]
    tot = w.sum()
    avg = lambda c: float(np.average(x[c].fillna(x[c].mean()), weights=w)) if x[c].notna().any() else None
    r = {"km": round(tot / 1000, 2)}
    sub = []
    for i in IDS:
        v = x[f"s_{i}"].values
        ok = np.isfinite(v)
        # an indicator describes an area only if it is known for at least a quarter of its streets
        sub.append(float(np.average(v[ok], weights=w[ok])) if ok.any() and w[ok].sum() / tot >= 0.25 else np.nan)
        r[f"known_{i}"] = round(float(w[ok].sum() / tot) * 100) if tot else 0
    r["score"] = round(float(np.average(x.score.fillna(x.score.mean()), weights=w)), 1) if x.score.notna().any() else None
    r["low"] = round(float(np.average(x.low.fillna(x.low.mean()), weights=w)), 1)
    r["high"] = round(float(np.average(x.high.fillna(x.high.mean()), weights=w)), 1)
    r["confidence"] = round(avg("confidence") or 0, 1)
    r["sub"] = {i: (None if not np.isfinite(v) else round(v, 1)) for i, v in zip(IDS, sub)}
    thr = (x.cls.values <= MAJOR)
    big = (x.cls.values <= 3)
    r["through_km"] = round(w[thr].sum() / 1000, 2)
    r["gap_km"] = round(w[thr & (x.cross_m.values > 150)].sum() / 1000, 2)
    r["fast_km"] = round(w[(x.speed.values >= 60) & thr].sum() / 1000, 2)
    for a, b in (("pm25", "pm25"), ("traffic", "traffic"), ("db", "db"), ("canopy", "canopy"), ("veg", "veg"), ("veg16", "veg16"), ("lst", "lst"), ("shade8", "shade8"), ("shade14", "shade14"), ("shade17", "shade17")):
        v = avg(a); r[b] = None if v is None else round(v, 1)
    r["loud_pct"] = round(float(w[x.db.values >= 65].sum() / tot) * 100)
    r["steep_pct"] = round(float(w[x.slope.values > 8].sum() / tot) * 100)
    ev = np.isfinite(x["s_walk"].values)
    r["sidewalk_known_pct"] = round(float(w[ev].sum() / tot) * 100)
    r["light_known_pct"] = round(float(w[np.isfinite(x["s_light"].values)].sum() / tot) * 100)
    r["steps"] = int((x.cls == CLASSES.index("steps")).sum())
    return r


def school_reports(e, N, m):
    s = gpd.read_parquet(WORK / "schools.parquet")
    P = gpd.read_parquet(WORK / "points.parquet"); O = gpd.read_parquet(WORK / "pois.parquet")
    G = gpd.read_parquet(WORK / "green_spaces.parquet"); H = gpd.read_parquet(WORK / "hazard_areas.parquet")
    ent = entrances(s, N)
    u, v, L = e.u.values, e.v.values, e.length.values
    cross = P[P.kind == "crossing"]; ct = STRtree(cross.geometry.values)
    bus = O[O.kind == "bus_stop"]; bt = STRtree(bus.geometry.values)
    metro = O[O.kind.isin(["metro_entrance", "metro"])]; mt = STRtree(metro.geometry.values)
    con = H[(H.kind == "construction") & H.recent]; hc = STRtree(con.geometry.values)
    park = G[G.kind.isin(["park", "garden"]) & (G.ha >= PARK_MIN_HA)]; pt = STRtree(park.geometry.values)
    thr = e[(e.cls >= 1) & (e.cls <= 3)]; tt = STRtree(thr.geometry.values)
    nt = STRtree(shapely.points(N.x.values, N.y.values))
    at_park = [nt.query(g, predicate="dwithin", distance=40.0) for g in park.geometry.values]
    fat = shapely.buffer(shapely.simplify(e.geometry.values, 5), 30, quad_segs=1)
    rep, shed = [], []
    ll = gpd.GeoSeries(s.geometry.representative_point(), crs=CRS).to_crs(4326)
    for i, (g, k) in enumerate(zip(s.geometry.values, ent)):
        d = dijkstra(m, indices=k, min_only=True, limit=1400)
        de = np.minimum(d[u], d[v])
        row = {"id": s.osm.iloc[i], "name": s.label.iloc[i], "name_en": s["name:en"].iloc[i], "num": None if pd.isna(s.num.iloc[i]) else int(s.num.iloc[i]),
               "district": s.district.iloc[i], "lon": round(ll.iloc[i].x, 6), "lat": round(ll.iloc[i].y, 6), "grounds": bool(s.poly.iloc[i]), "osm_date": s.ts.iloc[i], "r": {}}
        polys = {}
        for R in RADII:
            sel = np.where(de < R)[0]
            if not len(sel):
                continue
            w = np.minimum(L[sel], np.maximum(R - d[u[sel]], 0).clip(0) + np.maximum(R - d[v[sel]], 0).clip(0)).clip(0.5)
            r = surroundings(e, sel, w)
            area = shapely.simplify(shapely.union_all(fat[sel]).buffer(-6, quad_segs=1), 13)
            if area.geom_type == "MultiPolygon":
                area = max(area.geoms, key=lambda a: a.area)
            area = shapely.Polygon(area.exterior, [h for h in area.interiors if shapely.Polygon(h).area > 25000])
            polys[R] = area
            ci = ct.query(area, predicate="intersects")
            kinds = cross.cross.values[ci]; onmaj = cross.major.values[ci] <= MAJOR
            r["crossings"] = int(onmaj.sum()); r["crossings_signal"] = int(((kinds == "signals") & onmaj).sum()); r["crossings_marked"] = int(((kinds == "marked") & onmaj).sum())
            r["bus_stops"] = int(len(bt.query(area, predicate="intersects")))
            r["construction"] = int(len(hc.query(area.buffer(25), predicate="intersects")))
            hit = pt.query(area.buffer(15), predicate="intersects")
            r["parks"] = int(len(hit)); r["park_ha"] = round(float(sum(park.geometry.values[h].intersection(area.buffer(15)).area for h in hit)) / 1e4, 1)
            row["r"][str(R)] = r
        q, dist = tt.query_nearest(g, return_distance=True)
        row["major_m"] = round(float(dist[0])); row["major_name"] = thr.name.values[q[0]]; row["major_class"] = CLASSES[thr.cls.values[q[0]]]; row["major_speed"] = int(thr.speed.values[q[0]])
        # parks by walking distance: closest network node to the park edge
        best = None
        for h in pt.query(g.buffer(1300)):
            k_ = at_park[h]
            if len(k_) and np.isfinite(dm := float(d[k_].min())) and (best is None or dm < best[0]):
                best = (dm, park.name.values[h], float(park.ha.values[h]))
        row["park"] = None if best is None else {"m": round(best[0]), "name": best[1], "ha": round(best[2], 1)}
        if len(metro):
            q, dist = mt.query_nearest(g, return_distance=True); row["metro_m"] = round(float(dist[0])); row["metro_name"] = metro.name.values[q[0]]
        rep.append(row)
        shed.append({R: p for R, p in polys.items()})
    # percentile among schools, at 500 m
    for i in IDS:
        val = np.array([(r["r"].get("500") or {}).get("sub", {}).get(i) or np.nan for r in rep], float)
        for r, x in zip(rep, val):
            if np.isfinite(x):
                r.setdefault("pct", {})[i] = int(round((val[np.isfinite(val)] < x).mean() * 100))
    val = np.array([(r["r"].get("500") or {}).get("score") or np.nan for r in rep], float)
    for r, x in zip(rep, val):
        if np.isfinite(x):
            r.setdefault("pct", {})["score"] = int(round((val[np.isfinite(val)] < x).mean() * 100))
    return s, rep, shed


def spaced(x, gap: float, n: int) -> list:
    """The first n rows that lie at least `gap` metres apart, in the given order."""
    keep, px, py = [], np.empty(n), np.empty(n)
    for i, a, b in zip(x.index, x.mx.values, x.my.values):
        k = len(keep)
        if k == 0 or ((px[:k] - a) ** 2 + (py[:k] - b) ** 2).min() > gap**2:
            px[k], py[k] = a, b
            keep.append(i)
            if len(keep) == n:
                break
    return keep


def crossing_gaps(e, N, m, schools):
    """Stretches of through road more than 150 m from any mapped crossing, ranked by nearby children, speed and schools."""
    x = e[(e.cls >= 1) & (e.cls <= MAJOR) & (e.cross_m > 150) & (e.u18 > POPULATED) & e.main].copy()
    st = STRtree(schools.geometry.values)
    mid = x.geometry.interpolate(0.5, normalized=True)
    (_, si), sd = st.query_nearest(mid.values, return_distance=True, all_matches=False)
    x["school_m"], x["school_i"] = sd, si
    speed = np.interp(x.speed, [20, 40, 60, 80], [0.1, 0.4, 0.8, 1.0])
    x["priority"] = (0.40 * np.exp(-x.school_m / 250) + 0.30 * (x.u18.rank(pct=True)) + 0.30 * speed) * np.interp(x.cross_m, [150, 400], [0.75, 1.0]) * 100
    x["mx"], x["my"] = mid.x, mid.y
    x = x.sort_values("priority", ascending=False)
    return x.loc[spaced(x, 220, 250)]


def tree_priorities(e, schools):
    """Streets near schools where canopy is thin and the ground is hot."""
    x = e[(e.cls >= 2) & (e.cls <= 7) & (e.u18 > POPULATED) & e.main & (e.canopy < 8) & (e.length > 60)].copy()
    st = STRtree(schools.geometry.values)
    mid = x.geometry.interpolate(0.5, normalized=True)
    (_, si), sd = st.query_nearest(mid.values, return_distance=True, all_matches=False)
    x["school_m"], x["school_i"] = sd, si
    x["priority"] = (0.35 * np.exp(-x.school_m / 250) + 0.25 * x.u18.rank(pct=True) + 0.25 * x.lst.rank(pct=True) + 0.15 * (1 - x.canopy / 8)) * 100
    x["mx"], x["my"] = mid.x, mid.y
    x = x.sort_values("priority", ascending=False)
    return x.loc[spaced(x, 220, 250)]


def park_access(e, N, m):
    """Walking distance from every block to the nearest park or garden of at least half a hectare."""
    G = gpd.read_parquet(WORK / "green_spaces.parquet")
    park = G[G.kind.isin(["park", "garden"]) & (G.ha >= PARK_MIN_HA)]
    pts = shapely.points(N.x.values, N.y.values); t = STRtree(pts)
    src = np.unique(np.concatenate([t.query(g, predicate="dwithin", distance=30.0) for g in park.geometry.values]))
    src = src[N.main.values[src]]
    d = dijkstra(m, indices=src, min_only=True, limit=6000)
    return np.minimum(d[e.u.values], d[e.v.values]) + e.length.values / 2


def weighted_quantiles(v: np.ndarray, w: np.ndarray, q=(0.1, 0.25, 0.5, 0.75, 0.9)) -> list[float]:
    """Quantiles of v where every value counts as often as its weight says."""
    ok = np.isfinite(v) & (w > 0)
    v, w = v[ok], w[ok]
    o = np.argsort(v, kind="stable")
    c = np.cumsum(w[o]) - 0.5 * w[o]
    return [round(float(x), 1) for x in np.interp(np.array(q) * w.sum(), c, v[o])]


CROSS_BINS = (75, 150, 300, 1000)


def crossing_bins(cross_m: np.ndarray, length: np.ndarray) -> list[float]:
    """Share of road length (%) by distance to the next mapped crossing: up to 75, 150, 300, 1000 m and beyond."""
    b = np.digitize(cross_m, CROSS_BINS, right=True)
    return [round(float(length[b == i].sum() / max(length.sum(), 1)) * 100, 1) for i in range(len(CROSS_BINS) + 1)]


def district_stats(e, schools, rep):
    d = gpd.read_file(WORK / "districts.gpkg").set_index("id")
    # children per district from the population grid itself, not from streets
    import rasterio
    from rasterio.mask import mask

    out = {}
    z = np.load(RAW / "pm25" / "acag_baku.npz")
    from rasterio.features import rasterize

    from .imagery import TRANSFORM
    H, W = load("veg_2026").shape
    lab = rasterize([(g, i + 1) for i, g in enumerate(d.geometry)], out_shape=(H, W), transform=TRANSFORM, dtype="uint8")
    veg = {y: load(f"veg_{y}") for y in (2016, 2018, 2020, 2022, 2024, 2026)}
    can = load("canopy_share")
    built = disc_mean((load("traffic_index") > 0).astype("float32"), 50) > 0
    lst = to_grid(WORK / "lst_2024_2026.tif")
    cells = np.where(built, lab, 0).ravel()
    count = np.bincount(cells, minlength=len(d) + 1)
    per = lambda a: np.bincount(cells, np.nan_to_num(a, nan=0).ravel(), minlength=len(d) + 1) / np.maximum(count, 1)
    veg = {y: per(a) for y, a in veg.items()}
    can = per(can)
    heat = per(lst) * count / np.maximum(np.bincount(cells, np.isfinite(lst).ravel(), minlength=len(d) + 1), 1)
    w_child = np.maximum(e.u18.values, 0) * e.length.values
    df = pd.DataFrame(rep)
    for i, (k, g) in enumerate(d.iterrows()):
        with rasterio.open(RAW / "worldpop" / "aze_T_u18_2026.tif") as src:
            geom = gpd.GeoSeries([g.geometry], crs=CRS).to_crs(4326)
            a, _ = mask(src, geom, crop=True, nodata=-99999)
            u18 = float(a[a > 0].sum())
        x = e.district.values == k
        w = w_child[x] if w_child[x].sum() > 0 else e.length.values[x]
        L = e.length.values[x]
        ex = e[x]
        av = lambda c: float(np.average(ex[c].fillna(ex[c].mean()), weights=w)) if ex[c].notna().any() else None
        r = {"id": k, "en": g.name_en, "az": g.name_az, "km2": round(g.land_km2, 1), "u18": int(round(u18, -2)), "street_km": round(L.sum() / 1000)}
        r["cesi"] = round(av("score"), 1); r["low"] = round(av("low"), 1); r["high"] = round(av("high"), 1); r["confidence"] = round(av("confidence"), 1)
        r["sub"] = {}
        for c in IDS:
            v = ex[f"s_{c}"].values; ok = np.isfinite(v)
            kn = float(L[ok].sum() / L.sum()) * 100
            r["sub"][c] = {"score": round(float(np.average(v[ok], weights=w[ok])), 1) if ok.any() and w[ok].sum() > 0 and kn >= 5 else None, "known": round(kn, 1)}
        cut = np.digitize(ex.score.fillna(-1), [0, 40, 55, 70, 85])
        r["classes_pct"] = {n: round(float(w[cut == j].sum() / w.sum()) * 100, 1) for j, n in ((5, "very_favourable"), (4, "favourable"), (3, "moderate"), (2, "high"), (1, "very_high"))}
        pop_thr = (ex.cls.values >= 1) & (ex.cls.values <= MAJOR) & (ex.u18.values > POPULATED)
        r["through_km"] = round(L[pop_thr].sum() / 1000, 1)
        r["gap_pct"] = round(float(L[pop_thr & (ex.cross_m.values > 150)].sum() / max(L[pop_thr].sum(), 1)) * 100, 1)
        r["cross_bins_pct"] = crossing_bins(ex.cross_m.values[pop_thr], L[pop_thr])
        r["score_q"] = weighted_quantiles(ex.score.values.astype(float), w)
        r["park15_pct"] = round(float(w[ex.park_m.values <= WALK_15_MIN].sum() / w.sum()) * 100, 1)
        r["pm25"] = round(av("pm25"), 1); r["lst"] = round(av("lst"), 1); r["shade14"] = round(av("shade14"), 1); r["canopy_street"] = round(av("canopy"), 1); r["db"] = round(av("db"), 1)
        r["loud_pct"] = round(float(w[ex.db.values >= 65].sum() / w.sum()) * 100, 1)
        r["canopy_pct"] = round(float(can[i + 1]), 2)
        r["veg_pct"] = {str(y): round(float(v[i + 1]), 2) for y, v in veg.items()}
        r["lst_built"] = round(float(heat[i + 1]), 1)
        q = df[df.district == k]
        r["schools"] = len(q)
        if len(q):
            r["school_major100_pct"] = round(float((q.major_m <= 100).mean()) * 100, 1)
            r["school_cross_pct"] = round(float(np.mean([(a.get("250") or {}).get("crossings", 0) > 0 for a in q.r])) * 100, 1)
            r["school_park15_pct"] = round(float(np.mean([p is not None and p["m"] <= WALK_15_MIN for p in q.park])) * 100, 1)
            r["school_cesi"] = round(float(np.mean([(a.get("500") or {}).get("score") or np.nan for a in q.r if a.get("500")])), 1)
        # satellite PM2.5 by year, averaged where children live
        lon, lat = z["lon"], z["lat"]
        gll = gpd.GeoSeries([g.geometry], crs=CRS).to_crs(4326).iloc[0]
        X, Y = np.meshgrid(lon, lat)
        inside = shapely.contains_xy(gll, X, Y)
        if not inside.any():
            c = gll.centroid; inside = (np.abs(X - c.x) < 0.006) & (np.abs(Y - c.y) < 0.006)
        r["pm25_year"] = {str(int(y)): round(float(np.nanmean(z["pm25"][j][inside])), 1) for j, y in enumerate(z["years"])}
        out[k] = r
    return out


def run() -> None:
    import time

    t0 = time.time()
    lap = lambda what: print(f"  {what}: {time.time() - t0:.0f} s", flush=True)
    e, N, m = network()
    e = add_history(e); lap("history")
    e["park_m"] = park_access(e, N, m).round(); lap("park access")
    e.to_parquet(WORK / "scored2.parquet")
    s, rep, shed = school_reports(e, N, m); lap("schools")
    gaps = crossing_gaps(e, N, m, s)
    trees = tree_priorities(e, s); lap("priorities")
    ds = district_stats(e, s, rep); lap("districts")
    (WORK / "schools.json").write_text(json.dumps(rep, ensure_ascii=False))
    rows = [{"i": i, "r": R, "geometry": p} for i, a in enumerate(shed) for R, p in a.items()]
    gpd.GeoDataFrame(rows, crs=CRS).to_parquet(WORK / "walksheds.parquet")
    gaps.to_parquet(WORK / "gaps.parquet"); trees.to_parquet(WORK / "trees_priority.parquet")
    (WORK / "districts.json").write_text(json.dumps(ds, ensure_ascii=False))
    t = pd.DataFrame(ds.values()).set_index("id")
    print(t[["u18", "schools", "street_km", "cesi", "confidence", "gap_pct", "park15_pct", "pm25", "lst", "canopy_pct", "school_major100_pct", "school_cross_pct"]].sort_values("cesi", ascending=False).to_string())
    print("veg 2016->2026", {k: (r["veg_pct"]["2016"], r["veg_pct"]["2026"]) for k, r in ds.items()})
    print("children under 18 in the 12 districts:", int(t.u18.sum()))
    r = pd.DataFrame(rep); sc = [(a.get("500") or {}).get("score") for a in r.r]
    print("schools", len(r), "CESI at 500 m:", np.nanpercentile([x for x in sc if x], [5, 50, 95]).round(1), " within 100 m of a secondary+ road:", f"{(r.major_m <= 100).mean():.0%}", " crossing within 250 m walk:", f"{np.mean([(a.get('250') or {}).get('crossings', 0) > 0 for a in r.r]):.0%}")
    pt = (e.cls >= 1) & (e.cls <= MAJOR) & (e.u18 > POPULATED)
    print("built-up through roads", round(e.length[pt].sum() / 1000), "km, gap share", round(e.length[pt & (e.cross_m > 150)].sum() / e.length[pt].sum() * 100, 1), "%")
    print(gaps[["name", "cross_m", "school_m", "speed", "u18", "priority", "district"]].head(8).to_string())


if __name__ == "__main__":
    run()

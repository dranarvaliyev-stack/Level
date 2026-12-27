"""Everything the web app and the backend read: vector tiles, JSON and the binary street network."""
from __future__ import annotations

import gzip
import json
import math
import subprocess
import sys
from collections import defaultdict
from pathlib import Path

import geopandas as gpd
import numpy as np
import pandas as pd
import shapely

from .cesi import CFG, IDS, classify, combine
from .analysis import crossing_bins, weighted_quantiles
from .config import CRS, DISTRICTS, RAW, SHARED, WEB_DATA, WORK
from .streets import CLASSES, FOOT_ONLY, MAJOR

DID = [d["id"] for d in DISTRICTS]
SURFACE = ["", "asphalt", "paving_stones", "concrete", "paved", "sett", "unpaved", "gravel", "ground", "dirt", "compacted", "sand", "other"]
CROSS = [None, "unmarked", "unspecified", "marked", "signals"]


def clean(o):
    """NaN and numpy scalars out, plain JSON values in."""
    if isinstance(o, dict):
        return {str(k): clean(v) for k, v in o.items()}
    if isinstance(o, (list, tuple)):
        return [clean(v) for v in o]
    if isinstance(o, np.generic):
        o = o.item()
    return None if isinstance(o, float) and not math.isfinite(o) else o


def write_json(name: str, obj) -> None:
    obj = clean(obj)
    p = WEB_DATA / name
    p.parent.mkdir(parents=True, exist_ok=True)
    p.write_text(json.dumps(obj, ensure_ascii=False, separators=(",", ":"), allow_nan=False), encoding="utf-8")
    print(f"  {name} {p.stat().st_size / 1e6:.2f} MB")


def rnd(g, nd=6):
    return shapely.set_precision(g, 10.0**-nd) if g is not None else None


def feats(g: gpd.GeoDataFrame, props, nd=5) -> dict:
    ll = g.to_crs(4326)
    out = []
    for geom, p in zip(ll.geometry.values, props):
        if geom is None or geom.is_empty:
            continue
        m = shapely.geometry.mapping(geom)
        out.append({"type": "Feature", "geometry": {"type": m["type"], "coordinates": _round(m["coordinates"], nd)}, "properties": {k: v for k, v in p.items() if v is not None and v == v}})
    return {"type": "FeatureCollection", "features": out}


def _round(c, nd):
    return round(c, nd) if isinstance(c, float) else [_round(x, nd) for x in c] if not isinstance(c, (int,)) else c


def zoom_filter(zooms) -> str:
    """Show a feature from zoom `z` (its own property) up to `y`, if given.

    Tippecanoe's per-feature minzoom drops almost everything in version 2.49, a filter does not.
    """
    lo = ["any"] + [["all", [">=", "$zoom", z], ["<=", "z", z]] for z in zooms]
    hi = ["any", ["!has", "y1"]] + [["all", ["<=", "$zoom", z], [">=", "y1", z]] for z in zooms]
    return json.dumps({"*": ["all", lo, hi]})


def tippecanoe(name: str, src: Path, *opts) -> None:
    out = WEB_DATA / f"{name}.pmtiles"
    subprocess.run(["tippecanoe", "-q", "-f", "-o", str(out), "-l", name, "-P", *opts, str(src)], check=True)
    print(f"  {name}.pmtiles {out.stat().st_size / 1e6:.1f} MB")


# ------------------------------------------------------------------------------------ street network
def u8(v, scale=1.0, off=0.0, miss=255):
    v = np.asarray(v, "float64")
    a = np.round((np.nan_to_num(v, nan=0) - off) * scale).clip(0, 254)
    return np.where(np.isfinite(v), a, miss).astype("uint8")


def network(e: gpd.GeoDataFrame) -> None:
    """One gzip file with typed arrays. The browser routes on it, so a child's route never leaves the phone."""
    N = pd.read_parquet(WORK / "nodes.parquet")
    main = e.main.values
    A: list[tuple[str, np.ndarray]] = []
    used = np.unique(np.r_[e.u.values, e.v.values])
    remap = np.full(len(N), -1, "int64"); remap[used] = np.arange(len(used))
    n = N.iloc[used]
    lon0, lat0 = 49.0, 39.5
    A += [("nx", np.round((n.lon.values - lon0) * 1e6).astype("uint32")), ("ny", np.round((n.lat.values - lat0) * 1e6).astype("uint32"))]
    cr = n.cross.map({k: i for i, k in enumerate(CROSS)}).fillna(0).astype("uint8").values
    A += [("ncross", cr), ("nmajor", np.where(n.major.values > 14, 15, n.major.values).astype("uint8")), ("nspeed", n.major_speed.values.clip(0, 200).astype("uint8")), ("nlanes", n.major_lanes.values.clip(0, 12).astype("uint8"))]
    A += [("u", remap[e.u.values].astype("uint32")), ("v", remap[e.v.values].astype("uint32")), ("way", e.way.values.astype("uint32"))]
    A.append(("len", np.maximum(1, np.round(e.length.values * 4)).clip(0, 65535).astype("uint16")))  # quarter metres
    # shape points between the two end nodes, as steps in 1e-5 degrees
    ll = shapely.get_coordinates  # noqa: F841
    g = gpd.GeoSeries(shapely.simplify(e.geometry.values, 0.8), crs=CRS).to_crs(4326).values
    cnt = shapely.get_num_coordinates(g)
    xy = shapely.get_coordinates(g)
    start = np.r_[0, np.cumsum(cnt)[:-1]]
    q = np.round((xy - [lon0, lat0]) * 1e5).astype("int64")
    d = np.zeros_like(q); d[1:] = q[1:] - q[:-1]
    inner = np.ones(len(q), bool); inner[start] = False; inner[start + cnt - 1] = False
    big = np.abs(d).max(axis=1) > 32000
    if big.any():
        print("  note: long steps clipped", int(big.sum()))
    A.append(("pn", (cnt - 2).clip(0, 65535).astype("uint16")))
    A.append(("pd", d[inner].clip(-32000, 32000).astype("int16").ravel()))
    A.append(("cls", e.cls.values.astype("uint8"))); A.append(("speed", e.speed.values.clip(0, 200).astype("uint8")))
    fl = main.astype(int) | (e.speed_src.values == "legal_default") * 2 | ((e.speed_src.values == "tagged") & np.isin(e.cls.values, [7, 8])) * 4 | e.construction.values * 8 | e.industrial.values * 16
    fl = fl | (e.tunnel.notna().values & (e.tunnel != "no").values) * 32 | (e.bridge.notna().values & (e.bridge != "no").values) * 64 | (e.footway == "crossing").values * 128
    A.append(("flags", fl.astype("uint8")))
    A.append(("dist", np.array([DID.index(x) for x in e.district], "uint8")))
    for i in IDS:
        A.append((f"s_{i}", u8(e[f"s_{i}"])))
    A += [("score", u8(e.score)), ("low", u8(e.low)), ("high", u8(e.high)), ("conf", u8(e.confidence)), ("cov", u8(e.coverage))]
    A += [("canopy", u8(e.canopy, 2)), ("lst", u8(e.lst, 5, 20)), ("dlst", u8(e.lst_change, 10, -12)), ("pm25", u8(e.pm25, 5)), ("traffic", u8(e.traffic)), ("db", u8(e.db)), ("slope", u8(e.slope, 5))]
    A += [(f"veg{y}", u8(e[f"veg{y}"], 2)) for y in (16, 18, 20, 22, 24, 26)]
    A += [(f"shade{h}", u8(e[f"shade{h}"])) for h in (8, 14, 17)]
    A.append(("cross", np.where(np.isfinite(e.cross_m), np.nan_to_num(e.cross_m).clip(0, 65000), 65535).round().astype("uint16")))
    A.append(("park", np.where(np.isfinite(e.park_m), np.nan_to_num(e.park_m, posinf=0).clip(0, 65000), 65535).round().astype("uint16")))
    A.append(("u18", u8(e.u18, 4)))
    lit = e.lit.fillna("").values
    A.append(("lit", np.where(np.isin(lit, ["yes", "24/7", "automatic"]), 1, np.where(lit == "no", 2, np.where(e.lamps.values > 0, 3, 0))).astype("uint8")))
    sw = e[["sidewalk", "sidewalk:both", "sidewalk:left", "sidewalk:right"]].fillna("")
    yes = sw.isin(["both", "yes", "left", "right", "separate"]).any(axis=1).values; no = (sw["sidewalk"].isin(["no", "none"]) | (sw["sidewalk:both"] == "no")).values
    foot = e.cls.isin(list(FOOT_ONLY)).values
    # 0 nothing mapped, 1 tagged sidewalk, 2 tagged none, 3 footway mapped alongside, 4 is itself a footway
    A.append(("side", np.where(foot, 4, np.where(yes, 1, np.where(no, 2, np.where(e.parallel.values >= 0.5, 3, 0)))).astype("uint8")))
    A.append(("surf", np.array([SURFACE.index(s) if s in SURFACE else 12 for s in e.surface.fillna("")], "uint8")))
    ck = e.crossing.map({"traffic_signals": 4, "marked": 3, "uncontrolled": 3, "zebra": 3, "unmarked": 1}).fillna(2).astype(int).values
    A.append(("ecross", np.where((e.footway == "crossing").values, ck, 0).astype("uint8")))
    A.append(("lanes", pd.to_numeric(e.lanes, errors="coerce").fillna(0).clip(0, 12).astype("uint8").values))
    A.append(("wheel", e.wheelchair.map({"yes": 1, "limited": 2, "no": 3}).fillna(0).astype("uint8").values))
    # names
    keys, names, ix = {}, [["", "", ""]], []
    for a, b, c in zip(e["name"], e["name:en"], e["name:ru"]):
        if not isinstance(a, str):
            ix.append(0); continue
        if a not in keys:
            keys[a] = len(names); names.append([a, "", ""])
        k = keys[a]
        if isinstance(b, str): names[k][1] = b
        if isinstance(c, str): names[k][2] = c
        ix.append(k)
    A.append(("name", np.array(ix, "uint16")))

    head, off, blobs = [], 0, []
    for name, a in A:
        pad = (-off) % 4
        blobs.append(b"\0" * pad); off += pad
        b = a.tobytes()
        head.append([name, a.dtype.name, int(a.size), off]); blobs.append(b); off += len(b)
    meta = {"version": 1, "nodes": len(n), "edges": len(e), "lon0": lon0, "lat0": lat0, "arrays": head, "names": names, "districts": DID, "classes": CLASSES,
            "surfaces": SURFACE, "osm_date": "2026-07-03"}
    h = json.dumps(meta, ensure_ascii=False, separators=(",", ":")).encode()
    h += b" " * ((-(len(h) + 8)) % 4)
    raw = b"SSB1" + len(h).to_bytes(4, "little") + h + b"".join(blobs)
    p = WEB_DATA / "network.bin.gz"
    with open(p, "wb") as f, gzip.GzipFile(filename="", mode="wb", fileobj=f, compresslevel=9, mtime=0) as z:
        z.write(raw)
    print(f"  network.bin.gz {p.stat().st_size / 1e6:.1f} MB from {len(raw) / 1e6:.1f} MB, {len(names)} street names")


# ------------------------------------------------------------------------------------------ vector tiles
def street_tiles(e: gpd.GeoDataFrame) -> None:
    ll = e.to_crs(4326).geometry.values
    minz = np.select([e.cls <= 3, e.cls == 4, e.cls <= 6, e.cls.isin([7, 9, 10])], [10, 11, 12, 13], 14)
    src = WORK / "streets.geojsonl"
    short = dict(zip(IDS, "r a w g n l h k".split()))
    lit = np.isin(e.lit.fillna("").values, ["yes", "24/7", "automatic"])
    side = np.where(e.cls.isin(list(FOOT_ONLY)), 4, np.where(np.isfinite(e.s_walk), np.where(e.s_walk < 40, 2, 1), 0))
    cols = {k: e[f"s_{i}"].values for i, k in short.items()}
    with src.open("w") as f:
        for j in range(len(e)):
            p = {"i": j, "c": int(e.cls.values[j]), "q": int(round(e.confidence.values[j])), "v": int(e.speed.values[j]), "t": int(round(e.traffic.values[j])), "o": int(side[j])}
            s = e.score.values[j]
            if s == s: p["s"] = int(round(s))
            for k, a in cols.items():
                if a[j] == a[j]: p[k] = int(round(a[j]))
            if e.cls.values[j] <= MAJOR and e.cross_m.values[j] > 150: p["x"] = 1
            if lit[j]: p["y"] = 1
            c = shapely.get_coordinates(ll[j]).round(6).tolist()
            f.write(json.dumps({"type": "Feature", "id": j, "geometry": {"type": "LineString", "coordinates": c}, "properties": p | {"z": int(minz[j])}}, separators=(",", ":")) + "\n")
    tippecanoe("streets", src, "-Z10", "-z14", "-j", zoom_filter(range(10, 15)), "--no-feature-limit", "--no-tile-size-limit", "--simplification=3", "--no-tiny-polygon-reduction", "--buffer=4")


def cells(e: gpd.GeoDataFrame) -> None:
    """Neighbourhood view: hexagons of about 0.1 km2 (H3 resolution 9) and 0.7 km2 (resolution 8)."""
    import h3

    mid = gpd.GeoSeries(e.geometry.interpolate(0.5, normalized=True), crs=CRS).to_crs(4326)
    src = WORK / "cells.geojsonl"
    L = e.length.values
    vals = np.c_[[e[f"s_{i}"].values for i in IDS]].T
    n = 0
    with src.open("w") as f:
        for res, z0, z1 in ((8, 8, 11), (9, 12, 14)):
            h = np.array([h3.latlng_to_cell(y, x, res) for x, y in zip(mid.x, mid.y)])
            g = defaultdict(list)
            for i, k in enumerate(h):
                g[k].append(i)
            for k, ix in g.items():
                ix = np.array(ix); w = L[ix]
                if w.sum() < (250 if res == 9 else 1200):
                    continue
                s = e.score.values[ix]; ok = np.isfinite(s)
                if not ok.any():
                    continue
                p = {"c": k, "s": int(round(np.average(s[ok], weights=w[ok]))), "q": int(round(np.average(e.confidence.values[ix], weights=w))), "km": round(w.sum() / 1000, 1), "u": int(round(np.average(e.u18.values[ix], weights=w) * (10.5 if res == 9 else 73.7)))}
                for i, short in enumerate("r a w g n l h k".split()):
                    v = vals[ix, i]; o = np.isfinite(v)
                    if o.any() and w[o].sum() >= 0.25 * w.sum():
                        p[short] = int(round(np.average(v[o], weights=w[o])))
                ring = [[round(b, 6), round(a, 6)] for a, b in h3.cell_to_boundary(k)]
                f.write(json.dumps({"type": "Feature", "geometry": {"type": "Polygon", "coordinates": [ring + ring[:1]]}, "properties": p | {"z": z0, "y1": z1}}, separators=(",", ":")) + "\n"); n += 1
    print("  hexagons", n)
    tippecanoe("cells", src, "-Z8", "-z14", "-j", zoom_filter(range(8, 15)), "--no-feature-limit", "--no-tile-size-limit", "--no-simplification-of-shared-nodes", "--no-tiny-polygon-reduction", "--no-line-simplification")


def building_tiles() -> None:
    b = gpd.read_parquet(WORK / "buildings.parquet")
    e = gpd.read_parquet(WORK / "scored2.parquet", columns=["geometry"])
    b["geometry"] = shapely.simplify(b.geometry.values, 0.6)
    b = b[b.is_valid & ~b.is_empty]
    ll = b.to_crs(4326)
    src = WORK / "buildings.geojsonl"
    a = b.area.values
    with src.open("w") as f:
        for g, h, k, ar in zip(ll.geometry.values, b.h.values, b.h_known.values, a):
            m = shapely.geometry.mapping(g)
            p = {"h": round(float(h), 1)}
            if k: p["k"] = 1
            f.write(json.dumps({"type": "Feature", "geometry": {"type": m["type"], "coordinates": _round(m["coordinates"], 6)}, "properties": p | {"z": 13 if (h >= 12 or ar > 900) else 14}}, separators=(",", ":")) + "\n")
    tippecanoe("buildings", src, "-Z13", "-z14", "-j", zoom_filter((13, 14)), "--no-feature-limit", "--no-tile-size-limit", "--no-tiny-polygon-reduction", "--simplification=2")


# --------------------------------------------------------------------------------------------- GeoJSON, JSON
def places(e: gpd.GeoDataFrame) -> None:
    d = gpd.read_file(WORK / "districts.gpkg"); ds = json.loads((WORK / "districts.json").read_text())
    ds = {k: ds[k] for k in DID}
    d = d.set_index("id").loc[DID].reset_index()
    c = d.geometry.representative_point().to_crs(4326) if False else gpd.GeoSeries(d.geometry.representative_point(), crs=CRS).to_crs(4326)
    # label where people live, not in the middle of the desert
    mid = e.geometry.interpolate(0.5, normalized=True)
    for j, k in enumerate(DID):
        m = (e.district == k).values; w = np.maximum(e.u18.values[m], 0.01) * e.length.values[m]
        p = gpd.GeoSeries([shapely.Point(np.average(mid.x[m], weights=w), np.average(mid.y[m], weights=w))], crs=CRS).to_crs(4326).iloc[0]
        ds[k]["lon"], ds[k]["lat"] = round(p.x, 5), round(p.y, 5)
        bx = gpd.GeoSeries([shapely.box(*np.percentile(np.c_[mid.x[m], mid.y[m]], [2, 98], axis=0).ravel())], crs=CRS).to_crs(4326).total_bounds
        ds[k]["bbox"] = [round(float(v), 4) for v in bx]
    d["geometry"] = shapely.simplify(d.geometry.values, 18)
    write_json("districts.geojson", feats(d, [{"id": k, "en": ds[k]["en"], "az": ds[k]["az"], "s": ds[k]["cesi"], "q": ds[k]["confidence"], "lon": ds[k]["lon"], "lat": ds[k]["lat"]} for k in d.id]))
    write_json("districts.json", list(ds.values()))
    write_json("district_points.geojson", {"type": "FeatureCollection", "features": [{"type": "Feature", "properties": {"id": k, "en": v["en"], "az": v["az"]}, "geometry": {"type": "Point", "coordinates": [v["lon"], v["lat"]]}} for k, v in ds.items()]})

    rep = json.loads((WORK / "schools.json").read_text())
    s = gpd.read_parquet(WORK / "schools.parquet")
    write_json("schools.json", rep)
    write_json("schools.geojson", feats(s.assign(geometry=s.geometry.representative_point()), [{"id": r["id"], "i": i, "n": r["name"] or "", "num": r["num"], "d": r["district"], "s": (r["r"].get("500") or {}).get("score")} for i, r in enumerate(rep)]))
    sg = s[s.poly].copy(); sg["geometry"] = shapely.simplify(sg.geometry.values, 1.5)
    write_json("school_grounds.geojson", feats(sg, [{"i": int(i)} for i in sg.index], 6))
    w = gpd.read_parquet(WORK / "walksheds.parquet")
    write_json("walksheds.geojson", feats(w, [{"i": int(a), "r": int(b)} for a, b in zip(w.i, w.r)]))

    G = gpd.read_parquet(WORK / "green_spaces.parquet"); G = G[G.kind.isin(["park", "garden", "playground", "nature_reserve"])].copy()
    G["geometry"] = [shapely.simplify(g, 2) if g.geom_type != "Point" else g for g in G.geometry]
    write_json("parks.geojson", feats(G, [{"k": k, "n": n if isinstance(n, str) else None, "ha": float(h)} for k, n, h in zip(G.kind, G.name, G.ha)]))
    P = gpd.read_parquet(WORK / "points.parquet")
    x = P[(P.kind == "crossing") & (P.major <= MAJOR)]
    # a mapped crossing is a concern when traffic is fast or wide and nothing stops it
    risk = np.where(x.cross == "signals", 0, ((x.speed >= 60).astype(int) + (x.lanes >= 4).astype(int) + (x.major <= 2).astype(int) + x.cross.isin(["unspecified", "unmarked"]).astype(int)))
    write_json("crossings.geojson", feats(x, [{"t": t, "v": int(v), "l": int(l) or None, "k": int(r), "o": int(o)} for t, v, l, r, o in zip(x.cross, x.speed, x.lanes, risk, x.osm)]))
    print("   crossings", x.cross.value_counts().to_dict(), "uncontrolled on fast or wide roads", int((risk >= 2).sum()))
    O = gpd.read_parquet(WORK / "pois.parquet"); O = O[O.kind.isin(["bus_stop", "metro", "metro_entrance", "rail_station", "kindergarten"])]
    write_json("transit.geojson", feats(O.assign(geometry=O.geometry.representative_point()), [{"k": k, "n": n if isinstance(n, str) else None} for k, n in zip(O.kind, O.name)]))
    lamps = P[P.kind == "street_lamp"]
    write_json("lamps.geojson", feats(lamps, [{} for _ in range(len(lamps))]))
    H = gpd.read_parquet(WORK / "hazard_areas.parquet"); H = H[H.kind.isin(["construction", "landfill", "brownfield", "quarry", "abandoned"]) & (H.geometry.geom_type != "Point")].copy()
    H["geometry"] = shapely.simplify(H.geometry.values, 2)
    write_json("construction.geojson", feats(H, [{"k": k, "n": n if isinstance(n, str) else None, "ts": t, "recent": int(r)} for k, n, t, r in zip(H.kind, H.name, H.ts, H.recent)]))

    for name, f in (("gaps", "gaps"), ("tree_sites", "trees_priority")):
        g = gpd.read_parquet(WORK / f"{f}.parquet")
        idx = {w: i for i, w in enumerate(e.index)}
        props = [{"i": int(ix), "p": round(float(p), 1), "n": n if isinstance(n, str) else None, "d": di, "m": round(float(cm)) if cm == cm else None, "v": int(v), "sm": round(float(sm)), "sc": int(si), "u": round(float(u), 1), "ca": round(float(ca), 1), "t": round(float(t), 1) if t == t else None}
                 for ix, p, n, di, cm, v, sm, si, u, ca, t in zip(g.index, g.priority, g.name, g.district, g.cross_m, g.speed, g.school_m, g.school_i, g.u18, g.canopy, g.lst)]
        write_json(f"{name}.geojson", feats(g, props))


def air_and_climate() -> None:
    d = pd.read_csv(RAW / "openaq" / "baku_pm25_hourly.csv")
    d["t"] = pd.to_datetime(d.datetime, utc=True).dt.tz_convert("Asia/Baku")
    d = d[(d.value > -3) & (d.value < 1000)]
    d["value"] = d.value.clip(lower=0)
    # hourly stamps close the hour: 01:00 is the mean of 00:00-01:00
    d["t"] = d.t - pd.Timedelta(hours=1)
    day = d.groupby(d.t.dt.date).value.agg(["mean", "count"]); day = day[day["count"] >= 18]
    ix = pd.to_datetime(day.index)
    mon = day.groupby(ix.to_period("M"))["mean"].agg(["mean", "count"])
    yr = day.groupby(ix.year)["mean"].agg(["mean", "count"])
    hr = d.groupby(d.t.dt.hour).value
    school = d[(d.t.dt.dayofweek < 5) & ~d.t.dt.month.isin([6, 7, 8]) | (d.t.dt.dayofweek < 5) & (d.t.dt.month == 6) & (d.t.dt.day <= 14)]
    seas = {n: d[d.t.dt.month.isin(m)].groupby(d.t.dt.hour).value.mean().round(1).tolist() for n, m in {"winter": [12, 1, 2], "spring": [3, 4, 5], "summer": [6, 7, 8], "autumn": [9, 10, 11]}.items()}
    z = np.load(RAW / "pm25" / "acag_baku.npz")
    iy, ixx = np.abs(z["lat"] - 40.386992).argmin(), np.abs(z["lon"] - 49.842946).argmin()
    c = json.loads((RAW / "cams" / "baku_hourly.json").read_text()); h = pd.DataFrame(c["hourly"]); h["time"] = pd.to_datetime(h.time)
    cy = h.groupby(h.time.dt.year)[["pm2_5", "pm10", "nitrogen_dioxide", "ozone", "dust"]].mean().round(1)
    # agreement between the global model and the monitor, on days that both cover
    cd = h.groupby(h.time.dt.date).pm2_5.mean(); j = pd.concat([day["mean"].rename("obs"), cd.rename("mod")], axis=1).dropna()
    out = {
        "monitor": {"name": "US Embassy, Baku", "lon": 49.842946, "lat": 40.386992, "instrument": "MetOne BAM 1020 (US EPA reference method)", "openaq": 353013,
                    "first": str(d.t.min().date()), "last": str(d.t.max().date()), "hours": int(len(d)), "days": int(len(day))},
        "monthly": [[str(p), round(float(m), 1), int(n)] for p, m, n in zip(mon.index, mon["mean"], mon["count"])],
        "yearly": [[int(y), round(float(m), 1), int(n)] for y, m, n in zip(yr.index, yr["mean"], yr["count"])],
        "hourly": hr.mean().round(1).tolist(), "hourly_schooldays": school.groupby(school.t.dt.hour).value.mean().round(1).tolist(), "hourly_season": seas,
        "weekday": d.groupby(d.t.dt.dayofweek).value.mean().round(1).tolist(),
        "days_over_15": round(float((day["mean"] > 15).mean()) * 100, 1), "days_over_35": round(float((day["mean"] > 35).mean()) * 100, 1),
        "mean": round(float(day["mean"].mean()), 1), "p95_day": round(float(day["mean"].quantile(0.95)), 1), "max_day": [str(day["mean"].idxmax()), round(float(day["mean"].max()), 1)],
        "daily": [[str(k), round(float(v), 1)] for k, v in day["mean"].items()],
        "satellite": {"years": [int(y) for y in z["years"]], "embassy_cell": [round(float(v), 1) for v in z["pm25"][:, iy, ixx]], "source": "ACAG V6.GL.02.02", "resolution_km": 1},
        "cams": {"cell": [c["latitude"], c["longitude"]], "resolution_km": 45, "yearly": {str(k): v for k, v in cy.to_dict("index").items()}, "vs_monitor": {"days": int(len(j)), "ratio": round(float(j["mod"].mean() / j["obs"].mean()), 2), "r": round(float(j.corr().iloc[0, 1]), 2)}},
        "who": {"annual": 5, "daily": 15},
    }
    write_json("air.json", out)
    e5 = json.loads((RAW / "era5" / "baku_daily.json").read_text()); q = pd.DataFrame(e5["daily"]); q["time"] = pd.to_datetime(q.time); y = q.time.dt.year
    full = q[y <= 2026]
    cl = {"source": "ERA5-Land through Open-Meteo, one grid cell (about 9 km) for Baku", "years": sorted(y.unique().tolist()),
          "hot35": full[full.temperature_2m_max >= 35].groupby(y).size().reindex(sorted(y.unique()), fill_value=0).tolist(),
          "hot32": full[full.temperature_2m_max >= 32].groupby(y).size().reindex(sorted(y.unique()), fill_value=0).tolist(),
          "summer_mean": full[q.time.dt.month.isin([6, 7, 8])].groupby(y).temperature_2m_mean.mean().round(1).reindex(sorted(y.unique())).tolist(),
          "rain_mar_aug": full[q.time.dt.month.between(3, 8)].groupby(y).precipitation_sum.sum().round().reindex(sorted(y.unique())).tolist()}
    write_json("climate.json", cl)
    print("   monitor mean", out["mean"], "days over 15:", out["days_over_15"], "% CAMS/monitor", out["cams"]["vs_monitor"], "hot days >=35 first/last decade", np.mean(cl["hot35"][:10]), np.mean(cl["hot35"][-11:-1]))


def search_index(e: gpd.GeoDataFrame) -> None:
    """Names a person can type. Searching happens in the browser, no address is sent anywhere."""
    rows = []
    mid = e.geometry.interpolate(0.5, normalized=True)
    named = e[e.name.notna()].copy(); named["mx"], named["my"] = mid[named.index].x, mid[named.index].y
    for (n, d), g in named.groupby(["name", "district"]):
        i = g.length.values.argmax(); L = g.length.sum()
        cx, cy = np.average(g.mx, weights=g.length), np.average(g.my, weights=g.length)
        k = ((g.mx - cx) ** 2 + (g.my - cy) ** 2).values.argmin()
        alt = next((x for x in g["name:en"] if isinstance(x, str)), None); ru = next((x for x in g["name:ru"] if isinstance(x, str)), None)
        rows.append(["street", n, alt, ru, d, g.mx.values[k], g.my.values[k], round(L)])
    s = gpd.read_parquet(WORK / "schools.parquet")
    for i, r in s.reset_index(drop=True).iterrows():
        p = r.geometry.representative_point()
        rows.append(["school", r.label if isinstance(r.label, str) else "", r["name:en"] if isinstance(r["name:en"], str) else None, None, r.district, p.x, p.y, i])
    G = gpd.read_parquet(WORK / "green_spaces.parquet"); G = G[G.kind.isin(["park", "garden"]) & G.name.notna()]
    for _, r in G.iterrows():
        p = r.geometry.representative_point(); rows.append(["park", r["name"], r["name:en"] if isinstance(r["name:en"], str) else None, r["name:ru"] if isinstance(r["name:ru"], str) else None, r.district, p.x, p.y, r.ha])
    O = gpd.read_parquet(WORK / "pois.parquet")
    for kind, k2 in (("metro", "metro"), ("place", "place"), ("library", "library"), ("university", "university"), ("rail_station", "rail")):
        for _, r in O[(O.kind == kind) & O.name.notna()].iterrows():
            p = r.geometry.representative_point(); rows.append([k2, r["name"], r["name:en"] if isinstance(r["name:en"], str) else None, r["name:ru"] if isinstance(r["name:ru"], str) else None, r.district if isinstance(r.district, str) else None, p.x, p.y, 0])
    seen, out = set(), []
    ll = gpd.GeoSeries(gpd.points_from_xy([r[5] for r in rows], [r[6] for r in rows]), crs=CRS).to_crs(4326)
    for r, p in zip(rows, ll):
        key = (r[0], r[1], r[4], round(p.x, 3), round(p.y, 3))
        if key in seen:
            continue
        seen.add(key)
        out.append([r[0], r[1], r[2] or 0, r[3] or 0, DID.index(r[4]) if r[4] in DID else -1, round(p.x, 5), round(p.y, 5), r[7] if not isinstance(r[7], float) else round(r[7], 1)])
    write_json("search.json", out)


def research(e: gpd.GeoDataFrame) -> None:
    """Figures quoted on the methodology and dashboard pages, computed here so that text cannot drift from data."""
    from scipy.stats import spearmanr

    rng = np.random.default_rng(7)
    S = e[[f"s_{i}" for i in IDS]].values
    from .cesi import WEIGHTS

    ix = rng.choice(len(e), 30000, replace=False); base = combine(S[ix])["score"]; rho, mad, same = [], [], []
    cut = [0, 40, 55, 70, 85, 101]
    for _ in range(200):
        w = WEIGHTS * rng.uniform(0.5, 1.5, 8); s = combine(S[ix], weights=w / w.sum() * 100)["score"]; ok = np.isfinite(s) & np.isfinite(base)
        rho.append(spearmanr(s[ok], base[ok]).statistic); mad.append(np.abs(s[ok] - base[ok]).mean()); same.append((np.digitize(s[ok], cut) == np.digitize(base[ok], cut)).mean())
    L = e.length.values; pop = (e.cls >= 1) & (e.cls <= MAJOR) & (e.u18 > 0.3)
    child = np.maximum(e.u18.values, 0) * L
    known = {i: round(float(L[np.isfinite(e[f"s_{i}"].values)].sum() / L.sum()) * 100, 1) for i in IDS}
    sc = json.loads((WORK / "schools.json").read_text())
    r = lambda R, k: np.array([(a["r"].get(R) or {}).get(k, np.nan) for a in sc], float)
    cls = np.digitize(np.nan_to_num(e.score.values, nan=-1), [0, 40, 55, 70, 85])
    out = {
        "blocks": len(e), "street_km": round(L.sum() / 1000), "children": int(sum(d["u18"] for d in json.loads((WORK / "districts.json").read_text()).values())), "schools": len(sc),
        "known_pct": known, "sensitivity": {"runs": 200, "range": "each weight multiplied by a random factor between 0.5 and 1.5", "rank_corr_min": round(min(rho), 3), "rank_corr_mean": round(float(np.mean(rho)), 3), "mean_shift": round(float(np.mean(mad)), 1), "same_class_pct": round(float(np.mean(same)) * 100, 1)},
        "through_km": round(L[pop].sum() / 1000), "gap_pct": round(float(L[pop & (e.cross_m > 150)].sum() / L[pop].sum()) * 100, 1),
        "median_cross_m": round(float(np.median(np.repeat(e.cross_m.values[pop], np.maximum(1, (L[pop] / 10).astype(int)))))),
        "children_park15_pct": round(float(child[e.park_m.values <= 1000].sum() / child.sum()) * 100, 1), "children_loud_pct": round(float(child[e.db.values >= 65].sum() / child.sum()) * 100, 1),
        "classes_pct": {n: round(float(child[cls == j].sum() / child.sum()) * 100, 1) for j, n in ((5, "very_favourable"), (4, "favourable"), (3, "moderate"), (2, "high"), (1, "very_high"), (0, "insufficient"))},
        "score_q": weighted_quantiles(e.score.values.astype(float), child), "cross_bins_pct": crossing_bins(e.cross_m.values[pop], L[pop]),
        "canopy_children": round(float(np.average(e.canopy.values, weights=child)), 1),
        "school_major100_pct": round(float(np.mean([a["major_m"] <= 100 for a in sc])) * 100, 1), "school_cross250_pct": round(float(np.nanmean(r("250", "crossings") > 0)) * 100, 1),
        "school_park15_pct": round(float(np.mean([a["park"] is not None and a["park"]["m"] <= 1000 for a in sc])) * 100, 1), "school_sidewalk_known_median": round(float(np.nanmedian(r("500", "sidewalk_known_pct")))),
        "speed_source_pct": {k: round(float(v), 1) for k, v in (pd.Series(L).groupby(np.where(e.speed_src == "none", "traffic_free", np.where((e.speed_src == "tagged") & e.cls.isin([7, 8]), "bulk_tagged", e.speed_src))).sum() / L.sum() * 100).items()},
        "ndvi_anchors": json.loads((WORK / "ndvi_anchors.json").read_text()),
        "shade_street_pct": {str(h): round(float(np.average(e[f"shade{h}"].fillna(0), weights=child)), 1) for h in (8, 14, 17)},
    }
    write_json("research.json", out)
    print("  ", {k: out[k] for k in ("gap_pct", "median_cross_m", "children_park15_pct", "children_loud_pct", "classes_pct", "sensitivity", "school_park15_pct", "shade_street_pct")})


def shared_copies() -> None:
    """The rule files next to the data, for people who download it, and the source list as a document."""
    for f in SHARED.glob("*.json"):
        (WEB_DATA / f.name).write_bytes(f.read_bytes())
    d, r = json.loads((SHARED / "datasets.json").read_text()), json.loads((SHARED / "references.json").read_text())
    L = ["# Data sources", "", "Written by `python -m safesteps_pipeline --only export` from `shared/datasets.json` and `shared/references.json`. Change those, not this file.", "", "## Used", "", "| Dataset | By | Date of the data | Resolution | Evidence | Licence | Used for |", "|---|---|---|---|---|---|---|"]
    L += [f"| [{x['name']}]({x['url']}) | {x['by']} | {x['date'].replace('/', ' to ')} | {x['resolution']} | {x['evidence']} | {x['licence']} | {x['use'][0]} |" for x in d["used"]]
    L += ["", "**Credits that must stay visible:** © OpenStreetMap contributors (ODbL). © Overture Maps Foundation. Contains modified Copernicus Sentinel data. Landsat data courtesy of the US Geological Survey. Data derived from OpenStreetMap in `web/public/data` is offered under the ODbL as well.", "", "## Checked and not used", ""]
    L += [f"* **[{x['name']}]({x['url']})**: {x['why'][0]}" for x in d["not_used"]]
    L += ["", "## References", ""] + [f"* {x['by']}{' (' + str(x['year']) + ')' if x['year'] else ''}. {'[' + x['title'] + '](' + x['url'] + ')' if x['url'] else x['title']}. {x['in']}. *{x['use'][0]}.*" for x in r["items"]]
    (SHARED.parent / "docs").mkdir(exist_ok=True)
    (SHARED.parent / "docs" / "DATA_SOURCES.md").write_text("\n".join(L) + "\n", encoding="utf-8")


STEPS = ("network", "streets", "cells", "buildings", "places", "air", "search", "research", "shared")


def run(names) -> None:
    e = gpd.read_parquet(WORK / "scored2.parquet")
    for n in names or STEPS:
        print(n, flush=True)
        {"network": lambda: network(e), "streets": lambda: street_tiles(e), "cells": lambda: cells(e), "buildings": building_tiles, "places": lambda: places(e), "air": air_and_climate, "search": lambda: search_index(e), "research": lambda: research(e), "shared": shared_copies}[n]()


if __name__ == "__main__":
    run(sys.argv[1:])

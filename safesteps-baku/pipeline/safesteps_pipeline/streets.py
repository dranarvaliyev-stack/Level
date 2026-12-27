"""Walkable street network of Baku from OpenStreetMap.

Output: nodes.parquet and edges.parquet. One edge is one block: the piece of a street
between two junctions. Every tag that was missing in OSM stays missing here.
"""
from __future__ import annotations

import math
from collections import Counter, defaultdict

import geopandas as gpd
import numpy as np
import osmium
import pandas as pd
import shapely
from pyproj import Transformer
from shapely.geometry import LineString, Point
from shapely.strtree import STRtree

from .config import CRS, WORK
from .boundaries import PBF

CLASSES = ["motorway", "trunk", "primary", "secondary", "tertiary", "unclassified", "residential",
           "living_street", "service", "pedestrian", "footway", "path", "steps", "cycleway", "track"]
CLS = {c: i for i, c in enumerate(CLASSES)} | {f"{c}_link": i for i, c in enumerate(CLASSES[:5])}
MAJOR = 4  # tertiary and above: a road with through traffic, crossing it is an event
FOOT_ONLY = {CLS[c] for c in ("pedestrian", "footway", "path", "steps")}

# Azerbaijan's general urban limit is 60 km/h and 20 km/h in residential zones and yards.
# Used only where OSM has no posted limit, and flagged as an assumption on every block.
DEFAULT_SPEED = {0: 110, 1: 60, 2: 60, 3: 60, 4: 60, 5: 60, 6: 60, 7: 20, 8: 20, 14: 20}

ALLOW = {"yes", "designated", "permissive", "destination"}


def walkable(t: dict) -> bool:
    hw, foot, access = t.get("highway"), t.get("foot"), t.get("access")
    if hw not in CLS:
        return False
    if foot in ("no", "private", "use_sidepath"):
        return False
    if foot in ALLOW:
        return True
    if hw.startswith("motorway") or t.get("motorroad") == "yes" or hw == "cycleway":
        return False
    if access in ("no", "private", "military"):
        return False
    return t.get("service") not in ("drive-through", "emergency_access")


def speed(t: dict) -> int | None:
    v = t.get("maxspeed", "")
    if v.isdigit() and 5 <= int(v) <= 140:
        return int(v)
    return 20 if v in ("AZ:living_street", "walk") else None


def crossing_kind(t: dict) -> str | None:
    """signals > marked > unmarked. None when the element is not a crossing."""
    c, m = t.get("crossing"), t.get("crossing:markings")
    if t.get("highway") != "crossing" and t.get("footway") != "crossing" and c is None:
        return None
    if c in ("traffic_signals",) or t.get("crossing:signals") == "yes":
        return "signals"
    if c in ("marked", "zebra", "uncontrolled") or (m and m != "no"):
        return "marked"
    if c in ("unmarked", "informal") or m == "no":
        return "unmarked"
    return "unspecified"


def load() -> tuple[dict, dict, dict]:
    d = gpd.read_file(WORK / "districts.gpkg")
    area = d.geometry.union_all().buffer(300)
    area_ll = gpd.GeoSeries([area], crs=CRS).to_crs(4326).iloc[0]
    shapely.prepare(area_ll)
    ways, coords, ntags = {}, {}, {}
    keep_way = ("highway", "name", "name:az", "name:en", "name:ru", "maxspeed", "lanes", "surface", "smoothness", "lit",
                "sidewalk", "sidewalk:both", "sidewalk:left", "sidewalk:right", "foot", "access", "footway", "service",
                "bridge", "tunnel", "layer", "width", "wheelchair", "oneway", "junction", "motorroad", "crossing",
                "crossing:markings", "crossing:signals", "incline", "traffic_calming", "covered", "area", "level", "indoor")
    for o in osmium.FileProcessor(str(PBF)).with_locations().with_filter(osmium.filter.KeyFilter("highway", "barrier", "traffic_calming", "crossing")):
        if o.is_node():
            if o.location.valid() and 49.1 < o.location.lon < 50.5 and 39.7 < o.location.lat < 40.7:
                ntags[o.id] = dict(o.tags) | {"_ts": o.timestamp.date().isoformat()}
                coords[o.id] = (o.location.lon, o.location.lat)
        elif o.is_way() and o.tags.get("highway") in CLS and o.tags.get("indoor") != "yes":
            nd = [(n.ref, n.lon, n.lat) for n in o.nodes if n.location.valid()]
            if len(nd) < 2:
                continue
            ln = LineString([(a[1], a[2]) for a in nd])
            if not area_ll.intersects(ln):
                continue
            for r, x, y in nd:
                coords[r] = (x, y)
            t = {k: o.tags[k] for k in keep_way if k in o.tags}
            ways[o.id] = {"n": [a[0] for a in nd], "t": t, "ts": o.timestamp.date().isoformat(), "walk": walkable(t)}
    return ways, coords, ntags


def build() -> None:
    ways, coords, ntags = load()
    ids = np.fromiter(coords.keys(), "int64")
    tr = Transformer.from_crs(4326, CRS, always_xy=True)
    ll = np.array(list(coords.values()))
    x, y = tr.transform(ll[:, 0], ll[:, 1])
    xy = dict(zip(ids.tolist(), zip(x.tolist(), y.tolist())))
    print("ways", len(ways), "walkable", sum(w["walk"] for w in ways.values()))

    # --- crossings and signals, by node -------------------------------------------------
    major_nodes: dict[int, int] = {}  # node -> most important road class through it
    major_lanes: dict[int, int] = {}
    major_speed: dict[int, int] = {}
    for w in ways.values():
        c = CLS[w["t"]["highway"]]
        if c <= MAJOR:
            v = speed(w["t"]) or DEFAULT_SPEED[c]
            ln = int(w["t"]["lanes"]) if w["t"].get("lanes", "").isdigit() else 0
            for n in w["n"]:
                major_nodes[n] = min(major_nodes.get(n, 99), c)
                major_lanes[n] = max(major_lanes.get(n, 0), ln)
                major_speed[n] = max(major_speed.get(n, 0), v)
    rank = {"grade_separated": 4, "signals": 3, "marked": 2, "unspecified": 1, "unmarked": 0}
    cross: dict[int, str] = {}

    def add(n: int, k: str | None):
        if k and (n not in cross or rank[k] > rank[cross[n]]):
            cross[n] = k

    signals = [n for n, t in ntags.items() if t.get("highway") == "traffic_signals"]
    for n, t in ntags.items():
        if t.get("highway") == "crossing" or "crossing" in t:
            add(n, crossing_kind(t))
    for w in ways.values():
        if w["t"].get("footway") == "crossing":
            k = crossing_kind(w["t"])
            for n in w["n"]:
                if n in major_nodes:
                    add(n, k)
    # signals on the carriageway a few metres before the zebra also control the zebra
    if signals:
        st = STRtree([Point(xy[n]) for n in signals])
        for n in [n for n in cross if n in major_nodes and cross[n] != "signals"]:
            if len(st.query(Point(xy[n]).buffer(18))):
                hit = [i for i in st.query(Point(xy[n]).buffer(18)) if Point(xy[signals[i]]).distance(Point(xy[n])) <= 18]
                if hit:
                    cross[n] = "signals"

    # --- split walkable ways at junctions ------------------------------------------------
    use = Counter()
    for w in ways.values():
        if w["walk"]:
            for n in w["n"]:
                use[n] += 1
            use[w["n"][0]] += 1
            use[w["n"][-1]] += 1
    split = {n for n, k in use.items() if k > 1} | {n for n in use if n in major_nodes and n in cross}
    E = defaultdict(list)
    index: dict[int, int] = {}

    def nid(n):
        return index.setdefault(n, len(index))

    for wid, w in ways.items():
        if not w["walk"]:
            continue
        seq, t = w["n"], w["t"]
        start = 0
        for i in range(1, len(seq)):
            if seq[i] in split or i == len(seq) - 1:
                part = seq[start : i + 1]
                start = i
                pts = [xy[p] for p in part]
                dedup = [pts[0]] + [b for a, b in zip(pts, pts[1:]) if a != b]
                if len(dedup) < 2:
                    continue
                g = LineString(dedup)
                if g.length < 0.5:
                    continue
                c = CLS[t["highway"]]
                sp = speed(t)
                E["u"].append(nid(part[0])); E["v"].append(nid(part[-1])); E["way"].append(wid); E["cls"].append(c)
                E["length"].append(g.length); E["geometry"].append(g)
                E["speed"].append(sp if sp is not None else (DEFAULT_SPEED.get(c) if c not in FOOT_ONLY and c != 13 else 0))
                E["speed_src"].append("none" if c in FOOT_ONLY or c == 13 else ("tagged" if sp is not None else "legal_default"))
                for k in ("name", "name:az", "name:en", "name:ru", "surface", "smoothness", "lit", "sidewalk", "sidewalk:both", "sidewalk:left",
                          "sidewalk:right", "footway", "service", "wheelchair", "lanes", "bridge", "tunnel", "crossing", "incline", "width", "covered"):
                    E[k].append(t.get(k))
                E["ts"].append(w["ts"])
    e = gpd.GeoDataFrame(pd.DataFrame(E), geometry="geometry", crs=CRS)
    rev = {v: k for k, v in index.items()}
    N = pd.DataFrame({"osm": [rev[i] for i in range(len(rev))]})
    N["x"] = [xy[n][0] for n in N.osm]; N["y"] = [xy[n][1] for n in N.osm]
    N["lon"] = [coords[n][0] for n in N.osm]; N["lat"] = [coords[n][1] for n in N.osm]
    N["major"] = [major_nodes.get(n, 99) for n in N.osm]
    N["major_lanes"] = [major_lanes.get(n, 0) for n in N.osm]
    N["major_speed"] = [major_speed.get(n, 0) for n in N.osm]
    N["cross"] = [cross.get(n) for n in N.osm]

    # --- connected network, used for routing ----------------------------------------------
    from scipy.sparse import coo_matrix
    from scipy.sparse.csgraph import connected_components

    m = coo_matrix((np.ones(len(e)), (e.u, e.v)), shape=(len(N), len(N)))
    _, lab = connected_components(m, directed=False)
    big = np.bincount(lab, weights=None).argmax()
    N["main"] = lab == big
    e["main"] = N.main.values[e.u.values]

    # --- districts --------------------------------------------------------------------------
    d = gpd.read_file(WORK / "districts.gpkg")
    mid = gpd.GeoDataFrame(geometry=e.geometry.interpolate(0.5, normalized=True), crs=CRS)
    j = gpd.sjoin(mid, d[["id", "geometry"]], how="left", predicate="within")
    e["district"] = j[~j.index.duplicated()]["id"]
    e = e[e.district.notna()].reset_index(drop=True)

    e.to_parquet(WORK / "edges.parquet")
    N.to_parquet(WORK / "nodes.parquet")

    # --- all roads with traffic, also those nobody may walk on: source of noise and exhaust
    R = defaultdict(list)
    for wid, w in ways.items():
        c = CLS[w["t"]["highway"]]
        if c <= 8 and w["t"].get("access") not in ("no",):
            R["cls"].append(c); R["speed"].append(speed(w["t"]) or DEFAULT_SPEED[c])
            R["tunnel"].append(w["t"].get("tunnel") == "yes"); R["oneway"].append(w["t"].get("oneway") == "yes")
            R["lanes"].append(int(w["t"]["lanes"]) if w["t"].get("lanes", "").isdigit() else 0)
            R["service"].append(w["t"].get("service")); R["way"].append(wid)
            R["name"].append(w["t"].get("name")); R["nodes"].append(w["n"])
            R["geometry"].append(LineString([xy[n] for n in w["n"]]))
    r = gpd.GeoDataFrame(pd.DataFrame(R), geometry="geometry", crs=CRS)
    r.to_parquet(WORK / "roads.parquet")

    # --- point features ---------------------------------------------------------------------
    P = defaultdict(list)
    for n, t in ntags.items():
        hw = t.get("highway")
        kind = "crossing" if n in cross else hw if hw in ("street_lamp", "traffic_signals", "bus_stop", "speed_camera") else ("traffic_calming" if "traffic_calming" in t else None)
        if kind:
            P["osm"].append(n); P["kind"].append(kind); P["cross"].append(cross.get(n)); P["major"].append(major_nodes.get(n, 99))
            P["speed"].append(major_speed.get(n, 0)); P["lanes"].append(major_lanes.get(n, 0))
            P["island"].append(t.get("crossing:island")); P["name"].append(t.get("name")); P["ts"].append(t["_ts"])
            P["geometry"].append(Point(xy[n]))
    for n in set(cross) - set(ntags):
        P["osm"].append(n); P["kind"].append("crossing"); P["cross"].append(cross[n]); P["major"].append(major_nodes.get(n, 99))
        P["speed"].append(major_speed.get(n, 0)); P["lanes"].append(major_lanes.get(n, 0)); P["island"].append(None); P["name"].append(None)
        P["ts"].append(None); P["geometry"].append(Point(xy[n]))
    p = gpd.GeoDataFrame(pd.DataFrame(P), geometry="geometry", crs=CRS)
    p.to_parquet(WORK / "points.parquet")

    print(f"edges {len(e)}  nodes {len(N)}  km {e.length.sum()/1000:.0f}  main network {e.main.mean():.1%} of edges")
    print("crossings on through roads:", Counter(v for k, v in cross.items() if k in major_nodes))
    print("points:", p.kind.value_counts().to_dict())
    print("speed source, km:", e.groupby("speed_src")["length"].sum().div(1000).round().to_dict())


if __name__ == "__main__":
    build()

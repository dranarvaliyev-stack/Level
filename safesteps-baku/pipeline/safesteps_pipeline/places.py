"""Schools, green spaces, transit and mapped hazards, from OSM."""
from __future__ import annotations

import re
from collections import defaultdict

import geopandas as gpd
import numpy as np
import osmium
import pandas as pd
import shapely
from shapely import wkb
from shapely.geometry import Point
from shapely.strtree import STRtree

from .boundaries import PBF
from .config import CRS, WORK


def raw() -> gpd.GeoDataFrame:
    d = gpd.read_file(WORK / "districts.gpkg")
    area = gpd.GeoSeries([d.geometry.union_all().buffer(150)], crs=CRS).to_crs(4326).iloc[0]
    shapely.prepare(area)
    fab = osmium.geom.WKBFactory()
    R = defaultdict(list)
    keys = ("amenity", "leisure", "landuse", "railway", "station", "natural", "building", "abandoned", "disused:building", "highway", "tourism", "place", "public_transport")
    fp = osmium.FileProcessor(str(PBF)).with_areas(osmium.filter.KeyFilter(*keys)).with_filter(osmium.filter.KeyFilter(*keys))
    for o in fp:
        t = o.tags
        kind = None
        am, le, lu, ra = t.get("amenity"), t.get("leisure"), t.get("landuse"), t.get("railway")
        if am in ("school", "kindergarten", "library", "college", "university", "music_school"): kind = am
        elif le in ("park", "garden", "playground", "nature_reserve"): kind = le
        elif lu in ("construction", "landfill", "brownfield", "industrial", "quarry", "recreation_ground"): kind = lu
        elif t.get("building") in ("construction", "ruins", "abandoned") or t.get("abandoned") == "yes": kind = "construction" if t.get("building") == "construction" else "abandoned"
        elif ra == "subway_entrance" or (ra == "station" and (t.get("station") == "subway" or t.get("subway") == "yes")): kind = "metro_entrance" if ra == "subway_entrance" else "metro"
        elif ra in ("station", "halt"): kind = "rail_station"
        elif t.get("highway") == "bus_stop": kind = "bus_stop"
        elif t.get("place") in ("suburb", "neighbourhood", "quarter", "town", "village", "city_block", "island"): kind = "place"
        elif t.get("natural") == "beach": kind = "beach"
        if not kind:
            continue
        if o.is_node():
            if not o.location.valid():
                continue
            g = Point(o.lon, o.lat); oid = f"n{o.id}"
        elif o.is_area():
            try:
                g = wkb.loads(fab.create_multipolygon(o), hex=True)
            except Exception:
                continue
            oid = ("w" if o.from_way() else "r") + str(o.orig_id())
        else:
            continue
        if not area.intersects(g.representative_point()):
            continue
        R["osm"].append(oid); R["kind"].append(kind); R["geometry"].append(g); R["ts"].append(o.timestamp.date().isoformat())
        for k in ("name", "name:az", "name:en", "name:ru", "access", "operator:type", "place", "fee"):
            R[k].append(t.get(k))
    return gpd.GeoDataFrame(pd.DataFrame(R), geometry="geometry", crs=4326).to_crs(CRS)


NUM = re.compile(r"(?<!\d)(\d{1,3})(?:\s*[-–]?\s*(?:c[iıuü]|saylı|sayli|nömrəli|nomreli|№|N|nolu|li))|(?:№|N|No\.?)\s*(\d{1,3})", re.I)
# not general schools: music, sport, driving, language, art, chess courses
OTHER = re.compile(r"musiqi|music|idman|sport|sürücü|driving|avto|rəqs|dance|incəsənət|art school|şahmat|chess|futbol|football|üzgüçülük|kurs|course|academy of|fitness|karate|boks|gülləş|balet|ballet|robot|kuş|bale|studio|studiya|design|dizayn|music|муз|спорт|авто", re.I)


def school_number(label) -> int | None:
    m = NUM.search(label) if isinstance(label, str) else None
    return next((int(x) for x in m.groups() if x), None) if m else None


def schools(p: gpd.GeoDataFrame) -> gpd.GeoDataFrame:
    s = p[p.kind == "school"].copy()
    s["label"] = s["name"].fillna(s["name:az"]).fillna(s["name:en"]).fillna(s["name:ru"])
    n0 = len(s)
    s = s[~s.label.fillna("").str.contains(OTHER)]
    s["num"] = [school_number(x) for x in s.label]
    s["poly"] = s.geometry.geom_type != "Point"
    s = s.sort_values(["poly", "ts"], ascending=[False, False]).reset_index(drop=True)
    # the same school is often mapped as a point and as grounds, or as grounds and as building
    keep = np.ones(len(s), bool)
    tree = STRtree(s.geometry.values)
    c = s.geometry.representative_point()
    for i in range(len(s)):
        if not keep[i]:
            continue
        for j in tree.query(s.geometry.iloc[i].buffer(160)):
            if j <= i or not keep[j]:
                continue
            dist = s.geometry.iloc[i].distance(s.geometry.iloc[j])
            a, b = s.num.iloc[i], s.num.iloc[j]
            same_num = pd.notna(a) and pd.notna(b) and a == b
            blank = pd.isna(s.label.iloc[i]) or pd.isna(s.label.iloc[j])
            same_name = not blank and s.label.iloc[i].strip().lower() == s.label.iloc[j].strip().lower()
            if (same_num and dist < 160) or (same_name and dist < 160) or (blank and dist < 45) or (dist < 1 and not (pd.notna(a) and pd.notna(b) and a != b)):
                keep[j] = False
                for col in ("label", "name:en", "name:ru", "num"):
                    if pd.isna(s.at[i, col]) and pd.notna(s.at[j, col]):
                        s.at[i, col] = s.at[j, col]
    s = s[keep]
    unnamed_points = s.label.isna() & ~s.poly
    s = s[~unnamed_points].reset_index(drop=True)  # an unnamed dot cannot be checked by anyone
    print("schools in OSM", n0, "-> after removing courses, duplicates and unnamed points", len(s), "numbered", int(s.num.notna().sum()), "with grounds mapped", int(s.poly.sum()))
    return s


def run() -> None:
    p = raw()
    d = gpd.read_file(WORK / "districts.gpkg")
    p["district"] = gpd.sjoin(gpd.GeoDataFrame(geometry=p.geometry.representative_point(), crs=CRS), d[["id", "geometry"]], how="left", predicate="within").groupby(level=0)["id"].first()
    s = schools(p[p.district.notna()])
    s.to_parquet(WORK / "schools.parquet")
    hz = p[p.kind.isin(["construction", "landfill", "brownfield", "industrial", "quarry", "abandoned"])].copy()
    # finished sites stay tagged as construction for years: keep recent edits, flag the rest
    hz["recent"] = hz.ts >= "2023-01-01"
    hz.to_parquet(WORK / "hazard_areas.parquet")
    g = p[p.kind.isin(["park", "garden", "playground", "nature_reserve", "recreation_ground", "beach"])].copy()
    g["ha"] = (g.area / 1e4).round(3)
    g = g[~g.access.isin(["private", "no"])]
    g.to_parquet(WORK / "green_spaces.parquet")
    p[p.kind.isin(["bus_stop", "metro", "metro_entrance", "rail_station", "library", "college", "university", "kindergarten", "place"])].to_parquet(WORK / "pois.parquet")
    print(p.kind.value_counts().to_dict())
    print("parks and gardens >= 0.5 ha:", int((g.kind.isin(["park", "garden"]) & (g.ha >= 0.5)).sum()), "total ha", round(g[g.kind.isin(["park", "garden"])].ha.sum()))
    print("construction edited since 2023:", int(((hz.kind == "construction") & hz.recent).sum()), "of", int((hz.kind == "construction").sum()))


if __name__ == "__main__":
    run()

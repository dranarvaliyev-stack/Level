"""District polygons, clipped to land with the OSM coastline and checked against WorldCover."""
from __future__ import annotations

import geopandas as gpd
import numpy as np
import osmium
import rasterio
from rasterio.mask import mask as rio_mask
from shapely import wkb
from shapely.geometry import LineString, box
from shapely.ops import linemerge, polygonize, unary_union

from .config import BBOX_WGS84, CRS, DISTRICTS, RAW, WORK

PBF = RAW / "osm" / "azerbaijan.osm.pbf"


def district_polygons() -> gpd.GeoDataFrame:
    want = {d["osm"]: d for d in DISTRICTS}
    fab = osmium.geom.WKBFactory()
    rows = []
    fp = osmium.FileProcessor(str(PBF)).with_areas(osmium.filter.KeyFilter("boundary")).with_filter(osmium.filter.KeyFilter("boundary"))
    for o in fp:
        if o.is_area() and not o.from_way() and o.orig_id() in want:
            d = want[o.orig_id()]
            rows.append({"id": d["id"], "name_en": d["en"], "name_az": d["az"], "osm_id": d["osm"],
                         "geometry": wkb.loads(fab.create_multipolygon(o), hex=True)})
    g = gpd.GeoDataFrame(rows, crs=4326)
    missing = {d["id"] for d in DISTRICTS} - set(g["id"])
    if missing:
        raise RuntimeError(f"District boundary missing from OSM extract: {missing}")
    return g


def land() -> gpd.GeoSeries:
    """Land polygons inside the study box, from OSM coastline ways."""
    study = box(*BBOX_WGS84).buffer(0.1)
    lines = []
    fp = osmium.FileProcessor(str(PBF)).with_locations().with_filter(osmium.filter.TagFilter(("natural", "coastline")))
    for o in fp:
        if o.is_way():
            pts = [(n.lon, n.lat) for n in o.nodes if n.location.valid()]
            if len(pts) > 1:
                ln = LineString(pts)
                if ln.intersects(study):
                    lines.append(ln)
    merged = unary_union([linemerge(lines).intersection(study), study.boundary])
    faces = list(polygonize(merged))
    keep = []
    with rasterio.open(RAW / "worldcover" / "N39E048.tif") as src:
        for f in faces:
            probe = f.intersection(box(*BBOX_WGS84))
            if probe.is_empty or probe.area < 1e-9:
                continue
            arr, _ = rio_mask(src, [probe], crop=True, nodata=255)
            v = arr[arr != 255]
            v = v[v != 0]
            if v.size and (v == 80).mean() < 0.5:  # class 80 is permanent water
                keep.append(f)
    return gpd.GeoSeries([unary_union(keep)], crs=4326)


def run() -> None:
    d = district_polygons().to_crs(CRS)
    ld = land().to_crs(CRS)
    study = gpd.GeoSeries([box(*BBOX_WGS84)], crs=4326).to_crs(CRS).iloc[0]
    d["geometry"] = d.geometry.intersection(ld.iloc[0]).intersection(study).buffer(0)
    d["land_km2"] = (d.area / 1e6).round(2)
    d = d.sort_values("name_en").reset_index(drop=True)
    d.to_file(WORK / "districts.gpkg", driver="GPKG")
    ld.to_frame("geometry").to_file(WORK / "land.gpkg", driver="GPKG")
    print(d[["id", "name_az", "land_km2"]].to_string(), "\ntotal", round(d.land_km2.sum(), 1), "km2")


if __name__ == "__main__":
    run()

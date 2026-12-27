"""Read-only spatial API over the assessment, for researchers and for city systems."""
from __future__ import annotations

import csv
import io
import json
from typing import Annotated, Literal

from fastapi import APIRouter, HTTPException, Query
from fastapi.responses import Response, StreamingResponse

from .. import db

router = APIRouter(tags=["assessment"])
Indicator = Literal["score", "road", "air", "walk", "green", "noise", "light", "heat", "clean", "canopy_pct", "surface_temp_c", "traffic", "noise_db", "shade14_pct", "crossing_m"]
HIGH_IS_BAD = {"surface_temp_c", "traffic", "noise_db", "crossing_m"}
STREET = "id, name, district, class, osm_way, round(length_m::numeric, 1)::float AS length_m, speed, speed_source, score, low, high, confidence, road, air, walk, green, noise, light, heat, clean, canopy_pct, surface_temp_c, pm25, traffic, noise_db, slope_pct, shade14_pct, crossing_m, park_m"
NOTICE = "Street data (c) OpenStreetMap contributors, ODbL. An environmental estimate, not a guarantee of safety."
Lon, Lat = Annotated[float, Query(ge=48.5, le=51.5)], Annotated[float, Query(ge=39, le=41.5)]


@router.get("/districts")
async def districts(geometry: bool = False) -> dict:
    g = ", ST_AsGeoJSON(geom, 5)::json AS geometry" if geometry else ""
    return {"items": [r["stats"] | ({"geometry": r["geometry"]} if geometry else {}) for r in await db.rows(f"SELECT stats{g} FROM districts ORDER BY id")]}


@router.get("/schools")
async def schools(district: str | None = None, q: Annotated[str | None, Query(max_length=80)] = None, limit: Annotated[int, Query(ge=1, le=600)] = 100) -> dict:
    return {"items": await db.rows(
        """SELECT id, position, name, number, district, ST_X(geom) AS lon, ST_Y(geom) AS lat, (assessment #>> '{r,500,score}')::float AS score_500m FROM schools
           WHERE (%(d)s::text IS NULL OR district = %(d)s) AND (%(q)s::text IS NULL OR name ILIKE '%%' || %(q)s || '%%' OR number::text = %(q)s) ORDER BY number NULLS LAST, name LIMIT %(l)s""", {"d": district, "q": q, "l": limit})}


@router.get("/schools/{id}")
async def school(id: str) -> dict:
    r = await db.row("SELECT assessment FROM schools WHERE id = %s", (id,))
    if not r:
        raise HTTPException(404, "No such school.")
    return r["assessment"]


@router.get("/streets/nearest")
async def nearest(lon: Lon, lat: Lat) -> dict:
    r = await db.row(f"SELECT {STREET}, round(ST_Distance(geom::geography, ST_SetSRID(ST_MakePoint(%s, %s), 4326)::geography)::numeric, 1)::float AS distance_m FROM streets ORDER BY geom <-> ST_SetSRID(ST_MakePoint(%s, %s), 4326) LIMIT 1", (lon, lat, lon, lat))
    if not r or r["distance_m"] > 1000:
        raise HTTPException(404, "No street within 1 km.")
    return r


@router.get("/streets/ranking")
async def ranking(by: Indicator = "score", order: Literal["best", "worst"] = "worst", district: str | None = None, min_metres: Annotated[int, Query(ge=50, le=20000)] = 300, limit: Annotated[int, Query(ge=1, le=200)] = 20) -> dict:
    """Named streets, averaged over their blocks by length. Blocks with no data for the indicator are left out, and the share known is reported."""
    d = "DESC" if (order == "worst") == (by in HIGH_IS_BAD) else "ASC"
    return {"by": by, "order": order, "items": await db.rows(
        f"""SELECT name, district, round(sum(length_m)::numeric)::int AS metres, round((sum({by} * length_m) / nullif(sum(length_m) FILTER (WHERE {by} IS NOT NULL), 0))::numeric, 1)::float AS value,
              round((100 * coalesce(sum(length_m) FILTER (WHERE {by} IS NOT NULL), 0) / sum(length_m))::numeric)::int AS known_pct, round((sum(confidence * length_m) / sum(length_m))::numeric)::int AS confidence
            FROM streets WHERE name IS NOT NULL AND (%(d)s::text IS NULL OR district = %(d)s) GROUP BY name, district
            HAVING sum(length_m) >= %(m)s AND sum(length_m) FILTER (WHERE {by} IS NOT NULL) >= 0.25 * sum(length_m) ORDER BY value {d} LIMIT %(l)s""", {"d": district, "m": min_metres, "l": limit})}


@router.get("/streets")
async def streets(bbox: Annotated[str, Query(pattern=r"^[\d.]+,[\d.]+,[\d.]+,[\d.]+$", description="west,south,east,north")], limit: Annotated[int, Query(ge=1, le=5000)] = 2000) -> dict:
    w, s, e, n = (float(v) for v in bbox.split(","))
    if not (0 < e - w <= 0.12 and 0 < n - s <= 0.1):
        raise HTTPException(422, "Ask for an area of at most 0.12 by 0.10 degrees.")
    q = await db.rows(f"SELECT {STREET}, ST_AsGeoJSON(geom, 6)::json AS geometry FROM streets WHERE geom && ST_MakeEnvelope(%s, %s, %s, %s, 4326) LIMIT %s", (w, s, e, n, limit))
    return {"type": "FeatureCollection", "notice": NOTICE, "features": [{"type": "Feature", "id": r["id"], "geometry": r.pop("geometry"), "properties": r} for r in q]}


@router.get("/around")
async def around(lon: Lon, lat: Lat, metres: Annotated[int, Query(ge=50, le=1500)] = 500) -> dict:
    """What lies within a straight-line distance. The web app uses walking distance, which is always shorter reach."""
    a = {"x": lon, "y": lat, "m": metres}
    pt = "ST_SetSRID(ST_MakePoint(%(x)s, %(y)s), 4326)::geography"
    s = await db.row(f"SELECT count(*)::int AS blocks, round(sum(length_m)::numeric / 1000, 2)::float AS km, round((sum(score * length_m) / nullif(sum(length_m) FILTER (WHERE score IS NOT NULL), 0))::numeric, 1)::float AS score, round((sum(canopy_pct * length_m) / nullif(sum(length_m), 0))::numeric, 1)::float AS canopy_pct, round((100 * coalesce(sum(length_m) FILTER (WHERE walk IS NOT NULL), 0) / nullif(sum(length_m), 0))::numeric)::int AS sidewalk_known_pct FROM streets WHERE ST_DWithin(geom::geography, {pt}, %(m)s)", a)
    c = await db.rows(f"SELECT kind, count(*)::int AS n FROM crossings WHERE ST_DWithin(geom::geography, {pt}, %(m)s) GROUP BY 1", a)
    g = await db.rows(f"SELECT kind, name, hectares, round(ST_Distance(geom::geography, {pt}))::int AS distance_m FROM green_spaces WHERE ST_DWithin(geom::geography, {pt}, %(m)s) ORDER BY 4 LIMIT 20", a)
    h = await db.rows(f"SELECT category, count(*)::int AS n FROM reports WHERE status IN ('verified', 'referred') AND ST_DWithin(geom::geography, {pt}, %(m)s) GROUP BY 1", a)
    return {"streets": s, "crossings": {r["kind"]: r["n"] for r in c}, "green_spaces": g, "open_reports": {r["category"]: r["n"] for r in h}}


@router.get("/datasets")
async def datasets() -> dict:
    return {"items": await db.rows("SELECT id, source, licence, data_date, loaded_at FROM datasets ORDER BY id")}


@router.get("/exports/{layer}.{ext}")
async def export(layer: Literal["streets", "schools", "reports"], ext: Literal["csv", "geojson"], district: str | None = None) -> Response:
    """Whole tables for research. Streets need a district, because all of Baku is 170,000 rows."""
    if layer == "streets" and not district:
        raise HTTPException(422, "Choose a district for the street export.")
    sql = {
        "streets": f"SELECT {STREET}, ST_AsGeoJSON(geom, 6) AS g FROM streets WHERE district = %(d)s ORDER BY id",
        "schools": "SELECT id, name, number, district, (assessment #>> '{r,500,score}')::float AS score_500m, (assessment #>> '{r,500,confidence}')::float AS confidence, (assessment ->> 'major_m')::int AS main_road_m, ST_AsGeoJSON(geom, 6) AS g FROM schools WHERE %(d)s::text IS NULL OR district = %(d)s ORDER BY position",
        "reports": "SELECT id::text, category, status::text, street, district, confirmations, created_at::date::text AS created, updated_at::date::text AS updated, ST_AsGeoJSON(geom, 5) AS g FROM reports WHERE status IN ('verified', 'referred', 'resolved') AND (%(d)s::text IS NULL OR district = %(d)s) ORDER BY created_at",
    }[layer]
    q = await db.rows(sql, {"d": district})
    name = f"safesteps-{layer}{'-' + district if district else ''}.{ext}"
    head = {"Content-Disposition": f'attachment; filename="{name}"'}
    if ext == "geojson":
        def out():
            yield '{"type":"FeatureCollection","notice":' + json.dumps(NOTICE) + ',"features":['
            for i, r in enumerate(q):
                g = r.pop("g")
                yield ("," if i else "") + '{"type":"Feature","geometry":' + g + ',"properties":' + json.dumps(r, ensure_ascii=False) + "}"
            yield "]}"
        return StreamingResponse(out(), media_type="application/geo+json", headers=head)
    buf = io.StringIO()
    keys = [k for k in (q[0] if q else {}) if k != "g"] + ["lon", "lat"]
    w = csv.writer(buf); w.writerow(keys)
    for r in q:
        c = json.loads(r["g"])["coordinates"]
        x, y = c if isinstance(c[0], (int, float)) else c[len(c) // 2]
        w.writerow([_cell(r[k]) for k in keys[:-2]] + [x, y])
    return Response("\ufeff" + buf.getvalue(), media_type="text/csv; charset=utf-8", headers=head)


def _cell(v):
    """Spreadsheet programs run cells that start with = + - @ as formulas."""
    return "'" + v if isinstance(v, str) and v[:1] in "=+-@\t\r" else v

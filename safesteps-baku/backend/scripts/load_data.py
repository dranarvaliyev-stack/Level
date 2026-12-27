"""Fill the reference tables from the files that the web app ships. Safe to run again after a data update.

    python scripts/load_data.py            # reads ../web/public/data
"""
from __future__ import annotations

import asyncio
import gzip
import json
import sys
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from app import db  # noqa: E402

DATA = Path(sys.argv[1]) if len(sys.argv) > 1 else Path(__file__).resolve().parents[2] / "web" / "public" / "data"
IND = ["road", "air", "walk", "green", "noise", "light", "heat", "clean"]


def network():
    raw = gzip.decompress((DATA / "network.bin.gz").read_bytes())
    assert raw[:4] == b"SSB1", "not a SafeSteps network file"
    n = int.from_bytes(raw[4:8], "little")
    head = json.loads(raw[8 : 8 + n])
    A = {name: np.frombuffer(raw, dtype, count, 8 + n + off) for name, dtype, count, off in head["arrays"]}
    return head, A


def streets():
    h, A = network()
    f = lambda a, scale=1.0, off=0.0: [None if v == 255 else round(v / scale + off, 2) for v in A[a].tolist()]
    lon, lat = h["lon0"] + A["nx"] / 1e6, h["lat0"] + A["ny"] / 1e6
    ends = np.cumsum(A["pn"].astype("int64")); pd = A["pd"].reshape(-1, 2).astype("int64")
    col = {k: f(k) for k in ("score", "low", "high", "conf", "traffic", "db", "shade14")} | {i: f(f"s_{i}") for i in IND}
    col |= {"canopy": f("canopy", 2), "lst": f("lst", 5, 20), "pm25": f("pm25", 5), "slope": f("slope", 5), "u18": f("u18", 4)}
    m16 = lambda a: [None if v == 65535 else v for v in A[a].tolist()]
    cross, park = m16("cross"), m16("park")
    fl, cls = A["flags"].tolist(), A["cls"].tolist()
    for e in range(h["edges"]):
        u, v = A["u"][e], A["v"][e]
        a, b = int(ends[e] - A["pn"][e]), int(ends[e])
        x, y = round((lon[u] - h["lon0"]) * 1e5), round((lat[u] - h["lat0"]) * 1e5)
        pts = [f"{lon[u]:.6f} {lat[u]:.6f}"]
        if b > a:
            q = np.cumsum(pd[a:b], axis=0) + [x, y]
            pts += [f"{h['lon0'] + p / 1e5:.6f} {h['lat0'] + s / 1e5:.6f}" for p, s in q.tolist()]
        pts.append(f"{lon[v]:.6f} {lat[v]:.6f}")
        nm = h["names"][A["name"][e]]
        src = "none" if cls[e] in (9, 10, 11, 12, 13) else "legal_default" if fl[e] & 2 else "bulk_tagged" if fl[e] & 4 else "tagged"
        yield (e, nm[0] or None, nm[1] or None, nm[2] or None, h["districts"][A["dist"][e]], h["classes"][cls[e]], int(A["way"][e]), float(A["len"][e]) / 4, int(A["speed"][e]) or None, src,
               col["score"][e], col["low"][e], col["high"][e], col["conf"][e], *(col[i][e] for i in IND), col["canopy"][e], col["lst"][e], col["pm25"][e], col["traffic"][e], col["db"][e], col["slope"][e], col["shade14"][e], cross[e], park[e], col["u18"][e],
               f"SRID=4326;LINESTRING({','.join(pts)})")


async def main() -> None:
    await db.migrate()
    g = lambda n: json.loads((DATA / n).read_text(encoding="utf-8"))
    p = await db.open_pool()
    async with p.connection() as c:
        # keep reports and audits: they point at districts, schools and streets by id, so update in place
        ds = {d["id"]: d for d in g("districts.json")}
        for f in g("districts.geojson")["features"]:
            d = ds[f["properties"]["id"]]
            await c.execute("INSERT INTO districts (id, name_en, name_az, stats, geom) VALUES (%s, %s, %s, %s, ST_Multi(ST_MakeValid(ST_SetSRID(ST_GeomFromGeoJSON(%s), 4326)))) ON CONFLICT (id) DO UPDATE SET name_en = excluded.name_en, name_az = excluded.name_az, stats = excluded.stats, geom = excluded.geom",
                            (d["id"], d["en"], d["az"], json.dumps(d), json.dumps(f["geometry"])))
        sch = g("schools.json")
        await c.execute("UPDATE schools SET position = -position - 1")
        for i, s in enumerate(sch):
            await c.execute("INSERT INTO schools (id, position, name, number, district, assessment, geom) VALUES (%s, %s, %s, %s, %s, %s, ST_SetSRID(ST_MakePoint(%s, %s), 4326)) ON CONFLICT (id) DO UPDATE SET position = excluded.position, name = excluded.name, number = excluded.number, district = excluded.district, assessment = excluded.assessment, geom = excluded.geom",
                            (s["id"], i, s["name"], s["num"], s["district"], json.dumps(s), s["lon"], s["lat"]))
        await c.execute("DELETE FROM schools s WHERE position < 0 AND NOT EXISTS (SELECT 1 FROM audits a WHERE a.school_id = s.id)")
        await c.execute("CREATE TEMP TABLE new_streets (LIKE streets INCLUDING DEFAULTS) ON COMMIT DROP")
        cols = "id, name, name_en, name_ru, district, class, osm_way, length_m, speed, speed_source, score, low, high, confidence, " + ", ".join(IND) + ", canopy_pct, surface_temp_c, pm25, traffic, noise_db, slope_pct, shade14_pct, crossing_m, park_m, children, geom"
        n = 0
        async with c.cursor().copy(f"COPY new_streets ({cols}) FROM STDIN") as cp:
            for r in streets():
                await cp.write_row(r); n += 1
        # block numbers change with every data release: find each audit's street again by place
        await c.execute("UPDATE audits SET street_id = NULL")
        await c.execute("DELETE FROM streets"); await c.execute(f"INSERT INTO streets ({cols}) SELECT {cols} FROM new_streets")
        await c.execute("UPDATE audits a SET street_id = (SELECT s.id FROM streets s ORDER BY s.geom <-> a.geom LIMIT 1)")
        await c.execute("TRUNCATE green_spaces, crossings, datasets RESTART IDENTITY")
        for f in g("parks.geojson")["features"]:
            q = f["properties"]; await c.execute("INSERT INTO green_spaces (kind, name, hectares, geom) VALUES (%s, %s, %s, ST_MakeValid(ST_SetSRID(ST_GeomFromGeoJSON(%s), 4326)))", (q["k"], q.get("n"), q.get("ha"), json.dumps(f["geometry"])))
        for f in g("crossings.geojson")["features"]:
            q = f["properties"]; await c.execute("INSERT INTO crossings (osm_node, kind, speed, lanes, concern, geom) VALUES (%s, %s, %s, %s, %s, ST_SetSRID(ST_GeomFromGeoJSON(%s), 4326)) ON CONFLICT DO NOTHING", (q["o"], q.get("t"), q.get("v"), q.get("l"), q.get("k"), json.dumps(f["geometry"])))
        for r in [("streets", "OpenStreetMap contributors", "ODbL 1.0", "2026-07-03"), ("canopy", "Meta and WRI CHMv2", "CC BY 4.0", "2019-10/2019-11"), ("vegetation", "Copernicus Sentinel-2 L2A", "Copernicus open licence", "2026-07-23/2026-08-22"), ("surface_temperature", "USGS Landsat 8/9 Collection 2", "Public domain", "2024-06/2026-08"), ("pm25", "ACAG SatPM2.5 V6.GL.02.02", "CC BY 4.0", "2020/2022"), ("children", "WorldPop R2025A under 18", "CC BY 4.0", "2026"), ("elevation", "NASADEM", "Public domain", "2000-02")]:
            await c.execute("INSERT INTO datasets (id, source, licence, data_date) VALUES (%s, %s, %s, %s)", r)
    async with p.connection() as c:
        await c.execute("ANALYZE streets"); await c.execute("ANALYZE schools")
    print(f"loaded {len(ds)} districts, {len(sch)} schools, {n} street blocks")
    await db.close_pool()


if __name__ == "__main__":
    asyncio.run(main())

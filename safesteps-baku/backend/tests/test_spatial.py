import csv
import io
import json
from pathlib import Path

import pytest

DATA = Path(__file__).resolve().parents[2] / "web" / "public" / "data"


def test_health(api):
    h = api.get("/health").json()
    assert h["streets"] > 150_000 and h["schools"] > 400 and h["assistant"] is False


def test_districts_match_the_published_file(api):
    a = {d["id"]: d["cesi"] for d in api.get("/districts").json()["items"]}
    assert a == {d["id"]: d["cesi"] for d in json.loads((DATA / "districts.json").read_text())} and len(a) == 12


def test_nearest_street(api):
    r = api.get("/streets/nearest", params={"lon": 49.8420, "lat": 40.3768}).json()
    assert r["distance_m"] < 60 and r["osm_way"] > 0
    assert api.get("/streets/nearest", params={"lon": 50.0, "lat": 40.15}).status_code == 404  # out at sea


@pytest.mark.parametrize("by,order,falling", [("score", "worst", False), ("score", "best", True), ("surface_temp_c", "worst", True), ("canopy_pct", "best", True), ("crossing_m", "worst", True)])
def test_ranking_direction(api, by, order, falling):
    v = [i["value"] for i in api.get("/streets/ranking", params={"by": by, "order": order, "limit": 10}).json()["items"]]
    assert len(v) == 10 and v == sorted(v, reverse=falling)


def test_ranking_refuses_unknown_columns(api):
    assert api.get("/streets/ranking", params={"by": "score; DROP TABLE streets"}).status_code == 422


def test_streets_by_area(api):
    f = api.get("/streets", params={"bbox": "49.838,40.376,49.842,40.379"}).json()
    assert f["type"] == "FeatureCollection" and len(f["features"]) > 10 and "ODbL" in f["notice"]
    assert api.get("/streets", params={"bbox": "49.0,40.0,50.0,41.0"}).status_code == 422


def test_schools(api):
    r = api.get("/schools", params={"q": "44"}).json()["items"]
    assert any(s["number"] == 44 for s in r)
    assert api.get(f"/schools/{r[0]['id']}").json()["r"]["500"]["km"] > 0
    assert api.get("/schools/none").status_code == 404
    assert api.get("/schools", params={"q": "'; DROP TABLE schools; --"}).json()["items"] == []


def test_around(api):
    a = api.get("/around", params={"lon": 49.8395, "lat": 40.3865, "metres": 500}).json()
    assert a["streets"]["km"] > 5 and 0 < a["streets"]["score"] < 100


def test_exports(api):
    r = api.get("/exports/schools.csv")
    rows = list(csv.DictReader(io.StringIO(r.content.decode("utf-8-sig"))))
    assert len(rows) > 400 and "attachment" in r.headers["content-disposition"]
    g = json.loads(api.get("/exports/streets.geojson", params={"district": "pirallahi"}).content)
    assert len(g["features"]) > 500
    assert api.get("/exports/streets.csv").status_code == 422


def test_cells_cannot_become_formulas():
    from app.routers.spatial import _cell
    assert _cell("=HYPERLINK(1)") == "'=HYPERLINK(1)" and _cell("Nizami") == "Nizami" and _cell(-3) == -3


def test_unknown_origins_get_no_cors_header(api):
    assert "access-control-allow-origin" not in api.get("/health", headers={"Origin": "https://evil.example"}).headers
    assert api.get("/health", headers={"Origin": "http://localhost:3000"}).headers["access-control-allow-origin"] == "http://localhost:3000"

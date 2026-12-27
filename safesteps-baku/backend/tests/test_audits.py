from datetime import date, timedelta

A = {"team": "NAS-1", "audited_on": date.today().isoformat(), "hour": 14, "lon": 49.8420, "lat": 40.3768, "answers": {"sidewalk": "both", "crossing": "signals", "trees": 6, "lamps": "some", "limit": 40, "db": 68, "hazards": ["cables"]}}


def test_an_audit_is_compared_with_the_map(api):
    r = api.post("/audits", json=A)
    assert r.status_code == 201
    c = {i["item"]: i["verdict"] for i in r.json()["comparison"]}
    assert set(c.values()) <= {"agree", "differ", "new"} and "sidewalk" in c


def test_rules(api):
    bad = [{"team": "Leyla Məmmədova"}, {"audited_on": (date.today() + timedelta(2)).isoformat()}, {"answers": {"sidewalk": "maybe", "trees": 1, "lamps": "all", "litter": "clean"}},
           {"answers": {"sidewalk": "both"}}, {"answers": A["answers"] | {"trees": -4}}, {"answers": A["answers"] | {"child_name": "x"}}, {"school_id": "nope"}, {"lon": 50.0, "lat": 40.15}]
    for b in bad:
        assert api.post("/audits", json=A | b).status_code == 422, b


def test_small_samples_are_not_published(api):
    assert api.get("/audits/summary").json()["items"] == []
    for _ in range(5):
        api.post("/audits", json=A)
    s = api.get("/audits/summary").json()
    assert s["audits"] >= 5 and any(i["item"] == "sidewalk" for i in s["items"])


def test_compare_logic():
    from app.routers.audits import compare
    s = {"walk": None, "light": None, "speed": 60, "speed_source": "legal_default", "crossing_m": 400, "canopy_pct": 3, "noise_db": 61, "shade14_pct": 5, "class": "primary"}
    v = {c["item"]: c["verdict"] for c in compare({"sidewalk": "none", "crossing": "signals", "limit": 50, "lamps": "all", "db": 80}, s)}
    assert v == {"sidewalk": "new", "crossing": "differ", "limit": "new", "lamps": "new", "db": "differ"}

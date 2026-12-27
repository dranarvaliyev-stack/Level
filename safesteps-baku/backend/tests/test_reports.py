import io

import numpy as np
import pytest
from PIL import Image

HERE = {"category": "manhole", "lon": "49.8390", "lat": "40.3790", "note": "Cover is missing", "street": "Test"}


def new(api, **k):
    return api.post("/reports", data=HERE | k)


def test_a_report_is_public_only_after_verification(api, staff):
    r = new(api)
    assert r.status_code == 201 and r.json()["status"] == "reported" and r.json()["district"] == "nasimi"
    id = r.json()["id"]
    assert id not in [i["id"] for i in api.get("/reports").json()["items"]]
    assert api.patch(f"/moderation/reports/{id}", json={"status": "verified", "note": "internal remark"}, headers=staff).status_code == 200
    pub = next(i for i in api.get("/reports").json()["items"] if i["id"] == id)
    assert [h["status"] for h in pub["history"]] == ["reported", "verified"]
    assert "internal remark" not in str(pub)


def test_referred_needs_proof_of_a_real_submission(api, staff):
    id = new(api).json()["id"]
    assert api.patch(f"/moderation/reports/{id}", json={"status": "referred"}, headers=staff).status_code == 422
    ok = api.patch(f"/moderation/reports/{id}", json={"status": "referred", "reference": "ASAN 12345"}, headers=staff)
    assert ok.status_code == 200 and ok.json()["reference"] == "ASAN 12345"


def test_the_database_itself_refuses_a_referral_without_reference(api):
    import psycopg

    from conftest import URL

    with psycopg.connect(URL) as c, pytest.raises(psycopg.errors.CheckViolation):
        c.execute("INSERT INTO reports (category, status, geom) VALUES ('litter', 'referred', ST_SetSRID(ST_MakePoint(49.8, 40.4), 4326))")


@pytest.mark.parametrize("lon,lat", [("49.67", "40.59"), ("49.95", "40.20"), ("50.9", "40.9")])  # Sumgait, the sea, far offshore
def test_places_outside_baku_are_refused(api, lon, lat):
    assert new(api, lon=lon, lat=lat).status_code == 422


def test_bad_input(api):
    assert new(api, category="ufo").status_code == 422
    assert new(api, note="x" * 501).status_code == 422
    assert new(api, lon="200").status_code == 422


def test_contacts_are_taken_out_of_notes(api):
    n = new(api, note="Call me +994 50 123 45 67 or mum@example.com, 3 lamps out").json()["note"]
    assert "123" not in n and "@" not in n and "3 lamps out" in n


def test_moderation_needs_a_valid_key(api):
    assert api.get("/moderation/reports").status_code == 401
    for bad in ("wrong", "abc", "a.b.c"):  # "abc" is configured, but too short to be accepted
        assert api.get("/moderation/reports", headers={"Authorization": f"Bearer {bad}"}).status_code == 403


def test_limits(api, staff):
    id = new(api).json()["id"]
    api.patch(f"/moderation/reports/{id}", json={"status": "verified"}, headers=staff)
    assert api.post(f"/reports/{id}/confirm").json() == {"confirmations": 1}
    assert api.post(f"/reports/{id}/confirm").status_code == 429
    codes = [new(api).status_code for _ in range(9)]
    assert codes.count(201) == 7 and codes[-1] == 429


def photo_with_gps() -> bytes:
    rng = np.random.default_rng(0)
    im = Image.fromarray(rng.integers(90, 160, (600, 800, 3), dtype="uint8"))
    ex = im.getexif(); ex[0x010F] = "SecretPhone"; ex[0x8825] = {1: "N", 2: (40.0, 22.0, 30.0), 3: "E", 4: (49.0, 50.0, 20.0)}
    b = io.BytesIO(); im.save(b, "JPEG", exif=ex, quality=95)
    assert Image.open(io.BytesIO(b.getvalue())).getexif()
    return b.getvalue()


def test_photos_lose_their_metadata_and_stay_private_until_verified(api, staff):
    r = api.post("/reports", data=HERE, files={"photo": ("p.jpg", photo_with_gps(), "image/jpeg")})
    id = r.json()["id"]
    assert r.status_code == 201 and r.json()["photo"] is None
    assert api.get(f"/reports/{id}/photo").status_code == 404
    s = api.get(f"/moderation/reports/{id}/photo", headers=staff)
    assert s.status_code == 200 and b"SecretPhone" not in s.content and not Image.open(io.BytesIO(s.content)).getexif()
    api.patch(f"/moderation/reports/{id}", json={"status": "verified"}, headers=staff)
    assert api.get(f"/reports/{id}/photo").status_code == 200
    assert api.delete(f"/moderation/reports/{id}", headers=staff).status_code == 204
    assert api.get(f"/reports/{id}/photo").status_code == 404
    from app.config import settings
    assert not list(settings().photo_dir.iterdir())  # the file is gone as well


def test_files_that_are_not_pictures(api):
    for f in (b"<script>alert(1)</script>", b"GIF89a" + b"\0" * 40, b""):
        assert api.post("/reports", data=HERE, files={"photo": ("p.jpg", f, "image/jpeg")}).status_code == 422


def test_bad_ids_are_not_found(api, staff):
    for p in ("/reports/xyz/photo", "/reports/00000000-0000-0000-0000-000000000000/photo"):
        assert api.get(p).status_code == 404
    assert api.patch("/moderation/reports/1' OR '1'='1", json={"status": "verified"}, headers=staff).status_code == 404


def test_stats(api):
    s = api.get("/reports/stats").json()
    assert set(s["by_status"]) == {"reported", "verifying", "verified", "referred", "resolved"} and sum(s["by_status"].values()) > 5

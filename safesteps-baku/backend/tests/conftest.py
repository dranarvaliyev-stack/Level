"""Tests run against a real PostGIS database, loaded with the real export. Set TEST_DATABASE_URL to point at an empty one."""
import os
import subprocess
import sys
from pathlib import Path

import pytest

URL = os.environ.get("TEST_DATABASE_URL", "postgresql://safesteps:safesteps@localhost:55432/safesteps_test")
KEY = "test-moderator-key-0123456789"
os.environ.update(DATABASE_URL=URL, MODERATOR_KEYS=f"aysel:{KEY},short:abc", ANTHROPIC_API_KEY="", OPENAQ_API_KEY="")
ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))


@pytest.fixture(scope="session")
def api(tmp_path_factory):
    import psycopg

    try:
        with psycopg.connect(URL, connect_timeout=4) as c:
            have = c.execute("SELECT to_regclass('streets')").fetchone()[0] and c.execute("SELECT count(*) FROM streets").fetchone()[0]
    except psycopg.OperationalError:
        pytest.skip("no PostGIS test database")
    if not have:
        subprocess.run([sys.executable, str(ROOT / "scripts" / "load_data.py")], check=True, env=os.environ)
    with psycopg.connect(URL) as c:
        c.execute("TRUNCATE reports, report_events, audits")
    from fastapi.testclient import TestClient

    from app.config import settings
    from app.main import app

    settings().photo_dir = tmp_path_factory.mktemp("photos")
    with TestClient(app) as client:
        yield client


@pytest.fixture(autouse=True)
def fresh_limits():
    from app.guard import limiter

    limiter.hits.clear()


@pytest.fixture
def staff():
    return {"Authorization": f"Bearer {KEY}"}

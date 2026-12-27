"""Field audits: what people saw on the street, and how it compares with the digital data."""
from __future__ import annotations

import json
from datetime import date
from functools import lru_cache
from typing import Annotated, Any

from fastapi import APIRouter, HTTPException, Query, Request
from pydantic import BaseModel, Field

from .. import db
from ..config import settings
from ..guard import limiter

router = APIRouter(tags=["field audits"])


@lru_cache
def items() -> dict[str, dict]:
    p = json.loads((settings().shared_dir / "audit.json").read_text(encoding="utf-8"))
    return {i["id"]: i for s in p["sections"] for i in s["items"]}


class Audit(BaseModel):
    team: str = Field(pattern=r"^[A-Za-z0-9-]{2,20}$", description="A team code, never a name")
    audited_on: date
    hour: int | None = Field(None, ge=0, le=23)
    lon: float = Field(ge=48.5, le=51.5)
    lat: float = Field(ge=39, le=41.5)
    school_id: str | None = Field(None, max_length=40)
    answers: dict[str, Any]


def valid(answers: dict[str, Any]) -> dict[str, Any]:
    out = {}
    for k, v in answers.items():
        i = items().get(k)
        if i is None:
            raise HTTPException(422, f"Unknown question: {k}")
        if v in (None, "", []):
            continue
        opts = {o[0] for o in i.get("options", [])}
        if i["type"] == "number":
            if isinstance(v, bool) or not isinstance(v, (int, float)) or not i["min"] <= v <= i["max"]:
                raise HTTPException(422, f"{k}: a number from {i['min']} to {i['max']} is expected.")
        elif i["type"] == "multi":
            if not isinstance(v, list) or not set(map(str, v)) <= opts:
                raise HTTPException(422, f"{k}: unknown option.")
        elif v not in opts:
            raise HTTPException(422, f"{k}: unknown option.")
        out[k] = v
    if len(out) < 4:
        raise HTTPException(422, "Please answer at least four questions.")
    return out


@router.post("/audits", status_code=201)
async def create(body: Audit, request: Request) -> dict:
    limiter.check(request, "audit", 60, 3600)
    if body.audited_on > date.today():
        raise HTTPException(422, "The date of the audit lies in the future.")
    a = valid(body.answers)
    s = await db.row("SELECT id FROM streets WHERE ST_DWithin(geom::geography, ST_SetSRID(ST_MakePoint(%s, %s), 4326)::geography, 60) ORDER BY geom <-> ST_SetSRID(ST_MakePoint(%s, %s), 4326) LIMIT 1", (body.lon, body.lat, body.lon, body.lat))
    if not s:
        raise HTTPException(422, "No mapped street within 60 m of this point.")
    if body.school_id and not await db.row("SELECT 1 AS x FROM schools WHERE id = %s", (body.school_id,)):
        raise HTTPException(422, "Unknown school.")
    r = await db.row("INSERT INTO audits (team, audited_on, hour, school_id, street_id, answers, geom) VALUES (%s, %s, %s, %s, %s, %s, ST_SetSRID(ST_MakePoint(%s, %s), 4326)) RETURNING id::text",
                     (body.team, body.audited_on, body.hour, body.school_id, s["id"], json.dumps(a), body.lon, body.lat))
    return {"id": r["id"], "street_id": s["id"], "comparison": await comparison(r["id"])}


async def comparison(id: str) -> list[dict]:
    r = await db.row("""SELECT a.answers, s.walk, s.light, s.speed, s.speed_source, s.crossing_m, s.canopy_pct, s.noise_db, s.shade14_pct, s.class FROM audits a JOIN streets s ON s.id = a.street_id WHERE a.id = %s""", (id,))
    return compare(r["answers"], r)


def compare(a: dict, s: dict) -> list[dict]:
    """Pairs of field answer and map value. verdict: agree, differ or new (the map knew nothing)."""
    out = []

    def add(item: str, field, digital, ok: bool | None):
        out.append({"item": item, "field": field, "digital": digital, "verdict": "new" if ok is None else "agree" if ok else "differ"})

    if "sidewalk" in a:
        known = s["walk"] is not None
        add("sidewalk", a["sidewalk"], None if not known else ("yes" if s["walk"] >= 40 else "no"), None if not known else (a["sidewalk"] != "none") == (s["walk"] >= 40))
    if "crossing" in a and s["crossing_m"] is not None:
        add("crossing", a["crossing"], s["crossing_m"], (a["crossing"] != "none") == (s["crossing_m"] <= 150))
    if "limit" in a and s["speed"]:
        add("limit", a["limit"], s["speed"], None if s["speed_source"] == "legal_default" else abs(a["limit"] - s["speed"]) <= 5)
    if "lamps" in a:
        add("lamps", a["lamps"], None if s["light"] is None else ("yes" if s["light"] >= 50 else "no"), None if s["light"] is None else (a["lamps"] != "none") == (s["light"] >= 50))
    if "db" in a and s["noise_db"] is not None:
        add("db", a["db"], s["noise_db"], abs(a["db"] - s["noise_db"]) <= 6)
    return out


@router.get("/audits/summary")
async def summary(school_id: Annotated[str | None, Query(max_length=40)] = None) -> dict:
    """How often field answers and map data agree. Reported only for five audits or more, so that no single team stands out."""
    q = await db.rows("""SELECT a.answers, s.walk, s.light, s.speed, s.speed_source, s.crossing_m, s.canopy_pct, s.noise_db, s.shade14_pct, s.class FROM audits a JOIN streets s ON s.id = a.street_id
                         WHERE %(s)s::text IS NULL OR a.school_id = %(s)s""", {"s": school_id})
    if len(q) < 5:
        return {"audits": len(q), "items": [], "note": "Shown from five audits."}
    t: dict[str, dict[str, int]] = {}
    for r in q:
        for c in compare(r["answers"], r):
            t.setdefault(c["item"], {"agree": 0, "differ": 0, "new": 0})[c["verdict"]] += 1
    return {"audits": len(q), "items": [{"item": k, **v, "agreement_pct": round(100 * v["agree"] / (v["agree"] + v["differ"])) if v["agree"] + v["differ"] else None} for k, v in t.items()]}

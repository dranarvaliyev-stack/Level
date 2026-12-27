"""Community hazard reports and their moderation."""
from __future__ import annotations

import asyncio
import re
import uuid
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, Request, UploadFile
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field

from .. import db, photos
from ..config import settings
from ..guard import limiter, moderator

router = APIRouter(tags=["reports"])
CATEGORIES = {"sidewalk_broken", "crossing_missing", "cars_on_sidewalk", "dumping", "litter", "air", "playground", "construction", "streetlight", "manhole", "flood", "greenery", "intersection", "noise", "dogs"}
PUBLIC = ("verified", "referred", "resolved")
STATUSES = ("reported", "verifying", *PUBLIC)

COLS = """r.id::text, r.category, r.note, r.status::text, r.street, coalesce(r.district, '') AS district, r.photo, r.confirmations, r.reference,
  to_char(r.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS created, to_char(r.updated_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS updated,
  round(ST_X(r.geom)::numeric, 5)::float AS lon, round(ST_Y(r.geom)::numeric, 5)::float AS lat,
  (SELECT coalesce(json_agg(json_build_object('status', e.status, 'at', to_char(e.at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'), 'note', e.note) ORDER BY e.at, e.id), '[]') FROM report_events e WHERE e.report_id = r.id) AS history"""


def shape(r: dict, staff: bool = False) -> dict:
    out = r | {"photo": f"/{'moderation/' if staff else ''}reports/{r['id']}/photo" if r["photo"] else None}
    if not staff:
        out["history"] = [{"status": h["status"], "at": h["at"]} for h in r["history"]]  # moderators' notes stay internal
    return out


# phone numbers and e-mail addresses have no place in a public note
CONTACT = re.compile(r"[\w.+-]+@[\w-]+\.[\w.]+|(?:\+?\d[\s()-]?){9,}")


@router.get("/reports")
async def list_reports(
    category: str | None = None,
    bbox: Annotated[str | None, Query(pattern=r"^-?[\d.]+,-?[\d.]+,-?[\d.]+,-?[\d.]+$", description="west,south,east,north")] = None,
    limit: Annotated[int, Query(ge=1, le=2000)] = 1000,
) -> dict:
    """Public reports: only those that a moderator has verified."""
    where, args = ["r.status = ANY(%s::report_status[])"], [list(PUBLIC)]
    if category:
        where.append("r.category = %s"); args.append(category)
    if bbox:
        where.append("r.geom && ST_MakeEnvelope(%s, %s, %s, %s, 4326)"); args += [float(v) for v in bbox.split(",")]
    q = await db.rows(f"SELECT {COLS} FROM reports r WHERE {' AND '.join(where)} ORDER BY r.updated_at DESC LIMIT %s", (*args, limit))
    return {"items": [shape(r) for r in q]}


@router.post("/reports", status_code=201)
async def create_report(
    request: Request,
    category: Annotated[str, Form()],
    lon: Annotated[float, Form(ge=48.5, le=51.5)],
    lat: Annotated[float, Form(ge=39, le=41.5)],
    note: Annotated[str, Form(max_length=500)] = "",
    street: Annotated[str, Form(max_length=120)] = "",
    photo: Annotated[UploadFile | None, File()] = None,
) -> dict:
    limiter.check(request, "report", 8, 3600)
    if category not in CATEGORIES:
        raise HTTPException(422, "Unknown category.")
    d = await db.row("SELECT id FROM districts WHERE ST_DWithin(geom::geography, ST_SetSRID(ST_MakePoint(%s, %s), 4326)::geography, 60) ORDER BY geom <-> ST_SetSRID(ST_MakePoint(%s, %s), 4326) LIMIT 1", (lon, lat, lon, lat))
    if not d:
        raise HTTPException(422, "This point is outside the 12 districts of Baku.")
    stored = None
    if photo is not None:
        data = await photo.read(photos.MAX_BYTES + 1)
        try:
            jpg, _ = await asyncio.to_thread(photos.clean, data)
        except photos.PhotoError as e:
            raise HTTPException(422, str(e)) from e
        stored = photos.store(jpg)
    p = await db.open_pool()
    async with p.connection() as c:
        r = await (await c.execute("INSERT INTO reports (category, note, street, district, photo, geom) VALUES (%s, %s, %s, %s, %s, ST_SetSRID(ST_MakePoint(%s, %s), 4326)) RETURNING id",
                                   (category, CONTACT.sub("[removed]", note).strip(), street.strip(), d["id"], stored, lon, lat))).fetchone()
        await c.execute("INSERT INTO report_events (report_id, status) VALUES (%s, 'reported')", (r["id"],))
    out = await db.row(f"SELECT {COLS} FROM reports r WHERE r.id = %s", (r["id"],))
    return shape(out) | {"photo": None}  # not public yet, so there is no address for it


@router.get("/reports/stats")
async def stats() -> dict:
    s = {r["status"]: r["n"] for r in await db.rows("SELECT status::text, count(*)::int AS n FROM reports GROUP BY 1")}
    c = await db.rows("SELECT category, count(*)::int AS n, count(*) FILTER (WHERE status = 'resolved')::int AS resolved FROM reports WHERE status = ANY(%s::report_status[]) GROUP BY 1 ORDER BY 2 DESC", (list(PUBLIC),))
    d = await db.rows("SELECT district, count(*)::int AS n FROM reports WHERE status = ANY(%s::report_status[]) GROUP BY 1 ORDER BY 2 DESC", (list(PUBLIC),))
    m = await db.row("SELECT percentile_cont(0.5) WITHIN GROUP (ORDER BY extract(epoch FROM updated_at - created_at) / 86400) AS days FROM reports WHERE status = 'resolved'")
    return {"by_status": {k: s.get(k, 0) for k in STATUSES}, "by_category": c, "by_district": d, "median_days_to_resolve": m["days"]}


def _uuid(v: str) -> str:
    try:
        return str(uuid.UUID(v))
    except ValueError as e:
        raise HTTPException(404, "No such report.") from e


async def _photo(id: str, public: bool) -> FileResponse:
    r = await db.row("SELECT photo, status::text FROM reports WHERE id = %s", (_uuid(id),))
    if not r or not r["photo"] or (public and r["status"] not in PUBLIC):
        raise HTTPException(404, "No photo.")
    f = settings().photo_dir / r["photo"]
    if not f.is_file():
        raise HTTPException(404, "No photo.")
    return FileResponse(f, media_type="image/jpeg", headers={"Cache-Control": "public, max-age=3600" if public else "no-store", "X-Content-Type-Options": "nosniff"})


@router.get("/reports/{id}/photo")
async def public_photo(id: str) -> FileResponse:
    return await _photo(id, True)


@router.post("/reports/{id}/confirm")
async def confirm(id: str, request: Request) -> dict:
    limiter.check(request, "confirm", 1, 86400, key=_uuid(id))
    limiter.check(request, "confirm-any", 40, 86400)
    r = await db.row("UPDATE reports SET confirmations = confirmations + 1 WHERE id = %s AND status = ANY(%s::report_status[]) RETURNING confirmations", (_uuid(id), ["verified", "referred"]))
    if not r:
        raise HTTPException(404, "No open report with this number.")
    return r


# ------------------------------------------------------------------------------------- moderation
class Change(BaseModel):
    status: Literal["reported", "verifying", "verified", "referred", "resolved"]
    note: str | None = Field(None, max_length=300)
    reference: str | None = Field(None, max_length=120)


@router.get("/moderation/reports")
async def queue(who: Annotated[str, Depends(moderator)]) -> dict:
    q = await db.rows(f"SELECT {COLS} FROM reports r ORDER BY (r.status IN ('reported', 'verifying')) DESC, r.created_at DESC LIMIT 500")
    return {"moderator": who, "items": [shape(r, True) for r in q]}


@router.patch("/moderation/reports/{id}")
async def change(id: str, body: Change, who: Annotated[str, Depends(moderator)]) -> dict:
    if body.status == "referred" and not (body.reference or "").strip():
        raise HTTPException(422, "Add the reference of the submission: a report counts as referred only once it has really been sent.")
    p = await db.open_pool()
    async with p.connection() as c:
        r = await (await c.execute("UPDATE reports SET status = %s, reference = coalesce(%s, reference), updated_at = now() WHERE id = %s RETURNING id", (body.status, (body.reference or "").strip() or None, _uuid(id)))).fetchone()
        if not r:
            raise HTTPException(404, "No such report.")
        await c.execute("INSERT INTO report_events (report_id, status, note, actor) VALUES (%s, %s, %s, %s)", (r["id"], body.status, body.note, who))
    return shape(await db.row(f"SELECT {COLS} FROM reports r WHERE r.id = %s", (r["id"],)), True)


@router.delete("/moderation/reports/{id}", status_code=204)
async def remove(id: str, who: Annotated[str, Depends(moderator)]) -> None:
    """For spam, or a report that shows or names a person. The photo goes too."""
    r = await db.row("DELETE FROM reports WHERE id = %s RETURNING photo", (_uuid(id),))
    if not r:
        raise HTTPException(404, "No such report.")
    if r["photo"]:
        (settings().photo_dir / r["photo"]).unlink(missing_ok=True)


@router.get("/moderation/reports/{id}/photo")
async def staff_photo(id: str, who: Annotated[str, Depends(moderator)]) -> FileResponse:
    return await _photo(id, False)

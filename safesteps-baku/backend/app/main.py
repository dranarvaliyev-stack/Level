"""SafeSteps Baku API. Interactive documentation at /docs."""
from __future__ import annotations

import logging
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware

from . import db
from .config import settings
from .routers import assistant, audits, live, reports, spatial

logging.basicConfig(level=logging.INFO, format="%(levelname)s %(name)s %(message)s")


@asynccontextmanager
async def life(_: FastAPI):
    done = await db.migrate()
    if done:
        logging.getLogger("safesteps").info("migrations applied: %s", ", ".join(done))
    yield
    await db.close_pool()


app = FastAPI(title="SafeSteps Baku API", version="1.0.0", lifespan=life, description="Reports, field audits and spatial queries for the Child Environmental Safety Index. Street data © OpenStreetMap contributors, ODbL.")
app.add_middleware(CORSMiddleware, allow_origins=settings().origins, allow_methods=["GET", "POST", "PATCH", "DELETE"], allow_headers=["Authorization", "Content-Type"], max_age=600)


@app.middleware("http")
async def headers(request: Request, call_next):
    r = await call_next(request)
    r.headers.setdefault("X-Content-Type-Options", "nosniff")
    r.headers.setdefault("Referrer-Policy", "no-referrer")
    return r


@app.get("/health", tags=["service"])
async def health() -> dict:
    n = await db.row("SELECT (SELECT count(*) FROM streets)::int AS streets, (SELECT count(*) FROM schools)::int AS schools")
    return {"ok": True, **n, "assistant": bool(settings().anthropic_api_key), "openaq": bool(settings().openaq_api_key)}


for r in (reports.router, spatial.router, audits.router, live.router, assistant.router):
    app.include_router(r)

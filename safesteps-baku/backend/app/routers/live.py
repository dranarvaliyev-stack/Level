"""Current air and weather for the whole city, cached so that public services are asked at most every 15 minutes."""
from __future__ import annotations

import asyncio
import time

import httpx
from fastapi import APIRouter

from ..config import settings

router = APIRouter(tags=["live"])
_cache: tuple[float, dict] | None = None
_lock = asyncio.Lock()


@router.get("/live")
async def live() -> dict:
    global _cache
    async with _lock:
        if _cache and time.monotonic() - _cache[0] < 900:
            return _cache[1]
        at = {"latitude": 40.40, "longitude": 49.87, "timezone": "Asia/Baku"}
        async with httpx.AsyncClient(timeout=10, headers={"User-Agent": "safesteps-api/1.0"}) as c:
            async def ask(url: str, params: dict, headers: dict | None = None):
                try:
                    r = await c.get(url, params=params, headers=headers); r.raise_for_status(); return r.json()
                except (httpx.HTTPError, ValueError):
                    return None
            w, a, m = await asyncio.gather(
                ask("https://api.open-meteo.com/v1/forecast", at | {"current": "temperature_2m,apparent_temperature,uv_index"}),
                ask("https://air-quality-api.open-meteo.com/v1/air-quality", at | {"current": "pm2_5,pm10,nitrogen_dioxide,ozone,dust"}),
                ask("https://api.openaq.org/v3/locations/353013/latest", {}, {"X-API-Key": settings().openaq_api_key}) if settings().openaq_api_key else asyncio.sleep(0, None),
            )
        mon = next(iter((m or {}).get("results", [])), None)
        out = {
            "weather": (w or {}).get("current"),
            "background": {"values": (a or {}).get("current"), "evidence": "modelled", "resolution_km": 45, "source": "CAMS through Open-Meteo", "note": "Regional background. At the monitor in central Baku it reads about half of what is measured."},
            "monitor": {"pm25": mon["value"], "at": mon["datetime"]["local"], "evidence": "measured", "source": "US Embassy monitor through OpenAQ"} if mon else None,
        }
        if w or a or mon:
            _cache = (time.monotonic(), out)
        return out

"""Paths, study area and grids shared by every pipeline step."""
from __future__ import annotations

import json
import os
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
PIPELINE = ROOT / "pipeline"
DATA = Path(os.environ.get("SAFESTEPS_DATA", PIPELINE / "data"))
RAW = DATA / "raw"
WORK = DATA / "work"
SHARED = ROOT / "shared"
WEB_DATA = ROOT / "web" / "public" / "data"

for _p in (RAW, WORK, WEB_DATA):
    _p.mkdir(parents=True, exist_ok=True)

# Working projection: UTM zone 39N, metres. Baku sits at about 49.9 E.
CRS = "EPSG:32639"

# Mainland and Pirallahi extent of the 12 districts, WGS84 (west, south, east, north).
# The Oil Rocks and other offshore platforms are left out: no children live or study there.
BBOX_WGS84 = (49.20, 39.78, 50.42, 40.62)

# 10 m analysis grid (UTM 39N): left, bottom, right, top
GRID_BOUNDS = (346_000, 4_404_000, 451_000, 4_497_000)
GRID_RES = 10
GRID_W = (GRID_BOUNDS[2] - GRID_BOUNDS[0]) // GRID_RES
GRID_H = (GRID_BOUNDS[3] - GRID_BOUNDS[1]) // GRID_RES

# OSM relation ids of the 12 administrative districts (rayons) of Baku.
DISTRICTS = [
    {"id": "yasamal", "osm": 11826939, "en": "Yasamal", "az": "Yasamal"},
    {"id": "nasimi", "osm": 11826962, "en": "Nasimi", "az": "Nəsimi"},
    {"id": "sabail", "osm": 11826940, "en": "Sabail", "az": "Səbail"},
    {"id": "narimanov", "osm": 11827003, "en": "Narimanov", "az": "Nərimanov"},
    {"id": "nizami", "osm": 11827201, "en": "Nizami", "az": "Nizami"},
    {"id": "khatai", "osm": 11827202, "en": "Khatai", "az": "Xətai"},
    {"id": "binagadi", "osm": 11825936, "en": "Binagadi", "az": "Binəqədi"},
    {"id": "sabunchu", "osm": 11827203, "en": "Sabunchu", "az": "Sabunçu"},
    {"id": "surakhani", "osm": 11827250, "en": "Surakhani", "az": "Suraxanı"},
    {"id": "khazar", "osm": 11827332, "en": "Khazar", "az": "Xəzər"},
    {"id": "garadagh", "osm": 11825937, "en": "Garadagh", "az": "Qaradağ"},
    {"id": "pirallahi", "osm": 11827333, "en": "Pirallahi", "az": "Pirallahı"},
]


def load_shared(name: str) -> dict:
    """Read a method file (weights, thresholds) that backend and web also read."""
    return json.loads((SHARED / name).read_text(encoding="utf-8"))

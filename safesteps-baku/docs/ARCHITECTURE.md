# Architecture

```
 open data                     pipeline (Python)                web (Next.js, static)             api (FastAPI, optional)
 ───────────                   ─────────────────                ─────────────────────             ───────────────────────
 OpenStreetMap  ─┐             fetch → boundaries               MapLibre GL map                   PostgreSQL + PostGIS
 Sentinel-2      │             → imagery → thermal              engine worker:                    hazard reports, moderation
 Landsat 8/9     ├───────────▶ → streets → places   ──────────▶   routes, index, what-if  ◀─────▶ field audits
 CHMv2 canopy    │             → rasters → indicators  files    assistant tools                   spatial queries, exports
 SatPM2.5        │             → analysis → cooling             reports, audits (IndexedDB)       photo privacy
 WorldPop …     ─┘             → tiles → export                 PDF, CSV, GeoJSON                 gateway to Claude
                                        ▲                              ▲                                 ▲
                                        └────────────── shared/*.json ─┴─────────────────────────────────┘
                                          weights, routing, simulator, audit, assistant, datasets, references
```

The site is a folder of static files. It works in full without the API: routes, scores, simulations,
charts, PDFs and the assistant's answers are calculated in the browser. The API adds what needs a
shared place or a secret: hazard reports that others can see, moderation, shared audits, and Claude.

## One definition, three readers

`shared/` holds every rule and text that more than one part needs. The pipeline scores 170,149 street
blocks in Python with `cesi.json`, the browser scores what-if changes in TypeScript with the same file,
and a test compares the two on 300 blocks. The assistant's instructions and tools (`guardian.json`), the
audit questions (`audit.json`) and the dataset list (`datasets.json`) work the same way.

## Decisions

**A router of our own instead of Valhalla or GraphHopper.** The costs change from block to block (score,
exhaust, shade by the hour, crossings by age), and a child's way to school should not be sent to a server.
The street network is a 5.5 MB binary file (`SSB1`: a JSON header, then plain arrays). A* runs in a web
worker with the side of the road as part of the state, so that crossing a road costs what the crossing
there deserves. Four routes take about 50 ms. A test compares 120 distances with SciPy's Dijkstra.

**MapLibre GL and PMTiles instead of Mapbox or Google Maps.** No key, no bill, no terms that forbid
combining layers. Tiles are single files read with HTTP range requests, so any static host will do. If a
host ignores ranges, `src/map/pm.ts` reads the file whole.

**No deck.gl.** MapLibre draws all fourteen layers itself. The street scene in "Reimagine Baku" is a three.js
custom layer in the same WebGL context, so buildings hide trees correctly and one camera moves both.

**Charts are hand-written SVG** (`src/ui/charts.tsx`). They need a few forms only, share the map's colours,
work with a keyboard, and every one opens as a table and a CSV file.

**The assistant has tools, not knowledge.** Twelve tools read the site's data in the browser and return
figures, a map highlight, a chart and the kind of evidence. Three things can turn a question into tool calls:
Claude through the API, Claude through the page when it is opened as an artifact on claude.ai, or a small
parser for English and Azerbaijani when neither is there. The evidence label comes from the tool in all three
cases, so it does not depend on who wrote the sentence. On the API the Messages endpoint is used rather than
hosted agent sessions, because sessions keep the conversation on the provider's side.

**Photos are cleaned twice.** The browser finds faces, people and cars with two small ONNX models, covers them
and re-encodes the picture, which drops its metadata. The API does it again with its own models, because a
server cannot trust that the first step happened. Nothing is public before a moderator has looked.

## Folders

| Path | What is there |
|---|---|
| `shared/` | Weights, routing costs, simulator assumptions, audit questions, assistant, datasets, references |
| `pipeline/safesteps_pipeline/` | One module per step, `python -m safesteps_pipeline --list` |
| `web/src/engine/` | Network file, router, index, simulator, worker |
| `web/src/map/` | Style, layers and legends, year slider, 3D street scene |
| `web/src/views/` | The nine sections |
| `web/src/assistant/` | Tools, parser, model gateway, panel |
| `web/src/ui/` | Panels, charts, controls, icons |
| `web/public/data/` | Output of the pipeline |
| `web/e2e/`, `web/tests/` | Browser tests and unit tests |
| `backend/app/` | API, `backend/migrations/` schema, `backend/scripts/load_data.py` fills the tables |

## Database

`districts`, `schools`, `streets` (one row per block with its scores), `green_spaces`, `crossings` and `datasets`
are reference tables filled from the web data. `reports`, `report_events` and `audits` belong to people and
survive a data update: an audit finds its street again by place. Geometry is WGS 84 with GiST indexes.

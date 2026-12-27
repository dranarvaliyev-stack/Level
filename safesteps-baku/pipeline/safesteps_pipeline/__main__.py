"""Run the whole pipeline, or a part of it.

    python -m safesteps_pipeline              # everything, in order
    python -m safesteps_pipeline --list       # what the steps are
    python -m safesteps_pipeline --from streets
    python -m safesteps_pipeline --only analysis export

Every step is its own process, so that its memory is free again before the next one starts.
"""
from __future__ import annotations

import argparse
import shutil
import subprocess
import sys
import time

STEPS: list[tuple[str, list[str], str]] = [
    ("osm", ["fetch", "osm"], "OpenStreetMap extract, pinned by checksum"),
    ("boundaries", ["boundaries"], "The twelve districts, cut to the coast"),
    ("fetch", ["fetch", "canopy", "buildings", "population", "worldcover", "monitor", "pm25", "cams", "climate", "terrain"], "All other sources (about 340 MB)"),
    ("basemap", ["fetch", "basemap"], "Background map tiles (needs the pmtiles command)"),
    ("imagery", ["imagery"], "Sentinel-2 summer mosaics, 2016 to 2026 (3 GB on disk)"),
    ("thermal", ["thermal"], "Landsat surface temperature, two periods"),
    ("streets", ["streets"], "Walkable street network, block by block"),
    ("places", ["places"], "Schools, parks, stops, building sites"),
    ("rasters", ["rasters"], "Vegetation, canopy, traffic, noise and shade grids"),
    ("indicators", ["indicators"], "Eight indicators and the index for every block"),
    ("analysis", ["analysis"], "Schools, districts, priority sites, park access"),
    ("cooling", ["cooling"], "How tree canopy and surface heat go together in Baku"),
    ("tiles", ["tiles"], "Raster tiles for the map (needs about 4 GB of memory)"),
    ("export", ["export"], "Vector tiles, JSON and the street network (needs tippecanoe)"),
]
TOOLS = {"export": ("tippecanoe", "https://github.com/felt/tippecanoe"), "basemap": ("pmtiles", "https://github.com/protomaps/go-pmtiles")}


def main() -> int:
    p = argparse.ArgumentParser(prog="safesteps_pipeline", description="Build the data of SafeSteps Baku from its sources.")
    p.add_argument("--list", action="store_true", help="show the steps and stop")
    p.add_argument("--from", dest="start", metavar="STEP", choices=[s[0] for s in STEPS], help="start at this step")
    p.add_argument("--only", nargs="+", metavar="STEP", choices=[s[0] for s in STEPS], help="run just these steps")
    a = p.parse_args()
    if a.list:
        for name, _, what in STEPS:
            print(f"{name:11s} {what}")
        return 0
    names = [s[0] for s in STEPS]
    run = [s for s in STEPS if (s[0] in a.only if a.only else names.index(s[0]) >= names.index(a.start or names[0]))]
    missing = [f"{t[0]} ({t[1]})" for s in run if (t := TOOLS.get(s[0])) and not shutil.which(t[0])]
    if missing:
        print("Please install first:", ", ".join(missing), file=sys.stderr)
        return 2
    t0 = time.time()
    for i, (name, cmd, what) in enumerate(run, 1):
        print(f"\n[{i}/{len(run)}] {name}: {what}", flush=True)
        t = time.time()
        r = subprocess.run([sys.executable, "-W", "ignore::RuntimeWarning", "-m", f"safesteps_pipeline.{cmd[0]}", *cmd[1:]])
        if r.returncode:
            print(f"\nStopped: {name} failed. Run it again with --from {name}.", file=sys.stderr)
            return r.returncode
        print(f"{name}: {time.time() - t:.0f} s", flush=True)
    print(f"\nDone in {(time.time() - t0) / 60:.0f} minutes. The web app reads web/public/data.")
    return 0


if __name__ == "__main__":
    sys.exit(main())

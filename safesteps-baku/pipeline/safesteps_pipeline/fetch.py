"""Download every raw input. Each source is open data; licences are in docs/DATA_SOURCES.md."""
from __future__ import annotations

import csv
import gzip
import io
import json
import subprocess
from concurrent.futures import ThreadPoolExecutor
from datetime import date, timedelta

import numpy as np

from .config import BBOX_WGS84, RAW, WEB_DATA
from .net import download, get

OSM_SNAPSHOT = {
    # Unchanged Geofabrik extract, pinned so that results can be reproduced.
    "url": "https://huggingface.co/datasets/NoeFlandre/osm-geofabrik-raw-pbf-extracts/resolve/main/azerbaijan-latest.osm.pbf",
    "sha256": "22f173b99cf453e4b6d19f5586e7e63449b7cb703402096e3e2badef51e2fb22",
    "date": "2026-07-03",
}
OSM_LATEST = "https://download.geofabrik.de/asia/azerbaijan-latest.osm.pbf"

OPENAQ_BAKU = 353013  # "Baku", US Embassy reference monitor (MetOne BAM 1020), PM2.5


def osm(latest: bool = False) -> None:
    dest = RAW / "osm" / "azerbaijan.osm.pbf"
    if latest:
        dest.unlink(missing_ok=True)
        download(OSM_LATEST, dest)
    else:
        download(OSM_SNAPSHOT["url"], dest, sha256=OSM_SNAPSHOT["sha256"])


def population() -> None:
    base = "https://data.worldpop.org/GIS/AgeSex_structures/Global_2015_2030/R2025A/2026/AZE/v1/100m/constrained_U18"
    download(f"{base}/aze_T_Under_18_2026_CN_100m_R2025A_v1.tif", RAW / "worldpop" / "aze_T_u18_2026.tif")


def worldcover() -> None:
    download(
        "https://esa-worldcover.s3.eu-central-1.amazonaws.com/v200/2021/map/ESA_WorldCover_10m_2021_v200_N39E048_Map.tif",
        RAW / "worldcover" / "N39E048.tif",
    )


def monitor() -> None:
    """Hourly PM2.5 from the US Embassy monitor, through the OpenAQ archive on S3."""
    out = RAW / "openaq" / "baku_pm25_hourly.csv"
    if out.exists():
        return
    out.parent.mkdir(parents=True, exist_ok=True)
    days = [date(2022, 4, 1) + timedelta(d) for d in range((date(2026, 12, 26) - date(2022, 4, 1)).days)]
    base = f"https://openaq-data-archive.s3.amazonaws.com/records/csv.gz/locationid={OPENAQ_BAKU}"

    # list first, so that days without data cost nothing
    import re

    keys: list[str] = []
    for y in range(2022, 2027):
        token = None
        while True:
            u = f"https://openaq-data-archive.s3.amazonaws.com/?list-type=2&max-keys=1000&prefix=records/csv.gz/locationid={OPENAQ_BAKU}/year={y}/"
            if token:
                u += "&continuation-token=" + requests_quote(token)
            x = get(u).text
            keys += re.findall(r"<Key>([^<]+)</Key>", x)
            m = re.search(r"<NextContinuationToken>([^<]+)<", x)
            if not m:
                break
            token = m.group(1)
    del days, base

    def one(key: str) -> list[list[str]]:
        raw = gzip.decompress(get(f"https://openaq-data-archive.s3.amazonaws.com/{key}", timeout=30).content).decode()
        return [r for r in csv.reader(io.StringIO(raw)) if r and r[0] != "location_id"]

    with ThreadPoolExecutor(12) as ex:
        rows = [r for day in ex.map(one, sorted(keys)) for r in day]
    rows.sort(key=lambda r: r[3])
    with out.open("w", newline="") as f:
        w = csv.writer(f)
        w.writerow(["datetime", "lat", "lon", "parameter", "units", "value"])
        w.writerows([[r[3], r[4], r[5], r[6], r[7], r[8]] for r in rows])
    print(f"monitor: {len(keys)} days, {len(rows)} rows")


def requests_quote(s: str) -> str:
    from urllib.parse import quote

    return quote(s, safe="")


def pm25_grid(first: int = 2010, last: int = 2022) -> None:
    """Annual mean surface PM2.5, 0.01 degree, ACAG V6.GL.02.02 (Shen et al. 2024)."""
    import h5py

    out = RAW / "pm25" / "acag_baku.npz"
    if out.exists():
        return
    out.parent.mkdir(parents=True, exist_ok=True)
    w, s, e, n = BBOX_WGS84
    base = "https://s3.us-west-2.amazonaws.com/v6.pm25.global/V6.02.02/GL/Annual"

    def one(year: int):
        url = f"{base}/V6GL02.02.CNNPM25.Global.{year}01-{year}12.nc"
        with h5py.File(_RangeFile(url), "r") as f:
            lat, lon = f["lat"][:], f["lon"][:]
            iy = np.where((lat >= s - 0.03) & (lat <= n + 0.03))[0]
            ix = np.where((lon >= w - 0.03) & (lon <= e + 0.03))[0]
            var = f["PM25"]
            sub = var[iy.min() : iy.max() + 1, ix.min() : ix.max() + 1]
            return year, lat[iy], lon[ix], np.asarray(sub, dtype="float32")

    with ThreadPoolExecutor(5) as ex:
        res = sorted(ex.map(one, range(first, last + 1)), key=lambda r: r[0])
    np.savez_compressed(
        out, years=np.array([r[0] for r in res]), lat=res[0][1], lon=res[0][2], pm25=np.stack([r[3] for r in res])
    )
    print("pm25 grid", np.stack([r[3] for r in res]).shape)


class _RangeFile(io.RawIOBase):
    """Read-only file over HTTP range requests, enough for h5py."""

    def __init__(self, url: str, block: int = 1 << 20):
        r = get(url, headers={"Range": "bytes=0-0"})
        self.size = int(r.headers["Content-Range"].split("/")[1])
        self.url, self.block, self.pos, self.cache = url, block, 0, {}

    def readable(self):
        return True

    def seekable(self):
        return True

    def tell(self):
        return self.pos

    def seek(self, off, whence=0):
        self.pos = {0: off, 1: self.pos + off, 2: self.size + off}[whence]
        return self.pos

    def _get(self, i: int) -> bytes:
        if i not in self.cache:
            a, b = i * self.block, min(self.size, (i + 1) * self.block) - 1
            self.cache[i] = get(self.url, headers={"Range": f"bytes={a}-{b}"}).content
        return self.cache[i]

    def readinto(self, buf):
        n = min(len(buf), self.size - self.pos)
        if n <= 0:
            return 0
        out = bytearray()
        while len(out) < n:
            i, o = divmod(self.pos + len(out), self.block)
            out += self._get(i)[o : o + n - len(out)]
        buf[:n] = out
        self.pos += n
        return n


def cams() -> None:
    """CAMS global background (about 45 km cells) through Open-Meteo. City-wide context only."""
    out = RAW / "cams" / "baku_hourly.json"
    if out.exists():
        return
    out.parent.mkdir(parents=True, exist_ok=True)
    r = get(
        "https://air-quality-api.open-meteo.com/v1/air-quality",
        params={
            "latitude": 40.40, "longitude": 49.87, "timezone": "Asia/Baku",
            "start_date": "2023-01-01", "end_date": "2026-12-20",
            "hourly": "pm2_5,pm10,nitrogen_dioxide,ozone,dust",
        },
        timeout=120,
    )
    out.write_bytes(r.content)


def climate() -> None:
    """ERA5 daily weather for Baku through Open-Meteo, for heat-day statistics."""
    out = RAW / "era5" / "baku_daily.json"
    if out.exists():
        return
    out.parent.mkdir(parents=True, exist_ok=True)
    r = get(
        "https://archive-api.open-meteo.com/v1/archive",
        params={
            "latitude": 40.40, "longitude": 49.87, "timezone": "Asia/Baku",
            "start_date": "1996-01-01", "end_date": "2026-12-15",
            "daily": "temperature_2m_max,temperature_2m_mean,apparent_temperature_max,precipitation_sum,wind_speed_10m_max",
            # one model for the whole period: the default mixes models from 2017 and creates a false jump
            "models": "era5_land",
        },
        timeout=120,
    )
    out.write_bytes(r.content)


def terrain() -> None:
    """NASADEM 30 m elevation, cropped by the Planetary Computer data API."""
    import rasterio
    from rasterio.merge import merge

    out = RAW / "dem" / "nasadem_baku.tif"
    if out.exists():
        return
    out.parent.mkdir(parents=True, exist_ok=True)
    parts = []
    w, s, e, n = BBOX_WGS84
    for item, (a, b, c, d) in {
        "NASADEM_HGT_n39e049": (w, s, 50.0, 40.0),
        "NASADEM_HGT_n40e049": (w, 40.0, 50.0, n),
        "NASADEM_HGT_n40e050": (50.0, 40.0, e, n),
    }.items():
        px, py = round((c - a) * 3600), round((d - b) * 3600)
        url = (
            f"https://planetarycomputer.microsoft.com/api/data/v1/item/bbox/{a},{b},{c},{d}/{px}x{py}.tif"
            f"?collection=nasadem&item={item}&assets=elevation&return_mask=false"
        )
        try:
            p = RAW / "dem" / f"{item}.tif"
            p.write_bytes(get(url, timeout=90).content)
            parts.append(rasterio.open(p))
        except Exception as ex:  # a tile that is only sea does not exist
            print("terrain", item, ex)
    arr, tr = merge(parts)
    prof = parts[0].profile | {"height": arr.shape[1], "width": arr.shape[2], "transform": tr, "driver": "GTiff", "compress": "deflate"}
    with rasterio.open(out, "w", **prof) as dst:
        dst.write(arr)


def canopy() -> None:
    """Meta/WRI CHMv2 canopy height at about 1.2 m (CC BY 4.0), the zoom-10 tiles that touch Baku."""
    import geopandas as gpd
    import mercantile

    from .config import WORK

    d = gpd.read_file(WORK / "districts.gpkg").to_crs(4326).geometry.union_all()
    base = "https://dataforgood-fb-data.s3.amazonaws.com/forests/v2/global/dinov3_global_chm_v2_ml3"

    def one(t):
        from shapely.geometry import box

        if not d.intersects(box(*mercantile.bounds(t))):
            return None
        q = mercantile.quadkey(t)
        try:
            download(f"{base}/chm/{q}.tif", RAW / "canopy" / f"{q}.tif")
            return q
        except Exception as ex:
            print("canopy", q, str(ex)[:80])

    with ThreadPoolExecutor(6) as ex:
        got = [q for q in ex.map(one, mercantile.tiles(*BBOX_WGS84, zooms=10)) if q]
    print("canopy tiles", got)


def buildings(release: str = "2026-12-16.0") -> None:
    """Building footprints with heights: Overture Maps (OSM plus Microsoft machine-detected footprints)."""
    import re

    import pyarrow as pa
    import pyarrow.compute as pc
    import pyarrow.parquet as pq

    out = RAW / "overture" / "buildings_baku.parquet"
    if out.exists():
        return
    out.parent.mkdir(parents=True, exist_ok=True)
    host = "https://s3.us-west-2.amazonaws.com/overturemaps-us-west-2"
    prefix = f"release/{release}/theme=buildings/type=building/"
    keys, token = [], None
    while True:
        x = get(f"{host}?list-type=2&prefix={prefix}&max-keys=1000" + (f"&continuation-token={requests_quote(token)}" if token else "")).text
        keys += re.findall(r"<Key>([^<]+\.parquet)</Key>", x)
        m = re.search(r"<NextContinuationToken>([^<]+)<", x)
        if not m:
            break
        token = m.group(1)
    w, s, e, n = BBOX_WGS84
    cols = ["id", "geometry", "bbox", "height", "num_floors", "subtype", "class", "sources", "is_underground"]

    def one(key: str):
        f = pq.ParquetFile(io.BufferedReader(_RangeFile(f"{host}/{key}", block=1 << 19), 1 << 19))
        md = f.metadata
        names = [md.row_group(0).column(i).path_in_schema for i in range(md.num_columns)]
        ix = {k: names.index(f"bbox.{k}") for k in ("xmin", "xmax", "ymin", "ymax")}
        hit = []
        for g in range(md.num_row_groups):
            st = {k: md.row_group(g).column(i).statistics for k, i in ix.items()}
            if st["xmin"].min <= e and st["xmax"].max >= w and st["ymin"].min <= n and st["ymax"].max >= s:
                hit.append(g)
        if not hit:
            return None
        t = f.read_row_groups(hit, columns=cols)
        b = t["bbox"].combine_chunks()
        m = pc.and_(pc.and_(pc.less_equal(b.field("xmin"), e), pc.greater_equal(b.field("xmax"), w)),
                    pc.and_(pc.less_equal(b.field("ymin"), n), pc.greater_equal(b.field("ymax"), s)))
        t = t.filter(m)
        return t if t.num_rows else None

    with ThreadPoolExecutor(12) as ex:
        parts = [t for t in ex.map(one, keys) if t is not None]
    tab = pa.concat_tables(parts)
    pq.write_table(tab, out)
    print("overture buildings", tab.num_rows, "from", len(parts), "files of", len(keys))


def basemap(build: str = "20261225") -> None:
    """Cut the background map of Greater Baku out of a daily Protomaps build. Old builds are deleted after some days: pass a newer date then."""
    out = WEB_DATA / "basemap.pmtiles"
    w, s, e, n = 49.2, 39.78, 50.45, 40.65
    subprocess.run(["pmtiles", "extract", f"https://build.protomaps.com/{build}.pmtiles", str(out), f"--bbox={w},{s},{e},{n}", "--maxzoom=15"], check=True)


STEPS = {
    "osm": osm, "canopy": canopy, "buildings": buildings, "population": population, "worldcover": worldcover, "monitor": monitor,
    "pm25": pm25_grid, "cams": cams, "climate": climate, "terrain": terrain, "basemap": basemap,
}


def run(names: list[str] | None = None) -> None:
    for n in names or [k for k in STEPS if k != "basemap"]:
        print(f"fetch {n}", flush=True)
        STEPS[n]()


if __name__ == "__main__":
    import sys

    run(sys.argv[1:] or None)

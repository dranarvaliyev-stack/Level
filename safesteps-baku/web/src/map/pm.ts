import { PMTiles, Protocol, type RangeResponse, type Source } from "pmtiles";
import { addProtocol, setWorkerUrl } from "maplibre-gl";
import { absolute, EMBED } from "@/lib/base";
import { readAll, readRange } from "@/lib/parts";

/**
 * Tile archives are read with byte ranges. Some hosts ignore ranges and send the whole file:
 * then the file is kept in memory and cut here, so the map still works.
 */
class AnyHostSource implements Source {
  private whole: Promise<ArrayBuffer> | null = null;
  constructor(private url: string) {}
  getKey() { return this.url; }
  async getBytes(offset: number, length: number, signal?: AbortSignal): Promise<RangeResponse> {
    if (EMBED) return { data: await readRange(this.url, offset, length) };
    if (!this.whole) {
      const r = await fetch(this.url, { signal, headers: { Range: `bytes=${offset}-${offset + length - 1}` } });
      if (r.status === 206) return { data: await r.arrayBuffer(), etag: undefined, cacheControl: r.headers.get("Cache-Control") ?? undefined, expires: undefined };
      if (!r.ok) throw new Error(`${this.url}: ${r.status}`);
      this.whole ??= r.arrayBuffer();
    }
    const b = await this.whole;
    return { data: b.slice(offset, offset + length) };
  }
}
const ARCHIVES = ["basemap", "streets", "cells", "buildings", ...["terrain", "pm25", "traffic", "noise", "lst", "vegetation", "vegchange", "shade08", "shade14", "shade17", "canopy", "s2_2016", "s2_2018", "s2_2020", "s2_2022", "s2_2024", "s2_2026"].map((r) => `raster/${r}`)];

const open = new Map<string, PMTiles>();
/** The archive `data/<name>.pmtiles`, opened once and shared by the map and the 3D scene. */
export function archive(name: string): PMTiles {
  let a = open.get(name);
  if (!a) open.set(name, (a = new PMTiles(new AnyHostSource(absolute(`data/${name}.pmtiles`)))));
  return a;
}

let done = false;
export function setupTiles() {
  if (done) return;
  done = true;
  setWorkerUrl(absolute("map/gl/maplibre-gl-worker.mjs"));
  const p = new Protocol({ metadata: false });
  for (const a of ARCHIVES) p.add(archive(a));
  addProtocol("pmtiles", p.tile);
  if (EMBED) addProtocol("parts", async (r) => ({ data: await readAll(r.url.slice("parts://".length)) }));
}

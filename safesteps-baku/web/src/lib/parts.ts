/**
 * Binary files cut into numbered JSON parts. A normal web server sends the map archives as they are, by byte
 * range. Some hosts serve only common web types and always send whole files: for them the embedded build cuts
 * each archive into parts (see vite.embed.config.ts), and this module loads only the parts a view needs.
 */
export const PACKED = /\.(pmtiles|pbf|onnx|gz)$/;
/** Archives that the first view reads are cut finer, so that it appears sooner. */
export const partSize = (path: string) => (/(basemap|streets|cells|buildings|terrain)\.pmtiles$/.test(path) ? 512 : 2048) * 1024;

const kept = new Map<string, Promise<{ size: number; bytes: Uint8Array }>>(), KEEP = 40;

function part(url: string, i: number) {
  const key = `${url}.${i}.json`;
  let p = kept.get(key);
  if (p) kept.delete(key); // used again: move it to the end of the queue
  else {
    p = fetch(key).then(async (r) => {
      if (!r.ok) throw new Error(`${key}: ${r.status}`);
      const { size, data } = (await r.json()) as { size: number; data: string }, s = atob(data), bytes = new Uint8Array(s.length);
      for (let k = 0; k < s.length; k++) bytes[k] = s.charCodeAt(k);
      return { size, bytes };
    });
    p.catch(() => kept.delete(key));
  }
  kept.set(key, p);
  if (kept.size > KEEP) kept.delete(kept.keys().next().value!);
  return p;
}

export async function readRange(url: string, offset: number, length: number): Promise<ArrayBuffer> {
  const P = partSize(url), first = Math.floor(offset / P), last = Math.floor((offset + length - 1) / P);
  const got = await Promise.all(Array.from({ length: last - first + 1 }, (_, k) => part(url, first + k))), out = new Uint8Array(length);
  let end = 0;
  got.forEach(({ bytes }, k) => {
    const start = (first + k) * P, a = Math.max(offset, start), z = Math.min(offset + length, start + bytes.length);
    if (z > a) { out.set(bytes.subarray(a - start, z - start), a - offset); end = z - offset; }
  });
  return end < length ? out.slice(0, end).buffer : out.buffer;
}

export const readAll = async (url: string) => readRange(url, 0, (await part(url, 0)).size);

/** A whole binary file, from parts in the embedded build and directly everywhere else. */
export async function readFile(url: string): Promise<ArrayBuffer> {
  if (process.env.NEXT_PUBLIC_EMBED === "1") return readAll(url);
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${url.split("/").pop()}: ${r.status}`);
  return r.arrayBuffer();
}

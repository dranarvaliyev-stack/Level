import { afterEach, describe, expect, it, vi } from "vitest";
import { partSize, readAll, readRange } from "../src/lib/parts";

/** The embedded build cuts archives into parts; whatever is read back must equal the original file. */
const size = 2 * partSize("x/streets.pmtiles") + 12345, file = new Uint8Array(size).map((_, i) => (i * 31 + (i >> 9)) & 255);
let asked: string[] = [];
function host(url: string) {
  const P = partSize(url), parts = Array.from({ length: Math.ceil(size / P) }, (_, i) => JSON.stringify({ size, data: Buffer.from(file.subarray(i * P, (i + 1) * P)).toString("base64") }));
  vi.stubGlobal("fetch", async (u: string) => { asked.push(u); const m = /\.(\d+)\.json$/.exec(u)!, p = parts[Number(m[1])]; return p ? new Response(p) : new Response("", { status: 404 }); });
}
afterEach(() => { vi.unstubAllGlobals(); asked = []; });
const same = (got: ArrayBuffer, a: number, z: number) => expect(Buffer.compare(Buffer.from(got), Buffer.from(file.subarray(a, z)))).toBe(0);

describe("files in parts", () => {
  it("returns a range inside one part and asks only for that part", async () => {
    const u = "https://a.test/1/streets.pmtiles"; host(u);
    same(await readRange(u, 1000, 500), 1000, 1500);
    expect(asked).toEqual([`${u}.0.json`]);
  });
  it("joins a range that crosses parts and keeps what it has loaded", async () => {
    const u = "https://a.test/2/streets.pmtiles", P = partSize(u); host(u);
    same(await readRange(u, P - 10, P + 20), P - 10, 2 * P + 10);
    same(await readRange(u, P, 5), P, P + 5);
    expect(asked).toHaveLength(3);
  });
  it("stops at the end of the file, as a web server does", async () => {
    const u = "https://a.test/3/streets.pmtiles"; host(u);
    same(await readRange(u, size - 100, 400), size - 100, size);
  });
  it("reads a whole file and reports a missing one", async () => {
    const u = "https://a.test/4/network.bin.gz"; host(u);
    same(await readAll(u), 0, size);
    await expect(readRange(u, 50 * partSize(u), 1)).rejects.toThrow("404");
  });
});

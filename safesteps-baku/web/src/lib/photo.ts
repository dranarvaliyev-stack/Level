import { absolute } from "./base";
import { decodeFaces, decodePersons, FACE_SIZE, hide, PERSON_SIZE } from "./detect";

export interface Area { x: number; y: number; w: number; h: number; auto: boolean }
export interface Prepared { canvas: HTMLCanvasElement; areas: Area[]; checked: boolean }
const MAX = 1600;

let sessions: Promise<{ ort: typeof import("onnxruntime-web/wasm"); face: any; person: any }> | null = null;
function models() {
  return (sessions ??= (async () => {
    const ort = await import("onnxruntime-web/wasm");
    ort.env.wasm.numThreads = 1; ort.env.wasm.wasmPaths = { wasm: absolute("ml/ort-wasm-simd-threaded.wasm"), mjs: absolute("ml/ort-wasm-simd-threaded.mjs") };
    const get = async (n: string) => { const r = await fetch(absolute(`ml/${n}.onnx`)); if (!r.ok) throw new Error(`${n}: ${r.status}`); return ort.InferenceSession.create(new Uint8Array(await r.arrayBuffer()), { executionProviders: ["wasm"] }); };
    const [face, person] = await Promise.all([get("face"), get("person")]);
    return { ort, face, person };
  })().catch((e) => { sessions = null; throw e; }));
}

/** Redrawing the picture drops everything that is not pixels: position, time, camera, owner. */
export async function open(file: Blob): Promise<HTMLCanvasElement> {
  const b = await createImageBitmap(file, { imageOrientation: "from-image" }), k = Math.min(1, MAX / Math.max(b.width, b.height)), c = document.createElement("canvas");
  c.width = Math.round(b.width * k); c.height = Math.round(b.height * k); c.getContext("2d")!.drawImage(b, 0, 0, c.width, c.height); b.close(); return c;
}

function input(c: HTMLCanvasElement, size: number): { px: Uint8ClampedArray; k: number } {
  const k = Math.min(size / c.width, size / c.height), t = document.createElement("canvas"); t.width = t.height = size;
  const g = t.getContext("2d", { willReadFrequently: true })!; g.fillStyle = "#727272"; g.fillRect(0, 0, size, size); g.drawImage(c, 0, 0, c.width * k, c.height * k); return { px: g.getImageData(0, 0, size, size).data, k };
}

export async function prepare(file: Blob): Promise<Prepared> {
  const canvas = await open(file);
  try {
    const { ort, face, person } = await models(), areas: Area[] = [];
    // people and vehicles: normalised, colour channels as the model was trained
    const p = input(canvas, PERSON_SIZE), n = PERSON_SIZE * PERSON_SIZE, a = new Float32Array(n * 3), mean = [103.53, 116.28, 123.675], std = [57.375, 57.12, 58.395];
    for (let i = 0; i < n; i++) for (let c = 0; c < 3; c++) a[c * n + i] = (p.px[i * 4 + c] - mean[c]) / std[c];
    const r1 = await person.run({ [person.inputNames[0]]: new ort.Tensor("float32", a, [1, 3, PERSON_SIZE, PERSON_SIZE]) });
    for (const b of decodePersons(person.outputNames.map((k: string) => r1[k]))) areas.push({ ...hide({ ...b, x: b.x / p.k, y: b.y / p.k, w: b.w / p.k, h: b.h / p.k }, canvas.width, canvas.height), auto: true });
    // faces: blue, green, red, 0-255
    const f = input(canvas, FACE_SIZE), m = FACE_SIZE * FACE_SIZE, q = new Float32Array(m * 3);
    for (let i = 0; i < m; i++) for (let c = 0; c < 3; c++) q[c * m + i] = f.px[i * 4 + (2 - c)];
    const r2 = await face.run({ [face.inputNames[0]]: new ort.Tensor("float32", q, [1, 3, FACE_SIZE, FACE_SIZE]) });
    for (const b of decodeFaces(r2)) areas.push({ ...hide({ ...b, x: b.x / f.k, y: b.y / f.k, w: b.w / f.k, h: b.h / f.k }, canvas.width, canvas.height), auto: true });
    return { canvas, areas: areas.filter((x) => x.w > 4 && x.h > 4), checked: true };
  } catch (e) { console.warn("photo check:", e); return { canvas, areas: [], checked: false }; }
}

/** Hide the areas for good: average them down to a few coarse blocks, then smooth. Nothing to sharpen back. */
export function render(src: HTMLCanvasElement, areas: Area[], to: HTMLCanvasElement) {
  to.width = src.width; to.height = src.height;
  const g = to.getContext("2d")!; g.drawImage(src, 0, 0);
  for (const a of areas) {
    const s = document.createElement("canvas"), nx = Math.max(2, Math.min(7, Math.round((a.w / a.h) * 5))), ny = Math.max(2, Math.min(7, Math.round((a.h / a.w) * 5))); s.width = nx; s.height = ny;
    const h = s.getContext("2d")!; h.imageSmoothingQuality = "high"; h.drawImage(src, a.x, a.y, a.w, a.h, 0, 0, nx, ny);
    g.save(); g.beginPath(); g.roundRect(a.x, a.y, a.w, a.h, Math.min(a.w, a.h) * 0.12); g.clip(); g.imageSmoothingEnabled = true; g.drawImage(s, 0, 0, nx, ny, a.x, a.y, a.w, a.h); g.restore();
  }
}
export async function finish(p: Prepared): Promise<Blob> { const c = document.createElement("canvas"); render(p.canvas, p.areas, c); return new Promise((ok, no) => c.toBlob((b) => (b ? ok(b) : no(new Error("encode"))), "image/jpeg", 0.84)); }

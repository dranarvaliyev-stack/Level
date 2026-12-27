/** Turns the raw output of the two detectors into boxes. Pure arithmetic, tested without a browser. */
export interface Box { x: number; y: number; w: number; h: number; kind: "person" | "face" | "vehicle"; score: number }
type T = { data: Float32Array | ArrayLike<number>; dims: readonly number[] };

export const PERSON_SIZE = 416, FACE_SIZE = 640;
const STRIDES = [8, 16, 32, 64], REG = 8;
/** COCO classes used here: 0 person, 2 car, 3 motorcycle, 5 bus, 7 truck. */
const KIND: Record<number, Box["kind"]> = { 0: "person", 2: "vehicle", 3: "vehicle", 5: "vehicle", 7: "vehicle" };

export function decodePersons(out: T[], min = 0.33): Box[] {
  // the model lists class scores and box distances per stride; tell them apart by width (80 classes, 32 distances)
  const cls = out.filter((t) => t.dims[t.dims.length - 1] === 80), box = out.filter((t) => t.dims[t.dims.length - 1] === 32), found: Box[] = [];
  STRIDES.forEach((s) => {
    const n = Math.floor(PERSON_SIZE / s), c = cls.find((t) => t.data.length === n * n * 80), b = box.find((t) => t.data.length === n * n * 32);
    if (!c || !b) return;
    for (let i = 0; i < n * n; i++) for (const k in KIND) {
      const p = c.data[i * 80 + Number(k)];
      if (p < min) continue;
      const cx = (i % n) * s + 0.5 * (s - 1), cy = Math.floor(i / n) * s + 0.5 * (s - 1), d = [0, 1, 2, 3].map((q) => { let sum = 0, acc = 0; for (let r = 0; r < REG; r++) { const e = Math.exp(b.data[i * 32 + q * REG + r]); sum += e; acc += e * r; } return (acc / sum) * s; });
      found.push({ x: cx - d[0], y: cy - d[1], w: d[0] + d[2], h: d[1] + d[3], kind: KIND[k], score: p });
    }
  });
  return suppress(found, 0.55);
}

export function decodeFaces(out: Record<string, T>, min = 0.55): Box[] {
  const found: Box[] = [];
  for (const s of [8, 16, 32]) {
    const cls = out[`cls_${s}`]?.data, obj = out[`obj_${s}`]?.data, b = out[`bbox_${s}`]?.data, n = FACE_SIZE / s;
    if (!cls || !obj || !b) continue;
    for (let i = 0; i < n * n; i++) {
      const p = Math.sqrt(Math.min(1, Math.max(0, cls[i])) * Math.min(1, Math.max(0, obj[i])));
      if (p < min) continue;
      const cx = ((i % n) + b[i * 4]) * s, cy = (Math.floor(i / n) + b[i * 4 + 1]) * s, w = Math.exp(b[i * 4 + 2]) * s, h = Math.exp(b[i * 4 + 3]) * s;
      found.push({ x: cx - w / 2, y: cy - h / 2, w, h, kind: "face", score: p });
    }
  }
  return suppress(found, 0.35);
}

export function suppress(b: Box[], iou: number): Box[] {
  const out: Box[] = [];
  for (const x of b.sort((p, q) => q.score - p.score)) if (!out.some((y) => y.kind === x.kind && overlap(x, y) > iou)) out.push(x);
  return out;
}
export function overlap(a: Box, b: Box): number { const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x), h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y); if (w <= 0 || h <= 0) return 0; const i = w * h; return i / (a.w * a.h + b.w * b.h - i); }

/** What has to be hidden: whole people whatever their age, faces with a margin, and the part of a vehicle that carries the plate. */
export function hide(b: Box, W: number, H: number): { x: number; y: number; w: number; h: number } {
  let { x, y, w, h } = b;
  if (b.kind === "face") { x -= w * 0.35; y -= h * 0.45; w *= 1.7; h *= 1.8; }
  if (b.kind === "person") { x -= w * 0.06; y -= h * 0.05; w *= 1.12; h *= 1.08; }
  if (b.kind === "vehicle") { y += h * 0.42; h *= 0.6; x -= w * 0.02; w *= 1.04; }
  const x0 = Math.max(0, x), y0 = Math.max(0, y);
  return { x: x0, y: y0, w: Math.min(W, x + w) - x0, h: Math.min(H, y + h) - y0 };
}

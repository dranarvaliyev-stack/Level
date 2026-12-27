import type { jsPDF } from "jspdf";
import { asset } from "./base";

type RGB = [number, number, number];
export const INK: RGB = [24, 37, 34], SOFT: RGB = [90, 107, 101], LINE: RGB = [214, 223, 215], FOREST: RGB = [11, 61, 50], EMERALD: RGB = [22, 165, 120], OCEAN: RGB = [36, 123, 160];
export const hex = (h: string): RGB => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)) as RGB;

const font = async (name: string) => { const b = new Uint8Array(await (await fetch(asset(`fonts/${name}`))).arrayBuffer()); let s = ""; for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode(...b.subarray(i, i + 8192)); return btoa(s); };

/** A4 page with a simple text flow. The embedded face has all Azerbaijani letters, the built-in PDF fonts do not. */
export class Doc {
  y = 0;
  readonly W = 210; readonly H = 297; readonly m = 18;
  private constructor(readonly d: jsPDF, private foot: string) {}
  static async open(foot: string): Promise<Doc> {
    const [{ jsPDF }, r, b] = await Promise.all([import("jspdf"), font("Inter-Regular.ttf"), font("Inter-SemiBold.ttf")]);
    const d = new jsPDF({ unit: "mm", format: "a4", compress: true });
    d.addFileToVFS("r.ttf", r); d.addFont("r.ttf", "Inter", "normal"); d.addFileToVFS("b.ttf", b); d.addFont("b.ttf", "Inter", "bold");
    const x = new Doc(d, foot); x.y = x.m; d.setFont("Inter", "normal"); return x;
  }
  get inner() { return this.W - 2 * this.m; }
  need(h: number) { if (this.y + h > this.H - 20) { this.d.addPage(); this.y = this.m; } }
  text(s: string, o: { size?: number; bold?: boolean; color?: RGB; x?: number; w?: number; gap?: number; align?: "left" | "right" | "center"; lead?: number; keep?: boolean } = {}) {
    const { size = 10, bold = false, color = INK, x = this.m, w = this.inner, gap = 2, align = "left", lead = 1.38 } = o;
    this.d.setFont("Inter", bold ? "bold" : "normal"); this.d.setFontSize(size); this.d.setTextColor(...color);
    const L = this.d.splitTextToSize(s, w) as string[], lh = (size * 0.3528) * lead;
    if (!o.keep) this.need(L.length * lh);
    for (const l of L) { this.d.text(l, align === "right" ? x + w : align === "center" ? x + w / 2 : x, this.y + size * 0.3528 * 0.86, { align }); this.y += lh; }
    this.y += gap; return L.length * lh + gap;
  }
  rule(gap = 4) { this.d.setDrawColor(...LINE); this.d.setLineWidth(0.25); this.d.line(this.m, this.y, this.W - this.m, this.y); this.y += gap; }
  header(kicker: string) {
    const { d, m } = this;
    d.setFillColor(...FOREST); d.roundedRect(m, m - 4, 9, 9, 2.1, 2.1, "F");
    const P = (pts: number[][], c: RGB) => { d.setFillColor(...c); const s = 9 / 32, q = pts.map(([a, b]) => [m + a * s, m - 4 + b * s]); d.lines(q.slice(1).map((p, i) => [p[0] - q[i][0], p[1] - q[i][1]]), q[0][0], q[0][1], [1, 1], "F", true); };
    P([[6, 25.5], [10.6, 25.5], [11.9, 19.9], [7.3, 19.9]], [221, 244, 232]); P([[12, 25.5], [16.6, 25.5], [18.9, 15.5], [14.3, 15.5]], [143, 224, 189]); P([[18, 25.5], [22.6, 25.5], [26.8, 7.5], [22.2, 7.5]], EMERALD);
    d.setFont("Inter", "bold"); d.setFontSize(12); d.setTextColor(...INK); d.text("SafeSteps Baku", m + 12, m + 2);
    d.setFont("Inter", "normal"); d.setFontSize(9); d.setTextColor(...SOFT); d.text(kicker, this.W - m, m + 2, { align: "right" });
    this.y = m + 9; this.rule(5);
  }
  bar(x: number, y: number, w: number, v: number | null, c: RGB) { const { d } = this; d.setFillColor(...LINE); d.roundedRect(x, y, w, 1.6, 0.8, 0.8, "F"); if (v != null) { d.setFillColor(...c); d.roundedRect(x, y, Math.max(1.6, (w * v) / 100), 1.6, 0.8, 0.8, "F"); } }
  save(name: string) { this.stamp(); this.d.save(name); }
  blob(): Blob { this.stamp(); return this.d.output("blob"); }
  private stamp() { const n = this.d.getNumberOfPages(); for (let i = 1; i <= n; i++) { this.d.setPage(i); this.d.setFont("Inter", "normal"); this.d.setFontSize(7.5); this.d.setTextColor(...SOFT); this.d.text(this.foot, this.m, this.H - 10, { maxWidth: this.inner - 20 }); this.d.text(`${i} / ${n}`, this.W - this.m, this.H - 10, { align: "right" }); } }
}

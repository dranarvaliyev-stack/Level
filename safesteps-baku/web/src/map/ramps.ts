import type { Indicator } from "@/engine/network";

/** Street and hexagon colours: teal to red through yellow. The ends differ in lightness and in blue, so they stay apart for red-green colour blindness. */
export const SCORE_STOPS: [number, string][] = [[12, "#a81f34"], [30, "#d23c3f"], [42, "#ea6d33"], [50, "#f0963a"], [57, "#efc245"], [64, "#c6cf5d"], [72, "#5cc19a"], [86, "#0a7f74"]];
export const NO_DATA = "#9aa8a2";

export const scoreColour = (v: number | null | undefined): string => {
  if (v == null) return NO_DATA;
  const s = SCORE_STOPS;
  if (v <= s[0][0]) return s[0][1];
  for (let i = 1; i < s.length; i++) if (v <= s[i][0]) return mix(s[i - 1][1], s[i][1], (v - s[i - 1][0]) / (s[i][0] - s[i - 1][0]));
  return s[s.length - 1][1];
};
export function mix(a: string, b: string, t: number): string {
  const p = (h: string, i: number) => parseInt(h.slice(i, i + 2), 16);
  return `#${[1, 3, 5].map((i) => Math.round(p(a, i) + (p(b, i) - p(a, i)) * t).toString(16).padStart(2, "0")).join("")}`;
}
const lum = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)).reduce((a, c, i) => a + c * [0.2126, 0.7152, 0.0722][i], 0);
const contrast = (a: string, b: string) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
/** Score colour as a background for a figure: the ink that reads better on it, and a slightly deeper shade where neither would reach 4.5 to 1. */
export function scoreChip(v: number | null | undefined): { background: string; color: string } {
  let c = scoreColour(v);
  for (let i = 0; i < 12; i++) { if (contrast(c, "#182522") >= 4.5) return { background: c, color: "#182522" }; if (contrast(c, "#ffffff") >= 4.5) return { background: c, color: "#ffffff" }; c = mix(c, "#000000", 0.03); }
  return { background: c, color: "#ffffff" };
}
/** Property names in the vector tiles. */
export const TILE_KEY: Record<"cesi" | Indicator, string> = { cesi: "s", road: "r", air: "a", walk: "w", green: "g", noise: "n", light: "l", heat: "h", clean: "k" };

export const RASTER_LEGEND: Record<string, { stops: string[]; ticks: string[] }> = {
  pm25: { stops: ["#FFF6C2", "#FFD966", "#F79256", "#D9517D", "#8F3B95", "#4A1D7A"], ticks: ["13", "17", "21", "26 µg/m³"] },
  traffic: { stops: ["#FFF6C2", "#FFD166", "#F79256", "#D9517D", "#8F3B95", "#4A1D7A"], ticks: ["0", "50", "100"] },
  noise: { stops: ["#EDE3F6", "#DCCBEE", "#B99BDB", "#9470C4", "#6C44A5", "#3D1B6B"], ticks: ["48", "57", "68", "78 dB"] },
  lst: { stops: ["#FFF3DC", "#FFE0B0", "#FFBE73", "#F98B3E", "#DE4B2C", "#8C1D1D"], ticks: ["34", "42", "47", "52 °C"] },
  vegetation: { stops: ["#EAF6EF", "#C5EBD6", "#7FD1A6", "#2FAF79", "#0F7A55", "#0B3D32"], ticks: ["0", "15", "30", "90 %"] },
  vegchange: { stops: ["#8A3B12", "#C9743A", "#E9C4A2", "#F4F4F0", "#A9DEC3", "#2FAF79", "#0B5D43"], ticks: ["−40", "0", "+40"] },
  shade: { stops: ["#E9EEF0", "#B7C3CA", "#6D8290", "#2F4A5E", "#0A1A2B"], ticks: ["0", "50", "100 %"] },
  canopy: { stops: ["#7CD6A7", "#35B884", "#138A5F", "#07483A"], ticks: ["2–4", "4–8", "8–14", "14 m +"] },
};

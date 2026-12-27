import { EMBED } from "./base";
/** Hand a file to the person. In the sandboxed preview the host offers it, elsewhere the browser downloads it. */
export async function saveFile(name: string, data: Blob | string, type = "text/plain;charset=utf-8"): Promise<boolean> {
  const blob = typeof data === "string" ? new Blob([data], { type }) : data;
  const c = (window as any).claude;
  if (EMBED && c?.use) { try { const d = await c.use("downloads"); if (d) { await (d.offer ?? d.save ?? d.download).call(d, { filename: name, name, data: blob, blob }); return true; } } catch { /* fall through */ } }
  const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = name; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  return true;
}
/** Picture of the map as it is now. */
export function mapImage(map: import("maplibre-gl").Map): Promise<string | null> {
  return new Promise((ok) => { const go = () => { try { ok(map.getCanvas().toDataURL("image/jpeg", 0.86)); } catch { ok(null); } }; map.once("render", go); map.triggerRepaint(); setTimeout(() => ok(null), 2500); });
}

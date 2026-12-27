import { EMBED } from "./base";
/** Hand a file to the person. In the sandboxed preview the host offers it, elsewhere the browser downloads it. */
export async function saveFile(name: string, data: Blob | string, type = "text/plain;charset=utf-8"): Promise<boolean> {
  const blob = typeof data === "string" ? new Blob([data], { type }) : data;
  if (EMBED) { // a sandboxed frame may not download by itself: the page around it asks the person
    const d = await (window as any).claude?.use?.("downloads").catch(() => null);
    if (d) { try { await d.save({ filename: name.replace(/\.geojson$/, ".json"), data: blob }); return true; } catch (e) { if ((e as { code?: string })?.code === "declined") return false; throw new Error((e as Error)?.message ?? "download"); } }
  }
  const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = name; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  return true;
}
/** Picture of the map as it is now. */
export function mapImage(map: import("maplibre-gl").Map): Promise<string | null> {
  return new Promise((ok) => { const go = () => { try { ok(map.getCanvas().toDataURL("image/jpeg", 0.86)); } catch { ok(null); } }; map.once("render", go); map.triggerRepaint(); setTimeout(() => ok(null), 2500); });
}

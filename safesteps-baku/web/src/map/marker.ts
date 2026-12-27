import { Marker } from "maplibre-gl";
import { bus } from "./bus";

/** Draggable letter pins for the two ends of a walk, and a plain pin for a report. */
export const gl = {
  pin(p: { lon: number; lat: number }, label: string, onMove?: (lon: number, lat: number) => void, colour = "var(--accent)"): () => void {
    let m: Marker | null = null, dead = false;
    bus.ready().then((map) => {
      if (dead) return;
      const el = document.createElement("div");
      el.setAttribute("aria-label", label); el.style.cssText = "cursor:grab;filter:drop-shadow(0 3px 5px rgb(0 0 0 / .35))";
      const s = document.createElementNS("http://www.w3.org/2000/svg", "svg"); s.setAttribute("width", "34"); s.setAttribute("height", "44"); s.setAttribute("viewBox", "0 0 34 44");
      const path = document.createElementNS(s.namespaceURI, "path"); path.setAttribute("d", "M17 43C27 31 32.500 24 32.500 16.500a15.500 15.500 0 1 0-31 0C1.500 24 7 31 17 43Z"); path.setAttribute("style", `fill:${colour};stroke:#fff;stroke-width:2`); s.append(path);
      const tx = document.createElementNS(s.namespaceURI, "text"); tx.setAttribute("x", "17"); tx.setAttribute("y", "22"); tx.setAttribute("text-anchor", "middle"); tx.setAttribute("style", "font:650 15px Inter,sans-serif;fill:var(--accent-ink)"); tx.textContent = label; s.append(tx); el.append(s);
      m = new Marker({ element: el, anchor: "bottom", draggable: !!onMove }).setLngLat([p.lon, p.lat]).addTo(map);
      if (onMove) m.on("dragend", () => { const q = m!.getLngLat(); onMove(q.lng, q.lat); });
    });
    return () => { dead = true; m?.remove(); };
  },
};

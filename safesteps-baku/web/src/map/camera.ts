import { bus } from "./bus";
import { HOME_CAMERA } from "./MapView";
import type { View } from "@/state/store";

let first = true;
/** Where the map goes when a section opens. Each one starts with its own framing of the city. */
export function frameView(view: View) {
  const initial = first; first = false;
  bus.ready().then(() => {
    if (view === "home") { bus.padding = {}; if (!initial) bus.fly(HOME_CAMERA.center, HOME_CAMERA.zoom, { pitch: HOME_CAMERA.pitch, bearing: HOME_CAMERA.bearing, duration: 2600 }); return; }
    if (initial) { requestAnimationFrame(() => bus.fit([49.755, 40.335, 50.02, 40.475], { duration: 0, pitch: 0, bearing: 0 })); return; }
    const to: Partial<Record<View, () => void>> = {
      map: () => bus.fit([49.755, 40.335, 50.02, 40.475], { pitch: 0, bearing: 0, duration: 2200 }),
      routes: () => bus.fit([49.79, 40.355, 49.90, 40.42], { pitch: 30, bearing: 0, duration: 2000 }),
      schools: () => bus.fit([49.755, 40.335, 50.02, 40.475], { pitch: 0, bearing: 0, duration: 2000 }),
      reimagine: () => bus.fly([49.8412, 40.3772], 16.4, { pitch: 60, bearing: -24, duration: 2600 }),
      report: () => bus.fit([49.79, 40.355, 49.90, 40.42], { pitch: 0, bearing: 0, duration: 2000 }),
    };
    to[view]?.();
  });
}

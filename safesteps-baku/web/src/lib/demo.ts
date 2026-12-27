import type { Report } from "./reports";
/**
 * Invented reports for demonstration mode. They appear only after someone turns the mode on,
 * carry a label everywhere and are never mixed into real figures or downloads.
 */
const R = (id: string, category: string, lon: number, lat: number, status: Report["status"], d: number, note: string): Report => {
  const at = (k: number) => new Date(Date.UTC(2026, 10, 2 + d + k)).toISOString(), order: Report["status"][] = ["reported", "verifying", "verified", "referred", "resolved"], n = order.indexOf(status);
  return { id: `demo-${id}`, category, lon, lat, status, note, created: at(0), updated: at(n * 3), confirmations: (d * 7) % 9, photo: null, demo: true, history: order.slice(0, n + 1).map((s, i) => ({ status: s, at: at(i * 3) })) };
};
export const DEMO_REPORTS: Report[] = [
  R("1", "sidewalk_broken", 49.8291, 40.3862, "verified", 2, "Demo: paving is missing along about 20 m, prams have to use the road."), R("2", "crossing_missing", 49.8968, 40.3869, "referred", 4, "Demo: pupils cross between parked cars to reach the bus stop."), R("3", "cars_on_sidewalk", 49.8443, 40.3781, "verified", 6, "Demo: every weekday morning."),
  R("4", "manhole", 49.8562, 40.3944, "resolved", 1, "Demo: cover missing next to the school gate."), R("5", "streetlight", 49.8135, 40.3897, "resolved", 3, "Demo: four lamps out in a row."), R("6", "dumping", 49.9421, 40.4218, "verified", 9, "Demo: building waste on the path to the park."), R("7", "playground", 49.8719, 40.4075, "referred", 8, "Demo: a swing chain is broken."),
  R("8", "flood", 49.8187, 40.4009, "verified", 11, "Demo: the underpass floods after rain."), R("9", "greenery", 49.9102, 40.3991, "verified", 12, "Demo: no shade on the whole way to school."), R("10", "intersection", 49.8655, 40.4131, "referred", 13, "Demo: turning cars do not stop for the green man."), R("11", "construction", 49.8871, 40.3772, "verified", 15, "Demo: the fence takes the whole sidewalk."), R("12", "litter", 49.8509, 40.3699, "resolved", 5, "Demo: bins overflow at weekends."),
];

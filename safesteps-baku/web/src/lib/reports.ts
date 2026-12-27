import { create } from "zustand";
import { openDB, type IDBPDatabase } from "idb";
import { API } from "./base";
import type { Status } from "./categories";

export interface Report {
  id: string; category: string; note: string; lon: number; lat: number; status: Status; created: string; updated: string;
  district?: string; street?: string; photo?: string | null; confirmations: number; reference?: string | null; history: { status: Status; at: string; note?: string }[];
  /** invented for demonstration, never counted with real reports */
  demo?: boolean;
  /** stored only in this browser */
  local?: boolean;
}
export interface NewReport { category: string; note: string; lon: number; lat: number; photo?: Blob | null; district?: string; street?: string }
export type Mode = "server" | "device";

/** Reports go to the server when one is configured, otherwise they stay in this browser and say so. */
export const reportMode: Mode = API ? "server" : "device";

let dbp: Promise<IDBPDatabase> | null = null;
export const db = () => (dbp ??= openDB("safesteps", 1, { upgrade(d) { d.createObjectStore("reports", { keyPath: "id" }); d.createObjectStore("audits", { keyPath: "id" }); } }));

interface S { items: Report[]; loaded: boolean; error: string | null; load: () => Promise<void>; add: (r: NewReport) => Promise<Report>; confirm: (id: string) => Promise<void>; setStatus: (id: string, status: Status, note?: string, token?: string) => Promise<void>; remove: (id: string) => Promise<void> }

const toUrl = (b: Blob) => new Promise<string>((ok, no) => { const r = new FileReader(); r.onload = () => ok(String(r.result)); r.onerror = () => no(r.error); r.readAsDataURL(b); });

export const useReports = create<S>((set, get) => ({
  items: [], loaded: false, error: null,
  load: async () => {
    try {
      if (reportMode === "server") {
        const r = await fetch(`${API}/reports`); if (!r.ok) throw new Error(String(r.status));
        const j = await r.json(); set({ items: j.items.map(fromApi), loaded: true, error: null });
      } else set({ items: ((await (await db()).getAll("reports")) as Report[]).sort((a, b) => b.created.localeCompare(a.created)), loaded: true, error: null });
    } catch (e) { set({ loaded: true, error: String((e as Error).message) }); }
  },
  add: async (r) => {
    if (reportMode === "server") {
      const f = new FormData();
      for (const [k, v] of Object.entries({ category: r.category, note: r.note, lon: String(r.lon), lat: String(r.lat), street: r.street ?? "" })) f.set(k, v);
      if (r.photo) f.set("photo", r.photo, "photo.jpg");
      const res = await fetch(`${API}/reports`, { method: "POST", body: f });
      if (!res.ok) throw new Error((await res.json().catch(() => null))?.detail ?? String(res.status));
      const x = fromApi(await res.json()); set({ items: [x, ...get().items] }); return x;
    }
    const now = new Date().toISOString();
    const x: Report = { id: `d-${crypto.randomUUID().slice(0, 8)}`, category: r.category, note: r.note, lon: r.lon, lat: r.lat, status: "reported", created: now, updated: now, district: r.district, street: r.street, photo: r.photo ? await toUrl(r.photo) : null, confirmations: 0, history: [{ status: "reported", at: now }], local: true };
    await (await db()).put("reports", x); set({ items: [x, ...get().items] }); return x;
  },
  confirm: async (id) => {
    const x = get().items.find((i) => i.id === id); if (!x) return;
    if (reportMode === "server" && !x.local) { const r = await fetch(`${API}/reports/${id}/confirm`, { method: "POST" }); if (!r.ok) throw new Error((await r.json().catch(() => null))?.detail ?? String(r.status)); }
    const y = { ...x, confirmations: x.confirmations + 1 }; if (x.local) await (await db()).put("reports", y);
    set({ items: get().items.map((i) => (i.id === id ? y : i)) });
  },
  setStatus: async (id, status, note, token) => {
    const x = get().items.find((i) => i.id === id); if (!x) return;
    let y: Report;
    if (reportMode === "server" && !x.local) {
      const r = await fetch(`${API}/moderation/reports/${id}`, { method: "PATCH", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token ?? ""}` }, body: JSON.stringify({ status, note, reference: status === "referred" ? note : undefined }) });
      if (!r.ok) throw new Error((await r.json().catch(() => null))?.detail ?? String(r.status));
      y = fromApi(await r.json());
    } else { const at = new Date().toISOString(); y = { ...x, status, updated: at, reference: status === "referred" ? note : x.reference, history: [...x.history, { status, at, note }] }; await (await db()).put("reports", y); }
    set({ items: get().items.map((i) => (i.id === id ? y : i)) });
  },
  remove: async (id) => { const x = get().items.find((i) => i.id === id); if (x?.local) { await (await db()).delete("reports", id); set({ items: get().items.filter((i) => i.id !== id) }); } },
}));
const fromApi = (r: any): Report => ({ ...r, photo: r.photo ? (/^https?:|^data:/.test(r.photo) ? r.photo : `${API}${r.photo}`) : null });

/** Public view: moderated reports, plus the ones this person made here. */
export const visible = (r: Report) => r.local || ["verified", "referred", "resolved"].includes(r.status);

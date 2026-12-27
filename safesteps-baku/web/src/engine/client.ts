/** One engine for the whole app, in a worker where the browser allows it, on the main thread otherwise. */
import { absolute } from "@/lib/base";
import { readFile } from "@/lib/parts";
import type { Engine } from "./engine";

type Fn = { [K in keyof Engine]: Engine[K] extends (...a: infer A) => infer R ? (...a: A) => Promise<R> : never };
export type Remote = Pick<Fn, "block" | "shapes" | "stretch" | "nearest" | "compare" | "lines" | "streetOf" | "rank" | "zone" | "around" | "streetsAround" | "distances" | "simulate" | "stats" | "csv">;

let p: Promise<Remote> | null = null;
export function engine(): Promise<Remote> {
  return (p ??= start().catch((e) => { p = null; throw e; }));
}

async function start(): Promise<Remote> {
  const url = absolute("data/network.bin.gz");
  try {
    const w = new Worker(new URL("./worker.ts", import.meta.url), { type: "module" });
    let n = 0;
    const wait = new Map<number, [(v: any) => void, (e: Error) => void]>();
    w.onmessage = (ev) => { const { id, ok, value, error } = ev.data; const q = wait.get(id); if (!q) return; wait.delete(id); if (ok) q[0](value); else q[1](new Error(error)); };
    const failed = new Promise<never>((_, no) => { w.onerror = (e) => { e.preventDefault?.(); no(new Error("worker")); for (const q of wait.values()) q[1](new Error("worker")); wait.clear(); }; });
    failed.catch(() => {});
    const call = (fn: string, args: unknown[]) => new Promise<any>((yes, no) => { const id = ++n; wait.set(id, [yes, no]); w.postMessage({ id, fn, args }); });
    await Promise.race([call("init", [url]), failed]);
    return new Proxy({} as Remote, { get: (_t, fn: string) => (fn === "then" ? undefined : (...args: unknown[]) => call(fn, args)) });
  } catch (e) {
    if ((e as Error).message !== "worker") throw e;
    const [{ decode, gunzip }, { Engine }] = await Promise.all([import("./network"), import("./engine")]);
    const eng = new Engine(decode(await gunzip(await readFile(url)))) as any;
    return new Proxy({} as Remote, { get: (_t, fn: string) => (fn === "then" ? undefined : async (...args: unknown[]) => eng[fn](...args)) });
  }
}

import { readFile } from "@/lib/parts";
import { decode, gunzip } from "./network";
import { Engine } from "./engine";

let ready: Promise<Engine> | null = null;
self.onmessage = async (ev: MessageEvent<{ id: number; fn: string; args: unknown[] }>) => {
  const { id, fn, args } = ev.data;
  try {
    if (fn === "init") {
      ready = readFile(args[0] as string).then(gunzip).then((b) => new Engine(decode(b)));
      await ready;
      self.postMessage({ id, ok: true });
      return;
    }
    const e = (await ready) as any;
    self.postMessage({ id, ok: true, value: e[fn](...args) });
  } catch (err) {
    self.postMessage({ id, ok: false, error: String((err as Error)?.message ?? err) });
  }
};

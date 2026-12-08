// The editor's line to the site's worker (lib/worker.ts, job "shot"): detection, background
// rebuilds, lifts, recolours and line analysis run off the page. One worker per editor; where a
// worker can't start, the same code runs here.
import type { Elem, ShotJob } from "@/lib/kit/lib/shot-vision";

type Pending = { ok: (v: unknown) => void; no: (e: Error) => void; job: ShotJob };

export class Vision {
  private wk: Worker | null = null;
  private n = 0;
  private wait = new Map<number, Pending>();
  constructor() {
    if (typeof Worker === "undefined") return;
    try {
      this.wk = new Worker(new URL("../../../../lib/worker.ts", import.meta.url), { type: "module" });
      this.wk.onmessage = ({ data }: MessageEvent<{ id: number; out?: unknown; error?: string }>) => {
        const p = this.wait.get(data.id);
        if (!p) return;
        this.wait.delete(data.id);
        if (data.error) p.no(new Error(data.error)); else p.ok(data.out);
      };
      this.wk.onerror = () => {
        // The worker failed to start: everything waiting is done here instead.
        const all = [...this.wait.values()];
        this.wait.clear(); this.wk?.terminate(); this.wk = null;
        for (const p of all) this.inline(p.job).then(p.ok, p.no);
      };
    } catch { this.wk = null; }
  }
  private async inline(job: ShotJob) { const m = await import("@/lib/kit/lib/shot-vision"); return m.run(job).out; }
  run<T>(job: ShotJob): Promise<T> {
    if (!this.wk) return this.inline(job) as Promise<T>;
    const id = ++this.n;
    return new Promise<T>((ok, no) => {
      this.wait.set(id, { ok: ok as (v: unknown) => void, no, job });
      this.wk!.postMessage({ job: "shot", id, ...job });
    });
  }
  detect(px: Uint8ClampedArray, w: number, h: number) { return this.run<Elem[]>({ op: "detect", px, w, h }); }
  stop() { this.wk?.terminate(); this.wk = null; this.wait.clear(); }
}

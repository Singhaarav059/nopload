// The image AI (ai-engine.ts) for the tools: in a worker of its own on a page,
// which keeps the page responsive and which Stop terminates, memory and all;
// in Node (tests) in-process.
import { upscale4 as upscaleHere, matte as matteHere, type AiProgress } from "./ai-engine";
import { km } from "../msg";

export { AI_SIZES, matteSize, tilesFor, isCached, MissingModel, type AiProgress } from "./ai-engine";

type Pending = { resolve: (v: Uint8Array | Uint8ClampedArray) => void; reject: (e: unknown) => void; progress?: (p: AiProgress) => void };
type Remote = { worker: Worker; jobs: Map<number, Pending> };
let remote: Remote | null = null;
let jobId = 0;
const proxy = () => typeof window !== "undefined" && typeof Worker !== "undefined";

function stopWorker(r: Remote, reason: unknown) {
  r.worker.terminate();
  for (const job of r.jobs.values()) job.reject(reason);
  if (remote === r) remote = null;
}

function inWorker<T extends Uint8Array | Uint8ClampedArray>(msg: Record<string, unknown>, transfer: ArrayBuffer, progress?: (p: AiProgress) => void, signal?: AbortSignal): Promise<T> {
  if (signal?.aborted) return Promise.reject(signal.reason);
  if (!remote) {
    const r: Remote = { worker: new Worker(new URL("../../worker.ts", import.meta.url), { type: "module" }), jobs: new Map() };
    r.worker.onmessage = ({ data }: MessageEvent<{ id: number; progress?: AiProgress; out?: Uint8Array; error?: string }>) => {
      const job = r.jobs.get(data.id);
      if (data.progress) { job?.progress?.(data.progress); return; }
      r.jobs.delete(data.id);
      if (data.out) job?.resolve(data.out);
      else job?.reject(new Error(data.error ?? km("The AI model failed.")));
    };
    r.worker.onerror = (e) => stopWorker(r, new Error(e.message ? km("The AI worker failed: {why}", { why: e.message }) : km("The AI worker couldn't start. Reload the page and try again.")));
    remote = r;
  }
  const r = remote;
  const id = ++jobId;
  const stop = () => stopWorker(r, signal!.reason);
  signal?.addEventListener("abort", stop, { once: true });
  return new Promise<T>((resolve, reject) => {
    r.jobs.set(id, { resolve: resolve as Pending["resolve"], reject, progress });
    r.worker.postMessage({ job: "ai", id, ...msg }, [transfer]);
  }).finally(() => signal?.removeEventListener("abort", stop));
}

// RGBA in, RGBA four times as wide and tall out.
export function aiUpscale4(px: Uint8ClampedArray, w: number, h: number, progress?: (p: AiProgress) => void, signal?: AbortSignal): Promise<Uint8ClampedArray> {
  if (!proxy()) return upscaleHere(px, w, h, progress, signal);
  const copy = new Uint8ClampedArray(px);
  return inWorker({ op: "upscale", px: copy, w, h }, copy.buffer, progress, signal);
}

// RGBA at matteSize in, the subject's mask (a byte a pixel) out.
export function aiMatte(model: "birefnet" | "modnet", px: Uint8ClampedArray, w: number, h: number, progress?: (p: AiProgress) => void, signal?: AbortSignal): Promise<Uint8Array> {
  if (!proxy()) return matteHere(model, px, w, h, progress, signal);
  const copy = new Uint8ClampedArray(px);
  return inWorker({ op: "matte", model, px: copy, w, h }, copy.buffer, progress, signal);
}

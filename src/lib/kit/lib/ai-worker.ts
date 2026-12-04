// The image AI off the page (see ai.ts): one job at a time; the models stay
// loaded until the page terminates the worker (Stop does).
import { upscale4, matte, type AiProgress } from "./ai-engine";

type Job = { id: number; op: "upscale"; px: Uint8ClampedArray; w: number; h: number } | { id: number; op: "matte"; model: "birefnet" | "modnet"; px: Uint8ClampedArray; w: number; h: number };

self.onmessage = async ({ data }: MessageEvent<Job>) => {
  const progress = (p: AiProgress) => self.postMessage({ id: data.id, progress: p });
  try {
    const out = data.op === "upscale" ? await upscale4(data.px, data.w, data.h, progress) : await matte(data.model, data.px, data.w, data.h, progress);
    (self as unknown as Worker).postMessage({ id: data.id, out }, [out.buffer]);
  } catch (e) {
    self.postMessage({ id: data.id, error: e instanceof Error ? e.message : String(e), missing: e instanceof Error && e.constructor.name === "MissingModel" });
  }
};

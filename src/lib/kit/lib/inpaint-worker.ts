// Inpainting (inpaint.ts) off the page, for the image editor (fills.ts): one job at a time.
import { inpaint, type InpaintMethod } from "./inpaint";

type Job = { id: number; px: Uint8ClampedArray; w: number; h: number; mask: Uint8Array; method: InpaintMethod };

self.onmessage = ({ data }: MessageEvent<Job>) => {
  try {
    const out = inpaint(data.px, data.w, data.h, data.mask, data.method, data.id);
    (self as unknown as Worker).postMessage({ id: data.id, out }, [out.buffer]);
  } catch (e) {
    self.postMessage({ id: data.id, error: e instanceof Error ? e.message : String(e) });
  }
};

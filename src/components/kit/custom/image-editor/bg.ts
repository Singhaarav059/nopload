// The subject of a picture as a mask the picture's size (white, its alpha the subject), found
// on this device by the same models the AI Background Remover uses. The model downloads once
// (only when the person asks for it) and is kept for offline use.
import { canvas, draw, pixels, put, resample, type Cv } from "@/lib/kit/lib/img";
import { aiMatte, isCached, matteSize, AI_SIZES, type AiProgress } from "@/lib/kit/lib/ai";

export type BgModel = "birefnet" | "modnet";
export const BG_SIZE = AI_SIZES;
export const bgCached = (m: BgModel) => isCached(m).catch(() => false);

export async function subjectMask(base: Cv, model: BgModel, progress: (p: AiProgress) => void, signal: AbortSignal): Promise<Cv> {
  const [mw, mh] = matteSize(model, base.width, base.height, 1024);
  const small = pixels(resample(base, mw, mh));
  const m = await aiMatte(model, small.data, mw, mh, progress, signal);
  const mc = canvas(mw, mh), md = new ImageData(mw, mh);
  for (let j = 0; j < m.length; j++) { md.data[j * 4] = md.data[j * 4 + 1] = md.data[j * 4 + 2] = 255; md.data[j * 4 + 3] = m[j]; }
  put(mc, md);
  // Back at the picture's size, so crop, turn and resize carry it exactly.
  return draw(mc, base.width, base.height);
}

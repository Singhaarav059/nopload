// A retyped line of a scanned page: the line's part of the scan, its old letters filled with the
// paper around them (inpainting, so stains, tint and texture carry on under them), the new
// words drawn in a matched font in the ink's colour, softened to the scan's own sharpness and
// given its grain. The result is a picture laid exactly over the old line.

import type { PDFDocumentProxy } from "pdfjs-dist";
import type { NewImage } from "@/lib/pdf/edit/types";
import { VENDOR } from "@/lib/vendor";

type Line = { box: [number, number, number, number]; size: number; ink: string; paper: string; family: string };
const DPI = 300;
const loaded = new Map<string, Promise<void>>();

async function face(family: string) {
  const fam = family === "tinos" || family === "cousine" ? family : "arimo";
  let p = loaded.get(fam);
  if (!p) {
    p = (async () => {
      const f = new FontFace(`AllKitScan-${fam}`, `url(${VENDOR}pdfa-fonts/${fam}-latin-400-normal.woff)`);
      await f.load();
      document.fonts.add(f);
    })().catch(() => {});
    loaded.set(fam, p);
  }
  await p;
  return `AllKitScan-${fam}`;
}

const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));

export async function scanPatch(doc: PDFDocumentProxy, pos: number, line: Line, text: string): Promise<NewImage> {
  const page = await doc.getPage(pos);
  const k = DPI / 72;
  const [x0, y0, x1, y1] = line.box;
  const vp = page.getViewport({ scale: k });
  const W = Math.max(4, Math.round((x1 - x0) * k)), H = Math.max(4, Math.round((y1 - y0) * k));
  const c = document.createElement("canvas");
  c.width = W; c.height = H;
  const ctx = c.getContext("2d", { willReadFrequently: true })!;
  // the line's region of the page
  const [vx, vy] = vp.convertToViewportPoint(x0, y1) as [number, number];
  await page.render({ canvas: c, canvasContext: ctx, viewport: vp, transform: [1, 0, 0, 1, -vx, -vy], background: "#fff" }).promise;
  const img = ctx.getImageData(0, 0, W, H);
  const px = img.data;
  const [pr, pg, pb] = rgb(line.paper), [ir, ig, ib] = rgb(line.ink);
  const paperL = 0.299 * pr + 0.587 * pg + 0.114 * pb, inkL = 0.299 * ir + 0.587 * ig + 0.114 * ib;
  const cut = (paperL + inkL) / 2 + (paperL - inkL) * 0.18;
  // the letters' pixels, grown by a little so their soft edges go too
  const mask = new Uint8Array(W * H);
  for (let i = 0; i < W * H; i++) {
    const l = 0.299 * px[i * 4] + 0.587 * px[i * 4 + 1] + 0.114 * px[i * 4 + 2];
    if (paperL > inkL ? l < cut : l > cut) mask[i] = 1;
  }
  const grow = Math.max(1, Math.round(k * 0.6));
  const grown = new Uint8Array(mask);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    if (!mask[y * W + x]) continue;
    for (let dy = -grow; dy <= grow; dy++) for (let dx = -grow; dx <= grow; dx++) {
      const yy = y + dy, xx = x + dx;
      if (yy >= 0 && yy < H && xx >= 0 && xx < W) grown[yy * W + xx] = 1;
    }
  }
  let filled: Uint8ClampedArray;
  try {
    const { inWorker } = await import("@/lib/kit/lib/fills");
    filled = await inWorker(new Uint8ClampedArray(px), W, H, grown, "auto");
  } catch {
    filled = new Uint8ClampedArray(px);
    for (let i = 0; i < W * H; i++) if (grown[i]) { filled[i * 4] = pr; filled[i * 4 + 1] = pg; filled[i * 4 + 2] = pb; }
  }
  ctx.putImageData(new ImageData(filled as Uint8ClampedArray<ArrayBuffer>, W, H), 0, 0);
  // the new words, on the old baseline, at the old size, squeezed only if they'd overflow
  const fam = await face(line.family);
  const sizePx = line.size * k;
  ctx.font = `${sizePx}px "${fam}"`;
  const w = ctx.measureText(text).width;
  const baseline = H - Math.max(1, (H - sizePx * 0.72) / 2) - sizePx * 0.05;
  ctx.save();
  ctx.filter = `blur(${Math.max(0.3, k * 0.12)}px)`;
  ctx.fillStyle = line.ink;
  const room = W - 4;
  if (w > room) { ctx.translate(2, 0); ctx.scale(room / w, 1); ctx.fillText(text, 0, baseline); }
  else ctx.fillText(text, 2, baseline);
  ctx.restore();
  // the scan's grain over the new letters
  const out = ctx.getImageData(0, 0, W, H);
  let seed = 1234567;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff - 0.5);
  for (let i = 0; i < W * H; i++) {
    const n = rnd() * 6;
    out.data[i * 4] += n; out.data[i * 4 + 1] += n; out.data[i * 4 + 2] += n;
  }
  ctx.putImageData(out, 0, 0);
  const blob: Blob = await new Promise((r) => c.toBlob((b) => r(b!), "image/jpeg", 0.92));
  c.width = c.height = 0;
  return { kind: "jpeg", bytes: new Uint8Array(await blob.arrayBuffer()), w: W, h: H };
}

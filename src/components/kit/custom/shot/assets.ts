// The editor's bitmaps, by id. Never changed once made (an edit makes a new one), so docs in the
// history can share them and undo is exact.
export type Bmp = OffscreenCanvas;
const table = new Map<string, Bmp>();
let n = 0;

export const asset = (id: string): Bmp => { const b = table.get(id); if (!b) throw new Error(`missing asset ${id}`); return b; };
export const has = (id: string) => table.has(id);
export function keep(b: Bmp, id = `a${Date.now().toString(36)}${(n++).toString(36)}`): string { table.set(id, b); return id; }

// A bitmap from RGBA pixels.
export function fromPixels(px: Uint8ClampedArray, w: number, h: number): Bmp {
  const c = new OffscreenCanvas(w, h);
  c.getContext("2d")!.putImageData(new ImageData(new Uint8ClampedArray(px), w, h), 0, 0);
  return c;
}
export function copyOf(src: CanvasImageSource & { width: number; height: number }): Bmp {
  const c = new OffscreenCanvas(src.width, src.height);
  c.getContext("2d")!.drawImage(src, 0, 0);
  return c;
}
export const toBlob = (id: string) => asset(id).convertToBlob({ type: "image/png" });
export async function fromBlob(id: string, b: Blob) {
  const bm = await createImageBitmap(b);
  table.set(id, copyOf(bm));
  bm.close();
}
// Pixels of a part of a bitmap.
export function pixelsOf(b: Bmp, r: { x: number; y: number; w: number; h: number }): Uint8ClampedArray {
  return b.getContext("2d", { willReadFrequently: true })!.getImageData(r.x, r.y, r.w, r.h).data;
}

// PDF to JPG: one picture per page, JPEG by default, PNG, WebP, AVIF, TIFF, BMP or GIF;
// a page range, a custom resolution, a width in pixels, grayscale and a clear background.
import { must } from "./lib.mjs";

const pics = (ext, n = 3) => (r) => {
  must(r.type === "zip" && r.entries.length === n, `${r.type} with ${r.entries?.length} files, expected ${n}`);
  must(r.entries.every((e) => e.ext === ext && e.bytes > 1000), `not all ${ext}: ${r.entries.map((e) => e.name)}`);
};
const spec = {
  slug: "pdf-to-jpg",
  files: ["report.pdf"],
  variants: {
    defaults: { check: pics("jpg") },
    png: { set: (h) => h.select("format", "png"), check: pics("png") },
    avif: { set: (h) => h.select("format", "avif"), check: pics("avif") },
    tiff: { set: (h) => h.select("format", "tiff"), check: pics("tiff") },
    bmp: { set: (h) => h.select("format", "bmp"), check: pics("bmp") },
    gif: { set: (h) => h.select("format", "gif"), check: pics("gif") },
    "800 px wide, grayscale": {
      set: async (h) => {
        await h.select("format", "png");
        await h.select("dpi", "width");
        await h.fill("pxWidth", "800");
        await h.toggle("grayPages");
      },
      check: (r) => {
        pics("png")(r);
        must(r.entries.every((e) => e.w === 800 && e.grey), `sizes ${r.entries.map((e) => `${e.w}×${e.h}${e.grey ? " grey" : " colour"}`)}`);
      },
    },
    "webp, pages 2-3 at 200 dpi, transparent": {
      set: async (h) => {
        await h.select("format", "webp");
        await h.select("dpi", "custom");
        await h.fill("customDpi", "200");
        await h.fill("pageRange", "2-3");
        await h.toggle("transparent");
      },
      check: pics("webp", 2),
    },
  },
};
export default spec;

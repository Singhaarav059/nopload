// The image AI (src/lib/kit/lib/ai-engine.ts) in Node, on the models
// scripts/vendor.mjs put in public/vendor: Real-ESRGAN enlarges × 4 without
// seams between its tiles, and both matting models find a subject on a busy
// background. Skips (and says so) when this install has no models.
import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { createCanvas } from "@napi-rs/canvas";
import { loadLib, vendorDir, check, eq } from "./lib/load.mjs";

const ai = await loadLib("kit/lib/ai-engine");
const dir = join(vendorDir, "models");
if (!existsSync(join(dir, "manifest.json"))) {
  console.log("skip  no AI models in this install (scripts/vendor.mjs couldn't download them)");
  process.exit(0);
}
ai.aiFiles.ort = (name) => join(vendorDir, "paddle", name);
ai.aiFiles.manifest = async () => JSON.parse(readFileSync(join(dir, "manifest.json"), "utf8"));
ai.aiFiles.part = async (name) => new Response(readFileSync(join(dir, name)));
ai.aiFiles.cache = async () => null;
globalThis.location ??= { origin: "http://localhost" };

const results = { failed: 0 };
const test = check(results);
const ok = (c, what) => { if (!c) throw new Error(what); };
const rgba = (w, h, paint) => { const c = createCanvas(w, h), g = c.getContext("2d"); paint(g, w, h); return new Uint8ClampedArray(g.getImageData(0, 0, w, h).data); };

await test("Real-ESRGAN: × 4, a small picture padded to one tile", async () => {
  const px = rgba(40, 30, (g, w, h) => { g.fillStyle = "#1e3a8a"; g.fillRect(0, 0, w, h); g.fillStyle = "#fde047"; g.fillRect(10, 8, 20, 14); });
  const out = await ai.upscale4(px, 40, 30);
  eq(out.length, 160 * 120 * 4, "size");
  const at = (x, y) => [...out.slice((y * 160 + x) * 4, (y * 160 + x) * 4 + 4)];
  const mid = at(80, 60), corner = at(4, 4);
  ok(mid[0] > 200 && mid[1] > 180 && mid[2] < 120, `yellow middle: ${mid}`);
  ok(corner[2] > 100 && corner[0] < 80, `blue corner: ${corner}`);
  eq(mid[3], 255, "opaque");
});

await test("Real-ESRGAN: many tiles, no seams, transparency kept", async () => {
  const w = 300, h = 200;
  const px = rgba(w, h, (g) => { const gr = g.createLinearGradient(0, 0, w, h); gr.addColorStop(0, "#dc2626"); gr.addColorStop(1, "#2563eb"); g.fillStyle = gr; g.fillRect(0, 0, w, h); });
  for (let y = 0; y < h; y++) for (let x = 0; x < 30; x++) px[(y * w + x) * 4 + 3] = 0; // a see-through band at the left
  let tiles = 0;
  const out = await ai.upscale4(px, w, h, (p) => { if (p.phase === "run") tiles = p.total; });
  eq(tiles, ai.tilesFor(w, h), "tiles reported");
  const W = w * 4;
  // A smooth gradient: neighbours across a tile edge differ no more than neighbours inside a tile.
  const diff = (x, y) => Math.abs(out[(y * W + x) * 4] - out[(y * W + x + 1) * 4]) + Math.abs(out[(y * W + x) * 4 + 2] - out[(y * W + x + 1) * 4 + 2]);
  let seam = 0, inside = 0;
  for (let y = 40; y < h * 4 - 40; y += 7) { seam = Math.max(seam, diff(112 * 4 - 1, y), diff(224 * 4 - 1, y)); inside = Math.max(inside, diff(60 * 4, y), diff(170 * 4, y)); }
  ok(seam <= inside + 6, `seam ${seam} vs inside ${inside}`);
  eq(out[(100 * W + 20) * 4 + 3], 0, "see-through band stays see-through");
  eq(out[(100 * W + 600) * 4 + 3], 255, "the rest stays opaque");
  return `${tiles} tiles, largest step at a seam ${seam}, inside ${inside}`;
});

// A disc on a busy striped backdrop: the subject is the disc.
const scene = (w, h) => rgba(w, h, (g) => {
  for (let x = 0; x < w; x += 16) { g.fillStyle = (x / 16) % 2 ? "#a3a3a3" : "#d4d4d4"; g.fillRect(x, 0, 16, h); }
  g.fillStyle = "#b91c1c"; g.beginPath(); g.arc(w / 2, h / 2, Math.min(w, h) * 0.28, 0, Math.PI * 2); g.fill();
  g.fillStyle = "#fef08a"; g.beginPath(); g.arc(w / 2 - w * 0.06, h / 2 - h * 0.06, Math.min(w, h) * 0.07, 0, Math.PI * 2); g.fill();
});
for (const [model, side] of [["birefnet", 512], ["modnet", 0]]) {
  await test(`${model}: finds the subject`, async () => {
    const [w, h] = ai.matteSize(model, 640, 480, side);
    if (model === "birefnet") eq(`${w}x${h}`, "512x512", "square input"); else eq(`${w}x${h}`, "672x512", "short side 512, multiples of 32");
    const m = await ai.matte(model, scene(w, h), w, h);
    eq(m.length, w * h, "mask size");
    const centre = m[Math.round(h / 2) * w + Math.round(w / 2 + w * 0.1)], corner = m[8 * w + 8];
    // MODNet is made for people: it is only asked to keep the disc above the backdrop.
    if (model === "birefnet") ok(centre > 200 && corner < 40, `centre ${centre}, corner ${corner}`);
    else ok(centre > corner, `centre ${centre}, corner ${corner}`);
    return `centre ${centre}, corner ${corner}`;
  });
}

console.log(results.failed ? `\n${results.failed} failed` : "\nall passed");
process.exit(results.failed ? 1 : 0);

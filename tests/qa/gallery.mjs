// The shared result gallery (src/components/ResultGallery.tsx), through the real UI.
//
//   node tests/qa/gallery.mjs [--browsers chromium] [--only <case regex>]
//
// Checks that what the gallery says is selected is exactly what lands in the
// ZIP, on a kit tool (Split Image) and a main PDF tool (PDF to JPG), at desktop
// and phone width (360 × 700). Pictures are drawn in the page, so the shared
// fixtures are never touched. Downloads are caught in the page (anchor clicks),
// never saved to disk. Results: tests/qa/.results/gallery-<browser>.json.
import { arg, base, engines, ensureServer, launch, must, recorder } from "./lib/common.mjs";

const only = arg("only") ? new RegExp(arg("only")) : null;
const server = await ensureServer();
const R = recorder("gallery");

// A PNG drawn in the page: stripes, so every tile differs.
const stripes = (page, w, h) => page.evaluate(async ([w, h]) => {
  const c = new OffscreenCanvas(w, h), g = c.getContext("2d");
  ["#d33", "#3a3", "#33d", "#dd3", "#3dd", "#d3d"].forEach((col, i) => { g.fillStyle = col; g.fillRect((i * w) / 6, 0, w / 6 + 1, h); });
  const b = await c.convertToBlob({ type: "image/png" });
  return btoa(String.fromCharCode(...new Uint8Array(await b.arrayBuffer())));
}, [w, h]).then((s) => Buffer.from(s, "base64"));

// Catch every save in the page: the blob behind each anchor click, read back as names.
const catchSaves = (page) => page.evaluate(() => {
  window.__saves = [];
  HTMLAnchorElement.prototype.click = function () { window.__saves.push(fetch(this.href).then((r) => r.blob()).then((blob) => ({ name: this.download, blob }))); };
});
// The names inside the last saved ZIP (central directory).
const lastZip = (page) => page.evaluate(async () => {
  const all = await Promise.all(window.__saves);
  const z = all.filter((s) => /\.zip$/i.test(s.name)).pop();
  if (!z) return null;
  const b = new Uint8Array(await z.blob.arrayBuffer()), v = new DataView(b.buffer);
  let e = b.length - 22;
  while (e >= 0 && v.getUint32(e, true) !== 0x06054b50) e--;
  const n = v.getUint16(e + 10, true);
  let p = v.getUint32(e + 16, true);
  const names = [];
  for (let i = 0; i < n; i++) {
    const nl = v.getUint16(p + 28, true), xl = v.getUint16(p + 30, true), cl = v.getUint16(p + 32, true);
    names.push(new TextDecoder().decode(b.subarray(p + 46, p + 46 + nl)));
    p += 46 + nl + xl + cl;
  }
  return { zip: z.name, names };
});

const count = async (page) => (await page.locator("[data-gallery-count]").innerText()).replace(/\s+/g, " ").trim();

async function splitImage(page) {
  await page.goto(`${base}/en/split-image`, { waitUntil: "load" });
  await page.waitForSelector('[data-kit-tool="split-image"]', { timeout: 20000 });
  await page.locator('input[type="file"]').first().setInputFiles({ name: "stripes.png", mimeType: "image/png", buffer: await stripes(page, 600, 200) });
  await page.waitForSelector("[data-result-gallery]", { timeout: 30000 });
  // 3 columns × 1 row by default: 3 tiles. Unselect the middle one.
  const items = page.locator("[data-gallery-item]");
  must((await items.count()) === 3, `expected 3 tiles, got ${await items.count()}`);
  await items.nth(1).locator("[data-gallery-check]").click();
  const said = await count(page);
  must(/2\D+3/.test(said), `count says "${said}"`);
  await catchSaves(page);
  await page.locator("[data-gallery-zip]").click();
  await page.waitForFunction(() => window.__saves.length > 0, null, { timeout: 30000 });
  const z = await lastZip(page);
  must(z && z.names.length === 2, `ZIP holds ${z?.names.length}: ${z?.names.join(", ")}`);
  const kept = [await items.nth(0).getAttribute("data-gallery-item"), await items.nth(2).getAttribute("data-gallery-item")];
  must(kept.every((n) => z.names.includes(n)), `ZIP ${z.names.join(", ")} ≠ selected ${kept.join(", ")}`);
  // Invert: only the middle one; select all: 3.
  await page.getByRole("button", { name: "Invert", exact: true }).click();
  must(/^1\D/.test(await count(page)), `after invert: ${await count(page)}`);
  await page.locator("[data-gallery-zip]").click();
  await page.waitForFunction(() => window.__saves.length > 1, null, { timeout: 30000 });
  const z2 = await lastZip(page);
  must(z2.names.length === 1 && z2.names[0] === (await items.nth(1).getAttribute("data-gallery-item")), `inverted ZIP: ${z2.names.join(", ")}`);
  // The lightbox opens on the clicked tile and steps with the arrow keys.
  await items.nth(0).locator("button").first().click();
  const dialog = page.getByRole("dialog");
  await dialog.waitFor({ timeout: 5000 });
  must((await dialog.innerText()).includes("1 / 3"), "lightbox position");
  await page.keyboard.press("ArrowRight");
  must((await dialog.innerText()).includes("2 / 3"), "arrow key didn't step");
  await page.keyboard.press("Escape");
  await dialog.waitFor({ state: "detached", timeout: 5000 });
  return `ZIP ${z.names.join(", ")} · inverted ${z2.names[0]}`;
}

async function pdfToJpg(page) {
  const pdf = Buffer.from(threePagePdf());
  await page.goto(`${base}/en/pdf-to-jpg`, { waitUntil: "load" });
  await page.locator('input[type="file"]').first().setInputFiles({ name: "three.pdf", mimeType: "application/pdf", buffer: pdf });
  const run = page.locator("main aside.card button.btn-primary").first();
  await run.waitFor({ timeout: 30000 });
  await run.click();
  await page.waitForSelector("[data-result-gallery]", { timeout: 60000 });
  const items = page.locator("[data-gallery-item]");
  must((await items.count()) === 3, `expected 3 pages, got ${await items.count()}`);
  await page.getByRole("button", { name: "None", exact: true }).click();
  await items.nth(2).locator("[data-gallery-check]").click();
  must(/^1\D/.test(await count(page)), `count: ${await count(page)}`);
  await catchSaves(page);
  await page.locator("[data-gallery-zip]").click();
  await page.waitForFunction(() => window.__saves.length > 0, null, { timeout: 30000 });
  const z = await lastZip(page);
  must(z.names.length === 1 && z.names[0] === (await items.nth(2).getAttribute("data-gallery-item")), `ZIP: ${z.names.join(", ")}`);
  return `ZIP ${z.names[0]}`;
}

// The smallest valid 3-page PDF, with an xref table that has the right offsets.
function threePagePdf() {
  const objs = ["<< /Type /Catalog /Pages 2 0 R >>", "<< /Type /Pages /Kids [3 0 R 4 0 R 5 0 R] /Count 3 >>"];
  for (let i = 0; i < 3; i++) objs.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] /Contents ${6 + i} 0 R >>`);
  for (let i = 0; i < 3; i++) { const s = `0 ${0.3 * i} 0.8 rg 20 20 160 160 re f`; objs.push(`<< /Length ${s.length} >>\nstream\n${s}\nendstream`); }
  let out = "%PDF-1.4\n";
  const offs = objs.map((o, i) => { const at = out.length; out += `${i + 1} 0 obj\n${o}\nendobj\n`; return at; });
  const x = out.length;
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offs.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("")}trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${x}\n%%EOF\n`;
  return new TextEncoder().encode(out);
}

const CASES = [
  ["split-image desktop", splitImage, { width: 1280, height: 900 }],
  ["split-image phone", splitImage, { width: 360, height: 700 }],
  ["pdf-to-jpg desktop", pdfToJpg, { width: 1280, height: 900 }],
  ["pdf-to-jpg phone", pdfToJpg, { width: 360, height: 700 }],
];

for (const engine of engines()) {
  const browser = await launch(engine);
  for (const [name, fn, viewport] of CASES.filter(([n]) => !only || only.test(n))) {
    await R.test(engine, name, async () => {
      const ctx = await browser.newContext({ viewport, ...(viewport.width < 500 ? { isMobile: engine !== "firefox", hasTouch: true } : {}) });
      const page = await ctx.newPage();
      const errors = [];
      page.on("pageerror", (e) => errors.push(e.message.slice(0, 160)));
      try {
        const detail = await fn(page);
        // No sideways scrolling at phone width.
        if (viewport.width < 500) {
          const wide = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
          must(wide <= 1, `page scrolls sideways by ${wide}px at ${viewport.width}px`);
        }
        must(!errors.length, `page errors: ${errors.join(" | ")}`);
        return { ok: true, detail };
      } finally { await ctx.close(); }
    });
  }
  await browser.close();
}
process.exitCode = R.finish() ? 1 : 0;
server?.kill();

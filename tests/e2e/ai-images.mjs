// AI Background Remover and AI Image Upscaler (src/lib/kit/images.ts on
// src/lib/kit/lib/ai-engine.ts): each control does what it says, the models
// come from this site only, and a second run uses the copy kept on the device.
//
//   node tests/e2e/ai-images.mjs [chromium] [firefox] [webkit]   (see kit.mjs)
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createCanvas } from "@napi-rs/canvas";
import { base, open, suite } from "./kit.mjs";

const dir = mkdtempSync(join(tmpdir(), "e2e-ai-"));
// A red disc on a busy striped backdrop, and a tiny label to enlarge.
const scene = join(dir, "scene.png"), small = join(dir, "small.png");
{
  const w = 640, h = 480, c = createCanvas(w, h), g = c.getContext("2d");
  for (let x = 0; x < w; x += 16) { g.fillStyle = (x / 16) % 2 ? "#a3a3a3" : "#d4d4d4"; g.fillRect(x, 0, 16, h); }
  g.fillStyle = "#b91c1c"; g.beginPath(); g.arc(w / 2, h / 2, 134, 0, 7); g.fill();
  g.fillStyle = "#fef08a"; g.beginPath(); g.arc(w / 2 - 38, h / 2 - 29, 34, 0, 7); g.fill();
  writeFileSync(scene, c.toBuffer("image/png"));
  const s = createCanvas(60, 40), q = s.getContext("2d");
  q.fillStyle = "#1e3a8a"; q.fillRect(0, 0, 60, 40); q.fillStyle = "#fde047"; q.font = "bold 24px sans-serif"; q.fillText("Hi", 14, 30);
  writeFileSync(small, s.toBuffer("image/png"));
}

// Sets controls by their visible label: sliders by name, selects and switches by the label around them.
async function set(page, values) {
  for (const [label, v] of values) {
    const box = page.getByRole("combobox", { name: label, exact: true });
    if (await box.count()) { await box.first().selectOption(String(v)); continue; }
    const slider = page.getByRole("slider", { name: new RegExp(`^${label}`) });
    if (await slider.count()) { await slider.first().fill(String(v)); continue; }
    const el = page.locator("[data-kit-tool] label").filter({ hasText: new RegExp(`^${label}`) }).first().locator("select, input").first();
    if ((await el.evaluate((e) => e.tagName)) === "SELECT") await el.selectOption(String(v));
    else if ((await el.getAttribute("type")) === "checkbox") await el.setChecked(!!v);
    else await el.fill(String(v));
  }
}

// Runs the tool and reads the result picture: its size and the colour at a few points.
async function run(page, slug, file, values = []) {
  await open(page, `/en/${slug}`);
  await page.locator("[data-kit-tool] input[type=file]").first().setInputFiles(file);
  if (slug === "ai-background-remover") await page.getByRole("button", { name: /^Remove background$/ }).waitFor();
  await set(page, values);
  if (slug === "ai-background-remover") {
    await page.getByRole("button", { name: /^Remove background$/ }).click();
    const save = page.getByRole("button", { name: "Save PNG", exact: true });
    const problem = page.locator("[data-kit-tool] section[aria-live] [role=alert]");
    await save.or(problem).first().waitFor({ timeout: 240000 });
    if (await problem.count()) throw new Error(await problem.first().innerText());
    await save.click();
    const downloadButton = page.locator("[data-kit-tool] section[aria-live]").getByRole("button", { name: "Download", exact: true });
    await downloadButton.or(problem).first().waitFor({ timeout: 30000 });
    if (await problem.count()) throw new Error(await problem.first().innerText());
    const [download] = await Promise.all([page.waitForEvent("download"), downloadButton.click()]);
    const data = readFileSync(await download.path(), "base64");
    return page.evaluate(async (b64) => {
      const bitmap = await createImageBitmap(await (await fetch(`data:image/png;base64,${b64}`)).blob());
      const c = new OffscreenCanvas(bitmap.width, bitmap.height), g = c.getContext("2d");
      g.drawImage(bitmap, 0, 0);
      const at = (x, y) => [...g.getImageData(Math.floor(x * c.width), Math.floor(y * c.height), 1, 1).data];
      return { w: c.width, h: c.height, subject: at(0.6, 0.5), corner: at(0.02, 0.02) };
    }, data);
  }
  await page.locator("[data-kit-run]").click();
  await page.waitForFunction(() => { const s = document.querySelector("[data-kit-tool] section[aria-live]"); return s && s.getAttribute("aria-busy") !== "true" && s.querySelector("img,[role=alert]"); }, null, { timeout: 240000 });
  return page.evaluate(async () => {
    const s = document.querySelector("[data-kit-tool] section[aria-live]");
    const img = s.querySelector("img");
    if (!img) throw new Error(s.innerText.replace(/\s+/g, " "));
    await img.decode();
    const c = document.createElement("canvas"); c.width = img.naturalWidth; c.height = img.naturalHeight;
    const g = c.getContext("2d"); g.drawImage(img, 0, 0);
    const at = (x, y) => [...g.getImageData(Math.floor(x * c.width), Math.floor(y * c.height), 1, 1).data];
    return { w: c.width, h: c.height, subject: at(0.6, 0.5), corner: at(0.02, 0.02) };
  });
}
const must = (ok, what) => { if (!ok) throw new Error(what); };
const show = (r) => `${r.w}×${r.h} subject ${r.subject} corner ${r.corner}`;

await suite(async ({ browser, test }) => {
  const ctx = await browser.newContext({ locale: "en-US", viewport: { width: 1280, height: 900 } });
  const page = await ctx.newPage();
  const fetched = [];
  page.on("request", (r) => fetched.push(r.url()));

  await test("remover: transparent, model from this site", async () => {
    const r = await run(page, "ai-background-remover", scene, [["Detail", "512"]]);
    must(r.w === 640 && r.h === 480 && r.subject[0] > 150 && r.subject[3] === 255 && r.corner[3] === 0, show(r));
    const models = fetched.filter((u) => u.includes("/models/"));
    must(models.length && models.every((u) => u.startsWith(base)), `model requests: ${models.slice(0, 3)}`);
    return show(r);
  });
  await test("remover: second run uses the kept model", async () => {
    fetched.length = 0;
    const r = await run(page, "ai-background-remover", scene, [["Detail", "512"], ["Background", "color"], ["Colour", "#00ff00"]]);
    must(!fetched.some((u) => /\.onnx\.\d\d$/.test(u)), "model fetched again");
    must(r.corner[1] > 200 && r.corner[0] < 60 && r.corner[3] === 255 && r.subject[0] > 150, show(r));
    return show(r);
  });
  await test("remover: blurred photo behind", async () => {
    const r = await run(page, "ai-background-remover", scene, [["Detail", "512"], ["Background", "blur"]]);
    must(r.corner[3] === 255 && r.corner[0] > 120 && r.subject[0] > 150, show(r));
    return show(r);
  });
  await test("remover: mask only, people model", async () => {
    const r = await run(page, "ai-background-remover", scene, [["Subject", "people"], ["Background", "mask"]]);
    must(r.corner[3] === 255 && r.corner[0] === r.corner[1] && r.corner[0] < r.subject[0], show(r));
    return show(r);
  });
  await test("remover: crop to subject, shrink edge", async () => {
    const r = await run(page, "ai-background-remover", scene, [["Detail", "512"], ["Crop to the subject", true], ["Grow or shrink", "-3"]]);
    must(r.w > 250 && r.w < 320 && Math.abs(r.w - r.h) < 8 && r.subject[3] === 255, show(r));
    return show(r);
  });
  await test("upscaler: 2× default", async () => {
    const r = await run(page, "ai-image-upscaler", small);
    must(r.w === 120 && r.h === 80 && r.corner[2] > 100, show(r));
    return show(r);
  });
  await test("upscaler: 8× is two passes", async () => {
    const r = await run(page, "ai-image-upscaler", small, [["Scale", "8"]]);
    must(r.w === 480 && r.h === 320, show(r));
    return show(r);
  });
  await test("upscaler: to a width, half strength", async () => {
    const r = await run(page, "ai-image-upscaler", small, [["Enlarge", "width"], ["Width", "150"], ["AI strength", "50"]]);
    must(r.w === 150 && r.h === 100, show(r));
    return show(r);
  });
  await test("upscaler: smaller than the picture says so", async () => {
    const msg = await run(page, "ai-image-upscaler", small, [["Enlarge", "width"], ["Width", "40"]]).then(() => "", (e) => e.message);
    must(/only enlarges/.test(msg), msg || "no error");
    return msg.slice(0, 80);
  });
  await ctx.close();
});

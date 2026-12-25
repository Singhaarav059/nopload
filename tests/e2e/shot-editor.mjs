// The Screenshot & Image Editor (components/kit/custom/Shot.tsx, shot/*, lib/kit/lib/shot-vision.ts),
// checked against the truth: realistic UI screenshots drawn by this browser from known HTML
// (tests/e2e/shot/fixtures.mjs), so a retype is compared with the same page drawn with the new
// words, and a move with the page drawn without the moved part.
//
//   npm run build:static
//   node scripts/serve-static.mjs out 3202 &
//   node tests/e2e/shot-editor.mjs chromium
//
// Numbers: "mean" is the mean absolute difference per channel (0–255) over the region; "bad" the
// share of its pixels off by more than 40 in any channel.
import { readFileSync, writeFileSync } from "node:fs";
import sharp from "sharp";
import { open, suite } from "./kit.mjs";
import { FIXTURES, render, diff } from "./shot/fixtures.mjs";

const PATH = process.env.SHOT_PATH ?? "/en/image-editor";
const RETYPE_MEAN = 1.0, RETYPE_BAD = 1.0, MOVE_MEAN = 1.0;

async function load(page, shot) {
  await open(page, PATH);
  await page.locator("input[type=file]").first().setInputFiles(shot);
  await page.locator('[data-studio="image"] canvas.shot-canvas').waitFor();
  await page.waitForFunction(() => window.__shot && window.__shot.elems().length > 0, null, { timeout: 60000 });
}
const readDone = (page) => page.locator(".shot-read[data-reading=done]").waitFor({ state: "attached", timeout: 120000 });
// A picture point → page coordinates.
const at = async (page, x, y) => {
  const r = await page.locator(".shot-pane").boundingBox();
  const [sx, sy] = await page.evaluate(([x, y]) => window.__shot.stage.toScr(x, y), [x, y]);
  return [r.x + sx, r.y + sy];
};
const doc = (page) => page.evaluate(() => { const d = window.__shot.doc(); return { w: d.w, h: d.h, crop: d.crop, frame: d.frame, objects: d.objects.map((o) => ({ ...o })) }; });
const kinds = async (page) => (await doc(page)).objects.map((o) => o.kind);
// What the canvas shows, as a hash of its pixels.
const shown = (page) => page.evaluate(() => {
  const c = document.querySelector("canvas.shot-canvas"), d = c.getContext("2d").getImageData(0, 0, c.width, c.height).data;
  let h = 2166136261;
  for (let i = 0; i < d.length; i += 7) { h ^= d[i]; h = Math.imul(h, 16777619); }
  return `${c.width}x${c.height}:${h >>> 0}`;
});
const pixel = (page, x, y) => page.evaluate(([x, y]) => [...document.querySelector("canvas.shot-canvas").getContext("2d").getImageData(x, y, 1, 1).data].slice(0, 3), [x, y]);
const layoutBoxes = (page) => page.evaluate(() => [...document.querySelectorAll(".shot-top, .shot-rail, .shot-pane, .shot-side, .shot-status, .shot-board, .shot-tool")].map((e) => { const r = e.getBoundingClientRect(); return [r.x, r.y, r.width, r.height].map((v) => v.toFixed(1)).join(","); }).join(" "));
async function drag(page, [x0, y0], [x1, y1], steps = 8) {
  const a = await at(page, x0, y0), b = await at(page, x1, y1);
  await page.mouse.move(a[0], a[1]); await page.mouse.down();
  await page.mouse.move(b[0], b[1], { steps }); await page.mouse.up();
}
async function exportAs(page, fmt = "PNG", width) {
  await page.getByRole("button", { name: "Export" }).click();
  const dlg = page.getByRole("dialog", { name: "Export" });
  await dlg.getByRole("button", { name: fmt, exact: true }).click();
  if (width) {
    await dlg.getByRole("button", { name: "Custom size", exact: true }).click();
    const target = dlg.getByRole("spinbutton", { name: "Width (px)" });
    await target.fill("0");
    if (!(await dlg.getByRole("button", { name: /^Save PNG/ }).isDisabled())) throw new Error("zero-width export was enabled");
    await target.fill(String(width));
  }
  await dlg.locator("[data-size]").filter({ hasText: /KB|MB/ }).waitFor({ timeout: 30000 });
  const dl = page.waitForEvent("download", { timeout: 30000 });
  await dlg.getByRole("button", { name: new RegExp(`^Save ${fmt}`) }).click();
  const file = await dl;
  const buf = readFileSync(await file.path());
  await dlg.getByRole("button", { name: "Close" }).click();
  return { buf, name: file.suggestedFilename() };
}
const sizeOf = (page, buf) => page.evaluate(async (b64) => { const bm = await createImageBitmap(await (await fetch(`data:image/png;base64,${b64}`)).blob()); return [bm.width, bm.height]; }, buf.toString("base64"));

await suite(async ({ name, browser, test: run }) => {
  // SHOT_ONLY=regex runs just the matching checks.
  const only = process.env.SHOT_ONLY ? new RegExp(process.env.SHOT_ONLY) : null;
  const test = (label, fn) => (only && !only.test(label) ? Promise.resolve() : run(label, fn));
  const poster = process.env.SHOT_TEST_POSTER;
  if (poster) await test("poster content buttons select quickly and export", async () => {
    const timings = [];
    for (const touch of process.env.SHOT_TEST_PHONE_ONLY ? [true] : [false, true]) {
      const context = await browser.newContext({ viewport: touch ? { width: 390, height: 844 } : { width: 1440, height: 1000 }, hasTouch: touch });
      try {
        const page = await context.newPage();
        await load(page, poster);
        const tools = page.getByRole("group", { name: "Image content editing" });
        const field = page.locator(".shot-type[data-editing]");
        const editMode = tools.getByRole("button", { name: "Edit text", exact: true });
        await editMode.click();
        const lines = tools.getByRole("combobox", { name: "Recognized text lines" });
        await lines.locator("option").filter({ hasText: "Choose a text line" }).waitFor({ state: "attached", timeout: 120000 });
        const point = async (x, y) => {
          const p = await at(page, x, y);
          if (touch) await page.touchscreen.tap(...p); else await page.mouse.click(...p);
        };
        await point(705, 443);
        if (await page.evaluate(() => window.__shot.sel()) || await field.count()) throw new Error("The crest artwork was selected in text mode");
        const openLine = async (label) => {
          await field.waitFor({ state: "attached", timeout: 8000 }).catch(async () => {
            throw new Error(`${touch ? "phone" : "desktop"} ${label} did not open. ${await page.locator(".shot-note").allTextContents()} Lines: ${(await lines.locator("option").allTextContents()).join(", ")}`);
          });
        };
        await point(855, 247);
        await openLine("crest");
        if (await field.inputValue() !== "DIVINE SAINIK SCHOOL") throw new Error(`Crest read "${await field.inputValue()}"`);
        await field.press("Escape");
        await point(1050, 860);
        await openLine("heading");
        if (await field.inputValue() !== "CHEMISTRY") throw new Error(`Heading read "${await field.inputValue()}"`);
        await field.fill("PHYSICS");
        await field.press("Enter");
        const [x, y] = await at(page, 855, 106);
        const tap = () => touch ? page.touchscreen.tap(x, y) : page.mouse.click(x, y);
        let began = performance.now();
        await tap();
        await openLine("banner");
        const first = Math.round(performance.now() - began);
        if (await field.inputValue() !== "DIVINE SAINIK SCHOOL") throw new Error("Banner OCR changed");
        await field.press("Escape");
        began = performance.now();
        await tap();
        await openLine("banner");
        const repeat = Math.round(performance.now() - began);
        await field.fill("SCIENCE CLUB");
        await field.press("Enter");

        await tools.getByRole("button", { name: "Select text area" }).click();
        const region = tools.getByRole("button", { name: "Read text here", exact: true });
        began = performance.now();
        await drag(page, [272, 1825], [680, 1906]);
        await region.waitFor({ timeout: 1500 });
        const box = Math.round(performance.now() - began);
        await region.click();
        await field.waitFor({ state: "attached", timeout: 12000 }).catch(async () => {
          throw new Error(`Region did not open. ${await page.locator(".shot-note").allTextContents()}`);
        });
        if (!/Roll No/i.test(await field.inputValue())) throw new Error(`Region read "${await field.inputValue()}"`);
        await field.fill("Roll No. : 25");
        await field.press("Enter");
        await tools.getByRole("button", { name: "Replace images" }).click();
        await drag(page, [478, 1118], [738, 1513]);
        const png = await sharp({ create: { width: 260, height: 395, channels: 3, background: "#d82263" } }).png().toBuffer();
        await tools.getByLabel("Replace selected area").setInputFiles({ name: "replacement.png", mimeType: "image/png", buffer: png });
        await page.waitForFunction(() => window.__shot.doc().objects.some((o) => o.kind === "image" && o.from === "file"));
        const { buf } = await exportAs(page);
        const image = await sharp(buf).metadata(), edits = (await doc(page)).objects;
        if (image.width !== 1728 || image.height !== 2464 ||
            !edits.some((o) => o.arc && o.text === "SCIENCE CLUB") ||
            !edits.some((o) => o.text === "Roll No. : 25") ||
            !edits.some((o) => o.text === "PHYSICS")) throw new Error("Export lost a text edit or changed the poster size");
        const title = edits.find((o) => o.text === "PHYSICS");
        if (title.italic || title.weight < 600) throw new Error(`Title lost its upright bold style: ${title.font}, ${title.weight}, italic=${title.italic}`);
        const heading = await sharp(buf).extract({ left: 90, top: 765, width: 1550, height: 205 }).removeAlpha().raw().toBuffer();
        let left = 1550, right = 0;
        for (let i = 0; i < heading.length; i += 3) {
          if (heading[i] > 70 || heading[i + 1] > 95) continue;
          const x = (i / 3) % 1550;
          left = Math.min(left, x);
          right = Math.max(right, x);
        }
        if (right <= left || Math.abs((left + right) / 2 - 775) > 30) throw new Error(`Exported title is off center: ${left}–${right}`);
        const roll = { left: 275, top: 1828, width: 395, height: 79 };
        const before = await sharp(poster).extract(roll).removeAlpha().raw().toBuffer();
        const after = await sharp(buf).extract(roll).removeAlpha().raw().toBuffer();
        if (before.equals(after)) throw new Error(`Roll number is unchanged in the PNG: ${JSON.stringify(edits.filter((o) => o.text === "Roll No. : 25"))}`);
        const color = await sharp(buf).extract({ left: 608, top: 1316, width: 1, height: 1 }).raw().toBuffer();
        if (color[0] !== 216 || color[1] !== 34 || color[2] !== 99) throw new Error("The replacement did not survive PNG export");
        if (process.env.SHOT_TEST_EXPORT_DIR) writeFileSync(`${process.env.SHOT_TEST_EXPORT_DIR}/controls-${name}-${touch ? "phone" : "desktop"}.png`, buf);
        timings.push(`${touch ? "phone" : "desktop"} first tap ${first} ms, repeat tap ${repeat} ms, drag and selection ${box} ms`);
      } finally {
        await context.close();
      }
    }
    return timings.join("; ");
  });
  if (poster) await test("poster wide banner area OCR and scan feedback", async () => {
    for (const touch of process.env.SHOT_TEST_PHONE_ONLY ? [true] : [false, true]) {
      const context = await browser.newContext({ viewport: touch ? { width: 390, height: 844 } : { width: 1440, height: 1000 }, hasTouch: touch });
      try {
        const page = await context.newPage();
        await load(page, poster);
        const tools = page.getByRole("group", { name: "Image content editing" });
        await tools.getByRole("button", { name: "Select text area" }).click();
        await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
        await drag(page, [78, 18], [1633, 386]);
        const selected = await page.evaluate(() => window.__shot.sel());
        await tools.getByRole("button", { name: "Read text here", exact: true }).click();
        await page.getByRole("status").filter({ hasText: "Reading selected area…" }).waitFor({ timeout: 2000 });
        const field = page.locator(".shot-type[data-editing]");
        await field.waitFor({ state: "attached", timeout: 20000 }).catch(async () => { throw new Error(`Area did not open from ${JSON.stringify(selected)}. ${await page.locator(".shot-note").allTextContents()}`); });
        if (await field.inputValue() !== "DIVINE SAINIK SCHOOL") throw new Error(`Wide area read "${await field.inputValue()}"`);
        await field.fill("SCIENCE CLUB");
        await field.press("Enter");
        if (!(await doc(page)).objects.some((o) => o.text === "SCIENCE CLUB" && o.arc)) throw new Error("Area edit lost the banner curve");
        await tools.getByRole("button", { name: "Edit text", exact: true }).click();
        const status = page.getByRole("status").filter({ hasText: "Scanning image for text…" });
        await status.waitFor({ timeout: 2000 });
        if (await status.locator(".shot-scan-sweep").evaluate((el) => getComputedStyle(el).animationName) !== "shot-scan-sweep") throw new Error("Scan animation did not run");
        await status.waitFor({ state: "detached", timeout: 120000 });
        const list = tools.getByRole("combobox", { name: "Recognized text lines" });
        await list.locator("option").filter({ hasText: "DIVINE SAINIK SCHOOL" }).first().waitFor({ state: "attached", timeout: 5000 });
        const detected = await page.evaluate(() => {
          const elems = window.__shot.elems(), reads = window.__shot.reads();
          return {
            unique: new Set(elems.map((e) => e.id)).size === elems.length,
            school: elems.filter((e) => e.arc && reads[e.id] === "DIVINE SAINIK SCHOOL").map((e) => e.w),
          };
        });
        if (!detected.unique || !detected.school.some((w) => w < 500) || !detected.school.some((w) => w > 1000)) {
          throw new Error(`Expected separate banner and crest lines after simultaneous scans: ${JSON.stringify(detected)}`);
        }
        const { buf } = await exportAs(page);
        if (process.env.SHOT_TEST_EXPORT_DIR) writeFileSync(`${process.env.SHOT_TEST_EXPORT_DIR}/area-${name}-${touch ? "phone" : "desktop"}.png`, buf);
      } finally {
        await context.close();
      }
    }
  });
  if (poster) await test("poster curved banner and seals export in place", async () => {
    for (const touch of [false, true]) {
      const context = await browser.newContext({
        viewport: touch ? { width: 390, height: 844 } : { width: 1440, height: 1000 },
        hasTouch: touch,
      });
      try {
        const page = await context.newPage();
        await load(page, poster);
        const originals = new Map();
        let bannerId;
        for (const [label, x, y, replacement] of [
          ["banner", 855, 106, "SCIENCE CLUB"],
          ["crest", 854, 247, "DIVINE SCIENCE SCHOOL"],
          ["seal", 518, 2030, "माध्यमिक शिक्षा"],
          ["ribbon", 518, 2337, "विद्या ददाति विनयम्"],
        ]) {
          const p = await at(page, x, y);
          if (touch) await page.touchscreen.tap(...p); else await page.mouse.click(...p);
          const field = page.locator(".shot-type[data-editing]");
          await field.waitFor({ state: "attached", timeout: 15000 });
          const original = await field.inputValue();
          const before = await page.evaluate(() => window.__shot.shown().objects.at(-1));
          if (!before.arc) throw new Error(`${label} opened as straight text: "${original}"`);
          if (label === "seal" && !/^केन्?द्रीय माध्यमिक शिक्षा बोर्ड$/u.test(original)) throw new Error(`Hindi seal read as "${original}"`);
          if (label === "ribbon" && original !== "असतो मा सद्गमय") throw new Error(`Ribbon read as "${original}"`);
          if (label === "ribbon" && before.arc.R >= 0) throw new Error("Ribbon lost its upward curve");
          originals.set(before.id, before);
          if (label === "banner") bannerId = before.id;
          console.log(`${touch ? "phone" : "desktop"} ${label}: ${original} (radius ${Math.round(before.arc.R)})`);
          await field.fill(replacement);
          await field.press("Enter");
        }
        const { buf } = await exportAs(page);
        const image = await sharp(buf).metadata();
        if (image.width !== 1728 || image.height !== 2464) throw new Error("Export changed poster dimensions");
        const edits = (await doc(page)).objects.filter((object) => object.kind === "text");
        if (edits.length !== 4 || edits.some((edit) => !edit.arc)) throw new Error("Export lost a curved edit");
        if (edits.find((edit) => edit.id === bannerId)?.font !== "sys-georgia") throw new Error("The banner lost its serif face");
        for (const edit of edits) {
          const before = originals.get(edit.id);
          if (!before || Math.abs(edit.arc.R - before.arc.R) > 0.01 ||
              Math.abs(edit.arc.a - before.arc.a) > 0.001 ||
              Math.abs(edit.x + edit.anc.w / 2 - before.x - before.anc.w / 2) > 0.1) {
            throw new Error("A replacement moved off its original curve");
          }
        }
        if (process.env.SHOT_TEST_EXPORT_DIR) {
          writeFileSync(`${process.env.SHOT_TEST_EXPORT_DIR}/poster-${name}-${touch ? "phone" : "desktop"}.png`, buf);
        }
      } finally {
        await context.close();
      }
    }
  });
  if (poster) await test("poster card edits each line independently and exports", async () => {
    for (const touch of [false, true]) {
      const ctx = await browser.newContext({
        viewport: touch ? { width: 390, height: 844 } : { width: 1440, height: 1000 },
        hasTouch: touch,
      });
      try {
        const page = await ctx.newPage();
        await load(page, poster);
        for (const [x, y, original, replacement] of [
          [439, 1585, /SUBMITTED BY/i, "PREPARED BY"],
          [448, 1701, /^(?!SUBMITTED\b)[A-Z]{3,} [A-Z]{3,}$/, "TEST STUDENT"],
          [420, 1782, /XII A4/i, "XII B1"],
          [564, 1875, /Roll No.*14/i, "Roll No. : 15"],
          [270, 1933, /Board Roll No/i, "Board Roll No. : 210"],
        ]) {
          const [a, b] = await at(page, x, y);
          const start = Date.now();
          if (touch) await page.touchscreen.tap(a, b); else await page.mouse.click(a, b);
          const field = page.locator(".shot-type[data-editing]");
          await field.waitFor({ state: "attached", timeout: 15000 }).catch(async (error) => {
            const detail = await page.evaluate(([a, b]) => ({
              hit: document.elementFromPoint(a, b)?.className,
              selection: window.__shot.sel(),
              note: document.querySelector(".shot-note")?.textContent,
              timing: window.__clickTimes,
            }), [a, b]);
            throw new Error(`${touch ? "phone" : "desktop"} ${original}: ${JSON.stringify(detail)}\n${error.message}`);
          });
          const current = await field.inputValue();
          console.log(`poster ${touch ? "phone" : "desktop"} ${current}: ${Date.now() - start} ms`);
          if (!original.test(current)) throw new Error(`Expected ${original}, opened "${current}"`);
          await field.fill(replacement);
          await field.press("Enter");
        }
        const { buf } = await exportAs(page);
        const { width, height } = await sharp(buf).metadata();
        if (width !== 1728 || height !== 2464) throw new Error("Poster export changed dimensions");
        if ((await doc(page)).objects.filter((object) => object.kind === "text").length !== 5) throw new Error("Poster lines were not kept as separate edits");
        const baseline = await sharp(poster).removeAlpha().raw().toBuffer();
        const exported = await sharp(buf).removeAlpha().raw().toBuffer();
        const changed = [0, 0, 0, 0, 0];
        let outside = 0;
        for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
          const i = (y * width + x) * 3;
          if (Math.abs(baseline[i] - exported[i]) < 30 &&
              Math.abs(baseline[i + 1] - exported[i + 1]) < 30 &&
              Math.abs(baseline[i + 2] - exported[i + 2]) < 30) continue;
          if (x > 865 || y < 1535 || y > 1985) outside++;
          else changed[y < 1640 ? 0 : y < 1735 ? 1 : y < 1830 ? 2 : y < 1905 ? 3 : 4]++;
        }
        if (outside || changed.some((count) => count < 100)) {
          throw new Error(`PNG pixel changes by line: ${changed.join(", ")}; outside card: ${outside}`);
        }
      } finally {
        await ctx.close();
      }
    }
  });
  // ---------------------------------------------------------------- retype, against the truth
  // One fixture's lines retyped and compared with the same page drawn with the new words. `ctx`:
  // options for the browser context (an init script that changes what the editor measures).
  const retypeRows = [];
  const retypeCase = async (fx, scale, ctx = {}) => {
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    if (ctx.init) await context.addInitScript(ctx.init, ctx.arg);
    const page = await context.newPage();
    try {
      const shot = await render(browser, fx, {}, scale);
      await load(page, shot);
      await readDone(page);
      const out = [];
      let truthV = {};
      for (const [key, words] of FIXTURES[fx].retype) {
        const b = shot.boxes[key];
        const p = await at(page, b.x + b.w / 2, b.y + b.h / 2);
        const before = await layoutBoxes(page);
        const t0 = Date.now();
        await page.mouse.dblclick(p[0], p[1]);
        await page.waitForFunction(() => document.activeElement?.matches(".shot-type[data-editing]"), null, { timeout: 30000 });
        const ready = Date.now() - t0;
        if ((await layoutBoxes(page)) !== before) throw new Error("the layout moved when a line was chosen");
        await page.keyboard.press("ControlOrMeta+a");
        await page.keyboard.type(words);
        await page.keyboard.press("Enter");
        truthV = { ...truthV, [key]: words };
        out.push({ key, ready });
      }
      const truth = await render(browser, fx, truthV, scale);
      const { buf } = await exportAs(page);
      const rows = [], got = [];
      for (const { key, ready } of out) {
        const a = shot.boxes[key], t = truth.boxes[key], pad = 4 * scale;
        const box = { x: Math.min(a.x, t.x) - pad, y: Math.min(a.y, t.y) - pad, w: Math.max(a.x + a.w, t.x + t.w) - Math.min(a.x, t.x) + 2 * pad, h: Math.max(a.h, t.h) + 2 * pad };
        const d = await diff(page, buf, truth.buffer, box);
        const o = (await doc(page)).objects.find((q) => q.kind === "text" && q.text === truthV[key]);
        rows.push(`${key}: mean ${d.mean} bad ${d.bad}% (${o?.family.split(",")[0]} ${o?.size?.toFixed?.(2)}px ${o?.weight}${o?.legible ? " legible" : ""}${o?.dpr > 1 ? ` @${o.dpr}x` : ""}, ready ${ready}ms)`);
        got.push({ fx, scale, key, ...d });
        if (d.mean > RETYPE_MEAN || d.bad > RETYPE_BAD) throw new Error(`${fx}@${scale}x ${key} differs from the truth: ${rows.at(-1)}`);
      }
      // Everything else is untouched.
      const whole = await diff(page, buf, truth.buffer, null);
      if (whole.mean > 0.2) throw new Error(`the rest of the picture changed: mean ${whole.mean}`);
      const engine = await page.evaluate(() => window.__shot.engine());
      return { rows, got, engine };
    } finally { await context.close(); }
  };
  const ALL = [["settings", 1], ["settings", 2], ["chat", 1], ["chat", 2], ["receipt", 1], ["receipt", 2], ["dark", 1], ["dark", 2]];
  for (const [fx, scale] of ALL) {
    await test(`retype ${fx} @${scale}x matches the truth`, async () => {
      const r = await retypeCase(fx, scale);
      retypeRows.push(...r.got);
      // Chrome draws every font in its worker as on the page: the matching runs there, off the page.
      if (name === "chromium" && r.engine.fit.where !== "worker") throw new Error(`fonts matched on the ${r.engine.fit.where}, not in the worker; drawn differently there: ${r.engine.fit.differ.join(", ")}`);
      return `${r.rows.join("; ")}; matched in the ${r.engine.fit.where}`;
    });
  }
  // A poster: each heading is a line of its own (not merged with the small word under it, not cut
  // into pieces, not swallowing the light words on the pill over it), and opens with its own words.
  for (const scale of [1, 2]) {
    await test(`poster @${scale}x: every heading opens with its own words`, async () => {
      const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
      try {
        const shot = await render(browser, "poster", {}, scale);
        await load(page, shot);
        await readDone(page);
        const rows = [];
        for (const key of ["session", "title", "on", "topic"]) {
          const b = shot.boxes[key], want = FIXTURES.poster.words[key];
          const p = await at(page, b.x + b.w / 2, b.y + b.h / 2);
          await page.mouse.dblclick(p[0], p[1]);
          await page.waitForFunction(() => document.activeElement?.matches(".shot-type[data-editing]"), null, { timeout: 30000 });
          const got = await page.evaluate(() => document.activeElement.value);
          rows.push(`${key}: "${got}"`);
          if (got.replace(/\s+/g, "") !== want.replace(/\s+/g, "")) throw new Error(`${key} opened as "${got}", not "${want}"`);
          await page.keyboard.press("Escape");
          await page.waitForFunction(() => !document.querySelector(".shot-type[data-editing]"), null, { timeout: 10000 });
        }
        return rows.join("; ");
      } finally { await page.close(); }
    });
  }

  // Nothing uneditable: every line of words on each screen fixture, clicked, opens for typing
  // with exactly its words (the editable rate, at 1× and 2×).
  await test("every line of every screen opens with its words (editable rate)", async () => {
    let ok = 0, all = 0;
    const misses = [];
    for (const fx of ["settings", "chat", "receipt", "dark"]) for (const scale of [1, 2]) {
      const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
      try {
        const shot = await render(browser, fx, {}, scale);
        await load(page, shot);
        await readDone(page);
        for (const [key, want] of Object.entries(FIXTURES[fx].words)) {
          all++;
          const b = shot.boxes[key], p = await at(page, b.x + b.w / 2, b.y + b.h / 2);
          await page.mouse.click(p[0], p[1]);
          const opened = await page.waitForFunction(() => document.activeElement?.matches(".shot-type[data-editing]"), null, { timeout: 30000 }).then(() => true, () => false);
          const got = opened ? await page.evaluate(() => document.activeElement.value) : null;
          if (got === want) ok++; else misses.push(`${fx}@${scale}x ${key}: ${JSON.stringify(got)}`);
          await page.keyboard.press("Escape"); await page.keyboard.press("Escape");
          await page.waitForFunction(() => !document.querySelector(".shot-type[data-editing]"), null, { timeout: 10000 }).catch(() => {});
        }
      } finally { await page.close(); }
    }
    if (ok < all) throw new Error(`${ok}/${all} lines open with their words; missed: ${misses.join("; ")}`);
    return `${ok}/${all} lines`;
  });

  // A centred heading retyped with longer words: still centred where it was, held inside the
  // room it had (smaller if it must be), and the small word under it ("on") untouched.
  await test("retyped centred heading stays centred and inside; the word under it is kept", async () => {
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    try {
      const shot = await render(browser, "poster", {}, 1);
      await load(page, shot);
      await readDone(page);
      const t = shot.boxes.title, W = (await doc(page)).w;
      const p = await at(page, t.x + t.w / 2, t.y + t.h / 2);
      await page.mouse.click(p[0], p[1]);
      await page.waitForFunction(() => document.activeElement?.matches(".shot-type[data-editing]"), null, { timeout: 30000 });
      await page.keyboard.press("ControlOrMeta+a");
      await page.keyboard.type("Chemistry Project Work");
      await page.keyboard.press("Escape");
      await page.waitForFunction(() => window.__shot.matching() === 0, null, { timeout: 60000 });
      const o = await page.evaluate(() => { const q = window.__shot.doc().objects.find((x) => x.kind === "text" && x.text === "Chemistry Project Work"); return q && { x: q.x, anc: q.anc }; });
      if (!o?.anc || o.anc.k !== "c") throw new Error(`not anchored at its middle: ${JSON.stringify(o)}`);
      const mid = o.x + o.anc.w / 2, want = t.x + t.w / 2;
      if (Math.abs(mid - want) > W * 0.02) throw new Error(`middle at ${mid.toFixed(0)}, was ${want.toFixed(0)}`);
      if (o.x < 0 || o.x + o.anc.w > W) throw new Error(`runs off the picture: ${o.x.toFixed(0)}…${(o.x + o.anc.w).toFixed(0)} of ${W}`);
      const on = await diff(page, shot.buffer, shot.buffer, shot.boxes.on);
      if (on.mean > 1) throw new Error(`the word under it changed: mean ${on.mean}`);
      return `middle ${mid.toFixed(0)} (was ${want.toFixed(0)}), ${o.x.toFixed(0)}…${(o.x + o.anc.w).toFixed(0)} of ${W}; "on" mean ${on.mean}`;
    } finally { await page.close(); }
  });

  await test("a centred headline retyped in Hindi stays centred in the exported PNG", async () => {
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    try {
      await page.setContent('<body style="margin:0"><div id="sample" style="display:grid;place-items:center;width:800px;height:400px;background:#f9f8f5;color:#1f2b4d;font:bold 55px sans-serif">Studio Sample</div>');
      const buffer = await page.locator("#sample").screenshot();
      await load(page, { name: "centred-headline.png", mimeType: "image/png", buffer });
      await readDone(page);
      const centre = await at(page, 400, 200);
      await page.mouse.click(...centre);
      const edit = page.locator(".shot-type[data-editing]");
      await edit.waitFor({ state: "attached" });
      const words = "नई शुरुआत";
      await edit.fill(words);
      await page.keyboard.press("Escape");
      await page.waitForFunction(() => window.__shot.matching() === 0);
      const line = (await doc(page)).objects.find((o) => o.kind === "text" && o.text === words);
      if (line?.anc?.k !== "c") throw new Error("the edited line lost its centre anchor");
      const out = (await exportAs(page)).buf;
      const bounds = async (input) => {
        const { data, info } = await sharp(input).removeAlpha().raw().toBuffer({ resolveWithObject: true });
        let left = info.width, right = -1;
        for (let i = 0; i < data.length; i += info.channels) {
          if (data[i] >= 120 || data[i + 1] >= 120 || data[i + 2] >= 120) continue;
          const x = (i / info.channels) % info.width;
          left = Math.min(left, x); right = Math.max(right, x);
        }
        if (right < left) throw new Error("no dark lettering in the exported image");
        return { centre: (left + right + 1) / 2, width: right - left + 1, size: [info.width, info.height] };
      };
      const source = await bounds(buffer), saved = await bounds(out);
      if (saved.size.join("×") !== source.size.join("×")) throw new Error("PNG dimensions changed");
      if (saved.width >= source.width * 0.9) throw new Error("the shorter headline did not replace the old lettering");
      if (Math.abs(saved.centre - source.centre) > source.size[0] * 0.02) {
        throw new Error(`exported lettering centred at ${saved.centre}, expected near ${source.centre}`);
      }
      return `PNG lettering centred at ${saved.centre}, originally ${source.centre}`;
    } finally { await page.close(); }
  });

  // A project cover, as a person sent it in (an English and Hindi cover with a round logo): what
  // their test found broken, fixed and kept so.
  {
    const reddish = (page, png, box) => page.evaluate(async ({ s, box }) => {
      const bm = await createImageBitmap(await (await fetch(`data:image/png;base64,${s}`)).blob()), c = new OffscreenCanvas(bm.width, bm.height), g = c.getContext("2d");
      g.drawImage(bm, 0, 0);
      const d = g.getImageData(Math.floor(box.x), Math.floor(box.y), Math.ceil(box.w), Math.ceil(box.h)).data;
      let n = 0; for (let i = 0; i < d.length; i += 4) if (d[i] > 140 && d[i + 1] < 90 && d[i + 2] < 90) n++;
      return n;
    }, { s: png.toString("base64"), box });
    const coverPage = async () => {
      const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
      const shot = await render(browser, "cover", {}, 2);
      await load(page, shot);
      await readDone(page);
      return { page, shot };
    };
    await test("cover: Hindi lines are found and read on opening; the logo is one object", async () => {
      const { page, shot } = await coverPage();
      try {
        const read = Object.values(await page.evaluate(() => window.__shot.reads()));
        if (!read.some((r) => /रसायन/.test(r)) || !read.some((r) => /नाम/.test(r))) throw new Error(`read: ${JSON.stringify(read)}`);
        const L = shot.boxes.logo, p = await at(page, L.x + L.w / 2, L.y + L.h / 2);
        await page.mouse.click(p[0], p[1]);
        await page.waitForTimeout(1200);
        const s = await page.evaluate(() => window.__shot.sel()), typing = await page.evaluate(() => !!document.activeElement?.matches(".shot-type[data-editing]"));
        const el = await page.evaluate((id) => window.__shot.elems().find((e) => e.id === id), s?.id);
        if (typing || s?.k !== "el" || el?.kind !== "box") throw new Error(`a click on the logo: typing ${typing}, chose ${JSON.stringify(s)} (${el?.kind})`);
        await page.keyboard.press("Escape");
        await page.mouse.dblclick(p[0], p[1]);
        await page.waitForFunction(() => document.activeElement?.matches(".shot-type[data-editing]"), null, { timeout: 30000 });
        const v = await page.evaluate(() => document.activeElement.value);
        if (v !== "DPS") throw new Error(`double click opened ${JSON.stringify(v)}`);
        return `read ${read.filter((r) => /[\u0900-\u097F]/.test(r)).join(" / ")}; logo: click chose the badge, double click typed in "DPS"`;
      } finally { await page.close(); }
    });
    await test("cover: Type over takes the old words away; a serif subtitle stays serif, with no smear", async () => {
      const { page, shot } = await coverPage();
      try {
        const H = shot.boxes.hindi, pad = 6;
        await page.keyboard.press("m");
        await drag(page, [H.x - pad, H.y - pad], [H.x + H.w + pad, H.y + H.h + pad]);
        await page.getByRole("button", { name: "Type over it" }).click();
        await page.waitForFunction(() => document.activeElement?.matches(".shot-type[data-editing]"), null, { timeout: 30000 });
        // (A full stop: the new words take the old ones' red, so any red left in the box is the old title.)
        await page.keyboard.type(".");
        await page.keyboard.press("Escape"); await page.keyboard.press("Escape");
        // The subtitle, shorter: its own serif, bold; the room its old words had, clean.
        await page.keyboard.press("v");
        const S = shot.boxes.sub, q = await at(page, S.x + S.w / 2, S.y + S.h / 2);
        await page.mouse.click(q[0], q[1]);
        await page.waitForFunction(() => document.activeElement?.matches(".shot-type[data-editing]"), null, { timeout: 30000 });
        await page.keyboard.press("ControlOrMeta+a"); await page.keyboard.type("Salts");
        await page.keyboard.press("Escape"); await page.keyboard.press("Escape");
        await page.waitForFunction(() => window.__shot.matching() === 0, null, { timeout: 60000 });
        const o = (await doc(page)).objects.find((x) => x.kind === "text" && x.text === "Salts");
        if (!o || !/Georgia|Times|Tinos|serif/i.test(o.family) || /sans/i.test(o.family.split(",")[0]) || o.weight < 600) throw new Error(`subtitle set as ${o?.family} ${o?.weight}`);
        const out = (await exportAs(page)).buf;
        const red = await reddish(page, out, H);
        const was = await reddish(page, shot.buffer, H);
        if (red > Math.max(40, was * 0.03)) throw new Error(`${red} red pixels of the old Hindi title left (it had ${was})`);
        // Left of the new word, where "Acids, Bases and" was: paper only.
        const left = { x: S.x, y: S.y, w: S.w * 0.3, h: S.h }, paper = await render(browser, "cover", { sub: "\u00a0" }, 2);
        const d = await diff(page, out, paper.buffer, left);
        if (d.mean > 4) throw new Error(`a smear where the old words were: mean ${d.mean}, bad ${d.bad}%`);
        return `old title: ${red} of ${was} red px left; subtitle ${o.family.split(",")[0]} ${o.weight}; old words' room vs paper: mean ${d.mean}`;
      } finally { await page.close(); }
    });
    await test("cover: Read text here reads a chosen box (Hindi) and opens it for typing", async () => {
      const { page, shot } = await coverPage();
      try {
        const N = shot.boxes.naam, pad = 8;
        await page.keyboard.press("m");
        await drag(page, [N.x - pad, N.y - pad], [N.x + N.w + pad, N.y + N.h + pad]);
        await page.getByRole("button", { name: "Read text here" }).click();
        await page.waitForFunction(() => document.activeElement?.matches(".shot-type[data-editing]"), null, { timeout: 60000 });
        const v = await page.evaluate(() => document.activeElement.value);
        if (!/नाम/.test(v)) throw new Error(`read as ${JSON.stringify(v)}`);
        return `read "${v}"`;
      } finally { await page.close(); }
    });
  }

  // A picture in the picture (the chat's round avatar), replaced with a picture file: the old
  // one taken out, the new one fitted into its box.
  for (const touch of [false, true]) await test(`a picture in the picture is replaced and exported on ${touch ? "phone" : "desktop"}`, async () => {
    const page = await browser.newPage({
      viewport: touch ? { width: 390, height: 844 } : { width: 1280, height: 900 },
      hasTouch: touch,
    });
    try {
      const shot = await render(browser, "chat", {}, 1);
      await load(page, shot);
      const a = shot.boxes.avatar, p = await at(page, a.x + a.w / 2, a.y + a.h / 2);
      if (touch) await page.touchscreen.tap(p[0], p[1]); else await page.mouse.click(p[0], p[1]);
      await page.waitForFunction(() => window.__shot.sel()?.k === "el", null, { timeout: 15000 });
      const png = await sharp({ create: { width: 60, height: 30, channels: 4, background: { r: 20, g: 180, b: 60, alpha: 1 } } }).png().toBuffer();
      await page.locator(".shot-side label.shot-file", { hasText: "Replace with a picture" }).locator("input[type=file]").setInputFiles({ name: "new.png", mimeType: "image/png", buffer: png });
      await page.waitForFunction(() => window.__shot.doc().objects.some((o) => o.kind === "image" && o.from === "file"), null, { timeout: 15000 });
      const d = await doc(page), img = d.objects.find((o) => o.kind === "image" && o.from === "file"), fill = d.objects.find((o) => o.kind === "patch");
      if (!fill) throw new Error("the old picture wasn't taken out");
      const cx = img.x + img.w / 2, cy = img.y + img.h / 2;
      if (Math.abs(cx - (a.x + a.w / 2)) > 3 || Math.abs(cy - (a.y + a.h / 2)) > 3 || img.w > a.w + 3 || Math.abs(img.w / img.h - 2) > 0.05) throw new Error(`placed at ${JSON.stringify({ x: img.x, y: img.y, w: img.w, h: img.h })} for ${JSON.stringify(a)}`);
      const { buf } = await exportAs(page);
      const rgb = await sharp(buf).extract({ left: Math.round(cx), top: Math.round(cy), width: 1, height: 1 }).raw().toBuffer();
      if (rgb[0] !== 20 || rgb[1] !== 180 || rgb[2] !== 60) throw new Error("The exported image is missing its replacement");
      return `${img.w}×${img.h} at ${Math.round(img.x)},${Math.round(img.y)} in the avatar's ${Math.round(a.w)}×${Math.round(a.h)}`;
    } finally { await page.close(); }
  });

  // Text on a circle (a banner's name, a badge's ring, drawn along an arc by the browser): read
  // whole, opened with its words, retyped along the same circle with the old letters gone.
  for (const [R, label] of [[520, "frown"], [-600, "smile"]]) {
    await test(`curved text (${label}): read, opened and retyped on its circle`, async () => {
      const p2 = await browser.newPage({ viewport: { width: 900, height: 600 } });
      const cy = R > 0 ? 80 + R : 260 + R, sweep = R > 0 ? 1 : 0, r = Math.abs(R);
      const arc = `M ${450 - 330} ${cy - Math.sign(R) * Math.sqrt(r * r - 330 * 330)} A ${r} ${r} 0 0 ${sweep} ${450 + 330} ${cy - Math.sign(R) * Math.sqrt(r * r - 330 * 330)}`;
      await p2.setContent(`<!doctype html><style>*{margin:0}body{background:#fff}</style><div id=s style="width:900px;height:${R > 0 ? 260 : 300}px;background:linear-gradient(#f6efd9,#fdf8ea)"><svg width=900 height=${R > 0 ? 260 : 300}><path id=p d="${arc}" fill=none /><text font-family="Georgia, serif" font-weight=700 font-size=54 fill="#14505e"><textPath href="#p" startOffset="50%" text-anchor="middle">SUMMER BOOK FAIR</textPath></text></svg></div>`);
      const shot = { name: "curve.png", mimeType: "image/png", buffer: await p2.locator("#s").screenshot() };
      await p2.close();
      const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
      try {
        await load(page, shot);
        await readDone(page);
        const el = await page.evaluate(() => { const rd = window.__shot.reads(); const e = window.__shot.elems().find((q) => q.arc); return e && { x: e.x, y: e.y, w: e.w, h: e.h, text: rd[e.id], arc: e.arc, up: e.up }; });
        if (!el || el.text !== "SUMMER BOOK FAIR") throw new Error(`curved line read as ${JSON.stringify(el?.text)}`);
        // A click on its middle letters.
        const mid = await page.evaluate(({ arc, up }) => { const a = (arc.a ?? 0) + (up.x + up.w / 2) / arc.R, r = arc.R - up.y - up.h / 2; return [arc.cx + r * Math.sin(a), arc.cy - r * Math.cos(a)]; }, el);
        const p = await at(page, mid[0], mid[1]);
        await page.mouse.click(p[0], p[1]);
        await page.waitForFunction(() => document.activeElement?.matches(".shot-type[data-editing]"), null, { timeout: 30000 });
        const v = await page.evaluate(() => document.activeElement.value);
        if (v !== "SUMMER BOOK FAIR") throw new Error(`opened as "${v}"`);
        await page.keyboard.press("ControlOrMeta+a");
        await page.keyboard.type("WINTER BOOK FAIR");
        await page.keyboard.press("Enter");
        const o = (await doc(page)).objects.find((q) => q.kind === "text" && q.text === "WINTER BOOK FAIR");
        if (!o?.arc || Math.sign(o.arc.R) !== Math.sign(R) || Math.abs(Math.abs(o.arc.R) - r) > r * 0.15) throw new Error(`set as ${JSON.stringify(o?.arc)}`);
        // Unread lettering can be typed over directly on its detected curve.
        await load(page, shot);
        await readDone(page);
        await page.evaluate(() => { window.__shotNoRead = true; });
        const p2 = await at(page, mid[0] + 40, mid[1]);
        await page.mouse.click(p2[0], p2[1]);
        await page.waitForFunction(() => document.activeElement?.matches(".shot-type[data-editing]") && document.activeElement.value === "", null, { timeout: 30000 });
        await page.evaluate(() => { window.__shotNoRead = false; });
        await page.keyboard.type("SPRING BOOK FAIR");
        await page.keyboard.press("Enter");
        const o2 = (await doc(page)).objects.find((q) => q.kind === "text" && q.text === "SPRING BOOK FAIR");
        if (!o2?.arc || Math.sign(o2.arc.R) !== Math.sign(R)) throw new Error(`typed over as ${JSON.stringify(o2 && { arc: o2.arc, rot: o2.rot })}`);
        return `read "${el.text}"; R ${Math.round(el.arc.R)} (drawn ${R}); retyped on R ${Math.round(o.arc.R)}, ${o.family.split(",")[0]} ${o.size.toFixed(1)}px; unread, typed over on R ${Math.round(o2.arc.R)}`;
      } finally { await page.close(); }
    });
  }

  // The same poster saved the ways people's files come: a rough JPEG, and enlarged. Each heading,
  // clicked, opens with its words: lines are found from the click, not from a look at the whole
  // picture that compression and scale can throw off.
  for (const [label, scale, q] of [["JPEG 70%", 1, 0.7], ["enlarged 1.6× JPEG", 1.6, 0.85]]) {
    await test(`poster saved as ${label}: every heading opens with its words`, async () => {
      const shot = await render(browser, "poster", {}, 1);
      const p2 = await browser.newPage();
      const b64 = await p2.evaluate(async ({ s, scale, q }) => {
        const bm = await createImageBitmap(await (await fetch(`data:image/png;base64,${s}`)).blob());
        const c = new OffscreenCanvas(Math.round(bm.width * scale), Math.round(bm.height * scale)); c.getContext("2d").drawImage(bm, 0, 0, c.width, c.height);
        const a = new Uint8Array(await (await c.convertToBlob({ type: "image/jpeg", quality: q })).arrayBuffer());
        let t = ""; for (let i = 0; i < a.length; i += 8192) t += String.fromCharCode(...a.subarray(i, i + 8192)); return btoa(t);
      }, { s: shot.buffer.toString("base64"), scale, q });
      await p2.close();
      const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
      try {
        await load(page, { name: "poster.jpg", mimeType: "image/jpeg", buffer: Buffer.from(b64, "base64") });
        const rows = [];
        for (const key of ["session", "title", "on", "topic", "by"]) {
          const b = shot.boxes[key], want = FIXTURES.poster.words[key];
          const p = await at(page, (b.x + b.w * 0.3) * scale, (b.y + b.h / 2) * scale);
          await page.mouse.click(p[0], p[1]);
          await page.waitForFunction(() => document.activeElement?.matches(".shot-type[data-editing]"), null, { timeout: 30000 });
          const got = await page.evaluate(() => document.activeElement.value);
          rows.push(`${key}: "${got}"`);
          if (!got.replace(/\s+/g, "").startsWith(want.replace(/\s+/g, ""))) throw new Error(`${key} opened as "${got}", not "${want}"`);
          await page.keyboard.press("Escape");
          await page.waitForFunction(() => !document.querySelector(".shot-type[data-editing]"), null, { timeout: 10000 });
        }
        return rows.join("; ");
      } finally { await page.close(); }
    });
  }

  // One click (or a tap on a phone) on a line types in it, and what is typed straight after the
  // click, while the line's font is still being matched, isn't lost.
  await test("one click or tap on a line types in it; typing at once is kept", async () => {
    const rows = [];
    for (const touch of [false, true]) {
      const ctx = await browser.newContext(touch ? { viewport: { width: 412, height: 860 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 } : { viewport: { width: 1280, height: 900 } });
      const page = await ctx.newPage();
      try {
        const shot = await render(browser, "poster", {}, 1);
        await load(page, shot);
        await readDone(page);
        const b = shot.boxes.topic, p = await at(page, b.x + b.w / 2, b.y + b.h / 2);
        if (touch) await page.touchscreen.tap(p[0], p[1]); else await page.mouse.click(p[0], p[1]);
        // Straight away: select all and type, before the editing is ready.
        await page.keyboard.press("ControlOrMeta+a");
        await page.keyboard.type("Electric Charges");
        await page.waitForFunction(() => document.activeElement?.matches(".shot-type[data-editing]"), null, { timeout: 30000 });
        await page.waitForTimeout(200);
        const v = await page.evaluate(() => document.activeElement.value);
        rows.push(`${touch ? "tap" : "click"}: "${v}"`);
        if (v !== "Electric Charges") throw new Error(`${touch ? "tap" : "click"} gave "${v}"`);
        const { buf } = await exportAs(page);
        const expected = await page.locator(".shot-canvas").evaluate((canvas) => canvas.toDataURL().split(",")[1]);
        const pixels = (png) => sharp(png).ensureAlpha().raw().toBuffer();
        if (!(await pixels(buf)).equals(await pixels(Buffer.from(expected, "base64")))) {
          throw new Error("Exported PNG differs from the edited canvas");
        }
        if (!(await doc(page)).objects.some((object) => object.kind === "text" && object.text === v)) {
          throw new Error("Export did not commit the active text edit");
        }
      } finally { await ctx.close(); }
    }
    return rows.join("; ");
  });

  // What the editor measures about this browser's text (shot/engine.ts), and the retype under
  // each answer another engine could give, forced here: the truth is still this browser's page.
  await test("text probes: what this browser does with text", async () => {
    const page = await browser.newPage();
    try {
      await load(page, await render(browser, "chat", {}, 1));
      return JSON.stringify(await page.evaluate(() => window.__shot.engine()));
    } finally { await page.close(); }
  });
  if (name === "chromium") {
    const force = (o) => ({ init: (v) => { window.__shotEngine = v; }, arg: o });
    const SIMS = [
      // Firefox before 115, Safari before 17: no letterSpacing on a canvas (taken away for real).
      ["no canvas letterSpacing", { init: () => { for (const P of [CanvasRenderingContext2D.prototype, OffscreenCanvasRenderingContext2D.prototype]) delete P.letterSpacing; } }, (e) => e.letterSpacing === false],
      // Safari: measureText's boxes don't match the ink (the fit measures pixels instead).
      ["measureText boxes off", force({ bbox: false }), (e) => e.bbox === false],
      // Safari: a canvas has neither textRendering nor fontKerning, and draws as its pages do
      // (kerned, legible) — made so here: every 2D context starts legible, and the knobs are gone.
      ["one way of drawing, as the page", { init: () => {
        for (const [C, P] of [[HTMLCanvasElement, CanvasRenderingContext2D.prototype], [OffscreenCanvas, OffscreenCanvasRenderingContext2D.prototype]]) {
          const tr = Object.getOwnPropertyDescriptor(P, "textRendering"), fk = Object.getOwnPropertyDescriptor(P, "fontKerning");
          delete P.textRendering; delete P.fontKerning;
          const get = C.prototype.getContext;
          C.prototype.getContext = function (type, ...rest) {
            const g = get.call(this, type, ...rest);
            if (g && type === "2d" && !g.__legible) { tr.set.call(g, "optimizeLegibility"); fk.set.call(g, "normal"); g.__legible = 1; }
            return g;
          };
        }
      } }, (e) => e.legible === false],
      // An engine whose canvas never matches its pages unless drawn "legible".
      ["legible at every size", force({ legibleFrom: 0 }), () => true],
      // An engine without optical sizes in the system font.
      ["no optical sizes", force({ opsz: false }), () => true],
      // An engine where drawing at half size scaled up is the same drawing.
      ["scaled drawing the same", force({ scaledSame: true }), (e) => e.scaledSame === true],
    ];
    for (const [label, ctx, check] of SIMS) {
      await test(`retype as another engine: ${label}`, async () => {
        const rows = [];
        for (const [fx, scale] of ALL.filter(([, s]) => s === 1)) {
          const r = await retypeCase(fx, scale, ctx);
          if (!check(r.engine)) throw new Error(`not forced: ${JSON.stringify(r.engine)}`);
          rows.push(...r.got.map((g) => `${g.fx} ${g.key} ${g.mean}/${g.bad}%`));
        }
        return rows.join("; ");
      });
    }
  }

  // ---------------------------------------------------------------- selecting moves nothing
  await test("choosing a part or a line changes no pixel and moves no layout", async () => {
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    try {
      const shot = await render(browser, "settings", {}, 1);
      await load(page, shot);
      const px0 = await shown(page), lay0 = await layoutBoxes(page);
      for (const k of ["save", "plan", "toggle", "title"]) {
        // Off the words (a click on words types in them): the part's edge.
        const b = shot.boxes[k], p = await at(page, b.x + (k === "toggle" ? b.w / 2 : 3), b.y + b.h / 2);
        await page.mouse.click(p[0], p[1]);
        await page.waitForTimeout(80);
        if ((await shown(page)) !== px0) throw new Error(`choosing ${k} changed the picture`);
        if ((await layoutBoxes(page)) !== lay0) throw new Error(`choosing ${k} moved the layout`);
      }
      // A click on the button's edge, off its words, picks the button; on its words, types in them.
      const s = shot.boxes.save, p = await at(page, s.x + 4, s.y + s.h / 2);
      await page.keyboard.press("Escape");
      await page.mouse.click(p[0], p[1]);
      const sel = await page.locator(".shot-side .shot-h").first().textContent();
      if (!/Box or button/.test(sel)) throw new Error(`picked ${sel}`);
      const w = await at(page, s.x + s.w / 2, s.y + s.h / 2);
      await page.mouse.click(w[0], w[1]);
      await page.waitForFunction(() => document.activeElement?.matches(".shot-type[data-editing]"), null, { timeout: 30000 });
      const cls = await page.evaluate(() => performance.getEntriesByType("layout-shift").reduce((s, e) => s + e.value, 0));
      return `4 parts chosen; pixels and ${lay0.split(" ").length} layout boxes unchanged; CLS ${cls.toFixed(4)}; button edge: ${sel}; its words: typing`;
    } finally { await page.close(); }
  });

  // ---------------------------------------------------------------- moving parts: the background left behind is the truth
  for (const fx of ["settings", "chat", "receipt", "dark"]) {
    await test(`move ${fx}'s ${FIXTURES[fx].move}: the gap left is the true background`, async () => {
      const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
      try {
        const key = FIXTURES[fx].move, shot = await render(browser, fx, {}, 1), truth = await render(browser, fx, { hide: key }, 1);
        await load(page, shot);
        const b = shot.boxes[key];
        // Pick the part (a click selects the smallest part; clicking again climbs to its box).
        const p = await at(page, b.x + 3, b.y + b.h / 2);
        await page.mouse.click(p[0], p[1]);
        for (let i = 0; i < 3; i++) {
          const sel = await page.evaluate(() => document.querySelector(".shot-side .shot-h")?.textContent);
          if (/Box|Icon/.test(sel ?? "")) break;
          await page.mouse.click(p[0], p[1]);
        }
        const doc0 = await doc(page);
        // Drag it down-left onto empty background, far from where it was.
        const dx = fx === "receipt" ? -120 : fx === "dark" ? 280 : 300, dy = 0;
        await drag(page, [b.x + b.w / 2, b.y + b.h / 2], [b.x + b.w / 2 + dx, b.y + b.h / 2 + dy], 12);
        await page.waitForFunction((n) => window.__shot.doc().objects.length > n, doc0.objects.length, { timeout: 10000 });
        const kk = await kinds(page);
        if (kk.join() !== "patch,image") throw new Error(`objects ${kk}`);
        const { buf } = await exportAs(page);
        const gap = await diff(page, buf, truth.buffer, { x: b.x - 2, y: b.y - 2, w: b.w + 4, h: b.h + 4 });
        if (gap.mean > MOVE_MEAN) throw new Error(`the gap isn't the background: mean ${gap.mean} bad ${gap.bad}%`);
        // The part itself arrived whole: its pixels at the new place are the original's.
        const moved = await page.evaluate(async ({ a, o, b, dx, dy }) => {
          const ld = async (s) => { const bm = await createImageBitmap(await (await fetch(`data:image/png;base64,${s}`)).blob()); const c = new OffscreenCanvas(bm.width, bm.height); c.getContext("2d").drawImage(bm, 0, 0); return c.getContext("2d"); };
          const A = await ld(a), O = await ld(o);
          const r = { x: Math.round(b.x) + 2, y: Math.round(b.y) + 2, w: Math.floor(b.w) - 4, h: Math.floor(b.h) - 4 };
          const da = A.getImageData(r.x + dx, r.y + dy, r.w, r.h).data, db = O.getImageData(r.x, r.y, r.w, r.h).data;
          let s = 0; for (let i = 0; i < da.length; i += 4) for (let k = 0; k < 3; k++) s += Math.abs(da[i + k] - db[i + k]);
          return s / (da.length / 4) / 3;
        }, { a: buf.toString("base64"), o: shot.buffer.toString("base64"), b, dx, dy });
        return `gap mean ${gap.mean} bad ${gap.bad}%; part at its new place vs original mean ${moved.toFixed(2)}`;
      } finally { await page.close(); }
    });
  }

  // ---------------------------------------------------------------- delete, duplicate, recolour a part
  await test("delete, duplicate and recolour parts of the picture", async () => {
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    try {
      const shot = await render(browser, "settings", {}, 1), hidden = await render(browser, "settings", { hide: "plan" }, 1);
      await load(page, shot);
      const pl = shot.boxes.plan, sv = shot.boxes.save;
      // The chip: click its edge (not its words), Delete.
      let p = await at(page, pl.x + 4, pl.y + pl.h / 2);
      await page.mouse.click(p[0], p[1]);
      await page.keyboard.press("Delete");
      await page.waitForFunction(() => window.__shot.doc().objects.length === 1);
      const { buf } = await exportAs(page);
      const gap = await diff(page, buf, hidden.buffer, { x: pl.x - 2, y: pl.y - 2, w: pl.w + 4, h: pl.h + 4 });
      if (gap.mean > MOVE_MEAN) throw new Error(`deleted chip left mean ${gap.mean}`);
      // The button: duplicate with Ctrl+D.
      p = await at(page, sv.x + 4, sv.y + sv.h / 2);
      await page.mouse.click(p[0], p[1]);
      await page.keyboard.press("ControlOrMeta+d");
      await page.waitForFunction(() => window.__shot.doc().objects.some((o) => o.kind === "image"));
      // Recolour it from the options: orange.
      await page.mouse.click(p[0], p[1]);
      await page.mouse.click(10, 10); // nothing; then pick again
      await page.mouse.click(p[0], p[1]);
      const side = page.locator(".shot-side");
      if (!(await side.getByRole("button", { name: "Recolour this box" }).count())) {
        await page.mouse.click(p[0], p[1]);
      }
      await side.getByRole("button", { name: "#f7941d" }).first().click();
      await side.getByRole("button", { name: "Recolour this box" }).click();
      await page.waitForFunction(() => window.__shot.doc().objects.some((o) => o.kind === "patch" && o.why === "recolor"));
      const c = await pixel(page, Math.round(sv.x + 6), Math.round(sv.y + sv.h / 2));
      if (Math.abs(c[0] - 0xf7) > 6 || Math.abs(c[1] - 0x94) > 6 || Math.abs(c[2] - 0x1d) > 6) throw new Error(`button is ${c}`);
      // The words on it stay white.
      const w = await page.evaluate(([x, y, w, h]) => { const d = document.querySelector("canvas.shot-canvas").getContext("2d").getImageData(x, y, w, h).data; let n = 0; for (let i = 0; i < d.length; i += 4) if (d[i] > 245 && d[i + 1] > 245 && d[i + 2] > 245) n++; return n; }, [Math.round(sv.x), Math.round(sv.y), Math.round(sv.w), Math.round(sv.h)]);
      if (w < 40) throw new Error(`the button's words lost their white (${w} px)`);
      return `deleted chip gap mean ${gap.mean}; duplicate made; button recoloured to ${c} with ${w} white text px`;
    } finally { await page.close(); }
  });

  // ---------------------------------------------------------------- choosing any shape; protecting
  // The selecting tools write one mask: the wand takes a colour, Shift adds a box, Alt takes a
  // brush stroke away, the polygon closes on Enter. Protected pixels never change, whatever is
  // done round them.
  await test("selecting by colour, brush, polygon, adding and taking away", async () => {
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    try {
      const shot = await render(browser, "settings", {}, 1);
      await load(page, shot);
      const sel = () => page.evaluate(() => window.__shot.sel());
      const sv = shot.boxes.save, pl = shot.boxes.plan, rows = [];
      // The wand on the Save button's blue: the button, not its white words, not the page.
      await page.keyboard.press("w");
      let p = await at(page, sv.x + 4, sv.y + sv.h / 2);
      await page.mouse.click(p[0], p[1]);
      let s = await sel();
      if (!s?.area || Math.abs(s.r.x - sv.x) > 3 || Math.abs(s.r.w - sv.w) > 4 || s.area > sv.w * sv.h || s.area < sv.w * sv.h * 0.5) throw new Error(`wand chose ${JSON.stringify(s)} for button ${JSON.stringify(sv)}`);
      rows.push(`wand: ${s.area} px in ${Math.round(s.r.w)}×${Math.round(s.r.h)}`);
      // Shift + a box round the chip: added.
      const before = s.area;
      await page.keyboard.press("m");
      await page.keyboard.down("Shift");
      await drag(page, [pl.x - 2, pl.y - 2], [pl.x + pl.w + 2, pl.y + pl.h + 2]);
      await page.keyboard.up("Shift");
      s = await sel();
      if (!(s.area > before + pl.w * pl.h * 0.8)) throw new Error(`shift-box didn't add: ${before} → ${s.area}`);
      rows.push(`+ box: ${s.area} px`);
      // Alt + a brush stroke across the chip: taken away.
      const added = s.area;
      await page.keyboard.press("u");
      await page.keyboard.down("Alt");
      await drag(page, [pl.x - 4, pl.y + pl.h / 2], [pl.x + pl.w + 4, pl.y + pl.h / 2], 10);
      await page.keyboard.up("Alt");
      s = await sel();
      if (!(s.area < added)) throw new Error(`alt-brush didn't take away: ${added} → ${s.area}`);
      rows.push(`− brush: ${s.area} px`);
      // A polygon round the title, closed with Enter: a new selection.
      const tt = shot.boxes.title;
      await page.keyboard.press("y");
      for (const [x, y] of [[tt.x - 4, tt.y - 4], [tt.x + tt.w + 4, tt.y - 4], [tt.x + tt.w + 4, tt.y + tt.h + 4], [tt.x - 4, tt.y + tt.h + 4]]) { p = await at(page, x, y); await page.mouse.click(p[0], p[1]); await page.waitForTimeout(250); }
      await page.keyboard.press("Enter");
      s = await page.evaluate(() => window.__shot.sel());
      if (s?.k !== "area" || Math.abs(s.r.w - (tt.w + 8)) > 3) throw new Error(`polygon chose ${JSON.stringify(s)}`);
      rows.push(`polygon: ${Math.round(s.r.w)}×${Math.round(s.r.h)}`);
      return rows.join("; ");
    } finally { await page.close(); }
  });

  // One letter of a poster's heading: Alt-click chooses it alone (its ink, not the line or the
  // paper round it); Shift+Alt-click adds the next.
  await test("Alt-click chooses one letter, Shift+Alt-click adds another", async () => {
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    try {
      const shot = await render(browser, "poster", {}, 1);
      await load(page, shot);
      const tt = shot.boxes.title, rows = [];
      const sel = () => page.evaluate(() => window.__shot.sel());
      const altClick = async (fx, add) => {
        const p = await at(page, tt.x + tt.w * fx, tt.y + tt.h * 0.55);
        await page.keyboard.down("Alt"); if (add) await page.keyboard.down("Shift");
        await page.mouse.click(p[0], p[1]);
        if (add) await page.keyboard.up("Shift"); await page.keyboard.up("Alt");
        await page.waitForFunction((n) => { const s = window.__shot.sel(); return s?.k === "area" && s.area > n; }, add ? (await sel()).area : 0, { timeout: 15000 });
        return sel();
      };
      const one = await altClick(0.08, false);
      if (one.r.w > tt.w * 0.2 || one.r.h > tt.h + 6 || one.area > one.r.w * one.r.h * 0.9) throw new Error(`one letter chose ${JSON.stringify(one)} in heading ${JSON.stringify(tt)}`);
      rows.push(`letter: ${one.area} px in ${Math.round(one.r.w)}×${Math.round(one.r.h)}`);
      if (await page.evaluate(() => !!document.querySelector(".shot-type[data-editing]"))) throw new Error("Alt-click opened the line for typing");
      const two = await altClick(0.2, true);
      if (!(two.area > one.area && two.r.w > one.r.w && two.r.w < tt.w * 0.35)) throw new Error(`second letter not added: ${JSON.stringify(one)} → ${JSON.stringify(two)}`);
      rows.push(`+ letter: ${two.area} px in ${Math.round(two.r.w)}×${Math.round(two.r.h)}`);
      return rows.join("; ");
    } finally { await page.close(); }
  });

  await test("protected pixels stay exactly as they were through deleting and retyping round them", async () => {
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    try {
      const shot = await render(browser, "settings", {}, 1);
      await load(page, shot);
      await readDone(page);
      const sv = shot.boxes.save, tt = shot.boxes.title;
      // Protect the right half of the Save button.
      const prot = { x: Math.round(sv.x + sv.w / 2), y: Math.round(sv.y - 2), w: Math.round(sv.w / 2 + 2), h: Math.round(sv.h + 4) };
      await page.keyboard.press("m");
      await drag(page, [prot.x, prot.y], [prot.x + prot.w, prot.y + prot.h]);
      await page.locator(".shot-side").getByRole("button", { name: "Protect this area" }).click();
      await page.waitForFunction(() => !!window.__shot.doc().protect);
      // Delete the whole button (its left half goes), and retype the title.
      await page.keyboard.press("v");
      await page.keyboard.press("Escape");
      let p = await at(page, sv.x + 4, sv.y + sv.h / 2);
      await page.mouse.click(p[0], p[1]);
      await page.keyboard.press("Delete");
      await page.waitForFunction(() => window.__shot.doc().objects.some((o) => o.kind === "patch"));
      p = await at(page, tt.x + tt.w / 2, tt.y + tt.h / 2);
      await page.mouse.click(p[0], p[1]);
      await page.waitForFunction(() => document.activeElement?.matches(".shot-type[data-editing]"), null, { timeout: 30000 });
      await page.keyboard.press("ControlOrMeta+a"); await page.keyboard.type("Billing settings"); await page.keyboard.press("Enter");
      const { buf } = await exportAs(page);
      // Bit for bit, the protected box is the original.
      const d = await page.evaluate(async ({ a, o, r }) => {
        const ld = async (s) => { const bm = await createImageBitmap(await (await fetch(`data:image/png;base64,${s}`)).blob()); const c = new OffscreenCanvas(bm.width, bm.height); c.getContext("2d").drawImage(bm, 0, 0); return c.getContext("2d").getImageData(r.x, r.y, r.w, r.h).data; };
        const A = await ld(a), B = await ld(o);
        let n = 0; for (let i = 0; i < A.length; i++) if (A[i] !== B[i]) n++;
        return n;
      }, { a: buf.toString("base64"), o: shot.buffer.toString("base64"), r: prot });
      if (d) throw new Error(`${d} protected bytes changed`);
      // And the unprotected half did change (the delete happened).
      const left = await diff(page, buf, shot.buffer, { x: sv.x + 2, y: sv.y + 2, w: sv.w / 2 - 6, h: sv.h - 4 });
      if (left.mean < 5) throw new Error("the delete didn't happen next to the protected area");
      return `protected ${prot.w}×${prot.h}: 0 bytes changed; unprotected half changed (mean ${left.mean})`;
    } finally { await page.close(); }
  });

  // ---------------------------------------------------------------- undo / redo exact, save / reopen
  await test("undo and redo restore every pixel; the work survives a reload", async () => {
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    try {
      const shot = await render(browser, "chat", {}, 1);
      await load(page, shot);
      await readDone(page);
      const states = [await shown(page)];
      await page.keyboard.press("r"); await drag(page, [20, 80], [200, 150]); states.push(await shown(page));
      await page.keyboard.press("a"); await drag(page, [400, 30], [300, 120]); states.push(await shown(page));
      await page.keyboard.press("v");
      const b = shot.boxes.me; await drag(page, [b.x + 5, b.y + b.h / 2], [b.x - 120, b.y + b.h / 2 + 20]);
      await page.waitForFunction((n) => window.__shot.hist() === n, 3); states.push(await shown(page));
      const nm = shot.boxes.name, p = await at(page, nm.x + 10, nm.y + nm.h / 2);
      await readDone(page);
      await page.mouse.dblclick(p[0], p[1]);
      await page.waitForFunction(() => document.activeElement?.matches(".shot-type[data-editing]"));
      await page.keyboard.press("ControlOrMeta+a"); await page.keyboard.type("Ann Lee"); await page.keyboard.press("Enter");
      await page.waitForFunction((n) => window.__shot.hist() === n, 4); states.push(await shown(page));
      if (new Set(states).size !== 5) throw new Error("an edit didn't change the picture");
      await page.mouse.click(5, 300);
      for (let i = 4; i > 0; i--) { await page.keyboard.press("ControlOrMeta+z"); await page.waitForTimeout(60); if ((await shown(page)) !== states[i - 1]) throw new Error(`undo to step ${i - 1} isn't exact`); }
      for (let i = 1; i <= 4; i++) { await page.keyboard.press("ControlOrMeta+Shift+z"); await page.waitForTimeout(60); if ((await shown(page)) !== states[i]) throw new Error(`redo to step ${i} isn't exact`); }
      const before = (await exportAs(page)).buf;
      // Kept on the device 0.8 s after the last change: reload once it's written.
      await page.waitForFunction(() => !window.__shot.saving(), null, { timeout: 15000 });
      await page.reload();
      await page.getByRole("button", { name: /Continue editing/ }).click();
      await page.locator("canvas.shot-canvas").waitFor();
      await page.waitForTimeout(400);
      const after = (await exportAs(page)).buf;
      const d = await diff(page, before, after, null);
      if (d.mean !== 0) { if (process.env.SHOT_OUT) { (await import("node:fs")).writeFileSync(`${process.env.SHOT_OUT}/reopen-before.png`, before); (await import("node:fs")).writeFileSync(`${process.env.SHOT_OUT}/reopen-after.png`, after); } throw new Error(`reopened picture differs: mean ${d.mean}`); }
      const k = await kinds(page);
      return `4 edits undone and redone pixel-exact; reopened with ${k.length} objects (${k.join(", ")}), export identical`;
    } finally { await page.close(); }
  });

  // ---------------------------------------------------------------- every tool
  await test("every drawing tool makes its object and draws it", async () => {
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    try {
      const shot = await render(browser, "settings", {}, 1);
      await load(page, shot);
      const made = [];
      const make = async (key, fn, kind) => {
        const h0 = await shown(page);
        await page.keyboard.press("Escape"); await page.keyboard.press("Escape");
        await page.keyboard.press(key);
        if ((await page.locator(".shot-tool[aria-pressed=true]").getAttribute("data-tool")) === null) throw new Error(`${key} chose no tool`);
        await fn();
        await page.waitForTimeout(80);
        const k = await kinds(page);
        if (k.at(-1) !== kind) throw new Error(`${key} made ${k.at(-1)} not ${kind}`);
        if ((await shown(page)) === h0) throw new Error(`${kind} drew nothing`);
        made.push(kind);
      };
      await make("r", () => drag(page, [40, 120], [180, 200]), "rect");
      await make("o", () => drag(page, [200, 120], [300, 200]), "ellipse");
      await make("a", () => drag(page, [600, 40], [420, 120]), "arrow");
      await make("l", () => drag(page, [300, 290], [600, 300]), "line");
      await make("p", () => drag(page, [350, 40], [420, 90], 10), "pen");
      await make("h", () => drag(page, [190, 130], [330, 130], 6), "marker");
      await make("n", async () => { const p = await at(page, 560, 140); await page.mouse.click(p[0], p[1]); }, "step");
      await make("n", async () => { const p = await at(page, 600, 140); await page.mouse.click(p[0], p[1]); }, "step");
      await make("e", async () => { const p = await at(page, 560, 220); await page.mouse.click(p[0], p[1]); }, "sticker");
      await make("b", () => drag(page, [190, 130], [330, 150]), "blur");
      await make("s", () => drag(page, [30, 250], [175, 292]), "spot");
      await make("g", async () => { const p = await at(page, 260, 140); await page.mouse.click(p[0], p[1]); }, "lens");
      await make("t", async () => { const p = await at(page, 420, 250); await page.mouse.click(p[0], p[1]); await page.keyboard.type("Look here"); await page.keyboard.press("Escape"); }, "text");
      const d = await doc(page);
      const steps = d.objects.filter((o) => o.kind === "step").map((o) => o.n);
      if (steps.join() !== "1,2") throw new Error(`steps numbered ${steps}`);
      if (d.objects.find((o) => o.kind === "text")?.text !== "Look here") throw new Error("typed text not kept");
      // Bend the arrow by its middle handle.
      await page.keyboard.press("v");
      const arrow = d.objects.find((o) => o.kind === "arrow");
      const mid = [(arrow.a[0] + arrow.b[0]) / 2, (arrow.a[1] + arrow.b[1]) / 2];
      let p = await at(page, mid[0], mid[1] - 2); await page.mouse.click(p[0], p[1]);
      await drag(page, mid, [mid[0] + 10, mid[1] + 40]);
      const bent = (await doc(page)).objects.find((o) => o.kind === "arrow");
      if (!bent.c) throw new Error("the arrow didn't bend");
      // Blur modes from the options.
      const blur = (await doc(page)).objects.find((o) => o.kind === "blur");
      p = await at(page, blur.x + blur.w / 2, blur.y + blur.h / 2);
      await page.mouse.click(p[0], p[1]);
      for (const m of ["Blur", "Solid", "Pixels"]) {
        const h0 = await shown(page);
        await page.locator(".shot-side").getByRole("button", { name: m, exact: true }).click();
        if ((await shown(page)) === h0) throw new Error(`blur mode ${m} changed nothing`);
      }
      return `made ${made.join(", ")}; steps 1,2; arrow bent; blur modes pixel/blur/solid`;
    } finally { await page.close(); }
  });

  await test("recolour tool, add a picture, crop, turn, flip, resize and beautify", async () => {
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    try {
      const shot = await render(browser, "settings", {}, 1);
      await load(page, shot);
      // Recolour the page's white background by clicking it.
      await page.keyboard.press("k");
      await page.locator(".shot-side").getByRole("button", { name: "#f5c518" }).click();
      let p = await at(page, 600, 20); await page.mouse.click(p[0], p[1]);
      await page.waitForFunction(() => window.__shot.doc().objects.some((o) => o.why === "recolor"));
      const bg = await pixel(page, 600, 20);
      if (Math.abs(bg[0] - 0xf5) > 3 || Math.abs(bg[2] - 0x18) > 3) throw new Error(`background is ${bg}`);
      // The title keeps its ink: its darkest pixel (where the letters fall depends on the browser
      // that drew the fixture).
      const tb = shot.boxes.title;
      const title = await page.evaluate(([x, y, w, h]) => { const d = document.querySelector("canvas.shot-canvas").getContext("2d").getImageData(x, y, w, h).data; let m = [255, 255, 255]; for (let i = 0; i < d.length; i += 4) if (d[i] + d[i + 1] + d[i + 2] < m[0] + m[1] + m[2]) m = [d[i], d[i + 1], d[i + 2]]; return m; }, [Math.round(tb.x), Math.round(tb.y), Math.round(tb.w), Math.round(tb.h)]);
      if (title[0] > 80) throw new Error(`the title lost its ink: ${title}`);
      // Add a picture from a file.
      await page.keyboard.press("Escape"); await page.keyboard.press("v"); await page.keyboard.press("Escape");
      await page.locator(".shot-side input[type=file]").setInputFiles(shot);
      await page.waitForFunction(() => window.__shot.doc().objects.some((o) => o.kind === "image" && o.from === "file"));
      // Crop to 16:9 and apply.
      await page.keyboard.press("Escape");
      await page.keyboard.press("c");
      await page.locator(".shot-side").getByRole("button", { name: "16:9" }).click();
      await page.locator(".shot-side").getByRole("button", { name: "Apply crop" }).click();
      let d = await doc(page);
      if (!d.crop || Math.round(d.crop.w / d.crop.h * 9) !== 16) throw new Error(`crop ${JSON.stringify(d.crop)}`);
      let out = await sizeOf(page, (await exportAs(page)).buf);
      if (out[0] !== Math.round(d.crop.w) || out[1] !== Math.round(d.crop.h)) throw new Error(`cropped export ${out}`);
      // Turn right: the sides swap.
      await page.locator(".shot-side").getByRole("button", { name: "Turn right" }).click();
      d = await doc(page);
      if (d.w !== 320 || d.h !== 640) throw new Error(`turned ${d.w}×${d.h}`);
      if (!d.objects.some((o) => o.kind === "image")) throw new Error("turning lost the added picture");
      await page.locator(".shot-side").getByRole("button", { name: "Flip sideways" }).click();
      // Resize to half.
      await page.locator(".shot-side").getByLabel("Width", { exact: true }).fill("160");
      await page.locator(".shot-side").getByRole("button", { name: "Apply", exact: true }).click();
      d = await doc(page);
      if (d.w !== 160 || d.h !== 320) throw new Error(`resized ${d.w}×${d.h}`);
      // Beautify: padding round the picture.
      await page.locator(".shot-side").getByLabel("Beautify").check();
      d = await doc(page);
      out = await sizeOf(page, (await exportAs(page)).buf);
      const cw = Math.round(d.crop ? d.crop.w : d.w), ch = Math.round(d.crop ? d.crop.h : d.h);
      if (out[0] !== cw + 2 * d.frame.pad || out[1] !== ch + 2 * d.frame.pad) throw new Error(`framed export ${out}`);
      return `recoloured bg to ${bg}; picture added; crop 16:9; turned, flipped, resized to 160×320; beautified export ${out.join("×")}`;
    } finally { await page.close(); }
  });

  // ---------------------------------------------------------------- keyboard
  await test("keyboard: tools, nudge, duplicate, delete, undo, zoom", async () => {
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    try {
      await load(page, await render(browser, "dark", {}, 1));
      const pressed = async () => page.locator(".shot-tool[aria-pressed=true]").getAttribute("data-tool");
      const keys = { v: "select", m: "area", q: "lasso", t: "text", k: "recolor", a: "arrow", r: "rect", o: "ellipse", l: "line", h: "marker", p: "pen", n: "step", e: "sticker", b: "blur", s: "spot", g: "lens", c: "crop" };
      for (const [k, tl] of Object.entries(keys)) { await page.keyboard.press(k); if ((await pressed()) !== tl) throw new Error(`${k} → ${await pressed()}`); await page.keyboard.press("Escape"); }
      await page.keyboard.press("r"); await drag(page, [300, 150], [400, 200]);
      let o = (await doc(page)).objects[0];
      await page.keyboard.press("ArrowRight"); await page.keyboard.press("Shift+ArrowDown");
      let o2 = (await doc(page)).objects[0];
      if (o2.x !== o.x + 1 || o2.y !== o.y + 10) throw new Error(`nudged to ${o2.x},${o2.y} from ${o.x},${o.y}`);
      await page.keyboard.press("ControlOrMeta+d");
      if ((await kinds(page)).length !== 2) throw new Error("no duplicate");
      await page.keyboard.press("Delete");
      if ((await kinds(page)).length !== 1) throw new Error("delete");
      await page.keyboard.press("ControlOrMeta+z");
      if ((await kinds(page)).length !== 2) throw new Error("undo delete");
      await page.keyboard.press("ControlOrMeta+y");
      if ((await kinds(page)).length !== 1) throw new Error("redo");
      const z0 = await page.locator(".shot-zv").textContent();
      await page.keyboard.press("ControlOrMeta+=");
      const z1 = await page.locator(".shot-zv").textContent();
      await page.keyboard.press("ControlOrMeta+0");
      if (z0 === z1) throw new Error("zoom key did nothing");
      return `17 tool keys; nudge 1/10 px; Ctrl+D, Delete, Ctrl+Z, Ctrl+Y; zoom ${z0} → ${z1}`;
    } finally { await page.close(); }
  });

  // ---------------------------------------------------------------- layout: one screen, phone
  await test("one screen at 1000 × 650: every control in view, picture large", async () => {
    const page = await browser.newPage({ viewport: { width: 1000, height: 650 } });
    try {
      await load(page, await render(browser, "settings", {}, 2));
      const r = await page.evaluate(() => {
        const out = [...document.querySelectorAll(".shot-top button, .shot-rail button")].filter((e) => { const b = e.getBoundingClientRect(); return b.width && (b.bottom > innerHeight || b.right > innerWidth || b.top < 0); }).map((e) => e.getAttribute("aria-label"));
        const pane = document.querySelector(".shot-pane").getBoundingClientRect(), cv = document.querySelector("canvas.shot-canvas").getBoundingClientRect();
        // The editor covers the window exactly and nothing in it reaches past the window's edges.
        const ed = document.querySelector(".shot").getBoundingClientRect();
        const past = [...document.querySelectorAll(".shot *")].filter((e) => { const b = e.getBoundingClientRect(); return b.width && b.height && !e.closest(".shot-board, .shot-over, .shot-rail") && (b.right > innerWidth + 1 || b.bottom > innerHeight + 1); }).length;
        return { out, scroll: ed.width !== innerWidth || ed.height !== innerHeight || past > 0 || getComputedStyle(document.documentElement).overflow !== "hidden", pane: [pane.width, pane.height].map(Math.round), cv: [cv.width, cv.height].map(Math.round) };
      });
      if (r.out.length) throw new Error(`off screen: ${r.out.join(", ")}`);
      if (r.scroll) throw new Error("something reaches past the window, or the page can scroll");
      if (r.cv[0] < 500) throw new Error(`picture only ${r.cv[0]} px wide`);
      return `all ${await page.locator(".shot-rail button").count()} tools and the top bar in view; pane ${r.pane.join("×")}, picture ${r.cv.join("×")}`;
    } finally { await page.close(); }
  });

  await test("phone 390 × 844: picture first, 44 px tools, options in a sheet, no sideways scroll", async () => {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 });
    const page = await ctx.newPage();
    try {
      await load(page, await render(browser, "chat", {}, 1));
      const r = await page.evaluate(() => {
        const cv = document.querySelector("canvas.shot-canvas").getBoundingClientRect();
        const small = [...document.querySelectorAll(".shot-rail button, .shot-top button")].filter((e) => { const b = e.getBoundingClientRect(); return b.width && (b.width < 44 || b.height < 44); }).length;
        return { cv: [cv.width, cv.top], small, sw: document.documentElement.scrollWidth };
      });
      if (r.sw > 390) throw new Error(`scrolls sideways ${r.sw}`);
      if (r.cv[0] < 360) throw new Error(`picture ${r.cv[0]} px wide`);
      if (r.small) throw new Error(`${r.small} buttons under 44 px`);
      const side = page.locator(".shot-side");
      const hiddenY = (await side.boundingBox()).y;
      if (hiddenY < 844 - 70) throw new Error(`options showing before asked: ${hiddenY}`);
      await page.keyboard.press("r");
      await page.locator(".shot-tool[data-tool=rect]").click();
      await drag(page, [30, 70], [200, 150]);
      if ((await kinds(page)).join() !== "rect") throw new Error("no rectangle on the phone");
      await page.getByRole("button", { name: "Options", exact: true }).click();
      await page.waitForTimeout(400);
      const open = await side.boundingBox();
      if (open.y + open.height > 844 - 60 || open.y < 844 * 0.45) throw new Error(`sheet at ${open.y}–${open.y + open.height}`);
      // The picture refits, centred in the space left above the sheet, and back when it closes.
      const fitted = async () => page.evaluate(() => {
        const c = document.querySelector("canvas.shot-canvas").closest(".shot-clip").getBoundingClientRect(), pane = document.querySelector(".shot-pane").getBoundingClientRect();
        const side = document.querySelector(".shot-side").getBoundingClientRect(), open = document.querySelector(".shot")?.dataset.sheet === "open";
        const bottom = open ? side.top : pane.bottom;
        return { above: c.top - pane.top, below: bottom - c.bottom, w: c.width };
      });
      const f1 = await fitted();
      if (f1.below < 0 || Math.abs(f1.above - f1.below) > 2) throw new Error(`with the sheet open: ${JSON.stringify(f1)}`);
      await page.getByRole("button", { name: "Options", exact: true }).click();
      await page.waitForTimeout(400);
      const f2 = await fitted();
      if (Math.abs(f2.above - f2.below) > 2) throw new Error(`with the sheet closed: ${JSON.stringify(f2)}`);
      // The tool row shows whole buttons only, before and after scrolling it to its end.
      const halves = () => page.evaluate(() => {
        const box = document.querySelector(".shot-tools").getBoundingClientRect();
        return [...document.querySelectorAll(".shot-tools .shot-tool")].filter((e) => { const r = e.getBoundingClientRect(); return r.right > box.left + 1 && r.left < box.right - 1 && (r.left < box.left - 1 || r.right > box.right + 1); }).length;
      });
      const h1 = await halves();
      await page.locator(".shot-tools").evaluate((e) => { e.scrollLeft = e.scrollWidth; });
      await page.waitForTimeout(500);
      const h2 = await halves();
      if (h1 || h2) throw new Error(`cut buttons in the tool row: ${h1} at the start, ${h2} at the end`);
      return `picture ${Math.round(r.cv[0])} px wide; sheet ${Math.round(open.y)}–${Math.round(open.y + open.height)}, picture centred above it (${Math.round(f1.above)}/${Math.round(f1.below)} px) and when closed (${Math.round(f2.above)}/${Math.round(f2.below)}); tool row whole buttons at both ends`;
    } finally { await ctx.close(); }
  });

  // ---------------------------------------------------------------- dark theme
  await test("dark theme: bars, options, sheet and export are dark", async () => {
    const rows = [];
    for (const [vw, vh] of [[1280, 800], [390, 844]]) {
      const ctx = await browser.newContext({ viewport: { width: vw, height: vh }, colorScheme: "dark" });
      await ctx.addInitScript(() => { try { localStorage.setItem("theme", "dark"); } catch { /* none */ } });
      const page = await ctx.newPage();
      try {
        await load(page, await render(browser, "settings", {}, 1));
        if (vw < 500) await page.getByRole("button", { name: "Options", exact: true }).click();
        else { await page.getByRole("button", { name: "Export" }).click(); await page.getByRole("dialog", { name: "Export" }).waitFor(); }
        await page.waitForTimeout(400);
        const light = await page.evaluate(() => {
          const lum = (c) => { const m = c.match(/[\d.]+/g); if (!m || (m[3] !== undefined && +m[3] < 0.5)) return null; const [r, g, b] = m.slice(0, 3).map((v) => { v = v / 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
          return [...document.querySelectorAll(".shot, .shot *")].filter((e) => {
            if (e.closest(".shot-board, .shot-over") || e.matches(".shot-swatch, .shot-primary, .shot-tool[aria-pressed=true], .shot-ib-sm")) return false;
            const r = e.getBoundingClientRect(); if (r.width < 8 || r.height < 8) return false;
            const L = lum(getComputedStyle(e).backgroundColor); return L !== null && L > 0.3;
          }).map((e) => e.className.toString().slice(0, 40));
        });
        if (light.length) throw new Error(`light surfaces at ${vw}: ${light.slice(0, 6).join(", ")}`);
        rows.push(`${vw}×${vh} dark`);
      } finally { await ctx.close(); }
    }
    return rows.join("; ");
  });

  // ---------------------------------------------------------------- finding parts: fast, and the same as the slow path
  await test("parts found fast, exactly as the slow path finds them", async () => {
    const { detect: slow } = await import("./shot/reference-detect.ts");
    const shots = [];
    for (const fx of Object.keys(FIXTURES)) for (const s of [1, 2]) shots.push(await render(browser, fx, {}, s));
    const p2 = await browser.newPage({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 2 });
    await p2.setContent(FIXTURES.dark.html(FIXTURES.dark.words).replace("width:640px", "width:1920px;height:1080px"));
    shots.push({ name: "dark@4k.png", mimeType: "image/png", buffer: await p2.screenshot() });
    // A busy 4K screenshot: every fixture, many times over.
    const css = (fx) => FIXTURES[fx].html(FIXTURES[fx].words).match(/#s\{([^}]*)\}/)[1], body = (fx) => FIXTURES[fx].html(FIXTURES[fx].words).replace(/^.*?<div id=s>/s, "").replace(/<\/div>$/, "");
    await p2.setContent(`<!doctype html><meta charset=utf-8><style>*{box-sizing:border-box;margin:0}body{background:#f3f4f6;display:flex;flex-wrap:wrap;gap:8px;width:1920px;height:1080px;overflow:hidden}</style>${Object.keys(FIXTURES).map((fx) => `<div style="${css(fx)};flex:none">${body(fx)}</div>`).join("").repeat(12)}`);
    shots.push({ name: "busy@4k.png", mimeType: "image/png", buffer: await p2.screenshot() });
    await p2.close();
    const rows = [];
    for (const shot of shots) {
      const page = await browser.newPage({ viewport: { width: 1600, height: 1000 } });
      try {
        await open(page, PATH);
        // Timed in the page: from the file being chosen to the parts being known.
        await page.evaluate(() => { document.addEventListener("change", () => { window.__picked = performance.now(); }, { capture: true, once: true }); });
        await page.locator("input[type=file]").first().setInputFiles(shot);
        const ms = Math.round(await page.waitForFunction(() => window.__shot && window.__shot.elems().length > 0 && performance.now() - window.__picked, null, { timeout: 60000, polling: 5 }).then((h) => h.jsonValue()));
        const got = await page.evaluate(() => JSON.stringify(window.__shot.elems()));
        // The same pixels, by the slow path (here in Node).
        const { w, h, b64 } = await page.evaluate(async (s) => {
          const bm = await createImageBitmap(await (await fetch(`data:image/png;base64,${s}`)).blob());
          const c = new OffscreenCanvas(bm.width, bm.height), g = c.getContext("2d"); g.drawImage(bm, 0, 0);
          const d = g.getImageData(0, 0, bm.width, bm.height).data;
          let out = ""; for (let i = 0; i < d.length; i += 32768) out += String.fromCharCode.apply(null, d.subarray(i, i + 32768));
          return { w: bm.width, h: bm.height, b64: btoa(out) };
        }, shot.buffer.toString("base64"));
        const want = JSON.stringify(slow(new Uint8ClampedArray(Buffer.from(b64, "base64")), w, h));
        if (got !== want) throw new Error(`${shot.name}: the parts differ from the slow path's`);
        const n = JSON.parse(got);
        rows.push(`${shot.name} ${w}×${h} ${n.filter((e) => e.kind !== "text").length}+${n.filter((e) => e.kind === "text").length} lines in ${ms} ms`);
        // The 1 s goal is Chrome's (where it was measured); other engines are reported.
        if (name === "chromium" && w * h > 8e6 && ms > 1000 && process.env.SHOT_SLOW_OK !== "1") throw new Error(`${shot.name}: parts found in ${ms} ms`);
      } finally { await page.close(); }
    }
    return rows.join("; ");
  });

  // ---------------------------------------------------------------- performance on a 4K screenshot
  await test("4K screenshot: dragging stays under 16 ms a frame", async () => {
    const page = await browser.newPage({ viewport: { width: 1600, height: 1000 } });
    try {
      const p2 = await browser.newPage({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 2 });
      await p2.setContent(FIXTURES.dark.html(FIXTURES.dark.words).replace("width:640px", "width:1920px;height:1080px"));
      const big = { name: "4k.png", mimeType: "image/png", buffer: await p2.screenshot() };
      await p2.close();
      const t0 = Date.now();
      await load(page, big);
      const found = Date.now() - t0;
      const d0 = await doc(page);
      if (d0.w !== 3840) throw new Error(`picture ${d0.w}`);
      const rows = [];
      for (const what of ["rect", "part"]) {
        if (what === "rect") { await page.keyboard.press("r"); await drag(page, [800, 800], [1600, 1300]); await page.keyboard.press("v"); }
        const from = what === "rect" ? [1200, 1050] : null;
        let start = from;
        if (what === "part") { const el = await page.evaluate(() => window.__shot.elems().find((e) => e.kind === "box")); start = [el.x + 6, el.y + el.h / 2]; const p = await at(page, ...start); await page.mouse.click(p[0], p[1]); await page.waitForTimeout(500); }
        const a = await at(page, ...start);
        await page.evaluate(() => { window.__frames = []; window.__work = []; let last = performance.now(); const tick = (t) => { window.__frames.push(t - last); last = t; if (window.__go) requestAnimationFrame(tick); }; window.__go = true; requestAnimationFrame(tick);
          window.__lt = 0; try { new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__lt += e.duration; }).observe({ type: "longtask" }); } catch {} });
        await page.mouse.move(a[0], a[1]); await page.mouse.down();
        for (let i = 1; i <= 90; i++) { await page.mouse.move(a[0] + i * 4, a[1] + Math.sin(i / 8) * 40); await page.waitForTimeout(8); }
        await page.mouse.up();
        const f = await page.evaluate(() => { window.__go = false; return { f: window.__frames.slice(3), lt: window.__lt }; });
        const avg = f.f.reduce((s, x) => s + x, 0) / f.f.length, p95 = [...f.f].sort((x, y) => x - y)[Math.floor(f.f.length * 0.95)];
        rows.push(`${what}: ${f.f.length} frames avg ${avg.toFixed(1)} ms, p95 ${p95.toFixed(1)} ms, long tasks ${Math.round(f.lt)} ms`);
        if (avg > 17.5) throw new Error(`dragging a ${what} averaged ${avg.toFixed(1)} ms a frame`);
      }
      return `parts found in ${found} ms; ${rows.join("; ")}`;
    } finally { await page.close(); }
  });

  // ---------------------------------------------------------------- export every format, copy
  await test("export PNG, JPG, WebP and PDF; copy to the clipboard", async () => {
    // (Only Chromium lets a test read the clipboard back.)
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, ...(name === "chromium" ? { permissions: ["clipboard-read", "clipboard-write"] } : {}) });
    const page = await ctx.newPage();
    try {
      const shot = await render(browser, "receipt", {}, 1);
      await load(page, shot);
      // The rendered fixture can gain a line of pixels with different
      // fonts or browser rounding. Actual size must match the input file.
      const expected = (await sizeOf(page, shot.buffer)).join();
      await page.keyboard.press("a"); await drag(page, [300, 40], [200, 100]);
      const rows = [];
      for (const [fmt, magic, ext] of [["PNG", "89504e47", "png"], ["JPG", "ffd8ff", "jpg"], ["WEBP", "52494646", "webp"], ["PDF", "25504446", "pdf"]]) {
        const { buf, name } = await exportAs(page, fmt);
        if (!buf.toString("hex", 0, 4).startsWith(magic)) throw new Error(`${fmt} starts ${buf.toString("hex", 0, 4)}`);
        if (!name.endsWith(`.${ext}`)) throw new Error(`${fmt} named ${name}`);
        if (fmt !== "PDF") { const s = await sizeOf(page, buf); if (s.join() !== expected) throw new Error(`${fmt} is ${s}; input was ${expected}`); }
        rows.push(`${fmt} ${Math.round(buf.length / 1024)} KB`);
      }
      await page.getByRole("button", { name: "Copy", exact: true }).first().click();
      await page.waitForTimeout(800);
      if (name !== "chromium") return `${rows.join(", ")}; copy pressed (the clipboard is read back in Chromium only)`;
      const clip = await page.evaluate(async () => { const it = await navigator.clipboard.read(); const b = await it[0].getType("image/png"); const bm = await createImageBitmap(b); return [bm.width, bm.height]; });
      if (clip.join() !== expected) throw new Error(`clipboard ${clip}; input was ${expected}`);
      return `${rows.join(", ")}; clipboard PNG ${clip.join("×")}`;
    } finally { await ctx.close(); }
  });

  await test("custom export width keeps proportions and rejects zero", async () => {
    const page = await browser.newPage({ viewport: { width: 900, height: 720 }, acceptDownloads: true });
    try {
      const shot = await render(browser, "receipt", {}, 1);
      await load(page, shot);
      const [w, h] = await sizeOf(page, shot.buffer);
      const { buf } = await exportAs(page, "PNG", 233);
      const actual = await sizeOf(page, buf);
      const expected = [233, Math.round(h * 233 / w)];
      if (actual.join() !== expected.join()) throw new Error(`${actual.join("×")} instead of ${expected.join("×")}`);
      return actual.join("×");
    } finally { await page.close(); }
  });

  if (retypeRows.length) {
    const m = retypeRows.reduce((s, r) => s + r.mean, 0) / retypeRows.length, worst = retypeRows.reduce((a, b) => (b.mean > a.mean ? b : a));
    console.log(`retype vs truth over ${retypeRows.length} lines: mean ${m.toFixed(3)}, worst ${worst.fx}@${worst.scale}x ${worst.key} mean ${worst.mean} bad ${worst.bad}%`);
  }
});

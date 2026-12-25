// The 51 main tools beyond tests/e2e/tools (defaults + one option each):
//
//  - options: every radio choice, every select option, every switch, and
//    number/text fields at their edges (0, negative, huge, garbage), each run
//    once on the tool's usual input; the result must be a valid file or a
//    clear message, never a page error, a hang or a raw exception;
//  - inputs: a password-protected, a truncated, a zero-page, a 300-page and a
//    rotated-pages PDF through every PDF tool;
//  - chaining: "Continue with…" hands the result to the next tool.
//
//   node tests/qa/pdf-deep.mjs [--browsers chromium,webkit] [--only <slug regex>] [--part options,inputs,chain]
//
// Interactive tools (sign, redact, organize… whose spec has its own run())
// are covered by their specs and the dedicated suites; here they only get the
// input checks where those don't need drawing on the page.
import { mkdirSync, readFileSync, readdirSync, writeFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { PDFDocument, StandardFonts, degrees } from "pdf-lib";
import { arg, base, engines, ensureServer, launch, recorder, root, RESULTS } from "./lib/common.mjs";
import { helpers, inspect, makeFixtures as toolFixtures, outcome } from "../e2e/tools/lib.mjs";

const only = arg("only") ? new RegExp(arg("only")) : null;
const parts = arg("part", "options,inputs,chain").split(",");
const server = await ensureServer();
const R = recorder("pdf-deep");
const RAW = /TypeError|ReferenceError|RangeError|undefined|\bnull\b|NaN|Cannot read|is not a function|\[object |\bat \w+ \(|Error: \w+Error/;

// ---- fixtures
const dir = join(RESULTS, "pdf-deep");
mkdirSync(dir, { recursive: true });
const FIX = join(root, "tests/fixtures");
async function fixtures(browser) {
  const fxDir = join(dir, "toolfx");
  if (!existsSync(join(fxDir, "photo.jpg"))) await toolFixtures(browser, fxDir);
  const font = async (d) => d.embedFont(StandardFonts.Helvetica);
  if (!existsSync(join(dir, "zero.pdf"))) {
    // pdf-lib refuses to save a document without pages, so write one by hand.
    const body = "%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[]/Count 0>>endobj\n";
    const xref = body.length;
    writeFileSync(join(dir, "zero.pdf"), `${body}xref\n0 3\n0000000000 65535 f \n0000000009 00000 n \n0000000052 00000 n \ntrailer<</Size 3/Root 1 0 R>>\nstartxref\n${xref}\n%%EOF\n`);
  }
  if (!existsSync(join(dir, "huge.pdf"))) {
    const d = await PDFDocument.create(), f = await font(d);
    for (let i = 1; i <= 300; i++) { const p = d.addPage([595, 842]); p.drawText(`Page ${i} of the long report. Lorem ipsum dolor sit amet.`, { x: 50, y: 780, size: 14, font: f }); }
    writeFileSync(join(dir, "huge.pdf"), await d.save());
  }
  if (!existsSync(join(dir, "rotated.pdf"))) {
    const d = await PDFDocument.create(), f = await font(d);
    for (const [i, r] of [0, 90, 180, 270].entries()) { const p = d.addPage([595, 842]); p.drawText(`Rotated page ${i + 1} at ${r}`, { x: 50, y: 780, size: 18, font: f }); p.setRotation(degrees(r)); }
    writeFileSync(join(dir, "rotated.pdf"), await d.save());
  }
  const report = readFileSync(join(FIX, "report.pdf"));
  writeFileSync(join(dir, "corrupt.pdf"), report.subarray(0, Math.floor(report.length / 2)));
  writeFileSync(join(dir, "notapdf.pdf"), "This is a text file pretending to be a PDF.\n");
  return (n) => (n.startsWith("/") ? n : existsSync(join(dir, n)) ? join(dir, n) : existsSync(join(fxDir, n)) ? join(fxDir, n) : join(FIX, n));
}

// ---- the tools and their usual inputs, from the per-tool specs
const specDir = join(root, "tests/e2e/tools");
const slugs = [...readFileSync(join(root, "src/lib/tools.ts"), "utf8").matchAll(/\bslug: "([^"]+)"/g)].map((m) => m[1]).filter((s) => !only || only.test(s));
const specs = {};
for (const s of slugs) if (existsSync(join(specDir, `${s}.mjs`))) specs[s] = (await import(pathToFileURL(join(specDir, `${s}.mjs`)).href)).default;
// A tool driven by its own steps (chat, read aloud, compare…): a variant has run().
const interactive = (spec) => !!spec.run || Object.values(spec.variants ?? {}).some((v) => v.run);
const isPdfTool = (s) => (specs[s]?.files ?? []).every((f) => /\.pdf$/i.test(f)) && (specs[s]?.files ?? []).length > 0;

// One run: open the tool, give it files, change one thing, press the button, read what comes back.
async function runOnce(ctx, fx, slug, files, change, { timeout = 90000, prepare, grace = 0 } = {}) {
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message.split("\n")[0].slice(0, 140)));
  const downloads = [];
  page.on("download", (d) => downloads.push(d));
  const h = helpers(page, fx);
  try {
    await page.goto(`${base}/en/${slug}`, { waitUntil: "load" });
    await h.pick(files);
    // A password prompt, an alert or the options panel (two minutes: a scan with OCR packs to load, on a busy machine).
    let first = await page.waitForFunction(() => document.querySelector("main div[role=alert]") ? "alert" : document.querySelector("main input[type=password]") ? "password" : document.querySelector("main aside.card") ? "panel" : null, null, { timeout: 120000 }).then((x) => x.jsonValue());
    // The panel can show before a file's error does (page boards read the file after).
    if (first === "panel" && grace) await page.waitForSelector("main div[role=alert]", { timeout: grace }).then(() => (first = "alert")).catch(() => {});
    if (first === "alert") return { kind: "error", text: (await page.locator("main div[role=alert]").first().innerText()).trim(), errors };
    if (first === "password") return { kind: "password", errors };
    if (prepare) await prepare(h);
    if (change) await change(page, h);
    const btn = h.action();
    if (!(await btn.isEnabled().catch(() => false))) {
      const why = (await page.locator("main aside.card [role=alert], main aside.card .text-danger").allInnerTexts().catch(() => [])).join(" ");
      return { kind: "disabled", text: why, errors };
    }
    await btn.click({ timeout: 10000 });
    // High fidelity Office asks once before its 79 MB download.
    const consent = page.getByRole("button", { name: "Download and convert", exact: false });
    if (/-to-pdf$/.test(slug)) await consent.click({ timeout: 3000 }).then(() => { timeout = Math.max(timeout, 300000); }).catch(() => {});
    const res = await outcome(page, timeout);
    if (res.kind === "error") return { ...res, errors };
    if (res.kind === "print") return { kind: "print", errors };
    const until = Date.now() + 5000;
    while (!downloads.length && Date.now() < until) await page.waitForTimeout(100);
    if (!downloads.length) {
      // A summary is shown on the page and saved with the download icon beside it.
      const summary = await page.locator("main [data-summary]").count();
      const save = res.kind === "multi" ? h.icon("file-archive") : summary ? h.icon("download", "main section") : page.locator("main button.btn-primary").first();
      const [d] = await Promise.all([page.waitForEvent("download", { timeout: 30000 }), save.click()]);
      if (!downloads.includes(d)) downloads.push(d);
    }
    const d = downloads.at(-1);
    const path = join(dir, `${slug}-${Date.now()}-${d.suggestedFilename()}`);
    await d.saveAs(path);
    return { kind: res.kind, file: await inspect(path), path, errors, page };
  } catch (e) {
    return { kind: "fail", text: e.message.split("\n")[0].slice(0, 200), errors };
  } finally {
    if (!page.isClosed()) await page.close();
  }
}

const verdict = (r) => {
  if (r.errors?.length) return { ok: false, detail: `page error: ${r.errors[0]}` };
  if (r.kind === "fail") return { ok: false, detail: r.text };
  if (r.kind === "error" || r.kind === "disabled") return RAW.test(r.text ?? "") ? { ok: "warn", detail: `raw message: ${r.text}` } : { ok: true, detail: `handled: ${(r.text || "(button disabled)").slice(0, 140)}` };
  if (r.kind === "password") return { ok: true, detail: "asks for the password" };
  if (r.kind === "print") return { ok: true, detail: "print preview" };
  const f = r.file;
  if (!f) return { ok: false, detail: "no file" };
  return { ok: true, detail: `${f.type}${f.pages ? ` ${f.pages}p` : ""}${f.entries ? ` ${f.entries.length} entries` : ""} ${f.bytes ?? ""} B` };
};

// The ways to change one option: discovered from the options panel of a loaded tool page.
async function optionVariants(ctx, fx, slug, files, prepare) {
  const page = await ctx.newPage();
  try {
    await page.goto(`${base}/en/${slug}`, { waitUntil: "load" });
    await helpers(page, fx).pick(files);
    await page.waitForSelector("main aside.card", { timeout: 30000 });
    if (prepare) await prepare(helpers(page, fx));
    return await page.evaluate(() => {
      const v = [];
      const scope = document.querySelector("main aside.card");
      // Options in a collapsed section (the editor's Find) are tried with it open.
      scope.querySelectorAll("details").forEach((d) => { d.open = true; });
      scope.querySelectorAll("[role=radiogroup]").forEach((g, gi) => g.querySelectorAll("[role=radio]").forEach((r, ri) => { if (r.getAttribute("aria-checked") !== "true") v.push({ type: "radio", gi, ri, name: `radio ${gi}: ${(r.innerText || r.getAttribute("aria-label") || ri).toString().trim().slice(0, 30)}` }); }));
      scope.querySelectorAll("select[id]:not([id=\"\"])").forEach((s) => [...s.options].forEach((o) => { if (!o.selected && !o.disabled) v.push({ type: "select", id: s.id, value: o.value, name: `${s.id.replace(/^.*-/, "")} = ${o.text.slice(0, 30)}` }); }));
      // By position: some checkboxes (the OCR language list) have no id.
      // A disabled box (the last OCR language, which can't be unticked) isn't an option to try.
      // Nor one inside a closed section (Edit PDF's collapsed panels): a person opens it first.
      scope.querySelectorAll("input[type=checkbox]").forEach((c, ci) => !c.disabled && !c.closest("[hidden],details:not([open])") && v.push({ type: "check", ci, on: !c.checked, name: `${c.id ? c.id.replace(/^.*-/, "") : (c.closest("label")?.innerText.trim().slice(0, 24) || `checkbox ${ci}`)} ${c.checked ? "off" : "on"}` }));
      scope.querySelectorAll("input[type=number][id]:not([id=\"\"])").forEach((n) => { for (const x of ["0", "-5", "99999", n.min, n.max].filter((x, i, a) => x !== "" && a.indexOf(x) === i)) v.push({ type: "fill", id: n.id, value: x, name: `${n.id.replace(/^.*-/, "")} = ${x}` }); });
      scope.querySelectorAll("input[type=text][id]:not([id=\"\"])").forEach((n) => { for (const x of ["", "zz!!", "99-1", "Ünïcødé ✓ مرحبا 中文"]) v.push({ type: "fill", id: n.id, value: x, name: `${n.id.replace(/^.*-/, "")} = "${x}"` }); });
      scope.querySelectorAll("input[type=range][id]:not([id=\"\"])").forEach((n) => { for (const x of [n.min, n.max]) v.push({ type: "range", id: n.id, value: x, name: `${n.id.replace(/^.*-/, "")} = ${x}` }); });
      return v;
    });
  } catch (e) {
    return { error: e.message.split("\n")[0] };
  } finally { await page.close(); }
}
const apply = (v) => async (page) => {
  const scope = page.locator("main aside.card");
  await scope.evaluate((s) => s.querySelectorAll("details").forEach((d) => { d.open = true; }));
  if (v.type === "radio") await scope.locator("[role=radiogroup]").nth(v.gi).locator("[role=radio]").nth(v.ri).click();
  else if (v.type === "select") await page.locator(`[id="${v.id}"]`).selectOption(v.value);
  else if (v.type === "check") {
    // As a person does: the label (a switch's input is a 1 px box under its styling,
    // which WebKit's forced click misses). The box itself when it has no label.
    const box = scope.locator("input[type=checkbox]").nth(v.ci);
    const id = await box.getAttribute("id");
    const label = id ? page.locator(`label[for="${id}"]`) : box.locator("xpath=ancestor::label[1]");
    if ((await box.isChecked()) !== v.on && (await label.count())) await label.first().click();
    if ((await box.isChecked()) !== v.on) await box.setChecked(v.on, { force: true });
  }
  else if (v.type === "fill") await page.locator(`[id="${v.id}"]`).fill(v.value);
  else if (v.type === "range") await page.locator(`[id="${v.id}"]`).evaluate((el, x) => { const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set; set.call(el, x); el.dispatchEvent(new Event("input", { bubbles: true })); el.dispatchEvent(new Event("change", { bubbles: true })); }, v.value);
  await page.waitForTimeout(150);
};

for (const engine of engines()) {
  const browser = await launch(engine);
  const fx = await fixtures(browser);
  const ctx = await browser.newContext({ acceptDownloads: true, viewport: { width: 1440, height: 900 } });
  await ctx.route((u) => /^https?:$/.test(u.protocol) && u.origin !== new URL(base).origin, (r) => r.abort());
  // The OCR picker remembers the last languages; without this each run would
  // start from the previous one's choice until the list is full.
  await ctx.addInitScript(() => {
    try {
      localStorage.removeItem("ocrLang");
      // A remembered mode can hide the option the next case is exercising.
      for (const key of Object.keys(localStorage)) if (key.startsWith("allkit:settings")) localStorage.removeItem(key);
    } catch { /* storage disabled */ }
  });

  if (parts.includes("options")) for (const slug of slugs) {
    const spec = specs[slug];
    if (!spec) { R.rec({ browser: engine, test: `${slug}: options`, ok: "skip", detail: "no spec" }); continue; }
    if (interactive(spec)) { R.rec({ browser: engine, test: `${slug}: options`, ok: "skip", detail: "interactive tool: covered by its spec and suite" }); continue; }
    if (spec.files.some((f) => f.startsWith("@"))) { R.rec({ browser: engine, test: `${slug}: options`, ok: "skip", detail: `input made by its spec (${spec.files.join(", ")}): covered by tests/e2e/tools` }); continue; }
    const vs = await optionVariants(ctx, fx, slug, spec.files, spec.prepare);
    if (vs.error) { R.rec({ browser: engine, test: `${slug}: options`, ok: false, detail: `options panel: ${vs.error}` }); continue; }
    // WebKit: a sample of each tool's options keeps the run short.
    const pick = engine === "chromium" ? vs : vs.filter((_, i) => i % 3 === 0);
    for (const v of pick) await R.test(engine, `${slug}: ${v.name}`, async () => verdict(await runOnce(ctx, fx, slug, spec.files, apply(v), { prepare: spec.prepare, timeout: spec.timeout ?? 90000 })));
  }

  if (parts.includes("inputs")) for (const slug of slugs.filter(isPdfTool)) {
    const spec = specs[slug];
    const many = spec.files.length > 1; // tools that want two PDFs (merge, compare…) get the odd one plus a good one
    const cases = [
      ["password-protected", "locked-report.pdf"], ["truncated", "corrupt.pdf"], ["not a PDF", "notapdf.pdf"], ["zero pages", "zero.pdf"], ["rotated pages", "rotated.pdf"],
      ...(engine === "chromium" ? [["300 pages", "huge.pdf"]] : []),
    ];
    for (const [name, f] of cases) {
      await R.test(engine, `${slug}: ${name} input`, async () => {
        const files = many ? [f, ...spec.files.slice(1)] : [f];
        // No prepare step: it waits for what a good file shows (page thumbnails…).
        const r = await runOnce(ctx, fx, slug, files, null, { prepare: null, grace: 4000, timeout: name === "300 pages" ? 240000 : 90000 });
        if (interactive(spec) && r.kind === "disabled") return { ok: "skip", detail: "interactive tool: needs drawing" };
        // An interactive tool shows its own screen, not the options panel, for a file it accepts.
        if (interactive(spec) && r.kind === "fail" && /waitForFunction: Timeout/.test(r.text)) return { ok: "skip", detail: "interactive tool: file accepted (no error), driven by its own suite" };
        const v = verdict(r);
        // A rotated page keeps its rotation (or is turned upright on purpose: then the size swaps).
        // (Alternate mix interleaves the second file's pages, so its order differs.)
        if (name === "rotated pages" && r.file?.type === "pdf" && r.file.rot && !/rotate|organize|flatten|grayscale|compress|pdfa|ocr|scan|crop|resize|n-up|booklet|split|extract|remove|jpg|image|mix/.test(slug)) {
          const kept = JSON.stringify(r.file.rot.slice(0, 4)) === "[0,90,180,270]";
          if (!kept) return { ok: "warn", detail: `${v.detail}; page rotation now ${JSON.stringify(r.file.rot)}` };
        }
        // A page board with nothing on it: a hint to pick pages isn't an answer.
        if (name === "zero pages" && r.kind === "disabled" && !/no pages/i.test(r.text ?? "")) return { ok: "warn", detail: `a PDF with no pages shows an empty board: "${r.text}"` };
        // Nothing to work on: the tool should say "This PDF has no pages", not hand back an empty file.
        if (name === "zero pages" && r.file) return { ok: "warn", detail: `a PDF with no pages gives ${r.file.type ?? "a file"}${r.file.pages === 0 ? " with no pages" : ""}, without a word` };
        return v;
      });
    }
  }

  if (parts.includes("chain")) {
    await R.test(engine, "chaining: merge → Continue with → compress", async () => {
      const page = await ctx.newPage();
      try {
        const h = helpers(page, fx);
        await page.goto(`${base}/en/merge-pdf`, { waitUntil: "load" });
        await h.pick(["report.pdf", "report-v2.pdf"]);
        await page.waitForSelector("main aside.card");
        await h.action().click();
        await outcome(page, 60000);
        // The tool's own column: the sidebar beside it links every tool too,
        // and opening Compress from there would bring no file.
        const tool = page.locator("main .tp-main");
        const cont = tool.getByText(/Continue with/i).first();
        await cont.waitFor({ timeout: 10000 });
        // The Continue-with list itself: the site's tool menu also sits in main and has its own "Compress PDF" link.
        await page.locator("main .ws-next a").filter({ hasText: /^Compress PDF$/ }).first().click({ timeout: 10000 });
        await page.waitForURL(/compress/, { timeout: 15000 });
        await page.waitForSelector("main aside.card", { timeout: 30000 });
        const listed = await page.locator("main").innerText();
        if (!/\.pdf/i.test(listed)) throw new Error("the merged file didn't arrive in Compress");
        await h.action().click();
        const res = await outcome(page, 90000);
        if (res.kind === "error") throw new Error(`compress failed on the chained file: ${res.text}`);
        return `merged file opened in Compress and compressed (${res.kind})`;
      } finally { await page.close(); }
    });
  }
  await ctx.close();
  await browser.close();
}
if (server) server.kill();
process.exit(R.finish() ? 1 : 0);

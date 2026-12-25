// Every kit tool's run() in real browsers, with realistic input and edge cases.
//
//   node tests/qa/kit-direct.mjs [--browsers chromium,webkit] [--only <slug regex>] [--case <variant regex>] [--shard <index>/<count>] [--recycle <tools per browser context>] [--quick | --oracles | --options]
//
// The kit (src/lib/kit) is bundled with tests/qa/lib/inpage.ts and loaded into
// a blank page on the static server's origin (so /vendor files load as on the
// site). For each tool it runs: the defaults with the tool's sample or a
// fixture (what a visitor sees first), then empty, Unicode/RTL/emoji, huge and
// garbage text, every choice of every select, each toggle flipped, number
// options at min, max, cleared (NaN), negative and huge, and for file tools
// other formats, the wrong file type, an empty file and a 24-megapixel photo.
// Outputs are decoded (images, audio, video, PDF, SVG, JSON) and checked for
// NaN/undefined/[object …] text. Specific known answers live in kit-oracles.mjs.
//
// Results: tests/qa/.results/kit-direct-<browser>.json, and a triage summary
// printed at the end. Defaults, oracles, egress and any crash/hang are failures.
import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { arg, base, engines, ensureServer, launch, save, root } from "./lib/common.mjs";
import { bundleKit } from "./lib/bundle.mjs";
import { makeFixtures, FX } from "./fixtures.mjs";
import { ORACLES } from "./kit-oracles.mjs";
import { defaultFiles } from "./lib/kitplan.mjs";
import { optionWitnesses, revealOption } from "./lib/kit-option-plan.mjs";

// Tools whose defaults can't run by design: a password to type, a sample that is
// broken on purpose to show the validator, or a start time past the 2-second
// test recording, details to write (EXIF Editor) or a LUT to open. A clear message is the right answer for these.
const NEEDS_INPUT = /^(encrypt-file|encrypt-text|decrypt-text|xml-validator|json-validator|ringtone-maker|base64-to-file|text-encoding-converter|exif-editor|apply-lut)$/;
// WebKit on Linux (Playwright) has no video MediaRecorder; the tools say so.
const NO_RECORDER = /can't record video \(MediaRecorder\)/;
const only = arg("only") ? new RegExp(arg("only")) : null;
const caseFilter = arg("case") ? new RegExp(arg("case"), "i") : null;
const shard = arg("shard", "1/1");
const [part, total] = shard.split("/").map(Number);
if (!/^\d+\/\d+$/.test(shard) || part < 1 || total < 1 || part > total || total > 128) throw new Error("Use --shard <index>/<count>, starting at 1.");

// A targeted run (--only) writes its own file, so it never replaces a full run's.
const suffix = (only ? "-only" : arg("family") ? `-${arg("family").replace(/\W+/g, "_")}` : "") + (total > 1 ? `-${part}-of-${total}` : "") + (caseFilter ? "-case" : "");
const family = arg("family") ? new RegExp(`^(${arg("family")})$`) : null; // e.g. --family media|images
const recycle = Number(arg("recycle", "25"));
if (!Number.isSafeInteger(recycle) || recycle < 1) throw new Error("Use a positive --recycle count.");
const quick = process.argv.includes("--quick");
const oraclesOnly = process.argv.includes("--oracles"); // defaults + known answers only
const optionsOnly = process.argv.includes("--options"); // normal UI option paths, not malformed inputs
if ([quick, oraclesOnly, optionsOnly].filter(Boolean).length > 1) throw new Error("Choose one of --quick, --oracles, or --options.");
const made = await makeFixtures();
const server = await ensureServer();
const code = await bundleKit();

const UNICODE = "Ünïcødé — ñ café 中文字 日本語 한국어\nمرحبا بالعالم שלום עולם\n😀👍🏽👨‍👩‍👧 é ‏‮ RTL\n";
const GARBAGE = "\u0000\u0001{{[[<<>>]]}}\\\\'\"`$&%#@!~^*()_+=|;:,.?/ \ud800 \t\r\n<script>alert(1)</script>";
const huge = (s) => { let t = s || "lorem ipsum dolor sit amet 12345, "; while (t.length < 300_000) t += "\n" + t; return t.slice(0, 300_000); };

// Keep the fixture valid when a data converter changes its From selector.
const DATA_SAMPLE = {
  csv: "name,count\nAlice,2\nBob,3", tsv: "name\tcount\nAlice\t2\nBob\t3",
  json: '[{"name":"Alice","count":2},{"name":"Bob","count":3}]',
  ndjson: '{"name":"Alice","count":2}\n{"name":"Bob","count":3}',
  yaml: "- name: Alice\n  count: 2\n- name: Bob\n  count: 3",
  xml: "<rows><row><name>Alice</name><count>2</count></row><row><name>Bob</name><count>3</count></row></rows>",
  html: "<table><thead><tr><th>name</th><th>count</th></tr></thead><tbody><tr><td>Alice</td><td>2</td></tr><tr><td>Bob</td><td>3</td></tr></tbody></table>",
  md: "| name | count |\n| --- | --- |\n| Alice | 2 |\n| Bob | 3 |",
};

const CODE_SAMPLE = { ean13: "123456789012", ean8: "1234567", upca: "12345678901", upce: "123450", itf: "123456", itf14: "1234567890123" };
const SIMPLE_CSV = new Set(["csv-duplicates", "csv-merge-columns", "csv-sort-filter", "csv-column-extractor"]);
const DOC_SAMPLE = { md: "# Audit sample\n\nA **simple** body.", html: "<h1>Audit sample</h1><p>A <strong>simple</strong> body.</p>" };
function optionInput(t, option, witness, assignments, dflt) {
  const o = { ...assignments };
  const current = (key) => o[key] ?? t.opts.find((field) => field.key === key)?.default;
  const converter = t.under ?? t.slug;
  const from = t.convert?.from, to = t.convert?.to;
  // An independent option on a converter still needs different formats.
  if (from && to && current(from) === current(to)) {
    const pick = (key) => t.opts.find((field) => field.key === key)?.choices.find((value) => value !== current(key) && value !== "auto");
    if (option.key === from) o[to] = pick(to);
    else if (option.key === to) o[from] = pick(from);
    else if (!Object.hasOwn(o, from)) o[from] = pick(from);
    else if (!Object.hasOwn(o, to)) o[to] = pick(to);
  }
  const source = from ? current(from) : null;
  const takesFiles = source && t.convert.files?.includes(source);
  const forcedFile = converter === "text-format-converter" ? { docx: "brief.docx", pdf: "two.pdf" }[source] : undefined;
  const files = source ? (takesFiles ? forcedFile ? [forcedFile] : defaultFiles({ ...t, accept: t.convert.accept?.[source], input: t.convert.many ? "files" : "file" }) : []) : dflt.files;
  let text = dflt.text;
  if (converter === "data-converter" && source) text = DATA_SAMPLE[source] ?? text;
  if (converter === "text-format-converter" && source) text = DOC_SAMPLE[source] ?? text;
  if (t.slug === "barcode-generator") text = CODE_SAMPLE[current("kind")] ?? text;
  if (t.slug === "json-validator") text = '{"name":"First","name":"Second"}';
  if (t.slug === "xml-validator") text = "<root><item>One</item><item>Two</item></root>";
  // These known samples have no quoted embedded commas; every comma is
  // therefore a separator, not data that would have to be quoted/escaped.
  if (SIMPLE_CSV.has(t.slug) && option.key === "delim" && witness.value) text = text.replaceAll(",", witness.value);
  return { ...dflt, text, files, o };
}

const fxOk = (n) => made[n] === true || existsSync(join(FX, n.split(">")[0]));
function variants(t) {
  const v = [];
  const isFile = t.input === "file" || t.input === "files";
  const files = isFile ? defaultFiles(t) : undefined;
  // The fixtures' clips are 3 s long: Video Splitter's every 60 s has nothing to cut there.
  const dflt = { text: t.sample ?? "", text2: t.sample2 ?? "", files, ...(t.slug === "video-splitter" ? { o: { every: 1 } } : {}) };
  v.push({ name: "default", kind: "default", spec: { ...dflt } });
  if (quick) return v;
  if (optionsOnly) {
    for (const o of t.opts) {
      const reveal = revealOption(t, o.key);
      // A dead schema field cannot be exercised through a real control.
      if (!reveal) continue;
      for (const witness of optionWitnesses(o)) {
        // Image controls take user files and then store data URLs. Only actual
        // UI tests should count these. Generic free text is also not an
        // assertion that a specific option's input grammar is supported.
        if (witness.image || o.type === "text" || o.type === "textarea") continue;
        const overrides = { ...dflt.o, ...Object.fromEntries(reveal), [o.key]: witness.value };
        v.push({ name: `${o.key}=${witness.value}${witness.custom ? " (custom)" : ""}`, kind: "option",
          spec: optionInput(t, o, witness, overrides, dflt) });
      }
    }
    return v;
  }
  if (oraclesOnly) { for (const [i, oc] of (ORACLES[t.slug] ?? []).entries()) v.push({ name: `oracle ${i + 1}${oc.name ? ": " + oc.name : ""}`, kind: "oracle", oracle: oc, spec: { ...dflt, ...oc.spec, full: true } }); return v; }
  if (t.input === "text") {
    v.push({ name: "empty text", kind: "edge", spec: { ...dflt, text: "" } });
    v.push({ name: "unicode/RTL/emoji", kind: "edge", spec: { ...dflt, text: UNICODE } });
    v.push({ name: "huge text 300 KB", kind: "edge", spec: { ...dflt, text: huge(t.sample) }, perf: true });
    v.push({ name: "garbage text", kind: "edge", spec: { ...dflt, text: GARBAGE } });
  }
  if (t.input === "two") {
    v.push({ name: "both empty", kind: "edge", spec: { text: "", text2: "" } });
    v.push({ name: "identical", kind: "edge", spec: { text: t.sample ?? "a", text2: t.sample ?? "a" } });
    v.push({ name: "unicode", kind: "edge", spec: { text: UNICODE, text2: UNICODE.replace("café", "cafe") } });
    v.push({ name: "huge", kind: "edge", spec: { text: huge(t.sample), text2: huge(t.sample2) }, perf: true });
  }
  for (const o of t.opts) {
    const reveal = revealOption(t, o.key);
    if (!reveal) continue;
    const optionDefaults = { ...dflt.o, ...Object.fromEntries(reveal) };
    if (o.type === "select") for (const c of o.choices) { if (c !== o.default) v.push({ name: `${o.key}=${c}`, kind: "option", spec: { ...dflt, o: { ...optionDefaults, [o.key]: c } } }); }
    if (o.type === "toggle") v.push({ name: `${o.key}=${!o.default}`, kind: "option", spec: { ...dflt, o: { ...optionDefaults, [o.key]: !o.default } } });
    if (o.type === "number" || o.type === "range") {
      const vals = new Set([o.min, o.max].filter((x) => x != null && x !== o.default));
      for (const x of vals) v.push({ name: `${o.key}=${x}`, kind: "option", spec: { ...dflt, o: { ...optionDefaults, [o.key]: x } } });
      v.push({ name: `${o.key}=NaN (cleared field)`, kind: "extreme", spec: { ...dflt, o: { ...optionDefaults, [o.key]: NaN } } });
      v.push({ name: `${o.key}=0`, kind: "extreme", spec: { ...dflt, o: { ...optionDefaults, [o.key]: 0 } } });
      v.push({ name: `${o.key}=-1e6`, kind: "extreme", spec: { ...dflt, o: { ...optionDefaults, [o.key]: -1e6 } } });
      v.push({ name: `${o.key}=1e9`, kind: "extreme", spec: { ...dflt, o: { ...optionDefaults, [o.key]: 1e9 } } });
    }
    if (o.type === "text" || o.type === "textarea") {
      v.push({ name: `${o.key}=""`, kind: "extreme", spec: { ...dflt, o: { ...optionDefaults, [o.key]: "" } } });
      v.push({ name: `${o.key}=unicode`, kind: "extreme", spec: { ...dflt, o: { ...optionDefaults, [o.key]: "Ünï 中文 مرحبا 😀" } } });
    }
    if (o.type === "date" || o.type === "datetime") v.push({ name: `${o.key}=""`, kind: "extreme", spec: { ...dflt, o: { ...optionDefaults, [o.key]: "" } } });
    if (o.type === "color") v.push({ name: `${o.key}=bad colour`, kind: "extreme", spec: { ...dflt, o: { ...optionDefaults, [o.key]: "notacolour" } } });
  }
  if (isFile) {
    const a = (t.accept ?? "").toLowerCase();
    const img = /image\/\*/.test(a);
    v.push({ name: "no file", kind: "edge", spec: { ...dflt, files: [] } });
    v.push({ name: "wrong type", kind: "edge", spec: { ...dflt, files: [/image|pdf|audio|video|font|zip|xlsx/.test(a) ? "notes.txt>notes.png" : "fake.png"] } });
    const ext = (files?.[0] ?? "x.bin").split(".").pop();
    v.push({ name: "empty file", kind: "edge", spec: { ...dflt, files: [`empty.txt>empty.${ext}`] } });
    if (/pdf/.test(a)) {
      v.push({ name: "encrypted PDF", kind: "edge", spec: { ...dflt, files: ["locked-report.pdf"] } });
      v.push({ name: "corrupt PDF", kind: "edge", spec: { ...dflt, files: ["corrupt.pdf"] } });
      v.push({ name: "scanned PDF", kind: "edge", spec: { ...dflt, files: ["scanned.pdf"] } });
      v.push({ name: "image PDF", kind: "edge", spec: { ...dflt, files: ["images.pdf"] } });
    }
    if (img) {
      for (const f of ["photo.png", "photo.webp", "anim.gif", "photo.bmp", "photo.avif", "photo.tiff", "photo.heic", "drawing.svg", "tiny.png", "exif.jpg"]) if (fxOk(f)) v.push({ name: `format ${f}`, kind: "format", spec: { ...dflt, files: t.input === "files" ? [f, "photo.jpg"] : [f] } });
      if (fxOk("huge.jpg")) v.push({ name: "24 MP photo", kind: "edge", perf: true, spec: { ...dflt, files: ["huge.jpg"] } });
    }
    if (/audio/.test(a)) for (const f of ["tone.mp3", "tone.ogg", "tone.m4a", "tone.flac", "clip.webm"]) if (fxOk(f)) v.push({ name: `format ${f}`, kind: "format", spec: { ...dflt, files: t.input === "files" ? [f, "tone.wav"] : [f] } });
    if (/video/.test(a)) for (const f of ["clip.webm", "clip.mov"]) if (fxOk(f)) v.push({ name: `format ${f}`, kind: "format", spec: { ...dflt, files: t.input === "files" ? [f, "clip.mp4"] : [f] } });
    if (/csv/.test(a)) v.push({ name: "format tsv", kind: "format", spec: { ...dflt, files: ["data.tsv"] } });
  }
  for (const [i, oc] of (ORACLES[t.slug] ?? []).entries()) v.push({ name: `oracle ${i + 1}${oc.name ? ": " + oc.name : ""}`, kind: "oracle", oracle: oc, spec: { ...dflt, ...oc.spec, full: true } });
  // Slow by design: oxipng's level 6 (and anything above, which is held to 6) takes
  // about 30 s on a 1080p PNG; "every size" makes 48 pictures from each input.
  for (const x of v) if (/^(e_level=(6|1e9)|every=true)$/.test(x.name)) x.perf = true;
  return v;
}

// PDF outputs of oracle runs come back as base64; their text is read here with pdf.js.
let pdfjs;
async function addPdfText(o) {
  if (o.kind === "parts") { for (const p of o.parts) await addPdfText(p); return; }
  if (o.kind === "pdf" && o.b64) {
    pdfjs ??= await import(join(root, "node_modules/pdfjs-dist/legacy/build/pdf.mjs"));
    const doc = await pdfjs.getDocument({ data: new Uint8Array(Buffer.from(o.b64, "base64")), verbosity: 0, isEvalSupported: false }).promise;
    const pages = [];
    // Also where each text item sits on the page as shown (after /Rotate), as
    // fractions from the top-left, and whether it reads left to right.
    o.pdfItems = []; o.pdfShown = [];
    for (let i = 1; i <= doc.numPages; i++) {
      const pg = await doc.getPage(i), vp = pg.getViewport({ scale: 1 }), items = (await pg.getTextContent()).items;
      pages.push(items.map((x) => x.str).join(" "));
      o.pdfShown.push([Math.round(vp.width), Math.round(vp.height)]);
      for (const it of items.filter((x) => x.str.trim())) {
        const [vx, vy] = vp.convertToViewportPoint(it.transform[4], it.transform[5]), t = vp.transform;
        const dx = t[0] * it.transform[0] + t[2] * it.transform[1], dy = t[1] * it.transform[0] + t[3] * it.transform[1];
        o.pdfItems.push({ page: i, str: it.str, x: +(vx / vp.width).toFixed(3), y: +(vy / vp.height).toFixed(3), upright: dx > 0 && Math.abs(dy) < Math.abs(dx) / 10 });
      }
    }
    o.pdfText = pages.join("\n");
    delete o.b64;
  }
}

const RAW = /is not a function|Cannot read propert|undefined is not|null is not|is not defined|Maximum call stack|Failed to execute|The source image|InvalidStateError|EncodingError|NotSupportedError|is not iterable|Unexpected token|Unexpected end of JSON|Invalid array length|out of memory|RangeError|DataCloneError|reading '|Can't find variable/;

async function main() {
  const summary = {};
  let fatal = 0;
  for (const engine of engines()) {
    let browser = await launch(engine);
    let ctx, page;
    const fresh = async () => {
      if (ctx) await ctx.close().catch(() => {});
      ctx = await browser.newContext({ bypassCSP: true });
      ctx.foreign = [];
      await ctx.route("**/*", async (r) => {
        const u = new URL(r.request().url());
        if (u.pathname === "/__qa/harness") return r.fulfill({ contentType: "text/html", body: "<!doctype html><meta charset=utf-8><title>qa</title><body></body>" });
        if (u.pathname.startsWith("/__qa/fx/")) {
          const p = join(FX, decodeURIComponent(u.pathname.slice(9)));
          return existsSync(p) ? r.fulfill({ body: readFileSync(p) }) : r.fulfill({ status: 404, body: "missing" });
        }
        if (u.origin !== new URL(base).origin && !/^(blob|data):/.test(u.protocol)) { ctx.foreign.push(u.href); return r.abort(); }
        return r.continue();
      });
      page = await ctx.newPage();
      page.on("pageerror", (e) => { page.lastError = e.message; });
      await page.goto(base + "/__qa/harness");
      await page.addScriptTag({ content: code });
      await page.waitForFunction(() => !!window.QA);
    };
    const reset = async () => {
      try { await fresh(); }
      catch {
        await browser.close().catch(() => {});
        browser = await launch(engine);
        ctx = null;
        await fresh();
      }
    };
    await reset();
    const meta = (await page.evaluate(() => window.QA.meta))
      .filter((t) => (!only || only.test(t.slug)) && (!family || family.test(t.family)))
      .filter((_, index) => index % total === part - 1);
    const runs = [];
    const tag = (quick ? "-quick" : oraclesOnly ? "-oracles" : optionsOnly ? "-options" : "") + suffix;
    const checkpoint = () => save(`kit-direct-${engine}${tag}-partial.json`, runs);
    let i = 0;
    for (const t of meta) {
      i++;
      if (t.custom) { runs.push({ slug: t.slug, family: t.family, variant: "-", status: "custom", detail: `custom screen "${t.custom}" (kit-custom.mjs)` }); continue; }
      const vs = variants(t).filter((v) => !caseFilter || caseFilter.test(v.name));
      for (const v of vs) {
        if (process.env.QA_TRACE) console.log(t.slug, v.name);
        const media = /audio|video|gif|frames|sprite/.test(t.accept ?? "") || /video|audio|gif/.test(t.slug);
        const limit = v.perf ? 60000 : media ? 45000 : 15000;
        ctx.foreign = [];
        const t0 = Date.now();
        let r, timer;
        try {
          r = await Promise.race([
            page.evaluate(([s, spec]) => window.QA.run(s, spec), [t.slug, v.spec]),
            new Promise((_, rej) => { timer = setTimeout(() => rej(new Error("HANG")), limit); }),
          ]);
        } catch (e) {
          r = { status: /HANG/.test(e.message) ? "hang" : "crash", error: e.message.split("\n")[0].slice(0, 200), ms: Date.now() - t0 };
        } finally { clearTimeout(timer); }
        const rec = { slug: t.slug, family: t.family, input: t.input, variant: v.name, kind: v.kind, ...r };
        if (ctx.foreign.length) rec.foreign = [...new Set(ctx.foreign)].slice(0, 5);
        if (v.oracle) {
          try {
            if (r.out) await addPdfText(r.out);
            // A thrown error is shown to the user like a returned one.
            const verdict = r.status === "ok" || r.status === "error" ? await v.oracle.expect(r.out, r) : r.status === "threw" ? await v.oracle.expect({ kind: "error", error: r.error }, r) : `status ${r.status}: ${r.error}`;
            rec.oracle = verdict === true ? "pass" : String(verdict);
          } catch (e) { rec.oracle = "oracle threw: " + e.message; }
        }
        // Verdict for this run.
        if (r.status === "hang" || r.status === "crash") rec.verdict = "fail";
        else if (rec.foreign) rec.verdict = "fail";
        else if (v.kind === "oracle") rec.verdict = rec.oracle === "pass" ? "pass" : "fail";
        else if (v.kind === "default" && engine === "webkit" && NO_RECORDER.test(r.error ?? "")) rec.verdict = "skip";
        // The image AI runs in a module worker the esbuild bundle here doesn't emit; kit-ui runs it on the real site.
        else if (v.kind === "default" && /^ai-(image-upscaler|background-remover)$/.test(t.slug) && /AI worker couldn't start/.test(r.error ?? "")) rec.verdict = "skip";
        else if (v.kind === "default") rec.verdict = r.status === "ok" && !r.flags?.length ? "pass" : r.status === "ok" ? "warn" : t.slug === "decrypt-file" ? "skip" : NEEDS_INPUT.test(t.slug) && !RAW.test(r.error ?? "") ? "pass-handled" : "fail";
        else if (r.status === "threw" || r.status === "error") rec.verdict = RAW.test(r.error ?? "") ? "warn-raw" : optionsOnly ? "needs-fixture-or-review" : "pass-handled";
        else rec.verdict = r.flags?.length ? "warn" : "pass";
        if (v.perf && r.ms > 10000) rec.slow = true;
        runs.push(rec);
        if (r.status === "crash" || r.status === "hang") { checkpoint(); await reset(); }
      }
      if (i % recycle === 0) {
        process.stdout.write(`${engine}: ${i}/${meta.length} tools, ${runs.length} runs\r`);
        checkpoint();
        if (i < meta.length) await reset();
      }
    }
    await browser.close();
    save(`kit-direct-${engine}${tag}.json`, runs);
    // Triage summary.
    const by = (f) => runs.filter(f);
    const tools = new Set(runs.map((r) => r.slug));
    const toolVerdict = {};
    for (const s of tools) {
      const rs = runs.filter((r) => r.slug === s);
      if (rs[0].status === "custom") { toolVerdict[s] = "custom"; continue; }
      const d = rs.find((r) => r.kind === "default");
      toolVerdict[s] = d?.verdict === "fail" || rs.some((r) => r.kind === "oracle" && r.verdict === "fail") ? "broken"
        : rs.some((r) => ["fail", "warn", "warn-raw", "needs-fixture-or-review"].includes(r.verdict)) ? "issues" : d?.verdict === "skip" ? "skip" : "works";
    }
    const count = {};
    const optionResults = Object.create(null);
    for (const r of by((r) => r.kind === "option")) optionResults[r.verdict] = (optionResults[r.verdict] ?? 0) + 1;
    for (const v of Object.values(toolVerdict)) count[v] = (count[v] ?? 0) + 1;
    summary[engine] = { tools: tools.size, runs: runs.length, count, ...(optionsOnly ? { optionResults } : {}) };
    console.log(`\n== ${engine}: ${tools.size} tools, ${runs.length} runs`, count);
    for (const r of by((r) => r.kind === "default" && r.verdict !== "pass")) console.log(`DEFAULT ${r.verdict.toUpperCase()}  ${r.slug}: ${r.status} ${r.error ?? ""} ${(r.flags ?? []).join("; ")}`.slice(0, 300));
    for (const r of by((r) => r.kind === "oracle" && r.verdict !== "pass")) console.log(`ORACLE FAIL  ${r.slug} ${r.variant}: ${r.oracle}`.slice(0, 300));
    for (const r of by((r) => r.status === "hang" || r.status === "crash")) console.log(`HANG/CRASH  ${r.slug} [${r.variant}] ${r.error}`);
    if (optionsOnly) console.log("Option engine outcomes:", optionResults);
    for (const r of by((r) => r.foreign)) console.log(`EGRESS  ${r.slug} [${r.variant}] ${r.foreign.join(" ")}`);
    fatal += by((r) => r.verdict === "fail" || (optionsOnly && r.kind === "option" && r.verdict !== "pass")).length + (runs.some((r) => r.status !== "custom") ? 0 : 1);
    save(`kit-direct-${engine}${tag}-tools.json`, toolVerdict);
  }
  save(`kit-direct-summary${quick ? "-quick" : oraclesOnly ? "-oracles" : optionsOnly ? "-options" : ""}${suffix}.json`, summary);
  if (server) server.kill();
  process.exit(fatal ? 1 : 0);
}
await main();

// Every kit tool page of the static build, through its real UI.
//
//   node tests/qa/kit-ui.mjs [--browsers chromium,webkit] [--viewport desktop|phone] [--only <slug regex>] [--shard <index>/<count>]
//
// Opens /en/<slug>, waits for hydration, gives file tools their default
// fixture through the file input, presses Run/Generate where the tool has
// one, and waits for the result area. Checks: the page has the tool's h1 and
// title, a result (or the exact expected validation message) appears, no uncaught page
// errors, no console errors, no CSP violations and no request leaves the
// origin. Custom screens are only checked for rendering here (kit-custom.mjs
// drives them). This is default-workflow evidence, not exhaustive option or
// output-equivalence verification. Phone uses a 360 × 700 touch context and
// separate kit-ui-phone[-<shard>]-coverage.json evidence; it doesn't replace desktop.
import { join } from "node:path";
import { existsSync, readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { arg, base, engines, ensureServer, launch, recorder, root, save } from "./lib/common.mjs";
// WebKit reports a fetch cut short by the next navigation (a service-worker
// update check, a route prefetch) as an "access control" error; not a page bug.
const CANCELLED = /due to access control checks/;
import { makeFixtures, FX } from "./fixtures.mjs";
import { defaultFiles } from "./lib/kitplan.mjs";
import { kitForNode } from "./lib/bundle.mjs";

// These tools deliberately ship examples that demonstrate their error messages.
const EXPECTED_ALERTS = new Map([
  ["json-validator", /line\s*\d|JSON/i],
  ["xml-validator", /line\s*\d|closing tag|mismatch/i],
  ["decrypt-text", /^Paste the encrypted text first\.$/],
]);
// Pair pages must get the advertised input, not a generic fallback that
// their converter would silently switch "From" to.
const PAIR_FIXTURES = {
  "image-converter": {
    jpeg: "photo.jpg", png: "photo.png", webp: "photo.webp", heic: "photo.heic",
    avif: "photo.avif", tiff: "photo.tiff", bmp: "photo.bmp", gif: "anim.gif",
    svg: "drawing.svg", pdf: "two.pdf", tga: "photo.tga",
  },
  "data-converter": { xlsx: "people.xlsx" },
  "text-format-converter": { pdf: "two.pdf", docx: "brief.docx" },
  "media-converter": {
    mov: "clip.mov", mkv: "clip.mkv", webm: "clip-opus.webm", mp4: "clip.mp4",
    wav: "tone.wav", m4a: "tone.m4a", flac: "tone.flac", mp3: "tone.mp3",
  },
};
const workOrigin = new URL(base).origin;
const strict = process.argv.includes("--strict");
const recycle = Number(arg("recycle", "25"));
if (!Number.isSafeInteger(recycle) || recycle < 1) throw new Error("Use a positive --recycle count.");
const only = arg("only") ? new RegExp(arg("only")) : null;
const viewport = arg("viewport", "desktop");
if (!["desktop", "phone"].includes(viewport)) throw new Error("Use --viewport desktop or phone.");
const phone = viewport === "phone";
const shard = arg("shard", "1/1");
const [part, total] = shard.split("/").map(Number);
if (!/^\d+\/\d+$/.test(shard) || part < 1 || total < 1 || part > total || total > 64) throw new Error("Use --shard <index>/<count>, starting at 1");
await makeFixtures();
const server = await ensureServer();
const KIT = await kitForNode();
const MAIN = new Set([...readFileSync(join(root, "src/lib/tools.ts"), "utf8").matchAll(/\bslug: "([a-z0-9-]+)"/g)].map((m) => m[1]));
const prefix = phone ? "kit-ui-phone" : "kit-ui";
const name = total > 1 ? `${prefix}-${part}-of-${total}` : prefix;
const R = recorder(name);
let interrupted = false;
const selected = KIT.filter((t, i) => (!only || only.test(t.slug)) && i % total === part - 1);
const registry = KIT.map((t) => ({
  slug: t.slug,
  scope: MAIN.has(t.slug) ? "main-route" : t.slug === "decrypt-file" ? "custom-round-trip" : t.custom ? "custom-render" : "workflow",
}));
if (new Set(registry.map((t) => t.slug)).size !== registry.length) throw new Error("Duplicate Kit slugs in the registry");
const browserNames = engines();

for (const engine of browserNames) {
  const browser = await launch(engine);
  let ctx;
  let throttled = 0;
  const foreign = [];
  // Only web requests count: chrome:// and chrome-extension:// are Chromium's own
  // PDF viewer drawing a PDF result, not the page reaching out.
  for (const [i, t] of selected.entries()) {
    // A full sweep shouldn't retain every prior page's service-worker caches,
    // browser storage or preferences. Each shard still runs the real worker.
    if (i % recycle === 0) {
      if (ctx) await ctx.close();
      ctx = await browser.newContext(phone
        ? { viewport: { width: 360, height: 700 }, hasTouch: true, isMobile: engine !== "firefox" }
        : { viewport: { width: 1280, height: 900 } });
      await ctx.route((u) => /^https?:$/.test(u.protocol) && u.origin !== workOrigin, (r) => { foreign.push(r.request().url()); return r.abort(); });
    }
    let rateLimited = false;
    await R.test(engine, t.slug, async () => {
      const page = await ctx.newPage();
      const errors = [], consoleErr = [], assets = [];
      let phase = "navigation";
      await page.addInitScript(() => {
        window.__csp = [];
        document.addEventListener("securitypolicyviolation", (e) => window.__csp.push(e.blockedURI + " " + e.violatedDirective));
      });
      page.on("response", (r) => {
        const important = ["document", "script", "stylesheet", "worker"].includes(r.request().resourceType());
        if (r.status() === 429) rateLimited = true;
        if (r.status() >= 400 && important) assets.push(`${r.status()} ${new URL(r.url()).pathname}`);
      });
      page.on("pageerror", (e) => !CANCELLED.test(e.message) && errors.push(e.message.slice(0, 160)));
      page.on("console", (m) => { if (m.type() === "error" && !/favicon|Failed to load resource: the server responded with a status of 404/.test(m.text())) consoleErr.push(m.text().slice(0, 160)); });
      foreign.length = 0;
      // Use the layout viewport, not innerWidth: a mobile browser can widen
      // innerWidth to fit an overflowing page, masking the horizontal scroll.
      async function checkPhoneWidth(where) {
        if (!phone) return;
        const { width, scroll } = await page.evaluate(() => ({
          width: document.documentElement.clientWidth,
          scroll: Math.max(document.documentElement.scrollWidth, document.body.scrollWidth),
        }));
        if (width > 361 || scroll - width > 1) throw new Error(`horizontal overflow at ${where}: ${scroll}px of content in a ${width}px layout viewport (360px device)`);
      }
      async function inPhoneSettings(workspace, control, action) {
        if (!phone || !(await control.evaluate((el) => !!el.closest(".kw-panel")))) return action();
        const handle = workspace.locator(".kw-panel .tk-grab").first();
        if (!(await handle.isVisible()) || await handle.getAttribute("aria-expanded") === "true") return action();
        await handle.click();
        await workspace.locator('.kw-panel .tk-grab[aria-expanded="true"]').waitFor({ timeout: 5000 });
        await checkPhoneWidth("open settings");
        try {
          return await action();
        } finally {
          // A tool can remove a settings panel as its options change, so
          // only close a sheet we opened and which is still available.
          if (await handle.isVisible() && await handle.getAttribute("aria-expanded") === "true") await handle.click();
        }
      }
      async function checkDiagnostics() {
        const csp = (await page.evaluate(() => window.__csp ?? [])).filter((x) => !/^(chrome|chrome-extension):/.test(x));
        if (assets.length) throw new Error("asset: " + assets[0]);
        if (errors.length) throw new Error("page error: " + errors[0]);
        if (foreign.length || csp.length) throw new Error("egress/CSP: " + [...foreign, ...csp].slice(0, 2).join(" "));
      }
      try {
        // A kit tool sharing a main tool's slug (pdf-viewer) is shown as the main tool.
        if (MAIN.has(t.slug)) return { ok: "skip", scope: "main-route", detail: "shown as the main tool of the same name" };
        const nav = await page.goto(`${base}/en/${t.slug}`, { waitUntil: "domcontentloaded" });
        if (!nav?.ok()) throw new Error(`tool route returned HTTP ${nav?.status() ?? "unknown"}`);
        phase = "hydration";
        const workspace = page.locator(`[data-kit-tool="${t.slug}"]`).first();
        await workspace.waitFor({ timeout: 20000 });
        const h1 = (await page.locator("h1").first().innerText()).replace(/\s+/g, " ").trim();
        const title = await page.title();
        if (h1.replace(/\s/g, "") !== t.name.replace(/\s/g, "")) throw new Error(`h1 "${h1}" ≠ "${t.name}"`);
        if (!title.includes(t.name)) throw new Error(`title "${title}"`);
        await checkPhoneWidth("loaded workspace");
        if (t.custom) {
          const custom = page.locator(`[data-kit-tool="${t.slug}"]`);
          const controls = custom.locator("button, input, textarea, select");
          const alert = custom.getByRole("alert");
          await controls.or(alert).first().waitFor({ state: "attached", timeout: 20000 });
          await checkPhoneWidth("custom workspace");
          if (rateLimited) return { ok: "warn", detail: "host rate-limited app assets; custom screen not counted" };
          const n = await controls.count();
          if (!n) return { ok: "warn", detail: `custom screen shows only a message: ${(await alert.first().innerText()).slice(0, 140)}` };
          await checkDiagnostics();
          if (consoleErr.length) return { ok: "warn", detail: `custom screen; console error: ${consoleErr[0]}` };
          return { ok: true, scope: "custom-render", detail: `custom screen renders (${n} controls)` };
        }
        // Generic renders only once the client-side workspace has loaded. Do not
        // infer readiness from a nested control: some tools have no controls,
        // and CSS previews can render non-React buttons ahead of the settings.
        phase = "input";
        const source = t.opts?.find((o) => o.key === t.convert?.from)?.default;
        const pairFixture = PAIR_FIXTURES[t.under]?.[source];
        if (t.slug === "base64-to-file") await workspace.locator("textarea:not([readonly])").first().fill("data:text/plain;base64,SGVsbG8sIEtpdCE=");
        if (t.slug === "exif-editor") {
          const author = workspace.getByLabel("Author", { exact: true });
          await inPhoneSettings(workspace, author, () => author.fill("AllKit QA"));
        }
        if (t.slug === "encrypt-file" || t.slug === "encrypt-text") {
          const password = workspace.locator("input[type=password]").first();
          await inPhoneSettings(workspace, password, () => password.fill("testing-only-river-moon-4725"));
        }
        if (t.slug === "apply-lut") {
          const lut = workspace.locator("input[data-from-file=cube]");
          await inPhoneSettings(workspace, lut, async () => {
            await lut.setInputFiles({ name: "invert.cube", mimeType: "text/plain", buffer: Buffer.from("LUT_1D_SIZE 2\n1 1 1\n0 0 0\n") });
            await page.waitForFunction(() => document.querySelector('[data-kit-tool="apply-lut"] textarea')?.value.startsWith("LUT_1D_SIZE 2"));
          });
        }
        if (t.slug === "video-splitter") {
          const mode = workspace.locator("select").filter({ has: page.locator('option[value="parts"]') });
          await inPhoneSettings(workspace, mode, () => mode.selectOption("parts", { timeout: 10000 }));
        }
        // Converter pairs can be text tools in the registry but open with a
        // real file tray when their selected source format is a file.
        const picker = workspace.locator("[data-tray] input[type=file]:not([webkitdirectory]):not([data-from-file])").first();
        const hasTray = await picker.count() !== 0;
        if (!hasTray && (pairFixture || t.input === "file" || t.input === "files")) throw new Error("file tray never rendered");
        if (hasTray) {
          // Playwright's WebKit on Linux decodes through GStreamer, whose Vorbis decoder never
          // answers: a WebM with Vorbis sound never finishes there (Safari has no Vorbis decoder,
          // so the sound is dropped instead). WebKit gets the MOV instead; WebM is covered in Chromium.
          const accept = t.convert?.accept?.[String(source)] ?? t.accept ?? await picker.getAttribute("accept");
          const intake = { ...t, accept, input: t.convert?.many || t.input === "files" ? "files" : "file" };
          const all = t.slug === "video-splitter" ? ["clip-keyframes.mp4"] : t.slug === "png-to-icns" ? ["photo.png", "tiny.png"] : pairFixture ? [pairFixture] : t.slug === "text-encoding-converter" ? ["latin1.txt"] : t.slug === "apply-lut" ? ["photo.png"] : defaultFiles(intake);
          // The MOV takes its place, so a tool that needs two videos (Video Joiner) still gets two.
          const files = engine === "webkit" && all.length > 1 ? all.map((f) => (/\.webm$/.test(f) ? "clip.mov" : f)) : all;
          if (!files.length) {
            await checkDiagnostics();
            if (t.slug === "decrypt-file") return { ok: "skip", scope: "custom-round-trip", detail: "input comes from Encrypt File; the round trip runs in kit-custom" };
            throw new Error("missing file fixture mapping");
          }
          const missing = files.filter((f) => !existsSync(join(FX, f)));
          if (missing.length) throw new Error(`missing generated fixture: ${missing.join(", ")}`);

          if (t.slug === "ai-image-upscaler") {
            // One real model tile is enough to prove the worker downloads, runs,
            // and returns pixels without benchmarking inference on the CI CPU.
            const card = await page.evaluate(() => {
              const c = document.createElement("canvas");
              c.width = 32; c.height = 24;
              const g = c.getContext("2d");
              g.fillStyle = "#263a64"; g.fillRect(0, 0, 32, 24);
              g.fillStyle = "#ec9041"; g.fillRect(5, 5, 10, 13);
              return c.toDataURL().split(",")[1];
            });
            await picker.setInputFiles({ name: "card.png", mimeType: "image/png", buffer: Buffer.from(card, "base64") });
          } else {
            await picker.setInputFiles(files.map((f) => join(FX, f)));
          }
        }
        phase = "run";
        // The main button (in the settings panel since the side-panel layout), or an older top-level one.
        const btn = page.locator(`[data-kit-tool="${t.slug}"] button.kw-go, [data-kit-tool="${t.slug}"] > div > button.btn-primary`);
        if (await btn.count()) {
          const run = btn.first();
          const click = () => run.click({ timeout: 15000 });
          if (phone && !(await run.isVisible())) await inPhoneSettings(workspace, run, click);
          else await click();
        }
        phase = "result";
        // Video and audio take longer; an AI tool runs its model on the CPU (WebAssembly), longer still.
        const media = /audio|video/.test(t.accept ?? "");
        const res = await page.waitForFunction((s) => {
          const sec = document.querySelector(`[data-kit-tool="${s}"] section.kw-out`);
          if (!sec || sec.getAttribute("aria-busy") === "true" || !sec.children.length) return null;
          const alert = sec.querySelector("[role=alert]");
          if (alert) return { kind: "alert", text: alert.textContent.trim().slice(0, 200) };
          if (sec.querySelector(".kw-empty")) return null;
          const pendingMedia = [...sec.querySelectorAll(".card > .checker")].some((x) => !x.querySelector("img"));
          if (pendingMedia) return null;
          const kinds = [];
          for (const [sel, k] of [["textarea", "text"], ["table", "table"], ["img", "image"], ["audio", "audio"], ["video", "video"], ["iframe", "frame"], ["dl", "stats"], ["pre", "css"], ["ul", "list"], ["[data-gallery-item]", "files"]]) if (sec.querySelector(sel)) kinds.push(k);
          const imgs = [...sec.querySelectorAll("img")];
          if (imgs.some((i) => i.loading !== "lazy" && !i.complete)) return null;
          if ((s === "ai-image-upscaler" || s === "apply-lut") && !imgs.some((i) => i.complete)) return null;
          const broken = imgs.filter((i) => i.complete && i.naturalWidth === 0).length;
          const text = sec.querySelector("textarea")?.value ?? sec.innerText.trim();
          if (!text && !kinds.length) return null;
          const dims = imgs.map((i) => [i.naturalWidth, i.naturalHeight]);
          const files = [...sec.querySelectorAll("[data-gallery-item]")].map((item) => item.getAttribute("data-gallery-item"));
          return { kind: kinds.join("+") || "other", broken, len: text.length, dims, files };
        }, t.slug, { timeout: media ? 60000 : /^ai-/.test(t.slug) ? 120000 : 25000, polling: 250 }).then((h) => h.jsonValue());
        if (rateLimited) return { ok: "warn", detail: "host rate-limited app assets; output not counted" };
        await checkPhoneWidth("result");
        await checkDiagnostics();
        if (pairFixture) {
          const from = await workspace.locator("[data-kit-convert] select").first().inputValue({ timeout: 5000 });
          if (from !== String(source)) throw new Error(`expected From=${source}; the ${pairFixture} fixture selected ${from}`);
        }
        // A clear message is the right default for tools that need input first.
        // WebKit on Linux has no video MediaRecorder: the tool says so, which is right; the environment can't test it.
        if (engine === "webkit" && t.slug === "video-speed-changer" && res.kind === "alert" && /can't record video \(MediaRecorder\)/.test(res.text)) return { ok: "skip", scope: "engine-limitation", detail: `environment: ${res.text}` };
        if (res.kind === "alert") {
          if (!EXPECTED_ALERTS.get(t.slug)?.test(res.text)) return { ok: "warn", detail: `unexpected alert: ${res.text}` };
          if (consoleErr.length) return { ok: "warn", detail: `validator; console error: ${consoleErr[0]}` };
          if (t.slug !== "decrypt-text") {
            const valid = t.slug === "json-validator" ? '{"name":"AllKit"}' : "<root><item>AllKit</item></root>";
            await workspace.locator("textarea:not([readonly])").first().fill(valid);
            await workspace.locator(".kw-out dl dd").filter({ hasText: /^Yes\s*✓$/ }).waitFor({ timeout: 5000 });
            await checkDiagnostics();
            return "sample reported invalid; edited input reported valid";
          }
          return `expected empty-input message: ${res.text}; text round trip in kit-custom`;
        }
        if (t.slug === "ai-image-upscaler" && !res.dims.some(([w, h]) => w === 64 && h === 48)) throw new Error(`expected a 64 × 48 px AI result; got ${JSON.stringify(res.dims)}`);
        if (t.slug === "apply-lut") {
          if (!res.dims.some(([w, h]) => w === 640 && h === 480)) throw new Error(`expected a 640 × 480 px LUT result; got ${JSON.stringify(res.dims)}`);
          const before = readFileSync(join(FX, "photo.png"), "base64");
          const samples = await workspace.locator(".kw-out img[alt=Result]").evaluate(async (out, input) => {
            const src = new Image();
            src.src = "data:image/png;base64," + input;
            await src.decode();
            const c = document.createElement("canvas"); c.width = src.width; c.height = src.height;
            const g = c.getContext("2d");
            const sample = (img) => {
              g.drawImage(img, 0, 0);
              return [[42, 42], [240, 360], [440, 140]].map(([x, y]) => [...g.getImageData(x, y, 1, 1).data.slice(0, 3)]);
            };
            return [sample(src), sample(out)];
          }, before);
          if (!samples[0].every((rgb, i) => rgb.every((channel, j) => Math.abs(channel + samples[1][i][j] - 255) <= 3))) {
            throw new Error(`LUT did not invert the sampled colours: ${JSON.stringify(samples)}`);
          }
        }
        if (t.under === "media-converter" && pairFixture) {
          const target = String(t.opts?.find((o) => o.key === t.convert?.to)?.default);
          const [download] = await Promise.all([
            page.waitForEvent("download", { timeout: 10000 }),
            workspace.locator(".kw-out").getByRole("button", { name: /^Download(?:\s|$)/ }).first().click({ timeout: 10000 }),
          ]);
          const file = download.suggestedFilename();
          const probed = JSON.parse(execFileSync("ffprobe", ["-v", "error", "-show_entries", "format=format_name:stream=codec_type,codec_name,sample_rate", "-of", "json", await download.path()], { encoding: "utf8" }));
          const formats = probed.format?.format_name?.split(",") ?? [];
          const stream = target === "mp3" || target === "wav" ? "audio" : "video";
          if (!file.endsWith(`.${target}`) || !formats.includes(target) || !probed.streams?.some((s) => s.codec_type === stream)) {
            throw new Error(`expected a real ${target} ${stream} download, got ${file} (${formats.join(", ")})`);
          }
          const audio = probed.streams.find((s) => s.codec_type === "audio");
          if (!audio) throw new Error("the input had sound, but the converter's download did not");
          if (t.slug === "mp4-to-webm" && (audio.codec_name !== "opus" || audio.sample_rate !== "48000")) {
            throw new Error(`expected the source soundtrack as Opus at 48 kHz, got ${audio.codec_name} at ${audio.sample_rate} Hz`);
          }
        }
        if (t.slug === "word-to-markdown" || t.slug === "excel-to-csv" || t.slug === "pdf-to-html") {
          const output = await workspace.locator(".kw-out textarea").inputValue({ timeout: 5000 });
          const expected = t.slug === "word-to-markdown" ? ["Project brief", "Merge and split", "Compress"]
            : t.slug === "excel-to-csv" ? ["name,age", "Asha,31", "Ben,27"] : ["Invoice 4471", "quick brown fox"];
          if (!expected.every((part) => output.includes(part))) throw new Error(`the exported text lost expected content: ${expected.filter((part) => !output.includes(part)).join(", ")}`);
        }
        if (t.slug === "pdf-to-text") {
          const text = await workspace.locator(".kw-out textarea").inputValue({ timeout: 5000 });
          if (!text.includes("Invoice 4471 total 99.10 EUR") || !text.includes("Second page: the quick brown fox")) throw new Error("the extracted text did not match both pages");
        }
        if (t.slug === "video-splitter") {
          if (res.files.length !== 3) throw new Error(`expected 3 clip exports; got ${res.files.length}`);
          for (const name of res.files) {
            const [d] = await Promise.all([
              page.waitForEvent("download", { timeout: 10000 }),
              workspace.locator("[data-gallery-item]").getByRole("button", { name: `Download ${name}`, exact: true }).click({ timeout: 10000 }),
            ]);
            const duration = Number(execFileSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", await d.path()], { encoding: "utf8" }));
            if (!(duration > 0.6 && duration < 1.4)) throw new Error(`expected a one-second clip; ${name} was ${duration} seconds`);
          }
        }
        if (t.slug === "base64-to-file") {
          if (res.files.length !== 1 || res.files[0] !== "file.txt") throw new Error(`expected file.txt, got ${res.files.join(", ")}`);
          const [download] = await Promise.all([
            page.waitForEvent("download", { timeout: 10000 }),
            workspace.locator("[data-gallery-item]").getByRole("button", { name: /^Download/ }).first().click({ timeout: 10000 }),
          ]);
          if (download.suggestedFilename() !== "file.txt" || readFileSync(await download.path(), "utf8") !== "Hello, Kit!") throw new Error("decoded download did not match the input bytes");
        }
        if (t.slug === "png-to-icns") {
          const file = res.files.find((name) => name?.endsWith(".icns"));
          if (!file) throw new Error("missing the Mac icon output");
          const row = workspace.locator("[data-gallery-item]").filter({ has: page.getByRole("button", { name: `Open ${file}`, exact: true }) });
          await row.scrollIntoViewIfNeeded();
          await page.waitForFunction((slug) => document.querySelector(`[data-kit-tool="${slug}"] [data-gallery-item] img`)?.naturalWidth > 0, t.slug, { timeout: 8000 });
          await row.getByRole("button", { name: `Open ${file}`, exact: true }).click();
          const dialog = page.getByRole("dialog", { name: file });
          await dialog.waitFor();
          await page.waitForFunction(() => document.querySelector('[role="dialog"] img')?.naturalWidth > 0, null, { timeout: 8000 });
          await page.keyboard.press("Escape");
          const [download] = await Promise.all([
            page.waitForEvent("download", { timeout: 10000 }),
            row.getByRole("button", { name: `Download ${file}`, exact: true }).click(),
          ]);
          const data = readFileSync(await download.path());
          if (download.suggestedFilename() !== file || data.toString("ascii", 0, 4) !== "icns" || data.readUInt32BE(4) !== data.length) throw new Error("preview changed the Mac icon download");
        }
        const failedInput = workspace.locator('[data-tray] [data-tray-status="failed"]');
        if (await failedInput.count()) {
          // The phone layout can hide/truncate the visible message. Record
          // the tray's actual file and error, not just the visible file size.
          const issue = await failedInput.first().evaluate((el) => {
            const file = el.closest("[data-tray-item]")?.getAttribute("data-tray-item");
            const error = el.querySelector("[title]")?.getAttribute("title") || el.textContent?.trim();
            return [file, error].filter(Boolean).join(": ");
          });
          throw new Error(`input failed: ${issue.slice(0, 200)}`);
        }
        if (res.broken) throw new Error(`${res.broken} broken image(s) in result`);
        if (consoleErr.length) return { ok: "warn", detail: `${res.kind}; console error: ${consoleErr[0]}` };
        return `${res.kind} ${res.len ? res.len + " chars" : ""}`;
      } catch (error) {
        if (rateLimited) return { ok: "warn", detail: "host rate-limited app assets; test interrupted" };
        const [problem, ...trace] = String(error.message).split("\n");
        const locator = trace.find((line) => /locator\(|getByRole\(/.test(line));
        throw new Error(`${phase}: ${problem}${locator ? ` (${locator.trim()})` : ""}`);
      } finally {
        await page.close().catch(() => {});
      }
    });
    if ((i + 1) % 10 === 0 || rateLimited) save(`${name}-${engine}-partial.json`, R.results);
    throttled = rateLimited ? throttled + 1 : 0;
    if (throttled >= 3 || !browser.isConnected()) {
      interrupted = true;
      console.error(`Stopped ${engine} after ${i + 1}/${selected.length} routes: ${throttled >= 3 ? "host rate limit" : "browser disconnected"}. Remaining routes were not tested.`);
      break;
    }
  }
  await browser.close();
}
if (server) server.kill();
const failed = R.finish();
console.log("QA_SUMMARY " + JSON.stringify({ scope: "kit UI default workflows", viewport, shard, registryTools: KIT.length, selectedTools: selected.length, attemptedCases: R.results.length,
  passed: R.results.filter((r) => r.ok === true).length, warnings: R.results.filter((r) => r.ok === "warn").length,
  skipped: R.results.filter((r) => r.ok === "skip").length, failed, interrupted }));
const warnings = R.results.filter((r) => r.ok === "warn").length;
const coverageMissing = R.results.length !== selected.length * browserNames.length;
const unexpectedSkip = R.results.some((r) => r.ok === "skip" && !["custom-round-trip", "main-route"].includes(r.scope) && !(r.browser === "webkit" && r.test === "video-speed-changer" && r.scope === "engine-limitation"));
save(`${name}-coverage${only ? "-only" : ""}.json`, { viewport, shard, registry, browsers: browserNames, interrupted, results: R.results });
process.exitCode = failed || interrupted || coverageMissing || !selected.length || (strict && (warnings || unexpectedSkip)) ? 1 : 0;

// Every kit tool page of the static build, through its real UI.
//
//   node tests/qa/kit-ui.mjs [--browsers chromium,webkit] [--only <slug regex>]
//
// Opens /en/<slug>, waits for hydration, gives file tools their default
// fixture through the file input, presses Run/Generate where the tool has
// one, and waits for the result area. Checks: the page has the tool's h1 and
// title, a result (or an alert with a message) appears, no uncaught page
// errors, no console errors, no CSP violations and no request leaves the
// origin. Custom screens are only checked for rendering here (kit-custom.mjs
// drives them). Results: tests/qa/.results/kit-ui-<browser>.json.
import { join } from "node:path";
import { readFileSync } from "node:fs";
import { arg, base, engines, ensureServer, launch, recorder, root } from "./lib/common.mjs";
// WebKit reports a fetch cut short by the next navigation (a service-worker
// update check, a route prefetch) as an "access control" error; not a page bug.
const CANCELLED = /due to access control checks/;
import { makeFixtures, FX } from "./fixtures.mjs";
import { defaultFiles } from "./lib/kitplan.mjs";
import { kitForNode } from "./lib/bundle.mjs";

// Defaults that can't run by design: a password to type, a sample that is broken
// on purpose to show the validator, a start time past the 2-second test clip,
// an empty paste box, an image given to a text tool.
const NEEDS_INPUT = /^(encrypt-file|encrypt-text|decrypt-text|xml-validator|json-validator|ringtone-maker|base64-to-file|text-encoding-converter)$/;
const only = arg("only") ? new RegExp(arg("only")) : null;
await makeFixtures();
const server = await ensureServer();
const KIT = await kitForNode();
const MAIN = new Set([...readFileSync(join(root, "src/lib/tools.ts"), "utf8").matchAll(/\bslug: "([a-z0-9-]+)"/g)].map((m) => m[1]));
const mobile=process.argv.includes("--phone");
const shard=arg("shard","1/1");
const [lane,total]=shard.split("/").map(Number);
if(!Number.isInteger(lane)||!Number.isInteger(total)||lane<1||lane>total)throw Error("Use --shard 1/2 or 2/2");
const R = recorder((mobile?"kit-ui-phone":"kit-ui")+(total>1?"-"+lane:""));

for (const engine of engines()) {
  const browser = await launch(engine);
  const ctx = await browser.newContext({ viewport: mobile?{width:390,height:844}:{ width: 1280, height: 900 },isMobile:mobile,hasTouch:mobile });
  const foreign = [];
  // Only web requests count: chrome:// and chrome-extension:// are Chromium's own
  // PDF viewer drawing a PDF result, not the page reaching out.
  await ctx.route((u) => /^https?:$/.test(u.protocol) && u.origin !== new URL(base).origin, (r) => { foreign.push(r.request().url()); return r.abort(); });
  for (const t of KIT.filter((t,i) => i%total===lane-1 && (!only || only.test(t.slug)))) {
    await R.test(engine, t.slug, async () => {
      const page = await ctx.newPage();
      const errors = [], consoleErr = [];
      page.on("pageerror", (e) => !CANCELLED.test(e.message) && errors.push(e.message.slice(0, 160)));
      page.on("console", (m) => { if (m.type() === "error" && !/favicon|Failed to load resource: the server responded with a status of 404/.test(m.text())) consoleErr.push(m.text().slice(0, 160)); });
      foreign.length = 0;
      try {
        // A kit tool sharing a main tool's slug (pdf-viewer) is shown as the main tool.
        if (MAIN.has(t.slug)) return { ok: "skip", detail: "shown as the main tool of the same name" };
        await page.goto(`${base}/en/${t.slug}`, { waitUntil: "load" });
        // A kit tool sharing a main tool's slug (pdf-viewer) is shown as the main tool.
        await page.addInitScript(() => {});
        await page.evaluate(() => { window.__csp = []; document.addEventListener("securitypolicyviolation", (e) => window.__csp.push(e.blockedURI + " " + e.violatedDirective)); });
        await page.waitForSelector(`[data-kit-tool="${t.slug}"]`, { timeout: 20000 });
        const h1 = (await page.locator("h1").first().innerText()).replace(/\s+/g, " ").trim();
        const title = await page.title();
        if (h1.replace(/\s/g, "") !== t.name.replace(/\s/g, "")) throw new Error(`h1 "${h1}" ≠ "${t.name}"`);
        if (!title.includes(t.name)) throw new Error(`title "${title}"`);
        if (t.custom) {
          await page.waitForTimeout(800);
          const n = await page.locator(`[data-kit-tool="${t.slug}"] button, [data-kit-tool="${t.slug}"] input, [data-kit-tool="${t.slug}"] textarea`).count();
          if (!n) { const al = await page.locator(`[data-kit-tool="${t.slug}"] [role=alert]`).allInnerTexts(); if (al.length) return { ok: "warn", detail: `custom screen shows only a message: ${al[0].slice(0, 140)}` }; throw new Error("custom screen has no controls"); }
          if (errors.length) throw new Error("page error: " + errors[0]);
          return `custom screen renders (${n} controls)`;
        }
        // Wait for hydration of the workspace.
        await page.waitForFunction((s) => { const el = document.querySelector(`[data-kit-tool="${s}"]`); return el && Object.keys(el.querySelector("textarea,input,button,select") ?? {}).some((k) => k.startsWith("__react")); }, t.slug, { timeout: 20000 }).catch(() => {});
        const from = t.opts?.find((o) => o.key === t.convert?.from)?.default;
        const fileSource = t.convert?.files?.includes(from);
        if (fileSource || t.input === "file" || t.input === "files") {
          // Playwright's WebKit on Linux decodes through GStreamer, whose Vorbis decoder never
          // answers: a WebM with Vorbis sound never finishes there (Safari has no Vorbis decoder,
          // so the sound is dropped instead). WebKit gets the MOV instead; WebM is covered in Chromium.
          const all = defaultFiles(fileSource ? { ...t, input: "file", accept: t.convert.accept[from] } : t);
          // The MOV takes its place, so a tool that needs two videos (Video Joiner) still gets two.
          const files = engine === "webkit" && all.length > 1 ? all.map((f) => (/\.webm$/.test(f) ? "clip.mov" : f)) : all;
          if (!files.length) return { ok: "skip", detail: "needs a file another tool makes (covered in kit-custom chain)" };
          // The tray's own picker: not its folder picker, nor a field that opens a value from a file.
          await page.locator(`[data-kit-tool="${t.slug}"] input[type=file]:not([webkitdirectory]):not([data-from-file])`).first().setInputFiles(files.map((f) => join(FX, f)));
        }
        if(mobile && ["apply-lut","exif-editor","video-splitter"].includes(t.slug)){
          const settings=page.locator(".tk-grab:visible").first();
          if(await settings.count())await settings.click();
        }
        // Supply required fields and choose a cut shorter than the 3 s fixture.
        if (t.slug === "apply-lut") await page.locator("#opt-cube").fill("LUT_1D_SIZE 2\n1 1 1\n0 0 0");
        if (t.slug === "exif-editor") await page.locator("#opt-artist").fill("QA photographer");
        if (t.slug === "video-splitter") await page.locator("#opt-every").fill("1");
        // The main button (in the settings panel since the side-panel layout), or an older top-level one.
        const btn = page.locator(`[data-kit-tool="${t.slug}"] button.kw-go, [data-kit-tool="${t.slug}"] > div > button.btn-primary`);
        if (await btn.count()) await btn.first().click();
        // Video and audio take longer; an AI tool runs its model on the CPU (WebAssembly), longer still.
        const media = /audio|video/.test(t.accept ?? "");
        const res = await page.waitForFunction((s) => {
          const sec = document.querySelector(`[data-kit-tool="${s}"] section[aria-live]`);
          if (!sec || sec.getAttribute("aria-busy") === "true" || !sec.children.length) return null;
          const alert = sec.querySelector("[role=alert]");
          if (alert) return { kind: "alert", text: alert.textContent.trim().slice(0, 200) };
          const kinds = [];
          for (const [sel, k] of [["textarea", "text"], ["table", "table"], ["img", "image"], ["audio", "audio"], ["video", "video"], ["iframe", "frame"], ["dl", "stats"], ["pre", "css"], ["ul", "list"]]) if (sec.querySelector(sel)) kinds.push(k);
          const imgs = [...sec.querySelectorAll("img")];
          if ((s === "png-to-icns" || s === "png-to-tga") && !imgs.length) return null;
          if (imgs.length && !imgs.every((i) => i.complete)) return null;
          const broken = imgs.filter((i) => i.naturalWidth === 0).length;
          const txt = sec.querySelector("textarea")?.value ?? sec.innerText;
          return { kind: kinds.join("+") || "other", broken, len: txt.length, head: txt.slice(0, 120) };
        }, t.slug, { timeout: media ? 60000 : /^ai-/.test(t.slug) ? 120000 : 25000, polling: 250 }).then((h) => h.jsonValue());
        const csp = (await page.evaluate(() => window.__csp ?? [])).filter((x) => !/^(chrome|chrome-extension):/.test(x));
        if (errors.length) throw new Error("page error: " + errors[0]);
        if (foreign.length || csp.length) throw new Error("egress/CSP: " + [...foreign, ...csp].slice(0, 2).join(" "));
        // A clear message is the right default for tools that need input first.
        // WebKit on Linux has no video MediaRecorder: the tool says so, which is right; the environment can't test it.
        if (res.kind === "alert" && /can't record video \(MediaRecorder\)/.test(res.text)) return { ok: "skip", detail: `environment: ${res.text}` };
        if (res.kind === "alert") return { ok: NEEDS_INPUT.test(t.slug) ? true : "warn", detail: `alert: ${res.text}` };
        if (res.broken) throw new Error(`${res.broken} broken image(s) in result`);
        if (consoleErr.length) return { ok: "warn", detail: `${res.kind}; console error: ${consoleErr[0]}` };
        return `${res.kind} ${res.len ? res.len + " chars" : ""}`;
      } finally {
        await page.close();
      }
    });
  }
  await browser.close();
}
if (server) server.kill();
process.exit(R.finish() ? 1 : 0);

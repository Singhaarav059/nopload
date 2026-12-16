// Shared helpers for tests/qa: browsers, the static server, result files.
import pw from "playwright-core";
import { spawn } from "node:child_process";
import { mkdirSync, writeFileSync, existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { root } from "../../e2e/kit.mjs";

export { root };
export const base = process.env.BASE_URL ?? "http://localhost:3202";
export const RESULTS = join(root, "tests/qa/.results");
mkdirSync(RESULTS, { recursive: true });

export const arg = (name, fallback) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : fallback;
};
export const engines = () => (arg("browsers", process.env.QA_BROWSERS ?? "chromium,webkit")).split(",");

// Chromium gets a fake camera and microphone, so recorders and the QR scanner
// can run headless; permissions are granted per context below.
export const launch = (name) => pw[name].launch({
  ...(name === "chromium" && process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {}),
  ...(name === "webkit" && process.env.WEBKIT_PATH ? { executablePath: process.env.WEBKIT_PATH } : {}),
  args: name === "chromium" ? ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream", "--autoplay-policy=no-user-gesture-required"] : [],
});

// Starts scripts/serve-static.mjs on out/ unless something already answers.
export async function ensureServer() {
  try { const r = await fetch(base + "/en"); if (r.ok || r.status === 404) return null; } catch { /* start one */ }
  if (!existsSync(join(root, "out/en.html"))) throw new Error("out/ is missing: run npm run build:static first");
  const port = new URL(base).port || "3202";
  const child = spawn(process.execPath, [join(root, "scripts/serve-static.mjs"), "out", port], { cwd: root, stdio: "ignore", detached: false });
  for (let i = 0; i < 100; i++) {
    await new Promise((r) => setTimeout(r, 200));
    try { await fetch(base + "/en"); return child; } catch { /* wait */ }
  }
  throw new Error("static server didn't start");
}

export const save = (name, data) => writeFileSync(join(RESULTS, name), typeof data === "string" ? data : JSON.stringify(data, null, 1));
export const load = (name) => JSON.parse(readFileSync(join(RESULTS, name), "utf8"));

// A tiny result recorder that prints PASS/FAIL/WARN lines like tests/e2e.
// With --only, results go to <suite>-only.json, so a partial re-run doesn't
// replace the full results (summarize.mjs ignores -only files). A suite that
// uses --only to split itself in parts passes { onlyFile: false }.
export function recorder(suiteName, { onlyFile = true } = {}) {
  const results = [];
  const rec = (r) => {
    results.push(r);
    const tag = r.ok === true ? "PASS" : r.ok === "warn" ? "WARN" : r.ok === "skip" ? "SKIP" : "FAIL";
    console.log(`${tag}  ${(r.browser ?? "").padEnd(8)} ${r.test.padEnd(52)} ${r.detail ?? ""}`.slice(0, 260));
  };
  const test = async (browser, name, fn) => {
    const t0 = Date.now();
    try {
      const v = await fn();
      if (v && typeof v === "object" && "ok" in v) rec({ browser, test: name, ...v, ms: Date.now() - t0 });
      else rec({ browser, test: name, ok: true, detail: v ?? "", ms: Date.now() - t0 });
    } catch (e) {
      rec({ browser, test: name, ok: false, detail: String(e?.message ?? e).split("\n")[0].slice(0, 300), ms: Date.now() - t0 });
    }
  };
  const finish = () => {
    save(`${suiteName}${onlyFile && process.argv.includes("--only") ? "-only" : ""}.json`, results);
    const n = (k) => results.filter((r) => r.ok === k).length;
    console.log(`\n${suiteName}: ${n(true)} pass, ${n("warn")} warn, ${n(false)} fail, ${n("skip")} skip`);
    return n(false);
  };
  return { test, rec, finish, results };
}

export const must = (cond, msg) => { if (!cond) throw new Error(msg); };

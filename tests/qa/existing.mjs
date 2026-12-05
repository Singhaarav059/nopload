// Runs the repository's own test suites (node tests and browser suites) one
// after another against the static build on :3202, and records each one's
// outcome and last lines in tests/qa/.results/existing.json.
//
//   node tests/qa/existing.mjs [--only <regex>] [--skip <regex>] [--browsers chromium,webkit]
import { spawn } from "node:child_process";
import { arg, ensureServer, recorder, root } from "./lib/common.mjs";

const only = arg("only") ? new RegExp(arg("only")) : null;
const skip = arg("skip") ? new RegExp(arg("skip")) : null;
const browsers = arg("browsers", "chromium,webkit").split(",");

// [name, command, timeout in minutes]
const SUITES = [
  // Fast node tests of the engines.
  ...["tables", "organize", "split", "protect", "pades", "layout", "rotated-text", "word", "word-structure", "docx-features", "ppt", "compress", "targetsize",
    "ocr", "redact", "redact-trust", "stamps", "office", "office-route", "pdfa", "pdfua", "seo", "content", "legal", "errors", "compare", "batch", "recipe",
    "autofill", "structure", "impose", "preview", "summarize", "forms", "formsdetect", "textedit", "handoff", "html-site", "image-bytes", "scanner", "ean", "plural", "pageboard", "robust",
    "gestures", "highlights", "sheets", "cleanscan", "auto-ocr", "storage", "editcontent", "narrate", "ai", "ai-cloud"]
    .map((s) => [`npm:test:${s}`, `npm run -s test:${s}`, 15]),
  ["npm:test:static", "npm run -s test:static", 10],
  // Node suites with no npm script, and npm scripts added since the list above.
  ...["kit-options", "encrypt-file", "render-safety", "typeset", "zipstream", "ai-image"].map((s) => [`npm:${s}`, `node tests/${s}.mjs`, 15]),
  ...["barcodes", "invoice", "images-to-pdf", "quality"].map((s) => [`npm:test:${s}`, `npm run -s test:${s}`, 15]),
  // Browser suites against the static build.
  ["e2e.mjs", "node tests/e2e.mjs", 20],
  ...browsers.map((b) => [`tools/run.mjs ${b} en,ar,ja`, `node tests/e2e/tools/run.mjs --browser ${b} --lang ${b === "chromium" ? "en,ar,ja" : "en"}`, 60]),
  ...["csp", "workflows", "pades", "sign", "protect", "ocr-langs", "office-phone", "html", "offline", "sw", "share", "a11y", "compare", "forms", "autofill",
    "preview", "listen", "textedit", "images", "intake", "errors", "isolation", "promise", "rotate", "pageboard", "scanner", "summarize", "kit",
    "ai-cloud", "appshell", "smooth", "session", "dialogs", "phone-editor", "viewer", "edittools", "editcontent", "options",
    "ai-images", "ai-standin", "codes", "coffee", "converters", "doc-editor", "home-goals", "image-editor", "kit-batch", "kit-i18n", "merge", "scenes",
    "scrub", "settings", "sheet-editor", "slides-editor", "tts-voices"]
    .map((s) => [`e2e/${s}.mjs`, `node tests/e2e/${s}.mjs`, 20]),
  // Chromium only: CPU and memory come from the DevTools protocol.
  ["e2e/cancel.mjs", "node tests/e2e/cancel.mjs chromium", 20],
  ["e2e/exactsize.mjs", "node tests/e2e/exactsize.mjs chromium", 20],
  ["e2e/office-high.mjs", "node tests/e2e/office-high.mjs chromium", 20],
];

const server = await ensureServer();
const R = recorder("existing", { onlyFile: false });
for (const [name, cmd, minutes] of SUITES) {
  if ((only && !only.test(name)) || (skip && skip.test(name))) continue;
  await R.test("node", name, () => new Promise((resolve) => {
    const out = [];
    const p = spawn("bash", ["-c", cmd], { cwd: root, env: process.env });
    const keep = (d) => { out.push(String(d)); if (out.length > 400) out.splice(0, 200); };
    p.stdout.on("data", keep); p.stderr.on("data", keep);
    const timer = setTimeout(() => { p.kill("SIGKILL"); out.push(`\nTIMEOUT after ${minutes} min`); }, minutes * 60000);
    p.on("close", (code) => {
      clearTimeout(timer);
      const text = out.join("");
      const fails = text.split("\n").filter((l) => /^(FAIL|✗|not ok)|\bFAIL\b/.test(l)).slice(0, 6).join(" ⏎ ");
      const tail = text.trim().split("\n").slice(-3).join(" ⏎ ");
      const skipped = /missing|not installed|ENOENT|Cannot find module|soffice|libreoffice/i.test(tail) && code !== 0;
      resolve({ ok: code === 0 ? true : skipped ? "skip" : false, detail: `${code === 0 ? "" : `exit ${code}: `}${(fails || tail).slice(0, 600)}`, log: text.slice(-6000) });
    });
  }));
}
if (server) server.kill();
process.exit(R.finish() ? 1 : 0);

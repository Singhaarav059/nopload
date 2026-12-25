// Runs the whole QA pass against the static build and writes the results
// tables (docs/qa/RESULTS.md) from tests/qa/.results/*.json.
//
//   npm run build:static
//   node tests/qa/run.mjs [--quick] [--browsers chromium,webkit] [--skip <regex>]
//
// --quick: kit tools with defaults and known answers only, no existing suites.
// Each suite is a separate process; one failing doesn't stop the others.
// Needs Playwright's Chromium and WebKit (PLAYWRIGHT_BROWSERS_PATH), and
// esbuild (node_modules, QA_ESBUILD, or fetched once with npx).
import { spawnSync } from "node:child_process";
import { arg, ensureServer, root } from "./lib/common.mjs";

const quick = process.argv.includes("--quick");
const browsers = arg("browsers", "chromium,webkit");
const skip = arg("skip") ? new RegExp(arg("skip")) : null;

const kitDirect = quick
  ? [["kit-direct (defaults + oracles)", ["tests/qa/kit-direct.mjs", "--oracles", "--browsers", browsers]]]
  : [
      ["kit-direct oracles", ["tests/qa/kit-direct.mjs", "--oracles", "--browsers", browsers]],
      // Every option and edge input; media and images apart, as they take longest.
      ["kit-direct full: text-like families", ["tests/qa/kit-direct.mjs", "--browsers", browsers, "--family", "text|developer|data|utilities|business|social|security|design|files|pdf"]],
      ["kit-direct full: images", ["tests/qa/kit-direct.mjs", "--browsers", browsers, "--family", "images"]],
      ["kit-direct full: media", ["tests/qa/kit-direct.mjs", "--browsers", browsers, "--family", "media"]],
    ];
const SUITES = [
  ...kitDirect,
  ["kit-ui (every kit page)", ["tests/qa/kit-ui.mjs", "--browsers", browsers]],
  ["search (kit and main tools: synonyms, word order)", ["tests/qa/kit-search.mjs"]],
  ["directory grouping and synonyms", ["--test", "tests/qa/catalog-piles.mjs"]],
  ["folder inputs, archive paths and batch report", ["--test", "tests/qa/source-folders.mjs", "tests/qa/batch-report.mjs"]],
  ["background generator dimensions and direction", ["tests/qa/backgrounds.mjs", "--browsers", browsers]],
  ["commission tiers, invoice terms and extreme exponents", ["tests/qa/business-terms.mjs", "--browsers", browsers]],
  ["PDF rendering on older browsers", ["tests/qa/pdf-browser-compat.mjs", "--browsers", browsers]],
  ["mobile settings and folder batch workflow", ["tests/qa/batch-workspace.mjs", ...browsers.split(",")]],
  ["directory layout and controls", ["tests/qa/catalog-desk.mjs", "--browsers", browsers]],
  ["homepage file picker", ["tests/qa/home-file-picker.mjs", "--browsers", browsers]],
  ["large text and Markdown diffs", ["--test", "tests/qa/text-diff.mjs"]],
  ["calendar arithmetic and working-day ranges", ["--test", "tests/add-calendar.mjs"]],
  ["spreadsheet dependency order and long formula chains", ["--test", "tests/qa/sheet-formulas.mjs"]],
  ["time-zone gaps and repeated times", ["--test", "tests/wall-time.mjs"]],
  ["Markdown heading and contents targets", ["--test", "tests/qa/markdown-headings.mjs"]],
  ["large Markdown Word export", ["tests/qa/markdown-word.mjs", "--browsers", browsers]],
  ["kit-custom (custom screens, Drop anything, favourites, search)", ["tests/qa/kit-custom.mjs", "--browsers", browsers]],
  ["site (languages, a11y, SEO, PWA, offline, privacy, contact, perf)", ["tests/qa/site.mjs", "--browsers", browsers]],
  ["phone (the tab bar, its sheets, tiles, nothing under the bar)", ["tests/qa/phone.mjs", "--browsers", browsers]],
  ["editors (Image, Document, Slides and Spreadsheet Editors: what QA fixed)", ["tests/qa/editors.mjs", "--browsers", browsers]],
  ["converters (the family converters: what QA fixed)", ["tests/qa/converters.mjs", "--browsers", browsers]],
  ["pdf-deep (options, odd inputs, chaining)", ["tests/qa/pdf-deep.mjs", "--browsers", browsers]],
  ...(quick ? [] : [["existing repository suites", ["tests/qa/existing.mjs", "--browsers", browsers]]]),
  ["results tables", ["tests/qa/summarize.mjs"]],
];

const server = await ensureServer();
const ran = [];
let failed = false;
for (const [name, args] of SUITES) {
  if (skip && skip.test(name)) continue;
  console.log(`\n=== ${name}`);
  const t0 = Date.now();
  const r = spawnSync(process.execPath, args, { cwd: root, stdio: "inherit", env: process.env });
  failed ||= r.status !== 0;
  ran.push(`${r.status === 0 ? "ok  " : "FAIL"} ${name} (${Math.round((Date.now() - t0) / 60000)} min)`);
}
if (server) server.kill();
console.log(`\n${ran.join("\n")}`);

process.exitCode = failed ? 1 : 0;

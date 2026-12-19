// Read existing machine evidence; no build, browser, or inference from test names.
// node tests/qa/kit-evidence-inventory.mjs --sha <40-hex> --run <id> kit-option-plan.json [evidence.json ...]
import { readFileSync } from "node:fs";
import { probeCases, cssCase } from "./kit-probe-cases.mjs";
const [shaFlag, sha, runFlag, run, planPath, ...paths] = process.argv.slice(2);
if (shaFlag !== "--sha" || !/^[a-f0-9]{40}$/i.test(sha ?? "") || runFlag !== "--run" || !/^[0-9]+$/.test(run ?? "") || !planPath) {
  throw Error("Usage: kit-evidence-inventory.mjs --sha <40-hex> --run <id> kit-option-plan.json [evidence.json ...]");
}
const read = path => JSON.parse(readFileSync(path, "utf8"));
const plan = read(planPath);
const catalog = new Map(plan.map(row => [row.slug, row]));
if (!catalog.size || catalog.size !== plan.length || catalog.has(undefined)) throw Error("Invalid catalog");
const contexts = ["chromium/desktop", "chromium/phone", "webkit/desktop", "webkit/phone"];
const reports = new Map(), raw = new Map(), native = new Map(), behavior = new Map(), unknown = [];
const key = (context, slug) => context + '\0' + slug;
const allowed = new Set(["default-workflow", "dedicated-round-trip", "dedicated-screen-only", "environment-limited", "desktop-round-trip-not-exercised-on-phone"]);
for (const path of paths) {
  const report = read(path);
  // Explicitly tagged native exports only; no labels or default viewport.
  if (Array.isArray(report)) {
    for (const row of report) {
      const context = row.browser + "/" + row.viewport;
      if (row.slug === "css-playground" && (row.scope !== cssCase.scope || row.test !== cssCase.test)) continue;
      if (row.scope === "browser-ui-behavior") {
        const expected = Object.hasOwn(probeCases, row.slug) && probeCases[row.slug];
        if (expected?.scope !== row.scope || expected.test !== row.test || row.ok !== true ||
            row.viewport !== "phone" || !contexts.includes(context) || !catalog.has(row.slug)) continue;
        behavior.set(key(context, row.slug), [row.test]);
        continue;
      }
      if (row.scope !== "browser-ui-decoded-download" || !row.slug || !contexts.includes(context)) continue;
      if (!catalog.has(row.slug)) { unknown.push({ slug: row.slug, context, status: "not-catalogued" }); continue; }
      if (row.ok !== true || typeof row.test !== "string" || !row.test.trim()) continue;
      const k = key(context, row.slug), cases = native.get(k) ?? [];
      if (!cases.some(test => test === row.test)) cases.push(row.test);
      native.set(k, cases);
    }
    continue;
  }
  // Raw shard rows preserve individual failures even when strict aggregation
  // refuses to publish a report. A raw success is not a validated report.
  if (report.registry && report.results) {
    const context = report.browsers?.join(",") + "/" + (report.viewport ?? "desktop");
    if (!contexts.includes(context)) throw Error("Invalid shard context: " + context);
    const known = new Set(report.registry.map(row => row.slug));
    for (const row of report.results) {
      if (!known.has(row.test) || row.browser + "/" + (report.viewport ?? "desktop") !== context) continue;
      if (!catalog.has(row.test)) { unknown.push({ slug: row.test, context, status: "not-catalogued" }); continue; }
      const k = key(context, row.test);
      if (raw.has(k)) throw Error("Duplicate raw result: " + row.test);
      raw.set(k, row.ok === false ? "failed" : row.ok === "skip" ? "unclaimed" : row.ok === true ? "raw-pass-not-aggregated" : "malformed-status");
    }
    continue;
  }
  const context = report.browser + "/" + report.viewport;
  if (!contexts.includes(context) || reports.has(context)) throw Error("Invalid or duplicate context: " + context);
  const rows = new Map();
  for (const row of report.rows) {
    if (rows.has(row.slug) || !allowed.has(row.evidence)) throw Error("Invalid or duplicate evidence: " + row.slug);
    rows.set(row.slug, row);
    if (!catalog.has(row.slug)) unknown.push({ slug: row.slug, context, status: "not-catalogued" });
  }
  reports.set(context, rows);
}
const counts = Object.fromEntries(contexts.map(c => [c, {}]));
const rows = plan.map(({ slug, family }) => ({
  slug, family,
  evidence: Object.fromEntries(contexts.map(context => {
    const row = reports.get(context)?.get(slug);
    const rawStatus = raw.get(key(context, slug));
    const status = ["failed", "malformed-status"].includes(rawStatus) ? rawStatus : row?.evidence ?? rawStatus ?? (reports.has(context) ? "unclaimed" : "unavailable");
    counts[context][status] = (counts[context][status] ?? 0) + 1;
    // These are already-credited focused cases, not evidence of all options
    // and not necessarily native downloads. Keep them distinct from route status.
    return [context, { status, focusedPasses: row?.focusedPasses ?? [], behaviorPasses: behavior.get(key(context, slug)) ?? [], nativePasses: native.get(key(context, slug)) ?? [] }];
  })),
}));
const priority = row => {
  const checks = Object.entries(row.evidence);
  const contextsWith = predicate => checks.filter(([, evidence]) => predicate(evidence)).map(([context]) => context);
  const problems = contextsWith(e => ["failed", "malformed-status"].includes(e.status));
  const unverified = contextsWith(e => !["default-workflow", "dedicated-round-trip"].includes(e.status));
  const lacksFocusedEvidence = contextsWith(e => !e.focusedPasses.length && !e.behaviorPasses.length && !e.nativePasses.length);
  return { slug: row.slug, family: row.family, problems, unverified, lacksFocusedEvidence, allOptionsVerified: false };
};
const gaps = rows.map(priority).sort((a, b) => b.problems.length - a.problems.length ||
  b.unverified.length - a.unverified.length || b.lacksFocusedEvidence.length - a.lacksFocusedEvidence.length ||
  a.slug.localeCompare(b.slug, "en"));
console.log(JSON.stringify({
  notice: "Supply artifacts from the same commit and workflow run. This does not certify option completeness. Untagged native suites are not counted.",
  provenance: { commit: sha.toLowerCase(), run, verification: "operator-declared; source files do not attest their origin" },
  catalogued: rows.length, counts, rows, gaps, unknown
}, null, 2));

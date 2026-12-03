// Lists every kit tool with its input, options and custom screen, for the
// tool-by-tool audit (docs/audit/TOOLS.md). Run: node scripts/audit/inventory.mjs
import { writeFileSync } from "node:fs";
import { kitForNode } from "../../tests/qa/lib/bundle.mjs";
const kit = await kitForNode();
const all = Array.isArray(kit) ? kit : Object.values(kit).flat();
writeFileSync("scripts/audit/.inventory.json", JSON.stringify(all.map((t) => ({ family: t.family, slug: t.slug, name: t.name, input: t.input, opts: (t.opts ?? []).map((o) => `${o.key}:${o.type}`), custom: t.custom ?? null, desc: t.desc })), null, 1));
const fam = {};
for (const t of all) (fam[t.family] ??= []).push(t);
console.log("total", all.length);
for (const [f, ts] of Object.entries(fam)) console.log(f.padEnd(10), String(ts.length).padStart(4), "≤1 option:", ts.filter((t) => (t.opts ?? []).length <= 1 && !t.custom).length, "custom:", ts.filter((t) => t.custom).length);

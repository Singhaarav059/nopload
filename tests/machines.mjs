// The working machines (src/lib/machines): every tool slug in the registries
// (src/lib/tools.ts and src/lib/kit/*.ts) is caught by a rule (not by the family
// fallback) and lands on a kind that has its own module and loader; each kind is
// used by at least one tool; labels are format codes, never words.
//
//   node tests/machines.mjs
import { readFileSync, readdirSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const { KINDS, kindOf, machineFor } = await import(join(root, "src/lib/machines/rules.ts"));

// slug → family, from the registry files (a kit file is its family; video.ts is "media").
const FILE_FAMILY = { video: "media", types: null, index: null, fmtopts: null, guide: null, i18n: null, msg: null, phrases: null, search: null };
const slugs = new Map();
for (const m of readFileSync(join(root, "src/lib/tools.ts"), "utf8").matchAll(/slug:\s*"([a-z0-9-]+)"/g)) slugs.set(m[1], "pdf");
for (const f of readdirSync(join(root, "src/lib/kit")).filter((f) => f.endsWith(".ts"))) {
  const name = f.replace(/\.ts$/, "");
  const fam = name in FILE_FAMILY ? FILE_FAMILY[name] : name;
  for (const m of readFileSync(join(root, "src/lib/kit", f), "utf8").matchAll(/slug:\s*"([a-z0-9-]+)"/g)) {
    if (/-tools$/.test(m[1])) continue; // a family's hub page, not a tool: it never works on a file
    if (!slugs.has(m[1])) slugs.set(m[1], fam ?? undefined);
  }
}

let failed = 0;
const fail = (msg) => { failed++; console.log("  ✗ " + msg); };
const used = new Map(KINDS.map((k) => [k, 0]));
const loader = readFileSync(join(root, "src/lib/machines/load.ts"), "utf8");

for (const [slug, fam] of slugs) {
  const { kind, ruled } = kindOf(slug, fam);
  if (!ruled) fail(`${slug} (${fam}) has no rule; it falls back to ${kind}`);
  const v = machineFor(slug, fam);
  if (v.kind !== kind) fail(`${slug}: machineFor and kindOf disagree`);
  if (!/^[A-Z0-9/]{2,5}$/.test(v.from) || !/^[A-Z0-9/]{2,5}$/.test(v.to)) fail(`${slug}: labels must be codes, got ${v.from} → ${v.to}`);
  if (!(v.n >= 1 && v.n <= 6) || !(v.seed >= 0 && v.seed < 1)) fail(`${slug}: count or seed out of range`);
  used.set(kind, used.get(kind) + 1);
}
for (const k of KINDS) {
  if (!existsSync(join(root, "src/lib/machines/kinds", `${k}.ts`))) fail(`kind ${k} has no module`);
  if (!loader.includes(`"./kinds/${k}"`)) fail(`kind ${k} has no loader in load.ts`);
  if (!used.get(k)) fail(`kind ${k} is used by no tool`);
}
console.log(`${slugs.size} slugs → ${KINDS.length} kinds`);
console.log([...used].map(([k, n]) => `${k} ${n}`).join(" · "));
console.log(failed ? `${failed} failed` : "all passed");
process.exit(failed ? 1 : 0);

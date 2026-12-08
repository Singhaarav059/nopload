// Builds the real machine modules (src/lib/machines) into docs/design/glass/m/
// for machines.html: TypeScript → JS (tsc), relative imports given .js, minified
// with Next's own terser, and prints each kind's gzip size (the core apart).
//
//   node docs/design/glass/tools/build-machines.mjs
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync, readdirSync, rmSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";
import { createRequire } from "node:module";

const root = join(dirname(fileURLToPath(import.meta.url)), "../../../..");
const { minify } = createRequire(import.meta.url)(join(root, "node_modules/next/dist/compiled/terser"));
const tmp = mkdtempSync(join(tmpdir(), "machines-"));
const src = join(root, "src/lib/machines");
const kinds = readdirSync(join(src, "kinds")).filter((f) => f.endsWith(".ts")).map((f) => `kinds/${f}`);
execFileSync(join(root, "node_modules/.bin/tsc"), ["--outDir", tmp, "--module", "esnext", "--target", "es2022", "--moduleResolution", "bundler",
  "--skipLibCheck", "--noCheck", "--rootDir", src, ...["core.ts", "rules.ts", ...kinds].map((f) => join(src, f))], { stdio: "inherit" });

const out = join(root, "docs/design/glass/m");
rmSync(out, { recursive: true, force: true });
mkdirSync(join(out, "kinds"), { recursive: true });
const rows = [];
for (const f of ["core", "rules", ...kinds.map((k) => k.replace(/\.ts$/, ""))]) {
  let js = readFileSync(join(tmp, f + ".js"), "utf8").replace(/(from\s+|import\()"(\.\.?\/[^"]+)"/g, (_, a, p) => `${a}"${p}.js"`);
  js = (await minify(js, { module: true, compress: { passes: 2 }, mangle: true })).code;
  writeFileSync(join(out, f + ".js"), js);
  rows.push([f.replace("kinds/", ""), js.length, gzipSync(js, { level: 9 }).length]);
}
rmSync(tmp, { recursive: true, force: true });
writeFileSync(join(out, "sizes.json"), JSON.stringify(Object.fromEntries(rows.map(([k, , g]) => [k, g]))));
const kb = (n) => (n / 1024).toFixed(2);
const ks = rows.filter(([k]) => k !== "core" && k !== "rules");
console.log("module        min KB  gzip KB");
for (const [k, m, g] of rows) console.log(`${k.padEnd(12)} ${kb(m).padStart(7)} ${kb(g).padStart(8)}${g > 2560 && k !== "core" && k !== "rules" ? "  OVER 2.5 KB" : ""}`);
const gz = ks.map(([, , g]) => g);
console.log(`${ks.length} kinds: gzip min ${kb(Math.min(...gz))} KB, median ${kb(gz.sort((a, b) => a - b)[gz.length >> 1])} KB, max ${kb(Math.max(...gz))} KB; core ${kb(rows[0][2])} KB, rules ${kb(rows[1][2])} KB`);

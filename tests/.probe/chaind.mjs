// Static import chains from an entry to a target package (dynamic import() ignored, type-only imports ignored).
import { readFileSync, existsSync } from "node:fs";
import { dirname, resolve } from "node:path";
const [entry, target] = process.argv.slice(2);
const res = (from, spec) => {
  let base = spec.startsWith("@/") ? resolve("src", spec.slice(2)) : spec.startsWith(".") ? resolve(dirname(from), spec) : null;
  if (!base) return spec;
  for (const ext of ["", ".ts", ".tsx", ".js", ".mjs", "/index.ts", "/index.tsx"]) if (existsSync(base + ext) && !base.endsWith("/") && (ext || /\.\w+$/.test(base))) return base + ext;
  return null;
};
const seen = new Map(); const q = [[resolve(entry), null]]; const hits = [];
while (q.length) {
  const [f, parent] = q.shift(); if (seen.has(f)) continue; seen.set(f, parent);
  if (!f.startsWith("/")) { if (f === target || f.startsWith(target + "/")) hits.push(f); continue; }
  let src; try { src = readFileSync(f, "utf8"); } catch { continue; }
  for (const m of [...src.matchAll(/^\s*(?:import|export)\s+(?!type\b)(?:[^"';]*?\s+from\s+)?["']([^"']+)["']/gm), ...src.matchAll(/import\(\s*["']([^"']+)["']\s*\)/g)]) { const r = res(f, m[1]); if (r && !seen.has(r)) q.push([r, f]); }
}
const path = (f) => { const out = []; while (f) { out.push(f.replace(process.cwd() + "/", "")); f = seen.get(f); } return out.reverse().join("\n  → "); };
console.log(hits.length ? hits.map(path).join("\n\n") : "no static path", "\nmodules:", seen.size);

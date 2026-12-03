// Marks tools done in docs/audit/TOOLS.md: node scripts/audit/mark.mjs <family|slug,...> [note]
import { readFileSync, writeFileSync } from "node:fs";
const [who, note = ""] = process.argv.slice(2);
const md = readFileSync("docs/audit/TOOLS.md", "utf8");
let section = "", n = 0;
const out = md.split("\n").map((l) => {
  const h = l.match(/^## (\S+)/);
  if (h) section = h[1];
  const m = l.match(/^\| ([a-z0-9-]+) \| ([^|]*) \| (\w+) \| (.*) \|$/);
  if (!m || m[1] === "Tool") return l;
  const hit = who === section || who.split(",").includes(m[1]);
  if (!hit) return l;
  n++;
  return `| ${m[1]} | ${m[2]} | done | ${note && !m[4].trim() ? note : m[4].trim()} |`;
}).join("\n");
writeFileSync("docs/audit/TOOLS.md", out);
console.log(`marked ${n}`);

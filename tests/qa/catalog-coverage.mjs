// Audit the generated catalogue, including aliases hidden from navigation.
// This validates the export and index, not that each tool processes a file.
import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { arg, root, save } from "./lib/common.mjs";
import { kitForNode } from "./lib/bundle.mjs";

const out = join(root, arg("out", "out"));
const main = [...new Set([...readFileSync(join(root, "src/lib/tools.ts"), "utf8").matchAll(/\bslug: "([a-z0-9-]+)"/g)].map((match) => match[1]))];
const kit = await kitForNode();
const slugs = [...new Set([...main, ...kit.map((tool) => tool.slug)])];
const index = JSON.parse(readFileSync(join(out, "kit-index/en.json"), "utf8"));
const listed = new Set(index.map((tool) => tool.slug));
const wanted = new Set(kit.filter((tool) => !tool.under).map((tool) => tool.slug));
const aliases = kit.filter((tool) => tool.under);
const routes = slugs.map((slug) => {
  const file = [join(out, "en", slug + ".html"), join(out, "en", slug, "index.html")].find(existsSync);
  const html = file && readFileSync(file, "utf8");
  return { slug, ok: !!html && /<title>[^<]+<\/title>/i.test(html) && /<h1\b/i.test(html) };
});
const indexIssues = [
  ...[...wanted].filter((slug) => !listed.has(slug)).map((slug) => `missing ${slug}`),
  ...[...listed].filter((slug) => !wanted.has(slug)).map((slug) => `unexpected ${slug}`),
];
if (index.length !== listed.size) indexIssues.push("duplicate entries");
const badRoutes = routes.filter((r) => !r.ok).map((r) => r.slug);
const summary = { scope: "English static route and index audit (not functional execution)", main: main.length, kit: kit.length, aliases: aliases.length, listed: listed.size,
  unique: routes.length, passed: routes.length - badRoutes.length, badRoutes, indexIssues };
save("catalog-coverage.json", { ...summary, routes });
console.log(JSON.stringify(summary));
process.exitCode = badRoutes.length || indexIssues.length ? 1 : 0;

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
const origin = arg("origin");
const originUrl = origin ? new URL(origin) : null;
if (originUrl && (originUrl.protocol !== "https:" && !(originUrl.protocol === "http:" && ["localhost", "127.0.0.1"].includes(originUrl.hostname)) || originUrl.username || originUrl.password)) throw new Error("Use an HTTPS preview origin or a local HTTP server.");
const limit = Number(arg("concurrency", "6"));
if (!Number.isInteger(limit) || limit < 1 || limit > 8) throw new Error("Use a concurrency between 1 and 8.");
const remote = async (path) => {
  const response = await fetch(new URL(path, originUrl), { redirect: "manual", signal: AbortSignal.timeout(30000) });
  return { status: response.status, text: await response.text() };
};
const index = JSON.parse(originUrl ? (await remote("/kit-index/en.json")).text : readFileSync(join(out, "kit-index/en.json"), "utf8"));
const listed = new Set(index.map((tool) => tool.slug));
const wanted = new Set(kit.filter((tool) => !tool.under).map((tool) => tool.slug));
const aliases = kit.filter((tool) => tool.under);
const hasPage = (html) => !!html && /<title>[^<]+<\/title>/i.test(html) && /<h1\b/i.test(html);
const routes = new Array(slugs.length);
if (originUrl) {
  let task = 0;
  await Promise.all(Array.from({ length: limit }, async () => {
    while (task < slugs.length) {
      const i = task++, slug = slugs[i];
      try {
        const { status, text } = await remote(`/en/${slug}`);
        routes[i] = { slug, ok: status === 200 && hasPage(text), status };
      } catch (e) {
        routes[i] = { slug, ok: false, error: e?.message ?? String(e) };
      }
      if (i % 25 === 24) console.log(`${i + 1}/${slugs.length} route requests started`);
    }
  }));
} else {
  slugs.forEach((slug, i) => {
    const file = [join(out, "en", slug + ".html"), join(out, "en", slug, "index.html")].find(existsSync);
    routes[i] = { slug, ok: hasPage(file && readFileSync(file, "utf8")) };
  });
}
const indexIssues = [
  ...[...wanted].filter((slug) => !listed.has(slug)).map((slug) => `missing ${slug}`),
  ...[...listed].filter((slug) => !wanted.has(slug)).map((slug) => `unexpected ${slug}`),
];
if (index.length !== listed.size) indexIssues.push("duplicate entries");
const badRoutes = routes.filter((r) => !r.ok).map((r) => r.slug);
const summary = { scope: "English route and index audit (not functional execution)", origin: originUrl?.origin, main: main.length, kit: kit.length, aliases: aliases.length, listed: listed.size,
  unique: routes.length, passed: routes.length - badRoutes.length, badRoutes, indexIssues };
save("catalog-coverage.json", { ...summary, routes });
console.log(JSON.stringify(summary));
process.exitCode = badRoutes.length || indexIssues.length ? 1 : 0;

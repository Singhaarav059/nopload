// The visit counter (functions/api/stats.ts) on a real SQLite database
// standing in for D1: counts, daily salt rotation, nothing personal stored,
// bots and other sites ignored, the dashboard's token check.
//
//   node tests/stats.mjs
import { DatabaseSync } from "node:sqlite";
import { createJiti } from "jiti";

const jiti = createJiti(import.meta.url);
const S = await jiti.import("../functions/api/stats.ts");
const { pageOf, referrerHost } = await jiti.import("../src/lib/stats.ts");
let failed = 0;
const test = async (name, fn) => {
  try {
    await fn();
    console.log("ok   ", name);
  } catch (e) {
    failed++;
    console.log("FAIL ", name, "\n     ", e.message);
  }
};
const eq = (a, b, what) => {
  if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${what}: ${JSON.stringify(a)} ≠ ${JSON.stringify(b)}`);
};

// A D1 binding over node:sqlite: prepare/bind/first/all/run/batch.
function d1() {
  const db = new DatabaseSync(":memory:");
  const stmt = (sql, args = []) => ({
    bind: (...a) => stmt(sql, a),
    first: async () => db.prepare(sql).get(...args) ?? null,
    all: async () => ({ results: db.prepare(sql).all(...args) }),
    run: async () => ({ meta: { changes: Number(db.prepare(sql).run(...args).changes) } }),
  });
  return { raw: db, prepare: (sql) => stmt(sql), batch: async (list) => Promise.all(list.map((s) => s.run())) };
}

const UA1 = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Mobile/15E148 Safari/604.1";
const UA2 = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/140.0 Safari/537.36";
const T0 = Date.UTC(2026, 11, 5, 10);

await test("views, visitors, visits, pages, runs and the rest add up", async () => {
  const db = d1();
  await S.record(db, { k: "view", s: "", l: "en", r: "google.com", ip: "1.2.3.4", ua: UA1, country: "IN" }, T0);
  await S.record(db, { k: "view", s: "merge-pdf", l: "en", ip: "1.2.3.4", ua: UA1, country: "IN" }, T0 + 60_000);
  await S.record(db, { k: "run", s: "merge-pdf", l: "en", ip: "1.2.3.4", ua: UA1, country: "IN" }, T0 + 90_000);
  await S.record(db, { k: "view", s: "merge-pdf", l: "de", ip: "5.6.7.8", ua: UA2, country: "DE" }, T0 + 120_000);
  // Back after an hour: a new visit, not a new visitor.
  await S.record(db, { k: "view", s: "compress-pdf", l: "en", ip: "1.2.3.4", ua: UA1, country: "IN" }, T0 + 3_700_000);
  const s = await S.summary(db, 1, T0 + 3_700_000);
  eq(s.totals, { views: 4, visitors: 2, visits: 3, runs: 1 }, "totals");
  eq(s.pages[0], ["merge-pdf", 2], "top page");
  eq(s.runs, [["merge-pdf", 1]], "runs");
  eq(Object.fromEntries([...s.devices].sort()), { desktop: 1, mobile: 1 }, "devices");
  eq(Object.fromEntries([...s.countries].sort()), { DE: 1, IN: 1 }, "countries");
  eq(Object.fromEntries([...s.referrers].sort()), { "(direct)": 2, "google.com": 1 }, "referrers");
  eq(s.active, 1, "active in the last 5 minutes");
});

await test("no IP address or browser string is stored, and the salt goes after a day", async () => {
  const db = d1();
  await S.record(db, { k: "view", s: "x", l: "en", ip: "203.0.113.9", ua: UA1 }, T0);
  const all = () => ["stats_salt", "stats_uniq", "stats_live", "stats_count"].map((t) => JSON.stringify(db.raw.prepare(`SELECT * FROM ${t}`).all())).join("\n");
  if (all().includes("203.0.113") || all().includes("iPhone")) throw new Error("personal data stored");
  const salt1 = db.raw.prepare("SELECT salt FROM stats_salt").get().salt;
  await S.record(db, { k: "view", s: "x", l: "en", ip: "203.0.113.9", ua: UA1 }, T0 + 86_400_000);
  const salts = db.raw.prepare("SELECT salt FROM stats_salt").all();
  eq(salts.length, 1, "only today's salt kept");
  if (salts[0].salt === salt1) throw new Error("salt not rotated");
  eq(db.raw.prepare("SELECT COUNT(*) AS n FROM stats_uniq").get().n, 1, "yesterday's hashes gone");
  // The same person on the next day counts again: hashes don't match across days.
  const s = await S.summary(db, 2, T0 + 86_400_000);
  eq(s.totals.visitors, 2, "a visitor per day");
});

const env = (db) => ({ STATS: db, STATS_TOKEN_SHA256: await_hash });
const await_hash = await S.sha256("test-token-0123456789");
const post = (body, headers = {}) => new Request("https://allkit.site/api/stats", { method: "POST", body: JSON.stringify(body), headers: { "User-Agent": UA2, Origin: "https://allkit.site", "CF-Connecting-IP": "9.9.9.9", ...headers } });

await test("the endpoint takes this site's beacons and ignores bots, other sites and junk", async () => {
  const db = d1();
  const r = await S.onRequestPost({ request: post({ k: "view", s: "merge-pdf", l: "en", r: "allkit.site" }), env: env(db) });
  eq(r.status, 204, "status");
  await S.onRequestPost({ request: post({ k: "view", s: "a" }, { "User-Agent": "Googlebot/2.1" }), env: env(db) });
  await S.onRequestPost({ request: post({ k: "view", s: "a" }, { Origin: "https://evil.example" }), env: env(db) });
  await S.onRequestPost({ request: post({ k: "view", s: "../../etc", l: "<b>", r: "x".repeat(150) }), env: env(db) });
  await S.onRequestPost({ request: post({ k: "view", s: "big", r: "x".repeat(600) }), env: env(db) });
  const s = await S.summary(db, 1);
  eq(s.totals.views, 2, "two counted (the junk one with its fields dropped)");
  eq(s.referrers.map((x) => x[0]).sort(), ["(direct)"], "own site isn't a referrer");
  eq(s.pages.map((x) => x[0]).sort(), ["home", "merge-pdf"], "bad slug counted as home");
});

await test("the numbers need the token; health tells only whether there's a database", async () => {
  const db = d1();
  const get = (h = {}) => S.onRequestGet({ request: new Request("https://allkit.site/api/stats?days=7", { headers: h }), env: env(db) });
  eq((await get()).status, 401, "no token");
  eq((await get({ Authorization: "Bearer wrong-token-0123456789" })).status, 401, "wrong token");
  const ok = await get({ Authorization: "Bearer test-token-0123456789" });
  eq(ok.status, 200, "right token");
  eq(ok.headers.get("X-Robots-Tag"), "noindex, nofollow", "noindex");
  eq((await ok.json()).daily.length, 7, "seven days");
  const h = await S.onRequestGet({ request: new Request("https://allkit.site/api/stats?health"), env: {} });
  eq(await h.json(), { db: false }, "health without a database");
});

await test("the page side reads slugs and referrers safely", async () => {
  eq(pageOf("/de/merge-pdf?x=1"), { l: "de", s: "merge-pdf" }, "tool page");
  eq(pageOf("/en"), { l: "en", s: "" }, "home");
  eq(referrerHost("https://www.google.com/search?q=secret", "allkit.site"), "google.com", "host only, no query");
  eq(referrerHost("https://allkit.site/en", "allkit.site"), "", "own site");
  eq(referrerHost("android-app://com.x", "allkit.site"), "", "apps");
});

await test("the dashboard page is noindex, not cached and locked down", async () => {
  const D = await jiti.import("../functions/admin/stats.ts");
  const r = D.onRequestGet();
  eq(r.headers.get("X-Robots-Tag"), "noindex, nofollow, noarchive", "robots header");
  eq(r.headers.get("Cache-Control"), "no-store", "no-store");
  const html = await r.text();
  if (!html.includes('name="robots" content="noindex,nofollow"')) throw new Error("robots meta missing");
  if (/\d{3,}\s*<\/b>/.test(html)) throw new Error("numbers in the page itself");
});

console.log(failed ? `\n${failed} failed` : "\nall passed");
process.exit(failed ? 1 : 0);

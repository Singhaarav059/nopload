// /api/stats: AllKit's own visit counter, as a Cloudflare Pages Function.
// No third-party script, no cookie, nothing stored that names a person:
//
//  - The page (src/lib/stats.ts, static build only) sends a tiny beacon to
//    this site itself: the page's slug, its language, the referring site's
//    host name (only another site's) and, after a tool finishes, which tool.
//    It sends nothing when the browser asks not to be tracked (GPC or DNT).
//  - Here a visitor becomes a hash of (today's salt, IP address, browser
//    string). The salt is random, made per UTC day and deleted the next day,
//    so a hash can't be traced back or matched across days. The IP address
//    itself is never written anywhere.
//  - Country comes from Cloudflare (request.cf.country), the device kind from
//    the browser string; only the counts are kept.
//  - Kept for good: daily counts per kind and key (views, visitors, visits,
//    pages, tool runs, countries, devices, referrers, languages). Kept for a
//    day: the hashes for unique counts. Kept for 30 minutes: the last-seen
//    time of each hash, for visits and "active now".
//
//   POST /api/stats  { k: "view"|"run", s: slug, l: lang, r?: referrer host }  → 204
//   GET  /api/stats?days=30   Authorization: Bearer <token>  → the dashboard's numbers
//   GET  /api/stats?health    → { db: boolean } (no numbers, no token needed)
//
// Environment:
//   STATS                D1 database binding (falls back to AI_QUOTA, the
//                        AI limiter's database: its own tables, no clash).
//   STATS_TOKEN_SHA256   optional: hex SHA-256 of the dashboard token; replaces
//                        the built-in one (rotate by setting it).
//
// The dashboard itself is functions/admin/stats.ts (/admin/stats).

type D1Result = { meta?: { changes?: number } };
type D1Statement = {
  bind(...values: unknown[]): D1Statement;
  first<T = Record<string, unknown>>(): Promise<T | null>;
  all<T = Record<string, unknown>>(): Promise<{ results: T[] }>;
  run(): Promise<D1Result>;
};
export type D1 = { prepare(sql: string): D1Statement; batch?(s: D1Statement[]): Promise<D1Result[]> };
export type Env = { STATS?: D1; AI_QUOTA?: D1; STATS_TOKEN_SHA256?: string };
type Context = { request: Request & { cf?: { country?: string } }; env: Env; waitUntil?: (p: Promise<unknown>) => void };

// SHA-256 of the dashboard token handed to the owner (the token itself is in no file here).
const TOKEN_SHA256 = "17423bd65c207b53580ef3b035d7f9195851eef5104d7e954d1c3ec3068bff92";

const DAY = 86_400_000;
const LIVE_MS = 5 * 60_000; // "active now"
const VISIT_GAP = 30 * 60_000; // a new visit after 30 minutes away
const HOSTS = /^(?:allkit\.site|www\.allkit\.site|[a-z0-9-]+\.nopload\.pages\.dev|nopload\.pages\.dev|localhost|127\.0\.0\.1)$/;
const BOT = /bot|crawl|spider|slurp|headless|lighthouse|pingdom|uptime|preview|facebookexternalhit|curl|wget|python|node-fetch|axios|go-http/i;
const SLUG = /^[a-z0-9-]{0,80}$/;
const LANG = /^[a-z]{2}(?:-[a-z]{2})?$/;
const REF = /^[a-z0-9.-]{3,100}$/;

const SCHEMA = [
  "CREATE TABLE IF NOT EXISTS stats_salt (day INTEGER PRIMARY KEY, salt TEXT NOT NULL)",
  "CREATE TABLE IF NOT EXISTS stats_uniq (day INTEGER NOT NULL, h TEXT NOT NULL, PRIMARY KEY (day, h)) WITHOUT ROWID",
  "CREATE TABLE IF NOT EXISTS stats_live (h TEXT PRIMARY KEY, at INTEGER NOT NULL) WITHOUT ROWID",
  "CREATE TABLE IF NOT EXISTS stats_count (day INTEGER NOT NULL, kind TEXT NOT NULL, key TEXT NOT NULL, n INTEGER NOT NULL, PRIMARY KEY (day, kind, key)) WITHOUT ROWID",
];
const schemas = new WeakMap<D1, Promise<unknown>>();
function ensureSchema(db: D1) {
  let made = schemas.get(db);
  if (!made) {
    made = Promise.all(SCHEMA.map((sql) => db.prepare(sql).run())).catch((e) => {
      schemas.delete(db);
      throw e;
    });
    schemas.set(db, made);
  }
  return made;
}

const dbOf = (env: Env) => env.STATS ?? env.AI_QUOTA;
const noStore = { "Cache-Control": "no-store", "X-Robots-Tag": "noindex, nofollow" };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json; charset=utf-8", ...noStore } });
const hex = (buf: ArrayBuffer) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
export const sha256 = async (s: string) => hex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)));

export function deviceOf(ua: string) {
  if (/iPad|Tablet|PlayBook|Silk|(Android(?!.*Mobile))/i.test(ua)) return "tablet";
  if (/Mobi|iPhone|iPod|Android|Windows Phone/i.test(ua)) return "mobile";
  return "desktop";
}

// Today's salt: made on the first beacon of the day, yesterday's deleted.
async function saltOf(db: D1, day: number) {
  const row = await db.prepare("SELECT salt FROM stats_salt WHERE day = ?1").bind(day).first<{ salt: string }>();
  if (row) return row.salt;
  const salt = hex(crypto.getRandomValues(new Uint8Array(32)).buffer as ArrayBuffer);
  await db.prepare("INSERT OR IGNORE INTO stats_salt (day, salt) VALUES (?1, ?2)").bind(day, salt).run();
  await db.prepare("DELETE FROM stats_salt WHERE day < ?1").bind(day).run();
  await db.prepare("DELETE FROM stats_uniq WHERE day < ?1").bind(day).run();
  // Another instance may have written first: use whichever salt is stored.
  return (await db.prepare("SELECT salt FROM stats_salt WHERE day = ?1").bind(day).first<{ salt: string }>())?.salt ?? salt;
}

const bump = (db: D1, day: number, kind: string, key: string) =>
  db.prepare("INSERT INTO stats_count (day, kind, key, n) VALUES (?1, ?2, ?3, 1) ON CONFLICT (day, kind, key) DO UPDATE SET n = n + 1").bind(day, kind, key);

export async function record(db: D1, hit: { k: string; s: string; l: string; r?: string; ip: string; ua: string; country?: string }, now = Date.now()) {
  await ensureSchema(db);
  const day = Math.floor(now / DAY);
  const h = await sha256(`${await saltOf(db, day)}|${hit.ip}|${hit.ua}`);
  const page = hit.s || "home";
  const steps: D1Statement[] = [];
  if (hit.k === "run") {
    steps.push(bump(db, day, "run", page), bump(db, day, "runs", ""));
  } else {
    const fresh = ((await db.prepare("INSERT OR IGNORE INTO stats_uniq (day, h) VALUES (?1, ?2)").bind(day, h).run()).meta?.changes ?? 0) > 0;
    const last = await db.prepare("SELECT at FROM stats_live WHERE h = ?1").bind(h).first<{ at: number }>();
    const visit = !last || now - last.at > VISIT_GAP;
    steps.push(bump(db, day, "views", ""), bump(db, day, "page", page));
    if (hit.l) steps.push(bump(db, day, "lang", hit.l));
    if (fresh) steps.push(bump(db, day, "visitors", ""), bump(db, day, "device", deviceOf(hit.ua)), bump(db, day, "country", hit.country || "??"));
    if (visit) {
      steps.push(bump(db, day, "visits", ""));
      steps.push(bump(db, day, "ref", hit.r || "(direct)"));
    }
  }
  steps.push(db.prepare("INSERT INTO stats_live (h, at) VALUES (?1, ?2) ON CONFLICT (h) DO UPDATE SET at = ?2").bind(h, now));
  if (Math.random() < 0.05) steps.push(db.prepare("DELETE FROM stats_live WHERE at < ?1").bind(now - VISIT_GAP));
  if (db.batch) await db.batch(steps);
  else for (const s of steps) await s.run();
}

export async function summary(db: D1, days: number, now = Date.now()) {
  await ensureSchema(db);
  const today = Math.floor(now / DAY);
  const from = today - days + 1;
  const rows = (await db.prepare("SELECT day, kind, key, n FROM stats_count WHERE day >= ?1").bind(from).all<{ day: number; kind: string; key: string; n: number }>()).results;
  const series: Record<string, Record<number, number>> = { views: {}, visitors: {}, visits: {}, runs: {} };
  const tops: Record<string, Record<string, number>> = { page: {}, run: {}, country: {}, device: {}, ref: {}, lang: {} };
  for (const r of rows) {
    if (r.kind in series) series[r.kind][r.day] = (series[r.kind][r.day] ?? 0) + r.n;
    else if (r.kind in tops) tops[r.kind][r.key] = (tops[r.kind][r.key] ?? 0) + r.n;
  }
  const daysList = Array.from({ length: days }, (_, i) => from + i);
  const total = (k: string) => daysList.reduce((a, d) => a + (series[k][d] ?? 0), 0);
  const top = (k: string, n = 25) => Object.entries(tops[k]).sort((a, b) => b[1] - a[1]).slice(0, n);
  const live = await db.prepare("SELECT COUNT(*) AS n FROM stats_live WHERE at > ?1").bind(now - LIVE_MS).first<{ n: number }>();
  return {
    days,
    active: live?.n ?? 0,
    totals: { views: total("views"), visitors: total("visitors"), visits: total("visits"), runs: total("runs") },
    daily: daysList.map((d) => ({ date: new Date(d * DAY).toISOString().slice(0, 10), views: series.views[d] ?? 0, visitors: series.visitors[d] ?? 0, visits: series.visits[d] ?? 0, runs: series.runs[d] ?? 0 })),
    pages: top("page"),
    runs: top("run"),
    countries: top("country", 50),
    devices: top("device"),
    referrers: top("ref"),
    languages: top("lang", 32),
  };
}

// Same length, every byte compared: the time taken says nothing about the token.
function same(a: string, b: string) {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}
export async function authorized(request: Request, env: Env) {
  const m = /^Bearer\s+(\S{16,200})$/.exec(request.headers.get("Authorization") || "");
  if (!m) return false;
  return same(await sha256(m[1]), (env.STATS_TOKEN_SHA256 || TOKEN_SHA256).toLowerCase());
}

export async function onRequestGet({ request, env }: Context) {
  const url = new URL(request.url);
  if (url.searchParams.has("health")) return json({ db: !!dbOf(env) });
  if (!(await authorized(request, env))) return json({ error: "not allowed" }, 401);
  const db = dbOf(env);
  if (!db) return json({ error: "no database: bind a D1 database as STATS in the Pages project" }, 503);
  const days = Math.min(365, Math.max(1, Number(url.searchParams.get("days")) || 30));
  return json(await summary(db, days));
}

export async function onRequestPost({ request, env, waitUntil }: Context) {
  const done = new Response(null, { status: 204, headers: noStore });
  const db = dbOf(env);
  const ua = request.headers.get("User-Agent") || "";
  const origin = request.headers.get("Origin");
  if (!db || !ua || BOT.test(ua)) return done;
  // Only this site's own pages count.
  try {
    if (origin && !HOSTS.test(new URL(origin).hostname)) return done;
  } catch {
    return done;
  }
  const raw = await request.text().catch(() => "");
  if (raw.length > 512) return done;
  let b: Record<string, unknown>;
  try {
    b = JSON.parse(raw);
  } catch {
    return done;
  }
  const k = b.k === "run" ? "run" : "view";
  const s = typeof b.s === "string" && SLUG.test(b.s) ? b.s : "";
  const l = typeof b.l === "string" && LANG.test(b.l) ? b.l : "";
  const rHost = typeof b.r === "string" ? b.r.toLowerCase().replace(/^www\./, "") : "";
  const r = REF.test(rHost) && !HOSTS.test(rHost) ? rHost : undefined;
  const country = typeof request.cf?.country === "string" && /^[A-Z]{2}$/.test(request.cf.country) ? request.cf.country : undefined;
  const ip = request.headers.get("CF-Connecting-IP") || "";
  const work = record(db, { k, s, l, r, ip, ua, country }).catch((e) => console.warn("stats:", e instanceof Error ? e.message : e));
  if (waitUntil) waitUntil(work);
  else await work;
  return done;
}

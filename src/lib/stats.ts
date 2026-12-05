// AllKit's own visit counter, the page side (the server side is
// functions/api/stats.ts). Static build only: a beacon of a few dozen bytes
// to this site itself, never to anyone else, with no cookie and nothing
// stored on the device. It carries the page's slug and language, the other
// site the visitor came from (its host name only) and, once per page view,
// which tool finished a job. Nothing about the files or the text.
// Nothing at all is sent when the browser asks not to be tracked (Global
// Privacy Control or Do Not Track).
import { STATIC } from "./mode";

export const STATS_PATH = "/api/stats";
const ran = new Set<string>();

function off() {
  if (!STATIC || process.env.NODE_ENV !== "production" || typeof navigator === "undefined") return true;
  const n = navigator as Navigator & { globalPrivacyControl?: boolean; msDoNotTrack?: string };
  return n.globalPrivacyControl === true || n.doNotTrack === "1" || n.msDoNotTrack === "1" || (window as { doNotTrack?: string }).doNotTrack === "1";
}

function send(body: Record<string, string>) {
  if (off()) return;
  const data = JSON.stringify(body);
  try {
    // text/plain: a "simple" request, so no preflight; sendBeacon survives leaving the page.
    if (navigator.sendBeacon?.(STATS_PATH, new Blob([data], { type: "text/plain" }))) return;
  } catch {
    /* fall through */
  }
  fetch(STATS_PATH, { method: "POST", body: data, keepalive: true, credentials: "omit", headers: { "Content-Type": "text/plain" } }).catch(() => {});
}

/** The page's language and slug from a path like /de/merge-pdf. */
export function pageOf(path: string) {
  const [, l = "", s = ""] = path.split(/[?#]/)[0].split("/");
  return { l: /^[a-z]{2}(?:-[a-z]{2})?$/.test(l) ? l : "", s: /^[a-z0-9-]{1,80}$/.test(s) ? s : "" };
}

/** Another site's host name, or nothing for this site, apps and blank referrers. */
export function referrerHost(ref: string, here: string) {
  try {
    const u = new URL(ref);
    if (!/^https?:$/.test(u.protocol) || u.hostname === here) return "";
    return u.hostname.replace(/^www\./, "").slice(0, 100);
  } catch {
    return "";
  }
}

export function trackView(path: string, first: boolean) {
  ran.clear();
  const p = pageOf(path);
  // The referrer only on the page the visitor arrived on.
  const r = first && typeof document !== "undefined" ? referrerHost(document.referrer, location.hostname) : "";
  send({ k: "view", ...p, ...(r ? { r } : {}) });
}

/** A tool finished a job: counted once per tool per page view (live tools run on every key). */
export function trackRun(slug: string) {
  if (!slug || ran.has(slug)) return;
  ran.add(slug);
  send({ k: "run", s: slug, l: typeof location !== "undefined" ? pageOf(location.pathname).l : "" });
}

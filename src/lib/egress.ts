// What this page has sent off the device, counted live for the privacy chip
// (src/components/workspace/PrivacyChip.tsx). Three witnesses, none of them
// this site's own code paths:
// - Resource Timing (PerformanceObserver) sees every request the page makes.
//   One to another origin counts as "offsite".
// - The service worker (public/sw.js) sees requests from the page's workers
//   too, which Resource Timing doesn't, and measures the body of any request
//   that carries one: the bytes actually uploaded. It reports each request
//   to the tab that made it; only a worker's request with several tabs open
//   (it can't tell whose worker it is) reaches every tab, marked `shared`.
// - The Content-Security-Policy: a request it stopped fires a
//   securitypolicyviolation event in the page, counted as "blocked".
// blob: and data: addresses never leave the device and aren't counted.

// Runs in <head> before anything else (src/app/[lang]/layout.tsx): keeps
// the addresses the policy stops before this module has loaded, which would
// otherwise be missed (the event isn't buffered, unlike Resource Timing).
export const EGRESS_SCRIPT = `window.__noploadBlocked=[];document.addEventListener("securitypolicyviolation",function(e){window.__noploadBlocked.push(e.blockedURI)})`;

export type Egress = {
  /** Bytes in request bodies (uploads), measured by the service worker. */
  sent: number;
  /** Distinct addresses on other sites the page or its workers requested. */
  offsite: number;
  /** Distinct addresses the Content-Security-Policy stopped. */
  blocked: number;
  /** Whether the service worker is measuring (it isn't on a first visit). */
  worker: boolean;
};

export type EgressMessage = { type: "nopload:egress"; url: string; bytes: number; shared?: boolean };

const EMPTY: Egress = { sent: 0, offsite: 0, blocked: 0, worker: false };
let state = EMPTY;
// Addresses, so a request reported by several witnesses counts once. A
// blocked request can show up in Resource Timing too (Chrome records the
// failed load), so it counts as blocked, not as offsite.
const offsite = new Set<string>();
const blocked = new Set<string>();
const counts = () => ({ offsite: [...offsite].filter((u) => !blocked.has(u)).length, blocked: blocked.size });
const listeners = new Set<() => void>();
let started = false;

function update(patch: Partial<Egress>) {
  state = { ...state, ...patch };
  for (const l of listeners) l();
}

const isOffsite = (url: string) => {
  try {
    const u = new URL(url, location.href);
    return (u.protocol === "http:" || u.protocol === "https:" || u.protocol === "ws:" || u.protocol === "wss:") && u.origin !== location.origin;
  } catch {
    return false;
  }
};

function seen(url: string) {
  if (!isOffsite(url) || offsite.has(url)) return;
  offsite.add(url);
  update(counts());
}

function start() {
  if (started || typeof window === "undefined") return;
  started = true;
  try {
    const observer = new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) seen(entry.name);
    });
    // buffered: the requests made before this module loaded, too.
    observer.observe({ type: "resource", buffered: true });
  } catch {
    /* no Resource Timing: the service worker still counts */
  }
  // Only stopped requests; "eval" and "inline" checks aren't traffic. The
  // header and the meta copy of the policy each report the same request.
  const stopped = (uri: string) => {
    if (!/^(?:https?|wss?):/i.test(uri) || blocked.has(uri)) return;
    blocked.add(uri);
    update(counts());
  };
  const early = (window as { __noploadBlocked?: string[] }).__noploadBlocked;
  early?.forEach(stopped);
  document.addEventListener("securitypolicyviolation", (e) => stopped(e.blockedURI));
  const sw = navigator.serviceWorker;
  if (!sw) return;
  sw.addEventListener("message", (e: MessageEvent<EgressMessage>) => {
    if (e.data?.type !== "nopload:egress") return;
    seen(e.data.url);
    if (e.data.bytes > 0) update({ sent: state.sent + e.data.bytes });
  });
  sw.startMessages();
  const watching = () => update({ worker: !!sw.controller });
  sw.addEventListener("controllerchange", watching);
  watching();
}

export function subscribe(listener: () => void) {
  start();
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

export const snapshot = () => state;
export const serverSnapshot = () => EMPTY;

// What left the device during one job, for its result: the counts when it
// ends against the counts when it began, and whether the device was offline
// throughout (then nothing could have left, whatever ran).
export type RunEgress = Egress & { offline: boolean };
export function measure(): () => RunEgress {
  start();
  const from = state;
  const offline = () => typeof navigator !== "undefined" && navigator.onLine === false;
  const wasOffline = offline();
  return () => ({
    sent: state.sent - from.sent,
    offsite: state.offsite - from.offsite,
    blocked: state.blocked - from.blocked,
    worker: state.worker,
    offline: wasOffline && offline(),
  });
}

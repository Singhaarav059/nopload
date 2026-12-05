// High-fidelity Office → PDF in the browser: LibreOffice compiled to
// WebAssembly (@matbee/libreoffice-converter, MPL-2.0), the same engine the
// server build uses when LibreOffice is installed. Reads Word, Excel,
// PowerPoint and OpenDocument files, old binary formats included, and writes
// a real PDF without the print dialog.
//
// About 79 MB, fetched from /vendor only when this mode is used, in parts the
// browser joins and unzips (scripts/vendor.mjs). LibreOffice runs threads, so
// the page must be cross-origin isolated (COOP/COEP headers; the service
// worker adds them on hosts that can't), and it needs about 1 GB of memory.
//
// The parts are kept in Cache Storage ("nopload-office", which sw.js leaves
// be and doesn't copy), keyed by LibreOffice's version rather than the
// build's /vendor path: a deploy that doesn't change LibreOffice doesn't
// fetch 79 MB again, and the next visit starts at once, offline too. Each
// part is kept as it arrives, so a download that was cut off goes on from
// the part it stopped in. While it downloads, the page hears how far it has
// got, how fast and how long is left (watchOfficeDownload).

import { abortable, baseName, type Output, type Progress } from "@/lib/pdf/common";
import { VENDOR } from "@/lib/vendor";
import { exportPdf, type Convert } from "./export";

type Converter = InstanceType<typeof import("@matbee/libreoffice-converter/browser").WorkerBrowserConverter>;
type Manifest = { version: string; files: Record<"soffice.wasm" | "soffice.data", { parts: string[]; size: number }> };
type Part = Manifest["files"]["soffice.wasm"];

const base = () => new URL(`${VENDOR}libreoffice/`, location.origin).href;

const CACHE = "nopload-office";
const openCache = async () => (typeof caches !== "undefined" ? caches.open(CACHE).catch(() => null) : null);
// A part's place in the cache. Its file's size goes in the key too, so a
// rebuilt file of the same version is never joined to parts of the old one.
const keyOf = (version: string, file: Part, part: string) => `${location.origin}/__office/${version}/${file.size}/${part}`;
// The last manifest seen, for a visit that can't fetch it (offline after a deploy).
const MANIFEST_KEY = () => `${location.origin}/__office/manifest.json`;

async function manifestOf(signal?: AbortSignal): Promise<Manifest> {
  const cache = await openCache();
  try {
    const res = await fetch(base() + "manifest.json", { signal });
    if (!res.ok) throw new Error(`Couldn't download LibreOffice's manifest (${res.status})`);
    const manifest = (await res.json()) as Manifest;
    await cache?.put(MANIFEST_KEY(), Response.json(manifest)).catch(() => {});
    return manifest;
  } catch (e) {
    const kept = signal?.aborted ? undefined : await cache?.match(MANIFEST_KEY()).catch(() => undefined);
    if (kept) return (await kept.json()) as Manifest;
    throw e;
  }
}

const keysOf = (manifest: Manifest) =>
  Object.values(manifest.files).flatMap((file) => file.parts.map((part) => keyOf(manifest.version, file, part)));

// Whether every part of LibreOffice is kept on this device already.
export async function officeKept(): Promise<boolean> {
  const cache = await openCache();
  if (!cache) return false;
  try {
    const kept = await cache.match(MANIFEST_KEY());
    if (!kept) return false;
    const manifest = (await kept.json()) as Manifest;
    return (await Promise.all(keysOf(manifest).map((k) => cache.match(k)))).every(Boolean);
  } catch {
    return false;
  }
}

// What the download is doing, for the page to show: bytes so far of the
// total, bytes a second over the last few seconds and seconds left (both 0
// until there's been time to tell); or "ready" when the files are kept on
// this device and there's nothing to download. Null before a load starts,
// and after one where the files couldn't be kept.
export type OfficeDownload = { state: "download"; got: number; total: number; speed: number; left: number } | { state: "ready" };
let download: OfficeDownload | null = null;
const watchers = new Set<(d: OfficeDownload | null) => void>();
const tell = (d: OfficeDownload | null) => {
  download = d;
  for (const w of watchers) w(d);
};

// Hears the download's state now and each time it changes; returns the way to stop.
export function watchOfficeDownload(watcher: (d: OfficeDownload | null) => void) {
  watchers.add(watcher);
  watcher(download);
  return () => void watchers.delete(watcher);
}

// The download's speed over the last SPEED_MS, from the bytes the network
// brought (parts already kept don't count), told at most every TELL_MS (the
// line sits in a live region, read out as it changes).
const SPEED_MS = 5_000;
const TELL_MS = 1_000;
function meter(total: number) {
  const samples: [number, number][] = [];
  let got = 0, fetched = 0, told = 0;
  const update = (final = false) => {
    const now = performance.now();
    if (!final && now - told < TELL_MS) return;
    told = now;
    while (samples.length > 2 && now - samples[0][0] > SPEED_MS) samples.shift();
    const [t0, b0] = samples[0] ?? [now, fetched];
    const speed = now - t0 >= 500 ? ((fetched - b0) * 1000) / (now - t0) : 0;
    tell({ state: "download", got, total, speed, left: speed > 0 ? (total - got) / speed : 0 });
  };
  return {
    add(n: number, network: boolean) {
      got += n;
      if (network) {
        fetched += n;
        samples.push([performance.now(), fetched]);
      }
      update(got >= total);
    },
  };
}

export class OfficeError extends Error {
  constructor(public code: "office_isolation" | "office_memory" | "office_stalled", message: string) {
    super(message);
  }
}

// Downloads one file's parts in order, reporting bytes, and returns an
// unzipped blob URL, and whether every part is now kept on this device.
// A part already kept comes from the cache (`network` false); one fetched is
// kept as soon as it has arrived whole. Parts that don't join into a file
// that unzips (one kept half-written, say) are dropped from the cache, so
// the next try fetches them again.
// A download that brings nothing for officeLimits.idleMs has stalled (a
// connection gone quiet, a worker that never answers): it's given up, as a
// stalled start is, so the job is tried again or printed instead of waiting forever.
async function fetchParts(
  { file, type, version, cache }: { file: Part; type: string; version: string; cache: Cache | null },
  onBytes: (n: number, network: boolean) => void,
  signal?: AbortSignal,
): Promise<{ url: string; kept: boolean }> {
  const parts: Blob[] = [];
  const keys = file.parts.map((part) => keyOf(version, file, part));
  let kept = !!cache;
  const quiet = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const alive = () => {
    clearTimeout(timer);
    timer = setTimeout(() => quiet.abort(stalled("LibreOffice's download stopped")), officeLimits.idleMs);
  };
  // The caller's cancel stops it too (by hand: AbortSignal.any is too new for older Safari).
  const cancel = () => quiet.abort(signal?.reason);
  signal?.addEventListener("abort", cancel, { once: true });
  // Each wait is raced against the deadline itself, not only through fetch's
  // signal, which not every body stream honours.
  const given = new Promise<never>((_, reject) => quiet.signal.addEventListener("abort", () => reject(quiet.signal.reason), { once: true }));
  given.catch(() => {});
  try {
    for (const [i, part] of file.parts.entries()) {
      alive();
      const hit = await Promise.race([cache?.match(keys[i]).catch(() => undefined), given]);
      const blob = hit && (await Promise.race([hit.blob(), given]).catch(() => null));
      if (blob?.size) {
        parts.push(blob);
        onBytes(blob.size, false);
        continue;
      }
      const res = await Promise.race([fetch(base() + part, { signal: quiet.signal }), given]);
      if (!res.ok || !res.body) throw new Error(`Couldn't download ${part} (${res.status})`);
      const reader = res.body.getReader();
      const chunks: Uint8Array[] = [];
      for (;;) {
        const { done, value } = await Promise.race([reader.read(), given]).catch((e) => {
          void reader.cancel().catch(() => {});
          throw e;
        });
        if (done) break;
        alive();
        chunks.push(value);
        onBytes(value.length, true);
      }
      const whole = new Blob(chunks as BlobPart[]);
      parts.push(whole);
      if (cache) kept = (await cache.put(keys[i], new Response(whole)).then(() => true, () => false)) && kept;
    }
  } catch (e) {
    throw quiet.signal.aborted && !signal?.aborted ? quiet.signal.reason : e;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", cancel);
  }
  try {
    const joined = new Blob(parts);
    if (joined.size !== file.size) throw new Error(`LibreOffice's download came out ${joined.size} bytes, not ${file.size}`);
    const unzipped = joined.stream().pipeThrough(new DecompressionStream("gzip"));
    return { url: URL.createObjectURL(new Blob([await new Response(unzipped).arrayBuffer()], { type })), kept };
  } catch (e) {
    await Promise.all(keys.map((k) => cache?.delete(k).catch(() => false)));
    throw e;
  }
}

// LibreOffice can die without a word: in WebKit its worker aborts and the
// promise it was asked for never settles; and now and then a start or a
// conversion just stops, on any file, and goes through at once on a fresh
// LibreOffice. A start takes seconds and a small file a few more, so the
// first try gives up early (firstMs, firstPerMbMs) and goes again with a
// fresh one, which gets the full time; a second stall has failed, so
// Automatic can print instead.
export const officeLimits = { startMs: 45_000, convertMs: 120_000, perMbMs: 60_000, firstMs: 30_000, firstPerMbMs: 20_000, idleMs: 60_000 };

// Stops a converter whose worker may be dead. Its destroy() waits for the
// worker to answer, which a dead one never does, so the worker goes directly.
function abandon(converter: Converter) {
  (converter as unknown as { worker?: Worker | null }).worker?.terminate();
}

// A started LibreOffice, and a promise that rejects if its worker reports an error.
type Office = { converter: Converter; died: Promise<never> };

// LibreOffice's worker died or went quiet: whatever it was doing won't finish.
const stalled = (why: string) => new OfficeError("office_stalled", why);
const isStalled = (e: unknown) => e instanceof OfficeError && e.code === "office_stalled";

// `work`, or an office_stalled rejection when the worker reports an error or
// `ms` pass first, or the abort's reason when `signal` fires.
function settle<T>(work: Promise<T>, died: Promise<never>, ms: number, signal?: AbortSignal): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(stalled("LibreOffice stopped responding")), ms);
  });
  const dead = died.catch((e) => Promise.reject(stalled(`LibreOffice stopped: ${e}`)));
  return abortable(Promise.race([work, dead, late]), signal).finally(() => clearTimeout(timer));
}

let loading: Promise<Office> | null = null;
// Everyone waiting on the load hears its progress, so a job that joins a
// warm-up already under way (warmOffice) still shows a moving bar.
const listeners = new Set<Progress>();
let last: [number, number] | null = null;
const report = (done: number, total: number) => { last = [done, total]; for (const l of listeners) l(done, total); };

// Cancelling (`signal`) while it downloads or starts stops it, worker and
// all, and the next job starts over.
function load(progress?: Progress, signal?: AbortSignal): Promise<Office> {
  if (progress) {
    listeners.add(progress);
    if (loading && last) progress(...last);
  }
  loading ??= (async () => {
    const manifest = await manifestOf(signal);
    const cache = await openCache();
    const keys = keysOf(manifest);
    // Kept from before: no download to show, it starts from this device.
    const ready = !!cache && (await Promise.all(keys.map((k) => cache.match(k).catch(() => undefined)))).every(Boolean);
    const total = manifest.files["soffice.wasm"].size + manifest.files["soffice.data"].size;
    const shown = ready ? null : meter(total);
    tell(ready ? { state: "ready" } : null);
    let got = 0;
    // Downloading is most of the wait: count it as 90% of the bar, starting LibreOffice the rest.
    const onBytes = (n: number, network: boolean) => {
      report((got += n) * 0.9, total);
      shown?.add(n, network);
    };
    const from = (name: keyof Manifest["files"], type: string) => ({ file: manifest.files[name], type, version: manifest.version, cache });
    const wasm = await fetchParts(from("soffice.wasm", "application/wasm"), onBytes, signal);
    const data = await fetchParts(from("soffice.data", "application/octet-stream"), onBytes, signal).catch((e) => {
      URL.revokeObjectURL(wasm.url);
      throw e;
    });
    // All kept now: the next visit starts at once, offline too. Parts of
    // other versions of LibreOffice go.
    if (wasm.kept && data.kept && cache) {
      tell({ state: "ready" });
      const current = new Set([...keys, MANIFEST_KEY()]);
      for (const req of await cache.keys().catch(() => [] as readonly Request[])) if (!current.has(req.url)) await cache.delete(req).catch(() => {});
    } else if (!ready) tell(null);
    const { WorkerBrowserConverter } = await import("@matbee/libreoffice-converter/browser");
    if (signal?.aborted) {
      URL.revokeObjectURL(wasm.url);
      URL.revokeObjectURL(data.url);
      throw signal.reason;
    }
    let die: (e: Error) => void = () => {};
    const died = new Promise<never>((_, reject) => (die = reject));
    died.catch(() => {});
    const converter = new WorkerBrowserConverter({
      sofficeJs: base() + "soffice.js",
      sofficeWorkerJs: base() + "soffice.worker.js",
      browserWorkerJs: base() + "browser.worker.js",
      sofficeWasm: wasm.url,
      sofficeData: data.url,
      onError: die,
    });
    try {
      await settle(converter.initialize(), died, officeLimits.startMs, signal);
    } catch (e) {
      abandon(converter);
      if (!isStalled(e) && /memory|Out of memory|RangeError/i.test(String(e))) throw new OfficeError("office_memory", String(e));
      throw e;
    } finally {
      // The worker has its copies now.
      URL.revokeObjectURL(wasm.url);
      URL.revokeObjectURL(data.url);
    }
    report(total, total);
    return { converter, died };
  })();
  // A failed load shouldn't stick: the next try starts over (from the parts kept so far).
  loading.catch(() => {
    loading = null;
    last = null;
    if (download?.state === "download") tell(null);
  });
  const mine = loading;
  if (progress) void mine.then(() => listeners.delete(progress), () => listeners.delete(progress));
  return mine;
}

// Starts downloading and starting LibreOffice ahead of the job, while the
// user is still picking options, so Convert begins on a warm engine. The
// files come from this device's cache after the first time.
export function warmOffice() {
  if (!officeAvailable() || loading) return;
  void load().catch(() => {});
}

// For src/lib/offline.ts: once LibreOffice's files are kept on this device,
// what it starts with besides them (the converter's code, LibreOffice's glue
// and workers, all small) is fetched too, so the service worker keeps it and
// LibreOffice starts offline as well. Nothing for someone who never agreed
// to the download.
export async function prepareOffice() {
  if (!(await officeKept())) return;
  await Promise.all([
    import("@matbee/libreoffice-converter/browser"),
    ...["manifest.json", "soffice.js", "soffice.worker.js", "browser.worker.js"].map((f) => fetch(base() + f).then((r) => r.arrayBuffer())),
  ]).catch(() => {});
}

// Whether this page can run LibreOffice at all.
export const officeAvailable = () =>
  typeof crossOriginIsolated !== "undefined" && crossOriginIsolated && typeof SharedArrayBuffer !== "undefined";

// `options` are the tool's export options (export.ts): page range, images,
// PDF/A, bookmarks, tagging, and sheet or slide choices. `signal` cancels: a
// conversion under way can't be stopped any other way, so LibreOffice's worker
// (and its threads) is terminated, and the next job starts it again.
export async function officeToPdf(file: File, progress?: Progress, options: Record<string, unknown> = {}, signal?: AbortSignal): Promise<Output> {
  if (!officeAvailable()) throw new OfficeError("office_isolation", "This page isn't cross-origin isolated");
  signal?.throwIfAborted();
  const current = load(progress, signal);
  const input = new Uint8Array(await file.arrayBuffer());
  const mb = input.length / 1e6;
  // LibreOffice now and then stops responding on a file it converts fine the
  // next time: a stalled conversion is tried once more with a fresh one, and
  // only a second stall gives up (and the caller prints instead).
  for (let attempt = 0, office = current; ; attempt++) {
    const limit = attempt ? officeLimits.convertMs + mb * officeLimits.perMbMs : Math.min(officeLimits.convertMs, officeLimits.firstMs) + mb * officeLimits.firstPerMbMs;
    let converter: Converter, died: Promise<never>;
    try {
      ({ converter, died } = await abortable(office, signal));
    } catch (e) {
      // A start that stalled is tried once more, afresh, like a conversion.
      if (attempt || !isStalled(e) || signal?.aborted) throw e;
      office = load(progress, signal);
      continue;
    }
    const convert: Convert = async (data, outputFormat, name, filterOptions) =>
      (await settle(converter.convert(data, { outputFormat, filterOptions }, name), died, limit, signal)).data;
    try {
      const pdf = await exportPdf(convert, input, file.name, options);
      return { name: `${baseName(file.name)}.pdf`, blob: new Blob([pdf as BlobPart], { type: "application/pdf" }) };
    } catch (e) {
      // A LibreOffice that hung, died or was stopped is no use to the next job: that one starts afresh.
      if (isStalled(e) || signal?.aborted) {
        abandon(converter);
        if (loading === office) loading = null;
      }
      if (attempt || !isStalled(e) || signal?.aborted) throw e;
      office = load(progress, signal);
    }
  }
}

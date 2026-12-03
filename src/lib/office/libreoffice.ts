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

import { abortable, baseName, type Output, type Progress } from "@/lib/pdf/common";
import { VENDOR } from "@/lib/vendor";
import { exportPdf, type Convert } from "./export";

type Converter = InstanceType<typeof import("@matbee/libreoffice-converter/browser").WorkerBrowserConverter>;
type Manifest = { version: string; files: Record<"soffice.wasm" | "soffice.data", { parts: string[]; size: number }> };

const base = () => new URL(`${VENDOR}libreoffice/`, location.origin).href;

export class OfficeError extends Error {
  constructor(public code: "office_isolation" | "office_memory" | "office_stalled", message: string) {
    super(message);
  }
}

// Downloads one file's parts in order, reporting bytes, and returns an unzipped blob URL.
// A download that brings nothing for officeLimits.idleMs has stalled (a
// connection gone quiet, a worker that never answers): it's given up, as a
// stalled start is, so the job is tried again or printed instead of waiting forever.
async function fetchParts(file: Manifest["files"]["soffice.wasm"], type: string, onBytes: (n: number) => void, signal?: AbortSignal): Promise<string> {
  const parts: Blob[] = [];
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
    for (const part of file.parts) {
      alive();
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
        onBytes(value.length);
      }
      parts.push(new Blob(chunks as BlobPart[]));
    }
  } catch (e) {
    throw quiet.signal.aborted && !signal?.aborted ? quiet.signal.reason : e;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", cancel);
  }
  const unzipped = new Blob(parts).stream().pipeThrough(new DecompressionStream("gzip"));
  return URL.createObjectURL(new Blob([await new Response(unzipped).arrayBuffer()], { type }));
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
    const manifest = (await (await fetch(base() + "manifest.json", { signal })).json()) as Manifest;
    const total = manifest.files["soffice.wasm"].size + manifest.files["soffice.data"].size;
    let got = 0;
    // Downloading is most of the wait: count it as 90% of the bar, starting LibreOffice the rest.
    const onBytes = (n: number) => report((got += n) * 0.9, total);
    const wasm = await fetchParts(manifest.files["soffice.wasm"], "application/wasm", onBytes, signal);
    const data = await fetchParts(manifest.files["soffice.data"], "application/octet-stream", onBytes, signal).catch((e) => {
      URL.revokeObjectURL(wasm);
      throw e;
    });
    const { WorkerBrowserConverter } = await import("@matbee/libreoffice-converter/browser");
    if (signal?.aborted) {
      URL.revokeObjectURL(wasm);
      URL.revokeObjectURL(data);
      throw signal.reason;
    }
    let die: (e: Error) => void = () => {};
    const died = new Promise<never>((_, reject) => (die = reject));
    died.catch(() => {});
    const converter = new WorkerBrowserConverter({
      sofficeJs: base() + "soffice.js",
      sofficeWorkerJs: base() + "soffice.worker.js",
      browserWorkerJs: base() + "browser.worker.js",
      sofficeWasm: wasm,
      sofficeData: data,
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
      URL.revokeObjectURL(wasm);
      URL.revokeObjectURL(data);
    }
    report(total, total);
    return { converter, died };
  })();
  // A failed load shouldn't stick: the next try starts over.
  loading.catch(() => { loading = null; last = null; });
  const mine = loading;
  if (progress) void mine.then(() => listeners.delete(progress), () => listeners.delete(progress));
  return mine;
}

// Starts downloading and starting LibreOffice ahead of the job, while the
// user is still picking options, so Convert begins on a warm engine. The
// files come from the service worker's cache after the first time.
export function warmOffice() {
  if (!officeAvailable() || loading) return;
  void load().catch(() => {});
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

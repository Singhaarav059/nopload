// OCR models on this device: how big each one is to download, which are
// already kept here, and keeping more for offline use (the language picker,
// src/components/workspace/LangPicker.tsx).
//
// Sizes are those of the files served (src/lib/ocr-sizes.ts, generated from
// them by scripts/ocr-sizes.mjs). The two engines keep their files in
// different places:
// - Tesseract's language models: tesseract.js keeps each in IndexedDB (the
//   idb-keyval store "keyval-store", key "<cachePath>/<code>.traineddata")
//   and reads it from there on the next run; the service worker leaves these
//   files alone (public/sw.js). Keeping one writes it under that same key.
// - High accuracy (PaddleOCR): its files are /vendor files, which the service
//   worker keeps in its cache and serves from there; keeping them puts them in
//   that cache.

import { OCR_PACK_BYTES, PADDLE_FILES } from "./ocr-sizes";
import { VENDOR, VENDOR_VERSION } from "./vendor";

// Where tesseract.js caches language data (ocr.ts passes it as cachePath): a
// new vendor version mustn't reuse data cached for an old one.
export const TESSDATA_CACHE = `tessdata-${VENDOR_VERSION}`;
const packKey = (code: string) => `${TESSDATA_CACHE}/${code}.traineddata`;
const packUrl = (code: string) => `${VENDOR}tessdata/${code}.traineddata.gz`;
const paddleUrl = (name: string) => `${VENDOR}paddle/${name}`;
// The service worker's cache for this build: the same name as CACHE in public/sw.js,
// which is registered with this vendor version (src/components/ServiceWorker.tsx).
const SW_CACHE = `nopload-${VENDOR_VERSION}`;
// idb-keyval's default store, which tesseract.js uses.
const KEYVAL = { db: "keyval-store", store: "keyval" };

export const packBytes = (code: string) => OCR_PACK_BYTES[code] ?? 0;
export const PADDLE_BYTES = Object.values(PADDLE_FILES).reduce((a, b) => a + b, 0);

// A download size in the page's language ("1.8 MB", "36 MB"), in decimal units as downloads are.
export function downloadSize(bytes: number, locale: string) {
  const mb = bytes >= 1e6;
  const n = mb ? bytes / 1e6 : Math.max(1, Math.round(bytes / 1e3));
  try {
    return new Intl.NumberFormat(locale, { style: "unit", unit: mb ? "megabyte" : "kilobyte", maximumFractionDigits: mb && n < 10 ? 1 : 0 }).format(n);
  } catch {
    return `${n.toFixed(mb && n < 10 ? 1 : 0)} ${mb ? "MB" : "kB"}`;
  }
}

const done = <T>(req: IDBRequest<T>) => new Promise<T>((resolve, reject) => {
  req.onsuccess = () => resolve(req.result);
  req.onerror = () => reject(req.error);
});

// The store, opened as idb-keyval opens it (creating it if need be). With
// `create` false, null when the database doesn't exist yet: no point making
// one only to find it empty.
async function keyval(create: boolean): Promise<IDBDatabase | null> {
  if (typeof indexedDB === "undefined") return null;
  if (!create && indexedDB.databases) {
    const list = await indexedDB.databases().catch(() => null);
    if (list && !list.some((d) => d.name === KEYVAL.db)) return null;
  }
  const req = indexedDB.open(KEYVAL.db);
  req.onupgradeneeded = () => req.result.createObjectStore(KEYVAL.store);
  const db = await done(req);
  if (!db.objectStoreNames.contains(KEYVAL.store)) {
    db.close();
    return null;
  }
  return db;
}

export type Kept = {
  // Tesseract languages whose model is on this device.
  packs: Set<string>;
  // Every file high accuracy needs is in the service worker's cache.
  paddle: boolean;
  // Keeping more would work offline: a service worker controls this page
  // (it keeps the engines and serves the page itself) and storage is there.
  canKeep: boolean;
};

export async function keptOcr(): Promise<Kept> {
  const packs = new Set<string>();
  try {
    const db = await keyval(false);
    if (db) {
      try {
        const keys = await done(db.transaction(KEYVAL.store).objectStore(KEYVAL.store).getAllKeys());
        const prefix = `${TESSDATA_CACHE}/`;
        for (const k of keys) {
          if (typeof k === "string" && k.startsWith(prefix) && k.endsWith(".traineddata")) packs.add(k.slice(prefix.length, -".traineddata".length));
        }
      } finally {
        db.close();
      }
    }
  } catch {
    /* storage blocked: nothing counts as kept */
  }
  const hasCaches = typeof caches !== "undefined";
  let paddle = false;
  if (hasCaches) {
    try {
      paddle = (await Promise.all(Object.keys(PADDLE_FILES).map((f) => caches.match(paddleUrl(f))))).every(Boolean);
    } catch {
      paddle = false;
    }
  }
  const canKeep = hasCaches && typeof indexedDB !== "undefined" && !!navigator.serviceWorker?.controller;
  return { packs, paddle, canKeep };
}

// A file's bytes, reporting each chunk's size as it arrives.
async function download(url: string, onBytes: (n: number) => void, signal?: AbortSignal) {
  const res = await fetch(url, { signal });
  if (!res.ok || !res.body) throw new Error(`${url}: ${res.status}`);
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let length = 0;
  for (;;) {
    const { done: end, value } = await reader.read();
    if (end) break;
    chunks.push(value);
    length += value.length;
    onBytes(value.length);
  }
  const bytes = new Uint8Array(length);
  let at = 0;
  for (const c of chunks) {
    bytes.set(c, at);
    at += c.length;
  }
  return { bytes, type: res.headers.get("content-type") ?? "application/octet-stream" };
}

// Keeps what OCR in `langs` needs on this device, so it runs offline: with
// `accurate`, high accuracy's files; otherwise each language's model. Then the
// engine is started once, as a run would, so the service worker keeps its own
// code too (and a model that can't be read is dropped, as tesseract.js does).
// `progress` counts bytes, out of the total still to download.
export async function keepOcr(langs: string[], accurate: boolean, progress: (done: number, total: number) => void, signal?: AbortSignal) {
  const kept = await keptOcr();
  let got = 0;
  if (accurate) {
    const cache = await caches.open(SW_CACHE);
    const missing = [];
    for (const name of Object.keys(PADDLE_FILES)) if (!(await caches.match(paddleUrl(name)))) missing.push(name);
    const total = missing.reduce((s, n) => s + PADDLE_FILES[n], 0);
    progress(0, total);
    for (const name of missing) {
      const { bytes, type } = await download(paddleUrl(name), (n) => progress((got += n), total), signal);
      await cache.put(paddleUrl(name), new Response(bytes as BlobPart, { headers: { "content-type": type } }));
    }
    // A blank page, read once: loads the worker and ONNX Runtime's code. The
    // files are kept either way, so a failure here doesn't undo that.
    const { paddlePage } = await import("./pdf/paddle");
    await paddlePage({ w: 64, h: 64, data: new Uint8Array(64 * 64).fill(255) }, signal).catch(() => {});
    return;
  }
  const missing = langs.filter((l) => !kept.packs.has(l));
  const total = missing.reduce((s, l) => s + packBytes(l), 0);
  progress(0, total);
  for (const code of missing) {
    // Kept gzipped: tesseract.js unpacks data from its cache as it does a download.
    const { bytes } = await download(packUrl(code), (n) => progress((got += n), total), signal);
    const db = await keyval(true);
    if (!db) throw new Error("IndexedDB unavailable");
    try {
      const tx = db.transaction(KEYVAL.store, "readwrite");
      tx.objectStore(KEYVAL.store).put(bytes, packKey(code));
      await new Promise<void>((resolve, reject) => {
        tx.oncomplete = () => resolve();
        tx.onerror = tx.onabort = () => reject(tx.error);
      });
    } finally {
      db.close();
    }
  }
  signal?.throwIfAborted();
  const { engine } = await import("./pdf/ocr");
  const started = await engine.create(langs.join("+"), 1, signal);
  await started.stop();
}

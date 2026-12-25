// The open document kept on this device (IndexedDB), so closing the tab loses nothing: the doc as
// JSON and each bitmap it uses as a PNG. Written a moment after each change; read back whole.
// The PNGs are stored as bytes (ArrayBuffer), not Blobs: Safari's IndexedDB can fail to store or
// read back Blobs (private windows, WebKit test builds); bytes always work. Docs saved earlier
// with Blobs still open.
import { fromBlob, has, toBlob } from "./assets";
import { assetsOf, type Doc } from "./doc";

const DB = "allkit-shot", STORE = "docs", KEY = "current";
type Png = { type: string; bytes: ArrayBuffer };
export type Saved = { doc: Doc; name: string; at: number; assets: Record<string, Png | Blob> };

function db(): Promise<IDBDatabase> {
  return new Promise((ok, no) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE);
    r.onsuccess = () => ok(r.result);
    r.onerror = () => no(r.error);
  });
}
async function tx<T>(mode: IDBTransactionMode, f: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const d = await db();
  return new Promise<T>((ok, no) => {
    const t = d.transaction(STORE, mode), r = f(t.objectStore(STORE));
    t.oncomplete = () => { ok(r.result); d.close(); };
    t.onerror = () => { no(t.error); d.close(); };
  });
}

// PNGs already made, by asset id (assets never change, so each is encoded once).
const encoded = new Map<string, Png>();
// Saves run one after another, and one asked for while another runs saves only the newest doc:
// an older save finishing late must never overwrite a newer one.
let running: Promise<void> | null = null, next: { doc: Doc; name: string } | null = null;
export function save(doc: Doc, name: string): Promise<void> {
  next = { doc, name };
  if (!running) running = (async () => {
    try { while (next) { const n = next; next = null; await write(n.doc, n.name); } } finally { running = null; }
  })();
  return running;
}
// Whether a save is waiting or running (for the tests: reload only once it's written).
export const busy = () => !!running || !!next;
async function write(doc: Doc, name: string) {
  const ids = [...new Set(assetsOf(doc))];
  const assets: Record<string, Png> = {};
  for (const id of ids) {
    let b = encoded.get(id);
    if (!b) { const blob = await toBlob(id); b = { type: blob.type || "image/png", bytes: await blob.arrayBuffer() }; encoded.set(id, b); }
    assets[id] = b;
  }
  await tx("readwrite", (s) => s.put({ doc, name, at: Date.now(), assets } satisfies Saved, KEY));
}
export async function peek(): Promise<{ name: string; at: number; w: number; h: number } | null> {
  try {
    // An explicit close can queue a save just before the intake reads us.
    await running?.catch(() => {});
    const s = await tx<Saved | undefined>("readonly", (st) => st.get(KEY));
    return s ? { name: s.name, at: s.at, w: s.doc.w, h: s.doc.h } : null;
  } catch { return null; }
}
export async function load(): Promise<{ doc: Doc; name: string } | null> {
  await running?.catch(() => {});
  const s = await tx<Saved | undefined>("readonly", (st) => st.get(KEY));
  if (!s) return null;
  for (const [id, a] of Object.entries(s.assets)) {
    const png: Png = a instanceof Blob ? { type: a.type || "image/png", bytes: await a.arrayBuffer() } : a;
    if (!has(id)) await fromBlob(id, new Blob([png.bytes], { type: png.type }));
    encoded.set(id, png);
  }
  return { doc: s.doc, name: s.name };
}
export async function forget() { try { await tx("readwrite", (s) => s.delete(KEY)); } catch { /* nothing kept */ } }

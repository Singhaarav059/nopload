// Edits kept on this device while they're made (IndexedDB), keyed by the file's content, so a
// closed tab or a crash doesn't lose them: the same file opened again offers them back.
import type { Op } from "@/lib/pdf/edit/types";

const DB = "allkit-pdfedit";
const STORE = "edits";
export type Kept = { key: string; name: string; ops: Op[]; at: number; auto?: boolean };

function db(): Promise<IDBDatabase | null> {
  return new Promise((resolve) => {
    try {
      if (typeof indexedDB === "undefined") return resolve(null);
      const r = indexedDB.open(DB, 1);
      r.onupgradeneeded = () => r.result.createObjectStore(STORE, { keyPath: "key" });
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function tx<T>(mode: IDBTransactionMode, run: (s: IDBObjectStore) => IDBRequest<T>): Promise<T | undefined> {
  const d = await db();
  if (!d) return undefined;
  return new Promise((resolve) => {
    try {
      const t = d.transaction(STORE, mode);
      const r = run(t.objectStore(STORE));
      t.oncomplete = () => { resolve(r.result); d.close(); };
      t.onerror = t.onabort = () => { resolve(undefined); d.close(); };
    } catch {
      resolve(undefined);
    }
  });
}

// The file's identity: its size and a hash of its content.
export async function fileKey(bytes: Uint8Array): Promise<string> {
  const part = bytes.length > 8_000_000 ? new Uint8Array([...bytes.subarray(0, 4_000_000), ...bytes.subarray(bytes.length - 4_000_000)]) : bytes;
  const h = new Uint8Array(await crypto.subtle.digest("SHA-256", part.slice()));
  return `${bytes.length}:${[...h.slice(0, 12)].map((b) => b.toString(16).padStart(2, "0")).join("")}`;
}

// writes in the order they were asked for (a quick edit-then-undo must end with nothing kept)
let chain: Promise<unknown> = Promise.resolve();
const inOrder = <T,>(f: () => Promise<T>) => { const p = chain.then(f, f); chain = p.catch(() => {}); return p; };
export const keep = (k: Kept) => inOrder(() => tx("readwrite", (s) => s.put(k)));
export const kept = (key: string) => tx<Kept | undefined>("readonly", (s) => s.get(key) as IDBRequest<Kept | undefined>);
export const forget = (key: string) => inOrder(() => tx("readwrite", (s) => s.delete(key)));
// Records older than two weeks are dropped when the editor opens.
export async function tidy() {
  const all = (await tx<Kept[]>("readonly", (s) => s.getAll() as IDBRequest<Kept[]>)) ?? [];
  for (const k of all) if (Date.now() - k.at > 14 * 864e5) await forget(k.key);
}

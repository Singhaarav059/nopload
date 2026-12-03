// A ZIP built piece by piece: each file is read from its Blob in chunks and
// the archive grows as a list of Blobs, so no single array holds it all (a
// whole-archive array fails near 2 GB). Without ZIP64 an archive holds up to
// 4 GB and 65,535 files; past that it is refused before any work.
export type ZipEntry = { name: string; blob: Blob; level?: 0 | 1 | 6 | 9 };

export class ZipTooLargeError extends Error {}

const LIMIT = 0xffffffff - 64 * 1024 * 1024;

export async function zipBlob(entries: ZipEntry[], progress?: (done: number) => void): Promise<Blob> {
  const total = entries.reduce((a, e) => a + e.blob.size, 0);
  if (entries.length > 65535 || total > LIMIT) throw new ZipTooLargeError(`${entries.length} files, ${total} bytes`);
  const { Zip, ZipDeflate, ZipPassThrough } = await import("fflate");
  // Output so far: Blobs, with the newest pieces still as arrays until they add up to 32 MB.
  const parts: BlobPart[] = [];
  let pending: Uint8Array[] = [], pendingBytes = 0;
  const flush = () => { if (pending.length) { parts.push(new Blob(pending as BlobPart[])); pending = []; pendingBytes = 0; } };
  let fail: unknown = null, finished = false;
  const zip = new Zip((err, data, final) => {
    if (err) { fail = err; return; }
    pending.push(data);
    pendingBytes += data.length;
    if (pendingBytes >= 32 * 1024 * 1024) flush();
    if (final) finished = true;
  });
  const used = new Set<string>();
  let read = 0;
  for (const e of entries) {
    let name = e.name;
    for (let k = 2; used.has(name.toLowerCase()); k++) name = e.name.replace(/(\.[^./]+)?$/, `-${k}$1`);
    used.add(name.toLowerCase());
    const file = e.level ? new ZipDeflate(name, { level: e.level }) : new ZipPassThrough(name);
    zip.add(file);
    const reader = e.blob.stream().getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (fail) throw fail;
      if (done) break;
      file.push(value, false);
      read += value.length;
      progress?.(total ? read / total : 1);
    }
    file.push(new Uint8Array(0), true);
  }
  zip.end();
  if (fail) throw fail;
  if (!finished) throw new Error("zip did not finish");
  flush();
  return new Blob(parts, { type: "application/zip" });
}

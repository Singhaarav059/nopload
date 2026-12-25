import { crc32Update } from "./hash";

// Reading a ZIP without loading it: the central directory at the end lists
// the entries, and each entry is read from its own slice of the file. Stored
// entries are slices of the file itself; deflated ones are inflated in
// pieces. ZIP64 (archives and entries over 4 GB) is read too.
export type ZipItem = { name: string; method: number; flags: number; crc: number; csize: number; usize: number; offset: number };

export class ZipReadError extends Error {}

const u16 = (b: DataView, o: number) => b.getUint16(o, true);
const u32 = (b: DataView, o: number) => b.getUint32(o, true);
const u64 = (b: DataView, o: number) => Number(b.getBigUint64(o, true));
const view = async (file: Blob, from: number, len: number) => new DataView(await file.slice(from, from + len).arrayBuffer());

export async function zipEntries(file: Blob): Promise<ZipItem[]> {
  // The end record is in the last 22 bytes plus up to 64 KB of comment.
  const tailStart = Math.max(0, file.size - 65557);
  const tail = await view(file, tailStart, file.size - tailStart);
  let eocd = -1;
  for (let i = tail.byteLength - 22; i >= 0; i--) if (u32(tail, i) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new ZipReadError("not a ZIP (no end of central directory)");
  let count = u16(tail, eocd + 10), size = u32(tail, eocd + 12), start = u32(tail, eocd + 16);
  // ZIP64: a locator just before the end record points at the 64-bit one.
  if ((count === 0xffff || size === 0xffffffff || start === 0xffffffff) && eocd >= 20 && u32(tail, eocd - 20) === 0x07064b50) {
    const at = u64(tail, eocd - 12);
    const z = await view(file, at, 56);
    if (u32(z, 0) !== 0x06064b50) throw new ZipReadError("broken ZIP64 end record");
    count = u64(z, 32); size = u64(z, 40); start = u64(z, 48);
  }
  if (start + size > file.size) throw new ZipReadError("the central directory runs past the end of the file");
  const cd = await view(file, start, size);
  const names = new TextDecoder();
  const latin = new TextDecoder("latin1");
  const out: ZipItem[] = [];
  let p = 0;
  for (let n = 0; n < count; n++) {
    if (p + 46 > cd.byteLength || u32(cd, p) !== 0x02014b50) throw new ZipReadError("broken central directory");
    const flags = u16(cd, p + 8), method = u16(cd, p + 10), crc = u32(cd, p + 16);
    let csize = u32(cd, p + 20), usize = u32(cd, p + 24), offset = u32(cd, p + 42);
    const nl = u16(cd, p + 28), el = u16(cd, p + 30), cl = u16(cd, p + 32);
    if (p + 46 + nl + el + cl > cd.byteLength) throw new ZipReadError("broken central directory");
    const raw = new Uint8Array(cd.buffer, cd.byteOffset + p + 46, nl);
    // Bit 11: the name is UTF-8; otherwise it's in the old DOS code page, read as Latin-1.
    const name = (flags & 0x800 ? names : latin).decode(raw);
    for (let e = p + 46 + nl; e + 4 <= p + 46 + nl + el;) {
      const id = u16(cd, e), len = u16(cd, e + 2);
      if (id === 0x0001) {
        let q = e + 4;
        if (usize === 0xffffffff) { usize = u64(cd, q); q += 8; }
        if (csize === 0xffffffff) { csize = u64(cd, q); q += 8; }
        if (offset === 0xffffffff) offset = u64(cd, q);
      }
      e += 4 + len;
    }
    out.push({ name, method, flags, crc, csize, usize, offset });
    p += 46 + nl + el + cl;
  }
  // A signed archive can end its central directory with a digital signature
  // record. Anything else left over means the declared entry count or size
  // disagrees with the directory; never silently return just some files.
  if (p !== cd.byteLength && !(p + 6 <= cd.byteLength &&
    u32(cd, p) === 0x05054b50 && p + 6 + u16(cd, p + 4) === cd.byteLength)) {
    throw new ZipReadError("broken central directory");
  }
  return out;
}

// One entry's contents as a Blob. Throws ZipReadError for encrypted entries and
// for methods other than stored (0) and deflate (8).
export async function zipEntryBlob(file: Blob, it: ZipItem, onBytes?: (n: number) => void, signal?: AbortSignal): Promise<Blob> {
  signal?.throwIfAborted();
  if (it.flags & 1) throw new ZipReadError("encrypted");
  const head = await view(file, it.offset, 30);
  signal?.throwIfAborted();
  if (u32(head, 0) !== 0x04034b50) throw new ZipReadError(`broken local header for ${it.name}`);
  const start = it.offset + 30 + u16(head, 26) + u16(head, 28);
  const data = file.slice(start, start + it.csize);
  if (data.size !== it.csize) throw new ZipReadError(`packed size mismatch for ${it.name}`);
  // Verify the central directory's CRC and size before returning any contents.
  // Stored files remain slices: read only one chunk at a time to check the CRC.
  // Deflate checks during inflation, with no additional full-file read.
  const SLICE = 8 * 1024 * 1024;
  let crc = 0xffffffff, unpacked = 0;
  const count = (chunk: Uint8Array) => {
    unpacked += chunk.length;
    if (unpacked > it.usize) throw new ZipReadError(`unpacked size mismatch for ${it.name}`);
    crc = crc32Update(crc, chunk);
  };
  const verify = () => {
    signal?.throwIfAborted();
    if (unpacked !== it.usize) throw new ZipReadError(`unpacked size mismatch for ${it.name}`);
    if (((crc ^ 0xffffffff) >>> 0) !== it.crc) throw new ZipReadError(`CRC-32 mismatch for ${it.name}`);
  };
  if (it.method === 0) {
    if (it.csize !== it.usize) throw new ZipReadError(`unpacked size mismatch for ${it.name}`);
    for (let at = 0; at < it.csize; at += SLICE) {
      signal?.throwIfAborted();
      const piece = new Uint8Array(await data.slice(at, at + SLICE).arrayBuffer());
      signal?.throwIfAborted();
      count(piece);
      onBytes?.(piece.length);
    }
    if (!it.csize) onBytes?.(0);
    verify();
    return data;
  }
  if (it.method !== 8) throw new ZipReadError(`method ${it.method}`);
  const { Inflate } = await import("fflate");
  const parts: BlobPart[] = [];
  let pending: Uint8Array[] = [], bytes = 0;
  const inf = new Inflate((chunk) => {
    signal?.throwIfAborted();
    count(chunk);
    pending.push(chunk);
    bytes += chunk.length;
    if (bytes >= 32 * 1024 * 1024) { parts.push(new Blob(pending as BlobPart[])); pending = []; bytes = 0; }
  });
  for (let at = 0; at < it.csize; at += SLICE) {
    signal?.throwIfAborted();
    const piece = new Uint8Array(await data.slice(at, at + SLICE).arrayBuffer());
    signal?.throwIfAborted();
    inf.push(piece, at + SLICE >= it.csize);
    onBytes?.(piece.length);
  }
  if (!it.csize) inf.push(new Uint8Array(0), true);
  verify();
  if (pending.length) parts.push(new Blob(pending as BlobPart[]));
  return new Blob(parts);
}

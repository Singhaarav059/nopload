// The streaming ZIP behind "Download all" and Create ZIP: what goes in comes
// out of a standard unzip, names stay unique, and an archive past what a ZIP
// without ZIP64 holds is refused before any work.
//
//   node tests/zipstream.mjs
import { unzipSync, zipSync } from "fflate";
import { loadLib, check, eq } from "./lib/load.mjs";

const { zipBlob, ZipTooLargeError } = await loadLib("zipstream");
const { zipEntries, zipEntryBlob, ZipReadError } = await loadLib("kit/lib/zipread");
const results = { failed: 0 };
const test = check(results);

await test("files come back out unchanged, stored or deflated", async () => {
  const big = new Uint8Array(3 * 1024 * 1024 + 17).map((_, i) => (i * 31) & 0xff);
  const text = new TextEncoder().encode("hello ".repeat(10000));
  let last = 0;
  const zip = await zipBlob([
    { name: "big.bin", blob: new Blob([big]) },
    { name: "notes.txt", blob: new Blob([text]), level: 6 },
    { name: "dir/a.pdf", blob: new Blob(["%PDF-1.7"]) },
  ], (p) => (last = p));
  eq(last, 1, "progress reaches 1");
  const out = unzipSync(new Uint8Array(await zip.arrayBuffer()));
  eq(Object.keys(out).join(","), "big.bin,notes.txt,dir/a.pdf", "names and folders");
  eq(Buffer.compare(Buffer.from(out["big.bin"]), Buffer.from(big)), 0, "stored bytes");
  eq(Buffer.compare(Buffer.from(out["notes.txt"]), Buffer.from(text)), 0, "deflated bytes");
  eq(zip.size < big.length + text.length, true, "the text was deflated");
});

await test("names that clash get -2, -3", async () => {
  const zip = await zipBlob([{ name: "a.pdf", blob: new Blob(["1"]) }, { name: "A.pdf", blob: new Blob(["2"]) }, { name: "a.pdf", blob: new Blob(["3"]) }]);
  eq(Object.keys(unzipSync(new Uint8Array(await zip.arrayBuffer()))).join(","), "a.pdf,A-2.pdf,a-3.pdf", "unique names");
});

await test("more than a ZIP without ZIP64 holds is refused at once", async () => {
  const huge = { size: 5 * 1024 ** 3, stream: () => { throw new Error("read"); } };
  let err;
  await zipBlob([{ name: "x", blob: huge }]).catch((e) => (err = e));
  eq(err instanceof ZipTooLargeError, true, "too large");
  err = undefined;
  await zipBlob(Array.from({ length: 65536 }, (_, i) => ({ name: `${i}`, blob: new Blob([]) }))).catch((e) => (err = e));
  eq(err instanceof ZipTooLargeError, true, "too many");
});

await test("the reader lists and opens entries from their own slices", async () => {
  const big = new Uint8Array(9 * 1024 * 1024).map((_, i) => (i * 7) & 0x3f);
  const zip = new Blob([zipSync({ "a/big.bin": [big, { level: 6 }], "raw.pdf": [new TextEncoder().encode("%PDF-1.7 raw"), { level: 0 }], "café.txt": [new TextEncoder().encode("é"), { level: 6 }] }, { comment: "x".repeat(1000) })]);
  const list = await zipEntries(zip);
  eq(list.map((e) => `${e.name}:${e.method}:${e.usize}`).join(","), `a/big.bin:8:${big.length},raw.pdf:0:12,café.txt:8:2`, "entries");
  let seen = 0;
  const out = await zipEntryBlob(zip, list[0], (n) => (seen += n));
  eq(Buffer.compare(Buffer.from(await out.arrayBuffer()), Buffer.from(big)), 0, "inflated in pieces");
  eq(seen, list[0].csize, "progress counts the packed bytes");
  eq(await (await zipEntryBlob(zip, list[1])).text(), "%PDF-1.7 raw", "stored entry is a slice");
  // Our own streamed ZIPs (data after each header, sizes in a descriptor) read the same way.
  const ours = await zipBlob([{ name: "n.txt", blob: new Blob(["hello ".repeat(500)]), level: 6 }]);
  const [n] = await zipEntries(ours);
  eq((await (await zipEntryBlob(ours, n)).text()).length, 3000, "streamed archive");
  let err;
  await zipEntries(new Blob(["not a zip at all"])).catch((e) => (err = e));
  eq(err instanceof ZipReadError, true, "not a ZIP");
});

await test("ZIP64 records are read (sizes and offsets in the 64-bit fields)", async () => {
  // One stored entry, every 32-bit field set to "see ZIP64", as a >4 GB archive has them.
  const name = new TextEncoder().encode("x.txt"), data = new TextEncoder().encode("zip64 body");
  const local = Buffer.alloc(30 + name.length); local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(45, 4); local.writeUInt16LE(name.length, 26); name.forEach((c, i) => (local[30 + i] = c));
  local.writeUInt32LE(data.length, 18); local.writeUInt32LE(data.length, 22);
  const extra = Buffer.alloc(28); extra.writeUInt16LE(1, 0); extra.writeUInt16LE(24, 2); extra.writeBigUInt64LE(BigInt(data.length), 4); extra.writeBigUInt64LE(BigInt(data.length), 12); extra.writeBigUInt64LE(0n, 20);
  const cen = Buffer.alloc(46 + name.length); cen.writeUInt32LE(0x02014b50, 0); cen.writeUInt16LE(45, 4); cen.writeUInt16LE(45, 6);
  cen.writeUInt32LE(0xffffffff, 20); cen.writeUInt32LE(0xffffffff, 24); cen.writeUInt16LE(name.length, 28); cen.writeUInt16LE(extra.length, 30); cen.writeUInt32LE(0xffffffff, 42); name.forEach((c, i) => (cen[46 + i] = c));
  const cdStart = local.length + data.length, cdSize = cen.length + extra.length;
  const z64 = Buffer.alloc(56); z64.writeUInt32LE(0x06064b50, 0); z64.writeBigUInt64LE(44n, 4); z64.writeBigUInt64LE(1n, 24); z64.writeBigUInt64LE(1n, 32); z64.writeBigUInt64LE(BigInt(cdSize), 40); z64.writeBigUInt64LE(BigInt(cdStart), 48);
  const loc = Buffer.alloc(20); loc.writeUInt32LE(0x07064b50, 0); loc.writeBigUInt64LE(BigInt(cdStart + cdSize), 8); loc.writeUInt32LE(1, 16);
  const end = Buffer.alloc(22); end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(0xffff, 8); end.writeUInt16LE(0xffff, 10); end.writeUInt32LE(0xffffffff, 12); end.writeUInt32LE(0xffffffff, 16);
  const zip = new Blob([local, data, cen, extra, z64, loc, end]);
  const [e] = await zipEntries(zip);
  eq(`${e.name}:${e.csize}:${e.usize}:${e.offset}`, `x.txt:${data.length}:${data.length}:0`, "64-bit fields");
  eq(await (await zipEntryBlob(zip, e)).text(), "zip64 body", "contents");
});

console.log(results.failed ? `\n${results.failed} failed` : "\nall passed");
process.exit(results.failed ? 1 : 0);

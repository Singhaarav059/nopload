// The streaming ZIP behind "Download all" and Create ZIP: what goes in comes
// out of a standard unzip, names stay unique, and an archive past what a ZIP
// without ZIP64 holds is refused before any work.
//
//   node tests/zipstream.mjs
import { unzipSync } from "fflate";
import { loadLib, check, eq } from "./lib/load.mjs";

const { zipBlob, ZipTooLargeError } = await loadLib("zipstream");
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

console.log(results.failed ? `\n${results.failed} failed` : "\nall passed");
process.exit(results.failed ? 1 : 0);

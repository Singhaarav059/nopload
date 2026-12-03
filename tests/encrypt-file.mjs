// Encrypt File / Decrypt File: the segmented NOPLOAD2 format round-trips any
// size, files from the old whole-file NOPLOAD1 format still open, and a wrong
// password, a cut-off file or swapped segments are refused.
//
//   node tests/encrypt-file.mjs
import { loadLib, check, eq } from "./lib/load.mjs";

const { encrypt, encryptFile, decryptFile } = await loadLib("kit/security");
const results = { failed: 0 };
const test = check(results);
const SEG = 1024 * 1024;
const bytesOf = async (b) => new Uint8Array(await b.arrayBuffer());
const refused = async (p) => { try { await p; return ""; } catch (e) { return e.message; } };

await test("round trip at segment edges, including an empty file", async () => {
  for (const n of [0, 1, SEG - 1, SEG, SEG + 1, 3 * SEG + 5]) {
    const plain = new Uint8Array(n).map((_, i) => (i * 13 + 7) & 0xff);
    const sealed = await encryptFile(new Blob([plain]), "pw");
    eq(sealed.size, 36 + Math.max(1, Math.ceil(n / SEG)) * 16 + n, `${n} bytes: sealed size`);
    eq(Buffer.compare(Buffer.from(await bytesOf(await decryptFile(sealed, "pw"))), Buffer.from(plain)), 0, `${n} bytes: same out`);
  }
});

await test("a NOPLOAD1 file from before still opens", async () => {
  const old = await encrypt(new TextEncoder().encode("from last year"), "pw");
  eq(await (await decryptFile(new Blob([old]), "pw")).text(), "from last year", "old format");
});

await test("wrong password, cut-off and swapped segments are refused", async () => {
  const plain = new Uint8Array(2 * SEG + 10).fill(3);
  const sealed = await bytesOf(await encryptFile(new Blob([plain]), "pw"));
  eq(/Wrong password/.test(await refused(decryptFile(new Blob([sealed]), "nope"))), true, "wrong password");
  // Cut at a segment boundary: the new last segment wasn't sealed as the last.
  const cut = sealed.subarray(0, 36 + 2 * (SEG + 16));
  eq(/cut short/.test(await refused(decryptFile(new Blob([cut]), "pw"))), true, "cut off");
  const a = sealed.subarray(36, 36 + SEG + 16), b = sealed.subarray(36 + SEG + 16, 36 + 2 * (SEG + 16));
  const swapped = new Blob([sealed.subarray(0, 36), b, a, sealed.subarray(36 + 2 * (SEG + 16))]);
  eq(await refused(decryptFile(swapped, "pw")) !== "", true, "swapped");
  eq(/wasn't encrypted/.test(await refused(decryptFile(new Blob(["hello"]), "pw"))), true, "not ours");
});

console.log(results.failed ? `\n${results.failed} failed` : "\nall passed");
process.exit(results.failed ? 1 : 0);

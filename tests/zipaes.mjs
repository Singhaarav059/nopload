// Password ZIPs: AES-256 (WinZip AE-1) and ZipCrypto. The cipher is checked
// against Node's own AES, and whole archives are opened by tools that are not
// ours: libarchive's bsdtar (AES) and Info-ZIP unzip (ZipCrypto), when present.
//
//   node tests/zipaes.mjs
import { createCipheriv, pbkdf2Sync } from "node:crypto";
import { execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadLib, check, eq } from "./lib/load.mjs";

const { aesCtrZip, zipEncrypted, aesDerive } = await loadLib("kit/lib/zipaes");
const results = { failed: 0 };
const test = check(results);
const have = (cmd, args) => { try { execFileSync(cmd, args, { stdio: "ignore" }); return true; } catch { return false; } };

await test("AES-256 keystream equals Node's AES-ECB on little-endian counters", () => {
  const key = Buffer.from(Array.from({ length: 32 }, (_, i) => i * 7 + 1));
  const data = Buffer.from(Array.from({ length: 5000 }, (_, i) => (i * 13) & 255));
  const ecb = createCipheriv("aes-256-ecb", key, null); ecb.setAutoPadding(false);
  const ctrs = Buffer.alloc(16 * 313);
  for (let b = 0; b < 313; b++) ctrs.writeUInt32LE(b + 1, b * 16);
  const ks = ecb.update(ctrs);
  const want = Buffer.from(data.map((x, i) => x ^ ks[i]));
  eq(Buffer.compare(Buffer.from(aesCtrZip(new Uint8Array(key), new Uint8Array(data))), want), 0, "ciphertext");
});

await test("PBKDF2 matches Node", async () => {
  const salt = new Uint8Array(16).fill(9), k = await aesDerive("pässword", salt);
  const want = pbkdf2Sync("pässword", Buffer.from(salt), 1000, 66, "sha1");
  eq(Buffer.compare(Buffer.from([...k.enc, ...k.mac, ...k.pv]), want), 0, "derived key");
});

const dir = mkdtempSync(join(tmpdir(), "zipaes-"));
const bin = new Uint8Array(70000).map((_, i) => (i * 31) & 255);
const files = [
  { name: "a.txt", blob: new Blob(["hello hello hello ".repeat(500)]), level: 6 },
  { name: "dir/b.bin", blob: new Blob([bin]), level: 0 },
  { name: "tiny.txt", blob: new Blob(["x"]), level: 6 },
  { name: "empty.txt", blob: new Blob([]), level: 6 },
];

await test("an AES ZIP opens in libarchive with the right password only", async () => {
  if (!have("bsdtar", ["--version"])) return console.log("  (bsdtar missing, skipped)");
  const z = join(dir, "aes.zip");
  writeFileSync(z, Buffer.from(await (await zipEncrypted(files, "pässword", "aes")).arrayBuffer()));
  const out = join(dir, "aes-out"); mkdirSync(out);
  execFileSync("bsdtar", ["-xf", z, "--passphrase", "pässword", "-C", out]);
  eq(readFileSync(join(out, "a.txt"), "utf8"), "hello hello hello ".repeat(500), "text");
  eq(Buffer.compare(readFileSync(join(out, "dir/b.bin")), Buffer.from(bin)), 0, "binary");
  eq(readFileSync(join(out, "tiny.txt"), "utf8"), "x", "one byte");
  const bad = join(dir, "bad"); mkdirSync(bad);
  let refused = false;
  try { execFileSync("bsdtar", ["-xf", z, "--passphrase", "wrong", "-C", bad], { stdio: "ignore" }); } catch { refused = true; }
  eq(refused, true, "wrong password is refused");
});

await test("a ZipCrypto ZIP opens in Info-ZIP unzip", async () => {
  if (!have("unzip", ["-v"])) return console.log("  (unzip missing, skipped)");
  const z = join(dir, "zc.zip");
  writeFileSync(z, Buffer.from(await (await zipEncrypted(files, "secret", "zipcrypto")).arrayBuffer()));
  eq(execFileSync("unzip", ["-p", "-P", "secret", z, "a.txt"]).toString(), "hello hello hello ".repeat(500), "text");
  execFileSync("unzip", ["-tqq", "-P", "secret", z]);
});

console.log(results.failed ? `${results.failed} failed` : "all passed");
process.exit(results.failed ? 1 : 0);

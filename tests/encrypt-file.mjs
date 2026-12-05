// Encrypt File / Decrypt File: the segmented NOPLOAD2 format round-trips any
// size, files from the old whole-file NOPLOAD1 format still open, and a wrong
// password, a cut-off file or swapped segments are refused.
//
//   node tests/encrypt-file.mjs
import vm from "node:vm";
import { loadLib, check, eq } from "./lib/load.mjs";

const { encrypt, encryptFile, decryptFile, selfOpeningPage, openSelfOpening, SECURITY_TOOLS } = await loadLib("kit/security");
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

await test("Encrypt File names its output .allkit; Decrypt File opens .allkit and old .nopload names", async () => {
  const enc = SECURITY_TOOLS.find((t) => t.slug === "encrypt-file");
  const dec = SECURITY_TOOLS.find((t) => t.slug === "decrypt-file");
  const progress = () => {};
  const out = await enc.run({ files: [new File(["hello"], "a.txt")], o: { pass: "pw", as: "allkit" }, progress });
  eq(out.files[0].name, "a.txt.allkit", "encrypted name");
  eq(dec.accept, ".allkit,.nopload,.html,.htm", "accepted extensions");
  for (const name of ["a.txt.allkit", "a.txt.nopload"]) {
    const back = await dec.run({ files: [new File([out.files[0].blob], name)], o: { pass: "pw" }, progress });
    eq(back.files[0].name, "a.txt", `${name}: name restored`);
    eq(await back.files[0].blob.text(), "hello", `${name}: content`);
  }
});

await test("Encrypt Text's block form says ALLKIT; old NOPLOAD blocks still decrypt", async () => {
  const enc = SECURITY_TOOLS.find((t) => t.slug === "encrypt-text");
  const dec = SECURITY_TOOLS.find((t) => t.slug === "decrypt-text");
  const r = await enc.run({ text: "secret note", o: { pass: "pw", pass2: "", as: "block" } });
  const block = r.parts[0].text;
  eq(block.startsWith("-----BEGIN ALLKIT MESSAGE-----") && block.endsWith("-----END ALLKIT MESSAGE-----"), true, "armour");
  const plain = (x) => JSON.stringify(x).includes("secret note");
  eq(plain(await dec.run({ text: block, o: { pass: "pw" } })), true, "new block");
  eq(plain(await dec.run({ text: block.replace(/ALLKIT/g, "NOPLOAD"), o: { pass: "pw" } })), true, "old block");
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

// The self-opening page: its own inline script (the one the recipient's browser
// runs) is run here in a bare context with only what a browser gives it.
const pageScript = (html) => html.match(/<script>([\s\S]*?)<\/script>/)[1];
const dataOf = (html) => html.match(/<script type="application\/x-allkit" id="allkit-data">([\s\S]*?)<\/script>/)[1];
function openInPage(html, pass, data = dataOf(html)) {
  const els = { "allkit-data": { textContent: data } };
  const ctx = { document: { getElementById: (id) => els[id] ?? null }, crypto: globalThis.crypto, atob, TextEncoder, TextDecoder, Blob, URL, Uint8Array, DataView, JSON, Math, Error, Promise };
  ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext(pageScript(html), ctx);
  return ctx.allkitUnlock(pass);
}

await test("self-opening page: its own script opens it, any size, name and type sealed inside", async () => {
  for (const n of [0, 5, SEG, 2 * SEG + 7]) {
    const plain = new Uint8Array(n).map((_, i) => (i * 31 + 3) & 0xff);
    const html = await (await selfOpeningPage(new Blob([plain], { type: "image/png" }), "holiday photo.png", "pässwörd")).text();
    const r = await openInPage(html, "pässwörd");
    eq(r.name, "holiday photo.png", `${n} bytes: name`);
    eq(r.type, "image/png", `${n} bytes: type`);
    eq(Buffer.compare(Buffer.from(await bytesOf(r.blob)), Buffer.from(plain)), 0, `${n} bytes: same out`);
    eq(html.includes("holiday photo"), false, `${n} bytes: the name doesn't show unless asked`);
  }
});

await test("self-opening page: wrong password and a changed segment are refused in the page", async () => {
  const html = await (await selfOpeningPage(new Blob([new Uint8Array(SEG + 9).fill(7)]), "a.bin", "pw")).text();
  eq(await refused(openInPage(html, "PW")), "wrong", "wrong password");
  const lines = dataOf(html).trim().split(/\s+/);
  const seg = Buffer.from(lines[2], "base64"); seg[10] ^= 1; lines[2] = seg.toString("base64");
  eq(await refused(openInPage(html, "pw", lines.join("\n"))), "changed", "flipped bit");
  eq(await refused(openInPage(html, "pw", [lines[0], lines[1], lines[3], lines[2]].join("\n"))), "changed", "swapped segments");
  eq(await refused(openInPage(html, "pw", lines.slice(0, 3).join("\n"))), "changed", "cut short");
});

await test("self-opening page: the name and hint show only when chosen; nothing loads from outside", async () => {
  const html = await (await selfOpeningPage(new Blob(["x"]), "Q3 <report>.pdf", "pw", { showName: true, hint: "the dog & the year" })).text();
  eq(html.includes("Q3 &lt;report&gt;.pdf is locked"), true, "name shown, escaped");
  eq(html.includes("Hint: the dog &amp; the year"), true, "hint shown, escaped");
  const markup = html.slice(0, html.indexOf('<script type="application/x-allkit"'));
  eq(/<(link|iframe|img|script)\b|\s(src|href|action)\s*=/i.test(markup), false, "no outside resource in the markup");
  eq(/https?:\/\/|fetch\(|XMLHttpRequest|import\(|sendBeacon|WebSocket/.test(pageScript(html) + markup), false, "the script reaches nowhere");
  eq(/^<!doctype html>/.test(html), true, "a page");
});

await test("Encrypt File makes a page by default; Decrypt File opens the page back to its name", async () => {
  const enc = SECURITY_TOOLS.find((t) => t.slug === "encrypt-file");
  const dec = SECURITY_TOOLS.find((t) => t.slug === "decrypt-file");
  const progress = () => {};
  eq(enc.opts.find((o) => o.key === "as").default, "page", "default");
  const out = await enc.run({ files: [new File(["top secret"], "plan.txt", { type: "text/plain" })], o: { pass: "pw", as: "page", hint: "", showName: false }, progress });
  eq(out.files[0].name, "plan (locked).html", "page name");
  const back = await dec.run({ files: [new File([out.files[0].blob], "plan (locked).html")], o: { pass: "pw" }, progress });
  eq(back.files[0].name, "plan.txt", "name restored");
  eq(await back.files[0].blob.text(), "top secret", "content");
  eq(/Wrong password/.test(await refused(openSelfOpening(out.files[0].blob, "nope"))), true, "wrong password in AllKit");
  eq(/wasn't made by AllKit/.test(await refused(openSelfOpening(new Blob(["<html></html>"]), "pw"))), true, "other page");
});

console.log(results.failed ? `\n${results.failed} failed` : "\nall passed");
process.exit(results.failed ? 1 : 0);

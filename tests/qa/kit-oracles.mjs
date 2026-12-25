// Known answers for kit tools, checked by kit-direct.mjs. Each entry runs the
// tool with `spec` (text, text2, o: options, files: fixture names) and passes
// what came back (described by tests/qa/lib/inpage.ts) to `expect`, which
// returns true or a message. Values were worked out independently (by hand,
// Node's crypto, or the standard each tool implements), not copied from the
// tool's own output.
import { createHash, createHmac, generateKeyPairSync, sign as nodeSign, constants } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { FX } from "./fixtures.mjs";

// All visible text of an output, flattened.
export const flat = (o) => {
  if (!o) return "";
  switch (o.kind) {
    case "text": return o.text;
    case "stats": return o.stats.map(([k, v]) => `${k}: ${v}`).join("\n") + (o.note ? "\n" + o.note : "");
    case "table": return [o.head.join(" | "), ...o.sample.map((r) => r.join(" | "))].join("\n");
    case "html": case "css": case "svg": return o.text ?? o.css ?? "";
    case "parts": return o.parts.map(flat).join("\n");
    case "error": return "ERROR: " + o.error;
    case "swatches": return o.swatches.join(" ");
    case "files": return o.files.map((f) => `${f.name} ${f.head ?? ""} ${f.exif ? `exif: ${f.exif}` : ""} ${f.last ? `${f.w}×${f.h} last ${f.last}` : ""}`).join("\n") + (o.note ? "\n" + o.note : "");
    case "pdf": return (o.pdfText ?? "") + (o.note ? "\n" + o.note : "");
    default: return o.note ?? "";
  }
};
const find = (o, kind) => (!o ? null : o.kind === kind ? o : o.kind === "parts" ? o.parts.map((p) => find(p, kind)).find(Boolean) : null);
const norm = (s) => s.replace(/\s+/g, " ");
// Passes when every needle (string or RegExp) is in the output's text.
const has = (...needles) => (o) => {
  const t = norm(flat(o));
  const miss = needles.filter((n) => (n instanceof RegExp ? !n.test(t) : !t.includes(n)));
  return miss.length ? `missing ${miss.map(String).join(", ")} in: ${t.slice(0, 220)}` : true;
};
const lacks = (...needles) => (o) => {
  const t = norm(flat(o));
  const hit = needles.filter((n) => (n instanceof RegExp ? n.test(t) : t.includes(n)));
  return hit.length ? `unexpected ${hit.map(String).join(", ")} in: ${t.slice(0, 220)}` : true;
};
const all = (...fs) => (o, r) => { for (const f of fs) { const v = f(o, r); if (v !== true) return v; } return true; };
const img = (test, label) => (o) => { const i = find(o, "image"); if (!i) return `no image (${o?.kind})`; return test(i) ? true : `${label}: got ${JSON.stringify({ w: i.w, h: i.h, type: i.type, size: i.size })}`; };
const aud = (test, label) => (o) => { const a = find(o, "audio"); if (!a) return `no audio (${o?.kind} ${o?.error ?? ""})`; return test(a) ? true : `${label}: got ${JSON.stringify(a)}`; };
const pdf = (pages) => (o) => { const p = find(o, "pdf"); if (!p) return `no pdf (${o?.kind} ${o?.error ?? ""})`; return p.pages === pages ? true : `expected ${pages} pages, got ${p.pages}`; };
// A PDF text item (matching `re`) on page 1, as shown: upright and in the corner
// ("br", "tr"…), i.e. within the outer 30% each way.
const stamped = (re, corner) => (o) => {
  const p = find(o, "pdf"); if (!p?.pdfItems) return `no pdf (${o?.kind} ${o?.error ?? ""})`;
  const it = p.pdfItems.find((x) => x.page === 1 && re.test(x.str));
  if (!it) return `no text matching ${re} on page 1`;
  const okX = corner.endsWith("r") ? it.x > 0.7 : corner.endsWith("l") ? it.x < 0.3 : it.x > 0.3 && it.x < 0.7, okY = corner.startsWith("b") ? it.y > 0.7 : it.y < 0.3;
  return it.upright && okX && okY ? true : `"${it.str}" at (${it.x}, ${it.y}) of the shown ${p.pdfShown[0].join("×")} page, ${it.upright ? "upright" : "sideways"}; expected upright in the ${corner} corner`;
};
const fileOf = (n) => readFileSync(join(FX, n));
const totp = (secret, t, digits = 6, period = 30) => {
  const alpha = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  let bits = "";
  for (const c of secret.replace(/=+$/, "")) bits += alpha.indexOf(c).toString(2).padStart(5, "0");
  const key = Buffer.from(bits.match(/.{8}/g).map((b) => parseInt(b, 2)));
  const ctr = Buffer.alloc(8);
  ctr.writeBigUInt64BE(BigInt(Math.floor(t / 1000 / period)));
  const h = createHmac("sha1", key).update(ctr).digest();
  const off = h[h.length - 1] & 15;
  return String((h.readUInt32BE(off) & 0x7fffffff) % 10 ** digits).padStart(digits, "0");
};
const FOX = "The quick brown fox jumps over the lazy dog";
// Tokens signed here with Node's crypto, checked in the browser with WebCrypto.
const b64u = (b) => Buffer.from(b).toString("base64url");
function signed(alg, payload = { sub: "42", name: "Ada", exp: 4102444800 }, kid) {
  const bits = alg.slice(2);
  const kp = alg === "EdDSA" ? generateKeyPairSync("ed25519") : alg.startsWith("ES") ? generateKeyPairSync("ec", { namedCurve: { 256: "P-256", 384: "P-384", 512: "P-521" }[bits] }) : generateKeyPairSync("rsa", { modulusLength: 2048 });
  const head = b64u(JSON.stringify({ alg, typ: "JWT", ...(kid ? { kid } : {}) })), body = b64u(JSON.stringify(payload));
  const data = Buffer.from(`${head}.${body}`);
  const sig = alg === "EdDSA" ? nodeSign(null, data, kp.privateKey)
    : nodeSign(`sha${bits}`, data, alg.startsWith("ES") ? { key: kp.privateKey, dsaEncoding: "ieee-p1363" } : alg.startsWith("PS") ? { key: kp.privateKey, padding: constants.RSA_PKCS1_PSS_PADDING, saltLength: Number(bits) / 8 } : kp.privateKey);
  return { token: `${head}.${body}.${b64u(sig)}`, pem: kp.publicKey.export({ type: "spki", format: "pem" }), jwk: kp.publicKey.export({ format: "jwk" }) };
}
const JWS = Object.fromEntries(["RS256", "PS384", "ES256", "ES512", "EdDSA"].map((a) => [a, signed(a)]));
const KIDS = signed("RS256", undefined, "k2"), OTHER = signed("RS256");
const hsToken = (secret, payload = { sub: "1", exp: 4102444800 }) => { const h = b64u(JSON.stringify({ alg: "HS256", typ: "JWT" })), p = b64u(JSON.stringify(payload)); return `${h}.${p}.${b64u(createHmac("sha256", secret).update(`${h}.${p}`).digest())}`; };
const jwtChecks = [
  ...Object.entries(JWS).map(([a, t]) => ({ name: `${a} with its public key (PEM)`, spec: { text: t.token, o: { secret: t.pem } }, expect: has("Valid ✓", a) })),
  { name: "ES256 with its JWK", spec: { text: JWS.ES256.token, o: { secret: JSON.stringify(JWS.ES256.jwk) } }, expect: has("Valid ✓") },
  { name: "a JWKS picks the key by kid", spec: { text: KIDS.token, o: { secret: JSON.stringify({ keys: [{ ...OTHER.jwk, kid: "k1" }, { ...KIDS.jwk, kid: "k2" }] }) } }, expect: has("Valid ✓", "k2") },
  { name: "another key: does not match", spec: { text: JWS.RS256.token, o: { secret: OTHER.pem } }, expect: has("Does not match") },
  { name: "HS256 with a Base64 secret", spec: { text: hsToken(Buffer.from("s3cr3t-bytes")), o: { secret: Buffer.from("s3cr3t-bytes").toString("base64"), b64: true } }, expect: has("Valid ✓") },
  { name: "Bearer prefix; expired and no-expiry warnings", spec: { text: `Bearer ${hsToken("k", { sub: "1", iat: 1700000000, exp: 1700003600 })}`, o: { secret: "k" } }, expect: has("Valid ✓", "Expired", "Check the warnings") },
  { name: "alg none is flagged", spec: { text: `${b64u('{"alg":"none"}')}.${b64u('{"sub":"1"}')}.` }, expect: has("unsigned") },
];
const JWT = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIiwibmFtZSI6IkpvaG4gRG9lIiwiaWF0IjoxNTE2MjM5MDIyfQ.SflKxwRJSMeKKF2QT4fwpMeJf36POk6yJV_adQssw5c";

export const ORACLES = {
  // ---- encoders and hashes
  base64: [{ name: "UTF-8 + emoji", spec: { text: "héllo 😀" }, expect: has(Buffer.from("héllo 😀").toString("base64")) }],
  "base64-decode": [{ name: "UTF-8 + emoji", spec: { text: Buffer.from("héllo 😀").toString("base64") }, expect: has("héllo 😀") }],
  "url-encoder": [{ name: "component", spec: { text: "a b&c=d/é" }, expect: has(encodeURIComponent("a b&c=d/é")) }],
  "url-decoder": [{ spec: { text: "a%20b%C3%A9%2Fx" }, expect: has("a bé/x") }],
  "hash-generator": [{ name: "abc", spec: { text: "abc" }, expect: has(createHash("sha256").update("abc").digest("hex"), createHash("sha1").update("abc").digest("hex")) },
    { name: "UTF-8", spec: { text: "😀" }, expect: has(createHash("sha256").update("😀").digest("hex")) }],
  "hmac-generator": [{ name: "RFC fox vector", spec: { text: FOX, o: { key: "key" } }, expect: has(createHmac("sha256", "key").update(FOX).digest("hex")) },
    { name: "SHA-512 base64", spec: { text: FOX, o: { key: "key", alg: "SHA-512", out: "b64" } }, expect: has(createHmac("sha512", "key").update(FOX).digest("base64")) }],
  "html-entities": [{ spec: { text: `<a href="x">Tom & 'Jerry'</a>` }, expect: all(has("&lt;a", "&amp;"), lacks("<a href")) }],
  "html-decode": [{ spec: { text: "&lt;b&gt; &amp; &#x1F600; &eacute;" }, expect: has("<b> & 😀 é") }],
  "binary-converter": [{ spec: { text: "Hi" }, expect: has("01001000 01101001") }, { name: "decode", spec: { text: "01001000 01101001", o: { from: "binary", to: "text" } }, expect: has("Hi") }],
  "morse-code": [{ spec: { text: "SOS" }, expect: has("... --- ...") }, { name: "decode", spec: { text: "... --- ...", o: { dir: "dec" } }, expect: has(/\bSOS\b/i) }],
  rot13: [{ spec: { text: "Hello" }, expect: has("Uryyb") }, { name: "caesar 3", spec: { text: "abc xyz", o: { kind: "caesar", shift: 3 } }, expect: has("def abc") }],
  "base32-encoder": [{ name: "RFC 4648 vector", spec: { text: "foobar" }, expect: has("MZXW6YTBOI") }],
  "hex-encoder": [{ spec: { text: "Hi" }, expect: has(/48\s?69/i) }],
  "nato-alphabet": [{ spec: { text: "abc" }, expect: has(/Alfa|Alpha/, "Bravo", "Charlie") }],
  "text-encoding-converter": [{ name: "Windows-1252 to UTF-8", spec: { files: ["latin1.txt"] }, expect: has("café – 5 €") }, { name: "an image is refused", spec: { files: ["photo.png"] }, expect: has(/isn't a text file/) }],
  "base64-to-file": [{ name: "data URL back to text", spec: { text: "data:text/plain;base64,aGVsbG8=", o: { name: "a.txt" } }, expect: has("a.txt hello") }],
  "jwt-decoder": [{ spec: { text: JWT }, expect: has("John Doe", "HS256") }, ...jwtChecks],
  "jwt-inspect": jwtChecks,
  "luhn-checker": [{ name: "valid", spec: { text: "4111 1111 1111 1111" }, expect: all(has(/valid/i), lacks(/invalid|fails/i)) }, { name: "invalid", spec: { text: "4111 1111 1111 1112" }, expect: has(/invalid|not valid|fails|✗/i) }],
  "file-checksum": [{ name: "SHA-256 of a file", spec: { files: ["notes.txt"] }, expect: (o) => has(createHash("sha256").update(fileOf("notes.txt")).digest("hex"))(o) }],
  "file-hash": [{ name: "SHA-256 of a file", spec: { files: ["notes.txt"] }, expect: (o) => has(createHash("sha256").update(fileOf("notes.txt")).digest("hex"))(o) }],
  "totp-generator": [{ name: "RFC 6238 code now", spec: { o: { secret: "JBSWY3DPEHPK3PXP" } }, expect: (o) => { const t = flat(o); const now = Date.now(); return [now, now - 30000, now + 30000].some((x) => t.includes(totp("JBSWY3DPEHPK3PXP", x))) ? true : `no current code ${totp("JBSWY3DPEHPK3PXP", now)} in ${t.slice(0, 120)}`; } }],
  "password-generator": [{ name: "length 32, all classes", spec: { o: { len: 32 } }, expect: (o) => { const pw = flat(o).split(/\s+/).filter((x) => x.length >= 20); return pw.length && pw.every((p) => p.length === 32 && /\d/.test(p) && /[a-z]/.test(p) && /[A-Z]/.test(p)) ? true : `got ${pw.slice(0, 2)}`; } }],
  "pin-generator": [{ name: "6 digits", spec: { o: { len: 6 } }, expect: (o) => { const p = flat(o).match(/\b\d+\b/g) ?? []; return p.length && p.every((x) => x.length === 6) ? true : `got ${p.slice(0, 3)}`; } }],
  "uuid-generator": [{ name: "v4 ×10", spec: { o: { n: 10 } }, expect: (o) => { const u = flat(o).match(/[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}/g) ?? []; return new Set(u).size === 10 ? true : `${u.length} v4 UUIDs`; } },
    { name: "v7 ordered", spec: { o: { n: 5, v: "7" } }, expect: (o) => { const u = flat(o).match(/[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}/g) ?? []; return u.length === 5 && [...u].sort().join() === u.join() ? true : `got ${u.length} v7, ordered=${[...u].sort().join() === u.join()}`; } }],
  // ---- text
  "slug-generator": [{ spec: { text: "Ten Tips for Café Owners — 2026 Edition!" }, expect: has("ten-tips-for-cafe-owners-2026-edition") }],
  "title-case": [{ spec: { text: "the lord of the rings" }, expect: has("The Lord of the Rings") }],
  "camel-case": [{ spec: { text: "hello world foo" }, expect: has("helloWorldFoo") }],
  "snake-case": [{ spec: { text: "helloWorld Foo" }, expect: has("hello_world_foo") }],
  "kebab-case": [{ spec: { text: "Hello World" }, expect: has("hello-world") }],
  "strip-html-tags": [{ spec: { text: "<p>Hi <b>there</b></p><script>x()</script>" }, expect: all(has(/Hi\s+there/), lacks("<b>")) }],
  "remove-duplicate-lines": [{ spec: { text: "a\nb\na\nc" }, expect: (o) => (flat(o).trim().split("\n").join(",") === "a,b,c" ? true : `got ${JSON.stringify(flat(o))}`) }],
  "sort-lines": [{ spec: { text: "b\na\nc" }, expect: (o) => (flat(o).trim().split("\n").join(",") === "a,b,c" ? true : `got ${JSON.stringify(flat(o))}`) }],
  "extract-emails": [{ spec: { text: "mail a.b+c@ex.co.uk or x@y.io." }, expect: has("a.b+c@ex.co.uk", "x@y.io") }],
  "extract-urls": [{ spec: { text: "see https://ex.com/a?b=1 and http://x.org." }, expect: has("https://ex.com/a?b=1", "http://x.org") }],
  "extract-phone-numbers": [{ name: "US with area code in brackets (its own sample)", spec: { text: "Call +1 (555) 010-2030 today" }, expect: has("555") },
    { name: "Indian mobile", spec: { text: "ring +91 98765 43210 now" }, expect: has("98765") }],
  "word-counter": [{ spec: { text: "one two three, four." }, expect: has(/Words?:? 4\b/) }],
  "character-counter": [{ name: "graphemes", spec: { text: "a😀é" }, expect: has(/:? 3\b/) }],
  "reverse-text": [{ name: "keeps emoji intact", spec: { text: "ab👍🏽" }, expect: has("👍🏽ba") }],
  "fancy-to-plain-text": [{ spec: { text: "𝐇𝐞𝐥𝐥𝐨 𝓦𝓸𝓻𝓵𝓭" }, expect: has("Hello World") }],
  "line-counter": [{ spec: { text: "a\nb\nc" }, expect: has(/Lines?:? 3\b/i) }],
  // ---- data
  "csv-to-json": [{ name: "quoted comma", spec: { text: 'a,b\n1,"x,y"' }, expect: (o) => { try { const j = JSON.parse(flat(o)); return j[0]?.a === 1 && j[0]?.b === "x,y" ? true : `got ${flat(o)}`; } catch (e) { return e.message; } } },
    { name: "embedded newline + CRLF + BOM", spec: { text: '﻿a,b\r\n1,"line1\nline2"\r\n' }, expect: (o) => { try { const j = JSON.parse(flat(o)); return j.length === 1 && Object.keys(j[0])[0] === "a" && j[0].b === "line1\nline2" ? true : `got ${flat(o)}`; } catch (e) { return e.message; } } }],
  "json-to-csv": [{ spec: { text: '[{"a":1,"b":"x,y"},{"a":2,"b":"q\\"z"}]' }, expect: (o) => { const t = flat(o).replace(/\r/g, ""); return t.includes('a,b\n1,"x,y"\n2,"q""z"') ? true : `got ${JSON.stringify(t)}`; } }],
  "yaml-json": [{ spec: { text: "a: 1\nb:\n  - x\n  - 'y: z'\nc: true\n" }, expect: (o) => { try { const j = JSON.parse(flat(o)); return j.a === 1 && j.b[1] === "y: z" && j.c === true ? true : `got ${flat(o)}`; } catch (e) { return `not JSON: ${flat(o).slice(0, 80)}`; } } }],
  "json-to-yaml": [{ spec: { text: '{"a":"yes","b":"0123","c":null}' }, expect: has(/a: ["']yes["']/, /b: ["']0123["']/) }],
  "xml-to-json": [{ spec: { text: '<r><i id="1">x</i><i id="2">y</i></r>' }, expect: has('"x"', '"y"', /"(@_?|\$)?id"|"1"/) }],
  "json-path": [{ spec: { text: '{"a":{"b":[10,20]}}', o: { path: "$.a.b[1]" } }, expect: has("20") }],
  "json-minifier": [{ spec: { text: '{ "a" : [ 1, 2 ] }' }, expect: has('{"a":[1,2]}') }],
  "json-sort-keys": [{ spec: { text: '{"b":1,"a":2}' }, expect: (o) => (flat(o).indexOf('"a"') < flat(o).indexOf('"b"') ? true : flat(o)) }],
  "json-flatten": [{ spec: { text: '{"a":{"b":1,"c":[5]}}' }, expect: has('"a.b"') }],
  "tsv-to-csv": [{ spec: { text: "a\tb\n1\tx,y" }, expect: has('a,b', '1,"x,y"') }],
  "csv-transpose": [{ spec: { text: "a,b\n1,2" }, expect: (o) => (/a,1\s*\n\s*b,2/.test(flat(o)) || /a \| 1/.test(flat(o)) ? true : flat(o)) }],
  "statistics-calculator": [{ spec: { text: "2 4 4 4 5 5 7 9" }, expect: has(/Mean:? 5\b/, /Median:? 4\.5/, /\b2\.14\b|\b2\.138/, /\b2\b/) }],
  "standard-deviation": [{ spec: { text: "2 4 4 4 5 5 7 9" }, expect: has(/\b2\.14|\b2\.138/, /: 2\b/) }],
  "correlation-calculator": [{ spec: { text: "1,2\n2,4\n3,6\n4,8" }, expect: has(/\b1(\.0+)?\b/) }],
  "average-calculator": [{ spec: { text: "1 2 3 4" }, expect: has("2.5") }],
  "excel-to-csv": [{ spec: { files: ["people.xlsx"] }, expect: has("name,age", "Asha,31") }],
  "csv-merge-files": [{ spec: { files: ["data.csv", "data2.csv"] }, expect: has("Eve", "Asha") }],
  // ---- developer
  "timestamp-converter": [{ spec: { text: "1700000000" }, expect: has("2023-11-14T22:13:20") }],
  "subnet-calculator": [{ spec: { text: "192.168.1.10/24" }, expect: has("192.168.1.0", "192.168.1.255", "254") }],
  "ip-converter": [{ spec: { text: "192.168.1.1" }, expect: has(/3,?232,?235,?777/) }],
  "chmod-calculator": [{ spec: { text: "755" }, expect: has("rwxr-xr-x") }],
  "semver-calculator": [{ spec: { text: "1.2.3" }, expect: has("1.2.4", "1.3.0", "2.0.0") }],
  "cron-helper": [{ spec: { text: "*/15 9-17 * * 1-5" }, expect: has(/15 minutes/i, /Monday|weekday/i) }],
  "url-parser": [{ spec: { text: "https://u:p@ex.com:8080/p/a?q=1#h" }, expect: has("ex.com", "8080", "/p/a") }],
  "query-string-parser": [{ spec: { text: "a=1&b=x%20y&b=z" }, expect: has("x y") }],
  // ---- calculators (utilities, business)
  "length-converter": [{ name: "100 cm in inches", spec: { o: { v: 100, f_length: "cm", t_length: "in" } }, expect: has("39.37007874") }],
  "temperature-converter": [{ name: "100 °C", spec: { o: { v: 100, f_temp: "c" } }, expect: has("212", "373.15") }],
  "bytes-converter": [{ name: "1 GB in GiB", spec: { o: { v: 1, f_data: "GB", t_data: "GiB" } }, expect: has("0.93132257") }],
  "simple-interest": [{ spec: { o: { p: 1000, r: 5, t: 2 } }, expect: has("100", "1,100") }],
  "emi-calculator": [{ name: "1 lakh, 12%, 12 months", spec: { o: { p: 100000, r: 12, m: 12 } }, expect: has("8,884.88") }],
  "percentage-change": [{ spec: { o: { a: 50, b: 75 } }, expect: has("50") }],
  "cagr-calculator": [{ spec: { o: { a: 100, b: 200, y: 5 } }, expect: has("14.87") }],
  "rule-of-72": [{ spec: { o: { r: 8 } }, expect: has(/\b9\b/) }],
  "vat-calculator": [{ name: "18% included", spec: { o: { p: 1180, r: 18, mode: "incl" } }, expect: has("1,000", "180") }],
  "gst-calculator": [{ name: "18% intra-state", spec: { o: { amt: 10000, rate: "18", mode: "excl", where: "intra" } }, expect: has("1,800", "900", "11,800") },
    { name: "18% inclusive inter-state", spec: { o: { amt: 11800, rate: "18", mode: "incl", where: "inter" } }, expect: has("10,000", "1,800") }],
  "profit-margin": [{ spec: { o: { cost: 600, price: 1000 } }, expect: has("40", "66.67") }],
  "bmi-calculator": [{ spec: { o: { sys: "metric", h: 172, w: 68 } }, expect: has(/22\.9|23(\.0)?\b/) }],
  "factorial-calculator": [{ spec: { o: { n: 10 } }, expect: has(/3,?628,?800/) }, { name: "25! exact", spec: { o: { n: 25 } }, expect: has(/15,?511,?210,?043,?330,?985,?984,?000,?000/) }],
  "prime-checker": [{ name: "97", spec: { o: { n: 97 } }, expect: lacks(/not prime/i) }, { name: "91 = 7 × 13", spec: { o: { n: 91 } }, expect: has(/Prime:? No|not prime|composite/i, "7 × 13") }],
  "quadratic-solver": [{ spec: { o: { a: 1, b: -3, c: 2 } }, expect: has(/\b2\b/, /\b1\b/) }, { name: "complex roots", spec: { o: { a: 1, b: 0, c: 1 } }, expect: has(/i\b/) }],
  "number-base-converter": [{ spec: { o: { v: "255", from: 10 } }, expect: has(/ff/i, "11111111", "377") }],
  "number-to-words": [{ name: "international", spec: { o: { n: 1250075, sys: "intl" } }, expect: has(/one million/i, /two hundred (and )?fifty thousand/i, /seventy-?\s?five/i) },
    { name: "Indian", spec: { o: { n: 1250075, sys: "in" } }, expect: has(/twelve lakh/i, /fifty thousand/i) }],
  "amount-in-words": [{ spec: { o: { n: 45250.5, cur: "inr" } }, expect: has(/forty-?\s?five thousand two hundred (and )?fifty/i, /fifty paise/i) }],
  "roman-numerals": [{ spec: { text: "1994" }, expect: has("MCMXCIV") }, { name: "back", spec: { text: "MMXXVI" }, expect: has("2026") }],
  "gcd-lcm": [{ spec: { text: "12, 18" }, expect: has(/\b6\b/, /\b36\b/) }],
  "fraction-calculator": [{ spec: { text: "1/2 + 1/3" }, expect: has("5/6") }],
  "scientific-calculator": [{ spec: { text: "sqrt(2) * 2^10 + sin(30) - ln(e)" }, expect: has(/1,?447\.65/) }],
  "logarithm-calculator": [{ spec: { o: { x: 1000, b: 10 } }, expect: has(/\b3\b/) }],
  "exponent-calculator": [{ spec: { o: { b: 2, e: 10 } }, expect: has(/1,?024/) }],
  "date-difference": [{ name: "leap year 2024", spec: { o: { a: "2024-01-01", b: "2024-12-31", incl: false } }, expect: has(/\b365\b/) }],
  "age-calculator": [{ name: "leap-day birthday", spec: { o: { dob: "2000-02-29", on: "2026-02-28" } }, expect: has(/\b25\b/) }],
  "add-days": [{ spec: { o: { d: "2024-01-31", n: 30 } }, expect: has(/2024-03-01|1 Mar(ch)? 2024|March 1,? 2024/) }],
  "week-number": [{ name: "ISO week 53", spec: { o: { d: "2021-01-03" } }, expect: has(/W53\b/) }],
  "working-days": [{ name: "December 2026", spec: { o: { a: "2026-12-01", b: "2026-12-31", sat: false, hol: "" } }, expect: has(/\b23\b/) }],
  "contrast-checker": [{ name: "#777 on white", spec: { o: { fg: "#777777", bg: "#ffffff" } }, expect: has("4.48") }, { name: "black on white", spec: { o: { fg: "#000000", bg: "#ffffff" } }, expect: has("21") }],
  "color-converter": [{ spec: { text: "#ff0000" }, expect: has(/rgb\(255,? 0,? 0\)/, /hsl\(0,? 100%,? 50%\)/) }],
  "hex-to-rgb": [{ spec: { text: "#336699" }, expect: has(/51,? 102,? 153/) }],
  "rgb-to-hex": [{ spec: { text: "rgb(51, 102, 153)" }, expect: has(/#336699/i) }],
  "px-to-rem": [{ spec: { o: { px: 24, base: 16 } }, expect: has("1.5") }],
  "aspect-ratio-calculator": [{ spec: { o: { w: 1920, h: 1080 } }, expect: has("16:9") }],
  "tip-calculator": [{ spec: { o: { bill: 100, tip: 15, people: 4, round: false } }, expect: has("28.75") }],
  // ---- PDF extras
  "pdf-page-counter": [{ spec: { files: ["two.pdf"] }, expect: has(/\b2\b/) }],
  "pdf-inspector": [{ spec: { files: ["two.pdf"] }, expect: has("QA two pager") }],
  "reverse-pdf": [{ spec: { files: ["two.pdf"] }, expect: pdf(2) }],
  "split-pdf-pages-in-half": [{ spec: { files: ["two.pdf"] }, expect: pdf(4) },
    // The 595×842 page shows as 842×595 (Rotate 90): cutting down the middle gives two shown 421×595 halves.
    { name: "cuts the page as shown (Rotate 90)", spec: { files: ["rotated90.pdf"], o: { dir: "v" } }, expect: all(pdf(2), (o) => { const s = find(o, "pdf").pdfShown; return s.every(([w, h]) => w === 421 && h === 595) || `shown sizes ${JSON.stringify(s)}`; }) }],
  "bates-numbering": [{ name: "stamp upright bottom-right on a rotated page", spec: { files: ["rotated90.pdf"], o: { pos: "br" } }, expect: stamped(/ABC0+1/, "br") }],
  "add-date-to-pdf": [{ name: "stamp upright top-right on a rotated page", spec: { files: ["rotated90.pdf"], o: { pos: "tr", date: "2026-01-05", fmt: "yyyy-mm-dd" } }, expect: stamped(/2026-01-05/, "tr") }],
  "text-to-pdf": [{ name: "mixed scripts", spec: { text: "Hello नमस्ते مرحبا 日本語 😀\n".repeat(80) }, expect: (o) => { const p = find(o, "pdf"); return p && p.pages >= 1 ? true : `got ${o?.kind} ${o?.error ?? ""}`; } }],
  // ---- files
  "zip-viewer": [{ spec: { files: ["archive.zip"] }, expect: has("a.txt", "dir/b.csv") }],
  "zip-extractor": [{ spec: { files: ["archive.zip"] }, expect: (o) => { const f = find(o, "files"); return f?.count === 3 ? true : `got ${f?.count} files`; } }],
  "file-type-detector": [{ spec: { files: ["photo.png"] }, expect: has(/PNG/) }, { name: "lying extension", spec: { files: ["photo.jpg>photo.png"] }, expect: has(/JPE?G/) }],
  "font-inspector": [{ spec: { files: ["font.ttf"] }, expect: has("Liberation Sans") }],
  "pdf-image-extractor": [{ name: "Flate image with PNG predictors", spec: { files: ["predictor.pdf"] }, expect: has(/16×4 last 40,120,200/) }],
  "exif-remover": [{ name: "keeps the orientation, drops the rest", spec: { files: ["exif.jpg"] }, expect: all(has(/Orientation=6/), lacks(/GPS|Make=|Model=/)) }],
  "exif-viewer": [{ name: "orientation 6", spec: { files: ["exif.jpg"] }, expect: has(/Orientation/i, /6|90|Rotate/i) }],
  // ---- images
  "jpg-to-png": [{ spec: { files: ["photo.jpg"] }, expect: img((i) => i.type === "image/png" && i.w === 640 && i.h === 480, "640×480 PNG") }],
  "png-to-jpg": [{ spec: { files: ["photo.png"] }, expect: img((i) => i.type === "image/jpeg" && i.w === 640, "640 JPEG") }],
  "png-to-webp": [{ spec: { files: ["photo.png"] }, expect: img((i) => i.type === "image/webp", "WebP") }],
  "apply-lut": [{ name: "inverts every channel with a two-point 1D LUT", spec: { files: ["photo.png"], o: { cube: "LUT_1D_SIZE 2\n1 1 1\n0 0 0" } }, expect: img((i) => i.w === 640 && i.h === 480 && i.last === "16,16,16", "640×480 with inverted last pixel") }],
  "square-image": [{ spec: { files: ["photo.jpg"] }, expect: img((i) => i.w === i.h, "square") }],
  "circle-crop": [{ spec: { files: ["photo.jpg"] }, expect: img((i) => i.w === i.h && i.type === "image/png", "square PNG") }],
  "rotate-image": [{ spec: { files: ["photo.jpg"] }, expect: img((i) => (i.w === 480 && i.h === 640) || (i.w === 640 && i.h === 480), "rotated 640×480") }],
  "heic-to-jpg": [{ spec: { files: ["photo.heic"] }, expect: img((i) => i.type === "image/jpeg" && i.w > 0, "JPEG") }],
  // ---- media
  "reverse-audio": [{ spec: { files: ["tone.wav"] }, expect: aud((a) => Math.abs(a.duration - 2) < 0.1, "2 s") }],
  "stereo-to-mono": [{ spec: { files: ["tone.wav"] }, expect: aud((a) => a.channels === 1, "mono") }],
  // tone.wav starts with 0.3 s of digital silence, where the AAC encoder used to stall for good.
  "change-audio-volume": [{ name: "M4A from a sound that starts in silence", spec: { files: ["tone.wav"], o: { afmt: "m4a", mode: "gain", db: -6 } }, expect: aud((a) => Math.abs(a.duration - 2) < 0.1, "≈2 s M4A") }],
  "audio-trimmer": [{ spec: { files: ["tone.wav"] }, expect: aud((a) => a.duration > 0 && a.duration <= 2.05, "≤ 2 s") }],
  "remove-silence": [{ name: "0.3 s leading silence goes", spec: { files: ["tone.wav"] }, expect: aud((a) => a.duration < 2 && a.duration > 1.5, "shorter than 2 s") }],
  "video-info": [{ spec: { files: ["clip.mp4"] }, expect: has(/320\s?[×x]\s?240/, /\b3(\.0+)?\s?s|0:03/) }],
  "extract-audio-from-video": [{ spec: { files: ["clip.mp4"] }, expect: aud((a) => Math.abs(a.duration - 3) < 0.3, "≈3 s") }],
  "video-thumbnail": [{ spec: { files: ["clip.mp4"] }, expect: img((i) => i.w === 320 && i.h === 240, "320×240") }],
  "ringtone-maker": [{ name: "file shorter than the start time", spec: { files: ["tone.wav"] }, expect: (o) => (o.kind === "error" || (find(o, "audio")?.duration ?? 0) > 0 ? true : "silently returns an empty 0-second file") }],
};

// Cases found by reading the code, confirmed (or refuted) by running them.
const EXTRA = {
  "statistics-calculator": [{ name: "150k numbers (no stack overflow)", spec: { text: Array.from({ length: 150000 }, (_, i) => i % 1000).join(", ") }, expect: has(/Count:? 150,?000/) }],
  "pixel-art-converter": [{ name: "512 px across with a palette", spec: { files: ["photo.png"], o: { px: 512, pal: "16" } }, expect: (o) => (find(o, "image") || find(o, "files") ? true : `no image: ${o?.kind} ${o?.error ?? ""}`) }],
  "data-matrix-generator": [{ name: "123456 is 3 codewords, the 10×10 symbol's capacity; with a 2-module quiet zone the SVG is 14 modules square", spec: { text: "123456", o: { gs1: false, size: "0", scale: 8, margin: 2 } }, expect: (o) => { const d = find(o, "svg")?.dim; return (d?.w === 14 * 8 && d?.h === 14 * 8) || `svg ${d?.w}×${d?.h}, expected 112×112`; } }],
  "barcode-generator": [{ name: "EAN-13 quiet zones 11 and 7 modules", spec: { text: "4006381333931", o: { kind: "ean13" } }, expect: (o) => { const w = find(o, "svg")?.dim?.w; return w === (95 + 18) * 2 || `svg width ${w}, expected ${(95 + 18) * 2} (95 modules + 11 + 7, scale 2)`; } }],
  "emi-calculator": [{ name: "yearly schedule sums interest over the year", spec: { o: { p: 2500000, r: 8.5, m: 240 } }, expect: has("210,591.24") }],
  "invoice-generator": [
    { name: "amount in words keeps paise", spec: { o: { items: "Pen | 1 | 99.50", tax: 0, gst: false } }, expect: has(/Fifty Paise/i) },
    { name: "non-Latin customer name", spec: { o: { to_name: "Zoë Ørsted 李雷" } }, expect: all(has("Zoë Ørsted"), (o) => flat(o).replace(/(?<=\p{Script=Han})\s+(?=\p{Script=Han})/gu, "").includes("李雷") || "Chinese name not drawn as text") },
    { name: "USD uses 1,000s grouping", spec: { o: { cur: "USD", items: "Retainer | 1 | 100000", tax: 0, gst: false } }, expect: all(has("100,000"), lacks("1,00,000")) },
  ],
  "purchase-order": [{ name: "signature line can be turned off", spec: { o: { sign: false } }, expect: lacks("Authorised signature") }],
  "gpa-calculator": [{ name: "10-point scale", spec: { text: "A 4\nB+ 3\nA- 3\nC 2", o: { scale: "10" } }, expect: lacks("3.42", "32.5%") }],
  "add-days": [{ name: "Jan 31 + 1 month", spec: { o: { d: "2026-01-31", n: 1, unit: "m" } }, expect: has(/Feb(ruary)? 28|2026-02-28|28 Feb/) }],
  "scientific-calculator": [{ name: "-2^2 is -4", spec: { text: "-2^2" }, expect: has("-4") }],
  "pace-calculator": [{ name: "no 4:60", spec: { o: { d: 10, t: "0:49:58" } }, expect: all(lacks("4:60"), has("5:00")) }],
  "amount-in-words": [{ name: "10.999 rounds to eleven", spec: { o: { n: 10.999, cur: "inr" } }, expect: all(lacks(/hundred paise/i), has(/eleven/i)) }],
  "number-base-converter": [{ name: "invalid digit gives a friendly message", spec: { o: { v: "ff.8", from: 16 } }, expect: (o) => (o.kind === "error" && !/BigInt|NaN/.test(o.error) ? true : `got ${o.kind}: ${o.error ?? flat(o).slice(0, 80)}`) }],
  "random-number": [{ name: "min > max stays in range", spec: { o: { min: 10, max: 1, n: 20 } }, expect: (o) => { const ns = (flat(o).match(/-?\d+/g) ?? []).map(Number); return o.kind === "error" || (ns.length && ns.every((n) => n >= 1 && n <= 10)) ? true : `got ${ns.slice(0, 8)}`; } }],
  "emoji-remover": [{ name: "keeps © and ™", spec: { text: "© 2026 Acme™ 😀" }, expect: has("©", "™") }],
  "youtube-timestamp-link": [{ name: "upper-case units", spec: { o: { t: "1H2M" } }, expect: all(lacks("NaN"), has(/t=3720/)) }],
  "fraction-calculator": [{ name: "divide by zero", spec: { text: "1/2 ÷ 0" }, expect: lacks("1/0") }],
  "password-generator": [{ name: "crack time of a weak password isn't '0 minutes'", spec: { o: { len: 8, lower: true, upper: false, digits: false, symbols: false, ambig: true, n: 1 } }, expect: lacks("0 minutes", "0 days") }],
  "average-calculator": [{ name: "thousands separators", spec: { text: "1,000\n2,000" }, expect: has("1,500") }],
  // developer / text / data
  "cron-helper": [{ name: "step of 0 doesn't freeze the tab", spec: { text: "*/0 * * * *" }, expect: (o) => (o.kind === "error" || /step|invalid/i.test(flat(o)) ? true : `no error: ${flat(o).slice(0, 80)}`) }],
  "number-formatter-dev": [{ name: "base 36 input", spec: { text: "255", o: { from: "36" } }, expect: has("2777") }],
  "unicode-converter": [{ name: "decode Python \\U escape", spec: { text: "\\U0001F600", o: { from: "esc", to: "text" } }, expect: has("😀") }],
  "json-path": [{ name: "recursive $..title", spec: { text: '{"store":{"books":[{"title":"Dune"},{"title":"Emma"}]}}', o: { path: "$..title" } }, expect: has("Dune", "Emma") }],
  "css-formatter": [{ name: "pseudo-classes", spec: { text: ".btn:hover{color:red}a::before{content:'x'}" }, expect: all(has(".btn:hover", "a::before"), lacks(".btn: hover", "a: :before")) }],
  "css-minifier": [{ name: "calc() keeps spaces", spec: { text: ".a { width: calc(1px + 2px); }" }, expect: has("calc(1px + 2px)") }],
  "js-minifier": [{ name: "// inside a string", spec: { text: 'const s = "a // b";\nconsole.log(s);' }, expect: has('"a // b"') }],
  "sql-formatter": [{ name: "qualified names and decimals", spec: { text: "select u.id, 1.5 from users u where n = 'a  b'" }, expect: all(has("u.id", "1.5"), lacks("u . id"), (o) => (flat(o).includes("'a  b'") ? true : "spaces inside the string collapsed")) }],
  "sql-minifier": [{ name: "string literals untouched", spec: { text: "SELECT * FROM t WHERE n = 'a -- b' AND m = 'x , y'" }, expect: has("'a -- b'", "'x , y'") }],
  "xml-formatter": [{ name: "attribute entities stay escaped", spec: { text: '<a t="x &amp; y &lt; z"/>' }, expect: has("&amp; y &lt; z") }],
  "json-to-xml": [{ name: "top-level array has one root", spec: { text: "[1,2]" }, expect: (o) => { const t = flat(o); const roots = t.replace(/<\?xml[^>]*>/, "").trim().match(/^<(\w+)[\s\S]*<\/\1>$/); return roots && !/<\/root>\s*<root>/.test(t) ? true : `got ${t.slice(0, 120)}`; } }],
  "json-to-typescript": [{ name: "array root", spec: { text: '[{"a":1}]' }, expect: (o) => { const t = flat(o); return (t.match(/\bRoot\b\s*[={]/g) ?? []).length <= 1 ? true : `duplicate Root: ${t.slice(0, 160)}`; } }],
  "json-to-sql": [{ name: "zip code keeps leading zero", spec: { text: '[{"zip":"02134"}]' }, expect: has("'02134'") }],
  "json-to-yaml": [{ name: "' #' is quoted", spec: { text: '{"title":"Issue #42","k":"a:"}' }, expect: has(/title: ["']Issue #42["']/, /k: ["']a:["']/) }],
  "yaml-json": [{ name: "nested lists from json-to-yaml", spec: { text: "n:\n  -\n    - 1\n    - 2\n  -\n    - 3\n" }, expect: (o) => { try { return JSON.stringify(JSON.parse(flat(o)).n) === "[[1,2],[3]]" ? true : flat(o); } catch { return `not JSON: ${flat(o).slice(0, 80)}`; } } }],
  "statistics-calculator": [{ name: "thousands separators", spec: { text: "1,234,567 2,000,000" }, expect: has(/Count:? 2\b/) }],
  "extract-numbers": [{ name: "dates aren't negative numbers", spec: { text: "on 2026-12-03 we paid 12.50" }, expect: lacks("-12", "-03") }],
  "semver-calculator": [{ name: "pre-release id option", spec: { text: "1.2.3", o: { pre: "rc" } }, expect: has(/-rc/) }],
  "find-replace": [{ name: "whole word with accents", spec: { text: "un café au lait", o: { find: "café", replace: "thé", whole: true } }, expect: has("un thé au lait") }],
  "slug-generator": [{ name: "Cyrillic isn't dropped", spec: { text: "Привет мир" }, expect: (o) => (flat(o).trim().length > 0 ? true : "empty slug") }],
  "strip-html-tags": [{ name: "&amp;lt; decodes once", spec: { text: "<p>&amp;lt;b&amp;gt;</p>" }, expect: has("&lt;b&gt;") }],
  "text-diff": [{ name: "added words count words, not spaces", spec: { text: "the cat sat", text2: "the black cat sat down" }, expect: has(/Added( words)?:? 2\b|\+2\b|2 added/i) }],
  "curl-converter": [{ name: 'escaped quotes in -d "…"', spec: { text: 'curl https://x.io -d "{\\"a\\":\\"b\\"}"', o: { to: "fetch" } }, expect: all(has('{"a":"b"}'), lacks('\\"')) },
    { name: "shell idiom 'it'\\''s'", spec: { text: "curl https://x.io --data-raw 'it'\\''s'", o: { to: "python" } }, expect: has(`data="it's"`) }],
  "yaml-json": [{ name: "list of objects holding lists (json-to-yaml output)", spec: { text: "a:\n- name: x\n  sub:\n  -\n    - 1\n    - 2\n  - k:\n    - 3\n-\n  - z: 1\n" }, expect: (o) => { try { const j = JSON.stringify(JSON.parse(flat(o))); return j === '{"a":[{"name":"x","sub":[[1,2],{"k":[3]}]},[{"z":1}]]}' ? true : j; } catch { return `not JSON: ${flat(o).slice(0, 80)}`; } } },
    { name: "comment after a value with an apostrophe", spec: { text: "a: it's # note\nb: 'x''y' # c\n" }, expect: (o) => { try { const j = JSON.parse(flat(o)); return j.a === "it's" && j.b === "x'y" ? true : flat(o); } catch { return `not JSON: ${flat(o).slice(0, 80)}`; } } }],
  "csv-sort-filter": [{ name: "ISO dates sort by date, not year", spec: { text: "d,n\n2024-03-01,a\n2023-12-31,b\n2024-01-15,c", o: { sort: "d", fcol: "" } }, expect: (o) => flat(o).includes("d,n\n2023-12-31,b\n2024-01-15,c\n2024-03-01,a") || flat(o) },
    { name: "day-first dates", spec: { text: "d,n\n15/03/2024,a\n01/12/2023,b\n02/01/2024,c", o: { sort: "d", fcol: "" } }, expect: (o) => flat(o).includes("d,n\n01/12/2023,b\n02/01/2024,c\n15/03/2024,a") || flat(o) }],
  "tsv-to-csv": [{ name: "UTF-8 BOM stripped", spec: { text: "\ufeffa\tb\n1\t2" }, expect: (o) => flat(o).startsWith("a,b\n1,2") || JSON.stringify(flat(o)) }],
  "csv-transpose": [{ name: "UTF-8 BOM stripped", spec: { text: "\ufeffa,b\n1,2" }, expect: (o) => flat(o).startsWith("a,1\nb,2") || JSON.stringify(flat(o)) },
    { name: "200k rows don't overflow the stack", spec: { text: "a,b\n" + "1,2\n".repeat(200000) }, expect: all(lacks("ERROR"), (o) => flat(o).startsWith("a,1,1,1") || flat(o).slice(0, 80)) }],
  "csv-to-sql": [{ name: "quote in the middle of a cell", spec: { text: 'id,name\n1,5" pipe\n2,ok', o: { create: false } }, expect: has(`(1, '5" pipe')`, "(2, 'ok')") }],
  "json-to-csv": [{ name: "empty {} and [] stay JSON", spec: { text: '[{"a":{},"b":[]}]' }, expect: all(has("{},[]"), lacks("[object Object]")) }],
  "json-to-typescript": [{ name: "same key, different shapes in two branches", spec: { text: '{"user":{"address":{"city":"x"}},"company":{"address":{"zip":1}}}' }, expect: has("city: string", "zip: number") }],
  "html-decode": [{ name: "huge code point and more named entities", spec: { text: "&#99999999; &hearts; &alpha; &Ouml; &frac12;" }, expect: has("\ufffd ♥ α Ö ½") }],
  "word-to-markdown": [{ name: "preserves a DOCX heading, list and table", spec: { files: ["brief.docx"] }, expect: has("# Project brief", "**Goal: **ship the PDF toolkit by Friday.", "- Merge and split", "| Task | Owner |", "| Build | Lee |") }],
  "markdown-to-epub": [{ name: "valid ebook with working chapter links", spec: { text: "# Field Notes\n\n## First stop\n\nSix observations." }, expect: (o) => {
    const book = o?.files?.[0]?.epub;
    const target = /chapter\.xhtml#([^"]+)">First stop/.exec(book?.nav ?? "")?.[1];
    return book?.title === "Field Notes" && !!target && book.chapter.includes(`id="${target}"`) && book.chapter.includes("Six observations.") || "EPUB title, chapter text or navigation missing";
  } }],
  "markdown-to-html": [{ name: "__ inside URLs isn't emphasis", spec: { text: "see [a](https://x.io/a__b__c) and https://x.io/__init__ or snake__case__x" }, expect: all(has('href="https://x.io/a__b__c"', "https://x.io/__init__", "snake__case__x"), lacks("<strong>")) },
    { name: "table right after a paragraph", spec: { text: "Intro line\n| a | b |\n|---|---|\n| 1 | 2 |" }, expect: has("<p>Intro line</p>", "<th>a</th>", "<td>2</td>") },
    { name: "bullets then numbers are two lists", spec: { text: "- a\n- b\n1. one\n2. two" }, expect: has("<ul><li>a</li><li>b</li></ul>", "<ol><li>one</li><li>two</li></ol>") },
    { name: "40k unclosed markers stay fast", spec: { text: "_x *y ~~z **w ".repeat(10000) }, expect: all(lacks("<em>", "<strong>", "<del>"), has("_x *y ~~z **w")) }],
  "word-frequency": [{ name: "share of all words", spec: { text: "kiwi plum kiwi", o: { stop: false } }, expect: has("kiwi | 2 | 66.7%", "plum | 1 | 33.3%") }],
  "data-quality-report": [{ name: "finds the duplicate, the N/A and the outlier; the cleaned copy drops them", spec: { o: { out: "clean", missing: "keep", outliers: "drop" } }, expect: all(has("Duplicate rows", "990000", "thirty", "Rows after", "Rows dropped"), lacks("ERROR")) }],
  "csv-analyzer": [{ name: "150k distinct numbers don't overflow the stack", spec: { text: "n\n" + Array.from({ length: 150000 }, (_, i) => i + 1).join("\n") }, expect: all(lacks("ERROR"), has(/Rows:? 150,?000/, /75,?000\.5/)) }],
  "mock-data-generator": [{ name: "São Paulo is one city", spec: { o: { n: 500, fields: "city", as: "json" } }, expect: all(has('"São Paulo"'), lacks('"Paulo"', '"São"')) }],
  // media / images / files
  "frequency-sweep": [{ name: "equal start and end", spec: { o: { a: 440, b: 440, dur: 1 } }, expect: (o) => (o.kind === "error" || find(o, "audio") ? true : `got ${o.kind}`) }],
  "video-splitter": [{ name: "two videos into 3 equal parts each", spec: { files: ["clip.mp4", "clip.mov"], o: { how: "parts", parts: 3 } }, expect: (o) => { const f = find(o, "files"); return f?.count === 6 ? true : `got ${f?.count ?? o.kind} ${o.error ?? ""}`; } }],
  "video-trimmer": [{ name: "to before from", spec: { files: ["clip.mp4"], o: { from: "0:02", to: "0:01" } }, expect: (o) => (o.kind === "error" ? true : `no error; got ${o.kind} ${JSON.stringify(find(o, "video") ?? {}).slice(0, 100)}`) },
    { name: "AVI says browsers can't write it", spec: { files: ["clip.mp4"], o: { fmt: "avi" } }, expect: (o) => (o.kind === "error" && /AVI/.test(o.error) ? true : `got ${o.kind} ${o.error ?? ""}`) }],
  "pdf-to-text": [{ spec: { files: ["two.pdf"] }, expect: has("Invoice 4471", "quick brown fox") }, { name: "two PDFs, a text file each", spec: { files: ["two.pdf", "report.pdf"] }, expect: (o) => { const f = find(o, "files"); return f?.count === 2 && /\.txt/.test(JSON.stringify(f)) ? true : `got ${JSON.stringify(f ?? o).slice(0, 160)}`; } }],
  "pdf-to-html": [{ name: "two PDFs, one page each (not the page and its source twice)", spec: { files: ["two.pdf", "report.pdf"] }, expect: (o) => { const f = find(o, "files"); return f?.count === 2 ? true : `got ${JSON.stringify(f ?? o).slice(0, 160)}`; } }],
  "audio-trimmer": [{ name: "start past the end", spec: { files: ["tone.wav"], o: { from: "0:30", to: "0:40" } }, expect: (o) => (o.kind === "error" ? true : `no error; ${JSON.stringify(find(o, "audio") ?? {}).slice(0, 120)}`) }],
  "audio-info": [{ name: "reports the file's own sample rate (22,050 Hz)", spec: { files: ["tone.wav"] }, expect: has(/22,?050/) }],
  "image-resizer": [{ name: "AVIF in, same format out", spec: { files: ["photo.avif"] }, expect: (o) => (find(o, "image") || find(o, "files") ? true : `got ${o.kind}: ${o.error ?? ""}`) },
    { name: "50% of 640×480", spec: { files: ["photo.png"] }, expect: (o) => { const f = find(o, "files")?.files?.[0] ?? find(o, "image"); return f && f.w === 320 && f.h === 240 ? true : `got ${JSON.stringify(f).slice(0, 120)}`; } }],
  "png-to-ico": [{ name: "1×1 source", spec: { files: ["tiny.png"] }, expect: (o) => (o.kind === "error" || /ICO [1-9]/.test(JSON.stringify(o)) ? true : `got ${JSON.stringify(o).slice(0, 160)}`) }],
  // security / business / social / utilities (calculator fixes)
  "hmac-signature-verifier": [
    { name: "Stripe t=,v1= header", spec: { text: '{"id":"evt_1"}', o: { secret: "whsec_test", enc: "hex", sig: `t=1700000000,v1=${createHmac("sha256", "whsec_test").update('1700000000.{"id":"evt_1"}').digest("hex")}` } }, expect: has("Match: Yes") },
    { name: "upper-case hex matches", spec: { text: "body", o: { secret: "k", enc: "hex", sig: createHmac("sha256", "k").update("body").digest("hex").toUpperCase() } }, expect: has("Match: Yes") },
    { name: "wrong signature fails", spec: { text: "body", o: { secret: "k", enc: "hex", sig: "t=1,v1=00ff" } }, expect: has("Match: No") },
  ],
  "text-redactor": [{ name: "dates and amounts survive, phones and cards don't", spec: { text: "Paid 12500000 on 20261203 at 1700000000000 ms. Call 9876543210 or +44 20 7946 0958. Card 4111 1111 1111 1111.", o: { names: "", style: "type" } }, expect: all(has("12500000", "20261203", "1700000000000", "Call [PHONE]", "or [PHONE]", "Card [CARD]"), lacks("9876543210", "4111")) }],
  "payback-period": [{ name: "zero cash flow never pays back", spec: { o: { cost: 500000, cash: 0 } }, expect: all(lacks("Infinity", "NaN"), has(/never/i)) }],
  "profit-margin": [{ name: "price 0 has no '—%'", spec: { o: { cost: 0, price: 0 } }, expect: lacks("—%", "NaN") }],
  "percentage-calculator": [{ name: "A = 0 has no '—%'", spec: { o: { a: 0, b: 50 } }, expect: all(has("0% of 50: 0"), lacks("—%", "NaN")) }],
  "percentage-change": [{ name: "from 0 has no '+—%'", spec: { o: { a: 0, b: 50 } }, expect: lacks("—%", "—×", "NaN") }],
  "social-character-counter": [{ name: "emoji sequences count 2 each", spec: { text: "👍🏽👨‍👩‍👧🇮🇳" }, expect: has("X post | 6 |") },
    { name: "bare domain is a 23-character link", spec: { text: "visit allkit.site" }, expect: has("X post | 29 |") }],
  "hashtag-counter": [{ name: "emails and URL #fragments aren't counted", spec: { text: "mail ada@example.com, see https://ex.com/p#top #real @bob." }, expect: all(has("Hashtags: 1", "Mentions: 1", "@bob"), lacks("@example", "@bob.")) }],
  "exponent-calculator": [{ name: "ordinal root", spec: { o: { b: 8, e: 3 } }, expect: all(has("3rd root of 8: 2"), lacks("3th")) }, { name: "square root", spec: { o: { b: 9, e: 2 } }, expect: all(has("2nd root of 9: 3"), lacks("2th")) }],
  "modulo-calculator": [{ name: "b = 0", spec: { o: { a: 5, b: 0 } }, expect: lacks("NaN") }, { name: "decimals without float noise", spec: { o: { a: -1.1, b: 0.4 } }, expect: has("a mod b: 0.1", "Remainder (JS %): -0.3", "Quotient: -2", "Floor division: -3") }],
  "week-number": [{ name: "day of year (run with TZ=Australia/Sydney)", spec: { o: { d: "2026-07-01" } }, expect: has("Day of year: 182") }],
  "date-difference": [{ name: "To before From", spec: { o: { a: "2026-12-03", b: "2026-01-01" } }, expect: lacks("-1 y 0 m") }, { name: "weekdays follow 'include end day' (off)", spec: { o: { a: "2026-11-30", b: "2026-12-04", incl: false } }, expect: has("Days: 4", "Weekdays: 4") },
    { name: "weekdays follow 'include end day' (on)", spec: { o: { a: "2026-11-30", b: "2026-12-04", incl: true } }, expect: has("Days: 5", "Weekdays: 5") }],
  "working-days": [{ name: "holidays outside the range or at weekends aren't 'skipped'", spec: { o: { a: "2026-12-01", b: "2026-12-31", sat: false, hol: "2026-12-25\n2026-12-26\n2027-01-01" } }, expect: has("Working days: 22", "Holidays skipped: 1") }],
  // The default is "now" on this device's clock (run with a TZ other than UTC to see the bug).
  "iso-8601-formatter": [{ name: "default is now, not UTC read as local", spec: {}, expect: (o) => { const m = flat(o).match(/ISO 8601 \| (\S+)/); const d = m ? Math.abs(Date.parse(m[1]) - Date.now()) : NaN; return d < 3 * 6e4 ? true : `default ${m?.[1]} is ${Math.round(d / 6e4)} min from now`; } }],
  "timezone-converter": [{ name: "default is now in the chosen zone", spec: {}, expect: (o) => { const m = flat(o).match(/UTC \| [^|\n]*?(\d\d):(\d\d)/); const n = new Date(), d = m ? Math.abs(((+m[1] * 60 + +m[2]) - (n.getUTCHours() * 60 + n.getUTCMinutes()) + 1440 + 720) % 1440 - 720) : NaN; return d <= 3 ? true : `UTC row ${m?.[0]} is ${d} min from now`; } }],
  // images, media, files: QA fixes (values from the formats' specs, not the tools)
  "exif-remover": [{ name: "keeps APP14 Adobe: RGB-stored red stays red", spec: { files: ["adobe-rgb.jpg"] }, expect: (o) => { const l = (find(o, "files")?.files?.[0]?.last ?? "").split(",").map(Number); return l.length === 3 && l[0] > 239 && l[1] < 16 && l[2] < 16 ? true : `last pixel ${l} (expected ≈255,0,0)`; } },
    { name: "keeps APP14 Adobe: CMYK cyan stays cyan", spec: { files: ["cmyk.jpg"] }, expect: (o) => { const l = (find(o, "files")?.files?.[0]?.last ?? "").split(",").map(Number); return l.length === 3 && l[0] < 16 && l[1] > 140 && l[2] > 190 && l.join(",") === o.sourcePixel ? true : `last pixel ${l} (expected original cyan ${o.sourcePixel})`; } },
    // Lossless: exactly the original picture plus its 18-byte VP8X header; a re-encode would differ.
    { name: "WebP: EXIF and XMP chunks dropped, picture bytes kept", spec: { files: ["exif.webp"] }, expect: (o) => { const x = find(o, "files")?.files?.[0]; const want = fileOf("photo.webp").length + 18; return x?.type === "image/webp" && x.size === want ? true : `${x?.type} ${x?.size} bytes (expected ${want})`; } }],
  "image-converter": [{ name: "BMP: transparency becomes white", spec: { files: ["alpha.png"], o: { to: "bmp" } }, expect: img((i) => i.last === "255,255,255", "white last pixel") }],
  "image-info": [{ name: "DPI from EXIF when there's no JFIF (25400/1000 per inch)", spec: { files: ["exif.jpg"] }, expect: has(/\| 25 \|/) }],
  "exif-editor": [{ name: "writes the selected capture date to a JPEG", spec: { files: ["photo.jpg"], o: { date: "2024-05-06 14:30" } }, expect: (o) => {
    const file = o?.files?.[0];
    return file?.w === 640 && file?.h === 480 && /DateTimeOriginal=2024:05:06 14:30:00/.test(file.exif ?? "") || `unexpected JPEG metadata: ${file?.exif}`;
  } }],
  "video-splitter": [{ name: "splits a short clip into two exact parts", spec: { files: ["clip.mp4"], o: { how: "parts", parts: 2, vmode: "exact" } }, expect: (o) => {
    const files = o?.files ?? [];
    return files.length === 2 && files.every((f) => f.w === 320 && f.h === 240 && Math.abs(f.duration - 1.5) < 0.15) || `unexpected split: ${files.map((f) => `${f.w}×${f.h} / ${f.duration} s`).join(", ")}`;
  } }],
  "compress-image-to-kb": [{ name: "says when 2 KB can't be reached", spec: { files: ["huge.jpg"], o: { kb: 2 } }, expect: (o) => { const i = find(o, "image"); return !i ? `got ${o.kind}` : i.size <= 2048 || /couldn't get under/.test(i.note ?? "") ? true : `${i.size} bytes, note: ${i.note}`; } }],
  "base64-to-image": [{ name: "charset before ;base64", spec: { text: `data:image/svg+xml;charset=utf-8;base64,${Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="40" height="20"><rect width="40" height="20" fill="#f00"/></svg>').toString("base64")}` }, expect: img((i) => i.w === 40 && i.h === 20 && i.last === "255,0,0", "40×20 red") },
    { name: "percent-encoded SVG (no ;base64)", spec: { text: `data:image/svg+xml;charset=utf-8,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="40" height="20"><rect width="40" height="20" fill="#00f"/><text>é</text></svg>')}` }, expect: img((i) => i.w === 40 && i.h === 20 && i.last === "0,0,255", "40×20 blue") }],
  "remove-silence": [{ name: "pause kept longer than the gap: nothing repeated (2 s in, 2 s out)", spec: { files: ["tone.wav"], o: { keep: 2, min: 0.1 } }, expect: aud((a) => Math.abs(a.duration - 2) < 0.05, "2 s") }],
  "video-to-gif": [{ name: "range past the end stops at the end (1 s left × 10 fps)", spec: { files: ["clip.mp4"], o: { from: "0:02", len: 3, fps: "10" } }, expect: all(has(/\b1[01] frames/), lacks("30 frames")) }],
  "file-inspector": [{ name: "é split at the 1 MiB sample boundary is still UTF-8", spec: { files: ["split-utf8.txt"] }, expect: all(has(/\| UTF-8 \|/), lacks("Not UTF-8", "ASCII")) }],
  "file-type-detector": [{ name: "ADTS AAC isn't MP3", spec: { files: ["tone.aac"] }, expect: all(has(/AAC/), lacks("MP3")) },
    { name: "flags a wrong extension", spec: { files: ["photo.jpg>photo.png"] }, expect: has("⚠ named .png, looks like .jpg") },
    { name: "a right extension isn't flagged", spec: { files: ["photo.png"] }, expect: all(has("✓"), lacks("⚠")) }],
};
for (const [k, v] of Object.entries(EXTRA)) ORACLES[k] = [...(ORACLES[k] ?? []), ...v];

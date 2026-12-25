import { type KitTool, fmt, sel, tog, nm, tx, own, pw } from "./types";
import { md5, crc32, hex, b64, utf8, hmac } from "./lib/hash";
import { base32, unbase32, jwtDecode, jwtOpts } from "./developer";
import { readExif, stripJpeg, stripPng, stripWebp, scrubImage, editImage, exifDate, EXIF_PARTS, type ExifPart, type ExifEdits } from "./lib/exif";
import { qrSvg } from "./lib/qr";
import { km } from "./msg";

const s = (x: Omit<KitTool, "family" | "input" | "live"> & Partial<Pick<KitTool, "input" | "live">>): KitTool =>
  ({ family: "security", input: "none", live: true, ...x });

const rand = (n: number) => { const lim = Math.floor(0x100000000 / n) * n; const a = new Uint32Array(1); do crypto.getRandomValues(a); while (a[0] >= lim); return a[0] % n; };
const SETS = { lower: "abcdefghijklmnopqrstuvwxyz", upper: "ABCDEFGHIJKLMNOPQRSTUVWXYZ", digits: "0123456789", symbols: "!@#$%^&*()-_=+[]{};:,.<>?/~" };
const AMBIG = /[Il1O0o|`'"]/g;
const luhn = (s0: string) => { let sum = 0; [...s0.replace(/\D/g, "")].reverse().forEach((c, i) => { let x = +c; if (i % 2) { x *= 2; if (x > 9) x -= 9; } sum += x; }); return sum % 10 === 0; };
const entropyNote = (bits: number) => bits < 40 ? km("Weak") : bits < 60 ? km("Fair") : bits < 80 ? km("Strong") : bits < 128 ? km("Very strong") : km("Overkill (great)");
const crackTime = (bits: number) => { const sec = 2 ** bits / 1e10; return sec < 1 ? km("instantly") : sec < 60 ? km("{n|one:# second|other:# seconds}", { n: Math.round(sec) }) : sec < 3600 ? km("{n|one:# minute|other:# minutes}", { n: Math.round(sec / 60) }) : sec < 86400 ? km("{n|one:# hour|other:# hours}", { n: Math.round(sec / 3600) }) : sec < 86400 * 365 ? km("{n|one:# day|other:# days}", { n: Math.round(sec / 86400) }) : sec < 86400 * 365 * 1e6 ? km("{n|one:# year|other:# years}", { n: fmt(sec / (86400 * 365), 0) }) : km("longer than the universe has existed"); };

// A compact list of common, easy-to-type English words for passphrases.
const WORDS = "able acid aged also area army away baby back ball band bank base bath bear beat bell belt best bird blow blue boat body bold bone book boom born boss both bowl bulk burn bush busy cafe cake calm came camp card care cart case cash cast cell chat chef chip city clay clip club coal coat code coin cold cook cool copy cord corn cost cozy crew crop cube cure curl cute dark dart dash data dawn deal deck deep deer desk dial dice diet dime dish dock dome door dose dove down draw drop drum duck dune dust duty each earn east easy echo edge epic even exit face fact fade fair fall fame farm fast fawn feet fern film fine fire firm fish five flag flat flip flow foam fold folk font food foot fork form fort four free frog fuel fund gain game gate gear gift glad glow glue goal goat gold golf good gown grab gray grid grin grow gulf hair half hall hand harp hawk head heat herb hero hike hill hint hive hold hole home honk hook hope horn host hour huge hunt idea inch iron isle item jade jazz jeep jest join joke jump june jury keen keep kelp kept kick kind king kite kiwi knee knot lace lady lake lamp land lane last lava lawn lead leaf lean left lens life lift lime line link lion list loaf lock loft logo long loop lord loud love luck lung made mail main make mall many maps mark mask mast math maze meal meet melt menu mild milk mill mind mint mist mode mood moon moss most moth move much mule muse nail name navy neat neck nest news next nice nine node noon nose note nova oak oath oboe odor okay once open oval oven pace pack page pail palm park part path peak pear pine pink pipe plan play plot plum poem poet pole pond pony pool port pose pour pray prop pull pump pure push quiz race rack raft rain ramp rank rare read real reef rest rice rich ride ring ripe rise road rock role roof room root rope rose ruby rule rush safe saga sage sail salt same sand save scan seal seat seed self send shed ship shoe shop show side sign silk sing sink site size skip slow snow soap sock sofa soft soil song soup spin spot star stay stem step stew stop suit sung sure swan swim tail tale tall tank tape task team tent test text tide tile time tiny toad tofu tone tool tour town tram tree trip true tube tuna tune twin type unit urge used vase vast verb vest view vine visa void volt vote wade wage wait wake walk wall wand warm wave wavy wax weed week well west whip wide wild wind wing wire wise wish wolf wood wool word work worm yard yarn year yell yoga zero zest zinc zone zoom".split(" ");

// AES-256-GCM with a PBKDF2-SHA-256 key (600,000 rounds). File layout:
// The magic bytes keep the old name on purpose: files made before the rename
// (2026-12-04) must still open, and new ones must open in older copies.
// "NOPLOAD1" | salt (16) | iv (12) | ciphertext+tag.
const MAGIC = utf8("NOPLOAD1");
async function keyFrom(pass: string, salt: Uint8Array) {
  const base = await crypto.subtle.importKey("raw", utf8(pass) as BufferSource, "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey({ name: "PBKDF2", salt: salt as BufferSource, iterations: 600000, hash: "SHA-256" }, base, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
}
export async function encrypt(data: Uint8Array, pass: string) {
  if (!pass) throw new Error(km("Enter a password."));
  const salt = crypto.getRandomValues(new Uint8Array(16)), iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await keyFrom(pass, salt), data as BufferSource));
  const out = new Uint8Array(8 + 16 + 12 + ct.length);
  out.set(MAGIC); out.set(salt, 8); out.set(iv, 24); out.set(ct, 36);
  return out;
}
export async function decrypt(data: Uint8Array, pass: string) {
  if (String.fromCharCode(...data.subarray(0, 8)) !== "NOPLOAD1") throw new Error(km("This wasn't encrypted with AllKit's encrypt tool."));
  try { return new Uint8Array(await crypto.subtle.decrypt({ name: "AES-GCM", iv: data.subarray(24, 36) as BufferSource }, await keyFrom(pass, data.subarray(8, 24)), data.subarray(36) as BufferSource)); }
  catch { throw new Error(km("Wrong password, or the file was changed.")); }
}

// Files: "NOPLOAD2" | salt (16) | nonce prefix (8) | segment size (4, big-endian) |
// segments. Each segment is up to `size` bytes sealed with AES-256-GCM under
// iv = prefix | segment number, with the number and a last-segment flag as
// associated data, so segments can't be reordered, dropped or cut off.
// The file is read and written a segment at a time, so its size has no limit
// but the browser's.
const MAGIC2 = utf8("NOPLOAD2"), SEG = 1024 * 1024;
const segIv = (prefix: Uint8Array, n: number) => { const iv = new Uint8Array(12); iv.set(prefix); new DataView(iv.buffer).setUint32(8, n); return iv; };
const segAad = (n: number, last: boolean) => { const a = new Uint8Array(5); new DataView(a.buffer).setUint32(0, n); a[4] = last ? 1 : 0; return a; };
// Output as Blobs, gathered from arrays every 32 MB so no single array holds it all.
function blobSink() {
  const parts: BlobPart[] = [];
  let pending: Uint8Array[] = [], bytes = 0;
  return {
    push(b: Uint8Array) { pending.push(b); bytes += b.length; if (bytes >= 32 * 1024 * 1024) { parts.push(new Blob(pending as BlobPart[])); pending = []; bytes = 0; } },
    blob(type?: string) { if (pending.length) parts.push(new Blob(pending as BlobPart[])); return new Blob(parts, type ? { type } : undefined); },
  };
}
// The key, salt and nonce prefix of one sealing (a self-opening page seals the
// file's name with the same key, under a segment number no file reaches).
async function sealer(pass: string) {
  if (!pass) throw new Error(km("Enter a password."));
  const salt = crypto.getRandomValues(new Uint8Array(16)), prefix = crypto.getRandomValues(new Uint8Array(8));
  const head = new Uint8Array(36);
  head.set(MAGIC2); head.set(salt, 8); head.set(prefix, 24); new DataView(head.buffer).setUint32(32, SEG);
  return { key: await keyFrom(pass, salt), prefix, head };
}
// Each sealed segment of `file`, in order.
async function sealSegments(file: Blob, s: { key: CryptoKey; prefix: Uint8Array }, each: (sealed: Uint8Array) => void, progress?: (p: number) => void) {
  const count = Math.max(1, Math.ceil(file.size / SEG));
  if (count >= 0xffffffff) throw new Error(km("This file is too large to encrypt."));
  for (let n = 0; n < count; n++) {
    const plain = new Uint8Array(await file.slice(n * SEG, (n + 1) * SEG).arrayBuffer());
    each(new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv: segIv(s.prefix, n) as BufferSource, additionalData: segAad(n, n === count - 1) as BufferSource }, s.key, plain as BufferSource)));
    progress?.((n + 1) / count);
  }
}
export async function encryptFile(file: Blob, pass: string, progress?: (p: number) => void) {
  const s = await sealer(pass);
  const out = blobSink();
  out.push(s.head);
  await sealSegments(file, s, (b) => out.push(b), progress);
  return out.blob("application/octet-stream");
}

// A self-opening page: one .html file holding the sealed file (the NOPLOAD2
// layout, one line of Base64 per segment) and the few lines of WebCrypto that
// open it, so the recipient needs only a browser and the password. The file's
// name, type and size are sealed too (segment number 0xffffffff, with its own
// associated data), so nothing about the file shows before the password unless
// the sender chooses to show the name. Nothing on the page loads from anywhere.
const META_N = 0xffffffff, META_AAD = "allkit-meta";
// The page reads its Base64 as one string, and browsers cap strings near 512 million characters.
export const SELF_OPEN_MAX = 300 * 1024 * 1024;
const esc = (x: string) => x.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
export async function selfOpeningPage(file: Blob, name: string, pass: string, o: { hint?: string; showName?: boolean } = {}, progress?: (p: number) => void) {
  if (file.size > SELF_OPEN_MAX) throw new Error(km("A self-opening page holds up to 300 MB. Make an .allkit file for bigger files."));
  const s = await sealer(pass);
  const meta = utf8(JSON.stringify({ n: name, t: file.type || "", s: file.size }));
  const sealedMeta = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv: segIv(s.prefix, META_N) as BufferSource, additionalData: utf8(META_AAD) as BufferSource }, s.key, meta as BufferSource));
  const lines: BlobPart[] = [b64(s.head), "\n", b64(sealedMeta)];
  await sealSegments(file, s, (b) => lines.push("\n", b64(b)), progress);
  const hint = String(o.hint ?? "").trim();
  // The page's words, in the sender's language.
  const t = {
    title: km("Locked file"),
    lead: o.showName ? km("{name} is locked with a password.", { name }) : km("This file is locked with a password."),
    pass: km("Password"),
    open: km("Open"),
    hint: km("Hint: {hint}", { hint }),
    working: km("Opening… this takes a few seconds."),
    wrong: km("That password doesn't open it. Check it and try again."),
    changed: km("The file was changed or cut short after it was locked, so it can't be opened."),
    old: km("This browser can't open it. Open the file in an up-to-date Chrome, Edge, Firefox or Safari."),
    save: km("Save {name}", { name: "{name}" }),
    done: km("Opened. If the download didn't start, use the button."),
    noscript: km("Save this file to your device, then open it in a browser: email previews don't run the code that opens it."),
    foot: km("Locked with AES-256-GCM in the sender's browser. Nothing on this page goes online: it opens on your device."),
  };
  const head = `<!doctype html>
<html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex">
<meta name="generator" content="AllKit self-opening file 1">
<title>${esc(o.showName ? `${name} · ${t.title}` : t.title)}</title>
<style>
:root{color-scheme:light dark;--bg:#faf9f6;--card:#fff;--ink:#1c1c1a;--mut:#6b6a64;--line:#dedcd4;--acc:#1c1c1a;--on:#fff;--bad:#b42318}
@media (prefers-color-scheme:dark){:root{--bg:#161615;--card:#1f1f1d;--ink:#f1f0ea;--mut:#a3a29a;--line:#3a3935;--acc:#f1f0ea;--on:#161615;--bad:#ff8a7a}}
*{box-sizing:border-box}body{margin:0;min-height:100vh;display:grid;place-items:center;padding:16px;background:var(--bg);color:var(--ink);font:16px/1.5 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}
main{width:100%;max-width:420px;background:var(--card);border:1.5px solid var(--line);border-radius:18px;padding:28px 24px}
svg{display:block;margin-bottom:12px}h1{font-size:20px;margin:0 0 4px}p{margin:0 0 16px;color:var(--mut)}
label{display:block;font-size:14px;font-weight:600;margin-bottom:6px}.row{display:flex;gap:8px}
input{flex:1;min-width:0;font:inherit;padding:10px 12px;border:1.5px solid var(--line);border-radius:10px;background:transparent;color:inherit}
input:focus{outline:2px solid var(--acc);outline-offset:1px}
button,a.btn{font:inherit;font-weight:600;padding:10px 16px;border-radius:10px;border:0;background:var(--acc);color:var(--on);cursor:pointer;text-decoration:none;display:inline-block}
button:disabled{opacity:.6;cursor:wait}#hint{font-size:14px;margin:8px 0 0}#msg{min-height:24px;margin:12px 0 0;font-size:14px}#msg.bad{color:var(--bad)}
#out{margin-top:16px}#out img{display:block;max-width:100%;border-radius:10px;border:1px solid var(--line);margin-top:12px}#out pre{white-space:pre-wrap;max-height:240px;overflow:auto;font-size:13px;border:1px solid var(--line);border-radius:10px;padding:10px;margin-top:12px}
small{display:block;margin-top:20px;color:var(--mut);font-size:12px}
</style></head><body><main>
<svg width="44" height="44" viewBox="0 0 44 44" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M13 20.5c-.4-5.8 2.6-10.2 8.6-10.4 6.3-.2 9.1 4.3 8.6 10.2"/><path d="M9.6 21.2c8.2-1.1 16.6-1 24.9.2.9 4.6.8 9.4-.3 14-8.1 1.3-16.2 1.2-24.3-.1-1-4.7-1.1-9.4-.3-14.1z"/><path d="M22 27v3.4"/></svg>
<h1>${esc(t.title)}</h1><p>${esc(t.lead)}</p>
<noscript><p><strong>${esc(t.noscript)}</strong></p></noscript>
<form id="f"><label for="p">${esc(t.pass)}</label><div class="row"><input id="p" type="password" autocomplete="off" autofocus required><button id="go" type="submit">${esc(t.open)}</button></div>
${hint ? `<p id="hint">${esc(t.hint)}</p>` : ""}</form>
<div id="msg" role="status" aria-live="polite"></div><div id="out"></div>
<small>${esc(t.foot)}</small></main>
<script type="application/x-allkit" id="allkit-data">
`;
  const tail = `
</script>
<script>
(function(){
var T=${JSON.stringify(t).replace(/</g, "\\u003c")};
var $=function(i){return document.getElementById(i)};
function unb64(s){var b=atob(s),u=new Uint8Array(b.length);for(var i=0;i<b.length;i++)u[i]=b.charCodeAt(i);return u}
function iv(p,n){var v=new Uint8Array(12);v.set(p);new DataView(v.buffer).setUint32(8,n);return v}
function aad(n,last){var a=new Uint8Array(5);new DataView(a.buffer).setUint32(0,n);a[4]=last?1:0;return a}
async function unlock(pass,onp){
  var d=$("allkit-data").textContent.trim().split(/\\s+/);
  var head=unb64(d[0]),salt=head.subarray(8,24),prefix=head.subarray(24,32),enc=new TextEncoder();
  var base=await crypto.subtle.importKey("raw",enc.encode(pass),"PBKDF2",false,["deriveKey"]);
  var key=await crypto.subtle.deriveKey({name:"PBKDF2",salt:salt,iterations:600000,hash:"SHA-256"},base,{name:"AES-GCM",length:256},false,["decrypt"]);
  var meta;
  try{meta=JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({name:"AES-GCM",iv:iv(prefix,${META_N}),additionalData:enc.encode("${META_AAD}")},key,unb64(d[1]))))}catch(e){throw new Error("wrong")}
  var parts=[],count=d.length-2;
  for(var n=0;n<count;n++){
    try{parts.push(new Uint8Array(await crypto.subtle.decrypt({name:"AES-GCM",iv:iv(prefix,n),additionalData:aad(n,n===count-1)},key,unb64(d[n+2]))))}catch(e){throw new Error("changed")}
    if(onp)onp((n+1)/count);
  }
  return {name:meta.n,type:meta.t,blob:new Blob(parts,{type:meta.t||"application/octet-stream"})};
}
window.allkitUnlock=unlock;
var f=$("f");if(!f)return;
if(!window.crypto||!crypto.subtle){$("msg").textContent=T.old;$("msg").className="bad";$("go").disabled=true;return}
f.addEventListener("submit",function(e){
  e.preventDefault();var go=$("go"),msg=$("msg"),out=$("out");
  go.disabled=true;msg.className="";msg.textContent=T.working;out.textContent="";
  unlock($("p").value,function(p){msg.textContent=T.working+" "+Math.round(p*100)+"%"}).then(function(r){
    var url=URL.createObjectURL(r.blob),a=document.createElement("a");
    a.href=url;a.download=r.name;a.className="btn";a.textContent=T.save.replace("{name}",r.name);
    out.appendChild(a);msg.textContent=T.done;f.style.display="none";
    if(/^image\\//.test(r.type)&&!/svg/.test(r.type)){var im=new Image();im.src=url;im.alt=r.name;out.appendChild(im)}
    else if(/^text\\/plain/.test(r.type)&&r.blob.size<200000){r.blob.text().then(function(s){var pre=document.createElement("pre");pre.textContent=s;out.appendChild(pre)})}
    a.click();
  },function(err){
    msg.className="bad";msg.textContent=err&&err.message==="changed"?T.changed:T.wrong;go.disabled=false;$("p").select();
  });
});
})();
</script>
</body></html>
`;
  return new Blob([head, ...lines, tail], { type: "text/html;charset=utf-8" });
}

// A self-opening page, opened in AllKit instead: the sealed name and the file.
export async function openSelfOpening(file: Blob, pass: string, progress?: (p: number) => void): Promise<{ name: string; blob: Blob }> {
  const m = (await file.text()).match(/<script type="application\/x-allkit" id="allkit-data">([\s\S]*?)<\/script>/);
  if (!m) throw new Error(km("This page wasn't made by AllKit's encrypt tool."));
  const d = m[1].trim().split(/\s+/);
  const unb64 = (x: string) => Uint8Array.from(atob(x), (c) => c.charCodeAt(0));
  const head = unb64(d[0]);
  if (d.length < 3 || head.length !== 36 || String.fromCharCode(...head.subarray(0, 8)) !== "NOPLOAD2") throw new Error(km("This file is damaged."));
  const key = await keyFrom(pass, head.subarray(8, 24)), prefix = head.subarray(24, 32);
  let meta: { n?: string; t?: string };
  try { meta = JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({ name: "AES-GCM", iv: segIv(prefix, META_N) as BufferSource, additionalData: utf8(META_AAD) as BufferSource }, key, unb64(d[1]) as BufferSource))); }
  catch { throw new Error(km("Wrong password, or the file was changed.")); }
  const blob = await openSegments(new Blob([head as BlobPart, ...d.slice(2).map((x) => unb64(x) as BlobPart)]), key, progress);
  return { name: String(meta.n || "file"), blob: meta.t ? new Blob([blob], { type: meta.t }) : blob };
}
export async function decryptFile(file: Blob, pass: string, progress?: (p: number) => void) {
  const magic = new TextDecoder().decode(await file.slice(0, 8).arrayBuffer());
  if (magic === "NOPLOAD1") return new Blob([(await decrypt(new Uint8Array(await file.arrayBuffer()), pass)) as BlobPart]);
  if (magic !== "NOPLOAD2") throw new Error(km("This wasn't encrypted with AllKit's encrypt tool."));
  const head = new Uint8Array(await file.slice(0, 36).arrayBuffer());
  return openSegments(file, await keyFrom(pass, head.subarray(8, 24)), progress);
}
async function openSegments(file: Blob, key: CryptoKey, progress?: (p: number) => void) {
  const head = new Uint8Array(await file.slice(0, 36).arrayBuffer());
  const prefix = head.subarray(24, 32), size = new DataView(head.buffer).getUint32(32);
  if (!size || size > 64 * 1024 * 1024) throw new Error(km("This file is damaged."));
  const body = file.size - 36, step = size + 16, count = Math.max(1, Math.ceil(body / step));
  const out = blobSink();
  for (let n = 0; n < count; n++) {
    const sealed = new Uint8Array(await file.slice(36 + n * step, 36 + (n + 1) * step).arrayBuffer());
    try {
      out.push(new Uint8Array(await crypto.subtle.decrypt({ name: "AES-GCM", iv: segIv(prefix, n) as BufferSource, additionalData: segAad(n, n === count - 1) as BufferSource }, key, sealed as BufferSource)));
    } catch {
      throw new Error(n === 0 ? km("Wrong password, or the file was changed.") : km("The file was changed or cut short after it was encrypted."));
    }
    progress?.((n + 1) / count);
  }
  return out.blob();
}

async function totp(secret: string, step = 30, digits = 6, algo: "SHA-1" | "SHA-256" | "SHA-512" = "SHA-1", at = Date.now()) {
  const key = unbase32(secret.replace(/\s/g, ""));
  const ctr = new Uint8Array(8);
  let c = Math.floor(at / 1000 / step);
  for (let i = 7; i >= 0; i--) { ctr[i] = c & 0xff; c = Math.floor(c / 256); }
  const k = await crypto.subtle.importKey("raw", key as BufferSource, { name: "HMAC", hash: algo }, false, ["sign"]);
  const h = new Uint8Array(await crypto.subtle.sign("HMAC", k, ctr as BufferSource));
  const o = h[h.length - 1] & 15;
  const code = ((h[o] & 0x7f) << 24) | (h[o + 1] << 16) | (h[o + 2] << 8) | h[o + 3];
  return String(code % 10 ** digits).padStart(digits, "0");
}

const pem = (label: string, der: ArrayBuffer) => `-----BEGIN ${label}-----\n${b64(new Uint8Array(der)).replace(/(.{64})/g, "$1\n").replace(/\n$/, "")}\n-----END ${label}-----`;
// OpenSSH wire format helpers.
const u32 = (n: number) => new Uint8Array([n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255]);
const cat = (...a: Uint8Array[]) => { const r = new Uint8Array(a.reduce((x, y) => x + y.length, 0)); let p = 0; for (const x of a) { r.set(x, p); p += x.length; } return r; };
const sstr = (b: Uint8Array | string) => { const x = typeof b === "string" ? utf8(b) : b; return cat(u32(x.length), x); };
const mpint = (b: Uint8Array) => { let i = 0; while (i < b.length - 1 && b[i] === 0) i++; const x = b.subarray(i); return sstr(x[0] & 0x80 ? cat(new Uint8Array([0]), x) : x); };
const fromJwk = (s0: string) => Uint8Array.from(atob(s0.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s0.length + 3) % 4)), (c) => c.charCodeAt(0));
function opensshPrivate(type: string, pubBlob: Uint8Array, privFields: Uint8Array, comment: string) {
  const check = crypto.getRandomValues(new Uint8Array(4));
  let body = cat(check, check, privFields, sstr(comment));
  const pad: number[] = [];
  for (let i = 1; (body.length + pad.length) % 8; i++) pad.push(i);
  body = cat(body, new Uint8Array(pad));
  const blob = cat(utf8("openssh-key-v1\0"), sstr("none"), sstr("none"), sstr(""), u32(1), sstr(pubBlob), sstr(body));
  void type;
  return `-----BEGIN OPENSSH PRIVATE KEY-----\n${b64(blob).replace(/(.{70})/g, "$1\n").replace(/\n$/, "")}\n-----END OPENSSH PRIVATE KEY-----\n`;
}
async function sshKey(kind: string, comment: string) {
  if (kind === "ed25519") {
    let kp: CryptoKeyPair;
    try { kp = (await crypto.subtle.generateKey({ name: "Ed25519" }, true, ["sign", "verify"])) as CryptoKeyPair; }
    catch { throw new Error(km("This browser can't make Ed25519 keys yet. Try RSA, or a current Chrome, Edge, Firefox or Safari.")); }
    const pub = new Uint8Array(await crypto.subtle.exportKey("raw", kp.publicKey));
    const pk8 = new Uint8Array(await crypto.subtle.exportKey("pkcs8", kp.privateKey));
    const seed = pk8.subarray(pk8.length - 32);
    const pubBlob = cat(sstr("ssh-ed25519"), sstr(pub));
    return { pub: `ssh-ed25519 ${b64(pubBlob)} ${comment}`, priv: opensshPrivate("ssh-ed25519", pubBlob, cat(sstr("ssh-ed25519"), sstr(pub), sstr(cat(seed, pub))), comment) };
  }
  const kp = (await crypto.subtle.generateKey({ name: "RSASSA-PKCS1-v1_5", modulusLength: +kind, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" }, true, ["sign", "verify"])) as CryptoKeyPair;
  const j = await crypto.subtle.exportKey("jwk", kp.privateKey);
  const [n, e, d, p, q, qi] = [j.n!, j.e!, j.d!, j.p!, j.q!, j.qi!].map(fromJwk);
  const pubBlob = cat(sstr("ssh-rsa"), mpint(e), mpint(n));
  return { pub: `ssh-rsa ${b64(pubBlob)} ${comment}`, priv: opensshPrivate("ssh-rsa", pubBlob, cat(sstr("ssh-rsa"), mpint(n), mpint(e), mpint(d), mpint(qi), mpint(p), mpint(q)), comment) };
}

async function fingerprint(pubLine: string) {
  const blob = Uint8Array.from(atob(pubLine.split(" ")[1]), (c) => c.charCodeAt(0));
  return `SHA256:${b64(new Uint8Array(await crypto.subtle.digest("SHA-256", blob as BufferSource))).replace(/=+$/, "")}`;
}

export const SECURITY_TOOLS: KitTool[] = [
  s({ slug: "password-generator", name: "Password Generator", desc: "Strong random passwords with an entropy estimate", featured: true, live: false, opts: [nm("len", "Length", 20, 4, 256), tog("lower", "Lowercase", true), tog("upper", "Uppercase", true), tog("digits", "Digits", true), tog("symbols", "Symbols", true), tog("ambig", "Avoid look-alikes (l, 1, O, 0)", true), nm("n", "How many", 5, 1, 100)], run: ({ o }) => {
    let pool = Object.entries(SETS).filter(([k]) => o[k]).map(([, v]) => v).join("");
    if (o.ambig) pool = pool.replace(AMBIG, "");
    if (!pool) return { error: km("Pick at least one character set.") };
    const len = Math.floor(+o.len);
    // A cleared field arrives as NaN: an empty password never has every set, and the loop below would never end.
    if (!(len >= 1)) return { error: km("Choose a length, from 4 to 256.") };
    const one = () => { for (;;) { const p = Array.from({ length: len }, () => pool[rand(pool.length)]).join(""); if (Object.entries(SETS).filter(([k]) => o[k]).every(([, set]) => [...p].some((c) => set.includes(c))) || len < 4) return p; } };
    const bits = len * Math.log2(pool.length);
    return { parts: [{ stats: [[km("Entropy"), km("{n|one:# bit|other:# bits}", { n: fmt(bits, 0) })], [km("Strength"), entropyNote(bits)], [km("Time to guess at 10¹⁰/s"), crackTime(bits)]] }, Array.from({ length: +o.n }, one).join("\n")] };
  } }),
  s({ slug: "passphrase-generator", name: "Passphrase Generator", desc: "Memorable multi-word passphrases", live: false, opts: [nm("words", "Words", 6, 3, 20), tx("sep", "Separator", "-"), tog("cap", "Capitalize words"), tog("num", "Add a number"), nm("n", "How many", 5, 1, 50)], run: ({ o }) => {
    const one = () => { let w = Array.from({ length: +o.words }, () => WORDS[rand(WORDS.length)]); if (o.cap) w = w.map((x) => x[0].toUpperCase() + x.slice(1)); if (o.num) w[rand(w.length)] += rand(10); return w.join(String(o.sep)); };
    const bits = +o.words * Math.log2(WORDS.length) + (o.num ? Math.log2(10 * +o.words) : 0);
    return { parts: [{ stats: [[km("Entropy"), km("{n|one:# bit|other:# bits}", { n: fmt(bits, 0) })], [km("Strength"), entropyNote(bits)], [km("Word list"), km("{n|one:# word|other:# words}", { n: WORDS.length })]] }, Array.from({ length: +o.n }, one).join("\n")] };
  } }),
  s({ slug: "password-strength-checker", name: "Password Strength Checker", desc: "How strong a password is, checked on this device only", input: "text", sample: "Summer2026!", run: ({ text }) => {
    const p = text;
    let pool = 0; if (/[a-z]/.test(p)) pool += 26; if (/[A-Z]/.test(p)) pool += 26; if (/\d/.test(p)) pool += 10; if (/[^\w]/.test(p)) pool += 33;
    let bits = [...p].length * Math.log2(Math.max(pool, 1));
    const issues: string[] = [];
    if (p.length < 12) issues.push(km("Shorter than 12 characters"));
    if (/(.)\1{2,}/.test(p)) { issues.push(km("Repeated characters")); bits -= 10; }
    if (/(0123|1234|2345|3456|4567|5678|6789|abcd|qwer|asdf|zxcv)/i.test(p)) { issues.push(km("Keyboard or number sequence")); bits -= 15; }
    if (/(password|passw0rd|letmein|welcome|admin|qwerty|iloveyou|monkey|dragon)/i.test(p)) { issues.push(km("Contains a very common password")); bits = Math.min(bits, 20); }
    if (/(19|20)\d{2}/.test(p)) { issues.push(km("Contains a year")); bits -= 8; }
    if (/^[A-Z][a-z]+\d+[^\w]?$/.test(p)) { issues.push(km("Word + number + symbol pattern (guessed early)")); bits -= 12; }
    bits = Math.max(0, bits);
    return { parts: [{ stats: [[km("Strength"), entropyNote(bits)], [km("Estimated entropy"), km("{n|one:# bit|other:# bits}", { n: fmt(bits, 0) })], [km("Time to guess at 10¹⁰/s"), crackTime(bits)], [km("Length"), [...p].length]] }, issues.length ? km("Weak spots:\n{list}", { list: `• ${issues.join("\n• ")}` }) : km("No common weak spots found.")] };
  } }),
  s({ slug: "random-string", name: "Random String Generator", desc: "Random strings from any character set", live: false, opts: [nm("len", "Length", 32, 1, 4096), sel("set", "Characters", [["alnum", "Letters and digits"], ["alpha", "Letters"], ["lower", "Lowercase + digits"], ["hex", "Hex"], ["digits", "Digits"], ["custom", "Custom"]]), tx("custom", "Custom characters", "ABCDEF123"), nm("n", "How many", 5, 1, 1000)], run: ({ o }) => { const set = { alnum: SETS.lower + SETS.upper + SETS.digits, alpha: SETS.lower + SETS.upper, lower: SETS.lower + SETS.digits, hex: "0123456789abcdef", digits: SETS.digits, custom: String(o.custom) }[String(o.set) as "alnum"]; if (!set) return { error: km("Add some characters.") }; return Array.from({ length: +o.n }, () => Array.from({ length: +o.len }, () => set[rand(set.length)]).join("")).join("\n"); } }),
  s({ slug: "secret-generator", name: "Secret Key Generator", desc: "256-bit keys as hex, Base64 or Base64URL (for JWT, sessions, APIs)", live: false, opts: [sel("bits", "Size", [["128", "128-bit"], ["256", "256-bit"], ["384", "384-bit"], ["512", "512-bit"]], "256"), sel("as", "Encoding", [["hex", "Hex"], ["b64", "Base64"], ["b64url", "Base64URL"]]), nm("n", "How many", 3, 1, 100)], run: ({ o }) => Array.from({ length: +o.n }, () => { const k = crypto.getRandomValues(new Uint8Array(+o.bits / 8)); return o.as === "hex" ? hex(k) : o.as === "b64" ? b64(k) : b64(k).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""); }).join("\n") }),
  s({ slug: "random-hex", name: "Random Hex Generator", desc: "Random hex strings of any length", live: false, opts: [nm("bytes", "Bytes", 16, 1, 1024), tog("upper", "Uppercase"), nm("n", "How many", 5, 1, 1000)], run: ({ o }) => Array.from({ length: +o.n }, () => { const h0 = hex(crypto.getRandomValues(new Uint8Array(+o.bytes))); return o.upper ? h0.toUpperCase() : h0; }).join("\n") }),
  s({ slug: "random-base64", name: "Random Base64 Generator", desc: "Random bytes as Base64, standard or URL-safe", live: false, opts: [nm("bytes", "Bytes", 32, 1, 4096), nm("n", "How many", 5, 1, 1000), tog("url", "URL-safe (- and _ instead of + and /)"), tog("nopad", "No = padding")], run: ({ o }) => Array.from({ length: +o.n }, () => { let v = b64(crypto.getRandomValues(new Uint8Array(+o.bytes))); if (o.url) v = v.replace(/\+/g, "-").replace(/\//g, "_"); if (o.nopad) v = v.replace(/=+$/, ""); return v; }).join("\n") }),
  s({ slug: "pin-generator", name: "PIN Generator", desc: "Random PINs that avoid easy patterns", live: false, opts: [nm("len", "Digits", 4, 3, 12), tog("avoid", "Avoid 1234, 0000 and similar", true), nm("n", "How many", 10, 1, 1000)], run: ({ o }) => {
    // A cleared, zero or negative length gives an empty PIN, which is "easy" (it's in 0123…), so the loop would never end.
    if (!(Math.floor(+o.len) >= 1)) return { error: km("Choose how many digits, from 3 to 12.") };
    return Array.from({ length: +o.n }, () => { for (;;) { const p = Array.from({ length: Math.floor(+o.len) }, () => rand(10)).join(""); if (!o.avoid || !(/^(\d)\1+$/.test(p) || "01234567890123".includes(p) || "98765432109876".includes(p) || /^(19|20)\d\d$/.test(p))) return p; } }).join("\n");
  } }),
  s({ slug: "exif-viewer", name: "EXIF Viewer", desc: "See exactly what your photos reveal: camera, time, GPS", input: "file", accept: "image/jpeg,image/png,image/webp,.heic", run: async ({ files }) => {
    const x = readExif(await files[0].arrayBuffer());
    const rows = Object.entries(x).map(([k, v]) => [k, Array.isArray(v) ? v.map((y) => (typeof y === "number" ? +y.toFixed(4) : y)).join(", ") : String(v)]);
    if (!rows.length) return { stats: [["EXIF", km("None found")], [km("File"), files[0].name]], note: km("This image carries no EXIF block.") };
    const risky = ["GPSPosition", "BodySerialNumber", "CameraOwnerName", "LensSerialNumber", "DateTimeOriginal"].filter((k) => k in x);
    return { parts: [{ stats: [[km("Fields"), rows.length], [km("Location"), (x.GPSPosition as string) ?? km("Not included")], [km("Camera"), [x.Make, x.Model].filter(Boolean).join(" ") || "—"], [km("Taken"), (x.DateTimeOriginal as string) ?? "—"]], note: risky.length ? km("Privacy-sensitive: {fields}. The EXIF Remover takes them out.", { fields: risky.join(", ") }) : undefined }, { table: { head: [km("Field"), km("Value")], rows } }] };
  } }),
  s({ slug: "exif-remover", name: "EXIF Remover", desc: "Remove location, camera and other hidden details from photos, all of them or the ones you choose, without recompressing", input: "files", accept: "image/jpeg,image/png,image/webp", opts: [
    sel("what", "Remove", [["all", "Everything (location, camera, dates, names, comments)"], ["gps", "Only the location"], ["pick", "Let me choose"]]),
    ...EXIF_PARTS.map(([k, label]) => ({ ...tog(`x_${k}`, label, k !== "dates" && k !== "software"), when: { key: "what", is: ["pick"] }, ...(k === "thumb" ? { help: "A small copy of the photo inside the file. Some cameras and apps don't update it, so it can still show what was cropped or blurred." } : {}) })),
    { ...tog("icc", "Keep the colour profile", true), when: { key: "what", is: ["all"] }, help: "Without it, wide-colour photos (an iPhone's Display P3) look duller. It says nothing about you." },
  ], run: async ({ files, o }) => {
    const parts = new Set<ExifPart>(o.what === "gps" ? ["gps"] : o.what === "pick" ? EXIF_PARTS.map(([k]) => k).filter((k) => o[`x_${k}`]) : []);
    if (o.what === "pick" && !parts.size) return { error: km("Choose at least one kind of detail to remove.") };
    const out = await Promise.all(files.map(async (f) => {
      const buf = await f.arrayBuffer();
      const head = new Uint8Array(buf.slice(0, 4));
      let bytes: Uint8Array | null = null, type = f.type || "image/png";
      if (o.what !== "all") { bytes = scrubImage(buf, parts); type = head[0] === 0xff ? "image/jpeg" : head[0] === 0x89 ? "image/png" : "image/webp"; }
      else if (head[0] === 0xff && head[1] === 0xd8) { bytes = stripJpeg(buf, o.icc !== false); type = "image/jpeg"; }
      else if (head[0] === 0x89 && head[1] === 0x50) { bytes = stripPng(buf, o.icc !== false); type = "image/png"; }
      else { bytes = stripWebp(buf, o.icc !== false); type = "image/webp"; }
      let blob: Blob;
      if (bytes) blob = new Blob([bytes as BlobPart], { type });
      else {
        // Others: redraw, which drops all metadata.
        const { decode } = await import("./lib/img");
        const bmp = await decode(f);
        const c = new OffscreenCanvas(bmp.width, bmp.height);
        c.getContext("2d")!.drawImage(bmp, 0, 0);
        blob = await c.convertToBlob({ type: f.type || "image/png", quality: 0.95 });
      }
      // What went: the fields the viewer could read before and can't now.
      let gone: string[] = [];
      try { const before = readExif(buf), after = bytes ? readExif(bytes.buffer as ArrayBuffer) : {}; gone = Object.keys(before).filter((k) => !(k in after) && !/^GPS(?!Position)/.test(k)); } catch { /* unreadable: say nothing */ }
      return { name: f.name, blob, detail: gone.length ? (gone.length > 6 ? km("Removed {fields} and {n} more", { fields: gone.slice(0, 6).join(", "), n: gone.length - 6 }) : km("Removed {fields}", { fields: gone.join(", ") })) : km("No EXIF fields left to remove") };
    }));
    const what = o.what === "gps" ? km("the location") : o.what === "pick" ? EXIF_PARTS.filter(([k]) => parts.has(k)).map(([, l]) => l.toLowerCase()).join(", ") : km("all metadata");
    return { files: out.map((x) => ({ ...x, name: x.name.replace(/(\.\w+)$/, "-clean$1") })), zip: "clean-photos.zip", note: km("Removed {what}. JPEG, PNG and WebP keep their exact pixels; only metadata is removed.", { what }) };
  } }),
  s({ slug: "exif-editor", name: "EXIF Editor", desc: "Write the author, copyright, caption, date taken or location into photos, without recompressing", keywords: "metadata edit photo date gps location artist copyright", input: "files", accept: "image/jpeg,image/png,image/webp", opts: [
    tx("artist", "Author", ""), tx("copyright", "Copyright", ""), tx("desc", "Caption", ""),
    { ...tx("date", "Date taken", ""), help: "Like 2024-05-06 14:30. Sets the taken, digitised and modified dates. Empty leaves them as they are." },
    sel("gps", "Location", [["keep", "Leave as it is"], ["remove", "Remove it"], ["set", "Set it"]]),
    { ...tx("lat", "Latitude", ""), when: { key: "gps", is: ["set"] }, help: "Decimal degrees, south negative, like 28.6139." },
    { ...tx("lng", "Longitude", ""), when: { key: "gps", is: ["set"] }, help: "Decimal degrees, west negative, like 77.2090." },
  ], run: async ({ files, o }) => {
    const e: ExifEdits = {}, did: string[] = [];
    for (const k of ["artist", "copyright", "desc"] as const) { const v = String(o[k] ?? "").trim(); if (v) { e[k] = v; did.push({ artist: km("author"), copyright: km("copyright"), desc: km("caption") }[k]); } }
    const dt = String(o.date ?? "").trim();
    if (dt) { const v = exifDate(dt); if (!v) return { error: km("\"{date}\" isn't a date. Write it like 2024-05-06 or 2024-05-06 14:30.", { date: dt }) }; e.date = v; did.push(km("date taken")); }
    if (o.gps === "remove") { e.gps = "remove"; did.push(km("location removed")); }
    else if (o.gps === "set") {
      const lat = Number(String(o.lat).trim()), lng = Number(String(o.lng).trim());
      if (!String(o.lat).trim() || !Number.isFinite(lat) || Math.abs(lat) > 90) return { error: km("Latitude is a number from -90 to 90, like 28.6139.") };
      if (!String(o.lng).trim() || !Number.isFinite(lng) || Math.abs(lng) > 180) return { error: km("Longitude is a number from -180 to 180, like 77.2090.") };
      e.gps = { lat, lng }; did.push(km("location {lat}, {lng}", { lat, lng }));
    }
    if (!did.length) return { error: km("Fill in at least one detail to write.") };
    const out = [];
    for (const f of files) {
      const r = editImage(await f.arrayBuffer(), e);
      if (typeof r === "string") return { error: `${f.name}: ${r}` };
      const h = r[0];
      out.push({ name: f.name.replace(/(\.\w+)?$/, (x) => `-edited${x}`), blob: new Blob([r as BlobPart], { type: h === 0xff ? "image/jpeg" : h === 0x89 ? "image/png" : "image/webp" }) });
    }
    return { files: out, zip: "edited-photos.zip", note: km("Wrote {list}. The pictures themselves are untouched; other details stay as they were.", { list: did.join(", ") }) };
  } }),
  s({ slug: "text-redactor", name: "Text Redactor", desc: "Black out emails, phone numbers, cards, IDs and names you list", input: "text", sample: "Hi, I'm Ada Lovelace (ada@example.com, +44 20 7946 0958).\nCard 4111 1111 1111 1111, PAN ABCDE1234F, Aadhaar 2345 6789 0123.\nServer 192.168.1.20", opts: [tog("email", "Emails", true), tog("phone", "Phone numbers", true), tog("card", "Card numbers", true), tog("ids", "PAN, Aadhaar, SSN", true), tog("ip", "IP addresses", true), tx("names", "Names or words (comma separated)", "Ada Lovelace"), sel("style", "Replace with", [["block", "█████"], ["label", "[REDACTED]"], ["type", "[EMAIL], [PHONE]…"]])], run: ({ text, o }) => {
    let t = text, n = 0;
    const rep = (re: RegExp, label: string, keep?: (m: string) => boolean) => { t = t.replace(re, (m) => { if (keep?.(m)) return m; n++; return o.style === "block" ? "█".repeat(Math.min(12, m.length)) : o.style === "type" ? `[${label}]` : "[REDACTED]"; }); };
    for (const w of String(o.names).split(",").map((x) => x.trim()).filter(Boolean)) rep(new RegExp(w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "gi"), "NAME");
    if (o.email) rep(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, "EMAIL");
    // Real card numbers pass the Luhn check; other long numbers (timestamps, references) stay.
    if (o.card) rep(/\b(?:\d[ -]?){13,19}\b/g, "CARD", (m) => !luhn(m));
    if (o.ids) { rep(/\b[A-Z]{5}\d{4}[A-Z]\b/g, "PAN"); rep(/\b[2-9]\d{3}\s?\d{4}\s?\d{4}\b/g, "AADHAAR") /* Aadhaar never starts with 0 or 1 */; rep(/\b\d{3}-\d{2}-\d{4}\b/g, "SSN"); }
    if (o.ip) rep(/\b(?:\d{1,3}\.){3}\d{1,3}\b/g, "IP");
    // A bare run of digits is a phone number only at 10–12 digits; 8-digit dates and amounts stay.
    if (o.phone) rep(/(?<![\d.])(?:\+\d{1,3}[\s.-]?)?(?:\(\d{1,4}\)[\s.-]?)?\d{2,5}[\s.-]?\d{3,4}[\s.-]?\d{3,4}\b/g, "PHONE", (m) => /^\d+$/.test(m) && (m.length < 10 || m.length > 12));
    return { parts: [{ stats: [[km("Redactions"), n]] }, t] };
  } }),
  s({ slug: "jwt-inspect", name: "Token Inspector", desc: "Check a JWT's claims, expiry and signature before trusting it", input: "text", sample: "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjMiLCJyb2xlIjoiYWRtaW4iLCJpYXQiOjE3MDAwMDAwMDAsImV4cCI6MTcwMDAwMzYwMH0.sig", opts: jwtOpts(), run: ({ text, o }) => jwtDecode(text, String(o.secret ?? ""), !!o.b64) }),
  s({ slug: "file-hash", name: "File Hash Checker", desc: "MD5, SHA-1, SHA-256, SHA-384, SHA-512 and CRC32 of any file; compare with an expected hash", input: "files", opts: [tx("expect", "Expected hash (optional)", ""), sel("algo", "Algorithms", [["all", "All of them"], ["MD5", "MD5"], ["SHA-1", "SHA-1"], ["SHA-256", "SHA-256"], ["SHA-384", "SHA-384"], ["SHA-512", "SHA-512"], ["CRC32", "CRC32"]]), sel("enc", "Write hashes as", [["hex", "hex (lower case)"], ["HEX", "HEX (upper case)"], ["b64", "Base64"], ["sri", "Subresource Integrity (sha384-…)"]])], run: async ({ files, o, progress }) => {
    const rows: (string | number)[][] = [];
    let i = 0;
    const fromHex = (h: string) => new Uint8Array((h.match(/../g) ?? []).map((x) => parseInt(x, 16)));
    const show = (algo: string, h: string) => (o.enc === "HEX" ? h.toUpperCase() : o.enc === "b64" ? b64(fromHex(h)) : o.enc === "sri" ? (algo.startsWith("SHA-") && algo !== "SHA-1" ? `${algo.replace("-", "").toLowerCase()}-${b64(fromHex(h))}` : h) : h);
    // The expected hash matches in whichever way it was written: hex in any case, Base64 or an SRI string.
    const e0 = String(o.expect).trim(), e = e0.replace(/^sha(256|384|512)-/i, "");
    const same = (h: string) => !!e && (h === e.toLowerCase() || (e.length % 4 === 0 && /^[A-Za-z0-9+/]+=*$/.test(e) && b64(fromHex(h)) === e));
    for (const f of files) {
      const b0 = new Uint8Array(await f.arrayBuffer());
      const sha = async (a: "SHA-1" | "SHA-256" | "SHA-384" | "SHA-512") => hex(new Uint8Array(await crypto.subtle.digest(a, b0 as BufferSource)));
      const want = (k: string) => o.algo === "all" || o.algo === k || (!o.algo && k !== "SHA-384");
      const hs: [string, string][] = [];
      if (want("MD5")) hs.push(["MD5", md5(b0)]);
      for (const a of ["SHA-1", "SHA-256", "SHA-384", "SHA-512"] as const) if (want(a)) hs.push([a, await sha(a)]);
      if (want("CRC32")) hs.push(["CRC32", crc32(b0)]);
      for (const [k, v] of hs) rows.push([f.name, k, show(k, v), e ? (same(v) ? km("✓ match") : "") : ""]);
      progress(++i / files.length);
    }
    if (e && !rows.some((r) => r[3])) return { parts: [{ table: { head: [km("File"), km("Algorithm"), km("Hash"), km("Match")], rows } }, km("✗ No hash matches the expected one.")] };
    return { table: { head: [km("File"), km("Algorithm"), km("Hash"), km("Match")], rows } };
  } }),
  s({ slug: "encrypt-file", name: "Encrypt File", desc: "Lock any file with a password (AES-256-GCM), in your browser, as an .allkit file or a page that opens in any browser", keywords: "self-opening html password protect file send securely self-decrypting", input: "files", live: false,
    opts: [
      pw("pass"),
      { ...sel("as", "Make", [["page", "A self-opening page (.html): opens in any browser"], ["allkit", "An .allkit file: opens with AllKit"]]), help: "The page needs no app: the recipient opens it in a browser and types the password." },
      { ...tx("hint", "Password hint on the page (optional)", "", "Our usual one plus the year"), when: { key: "as", is: ["page"] } },
      { ...tog("showName", "Show the file's name before it's opened"), when: { key: "as", is: ["page"] } },
    ],
    run: async ({ files, o, progress, signal }) => {
      const page = o.as !== "allkit", out = [];
      let i = 0;
      for (const f of files) {
        signal?.throwIfAborted(); const p = (x: number) => {signal?.throwIfAborted();progress((i + x) / files.length);signal?.throwIfAborted()};
        out.push(page
          ? { name: `${f.name.replace(/\.[^.]+$/, "") || f.name} (locked).html`, blob: await selfOpeningPage(f, f.name, String(o.pass), { hint: String(o.hint ?? ""), showName: !!o.showName }, p) }
          : { name: `${f.name}.allkit`, blob: await encryptFile(f, String(o.pass), p) });
        progress(++i / files.length);
      }
      return { files: out, zip: "encrypted.zip", note: page
        ? km("Send the .html file: it opens in any browser with the password. Email previews block it, so the recipient saves it first. Keep the password safe: without it the file can't be opened.")
        : km("Keep the password safe: without it the file can't be opened.") };
    } }),
  s({ slug: "decrypt-file", name: "Decrypt File", desc: "Open an .allkit file, or a self-opening page, with its password", input: "files", accept: ".allkit,.nopload,.html,.htm", live: false, opts: [pw("pass")], run: async ({ files, o, progress, signal }) => { const out = []; let i = 0; for (const f of files) { signal?.throwIfAborted(); const p = (x: number) => {signal?.throwIfAborted();progress((i + x) / files.length);signal?.throwIfAborted()}; out.push(/\.html?$/i.test(f.name) ? await openSelfOpening(f, String(o.pass), p) : { name: f.name.replace(/\.(allkit|nopload)$/, ""), blob: await decryptFile(f, String(o.pass), p) }); i++; } return { files: out, zip: "decrypted.zip" }; } }),
  s({ slug: "encrypt-text", name: "Encrypt Text", desc: "Turn a message into password-protected text (AES-256-GCM) you can paste anywhere", input: "text", live: false, actionLabel: "Encrypt", sample: "Meet at the café at 6.", opts: [pw("pass"), pw("pass2", "Password again"), sel("as", "Output", [["b64", "Base64 (one line)"], ["url", "URL-safe (for links)"], ["block", "Block with header (for email)"]])], run: async ({ text, o }) => {
    if (!String(o.pass)) return { error: km("Choose a password.") };
    if (String(o.pass2) && o.pass2 !== o.pass) return { error: km("The two passwords don't match.") };
    if (!text) return { error: km("Type the message to encrypt.") };
    const raw = b64(await encrypt(utf8(text), String(o.pass)));
    const out = o.as === "url" ? raw.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "") : o.as === "block" ? `-----BEGIN ALLKIT MESSAGE-----\n${raw.replace(/(.{64})/g, "$1\n").trim()}\n-----END ALLKIT MESSAGE-----` : raw;
    return { parts: [{ text: out, name: "message.txt" }, { stats: [[km("Cipher"), km("AES-256-GCM, key from PBKDF2-SHA-256")], [km("Password strength"), String(o.pass).length >= 14 ? km("Long ✓") : km("Short ({n|one:# character|other:# characters}): 14 or more is safer", { n: String(o.pass).length })]] }] };
  } }),
  s({ slug: "decrypt-text", name: "Decrypt Text", desc: "Read text made with Encrypt Text, using its password (Base64, URL-safe or block form)", input: "text", live: false, actionLabel: "Decrypt", sample: "", opts: [pw("pass")], run: async ({ text, o }) => {
    const body = text.replace(/-----(BEGIN|END) (ALLKIT|NOPLOAD) MESSAGE-----/g, "").replace(/\s+/g, "").replace(/-/g, "+").replace(/_/g, "/");
    if (!body) return { error: km("Paste the encrypted text first.") };
    if (!String(o.pass)) return { error: km("Enter the password.") };
    let bytes0: Uint8Array; try { bytes0 = Uint8Array.from(atob(body + "===".slice((body.length + 3) % 4)), (c) => c.charCodeAt(0)); } catch { return { error: km("That isn't text made by Encrypt Text: it should be Base64 letters and digits.") }; }
    return new TextDecoder().decode(await decrypt(bytes0, String(o.pass)));
  } }),
  s({ slug: "totp-generator", name: "TOTP Code Generator", desc: "Two-factor codes from a secret, plus a setup QR code", opts: [tx("secret", "Secret (Base32)", "JBSWY3DPEHPK3PXP"), tx("label", "Account", "you@example.com"), tx("issuer", "Issuer", "AllKit"), own(sel("digits", "Digits", ["6", "8"]), { kind: "number", min: 4, max: 10, default: "7" }), own(sel("period", "Period", [["30", "30 seconds"], ["60", "60 seconds"]]), { kind: "number", min: 5, max: 3600, unit: "s", default: "45" }), sel("algo", "Algorithm", [["SHA-1", "SHA-1 (most apps)"], ["SHA-256", "SHA-256"], ["SHA-512", "SHA-512"]])], run: async ({ o }) => {
    const step = +o.period, dg = +o.digits, a = o.algo as "SHA-1";
    const now = Date.now();
    const left = step - Math.floor(now / 1000) % step;
    const uri = `otpauth://totp/${encodeURIComponent(`${o.issuer}:${o.label}`)}?secret=${String(o.secret).replace(/\s/g, "").toUpperCase()}&issuer=${encodeURIComponent(String(o.issuer))}&digits=${dg}&period=${step}&algorithm=${a.replace("-", "")}`;
    return { parts: [{ stats: [[km("Current code"), await totp(String(o.secret), step, dg, a, now)], [km("Valid for"), `${left} s`], [km("Next code"), await totp(String(o.secret), step, dg, a, now + step * 1000)], [km("Previous code"), await totp(String(o.secret), step, dg, a, now - step * 1000)]], note: km("Change any field to refresh. Codes use this device's clock.") }, { svg: qrSvg(uri, { scale: 6 }), name: "totp-setup.svg" }, uri] };
  } }),
  s({ slug: "totp-secret-generator", name: "2FA Secret Generator", desc: "A fresh random Base32 secret for TOTP apps, with the setup link and QR code", live: false, actionLabel: "Make a secret", opts: [sel("bits", "Size", [["160", "160-bit (standard)"], ["256", "256-bit"]]), tx("label", "Account", "you@example.com"), tx("issuer", "Issuer", "My App"), tog("group", "Show in groups of 4 (easier to type)", true)], run: ({ o }) => {
    const sec = base32(crypto.getRandomValues(new Uint8Array(+o.bits / 8))).replace(/=+$/, "");
    const uri = `otpauth://totp/${encodeURIComponent(String(o.issuer))}:${encodeURIComponent(String(o.label))}?secret=${sec}&issuer=${encodeURIComponent(String(o.issuer))}&algorithm=SHA1&digits=6&period=30`;
    return { parts: [{ text: o.group ? sec.replace(/(.{4})(?=.)/g, "$1 ") : sec, name: "secret.txt" }, { svg: qrSvg(uri, { scale: 6 }), name: "2fa-setup.svg" }, { text: uri }] };
  } }),
  s({ slug: "key-pair-generator", name: "Key Pair Generator", desc: "ECDSA, Ed25519 or RSA key pairs as PEM", live: false, opts: [sel("kind", "Type", [["p256", "ECDSA P-256"], ["p384", "ECDSA P-384"], ["ed25519", "Ed25519"], ["rsa2048", "RSA 2048"], ["rsa4096", "RSA 4096"]])], run: async ({ o }) => {
    const k = String(o.kind);
    const alg = k.startsWith("p") ? { name: "ECDSA", namedCurve: k === "p256" ? "P-256" : "P-384" } : k === "ed25519" ? { name: "Ed25519" } : { name: "RSASSA-PKCS1-v1_5", modulusLength: +k.slice(3), publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" };
    let kp: CryptoKeyPair;
    try { kp = (await crypto.subtle.generateKey(alg as EcKeyGenParams, true, ["sign", "verify"])) as CryptoKeyPair; } catch { return { error: km("This browser can't generate that key type.") }; }
    const priv = pem("PRIVATE KEY", await crypto.subtle.exportKey("pkcs8", kp.privateKey)), pub = pem("PUBLIC KEY", await crypto.subtle.exportKey("spki", kp.publicKey));
    return { parts: [{ text: pub, name: "public.pem" }, { text: priv, name: "private.pem" }] };
  } }),
  s({ slug: "ssh-key-generator", name: "SSH Key Generator", desc: "Ed25519 or RSA keys in OpenSSH format, ready for ~/.ssh", live: false, opts: [sel("kind", "Type", [["ed25519", "Ed25519 (recommended)"], ["3072", "RSA 3072"], ["4096", "RSA 4096"]]), tx("comment", "Comment", "you@laptop")], run: async ({ o }) => { const k = await sshKey(String(o.kind), String(o.comment)); const fp = await fingerprint(k.pub); const base = o.kind === "ed25519" ? "id_ed25519" : "id_rsa"; return { parts: [{ stats: [[km("Fingerprint"), fp]] }, { text: k.pub, name: `${base}.pub` }, { text: k.priv, name: base }] }; } }),
  s({ slug: "rsa-key-generator", name: "RSA Key Generator", desc: "RSA public and private keys (PKCS#8 / SPKI PEM)", live: false, opts: [sel("bits", "Size", [["2048", "2048"], ["3072", "3072"], ["4096", "4096"]]), sel("use", "Use", [["sign", "Signing (RSASSA)"], ["enc", "Encryption (RSA-OAEP)"]])], run: async ({ o }) => { const kp = (await crypto.subtle.generateKey(o.use === "enc" ? { name: "RSA-OAEP", modulusLength: +o.bits, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" } : { name: "RSASSA-PKCS1-v1_5", modulusLength: +o.bits, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" }, true, o.use === "enc" ? ["encrypt", "decrypt"] : ["sign", "verify"])) as CryptoKeyPair; return { parts: [{ text: pem("PUBLIC KEY", await crypto.subtle.exportKey("spki", kp.publicKey)), name: "public.pem" }, { text: pem("PRIVATE KEY", await crypto.subtle.exportKey("pkcs8", kp.privateKey)), name: "private.pem" }] }; } }),
  s({ slug: "hmac-signature-verifier", name: "Webhook Signature Verifier", desc: "Check an HMAC webhook signature, SHA-256 or another hash (Stripe, GitHub, Razorpay style)", input: "text", sample: '{"event":"payment.captured","amount":5000}', opts: [tx("secret", "Signing secret", "whsec_test"), tx("sig", "Signature header value", ""), sel("enc", "Signature encoding", [["hex", "Hex"], ["b64", "Base64"]]), sel("alg", "Hash", [["SHA-256", "SHA-256"], ["SHA-1", "SHA-1 (older webhooks)"], ["SHA-384", "SHA-384"], ["SHA-512", "SHA-512"]])], run: async ({ text, o }) => {
    const alg = (["SHA-1", "SHA-384", "SHA-512"].includes(String(o.alg)) ? String(o.alg) : "SHA-256") as "SHA-1" | "SHA-256" | "SHA-384" | "SHA-512";
    // Stripe sends "t=<time>,v1=<sig>[,v1=…]" and signs "<time>.<body>".
    const raw = String(o.sig).trim(), t = raw.match(/(?:^|,)\s*t=(\d+)/)?.[1], v1 = [...raw.matchAll(/(?:^|,)\s*v1=([^,\s]+)/g)].map((x) => x[1]);
    const m0 = await hmac(alg, utf8(String(o.secret)), utf8(t && v1.length ? `${t}.${text}` : text)); const expect = o.enc === "hex" ? hex(m0) : b64(m0);
    const got = t && v1.length ? v1 : raw ? [raw.replace(/^(sha(1|256|384|512)|v1)=/i, "")] : [];
    // Hex is case-insensitive (some senders upper-case it); Base64 is not.
    const ok = got.some((g) => (o.enc === "hex" ? g.toLowerCase() : g) === expect);
    return { stats: [[km("Expected signature"), expect], [km("Match"), got.length ? (ok ? km("Yes ✓") : km("No ✗")) : km("Paste a signature to compare")]] };
  } }),
  s({ slug: "luhn-checker", name: "Card Number Validator (Luhn)", desc: "Check a card or IMEI number's checksum and network, on this device", input: "text", sample: "4111 1111 1111 1111", run: ({ text }) => { const d0 = text.replace(/\D/g, ""); let sum = 0; [...d0].reverse().forEach((c, i) => { let x = +c; if (i % 2) { x *= 2; if (x > 9) x -= 9; } sum += x; }); const net = /^4/.test(d0) ? "Visa" : /^(5[1-5]|2[2-7])/.test(d0) ? "Mastercard" : /^3[47]/.test(d0) ? "American Express" : /^(60|65|81|82|508)/.test(d0) ? "RuPay / Discover" : /^35/.test(d0) ? "JCB" : /^3(0[0-5]|[68])/.test(d0) ? "Diners" : km("Unknown"); return { stats: [[km("Checksum"), d0.length > 1 && sum % 10 === 0 ? km("Valid ✓") : km("Invalid ✗")], [km("Network"), net], [km("Digits"), d0.length]], note: km("Only the checksum is checked; nothing is sent anywhere.") }; } }),
];

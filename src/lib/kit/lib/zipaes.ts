// Password ZIPs: WinZip AES-256 (AE-1, the format 7-Zip, WinZip, WinRAR, Keka
// and The Unarchiver open) and the old ZipCrypto (opens in Windows Explorer
// and macOS Archive Utility, but is weak). Key derivation and the MAC use
// WebCrypto; AES-256 counter mode is done here because the ZIP counter is
// little-endian and WebCrypto's is big-endian. Each file is held in memory
// while it is locked, so the archive is limited like zipstream's.
import { ZipTooLargeError } from "../../zipstream";
import { crc32Update } from "./hash";
export { ZipTooLargeError };

export type LockEntry = { name: string; blob: Blob; level?: 0 | 1 | 6 | 9; time?: number };
export type LockMode = "aes" | "zipcrypto";

const LIMIT = 0xffffffff - 64 * 1024 * 1024;

// ---- AES-256, encrypt direction only ----
const SBOX = new Uint8Array(256);
(() => {
  let p = 1, q = 1;
  do {
    p = p ^ ((p << 1) & 0xff) ^ (p & 0x80 ? 0x1b : 0);
    q ^= q << 1; q ^= q << 2; q ^= q << 4; q &= 0xff; if (q & 0x80) q ^= 0x09;
    const x = q ^ ((q << 1) | (q >> 7)) ^ ((q << 2) | (q >> 6)) ^ ((q << 3) | (q >> 5)) ^ ((q << 4) | (q >> 4));
    SBOX[p] = (x ^ 0x63) & 0xff;
  } while (p !== 1);
  SBOX[0] = 0x63;
})();
const xt = (a: number) => ((a << 1) ^ (a & 0x80 ? 0x1b : 0)) & 0xff;

function expandKey(key: Uint8Array): Uint8Array {
  const nk = 8, rounds = 14, w = new Uint8Array(16 * (rounds + 1));
  w.set(key);
  let rcon = 1;
  for (let i = nk; i < 4 * (rounds + 1); i++) {
    const t = w.slice((i - 1) * 4, i * 4);
    if (i % nk === 0) {
      const f = t[0]; t[0] = SBOX[t[1]] ^ rcon; t[1] = SBOX[t[2]]; t[2] = SBOX[t[3]]; t[3] = SBOX[f];
      rcon = xt(rcon);
    } else if (i % nk === 4) for (let j = 0; j < 4; j++) t[j] = SBOX[t[j]];
    for (let j = 0; j < 4; j++) w[i * 4 + j] = w[(i - nk) * 4 + j] ^ t[j];
  }
  return w;
}

function encryptBlock(w: Uint8Array, input: Uint8Array, out: Uint8Array) {
  const s = new Uint8Array(16), t = new Uint8Array(16);
  for (let i = 0; i < 16; i++) s[i] = input[i] ^ w[i];
  for (let r = 1; r <= 14; r++) {
    // SubBytes + ShiftRows
    for (let c = 0; c < 4; c++) for (let row = 0; row < 4; row++) t[c * 4 + row] = SBOX[s[((c + row) & 3) * 4 + row]];
    if (r < 14) {
      for (let c = 0; c < 4; c++) {
        const a0 = t[c * 4], a1 = t[c * 4 + 1], a2 = t[c * 4 + 2], a3 = t[c * 4 + 3];
        s[c * 4] = xt(a0) ^ xt(a1) ^ a1 ^ a2 ^ a3;
        s[c * 4 + 1] = a0 ^ xt(a1) ^ xt(a2) ^ a2 ^ a3;
        s[c * 4 + 2] = a0 ^ a1 ^ xt(a2) ^ xt(a3) ^ a3;
        s[c * 4 + 3] = xt(a0) ^ a0 ^ a1 ^ a2 ^ xt(a3);
      }
    } else s.set(t);
    for (let i = 0; i < 16; i++) s[i] ^= w[r * 16 + i];
  }
  out.set(s);
}

/** AES-256 in the ZIP's counter mode: 16-byte little-endian counter starting at 1. Same call encrypts and decrypts. */
export function aesCtrZip(key: Uint8Array, data: Uint8Array): Uint8Array {
  const w = expandKey(key), ctr = new Uint8Array(16), ks = new Uint8Array(16), out = new Uint8Array(data.length);
  for (let off = 0; off < data.length; off += 16) {
    for (let i = 0; i < 16; i++) { ctr[i] = (ctr[i] + 1) & 255; if (ctr[i] !== 0) break; }
    encryptBlock(w, ctr, ks);
    const n = Math.min(16, data.length - off);
    for (let i = 0; i < n; i++) out[off + i] = data[off + i] ^ ks[i];
  }
  return out;
}

const sub = () => crypto.subtle;
const buf = (u: Uint8Array) => u as unknown as BufferSource;

export async function aesDerive(pass: string, salt: Uint8Array) {
  const base = await sub().importKey("raw", buf(new TextEncoder().encode(pass)), "PBKDF2", false, ["deriveBits"]);
  const bits = new Uint8Array(await sub().deriveBits({ name: "PBKDF2", hash: "SHA-1", salt: buf(salt), iterations: 1000 }, base, 66 * 8));
  return { enc: bits.slice(0, 32), mac: bits.slice(32, 64), pv: bits.slice(64, 66) };
}

async function mac10(key: Uint8Array, data: Uint8Array) {
  const k = await sub().importKey("raw", buf(key), { name: "HMAC", hash: "SHA-1" }, false, ["sign"]);
  return new Uint8Array(await sub().sign("HMAC", k, buf(data))).slice(0, 10);
}

/** The bytes stored for one AE-1 file: salt, 2-byte password check, encrypted data, 10-byte MAC. */
export async function aesSeal(pass: string, data: Uint8Array): Promise<Uint8Array> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const k = await aesDerive(pass, salt);
  const body = aesCtrZip(k.enc, data), tag = await mac10(k.mac, body);
  const out = new Uint8Array(16 + 2 + body.length + 10);
  out.set(salt); out.set(k.pv, 16); out.set(body, 18); out.set(tag, 18 + body.length);
  return out;
}

// ---- ZipCrypto ----
const CRC_T = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
const crcStep = (c: number, b: number) => (CRC_T[(c ^ b) & 0xff] ^ (c >>> 8)) >>> 0;

export function zipCryptoSeal(pass: string, data: Uint8Array, crc: number): Uint8Array {
  const k = [0x12345678, 0x23456789, 0x34567890];
  const upd = (b: number) => {
    k[0] = crcStep(k[0], b);
    k[1] = (Math.imul((k[1] + (k[0] & 0xff)) >>> 0, 134775813) + 1) >>> 0;
    k[2] = crcStep(k[2], k[1] >>> 24);
  };
  const stream = () => { const t = ((k[2] & 0xffff) | 2) >>> 0; return ((t * (t ^ 1)) >>> 8) & 0xff; };
  for (const b of new TextEncoder().encode(pass)) upd(b);
  const head = crypto.getRandomValues(new Uint8Array(12));
  head[11] = crc >>> 24;
  const out = new Uint8Array(12 + data.length);
  const enc = (b: number, i: number) => { const c = b ^ stream(); upd(b); out[i] = c; };
  head.forEach((b, i) => enc(b, i));
  for (let i = 0; i < data.length; i++) enc(data[i], 12 + i);
  return out;
}

// ---- the archive ----
const u16 = (v: DataView, o: number, x: number) => v.setUint16(o, x, true);
const u32 = (v: DataView, o: number, x: number) => v.setUint32(o, x >>> 0, true);

function dosTime(ms: number) {
  const d = new Date(ms), y = Math.min(2107, Math.max(1980, d.getFullYear()));
  return { time: (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1), date: ((y - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate() };
}

export async function zipEncrypted(entries: LockEntry[], pass: string, mode: LockMode, progress?: (done: number) => void): Promise<Blob> {
  const total = entries.reduce((a, e) => a + e.blob.size, 0);
  if (entries.length > 65535 || total > LIMIT) throw new ZipTooLargeError(`${entries.length} files, ${total} bytes`);
  const { deflateSync } = await import("fflate");
  const parts: BlobPart[] = [], central: Uint8Array[] = [], used = new Set<string>();
  let offset = 0, read = 0;
  for (const e of entries) {
    let name = e.name;
    for (let k = 2; used.has(name.toLowerCase()); k++) name = e.name.replace(/(\.[^./]+)?$/, `-${k}$1`);
    used.add(name.toLowerCase());
    const raw = new Uint8Array(await e.blob.arrayBuffer());
    const crc = (crc32Update(0xffffffff, raw) ^ 0xffffffff) >>> 0;
    let method = 0, body = raw;
    if (e.level) { const z = deflateSync(raw, { level: e.level }); if (z.length < raw.length) { method = 8; body = z; } }
    const stored = mode === "aes" ? await aesSeal(pass, body) : zipCryptoSeal(pass, body, crc);
    const nameB = new TextEncoder().encode(name);
    const extra = new Uint8Array(mode === "aes" ? 11 : 0);
    if (mode === "aes") { const v = new DataView(extra.buffer); u16(v, 0, 0x9901); u16(v, 2, 7); u16(v, 4, 1); extra[6] = 0x41; extra[7] = 0x45; extra[8] = 3; u16(v, 9, method); }
    const dt = dosTime(e.time ?? Date.now()), zmethod = mode === "aes" ? 99 : method, zcrc = crc, need = mode === "aes" ? 51 : 20;
    const lh = new Uint8Array(30 + nameB.length + extra.length), lv = new DataView(lh.buffer);
    u32(lv, 0, 0x04034b50); u16(lv, 4, need); u16(lv, 6, 0x0801); u16(lv, 8, zmethod); u16(lv, 10, dt.time); u16(lv, 12, dt.date);
    u32(lv, 14, zcrc); u32(lv, 18, stored.length); u32(lv, 22, raw.length); u16(lv, 26, nameB.length); u16(lv, 28, extra.length);
    lh.set(nameB, 30); lh.set(extra, 30 + nameB.length);
    const ch = new Uint8Array(46 + nameB.length + extra.length), cv = new DataView(ch.buffer);
    u32(cv, 0, 0x02014b50); u16(cv, 4, 63); u16(cv, 6, need); u16(cv, 8, 0x0801); u16(cv, 10, zmethod); u16(cv, 12, dt.time); u16(cv, 14, dt.date);
    u32(cv, 16, zcrc); u32(cv, 20, stored.length); u32(cv, 24, raw.length); u16(cv, 28, nameB.length); u16(cv, 30, extra.length);
    u32(cv, 42, offset); ch.set(nameB, 46); ch.set(extra, 46 + nameB.length);
    central.push(ch);
    parts.push(lh as BlobPart, stored as BlobPart);
    offset += lh.length + stored.length;
    read += raw.length;
    progress?.(total ? read / total : 1);
  }
  const cdSize = central.reduce((a, c) => a + c.length, 0);
  const end = new Uint8Array(22), ev = new DataView(end.buffer);
  u32(ev, 0, 0x06054b50); u16(ev, 8, entries.length); u16(ev, 10, entries.length); u32(ev, 12, cdSize); u32(ev, 16, offset);
  parts.push(...(central as BlobPart[]), end as BlobPart);
  return new Blob(parts, { type: "application/zip" });
}

// Picture formats simple enough to write and read here, byte by byte, with no
// library: QOI, the Netpbm family (PPM, PGM, PBM, PAM), TGA, PCX, XBM, ICNS and
// CUR, plus a picture wrapped as SVG or as a one-page PDF. Everything works on
// RGBA pixels (ImageData's layout); a format without transparency puts the
// picture on white first, as JPG and BMP do.

export type Rgba = { w: number; h: number; data: Uint8ClampedArray | Uint8Array };

// Transparent pixels on white, for formats that can't hold them.
const flat = (d: Rgba["data"], i: number): [number, number, number] => {
  const a = d[i + 3] / 255;
  return [Math.round(d[i] * a + 255 * (1 - a)), Math.round(d[i + 1] * a + 255 * (1 - a)), Math.round(d[i + 2] * a + 255 * (1 - a))];
};
const ascii = (s: string) => new TextEncoder().encode(s);
const join = (parts: Uint8Array[]) => { const n = parts.reduce((s, p) => s + p.length, 0), out = new Uint8Array(n); let o = 0; for (const p of parts) { out.set(p, o); o += p.length; } return out; };
const gray = (r: number, g: number, b: number) => Math.round(0.299 * r + 0.587 * g + 0.114 * b);

// ── QOI (qoiformat.org): lossless, about PNG's size, very fast.
export function encodeQoi({ w, h, data }: Rgba): Uint8Array {
  const out = new Uint8Array(14 + w * h * 5 + 8), v = new DataView(out.buffer);
  out.set(ascii("qoif")); v.setUint32(4, w); v.setUint32(8, h); out[12] = 4; out[13] = 0;
  const seen = new Uint8Array(64 * 4);
  let p = 14, run = 0, pr = 0, pg = 0, pb = 0, pa = 255;
  const n = w * h * 4;
  for (let i = 0; i < n; i += 4) {
    const r = data[i], g = data[i + 1], b = data[i + 2], a = data[i + 3];
    if (r === pr && g === pg && b === pb && a === pa) { run++; if (run === 62 || i === n - 4) { out[p++] = 0xc0 | (run - 1); run = 0; } continue; }
    if (run) { out[p++] = 0xc0 | (run - 1); run = 0; }
    const k = ((r * 3 + g * 5 + b * 7 + a * 11) % 64) * 4;
    if (seen[k] === r && seen[k + 1] === g && seen[k + 2] === b && seen[k + 3] === a) out[p++] = k / 4;
    else {
      seen[k] = r; seen[k + 1] = g; seen[k + 2] = b; seen[k + 3] = a;
      if (a === pa) {
        const dr = ((r - pr + 384) % 256) - 128, dg = ((g - pg + 384) % 256) - 128, db = ((b - pb + 384) % 256) - 128, rg = dr - dg, bg = db - dg;
        if (dr > -3 && dr < 2 && dg > -3 && dg < 2 && db > -3 && db < 2) out[p++] = 0x40 | ((dr + 2) << 4) | ((dg + 2) << 2) | (db + 2);
        else if (dg > -33 && dg < 32 && rg > -9 && rg < 8 && bg > -9 && bg < 8) { out[p++] = 0x80 | (dg + 32); out[p++] = ((rg + 8) << 4) | (bg + 8); }
        else { out[p++] = 0xfe; out[p++] = r; out[p++] = g; out[p++] = b; }
      } else { out[p++] = 0xff; out[p++] = r; out[p++] = g; out[p++] = b; out[p++] = a; }
    }
    pr = r; pg = g; pb = b; pa = a;
  }
  out[p + 7] = 1;
  return out.slice(0, p + 8);
}
export function decodeQoi(b: Uint8Array): Rgba {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength), w = v.getUint32(4), h = v.getUint32(8);
  if (!w || !h || w * h > 268e6) throw new Error("bad QOI size");
  const data = new Uint8ClampedArray(w * h * 4), seen = new Uint8Array(256);
  let p = 14, r = 0, g = 0, bl = 0, a = 255, run = 0;
  for (let i = 0; i < data.length; i += 4) {
    if (run) run--;
    else if (p < b.length - 8) {
      const c = b[p++];
      if (c === 0xfe) { r = b[p++]; g = b[p++]; bl = b[p++]; }
      else if (c === 0xff) { r = b[p++]; g = b[p++]; bl = b[p++]; a = b[p++]; }
      else if ((c & 0xc0) === 0x00) { const k = c * 4; r = seen[k]; g = seen[k + 1]; bl = seen[k + 2]; a = seen[k + 3]; }
      else if ((c & 0xc0) === 0x40) { r = (r + ((c >> 4) & 3) - 2) & 255; g = (g + ((c >> 2) & 3) - 2) & 255; bl = (bl + (c & 3) - 2) & 255; }
      else if ((c & 0xc0) === 0x80) { const c2 = b[p++], dg = (c & 0x3f) - 32; r = (r + dg - 8 + ((c2 >> 4) & 15)) & 255; g = (g + dg) & 255; bl = (bl + dg - 8 + (c2 & 15)) & 255; }
      else run = c & 0x3f;
      const k = ((r * 3 + g * 5 + bl * 7 + a * 11) % 64) * 4;
      seen[k] = r; seen[k + 1] = g; seen[k + 2] = bl; seen[k + 3] = a;
    }
    data[i] = r; data[i + 1] = g; data[i + 2] = bl; data[i + 3] = a;
  }
  return { w, h, data };
}

// ── Netpbm: PPM (colour), PGM (grey), PBM (black and white), PAM (with transparency).
export function encodePnm(img: Rgba, kind: "ppm" | "pgm" | "pbm" | "pam"): Uint8Array {
  const { w, h, data } = img, n = w * h;
  if (kind === "pam") return join([ascii(`P7\nWIDTH ${w}\nHEIGHT ${h}\nDEPTH 4\nMAXVAL 255\nTUPLTYPE RGB_ALPHA\nENDHDR\n`), Uint8Array.from(data)]);
  if (kind === "ppm") { const px = new Uint8Array(n * 3); for (let i = 0; i < n; i++) px.set(flat(data, i * 4), i * 3); return join([ascii(`P6\n${w} ${h}\n255\n`), px]); }
  if (kind === "pgm") { const px = new Uint8Array(n); for (let i = 0; i < n; i++) px[i] = gray(...flat(data, i * 4)); return join([ascii(`P5\n${w} ${h}\n255\n`), px]); }
  // PBM: 1 is black, rows padded to whole bytes.
  const row = Math.ceil(w / 8), px = new Uint8Array(row * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (gray(...flat(data, (y * w + x) * 4)) < 128) px[y * row + (x >> 3)] |= 0x80 >> (x & 7);
  return join([ascii(`P4\n${w} ${h}\n`), px]);
}
export function decodePnm(b: Uint8Array): Rgba {
  const kind = b[1] - 48;
  let p = 2;
  const ws = (c: number) => c === 32 || c === 9 || c === 10 || c === 13;
  const token = () => {
    for (;;) { while (p < b.length && ws(b[p])) p++; if (b[p] === 35) { while (p < b.length && b[p] !== 10) p++; } else break; }
    let s = ""; while (p < b.length && !ws(b[p])) s += String.fromCharCode(b[p++]);
    return s;
  };
  let w: number, h: number, depth: number, max = 1;
  if (kind === 7) {
    const head: Record<string, string> = {};
    for (;;) { const line = token(); if (line === "ENDHDR") break; if (!line) throw new Error("bad PAM"); head[line] = token(); }
    p++; w = +head.WIDTH; h = +head.HEIGHT; depth = +head.DEPTH; max = +head.MAXVAL;
  } else {
    w = +token(); h = +token(); depth = kind === 3 || kind === 6 ? 3 : 1;
    if (kind !== 1 && kind !== 4) max = +token();
    p++;
  }
  if (!(w > 0 && h > 0) || w * h > 268e6) throw new Error("bad Netpbm size");
  const data = new Uint8ClampedArray(w * h * 4), wide = max > 255, scale = 255 / max;
  const asciiVals = kind <= 3;
  const nums = asciiVals ? new TextDecoder().decode(b.subarray(p)).replace(/#[^\n]*/g, "").trim().split(/\s+/).map(Number) : [];
  let q = 0;
  const next = () => (asciiVals ? nums[q++] : wide ? (b[p + 2 * q] << 8) | b[p + 2 * q++ + 1] : b[p + q++]);
  for (let i = 0; i < w * h; i++) {
    const o = i * 4;
    if (kind === 1 || kind === 4) {
      let bit: number;
      if (kind === 1) bit = next(); else { const x = i % w, y = (i / w) | 0, row = Math.ceil(w / 8); bit = (b[p + y * row + (x >> 3)] >> (7 - (x & 7))) & 1; }
      const c = bit ? 0 : 255; data[o] = data[o + 1] = data[o + 2] = c; data[o + 3] = 255;
    } else if (depth === 1 || depth === 2) {
      const c = next() * scale; data[o] = data[o + 1] = data[o + 2] = c; data[o + 3] = depth === 2 ? next() * scale : 255;
    } else {
      data[o] = next() * scale; data[o + 1] = next() * scale; data[o + 2] = next() * scale; data[o + 3] = depth === 4 ? next() * scale : 255;
    }
  }
  return { w, h, data };
}

// ── TGA: 32-bit with transparency, run-length packed, top row first.
export function encodeTga({ w, h, data }: Rgba): Uint8Array {
  const head = new Uint8Array(18), v = new DataView(head.buffer);
  head[2] = 10; v.setUint16(12, w, true); v.setUint16(14, h, true); head[16] = 32; head[17] = 0x28;
  const body: number[] = [];
  for (let y = 0; y < h; y++) {
    let x = 0;
    const px = (xx: number) => (y * w + xx) * 4, same = (a: number, b: number) => data[a] === data[b] && data[a + 1] === data[b + 1] && data[a + 2] === data[b + 2] && data[a + 3] === data[b + 3];
    while (x < w) {
      let n = 1;
      while (x + n < w && n < 128 && same(px(x), px(x + n))) n++;
      if (n > 1) { const i = px(x); body.push(0x80 | (n - 1), data[i + 2], data[i + 1], data[i], data[i + 3]); x += n; continue; }
      n = 1;
      while (x + n < w && n < 128 && !(x + n + 1 < w && same(px(x + n), px(x + n + 1)))) n++;
      body.push(n - 1);
      for (let k = 0; k < n; k++) { const i = px(x + k); body.push(data[i + 2], data[i + 1], data[i], data[i + 3]); }
      x += n;
    }
  }
  return join([head, Uint8Array.from(body), ascii("\0\0\0\0\0\0\0\0TRUEVISION-XFILE.\0")]);
}
export function decodeTga(b: Uint8Array): Rgba {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength), idLen = b[0], cmap = b[1], type = b[2];
  const cmLen = v.getUint16(5, true), cmBits = b[7], w = v.getUint16(12, true), h = v.getUint16(14, true), bpp = b[16], desc = b[17];
  if (![1, 2, 3, 9, 10, 11].includes(type) || !w || !h) throw new Error("not a TGA");
  let p = 18 + idLen;
  const pal = cmap ? b.subarray(p, p + cmLen * (cmBits >> 3)) : null;
  p += cmap ? cmLen * (cmBits >> 3) : 0;
  const n = w * h, step = bpp >> 3, raw = new Uint8Array(n * step);
  if (type >= 9) { let o = 0; while (o < raw.length && p < b.length) { const c = b[p++], k = (c & 0x7f) + 1; if (c & 0x80) { for (let j = 0; j < k; j++) raw.set(b.subarray(p, p + step), o + j * step); p += step; } else { raw.set(b.subarray(p, p + k * step), o); p += k * step; } o += k * step; } }
  else raw.set(b.subarray(p, p + raw.length));
  const data = new Uint8ClampedArray(n * 4), top = !!(desc & 0x20), alphaBits = desc & 15;
  for (let i = 0; i < n; i++) {
    const x = i % w, y = (i / w) | 0, src = (top ? y : h - 1 - y) * w + x, s = src * step, o = i * 4;
    if (type === 3 || type === 11) { data[o] = data[o + 1] = data[o + 2] = raw[s]; data[o + 3] = step === 2 ? raw[s + 1] : 255; }
    else if (type === 1 || type === 9) { const c = (raw[s] | (step === 2 ? raw[s + 1] << 8 : 0)) * (cmBits >> 3); data[o] = pal![c + 2]; data[o + 1] = pal![c + 1]; data[o + 2] = pal![c]; data[o + 3] = cmBits === 32 ? pal![c + 3] : 255; }
    else if (step === 2) { const c = raw[s] | (raw[s + 1] << 8); data[o] = ((c >> 10) & 31) * 8.226; data[o + 1] = ((c >> 5) & 31) * 8.226; data[o + 2] = (c & 31) * 8.226; data[o + 3] = 255; }
    else { data[o] = raw[s + 2]; data[o + 1] = raw[s + 1]; data[o + 2] = raw[s]; data[o + 3] = step === 4 && alphaBits ? raw[s + 3] : 255; }
  }
  return { w, h, data };
}

// ── PCX: 24-bit, three planes a row, run-length packed (version 5).
export function encodePcx({ w, h, data }: Rgba): Uint8Array {
  const bpl = w + (w & 1), head = new Uint8Array(128), v = new DataView(head.buffer);
  head[0] = 0x0a; head[1] = 5; head[2] = 1; head[3] = 8; v.setUint16(8, w - 1, true); v.setUint16(10, h - 1, true);
  v.setUint16(12, 72, true); v.setUint16(14, 72, true); head[65] = 3; v.setUint16(66, bpl, true); v.setUint16(68, 1, true);
  const body: number[] = [], line = new Uint8Array(bpl * 3);
  for (let y = 0; y < h; y++) {
    line.fill(0);
    for (let x = 0; x < w; x++) { const [r, g, b] = flat(data, (y * w + x) * 4); line[x] = r; line[bpl + x] = g; line[2 * bpl + x] = b; }
    for (let i = 0; i < line.length;) {
      let n = 1; while (i + n < line.length && n < 63 && line[i + n] === line[i]) n++;
      if (n > 1 || line[i] >= 0xc0) body.push(0xc0 | n, line[i]); else body.push(line[i]);
      i += n;
    }
  }
  return join([head, Uint8Array.from(body)]);
}
export function decodePcx(b: Uint8Array): Rgba {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const w = v.getUint16(8, true) - v.getUint16(4, true) + 1, h = v.getUint16(10, true) - v.getUint16(6, true) + 1, bits = b[3], planes = b[65], bpl = v.getUint16(66, true);
  if (b[0] !== 0x0a || !(w > 0 && h > 0)) throw new Error("not a PCX");
  const line = bpl * planes, raw = new Uint8Array(line * h);
  let p = 128, o = 0;
  while (o < raw.length && p < b.length) { const c = b[p++]; if ((c & 0xc0) === 0xc0) { const n = c & 0x3f, x = b[p++]; raw.fill(x, o, Math.min(raw.length, o + n)); o += n; } else raw[o++] = c; }
  const pal = bits === 8 && planes === 1 && b[b.length - 769] === 12 ? b.subarray(b.length - 768) : null;
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const d = (y * w + x) * 4, r = y * line;
    if (planes >= 3) { data[d] = raw[r + x]; data[d + 1] = raw[r + bpl + x]; data[d + 2] = raw[r + 2 * bpl + x]; data[d + 3] = planes === 4 ? raw[r + 3 * bpl + x] : 255; }
    else if (pal) { const k = raw[r + x] * 3; data[d] = pal[k]; data[d + 1] = pal[k + 1]; data[d + 2] = pal[k + 2]; data[d + 3] = 255; }
    else if (bits === 1) { const c = (raw[r + (x >> 3)] >> (7 - (x & 7))) & 1 ? 255 : 0; data[d] = data[d + 1] = data[d + 2] = c; data[d + 3] = 255; }
    else { data[d] = data[d + 1] = data[d + 2] = raw[r + x]; data[d + 3] = 255; }
  }
  return { w, h, data };
}

// ── XBM: black and white as C source (X11 bitmaps; bit 1 is black, least bit first).
export function encodeXbm({ w, h, data }: Rgba, name = "image"): Uint8Array {
  const id = name.replace(/\.[^.]+$/, "").replace(/[^A-Za-z0-9_]/g, "_").replace(/^(\d)/, "_$1") || "image", row = Math.ceil(w / 8), bytes: string[] = [];
  for (let y = 0; y < h; y++) for (let k = 0; k < row; k++) {
    let v = 0;
    for (let bit = 0; bit < 8; bit++) { const x = k * 8 + bit; if (x < w && gray(...flat(data, (y * w + x) * 4)) < 128) v |= 1 << bit; }
    bytes.push(`0x${v.toString(16).padStart(2, "0")}`);
  }
  const lines = []; for (let i = 0; i < bytes.length; i += 12) lines.push(`   ${bytes.slice(i, i + 12).join(", ")}`);
  return ascii(`#define ${id}_width ${w}\n#define ${id}_height ${h}\nstatic unsigned char ${id}_bits[] = {\n${lines.join(",\n")} };\n`);
}
export function decodeXbm(b: Uint8Array): Rgba {
  const s = new TextDecoder().decode(b), w = +(s.match(/_width\s+(\d+)/)?.[1] ?? 0), h = +(s.match(/_height\s+(\d+)/)?.[1] ?? 0);
  if (!w || !h) throw new Error("not an XBM");
  const vals = (s.slice(s.indexOf("{")).match(/0x[0-9a-f]+|\d+/gi) ?? []).map((x) => Number(x)), row = Math.ceil(w / 8), data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const c = (vals[y * row + (x >> 3)] >> (x & 7)) & 1 ? 0 : 255, o = (y * w + x) * 4; data[o] = data[o + 1] = data[o + 2] = c; data[o + 3] = 255; }
  return { w, h, data };
}

// ── ICNS (macOS icons): PNGs at the standard sizes up to the picture's own.
export const ICNS_TYPES: [string, number][] = [["icp4", 16], ["icp5", 32], ["icp6", 64], ["ic07", 128], ["ic08", 256], ["ic09", 512], ["ic10", 1024]];
export function packIcns(pngs: [string, Uint8Array][]): Uint8Array {
  const parts = pngs.map(([type, png]) => { const h = new Uint8Array(8), v = new DataView(h.buffer); h.set(ascii(type)); v.setUint32(4, png.length + 8); return join([h, png]); });
  const body = join(parts), h = new Uint8Array(8), v = new DataView(h.buffer);
  h.set(ascii("icns")); v.setUint32(4, body.length + 8);
  return join([h, body]);
}
// The largest PNG or JPEG 2000 inside an .icns (as a blob the browser decodes).
export function largestInIcns(b: Uint8Array): Blob {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  let best: Uint8Array | null = null;
  for (let p = 8; p + 8 <= b.length;) {
    const len = v.getUint32(p + 4);
    if (len < 8) break;
    const d = b.subarray(p + 8, p + len);
    if (d[0] === 0x89 && d[1] === 0x50 && (!best || d.length > best.length)) best = d;
    p += len;
  }
  if (!best) throw new Error("no PNG icon in this ICNS");
  return new Blob([best as BlobPart], { type: "image/png" });
}
// The largest PNG inside an .ico or .cur, or null when its pictures are BMPs (the browser reads those).
export function largestInIco(b: Uint8Array): Blob | null {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength), n = v.getUint16(4, true);
  let best: Uint8Array | null = null;
  for (let i = 0; i < n; i++) {
    const e = 6 + i * 16, size = v.getUint32(e + 8, true), off = v.getUint32(e + 12, true), d = b.subarray(off, off + size);
    if (d[0] === 0x89 && d[1] === 0x50 && (!best || d.length > best.length)) best = d;
  }
  return best ? new Blob([best as BlobPart], { type: "image/png" }) : null;
}

// ── SVG holding the picture (a PNG inside): opens in any browser or vector editor at its size.
export function svgOf(w: number, h: number, png: Uint8Array): Uint8Array {
  let bin = ""; for (let i = 0; i < png.length; i += 0x8000) bin += String.fromCharCode(...png.subarray(i, i + 0x8000));
  return ascii(`<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><image width="${w}" height="${h}" xlink:href="data:image/png;base64,${btoa(bin)}"/></svg>\n`);
}

// ── PDF: pictures as pages. `page`: "fit" (each page the picture's size, at 96 px an inch)
// or a paper size in millimetres; `margin` in millimetres, around a picture fitted inside.
export type PdfPic = { bytes: Uint8Array; kind: "jpg" | "png"; w: number; h: number };
export const PAPER_MM: Record<string, [number, number]> = { a4: [210, 297], letter: [215.9, 279.4], legal: [215.9, 355.6], a3: [297, 420], a5: [148, 210] };
export async function pdfOfPictures(pics: PdfPic[], page = "fit", margin = 0, title = ""): Promise<Uint8Array> {
  const { PDFDocument } = await import("pdf-lib");
  const doc = await PDFDocument.create(), MM = 72 / 25.4;
  if (title) doc.setTitle(title);
  doc.setProducer("AllKit");
  for (const p of pics) {
    const img = p.kind === "jpg" ? await doc.embedJpg(p.bytes) : await doc.embedPng(p.bytes);
    const pw = p.w * 0.75, ph = p.h * 0.75;
    if (page === "fit" || !PAPER_MM[page]) { const pg = doc.addPage([pw, ph]); pg.drawImage(img, { x: 0, y: 0, width: pw, height: ph }); continue; }
    let [W, H] = PAPER_MM[page].map((x) => x * MM);
    if (pw > ph !== W > H) [W, H] = [H, W];
    const m = Math.max(0, Math.min(margin * MM, Math.min(W, H) / 2 - 1)), s = Math.min((W - 2 * m) / pw, (H - 2 * m) / ph), w = pw * s, h = ph * s;
    doc.addPage([W, H]).drawImage(img, { x: (W - w) / 2, y: (H - h) / 2, width: w, height: h });
  }
  return doc.save();
}

// What a file holds, by its first bytes (and its name, for the formats without a signature).
export type RawKind = "qoi" | "pnm" | "tga" | "pcx" | "xbm" | "icns" | "cur" | "ico";
export function rawKind(b: Uint8Array, name = ""): RawKind | null {
  const ext = name.toLowerCase().split(".").pop() ?? "";
  if (b[0] === 0x71 && b[1] === 0x6f && b[2] === 0x69 && b[3] === 0x66) return "qoi";
  if (b[0] === 0x50 && b[1] >= 0x31 && b[1] <= 0x37 && (b[2] === 0x0a || b[2] === 0x20 || b[2] === 0x0d || b[2] === 0x09)) return "pnm";
  if (b[0] === 0x69 && b[1] === 0x63 && b[2] === 0x6e && b[3] === 0x73) return "icns";
  if (b[0] === 0 && b[1] === 0 && b[2] === 2 && b[3] === 0) return "cur";
  if (b[0] === 0 && b[1] === 0 && b[2] === 1 && b[3] === 0 && ext === "ico") return "ico";
  if (ext === "pcx" || (b[0] === 0x0a && b[1] <= 5 && b[2] === 1 && (b[3] === 1 || b[3] === 8))) return ext === "pcx" || ext === "" ? "pcx" : null;
  if (ext === "tga" || ext === "icb" || ext === "vda" || ext === "vst") return "tga";
  if (ext === "xbm") return "xbm";
  return null;
}

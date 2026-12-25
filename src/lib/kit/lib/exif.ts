// EXIF from JPEG (APP1), PNG (eXIf) and WebP (EXIF chunk), and lossless
// metadata stripping for JPEG and PNG. Reads IFD0, the Exif IFD and GPS.
import { pm } from "@/lib/panels/words";
import { km } from "../msg";


const TAGS: Record<number, string> = {
  0x010f: "Make", 0x0110: "Model", 0x0112: "Orientation", 0x011a: "XResolution", 0x011b: "YResolution", 0x0128: "ResolutionUnit", 0x0131: "Software", 0x0132: "DateTime", 0x013b: "Artist", 0x8298: "Copyright", 0x010e: "ImageDescription",
  0x829a: "ExposureTime", 0x829d: "FNumber", 0x8822: "ExposureProgram", 0x8827: "ISO", 0x9000: "ExifVersion", 0x9003: "DateTimeOriginal", 0x9004: "DateTimeDigitized", 0x9010: "OffsetTime", 0x9201: "ShutterSpeedValue", 0x9202: "ApertureValue", 0x9204: "ExposureBias", 0x9207: "MeteringMode", 0x9209: "Flash", 0x920a: "FocalLength", 0xa002: "PixelXDimension", 0xa003: "PixelYDimension", 0xa402: "ExposureMode", 0xa403: "WhiteBalance", 0xa405: "FocalLengthIn35mm", 0xa406: "SceneCaptureType", 0xa430: "CameraOwnerName", 0xa431: "BodySerialNumber", 0xa432: "LensSpecification", 0xa433: "LensMake", 0xa434: "LensModel", 0xa435: "LensSerialNumber", 0x9286: "UserComment",
};
const GPS: Record<number, string> = { 1: "GPSLatitudeRef", 2: "GPSLatitude", 3: "GPSLongitudeRef", 4: "GPSLongitude", 5: "GPSAltitudeRef", 6: "GPSAltitude", 7: "GPSTimeStamp", 0x10: "GPSImgDirectionRef", 0x11: "GPSImgDirection", 0x1d: "GPSDateStamp", 0x0c: "GPSSpeedRef", 0x0d: "GPSSpeed" };
const SIZES = [0, 1, 1, 2, 4, 8, 1, 1, 2, 4, 8, 4, 8];

function readTiff(dv: DataView, start: number) {
  const le = dv.getUint16(start) === 0x4949;
  const u16 = (o: number) => dv.getUint16(start + o, le), u32 = (o: number) => dv.getUint32(start + o, le), i32 = (o: number) => dv.getInt32(start + o, le);
  const out: Record<string, unknown> = {};
  const value = (type: number, count: number, off: number): unknown => {
    const size = SIZES[type] * count;
    const at = size > 4 ? u32(off) : off;
    const vals: unknown[] = [];
    if (type === 2) { let s = ""; for (let i = 0; i < count - 1; i++) s += String.fromCharCode(dv.getUint8(start + at + i)); return s.replace(/\0+$/, "").trim(); }
    if (type === 7) { const b: number[] = []; for (let i = 0; i < Math.min(count, 64); i++) b.push(dv.getUint8(start + at + i)); return count === 4 && b.every((x) => x >= 32 && x < 127) ? String.fromCharCode(...b) : b.length > 8 ? `(${count} bytes)` : b.join(" "); }
    for (let i = 0; i < count && i < 32; i++) {
      if (type === 3) vals.push(u16(at + i * 2));
      else if (type === 4) vals.push(u32(at + i * 4));
      else if (type === 5) { const n = u32(at + i * 8), d = u32(at + i * 8 + 4); vals.push(d ? n / d : 0); }
      else if (type === 10) { const n = i32(at + i * 8), d = i32(at + i * 8 + 4); vals.push(d ? n / d : 0); }
      else if (type === 1 || type === 6) vals.push(dv.getUint8(start + at + i));
      else if (type === 9) vals.push(i32(at + i * 4));
    }
    return vals.length === 1 ? vals[0] : vals;
  };
  const ifd = (off: number, names: Record<number, string>) => {
    if (!off || start + off + 2 > dv.byteLength) return;
    const n = u16(off);
    for (let i = 0; i < n; i++) {
      const e = off + 2 + i * 12;
      if (start + e + 12 > dv.byteLength) break;
      const tag = u16(e), type = u16(e + 2), count = u32(e + 4);
      if (!SIZES[type]) continue;
      try {
        if (tag === 0x8769) ifd(u32(e + 8), TAGS);
        else if (tag === 0x8825) ifd(u32(e + 8), GPS);
        else if (names[tag]) out[names[tag]] = value(type, count, e + 8);
      } catch { /* a broken entry: skip it */ }
    }
  };
  ifd(u32(4), TAGS);
  return out;
}

export function readExif(buf: ArrayBuffer): Record<string, unknown> {
  const dv = new DataView(buf);
  if (dv.getUint16(0) === 0xffd8) {
    let o = 2;
    while (o + 4 < dv.byteLength) {
      const marker = dv.getUint16(o), len = dv.getUint16(o + 2);
      if (marker === 0xffe1 && dv.getUint32(o + 4) === 0x45786966) return tidy(readTiff(dv, o + 10));
      if (marker === 0xffda) break;
      o += 2 + len;
    }
    return {};
  }
  if (dv.getUint32(0) === 0x89504e47) {
    let o = 8;
    while (o + 8 < dv.byteLength) {
      const len = dv.getUint32(o), type = dv.getUint32(o + 4);
      if (type === 0x65584966) return tidy(readTiff(dv, o + 8));
      o += 12 + len;
    }
    return {};
  }
  if (dv.getUint32(0) === 0x52494646 && dv.getUint32(8) === 0x57454250) {
    let o = 12;
    while (o + 8 < dv.byteLength) {
      const id = dv.getUint32(o), len = dv.getUint32(o + 4, true);
      if (id === 0x45584946) { const s = o + 8 + (dv.getUint32(o + 8) === 0x45786966 ? 6 : 0); return tidy(readTiff(dv, s)); }
      o += 8 + len + (len & 1);
    }
  }
  // A TIFF file is its own EXIF block.
  if (dv.getUint32(0) === 0x49492a00 || dv.getUint32(0) === 0x4d4d002a) return tidy(readTiff(dv, 0));
  return {};
}

function tidy(x: Record<string, unknown>) {
  const dms = (v: unknown, ref: unknown) => { if (!Array.isArray(v)) return undefined; const d = v[0] + v[1] / 60 + v[2] / 3600; return ref === "S" || ref === "W" ? -d : d; };
  const lat = dms(x.GPSLatitude, x.GPSLatitudeRef), lng = dms(x.GPSLongitude, x.GPSLongitudeRef);
  if (lat !== undefined && lng !== undefined) x.GPSPosition = `${lat.toFixed(6)}, ${lng.toFixed(6)}`;
  if (typeof x.ExposureTime === "number" && x.ExposureTime < 1) x.ExposureTime = `1/${Math.round(1 / x.ExposureTime)} s`;
  if (typeof x.FNumber === "number") x.FNumber = `f/${x.FNumber.toFixed(1)}`;
  if (typeof x.FocalLength === "number") x.FocalLength = `${x.FocalLength} mm`;
  return x;
}

// Overwrite IFD0's XResolution/YResolution (as dpi/1) and ResolutionUnit (inch)
// in a JPEG's EXIF, in place. Many apps read these before JFIF's density.
export function setExifDpi(b: Uint8Array, dpi: number): void {
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  for (let o = 2; o + 10 < b.length && dv.getUint16(o) !== 0xffda; o += 2 + dv.getUint16(o + 2)) {
    if (dv.getUint16(o) !== 0xffe1 || dv.getUint32(o + 4) !== 0x45786966) continue;
    const t = o + 10, end = o + 2 + dv.getUint16(o + 2), le = dv.getUint16(t) === 0x4949;
    const ifd = t + dv.getUint32(t + 4, le);
    if (ifd + 2 > end) return;
    for (let i = 0, n = dv.getUint16(ifd, le); i < n && ifd + 14 + i * 12 <= end; i++) {
      const e = ifd + 2 + i * 12, tag = dv.getUint16(e, le), type = dv.getUint16(e + 2, le);
      if ((tag === 0x011a || tag === 0x011b) && type === 5) { const at = t + dv.getUint32(e + 8, le); if (at + 8 <= end) { dv.setUint32(at, dpi, le); dv.setUint32(at + 4, 1, le); } }
      if (tag === 0x0128 && type === 3) dv.setUint16(e + 8, 2, le);
    }
    return;
  }
}

// The orientation alone, as a 36-byte APP1 EXIF segment: dropping it would turn
// portrait phone photos on their side.
function orientationApp1(n: number): Uint8Array {
  // marker, length 34, "Exif\0\0", big-endian TIFF header, one entry: 0x0112 SHORT ×1 = n, no next IFD.
  return new Uint8Array([0xff, 0xe1, 0, 34, 0x45, 0x78, 0x69, 0x66, 0, 0, 0x4d, 0x4d, 0, 0x2a, 0, 0, 0, 8, 0, 1, 0x01, 0x12, 0, 3, 0, 0, 0, 1, 0, n, 0, 0, 0, 0, 0, 0]);
}

// JPEG without APP1–APP15 (EXIF, XMP, IPTC) and comments; keeps APP0, ICC
// (APP2 ICC_PROFILE), Adobe APP14 and the orientation.
export function stripJpeg(buf: ArrayBuffer, keepIcc = true): Uint8Array {
  const b = new Uint8Array(buf), dv = new DataView(buf);
  const out: Uint8Array[] = [b.subarray(0, 2)];
  let orient: Uint8Array | null = null;
  try { const n = readExif(buf).Orientation; if (typeof n === "number" && n >= 2 && n <= 8) orient = orientationApp1(n); } catch { /* unreadable EXIF: nothing to keep */ }
  let o = 2;
  while (o + 4 <= b.length) {
    const marker = dv.getUint16(o);
    // After JFIF's APP0, which has to come first.
    if (orient && marker !== 0xffe0) { out.push(orient); orient = null; }
    if (marker === 0xffda) { out.push(b.subarray(o)); break; }
    const len = dv.getUint16(o + 2);
    const isIcc = marker === 0xffe2 && String.fromCharCode(...b.subarray(o + 4, o + 15)) === "ICC_PROFILE";
    // APP14 "Adobe" says how CMYK/YCCK channels are stored: without it the colours change.
    const isAdobe = marker === 0xffee && String.fromCharCode(...b.subarray(o + 4, o + 9)) === "Adobe";
    const drop = (marker >= 0xffe1 && marker <= 0xffef && !(keepIcc && isIcc) && !isAdobe) || marker === 0xfffe;
    if (!drop) out.push(b.subarray(o, o + 2 + len));
    o += 2 + len;
  }
  const total = out.reduce((a, x) => a + x.length, 0);
  const r = new Uint8Array(total);
  let p = 0;
  for (const x of out) { r.set(x, p); p += x.length; }
  return r;
}

// PNG without text, time and EXIF chunks, and optionally the embedded ICC profile.
export function stripPng(buf: ArrayBuffer, keepIcc = true): Uint8Array {
  const b = new Uint8Array(buf), dv = new DataView(buf);
  const out: Uint8Array[] = [b.subarray(0, 8)];
  let o = 8;
  while (o + 8 <= b.length) {
    const len = dv.getUint32(o);
    const type = String.fromCharCode(...b.subarray(o + 4, o + 8));
    if (!["tEXt", "zTXt", "iTXt", "eXIf", "tIME"].includes(type) && (keepIcc || type !== "iCCP")) out.push(b.subarray(o, o + 12 + len));
    o += 12 + len;
  }
  const r = new Uint8Array(out.reduce((a, x) => a + x.length, 0));
  let p = 0;
  for (const x of out) { r.set(x, p); p += x.length; }
  return r;
}

// WebP without its EXIF and XMP chunks, and optionally the embedded ICC profile.
// The picture is untouched. Returns null for a file that isn't a well-formed RIFF WebP.
export function stripWebp(buf: ArrayBuffer, keepIcc = true): Uint8Array | null {
  const b = new Uint8Array(buf), dv = new DataView(buf);
  const tag = (o: number) => String.fromCharCode(...b.subarray(o, o + 4));
  if (b.length < 20 || tag(0) !== "RIFF" || tag(8) !== "WEBP") return null;
  const end = Math.min(b.length, 8 + dv.getUint32(4, true));
  const out: Uint8Array[] = [];
  let o = 12;
  while (o + 8 <= end) {
    const len = dv.getUint32(o + 4, true);
    const next = o + 8 + len + (len & 1);
    if (next > end + 1) return null;
    const type = tag(o);
    if (type === "VP8X") {
      const c = b.slice(o, Math.min(next, end));
      c[8] &= ~0x0c; // the EXIF and XMP flags
      if (!keepIcc) c[8] &= ~0x20; // no ICCP chunk any more
      out.push(c);
    } else if (type !== "EXIF" && type !== "XMP " && (keepIcc || type !== "ICCP")) out.push(b.subarray(o, Math.min(next, end)));
    o = next;
  }
  const size = out.reduce((a, x) => a + x.length, 0);
  const r = new Uint8Array(12 + size);
  r.set(b.subarray(0, 12));
  new DataView(r.buffer).setUint32(4, 4 + size, true);
  let p = 12;
  for (const x of out) { r.set(x, p); p += x.length; }
  return r;
}

// ---- Removing chosen details only, without touching the picture.
// Each removed entry's bytes are zeroed and the entry taken out of its directory, so
// nothing of it is left in the file; everything else (orientation, colour profile,
// exposure) stays where it was.
export type ExifPart = "gps" | "camera" | "dates" | "people" | "software" | "thumb";
export const EXIF_PARTS: [ExifPart, string][] = [
  ["gps", "Location (GPS)"], ["camera", "Camera, lens and serial numbers"], ["dates", "Dates and times"],
  ["people", "Names, copyright, titles and comments"], ["software", "Editing software"], ["thumb", "Hidden preview thumbnail"],
];
const PART_TAGS: Record<Exclude<ExifPart, "gps" | "thumb">, number[]> = {
  camera: [0x010f, 0x0110, 0xa430, 0xa431, 0xa432, 0xa433, 0xa434, 0xa435, 0x927c],
  dates: [0x0132, 0x9003, 0x9004, 0x9010, 0x9011, 0x9012, 0x9290, 0x9291, 0x9292],
  people: [0x010d, 0x010e, 0x013b, 0x8298, 0x9286, 0x9c9b, 0x9c9c, 0x9c9d, 0x9c9e, 0x9c9f, 0xa420],
  software: [0x0131, 0x013c],
};

// Scrubs the TIFF block at b[start, end) in place. Returns how many entries went.
export function scrubTiff(b: Uint8Array, start: number, end: number, parts: Set<ExifPart>): number {
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  if (end - start < 8) return 0;
  const le = dv.getUint16(start) === 0x4949;
  const ok = (o: number, n: number) => o >= 0 && start + o + n <= end;
  const u16 = (o: number) => dv.getUint16(start + o, le), u32 = (o: number) => dv.getUint32(start + o, le);
  const zero = (o: number, n: number) => { if (o > 0 && n > 0 && ok(o, n)) b.fill(0, start + o, start + o + n); };
  const drop = new Set<number>();
  for (const p of parts) if (p in PART_TAGS) PART_TAGS[p as keyof typeof PART_TAGS].forEach((t) => drop.add(t));
  // An entry's value, when it doesn't fit in the entry itself.
  const valueAt = (e: number): [number, number] | null => { const size = (SIZES[u16(e + 2)] ?? 0) * u32(e + 4); return size > 4 ? [u32(e + 8), size] : null; };
  const wipeDir = (off: number) => {
    if (!off || !ok(off, 2)) return;
    const n = u16(off);
    for (let i = 0; i < n; i++) { const e = off + 2 + i * 12; if (!ok(e, 12)) break; const v = valueAt(e); if (v) zero(v[0], v[1]); }
    zero(off, Math.min(2 + n * 12 + 4, end - start - off));
  };
  let removed = 0;
  const walk = (off: number, depth: number) => {
    if (!off || !ok(off, 2) || depth > 3) return;
    let n = u16(off), i = 0;
    while (i < n) {
      const e = off + 2 + i * 12;
      if (!ok(e, 12)) break;
      const tag = u16(e);
      if (tag === 0x8769 || tag === 0xa005) { walk(u32(e + 8), depth + 1); i++; continue; }
      const gone = tag === 0x8825 ? parts.has("gps") : drop.has(tag);
      if (!gone) { i++; continue; }
      if (tag === 0x8825) wipeDir(u32(e + 8)); else { const v = valueAt(e); if (v) zero(v[0], v[1]); }
      // Move the later entries and the next-directory pointer up over this one.
      const tail = off + 2 + n * 12 + 4;
      if (!ok(tail - 12, 12)) break;
      b.copyWithin(start + e, start + e + 12, start + tail);
      b.fill(0, start + tail - 12, start + tail);
      n--; dv.setUint16(start + off, n, le); removed++;
    }
  };
  const ifd0 = u32(4);
  walk(ifd0, 0);
  // IFD1 is the preview thumbnail, which can still show what was cropped out of the photo.
  if (parts.has("thumb") && ok(ifd0, 2)) {
    const np = ifd0 + 2 + u16(ifd0) * 12, ifd1 = ok(np, 4) ? u32(np) : 0;
    if (ifd1 && ok(ifd1, 2)) {
      let at = 0, len = 0;
      for (let i = 0, n = u16(ifd1); i < n; i++) { const e = ifd1 + 2 + i * 12; if (!ok(e, 12)) break; const t = u16(e); if (t === 0x0201) at = u32(e + 8); if (t === 0x0202) len = u32(e + 8); }
      zero(at, len); wipeDir(ifd1); dv.setUint32(start + np, 0, le); removed++;
    }
  }
  return removed;
}

// XMP, IPTC and text comments repeat the same details in another form (Lightroom and
// Photoshop write both), so they go whenever any of those kinds is chosen.
const sidecars = (parts: Set<ExifPart>) => ["gps", "camera", "dates", "people", "software"].some((p) => parts.has(p as ExifPart));

// The file with the chosen kinds of details removed, or null for a format this can't edit.
export function scrubImage(buf: ArrayBuffer, parts: Set<ExifPart>): Uint8Array | null {
  const src = new Uint8Array(buf), dv = new DataView(buf), side = sidecars(parts);
  const join = (list: Uint8Array[]) => { const r = new Uint8Array(list.reduce((a, x) => a + x.length, 0)); let p = 0; for (const x of list) { r.set(x, p); p += x.length; } return r; };
  if (dv.getUint16(0) === 0xffd8) {
    const out: Uint8Array[] = [src.subarray(0, 2)];
    let o = 2;
    while (o + 4 <= src.length) {
      const marker = dv.getUint16(o);
      if (marker === 0xffda || (marker & 0xff00) !== 0xff00) { out.push(src.subarray(o)); break; }
      const len = dv.getUint16(o + 2), seg = src.slice(o, o + 2 + len), id = String.fromCharCode(...src.subarray(o + 4, o + 33));
      if (marker === 0xffe1 && id.startsWith("Exif\0")) scrubTiff(seg, 10, seg.length, parts);
      const xmp = marker === 0xffe1 && id.startsWith("http://ns.adobe.com/"), iptc = marker === 0xffed, com = marker === 0xfffe;
      if (!(side && (xmp || iptc || com))) out.push(seg);
      o += 2 + len;
    }
    return join(out);
  }
  if (dv.getUint32(0) === 0x89504e47) {
    const out: Uint8Array[] = [src.subarray(0, 8)];
    let o = 8;
    while (o + 12 <= src.length) {
      const len = dv.getUint32(o), type = String.fromCharCode(...src.subarray(o + 4, o + 8)), ch = src.slice(o, o + 12 + len);
      if (type === "eXIf") { scrubTiff(ch, 8, 8 + len, parts); new DataView(ch.buffer).setUint32(8 + len, crcPng(ch.subarray(4, 8 + len))); }
      const text = ["tEXt", "zTXt", "iTXt"].includes(type);
      if (!((text && side) || (type === "tIME" && parts.has("dates")))) out.push(ch);
      o += 12 + len;
    }
    return join(out);
  }
  if (src.length >= 20 && dv.getUint32(0) === 0x52494646 && dv.getUint32(8) === 0x57454250) {
    const end = Math.min(src.length, 8 + dv.getUint32(4, true)), out: Uint8Array[] = [];
    let o = 12;
    while (o + 8 <= end) {
      const len = dv.getUint32(o + 4, true), next = Math.min(end, o + 8 + len + (len & 1)), type = String.fromCharCode(...src.subarray(o, o + 4)), ch = src.slice(o, next);
      if (type === "EXIF") { const s = new DataView(ch.buffer).getUint32(8) === 0x45786966 ? 14 : 8; scrubTiff(ch, s, 8 + len, parts); }
      if (type === "VP8X" && side) ch[8] &= ~0x04; // no XMP any more
      if (!(type === "XMP " && side)) out.push(ch);
      o = next;
    }
    const body = join(out), r = new Uint8Array(12 + body.length);
    r.set(src.subarray(0, 12)); r.set(body, 12); new DataView(r.buffer).setUint32(4, 4 + body.length, true);
    return r;
  }
  return null;
}
const PNG_CRC = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
function crcPng(b: Uint8Array) { let c = 0xffffffff; for (const x of b) c = PNG_CRC[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }

// ---- Writing details in (EXIF Editor). The EXIF block is rebuilt: every existing entry is
// copied as it was (same byte order), the edited ones replaced, then laid out afresh.
type Raw = { tag: number; type: number; count: number; data: Uint8Array };
type Dirs = { le: boolean; ifd0: Raw[]; exif: Raw[]; gps: Raw[]; ifd1: Raw[]; thumb: Uint8Array | null };
const POINTERS = new Set([0x8769, 0x8825, 0xa005, 0x0201, 0x0202]);

function readDirs(t: Uint8Array): Dirs {
  const dv = new DataView(t.buffer, t.byteOffset, t.byteLength), le = dv.getUint16(0) === 0x4949;
  const u16 = (o: number) => dv.getUint16(o, le), u32 = (o: number) => dv.getUint32(o, le), ok = (o: number, n: number) => o >= 0 && o + n <= t.length;
  const dir = (off: number) => {
    const out: Raw[] = [], ptr: Record<number, number> = {};
    if (!off || !ok(off, 2)) return { out, ptr, next: 0 };
    const n = u16(off);
    for (let i = 0; i < n; i++) {
      const e = off + 2 + i * 12; if (!ok(e, 12)) break;
      const tag = u16(e), type = u16(e + 2), count = u32(e + 4), size = (SIZES[type] ?? 0) * count;
      if (POINTERS.has(tag)) { ptr[tag] = u32(e + 8); continue; }
      if (!SIZES[type]) continue;
      const at = size > 4 ? u32(e + 8) : e + 8;
      if (ok(at, size)) out.push({ tag, type, count, data: t.slice(at, at + size) });
    }
    const np = off + 2 + n * 12;
    return { out, ptr, next: ok(np, 4) ? u32(np) : 0 };
  };
  const d0 = dir(dv.getUint32(4, le)), de = dir(d0.ptr[0x8769] ?? 0), dg = dir(d0.ptr[0x8825] ?? 0), d1 = dir(d0.next);
  const ta = d1.ptr[0x0201], tl = d1.ptr[0x0202];
  return { le, ifd0: d0.out, exif: de.out, gps: dg.out, ifd1: d1.out, thumb: ta && tl && ok(ta, tl) ? t.slice(ta, ta + tl) : null };
}

function writeDirs(d: Dirs): Uint8Array {
  const le = d.le, sizeOf = (es: Raw[]) => 2 + 12 * es.length + 4 + es.reduce((a, e) => a + (e.data.length > 4 ? e.data.length + (e.data.length & 1) : 0), 0);
  const long = (tag: number, v: number): Raw => { const b = new Uint8Array(4); new DataView(b.buffer).setUint32(0, v, le); return { tag, type: 4, count: 1, data: b }; };
  const sorted = (es: Raw[]) => [...es].sort((a, b) => a.tag - b.tag);
  const hasE = d.exif.length > 0, hasG = d.gps.length > 0, hasT = !!d.thumb && d.ifd1.length > 0;
  // Pointer values don't change the sizes, so lay out with zeros, then fill them in.
  const i0 = (eo: number, go: number) => sorted([...d.ifd0, ...(hasE ? [long(0x8769, eo)] : []), ...(hasG ? [long(0x8825, go)] : [])]);
  const i1 = (to: number) => sorted([...d.ifd1, long(0x0201, to), long(0x0202, d.thumb?.length ?? 0)]);
  const o0 = 8, oE = o0 + sizeOf(i0(0, 0)), oG = oE + (hasE ? sizeOf(sorted(d.exif)) : 0), o1 = oG + (hasG ? sizeOf(sorted(d.gps)) : 0), oT = o1 + (hasT ? sizeOf(i1(0)) : 0);
  const total = oT + (hasT ? d.thumb!.length : 0), out = new Uint8Array(total), dv = new DataView(out.buffer);
  out.set(le ? [0x49, 0x49, 0x2a, 0] : [0x4d, 0x4d, 0, 0x2a]); dv.setUint32(4, 8, le);
  const put = (es: Raw[], off: number, next: number) => {
    dv.setUint16(off, es.length, le);
    let data = off + 2 + 12 * es.length + 4;
    es.forEach((e, i) => {
      const p = off + 2 + i * 12; dv.setUint16(p, e.tag, le); dv.setUint16(p + 2, e.type, le); dv.setUint32(p + 4, e.count, le);
      if (e.data.length <= 4) out.set(e.data, p + 8); else { dv.setUint32(p + 8, data, le); out.set(e.data, data); data += e.data.length + (e.data.length & 1); }
    });
    dv.setUint32(off + 2 + 12 * es.length, next, le);
  };
  put(i0(oE, oG), o0, hasT ? o1 : 0);
  if (hasE) put(sorted(d.exif), oE, 0);
  if (hasG) put(sorted(d.gps), oG, 0);
  if (hasT) { put(i1(oT), o1, 0); out.set(d.thumb!, oT); }
  return out;
}

export type ExifEdits = { from?: Uint8Array; artist?: string; copyright?: string; desc?: string; date?: string; gps?: { lat: number; lng: number } | "remove"; orientation?: number; dpi?: number };
// "2024-05-06 07:08" and the like, as EXIF's "2024:05:06 07:08:00"; null if it isn't a date.
export function exifDate(v: string): string | null {
  const m = v.trim().match(/^(\d{4})[-:/.](\d{1,2})[-:/.](\d{1,2})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2}))?)?$/);
  if (!m) return null;
  const [y, mo, d, h = "0", mi = "0", s = "0"] = m.slice(1).map((x) => x ?? "0");
  if (+mo < 1 || +mo > 12 || +d < 1 || +d > 31 || +h > 23 || +mi > 59 || +s > 59) return null;
  const p = (x: string) => x.padStart(2, "0");
  return `${y}:${p(mo)}:${p(d)} ${p(h)}:${p(mi)}:${p(s)}`;
}

function applyEdits(d: Dirs, e: ExifEdits) {
  const le = d.le, ascii = (tag: number, s: string): Raw => { const b = new TextEncoder().encode(s.replace(/[\x00-\x1f\x7f]/g, " ") + "\0"); /* UTF-8, as exiftool, Windows and macOS read it */ return { tag, type: 2, count: b.length, data: b }; };
  const set = (list: Raw[], r: Raw) => { const i = list.findIndex((x) => x.tag === r.tag); if (i >= 0) list[i] = r; else list.push(r); };
  if (e.orientation) { const b = new Uint8Array(2); new DataView(b.buffer).setUint16(0, e.orientation, le); set(d.ifd0, { tag: 0x0112, type: 3, count: 1, data: b }); }
  if (e.dpi) {
    const r = new Uint8Array(8), dv = new DataView(r.buffer); dv.setUint32(0, e.dpi, le); dv.setUint32(4, 1, le);
    const u = new Uint8Array(2); new DataView(u.buffer).setUint16(0, 2, le);
    set(d.ifd0, { tag: 0x011a, type: 5, count: 1, data: r }); set(d.ifd0, { tag: 0x011b, type: 5, count: 1, data: r.slice() }); set(d.ifd0, { tag: 0x0128, type: 3, count: 1, data: u });
  }
  if (e.artist) set(d.ifd0, ascii(0x013b, e.artist));
  if (e.copyright) set(d.ifd0, ascii(0x8298, e.copyright));
  if (e.desc) set(d.ifd0, ascii(0x010e, e.desc));
  if (e.date) { set(d.ifd0, ascii(0x0132, e.date)); set(d.exif, ascii(0x9003, e.date)); set(d.exif, ascii(0x9004, e.date)); }
  if (e.gps === "remove") d.gps = [];
  else if (e.gps) {
    const rat = (tag: number, v: number): Raw => {
      const a = Math.abs(v), deg = Math.floor(a), mf = (a - deg) * 60, min = Math.floor(mf), sec = Math.round((mf - min) * 60 * 10000);
      const b = new Uint8Array(24), dv = new DataView(b.buffer);
      [[deg, 1], [min, 1], [sec, 10000]].forEach(([n, q], i) => { dv.setUint32(i * 8, n, le); dv.setUint32(i * 8 + 4, q, le); });
      return { tag, type: 5, count: 3, data: b };
    };
    d.gps = [{ tag: 0, type: 1, count: 4, data: new Uint8Array([2, 3, 0, 0]) }, ascii(1, e.gps.lat < 0 ? "S" : "N"), rat(2, e.gps.lat), ascii(3, e.gps.lng < 0 ? "W" : "E"), rat(4, e.gps.lng)];
  }
}

// The raw EXIF block (a little TIFF) inside a JPEG, PNG, WebP or TIFF file, or null.
export function exifBlockOf(b: Uint8Array): Uint8Array | null {
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  if (b.length < 12) return null;
  if (dv.getUint16(0) === 0xffd8) {
    for (let o = 2; o + 4 <= b.length;) {
      const marker = dv.getUint16(o), len = dv.getUint16(o + 2);
      if (marker === 0xffda || (marker & 0xff00) !== 0xff00) break;
      if (marker === 0xffe1 && o + 10 <= b.length && dv.getUint32(o + 4) === 0x45786966) return b.slice(o + 10, Math.min(b.length, o + 2 + len));
      o += 2 + len;
    }
    return null;
  }
  if (dv.getUint32(0) === 0x89504e47) {
    for (let o = 8; o + 12 <= b.length;) { const len = dv.getUint32(o); if (dv.getUint32(o + 4) === 0x65584966) return b.slice(o + 8, o + 8 + len); o += 12 + len; }
    return null;
  }
  if (dv.getUint32(0) === 0x52494646 && dv.getUint32(8) === 0x57454250) {
    for (let o = 12; o + 8 <= b.length;) { const id = dv.getUint32(o), len = dv.getUint32(o + 4, true); if (id === 0x45584946) { const s = o + 8 + (o + 12 <= b.length && dv.getUint32(o + 8) === 0x45786966 ? 6 : 0); return b.slice(s, o + 8 + len); } o += 8 + len + (len & 1); }
    return null;
  }
  if (dv.getUint32(0) === 0x49492a00 || dv.getUint32(0) === 0x4d4d002a) return b;
  return null;
}
// Tags that describe the old picture's pixels (size, strips, colour profile), not the photo.
const PIXEL_TAGS = new Set([0x0100, 0x0101, 0x0102, 0x0103, 0x0106, 0x0111, 0x0115, 0x0116, 0x0117, 0x011c, 0x0140, 0x0142, 0x0143, 0x0144, 0x0145, 0x0152, 0x0153, 0x8773, 0xa002, 0xa003]);
// A photo's details (camera, date, place…) carried from the picture it was made from into `out`,
// standing upright (the pixels already are) and without the old preview thumbnail. `out` as it was if the source had none.
export function carryExif(src: Uint8Array, out: Uint8Array): Uint8Array {
  const block = exifBlockOf(src);
  if (!block) return out;
  const r = editImage(out.slice().buffer, { from: block, orientation: 1 });
  return typeof r === "string" ? out : r;
}

// The file with the edits written in, or an error message.
export function editImage(buf: ArrayBuffer, e: ExifEdits): Uint8Array | string {
  const src = new Uint8Array(buf), dv = new DataView(buf);
  const empty0 = (): Dirs => ({ le: false, ifd0: [], exif: [], gps: [], ifd1: [], thumb: null });
  // Starting from another picture's details: theirs, less what described its pixels.
  const empty = (): Dirs => { if (!e.from) return empty0(); try { const d = readDirs(e.from); return { ...d, ifd0: d.ifd0.filter((x) => !PIXEL_TAGS.has(x.tag)), exif: d.exif.filter((x) => !PIXEL_TAGS.has(x.tag)), ifd1: [], thumb: null }; } catch { return empty0(); } };
  const join = (list: Uint8Array[]) => { const r = new Uint8Array(list.reduce((a, x) => a + x.length, 0)); let p = 0; for (const x of list) { r.set(x, p); p += x.length; } return r; };
  if (dv.getUint16(0) === 0xffd8) {
    let o = 2, at = -1, end = -1, after = 2;
    while (o + 4 <= src.length) {
      const marker = dv.getUint16(o); if (marker === 0xffda || (marker & 0xff00) !== 0xff00) break;
      const len = dv.getUint16(o + 2);
      if (marker === 0xffe0) after = o + 2 + len;
      if (marker === 0xffe1 && dv.getUint32(o + 4) === 0x45786966 && at < 0) { at = o; end = o + 2 + len; }
      o += 2 + len;
    }
    const d = at >= 0 && !e.from ? readDirs(src.subarray(at + 10, end)) : empty();
    applyEdits(d, e);
    let tiff = writeDirs(d);
    // An APP1 segment holds at most 64 KB: without room, the preview thumbnail goes.
    if (tiff.length + 8 > 0xffff) { d.ifd1 = []; d.thumb = null; tiff = writeDirs(d); }
    if (tiff.length + 8 > 0xffff) return km("These details don't fit in a JPEG's EXIF block (64 KB).");
    const seg = new Uint8Array(10 + tiff.length); seg.set([0xff, 0xe1, (tiff.length + 8) >> 8, (tiff.length + 8) & 255, 0x45, 0x78, 0x69, 0x66, 0, 0]); seg.set(tiff, 10);
    return at >= 0 ? join([src.subarray(0, at), seg, src.subarray(end)]) : join([src.subarray(0, after), seg, src.subarray(after)]);
  }
  if (dv.getUint32(0) === 0x89504e47) {
    const out: Uint8Array[] = [src.subarray(0, 8)];
    let o = 8, old: Uint8Array | null = null, ihdrEnd = 8;
    while (o + 12 <= src.length) { const len = dv.getUint32(o), type = String.fromCharCode(...src.subarray(o + 4, o + 8)); if (type === "eXIf") old = src.subarray(o + 8, o + 8 + len); if (type === "IHDR") ihdrEnd = o + 12 + len; o += 12 + len; }
    const d = old && !e.from ? readDirs(old) : empty(); applyEdits(d, e);
    const tiff = writeDirs(d), ch = new Uint8Array(12 + tiff.length), cdv = new DataView(ch.buffer);
    cdv.setUint32(0, tiff.length); ch.set([0x65, 0x58, 0x49, 0x66], 4); ch.set(tiff, 8); cdv.setUint32(8 + tiff.length, crcPng(ch.subarray(4, 8 + tiff.length)));
    // The new eXIf goes right after IHDR, any old one is left out.
    o = 8;
    while (o + 12 <= src.length) { const len = dv.getUint32(o), type = String.fromCharCode(...src.subarray(o + 4, o + 8)); if (type !== "eXIf") out.push(src.subarray(o, o + 12 + len)); if (o + 12 + len === ihdrEnd) out.push(ch); o += 12 + len; }
    return join(out);
  }
  if (src.length >= 20 && dv.getUint32(0) === 0x52494646 && dv.getUint32(8) === 0x57454250) {
    const end = Math.min(src.length, 8 + dv.getUint32(4, true)), chunks: { type: string; b: Uint8Array }[] = [];
    for (let o = 12; o + 8 <= end;) { const len = dv.getUint32(o + 4, true), next = Math.min(end, o + 8 + len + (len & 1)); chunks.push({ type: String.fromCharCode(...src.subarray(o, o + 4)), b: src.slice(o, next) }); o = next; }
    let vp8x = chunks.find((c) => c.type === "VP8X");
    if (!vp8x) {
      // A simple WebP (one VP8 or VP8L chunk): add the VP8X header that makes room for EXIF, sized from the picture's own header.
      const img = chunks.find((c) => c.type === "VP8 " || c.type === "VP8L");
      if (!img || img.b.length < 18) return km("This WebP couldn't be read.");
      const b = img.b, q = new DataView(b.buffer, b.byteOffset);
      let w: number, h: number, alpha = false;
      if (img.type === "VP8 ") { if (b[11] !== 0x9d || b[12] !== 0x01 || b[13] !== 0x2a) return km("This WebP couldn't be read."); w = q.getUint16(14, true) & 0x3fff; h = q.getUint16(16, true) & 0x3fff; }
      else { if (b[8] !== 0x2f) return km("This WebP couldn't be read."); const v = q.getUint32(9, true); w = (v & 0x3fff) + 1; h = ((v >> 14) & 0x3fff) + 1; alpha = ((v >>> 28) & 1) === 1; }
      const x = new Uint8Array(18); x.set([0x56, 0x50, 0x38, 0x58, 10, 0, 0, 0, alpha ? 0x10 : 0]);
      x[12] = (w - 1) & 255; x[13] = ((w - 1) >> 8) & 255; x[14] = ((w - 1) >> 16) & 255; x[15] = (h - 1) & 255; x[16] = ((h - 1) >> 8) & 255; x[17] = ((h - 1) >> 16) & 255;
      vp8x = { type: "VP8X", b: x }; chunks.unshift(vp8x);
    }
    const old = chunks.find((c) => c.type === "EXIF"), oldT = old ? old.b.subarray(8 + (new DataView(old.b.buffer).getUint32(8) === 0x45786966 ? 6 : 0)) : null;
    const d = oldT && !e.from ? readDirs(oldT) : empty(); applyEdits(d, e);
    const tiff = writeDirs(d), ch = new Uint8Array(8 + tiff.length + (tiff.length & 1)); ch.set([0x45, 0x58, 0x49, 0x46]); new DataView(ch.buffer).setUint32(4, tiff.length, true); ch.set(tiff, 8);
    vp8x.b[8] |= 0x08;
    // EXIF comes after the picture data (and XMP before it, if any).
    const body = join([...chunks.filter((c) => c.type !== "EXIF" && c.type !== "XMP ").map((c) => c.b), ch, ...chunks.filter((c) => c.type === "XMP ").map((c) => c.b)]);
    const r = new Uint8Array(12 + body.length); r.set(src.subarray(0, 12)); r.set(body, 12); new DataView(r.buffer).setUint32(4, 4 + body.length, true);
    return r;
  }
  return km("Only JPEG, PNG and WebP can be edited here.");
}

// A TIFF with its resolution set (dpi/1 per inch). The first directory is copied to the end of the
// file with the three entries replaced or added, and the header pointed at it; the picture data and
// every other entry stay where they are.
export function setTiffDpi(src: Uint8Array, dpi: number): Uint8Array | string {
  if (src.length < 8) return km("This TIFF couldn't be read.");
  const dv = new DataView(src.buffer, src.byteOffset, src.byteLength), le = dv.getUint16(0) === 0x4949;
  if (dv.getUint16(2, le) !== 42) return src.length > 8 && dv.getUint16(2, le) === 43 ? km("BigTIFF files aren't supported.") : km("This TIFF couldn't be read.");
  const off = dv.getUint32(4, le);
  if (off + 2 > src.length) return km("This TIFF couldn't be read.");
  const n = dv.getUint16(off, le);
  if (off + 2 + n * 12 + 4 > src.length) return km("This TIFF couldn't be read.");
  const entries: Uint8Array[] = [], next = dv.getUint32(off + 2 + n * 12, le);
  for (let i = 0; i < n; i++) { const e = src.subarray(off + 2 + i * 12, off + 14 + i * 12), tag = new DataView(e.buffer, e.byteOffset).getUint16(0, le); if (tag !== 0x011a && tag !== 0x011b && tag !== 0x0128) entries.push(e); }
  const base = src.length + (src.length & 1), count = entries.length + 3, ratAt = base + 2 + count * 12 + 4, total = ratAt + 8;
  const out = new Uint8Array(total), o = new DataView(out.buffer);
  out.set(src); o.setUint32(4, base, le);
  const ent = (tag: number, type: number, val: (q: DataView) => void) => { const e = new Uint8Array(12), q = new DataView(e.buffer); q.setUint16(0, tag, le); q.setUint16(2, type, le); q.setUint32(4, 1, le); val(q); return e; };
  const all = [...entries, ent(0x011a, 5, (q) => q.setUint32(8, ratAt, le)), ent(0x011b, 5, (q) => q.setUint32(8, ratAt, le)), ent(0x0128, 3, (q) => q.setUint16(8, 2, le))]
    .sort((a, b) => new DataView(a.buffer, a.byteOffset).getUint16(0, le) - new DataView(b.buffer, b.byteOffset).getUint16(0, le));
  o.setUint16(base, count, le);
  all.forEach((e, i) => out.set(e, base + 2 + i * 12));
  o.setUint32(base + 2 + count * 12, next, le);
  o.setUint32(ratAt, dpi, le); o.setUint32(ratAt + 4, 1, le);
  return out;
}

// Report tag identifiers without copying personal metadata values to the UI.
export function exifSummary(bytes: ArrayBuffer) {
  const block = exifBlockOf(new Uint8Array(bytes));
  if (!block) return pm("No supported EXIF block detected");
  try {
    const dirs = readDirs(block);
    const tags = (["ifd0","exif","gps","ifd1"] as const).flatMap(dir =>
      dirs[dir].map(({tag}) => dir + "/" + ((dir === "gps" ? GPS : TAGS)[tag] ?? "0x" + tag.toString(16))));
    return "EXIF · " + tags.join(", ") + (dirs.thumb ? " · " + pm("Embedded thumbnail ({n} bytes)", { n: dirs.thumb.length }) : " · " + pm("No embedded EXIF thumbnail detected"));
  } catch { return pm("Unreadable EXIF block"); }
}

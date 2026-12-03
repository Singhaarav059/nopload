// EXIF from JPEG (APP1), PNG (eXIf) and WebP (EXIF chunk), and lossless
// metadata stripping for JPEG and PNG. Reads IFD0, the Exif IFD and GPS.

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

// PNG without text, time and EXIF chunks.
export function stripPng(buf: ArrayBuffer): Uint8Array {
  const b = new Uint8Array(buf), dv = new DataView(buf);
  const out: Uint8Array[] = [b.subarray(0, 8)];
  let o = 8;
  while (o + 8 <= b.length) {
    const len = dv.getUint32(o);
    const type = String.fromCharCode(...b.subarray(o + 4, o + 8));
    if (!["tEXt", "zTXt", "iTXt", "eXIf", "tIME"].includes(type)) out.push(b.subarray(o, o + 12 + len));
    o += 12 + len;
  }
  const r = new Uint8Array(out.reduce((a, x) => a + x.length, 0));
  let p = 0;
  for (const x of out) { r.set(x, p); p += x.length; }
  return r;
}

// WebP without its EXIF and XMP chunks, the picture untouched. Returns null
// for a file that isn't a well-formed RIFF WebP.
export function stripWebp(buf: ArrayBuffer): Uint8Array | null {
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
      out.push(c);
    } else if (type !== "EXIF" && type !== "XMP ") out.push(b.subarray(o, Math.min(next, end)));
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

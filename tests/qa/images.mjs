// Image tools end to end in a real browser, sizes checked by ffprobe: the crop
// area and shape land where asked, and the crop box on the page drags, keeps its
// shape, takes typed pixels and crops exactly what it shows, at desktop and
// phone width.
//
//   BASE_URL=http://localhost:3000 node tests/qa/images.mjs [--browsers chromium] [--only <case regex>]
//
// Pictures are made by ffmpeg in a temp folder of their own. Results:
// tests/qa/.results/images-<browser>.json.
import { createHash } from "node:crypto";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync, copyFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { deflateSync } from "node:zlib";
import { arg, base, engines, ensureServer, launch, must, recorder } from "./lib/common.mjs";
import { bundleKit } from "./lib/bundle.mjs";

const only = arg("only") ? new RegExp(arg("only")) : null;
const server = await ensureServer();
const code = await bundleKit();
const R = recorder("images");
const FX = mkdtempSync(join(tmpdir(), "qa-images-"));
const ff = (...a) => execFileSync("ffmpeg", ["-v", "error", "-y", ...a]);
ff("-f", "lavfi", "-i", "testsrc2=size=1200x800:duration=1", "-frames:v", "1", join(FX, "wide.png"));
ff("-f", "lavfi", "-i", "testsrc2=size=600x900:duration=1", "-frames:v", "1", "-q:v", "3", join(FX, "tall.jpg"));
ff("-f", "lavfi", "-i", "testsrc2=size=320x200:duration=1", "-frames:v", "1", join(FX, "small.bmp"));
// A JPEG that says 200 DPI (JFIF density), and a WebP (no DPI field) made by copying the PNG's pixels into a lossless WebP is not possible here, so a tiny real WebP header stands in.
{ const j = readFileSync(join(FX, "tall.jpg")); const b = Buffer.from(j); if (b[2] === 0xff && b[3] === 0xe0) { b[13] = 1; b.writeUInt16BE(200, 14); b.writeUInt16BE(200, 16); } writeFileSync(join(FX, "dpi200.jpg"), b); }
copyFileSync(new URL("../fixtures/images/orient-6.jpg", import.meta.url), join(FX, "orient-6.jpg"));
copyFileSync(new URL("../fixtures/images/drawing.svg", import.meta.url), join(FX, "drawing.svg"));
// Grainy, like a phone photo: a PNG of it is far bigger than the JPEG.
ff("-f", "lavfi", "-i", "testsrc2=size=640x480:duration=1", "-vf", "noise=alls=40:allf=t", "-frames:v", "1", "-q:v", "8", join(FX, "noisy.jpg"));
ff("-i", join(FX, "noisy.jpg"), "-q:v", "25", join(FX, "noisy-q.jpg"));
// The same two as PNGs, so the browser and ffmpeg compare identical pixels.
ff("-i", join(FX, "noisy.jpg"), join(FX, "noisy.png")); ff("-i", join(FX, "noisy-q.jpg"), join(FX, "noisy-q.png"));
// A 24-megapixel grainy photo, for the time limits.
ff("-f", "lavfi", "-i", "testsrc2=size=6000x4000:duration=1", "-vf", "noise=alls=30:allf=t", "-frames:v", "1", "-q:v", "4", join(FX, "big.jpg"));
// A 10-frame, 1-second animated GIF.
ff("-f", "lavfi", "-i", "testsrc2=size=160x120:rate=10:duration=1", "-loop", "0", join(FX, "anim.gif"));
// A photo with a Display P3 profile and a GPS position (made with Pillow; macOS has the profile).
const P3 = "/System/Library/ColorSync/Profiles/Display P3.icc";
if (!only || only.source !== "^compress ") try { execFileSync("python3", ["-c", `
import sys
from PIL import Image
im = Image.new("RGB", (64, 48), (200, 40, 40))
for x in range(32):
    for y in range(48): im.putpixel((x, y), (30, 90, 200))
ex = im.getexif(); ex[0x010f] = "QACam"
g = ex.get_ifd(0x8825); g[1] = "N"; g[2] = (12.0, 58.0, 17.76); g[3] = "E"; g[4] = (77.0, 35.0, 40.56)
icc = open(sys.argv[2], "rb").read() if sys.argv[2] else None
im.save(sys.argv[1], "JPEG", exif=ex, icc_profile=icc, quality=95)`, join(FX, "gps.jpg"), existsSync(P3) ? P3 : ""]); } catch { /* no Pillow: the case below fails and says so */ }
ff("-i", join(FX, "tall.jpg"), "-frames:v", "1", "-c:v", "libwebp", "-lossless", "0", "-q:v", "80", join(FX, "photo.webp")); // simple lossy (VP8)
ff("-i", join(FX, "wide.png"), "-frames:v", "1", join(FX, "wide.tif"));
// Three photos laid on a white scanner bed, with a speck of dust.
ff("-f", "lavfi", "-i", "color=white:s=1600x1200", "-f", "lavfi", "-i", "testsrc2=size=400x300", "-f", "lavfi", "-i", "testsrc2=size=500x350", "-f", "lavfi", "-i", "testsrc2=size=360x480", "-filter_complex", "[0][1]overlay=100:100[a];[a][2]overlay=800:150[b];[b][3]overlay=300:620,drawbox=x=1400:y=1000:w=4:h=4:color=black:t=fill", "-frames:v", "1", join(FX, "scan.png"));
writeFileSync(join(FX, "small.webp"), Buffer.from("UklGRhoAAABXRUJQVlA4TA0AAAAvAAAAEAcQERGIiP4HAA==", "base64"));
// RGBA PNGs written by hand: a 100×80 icon, see-through except a 40×30 red block at (10, 20), and a 24×24 solid blue one.
const crcT = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc = (b) => { let c = 0xffffffff; for (const x of b) c = crcT[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
const chunk = (t, d) => { const l = Buffer.alloc(4); l.writeUInt32BE(d.length); const td = Buffer.concat([Buffer.from(t), d]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([l, td, c]); };
const rgbaPng = (w, h, px) => { const raw = Buffer.alloc((w * 4 + 1) * h); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) Buffer.from(px(x, y)).copy(raw, y * (w * 4 + 1) + 1 + x * 4); const ih = Buffer.alloc(13); ih.writeUInt32BE(w, 0); ih.writeUInt32BE(h, 4); ih[8] = 8; ih[9] = 6; return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ih), chunk("IDAT", deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]); };
writeFileSync(join(FX, "icon-a.png"), rgbaPng(100, 80, (x, y) => (x >= 10 && x < 50 && y >= 20 && y < 50 ? [255, 0, 0, 255] : [0, 0, 0, 0])));
writeFileSync(join(FX, "icon-b.png"), rgbaPng(24, 24, () => [0, 0, 255, 255]));
// A photo with everything a camera writes: make, model, serial, software, artist, dates, GPS, a preview
// thumbnail (IFD1) and an XMP copy. The EXIF block is built by hand (big-endian TIFF).
ff("-f", "lavfi", "-i", "testsrc2=size=160x120:duration=1", "-frames:v", "1", "-q:v", "5", join(FX, "thumb.jpg"));
{
  const ent = (tag, type, buf, count) => ({ tag, type, buf, count }), asc = (tag, s) => ent(tag, 2, Buffer.from(s + "\0", "latin1"));
  const u32 = (v) => { const b = Buffer.alloc(4); b.writeUInt32BE(v); return b; }, rat = (tag, ...v) => { const b = Buffer.alloc(8 * v.length); v.forEach(([n, d], i) => { b.writeUInt32BE(n, i * 8); b.writeUInt32BE(d, i * 8 + 4); }); return ent(tag, 5, b); };
  const W = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 7: 1 };
  const dirSize = (es) => 2 + 12 * es.length + 4 + es.reduce((a, e) => a + (e.buf.length > 4 ? e.buf.length + (e.buf.length & 1) : 0), 0);
  const dir = (es, off, next) => { const b = Buffer.alloc(dirSize(es)); b.writeUInt16BE(es.length, 0); let d = 2 + 12 * es.length + 4; es.forEach((e, i) => { const p = 2 + i * 12; b.writeUInt16BE(e.tag, p); b.writeUInt16BE(e.type, p + 2); b.writeUInt32BE(e.count ?? e.buf.length / W[e.type], p + 4); if (e.buf.length <= 4) e.buf.copy(b, p + 8); else { b.writeUInt32BE(off + d, p + 8); e.buf.copy(b, d); d += e.buf.length + (e.buf.length & 1); } }); b.writeUInt32BE(next, 2 + 12 * es.length); return b; };
  const thumb = readFileSync(join(FX, "thumb.jpg"));
  const exif = [asc(0x9003, "2024:05:06 07:08:09"), asc(0xa431, "SN-998877")], gps = [asc(1, "N"), rat(2, [12, 1], [58, 1], [1776, 100]), asc(3, "E"), rat(4, [77, 1], [35, 1], [4056, 100])];
  const ifd0 = (eo, go) => [asc(0x010f, "QACam"), asc(0x0110, "Model X"), ent(0x0112, 3, Buffer.from([0, 1, 0, 0]), 1), asc(0x0131, "PhotoApp 1.0"), asc(0x013b, "Ada Lovelace"), ent(0x8769, 4, u32(eo)), ent(0x8825, 4, u32(go))];
  const s0 = dirSize(ifd0(0, 0)), oE = 8 + s0, oG = oE + dirSize(exif), o1 = oG + dirSize(gps), s1 = dirSize([0, 0, 0].map(() => ent(0, 4, u32(0)))), oT = o1 + s1;
  const ifd1 = [ent(0x0103, 3, Buffer.from([0, 6, 0, 0]), 1), ent(0x0201, 4, u32(oT)), ent(0x0202, 4, u32(thumb.length))];
  const tiff = Buffer.concat([Buffer.from("MM\0*"), u32(8), dir(ifd0(oE, oG), 8, o1), dir(exif, oE, 0), dir(gps, oG, 0), dir(ifd1, o1, 0), thumb]);
  const seg = (marker, body) => { const h = Buffer.alloc(4); h.writeUInt16BE(marker); h.writeUInt16BE(body.length + 2, 2); return Buffer.concat([h, body]); };
  const app1 = seg(0xffe1, Buffer.concat([Buffer.from("Exif\0\0", "latin1"), tiff])), xmp = seg(0xffe1, Buffer.from('http://ns.adobe.com/xap/1.0/\0<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"><rdf:Description xmlns:exif="http://ns.adobe.com/exif/1.0/" exif:GPSLatitude="12,58.296N"/></rdf:RDF></x:xmpmeta>', "latin1"));
  const photo = readFileSync(join(FX, "tall.jpg")), at = photo[2] === 0xff && photo[3] === 0xe0 ? 4 + photo.readUInt16BE(4) : 2;
  writeFileSync(join(FX, "camera.jpg"), Buffer.concat([photo.subarray(0, at), app1, xmp, photo.subarray(at)]));
}
// The same details in a PNG (eXIf) and a WebP (EXIF chunk), written by Pillow.
if (!only || only.source !== "^compress ") try { execFileSync("python3", ["-c", `
import sys
from PIL import Image
src = Image.open(sys.argv[1]); ex = src.getexif()
for out, fmt in ((sys.argv[2], "PNG"), (sys.argv[3], "WEBP")):
    src.convert("RGB").save(out, fmt, exif=ex.tobytes(), **({"lossless": True} if fmt == "WEBP" else {}))`, join(FX, "camera.jpg"), join(FX, "camera.png"), join(FX, "camera.webp")]); } catch { /* no Pillow: those cases fail and say so */ }
// What Pillow reads back: tag numbers in IFD0, the Exif IFD and GPS, and whether the picture opens.
const exifOf = (buf, ext) => { const p = join(FX, `ex-${Date.now()}.${ext}`); writeFileSync(p, buf); try { return JSON.parse(execFileSync("python3", ["-c", `
import sys, json
from PIL import Image
im = Image.open(sys.argv[1]); im.load(); ex = im.getexif()
print(json.dumps({"ifd0": sorted(ex.keys()), "exif": sorted(ex.get_ifd(0x8769).keys()), "gps": sorted(ex.get_ifd(0x8825).keys()), "size": im.size}))`, p]).toString()); } finally { rmSync(p, { force: true }); } };
// camera.jpg already shown turned 90° right (orientation 6), for combining turns.
{ const b = Buffer.from(readFileSync(join(FX, "camera.jpg"))), at = b.indexOf(Buffer.from([0x01, 0x12, 0x00, 0x03, 0, 0, 0, 1, 0, 1])); if (at > 0) b[at + 9] = 6; writeFileSync(join(FX, "turned6.jpg"), b); }
// A fixture as a data URL (what a picture option holds), and a hash to compare two results.
const dataUrl = (n) => `data:image/png;base64,${readFileSync(join(FX, n)).toString("base64")}`;
const sha = (b) => createHash("sha1").update(b).digest("hex");
const cardHash = {};
// The values the EXIF Editor writes, read back by Pillow.
const exifVals = (buf, ext) => { const p = join(FX, `ev-${Date.now()}.${ext}`); writeFileSync(p, buf); try { return JSON.parse(execFileSync("python3", ["-c", `
import sys, json
from PIL import Image
im = Image.open(sys.argv[1]); im.load(); ex = im.getexif(); e = ex.get_ifd(0x8769); g = ex.get_ifd(0x8825)
u = lambda v: v.encode("latin-1").decode("utf-8") if isinstance(v, str) else v
dms = lambda v, ref: None if v is None else round((float(v[0]) + float(v[1]) / 60 + float(v[2]) / 3600) * (-1 if ref in ("S", "W") else 1), 5)
print(json.dumps({"orient": ex.get(0x0112), "artist": u(ex.get(0x013b)), "copyright": u(ex.get(0x8298)), "desc": u(ex.get(0x010e)), "date": ex.get(0x0132), "taken": e.get(0x9003), "make": ex.get(0x010f), "lat": dms(g.get(2), g.get(1)), "lng": dms(g.get(4), g.get(3)), "gps": len(g), "size": im.size}))`, p]).toString()); } finally { rmSync(p, { force: true }); } };
// DPI as Pillow reads it: the file's own density (TIFF, JPEG, PNG) or EXIF XResolution (WebP), plus the size it decodes to.
const pilDpi = (buf, ext) => { const p = join(FX, `pd-${Date.now()}.${ext}`); writeFileSync(p, buf); try { return JSON.parse(execFileSync("python3", ["-c", `
import sys, json
from PIL import Image
im = Image.open(sys.argv[1]); im.load(); x = im.getexif().get(0x011a); d = im.info.get("dpi")
print(json.dumps({"dpi": round(float(d[0])) if d else None, "exif": round(float(x)) if x else None, "unit": im.getexif().get(0x0128), "size": im.size, "mode": im.mode}))`, p]).toString()); } finally { rmSync(p, { force: true }); } };
// The compressed picture itself: from the start-of-scan segment on (walking segments, so a thumbnail's own SOS inside EXIF isn't taken).
const scanData = (b) => { let o = 2; while (o + 4 <= b.length && b[o] === 0xff && b[o + 1] !== 0xda) o += 2 + b.readUInt16BE(o + 2); return b.subarray(o); };
// A flat, low-contrast photo (auto levels), a mid-grey and a white square (shadows, vignette).
ff("-f", "lavfi", "-i", "testsrc2=size=400x300:duration=1", "-vf", "eq=contrast=0.35:saturation=0.3", "-frames:v", "1", join(FX, "flat.png"));
writeFileSync(join(FX, "dark.png"), rgbaPng(200, 200, () => [40, 40, 40, 255])); // exact RGB (ffmpeg's colour source goes through YUV: 40 → 38)
writeFileSync(join(FX, "white.png"), rgbaPng(200, 200, () => [255, 255, 255, 255]));
// Darkest and brightest brightness (Y, 0-255) by ffmpeg's signalstats.
const ylevels = (buf) => { const p = join(FX, `yl-${Date.now()}.png`); writeFileSync(p, buf); try { const t = spawnSync("ffmpeg", ["-hide_banner", "-i", p, "-vf", "signalstats,metadata=print", "-f", "null", "-"], { encoding: "utf8" }).stderr; return { min: +(t.match(/YMIN=(\d+)/)?.[1] ?? -1), max: +(t.match(/YMAX=(\d+)/)?.[1] ?? -1) }; } finally { rmSync(p, { force: true }); } };
// PSNR of the same crop of a result and a fixture (99 = identical).
const cropPsnr = (buf, src, crop) => { const a = join(FX, `cp-${Date.now()}.png`); writeFileSync(a, buf); try { return psnrDb(spawnSync("ffmpeg", ["-hide_banner", "-i", a, "-i", join(FX, src), "-lavfi", `[0]crop=${crop},format=rgb24[o];[1]crop=${crop},format=rgb24[r];[o][r]psnr`, "-f", "null", "-"], { encoding: "utf8" }).stderr); } finally { rmSync(a, { force: true }); } };
// One pixel of a picture as [r, g, b, a].
const pixel = (buf, x, y) => { const p = join(FX, `px-${Date.now()}.png`); writeFileSync(p, buf); try { return [...execFileSync("ffmpeg", ["-v", "error", "-i", p, "-vf", `crop=1:1:${x}:${y},format=rgba`, "-f", "rawvideo", "-"])]; } finally { rmSync(p, { force: true }); } };
const white = (c) => c[0] > 240 && c[1] > 240 && c[2] > 240;

const size = (buf, name) => {
  const p = join(FX, `out-${Date.now()}-${name.replace(/[^\w.-]/g, "_")}`);
  writeFileSync(p, buf);
  try {
    const j = JSON.parse(execFileSync("ffprobe", ["-v", "error", "-show_entries", "stream=width,height,codec_name", "-of", "json", p]).toString());
    return { w: j.streams[0].width, h: j.streams[0].height, codec: j.streams[0].codec_name };
  } catch { return {}; } // not a picture (a manifest, XML, SVG)
  finally { rmSync(p, { force: true }); }
};
const anim = (buf, name) => {
  const p = join(FX, `anim-${Date.now()}-${name.replace(/[^\w.-]/g, "_")}`);
  writeFileSync(p, buf);
  try {
    const j = JSON.parse(execFileSync("ffprobe", ["-v", "error", "-count_frames", "-show_entries", "stream=codec_name,width,height,nb_read_frames:format=duration", "-of", "json", p]).toString());
    return { codec: j.streams[0].codec_name, w: j.streams[0].width, h: j.streams[0].height, frames: +j.streams[0].nb_read_frames, dur: +(+j.format.duration).toFixed(2) };
  } finally { rmSync(p, { force: true }); }
};
const loopsOf = (b) => { const i = b.indexOf("NETSCAPE2.0"); return i < 0 ? "none" : b.readUInt16LE(i + 13); };
const stat = (r, k) => String((r.stats ?? []).find(([a]) => a === k)?.[1] ?? "");
const near = (x, want, tol, what) => must(Math.abs(x - want) <= tol, `${what} ${x}, wanted ${want} ± ${tol}`);
// Pixels per inch a PNG says it prints at (pHYs chunk), or a JPEG's JFIF density.
const dpiOf = (b) => { const i = b.indexOf("pHYs"); if (i > 0) return Math.round(b.readUInt32BE(i + 4) * 0.0254); if (b[0] === 0xff && b[6] === 0x4a && b[13] === 1) return b.readUInt16BE(14); return 0; };
// How close a result is to ffmpeg's own scaler with the same filter (PSNR, dB).
const psnr = (buf, src, w, h, flags) => {
  const a = join(FX, `psnr-${Date.now()}.png`);
  writeFileSync(a, buf);
  try {
    const vf = w ? `scale=${w}:${h}:flags=${flags}` : flags;
    return spawnSync("ffmpeg", ["-hide_banner", "-i", a, "-i", join(FX, src), "-lavfi", `[1]${vf},format=rgb24[r];[0]format=rgb24[o];[o][r]psnr`, "-f", "null", "-"], { encoding: "utf8" }).stderr;
  } finally { rmSync(a, { force: true }); }
};
const psnrDb = (t) => +(t.match(/average:([\d.]+|inf)/)?.[1]?.replace("inf", "99") ?? 0);
const dims = (p) => p.map((x) => `${x.w}×${x.h}`).join(", ");

// Invented TIFF Artist and deliberately synthetic GPS at 0°, 0° (no real person or location data).
const marker = Buffer.from("ALLKIT_SYNTHETIC_PRIVATE_METADATA\0");
const gpsAt = 38 + marker.length, valuesAt = gpsAt + 54;
const tiff = Buffer.alloc(valuesAt + 48);
const addTag = (at,id,kind,count,value) => {
  tiff.writeUInt16LE(id,at);tiff.writeUInt16LE(kind,at+2);tiff.writeUInt32LE(count,at+4);tiff.writeUInt32LE(value,at+8);
};
tiff.write("II",0);tiff.writeUInt16LE(42,2);tiff.writeUInt32LE(8,4);tiff.writeUInt16LE(2,8);
addTag(10,0x013b,2,marker.length,38);addTag(22,0x8825,4,1,gpsAt);marker.copy(tiff,38);
tiff.writeUInt16LE(4,gpsAt);
addTag(gpsAt+2,1,2,2,"N".charCodeAt(0));addTag(gpsAt+14,2,5,3,valuesAt);
addTag(gpsAt+26,3,2,2,"E".charCodeAt(0));addTag(gpsAt+38,4,5,3,valuesAt+24);
for(let n=0;n<6;n++)tiff.writeUInt32LE(1,valuesAt+8*n+4);
const getExif = b => {
  if (b[0]===255&&b[1]===216) {
    for(let at=2;at+10<b.length&&b[at]===255&&b[at+1]!==218;){
      const len=b.readUInt16BE(at+2);if(len<2||at+2+len>b.length)break;
      if(b[at+1]===225&&b.toString("ascii",at+4,at+10)==="Exif\0\0")return b.subarray(at+10,at+2+len);
      at+=2+len;
    }
  }
  if(b[0]===137&&b.toString("ascii",1,4)==="PNG") {
    for(let at=8;at+12<b.length;){
      const len=b.readUInt32BE(at);if(at+12+len>b.length)break;
      if(b.toString("ascii",at+4,at+8)==="eXIf")return b.subarray(at+8,at+8+len);
      at+=12+len;
    }
  }
};
const hasSyntheticGPS = b => {
  const x=getExif(b);if(!x)return false;
  const le=x.toString("ascii",0,2)==="II";
  const u16=at=>le?x.readUInt16LE(at):x.readUInt16BE(at);
  const u32=at=>le?x.readUInt32LE(at):x.readUInt32BE(at);
  try {
    const ifd=u32(4);
    for(let i=0;i<u16(ifd);i++){
      const at=ifd+2+12*i;if(u16(at)!==0x8825)continue;
      const gps=u32(at+8), coords=[];
      for(let j=0;j<u16(gps);j++){
        const id=gps+2+12*j,tag=u16(id);
        if((tag===2||tag===4)&&u16(id+2)===5&&u32(id+4)===3){
          const value=u32(id+8);coords.push([0,8,16].every(d=>u32(value+d)===0&&u32(value+d+4)===1));
        }
      }
      return coords.length===2&&coords.every(Boolean);
    }
  }catch{ /* no complete GPS tags */ }
  return false;
};
const marked0 = readFileSync(join(FX,"noisy-q.jpg")), segment=Buffer.alloc(10);
segment.writeUInt16BE(0xffe1,0);segment.writeUInt16BE(tiff.length+8,2);segment.write("Exif",4);
const marked = Buffer.concat([marked0.subarray(0,2),segment,tiff,marked0.subarray(2)]);
must(marked.includes(marker)&&hasSyntheticGPS(marked), "synthetic EXIF marker was not written");
writeFileSync(join(FX,"marked.jpg"),marked);
const compressedBytes = r => Buffer.from(r.files[0].b64,"base64");
const CASES = [
  ["crop 1:1 centred", "crop-image", ["wide.png"], { ratio: "1:1", anchor: "c" }, (r, p) => must(p[0].w === 800 && p[0].h === 800, dims(p))],
  ["crop free area", "crop-image", ["wide.png"], { ratio: "free", x: 10, y: 25, w: 50, h: 50 }, (r, p) => must(p[0].w === 600 && p[0].h === 400, dims(p))],
  ["crop 16:9 inside area", "crop-image", ["wide.png"], { ratio: "16:9", anchor: "t", x: 0, y: 0, w: 50, h: 100 }, (r, p) => { near(p[0].w, 600, 1, "width"); near(p[0].h, 338, 1, "height"); }],
  ["crop typed shape 3:2 on tall", "crop-image", ["tall.jpg"], { ratio: "3:2", anchor: "b" }, (r, p) => { near(p[0].w, 600, 1, "width"); near(p[0].h, 400, 1, "height"); }],
  ["crop batch keeps percent", "crop-image", ["wide.png", "tall.jpg"], { ratio: "free", x: 0, y: 0, w: 50, h: 50 }, (r, p) => { must(p.length === 2, `files ${p.length}`); must(p[0].w === 600 && p[0].h === 400 && p[1].w === 300 && p[1].h === 450, dims(p)); }],
  // Resizer: filters, common sizes, print size with DPI, several sizes at once, rounding.
  ["resize width with Lanczos", "image-resizer", ["wide.png"], { mode: "width", w: 300, method: "lanczos" }, (r, p) => { must(p[0].w === 300 && p[0].h === 200, dims(p)); const db = psnrDb(psnr(p[0].buf, "wide.png", 300, 200, "lanczos")); must(db > 30, `PSNR against ffmpeg Lanczos ${db} dB`); return `${dims(p)} · ${db} dB vs ffmpeg`; }],
  ["resize bicubic + sharpen", "image-resizer", ["tall.jpg"], { mode: "long", long: 450, method: "bicubic", sharp: true }, (r, p) => must(p[0].w === 300 && p[0].h === 450, dims(p))],
  ["resize nearest 3× pixel art", "image-resizer", ["small.bmp"], { mode: "percent", pct: 300, method: "nearest" }, (r, p) => must(p[0].w === 960 && p[0].h === 600, dims(p))],
  ["resize preset Instagram square (crop)", "image-resizer", ["wide.png"], { mode: "preset", preset: "ig-post", fit: "cover" }, (r, p) => must(p[0].w === 1080 && p[0].h === 1080, dims(p))],
  ["resize preset story (pad)", "image-resizer", ["wide.png"], { mode: "preset", preset: "story", fit: "pad", fmt: "jpeg" }, (r, p) => must(p[0].w === 1080 && p[0].h === 1920 && p[0].codec === "mjpeg", `${dims(p)} ${p[0].codec}`)],
  ["resize print 10 cm at 300 DPI", "image-resizer", ["wide.png"], { mode: "print", pw: 10, ph: 0, unit: "cm", dpi: "300" }, (r, p) => { must(p[0].w === 1181 && p[0].h === 787, dims(p)); must(dpiOf(p[0].buf) === 300, `dpi ${dpiOf(p[0].buf)}`); }],
  ["resize print 4×6 in JPG at 150", "image-resizer", ["tall.jpg"], { mode: "print", pw: 4, ph: 6, unit: "in", dpi: "150", fit: "cover" }, (r, p) => { must(p[0].w === 600 && p[0].h === 900, dims(p)); must(dpiOf(p[0].buf) === 150, `dpi ${dpiOf(p[0].buf)}`); }],
  ["resize srcset widths", "image-resizer", ["wide.png"], { mode: "set", setKind: "widths", widths: "320, 640, 2000" }, (r, p) => { must(p.length === 2 && p[0].w === 320 && p[1].w === 640 && p[1].name.endsWith("-640w.png"), `${dims(p)} ${p.map((x) => x.name)}`); must(r.files.some((f) => f.name === "srcset.html" && Buffer.from(f.b64, "base64").toString().includes('srcset="wide-320w.png 320w, wide-640w.png 640w"')), "srcset.html"); must(/2000 px/.test(r.note), r.note); }],
  ["resize @1x @2x @3x", "image-resizer", ["wide.png"], { mode: "set", setKind: "retina", base: 300, fmt: "webp" }, (r, p) => must(p.map((x) => x.w).join() === "300,600,900" && p[1].name === "wide@2x.webp", `${dims(p)} ${p.map((x) => x.name)}`)],
  ["resize round to 16", "image-resizer", ["wide.png"], { mode: "width", w: 1000, mult: 16 }, (r, p) => must(p[0].w === 1008 && p[0].h === 672, dims(p))],
  ["resize don't shrink", "image-resizer", ["small.bmp"], { mode: "width", w: 100, noDown: true }, (r, p) => must(p[0].w === 320, dims(p))],
  // Collage layouts.
  ["collage grid as before", "photo-collage", ["wide.png", "tall.jpg", "noisy.jpg"], {}, (r, p) => must(p[0].w === 1236 && p[0].h === 1236 && p[0].codec === "mjpeg", `${dims(p)} ${p[0].codec}`)],
  ["collage one row", "photo-collage", ["wide.png", "tall.jpg", "noisy.jpg"], { layout: "row" }, (r, p) => must(p[0].w === 1848 && p[0].h === 624, dims(p))],
  ["collage big left square", "photo-collage", ["wide.png", "tall.jpg", "noisy.jpg", "small.bmp", "wide.png", "tall.jpg"], { layout: "big-left", whole: "1:1", W: 1600 }, (r, p) => must(p[0].w === 1600 && p[0].h === 1600, dims(p))],
  ["collage big top story PNG", "photo-collage", ["wide.png", "tall.jpg", "noisy.jpg"], { layout: "big-top", whole: "9:16", W: 1080, fmt: "png" }, (r, p) => must(p[0].w === 1080 && p[0].h === 1920 && p[0].codec === "png", `${dims(p)} ${p[0].codec}`)],
  ["collage mosaic keeps width", "photo-collage", ["wide.png", "tall.jpg", "noisy.jpg", "small.bmp", "wide.png"], { layout: "mosaic", W: 1500 }, (r, p) => { must(p[0].w === 1500 && p[0].h > 300, dims(p)); return `${dims(p)} · ${r.note}`; }],
  // Favicons: every file the HTML points at exists; SVG keeps a vector source; maskable sits in the safe circle.
  ["favicon full set", "favicon-generator", ["wide.png"], { tiles: true, dark: "white", theme: "#112233" }, (r) => {
    const names = r.files.map((f) => f.name), file = (n) => Buffer.from(r.files.find((f) => f.name === n)?.b64 ?? "", "base64");
    for (const n of ["favicon.ico", "favicon.svg", "maskable-icon-512x512.png", "mstile-150x150.png", "browserconfig.xml", "site.webmanifest", "apple-touch-icon.png"]) must(names.includes(n), `missing ${n}`);
    const man = JSON.parse(file("site.webmanifest").toString());
    must(man.icons.some((i) => i.purpose === "maskable"), JSON.stringify(man.icons));
    const svg = file("favicon.svg").toString();
    must(/<image /.test(svg) && /prefers-color-scheme: dark/.test(svg), svg.slice(0, 200));
    must(/href="\/favicon.svg"/.test(r.text ?? "") && /browserconfig/.test(r.text ?? ""), r.text);
    return names.join(", ");
  }],
  ["favicon from SVG keeps vectors", "favicon-generator", ["drawing.svg"], { dark: "same" }, (r) => { const svg = Buffer.from(r.files.find((f) => f.name === "favicon.svg").b64, "base64").toString(); must(!/<image /.test(svg) && /<svg[^>]*width="100%"/.test(svg) && !/prefers-color-scheme/.test(svg), svg.slice(0, 300)); const roots = [...svg.matchAll(/<svg\b[^>]*>/g)]; must(roots.every((m) => (m[0].match(/\swidth=/g) ?? []).length <= 1) && /viewBox="0 0 200 100"/.test(svg), `attributes doubled: ${roots.map((m) => m[0]).join(" | ")}`); }],
  // Social sizes: every size at once; the crop keeps the part asked for.
  ["instagram every size", "instagram-image-resizer", ["wide.png"], { every: true }, (r, p) => { must(p.length === 5 && r.files.some((f) => f.name === "wide-story-reel-1080x1920.jpg"), `${dims(p)} ${r.files.map((f) => f.name)}`); return r.files.map((f) => f.name).join(", "); }],
  ["social crop keeps the top", "social-media-image-resizer", ["tall.jpg"], { size: "1080x1080", fit: "cover", focus: "t", fmt: "png" }, (r, p) => { must(p[0].w === 1080 && p[0].h === 1080, dims(p)); const db = psnrDb(psnr(p[0].buf, "tall.jpg", 0, 0, "scale=1080:1620:flags=lanczos,crop=1080:1080:0:0")); must(db > 28, `vs ffmpeg top crop ${db} dB`); return `${db} dB`; }],
  // Compare: PSNR agrees with ffmpeg's; views.
  ["compare PSNR and SSIM", "compare-images", ["noisy.png", "noisy-q.png"], {}, (r) => { const ps = parseFloat(stat(r, "PSNR")), ss = parseFloat(stat(r, "SSIM")); const ref = psnrDb(spawnSync("ffmpeg", ["-hide_banner", "-i", join(FX, "noisy.png"), "-i", join(FX, "noisy-q.png"), "-lavfi", "[0]format=rgb24[a];[1]format=rgb24[b];[a][b]psnr", "-f", "null", "-"], { encoding: "utf8" }).stderr); near(ps, ref, 0.05, "PSNR vs ffmpeg"); const sref = +(spawnSync("ffmpeg", ["-hide_banner", "-i", join(FX, "noisy.png"), "-i", join(FX, "noisy-q.png"), "-lavfi", "[0]format=gray[a];[1]format=gray[b];[a][b]ssim", "-f", "null", "-"], { encoding: "utf8" }).stderr.match(/All:([\d.]+)/)?.[1] ?? 0); near(ss, sref, 0.02, "SSIM vs ffmpeg"); return `PSNR ${ps} (ffmpeg ${ref}) · SSIM ${ss} (ffmpeg ${sref})`; }],
  ["compare identical", "compare-images", ["wide.png", "wide.png"], { view: "heat" }, (r) => must(/∞/.test(stat(r, "PSNR")) && /^1(\.0+)? /.test(stat(r, "SSIM")), `${stat(r, "PSNR")} ${stat(r, "SSIM")}`)],
  ["compare side by side", "compare-images", ["wide.png", "tall.jpg"], { view: "side" }, (r, p) => must(p[0].w === 2416 && p[0].h === 900, dims(p))],
  // Split.
  ["split grid 3×1 as before", "split-image", ["wide.png"], {}, (r, p) => must(p.length === 3 && p[0].w === 400 && p[0].h === 800 && r.files[0].name === "wide-1-1.jpg", `${dims(p)} ${r.files[0].name}`)],
  ["split by 500 px tiles", "split-image", ["wide.png"], { by: "size", tw: 500, th: 500 }, (r, p) => must(p.length === 6 && p[2].w === 200 && p[5].h === 300, dims(p))],
  ["split carousel 3 × 4:5", "split-image", ["wide.png"], { by: "carousel", slides: 3, slide: "1080x1350" }, (r, p) => must(p.length === 3 && p.every((x) => x.w === 1080 && x.h === 1350) && r.files[2].name === "wide-slide-3.jpg", `${dims(p)} ${r.files.map((f) => f.name)}`)],
  ["split overlap 20", "split-image", ["wide.png"], { cols: 2, rows: 2, overlap: 20 }, (r, p) => must(p[0].w === 620 && p[0].h === 420, dims(p))],
  // Compressor: never a bigger file without saying so; the original is kept when it's already smaller.
  ["compress PNG to JPG saves", "image-compressor", ["wide.png"], { fmt: "jpeg" }, (r, p) => { must(p[0].codec === "mjpeg" && /% smaller/.test(r.note), `${p[0].codec} ${r.note}`); return r.note; }],
  ["compress intent strips private EXIF when converted output is bigger", "image-compressor", ["marked.jpg"], { fmt:"png", e_colors:"0" }, (r,p) => {
    const x=compressedBytes(r);must(p[0].codec==="png" && p[0].w===640 && p[0].h===480 && r.files[0].type==="image/png" && r.files[0].name==="marked.png", JSON.stringify(p));
    must(!x.includes(marker) && !hasSyntheticGPS(x) && x.length>marked.length, "output must re-encode without the synthetic metadata even when larger");
  }],
  ["compress intent ignores stale EXIF keep in same format", "image-compressor", ["marked.jpg"], { fmt:"jpeg",q:1,e_meta:"keep",keepExif:false }, (r,p) => {
    const x=compressedBytes(r);must(p[0].codec==="mjpeg" && r.files[0].type==="image/jpeg" && /\.jpe?g$/i.test(r.files[0].name) && x.length>marked.length && !x.includes(marker) && !hasSyntheticGPS(x),"JPEG copy must not retain synthetic metadata");
  }],
  ["compress intent retains smaller original after explicit compatible opt-in", "image-compressor", ["marked.jpg"], { fmt:"jpeg",q:1,keepExif:true }, (r,p) => {
    must(p[0].codec==="mjpeg" && r.files[0].type==="image/jpeg" && r.files[0].name==="marked.jpg" && compressedBytes(r).equals(marked) && /kept as it was/.test(r.note),r.note);
  }],
  ["compress intent does not undo width or format even with metadata opt-in", "image-compressor", ["marked.jpg"], { fmt:"png",e_colors:"0",keepExif:true,maxw:320 }, (r,p) => {
    must(p[0].codec==="png" && p[0].w===320 && p[0].h===240 && r.files[0].type==="image/png" && r.files[0].name==="marked.png",JSON.stringify(p));
    must(compressedBytes(r).includes(marker)&&hasSyntheticGPS(compressedBytes(r)),"expected explicit EXIF opt-in to retain invented marker");
  }],
  ["compress can be told to keep bigger", "image-compressor", ["noisy.jpg"], { fmt: "png", keepSmaller: false }, (r) => must(r.files[0].name === "noisy.png" && /% bigger/.test(r.note), `${r.files[0].name} ${r.note}`)],
  // Compress to a size: under the target, inside a range, PNG by colours, exact pixel size, and a verdict per file.
  ["to-KB JPG under 50", "compress-image-to-kb", ["wide.png"], { kb: 50, fmt: "jpeg" }, (r) => { must(r.files[0] ? true : false, "no file"); const n = Buffer.from(r.files[0].b64, "base64").length; must(n <= 50 * 1024 && n > 35 * 1024, `${n} bytes`); must(/✓ under 50\.0 KB/.test(r.note), r.note); return `${(n / 1024).toFixed(1)} KB · ${r.note}`; }],
  ["to-KB range 20–50 exam size", "compress-image-to-kb", ["tall.jpg"], { kb: 50, minkb: 20, fmt: "jpeg", exw: 200, exh: 230 }, (r, p) => { const n = Buffer.from(r.files[0].b64, "base64").length; must(p[0].w === 200 && p[0].h === 230, dims(p)); must(n >= 20 * 1024 && n <= 50 * 1024 ? true : /✗ under the minimum/.test(r.note), `${n} bytes · ${r.note}`); return `${dims(p)} ${(n / 1024).toFixed(1)} KB · ${r.note}`; }],
  ["to-KB minimum reached by enlarging", "compress-image-to-kb", ["small.bmp"], { kb: 120, minkb: 60, fmt: "jpeg" }, (r, p) => { const n = Buffer.from(r.files[0].b64, "base64").length; must(n >= 60 * 1024 && n <= 120 * 1024, `${n} bytes · ${r.note}`); must(/enlarged/.test(r.note) && /✓/.test(r.note), r.note); return `${dims(p)} ${(n / 1024).toFixed(1)} KB · ${r.note}`; }],
  ["to-KB PNG by colours", "compress-image-to-kb", ["wide.png"], { kb: 40, fmt: "png" }, (r, p) => { const n = Buffer.from(r.files[0].b64, "base64").length; must(p[0].codec === "png" && n <= 40 * 1024, `${p[0].codec} ${n}`); must(/\d+ colours/.test(r.note), r.note); return `${dims(p)} ${(n / 1024).toFixed(1)} KB · ${r.note}`; }],
  ["to-KB batch says how many in range", "compress-image-to-kb", ["wide.png", "tall.jpg"], { kb: 40, minkb: 10, fmt: "webp" }, (r) => must(/^2 of 2 in range/.test(r.note), r.note)],
  ["to-KB JPG settings apply (4:2:0, baseline)", "compress-image-to-kb", ["tall.jpg"], { kb: 30, fmt: "jpeg", e_sub: "420", e_prog: false }, (r) => { const b = Buffer.from(r.files[0].b64, "base64"); must(b.length <= 30 * 1024, `${b.length}`); must(b.includes(Buffer.from([0xff, 0xc0])) && !b.includes(Buffer.from([0xff, 0xc2])), "not baseline"); return r.note; }],
  ["to-KB minimum over target refused", "compress-image-to-kb", ["wide.png"], { kb: 20, minkb: 30 }, (r) => must(/more than the target/.test(r.error ?? ""), r.error)],
  // Rotate: right angles and flips match ffmpeg pixel for pixel; straighten crops the corners away.
  ["rotate 90 right", "rotate-image", ["wide.png"], { a: "90" }, (r, p) => { must(p[0].w === 800 && p[0].h === 1200, dims(p)); const db = psnrDb(psnr(p[0].buf, "wide.png", 0, 0, "transpose=1")); must(db > 40, `vs ffmpeg ${db} dB`); return `${dims(p)} · ${db} dB`; }],
  ["rotate 90 + mirror", "rotate-image", ["wide.png"], { a: "90", flip: "h" }, (r, p) => { const db = psnrDb(psnr(p[0].buf, "wide.png", 0, 0, "transpose=1,hflip")); must(db > 40, `vs ffmpeg ${db} dB`); return `${dims(p)} · ${db} dB`; }],
  ["flip only, top to bottom", "rotate-image", ["wide.png"], { a: "0", flip: "v" }, (r, p) => { must(p[0].w === 1200 && p[0].h === 800, dims(p)); const db = psnrDb(psnr(p[0].buf, "wide.png", 0, 0, "vflip")); must(db > 40, `vs ffmpeg ${db} dB`); return `${dims(p)} · ${db} dB`; }],
  ["straighten 10° crops corners", "rotate-image", ["wide.png"], { a: "custom", deg: 10, edge: "crop" }, (r, p) => { near(p[0].w, 1110, 1, "width"); near(p[0].h, 617, 1, "height"); }],
  ["custom 30° see-through", "rotate-image", ["wide.png"], { a: "custom", deg: 30, edge: "clear" }, (r, p) => { near(p[0].w, 1439, 1, "width"); near(p[0].h, 1293, 1, "height"); }],
  ["rotate says the camera tag turned it", "rotate-image", ["orient-6.jpg"], { a: "90" }, (r) => { must(/camera rotation tag/.test(r.note ?? ""), r.note); return r.note; }],
  ["old fill switch still works", "rotate-image", ["wide.png"], { a: "custom", deg: 30, fill: true, bg: "#ff0000" }, (r, p) => near(p[0].w, 1439, 1, "width")],
  // Passport photos: true size at the DPI asked, sheets, copies, file-size cap for forms.
  ["passport 35×45 at 300", "passport-photo-maker", ["tall.jpg"], { size: "35x45", sheet: "single" }, (r, p) => { must(p[0].w === 413 && p[0].h === 531, dims(p)); must(dpiOf(p[0].buf) === 300, `dpi ${dpiOf(p[0].buf)}`); }],
  ["passport typed 2x2in", "passport-photo-maker", ["tall.jpg"], { size: "2x2in", sheet: "single" }, (r, p) => must(p[0].w === 600 && p[0].h === 600, dims(p))],
  ["passport Canada at 600 DPI", "passport-photo-maker", ["tall.jpg"], { size: "50x70", sheet: "single", dpi: "600" }, (r, p) => { must(p[0].w === 1181 && p[0].h === 1654, dims(p)); must(dpiOf(p[0].buf) === 600, `dpi ${dpiOf(p[0].buf)}`); }],
  ["passport 5×7 sheet", "passport-photo-maker", ["tall.jpg"], { size: "35x45", sheet: "5x7" }, (r, p) => must(p[0].w === 2100 && p[0].h === 1500, dims(p))],
  ["passport form cap 50 KB", "passport-photo-maker", ["tall.jpg"], { size: "35x45", sheet: "single", e_kb: 50 }, (r, p) => { const n = p[0].buf.length; must(n <= 50 * 1024 && p[0].w === 413, `${n} bytes ${dims(p)}`); return `${dims(p)} ${(n / 1024).toFixed(1)} KB`; }],
  ["passport too big for sheet refused", "passport-photo-maker", ["tall.jpg"], { size: "200x200", sheet: "4x6" }, (r) => must(/doesn't fit on that sheet/.test(r.error ?? ""), r.error)],
  // DPI: says what it was and what it prints at; set by DPI or by print width; pixels untouched.
  ["split scan finds three photos in reading order", "split-scanned-photos", ["scan.png"], { mode: "auto", fmt: "png" }, (r, p) => { must(p.length === 3, `${p.length} files`); const want = [[400, 300], [500, 350], [360, 480]]; p.forEach((x, i) => must(Math.abs(x.w - want[i][0]) <= 4 && Math.abs(x.h - want[i][1]) <= 4, `#${i + 1} ${x.w}×${x.h}`)); must(r.files.map((f) => f.name).join() === "scan-1.png,scan-2.png,scan-3.png" && /3 photos/.test(r.note), `${r.files.map((f) => f.name)} ${r.note}`); return dims(p); }],
  ["split scan typed areas, percent and pixels", "split-scanned-photos", ["wide.png"], { mode: "areas", areas: "0, 0, 50%, 50%\n600 400 600 400", fmt: "jpeg" }, (r, p) => { must(p.length === 2 && p.every((x) => x.w === 600 && x.h === 400 && x.codec === "mjpeg"), dims(p)); }],
  ["split scan bad line refused", "split-scanned-photos", ["wide.png"], { mode: "areas", areas: "1, 2, 3" }, (r) => must(/Line 1 needs four/.test(r.error ?? ""), r.error)],
  ["split scan margin minus trims", "split-scanned-photos", ["scan.png"], { mode: "auto", pad: -10, fmt: "png" }, (r, p) => must(p.length === 3 && Math.abs(p[0].w - 380) <= 4, dims(p))],
  ["DPI set 300 on a PNG", "change-image-dpi", ["wide.png"], { by: "dpi", dpi: "300" }, (r, p) => { must(dpiOf(p[0].buf) === 300 && p[0].w === 1200, `dpi ${dpiOf(p[0].buf)} ${dims(p)}`); const row = r.table?.rows?.[0] ?? []; must(String(row[4]) === "300" && /10\.2 cm/.test(String(row[5])), JSON.stringify(row)); return row.join(" | "); }],
  ["DPI by print width 4 in", "change-image-dpi", ["tall.jpg"], { by: "width", pw: 4, unit: "in" }, (r, p) => { must(dpiOf(p[0].buf) === 150, `dpi ${dpiOf(p[0].buf)}`); return r.table?.rows?.[0]?.join(" | "); }],
  ["DPI reads the old value", "change-image-dpi", ["dpi200.jpg"], { by: "dpi", dpi: "72" }, (r, p) => { const row = r.table?.rows?.[0] ?? []; must(String(row[2]) === "200" && dpiOf(p[0].buf) === 72, JSON.stringify(row)); return row.join(" | "); }],
  ["DPI batch with a BMP named", "change-image-dpi", ["wide.png", "tall.jpg", "small.bmp"], { by: "dpi", dpi: "150" }, (r, p) => { must(p.length === 2, `files ${p.length}`); must((r.failed ?? []).some((f) => f.name === "small.bmp" && /BMP/.test(f.error)), JSON.stringify(r.failed)); }],
  ["DPI on a lossy WebP", "change-image-dpi", ["photo.webp"], { by: "dpi", dpi: "300" }, (r) => { const b = Buffer.from(r.files[0].b64, "base64"), v = pilDpi(b, "webp"); must(v.exif === 300 && v.unit === 2 && v.size[0] === 600 && v.size[1] === 900, JSON.stringify(v)); must(b.indexOf("VP8X") === 12, "no VP8X first"); return JSON.stringify(v); }],
  ["DPI on a lossless 1×1 WebP, read back", "change-image-dpi", ["small.webp"], { by: "dpi", dpi: "240" }, (r) => { const v = pilDpi(Buffer.from(r.files[0].b64, "base64"), "webp"); must(v.exif === 240 && v.size[0] === 1, JSON.stringify(v)); }],
  ["DPI on a TIFF, pixels kept", "change-image-dpi", ["wide.tif"], { by: "width", pw: 20, unit: "cm" }, (r) => { const b = Buffer.from(r.files[0].b64, "base64"), v = pilDpi(b, "tif"), src = readFileSync(join(FX, "wide.tif")); must(v.dpi === 152 && v.size[0] === 1200, JSON.stringify(v)); must(b.subarray(8, src.length).equals(src.subarray(8)), "picture bytes changed"); const row = r.table?.rows?.[0] ?? []; must(String(row[2]) === "72" && /^20\.\d cm/.test(String(row[5])), JSON.stringify(row)); return JSON.stringify(v); }],
  // Image Info: profile, GPS, every EXIF tag, main colours, fingerprint, JSON.
  ["info reads profile, GPS, EXIF, colours", "image-info", ["gps.jpg"], {}, (r) => {
    must(existsSync(join(FX, "gps.jpg")), "gps.jpg wasn't made (needs python3 with Pillow)");
    const j = JSON.parse(r.text ?? "{}");
    must(/P3/.test(j.colourProfile ?? "") || !existsSync(P3), `profile ${j.colourProfile}`);
    must(j.gps && Math.abs(j.gps.lat - 12.9716) < 1e-3 && Math.abs(j.gps.lng - 77.5946) < 1e-3, JSON.stringify(j.gps));
    must(j.exif?.Make === "QACam", JSON.stringify(j.exif));
    // The red and blue halves, colour-managed from Display P3 into sRGB, are the two main colours.
    const rgb = (c) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
    const top = (j.mainColours ?? []).slice(0, 2).map(rgb);
    must(top.some(([r, g, b]) => r > 180 && g < 80 && b < 80) && top.some(([r, , b]) => b > 180 && r < 60), JSON.stringify(j.mainColours));
    must(/^[0-9a-f]{64}$/.test(j.sha256), j.sha256);
    return `${j.colourProfile} · ${j.gps.lat.toFixed(4)}, ${j.gps.lng.toFixed(4)} · ${j.mainColours.join(" ")}`;
  }],
  // Animations: frames and timing survive every edit; GIF or video out.
  ["gif resize to 80 wide", "gif-resizer", ["anim.gif"], { mode: "width", w: 80 }, (r, p) => { const a = anim(p[0].buf, "r.gif"); must(a.w === 80 && a.h === 60 && a.frames === 10, JSON.stringify(a)); near(a.dur, 1, 0.05, "length"); return JSON.stringify(a); }],
  ["gif crop square", "gif-cropper", ["anim.gif"], { ratio: "1:1" }, (r, p) => { const a = anim(p[0].buf, "c.gif"); must(a.w === 120 && a.h === 120 && a.frames === 10, JSON.stringify(a)); }],
  ["gif boomerang", "gif-reverse", ["anim.gif"], { how: "boomerang" }, (r, p) => { const a = anim(p[0].buf, "b.gif"); must(a.frames === 18, JSON.stringify(a)); }],
  ["gif rotate 90 + mirror", "gif-rotate", ["anim.gif"], { a: "90", flip: "h" }, (r, p) => { const a = anim(p[0].buf, "o.gif"); must(a.w === 120 && a.h === 160 && a.frames === 10, JSON.stringify(a)); }],
  ["gif optimise: every 2nd frame, 32 colours", "gif-optimizer", ["anim.gif"], { every: 2, colors: "32" }, (r, p) => { const a = anim(p[0].buf, "z.gif"); must(a.frames === 5, JSON.stringify(a)); near(a.dur, 1, 0.05, "length kept"); return `${JSON.stringify(a)} · ${r.note}`; }],
  ["gif caption frames 3–6", "add-text-to-gif", ["anim.gif"], { text: "Hello", from: 3, to: 6 }, (r, p) => { const a = anim(p[0].buf, "t.gif"); must(a.frames === 10 && a.w === 160, JSON.stringify(a)); }],
  ["gif to MP4 ×3", "gif-to-mp4", ["anim.gif"], { vloops: 3 }, (r, p) => { const a = anim(p[0].buf, "v.mp4"); must(a.codec === "h264" && a.w === 160 && a.h === 120, JSON.stringify(a)); near(a.dur, 3, 0.15, "length"); return JSON.stringify(a); }],
  ["gif to WebM", "gif-to-mp4", ["anim.gif"], { afmt: "webm" }, (r, p) => { const a = anim(p[0].buf, "v.webm"); must(/vp8|vp9|av1/.test(a.codec), JSON.stringify(a)); }],
  ["gif batch of 2 to video", "gif-to-mp4", ["anim.gif", "anim.gif"], {}, (r) => must(r.files.length === 2 && r.files[0].name !== r.files[1].name, r.files.map((f) => f.name).join())],
  ["gif plays once (lossless)", "gif-loop-count", ["anim.gif"], { plays: "1" }, (r, p) => { must(loopsOf(p[0].buf) === "none", `loops ${loopsOf(p[0].buf)}`); const src = readFileSync(join(FX, "anim.gif")); must(src.length - p[0].buf.length === 19, `${src.length} → ${p[0].buf.length}`); }],
  ["gif plays 3 times", "gif-loop-count", ["anim.gif"], { plays: "3" }, (r, p) => must(loopsOf(p[0].buf) === 2 && anim(p[0].buf, "l.gif").frames === 10, `loops ${loopsOf(p[0].buf)}`)],
  ["gif once then forever round trip", "gif-loop-count", ["anim.gif"], { plays: "0" }, (r, p) => must(loopsOf(p[0].buf) === 0 && p[0].buf.equals(readFileSync(join(FX, "anim.gif"))), "not byte-identical")],
  // Narrow converters: the page's pair by default, any other format on request.
  ["jpg-to-png default is PNG", "jpg-to-png", ["tall.jpg"], {}, (r, p) => must(p[0].codec === "png" && r.files[0].name.endsWith(".png"), `${p[0].codec} ${r.files[0].name}`)],
  ["jpg-to-png to WebP", "jpg-to-png", ["tall.jpg"], { to: "webp", q: 0.7 }, (r, p) => must(p[0].codec === "webp" && r.files[0].name.endsWith(".webp"), `${p[0].codec} ${r.files[0].name}`)],
  ["bmp-to-png to TIFF", "bmp-to-png", ["small.bmp"], { to: "tiff" }, (r, p) => must(p[0].codec === "tiff" && /\.tiff?$/.test(r.files[0].name), `${p[0].codec} ${r.files[0].name}`)],
  ["png-to-jpg to AVIF capped", "png-to-jpg", ["wide.png"], { to: "avif", max: "800" }, (r, p) => must(p[0].w === 800 && p[0].h === 533 && r.files[0].name.endsWith(".avif"), `${dims(p)} ${r.files[0].name}`)],
  ["png-to-ico default is ICO", "png-to-ico", ["wide.png"], {}, (r) => must(r.files[0].name.endsWith(".ico"), r.files[0].name)],
  // Combine: as before, then a border, labels, lined up to one side, see-through.
  ["combine side by side as before", "combine-images", ["wide.png", "tall.jpg"], {}, (r, p) => { must(p[0].w === 1800 && p[0].h === 900, dims(p)); must(white(pixel(p[0].buf, 600, 20)), `above the shorter one ${pixel(p[0].buf, 600, 20)}`); }],
  ["combine stacked left, border, numbers", "combine-images", ["wide.png", "tall.jpg"], { dir: "v", align: "start", pad: 20, label: "num", lsize: 20 }, (r, p) => {
    must(p[0].w === 1240 && p[0].h === 1804, dims(p));
    must(!white(pixel(p[0].buf, 100, 20 + 800 + 32 + 400)), "the narrow one should sit at the left");
    must(white(pixel(p[0].buf, 900, 20 + 800 + 32 + 400)), "right of the narrow one should be background");
    must(white(pixel(p[0].buf, 5, 5)), "border should be background");
    return `${dims(p)} · ${r.note}`;
  }],
  ["combine grid bottom-aligned with names", "combine-images", ["wide.png", "tall.jpg", "small.bmp"], { dir: "g", cols: 2, align: "end", label: "name", gap: 10 }, (r, p) => { must(p[0].w === 1810 && p[0].h === 900 + 200 + 2 * 29 + 10, dims(p)); must(white(pixel(p[0].buf, 600, 50)), "above the shorter one (bottom-aligned)"); must(!white(pixel(p[0].buf, 600, 880)), "bottom of the shorter one"); }],
  ["combine see-through PNG", "combine-images", ["icon-a.png", "icon-b.png"], { clear: true }, (r, p) => { must(p[0].w === 124 && p[0].h === 80, dims(p)); must(pixel(p[0].buf, 2, 2)[3] === 0 && pixel(p[0].buf, 30, 30)[3] === 255, `alpha ${pixel(p[0].buf, 2, 2)} / ${pixel(p[0].buf, 30, 30)}`); }],
  ["combine see-through as JPG says so", "combine-images", ["icon-a.png", "icon-b.png"], { clear: true, fmt: "jpeg", bg: "#ffffff" }, (r, p) => { must(p[0].codec === "mjpeg" && white(pixel(p[0].buf, 2, 2)) && /no transparency/.test(r.note), `${p[0].codec} ${pixel(p[0].buf, 2, 2)} ${r.note}`); }],
  // Sprite sheet: CSS and a JSON atlas that agree with the sheet, trimming, power of two, @2x.
  ["sprite grid CSS + JSON", "sprite-sheet-generator", ["icon-a.png", "icon-b.png"], {}, (r, p) => {
    must(p.length === 1 && p[0].w === 208 && p[0].h === 84, dims(p));
    const css = r.texts.find((t) => t.name === "sprite.css")?.text ?? "", js = JSON.parse(r.texts.find((t) => t.name === "sprite.json")?.text ?? "{}");
    must(/\.sprite-icon-b \{ width: 24px; height: 24px; background-position: -106px -2px; \}/.test(css), css);
    const a = js.frames?.["icon-a.png"]; must(a?.frame.x === 2 && a.frame.w === 100 && js.meta.size.w === 208 && js.meta.image === "sprite.png", JSON.stringify(js).slice(0, 300));
    must(pixel(p[0].buf, 2 + 10, 2 + 20)[0] === 255, "red block where the JSON says");
  }],
  ["sprite trim + packed + power of two", "sprite-sheet-generator", ["icon-a.png", "icon-b.png"], { layout: "pack", trim: true, pow2: true }, (r, p) => {
    const js = JSON.parse(r.texts.find((t) => t.name === "sprite.json").text), a = js.frames["icon-a.png"];
    must(a.trimmed && a.frame.w === 40 && a.frame.h === 30 && a.spriteSourceSize.x === 10 && a.spriteSourceSize.y === 20 && a.sourceSize.w === 100, JSON.stringify(a));
    must([p[0].w, p[0].h].every((v) => (v & (v - 1)) === 0) && p[0].w === js.meta.size.w, dims(p));
    const px = pixel(p[0].buf, a.frame.x, a.frame.y); must(px[0] === 255 && px[3] === 255, `top-left of trimmed frame ${px}`);
    return `${dims(p)} · ${r.note}`;
  }],
  ["sprite @2x CSS halves, JSON only hides CSS", "sprite-sheet-generator", ["icon-a.png", "icon-b.png"], { layout: "row", retina: "2", fmt: "webp" }, (r, p) => {
    must(p[0].codec === "webp" && p[0].w === 132, `${dims(p)} ${p[0].codec}`);
    const css = r.texts.find((t) => t.name === "sprite.css").text; must(/url\(sprite\.webp\)/.test(css) && /background-size: 66px 42px/.test(css) && /\.sprite-icon-b \{ width: 12px; height: 12px; background-position: -53px -1px/.test(css), css);
  }],
  ["sprite JSON only", "sprite-sheet-generator", ["icon-a.png", "icon-b.png"], { data: "json" }, (r) => must(r.texts.length === 1 && r.texts[0].name === "sprite.json", r.texts.map((t) => t.name).join())],
  // Contact sheet: as before, title and sizes, square crops, several sheets, PDF.
  ["contact sheet as before", "contact-sheet", ["wide.png", "tall.jpg", "small.bmp"], {}, (r, p) => must(p[0].codec === "mjpeg" && p[0].w === 5 * 256 + 16 && p[0].h === 240 + 22 + 32, `${dims(p)} ${p[0].codec}`)],
  ["contact sheet title, info, PNG", "contact-sheet", ["wide.png", "tall.jpg"], { title: "Shoot", info: true, fmt: "png", cols: 2 }, (r, p) => must(p[0].codec === "png" && p[0].w === 2 * 256 + 16 && p[0].h === 48 + 240 + 40 + 32, `${dims(p)} ${p[0].codec}`)],
  ["contact sheet square crops", "contact-sheet", ["wide.png"], { fit: "cover", cols: 1, names: false, bg: "#ffffff" }, (r, p) => { must(!white(pixel(p[0].buf, 16 + 2, 16 + 2)), "a square crop fills the corner"); }],
  ["contact sheet 2 sheets", "contact-sheet", ["wide.png", "tall.jpg", "small.bmp", "noisy.jpg"], { cols: 2, perpage: 1 }, (r, p) => must(p.length === 2 && r.files[1].name === "contact-sheet-2.jpg" && /2 sheets/.test(r.note), `${dims(p)} ${r.files.map((f) => f.name)} ${r.note}`)],
  ["contact sheet PDF", "contact-sheet", ["wide.png", "tall.jpg", "small.bmp", "noisy.jpg"], { cols: 2, perpage: 1, fmt: "pdf" }, (r) => { const f = join(FX, "cs.pdf"); writeFileSync(f, Buffer.from(r.files[0].b64, "base64")); const pages = +(execFileSync("pdfinfo", [f]).toString().match(/Pages:\s+(\d+)/)?.[1] ?? 0); must(r.files[0].name === "contact-sheet.pdf" && pages === 2, `${r.files[0].name} pages ${pages}`); }],
  // GIF Maker: a time per picture, crossfades, a shape, video out.
  ["gif maker times per picture", "gif-maker", ["wide.png", "tall.jpg", "small.bmp"], { delays: "1000, 300" }, (r, p) => { const a = anim(p[0].buf, "m.gif"); must(a.frames === 3 && a.w === 480 && a.h === 320, JSON.stringify(a)); near(a.dur, 1.8, 0.05, "length"); return JSON.stringify(a); }],
  ["gif maker crossfade", "gif-maker", ["wide.png", "tall.jpg", "small.bmp"], { fade: 200, delay: 400 }, (r, p) => { const a = anim(p[0].buf, "f.gif"); must(a.frames === 15, JSON.stringify(a)); near(a.dur, 3 * 0.4 + 12 * 0.05, 0.05, "length"); }],
  ["gif maker square MP4", "gif-maker", ["wide.png", "tall.jpg"], { shape: "1:1", w: 300, afmt: "mp4" }, (r, p) => { const a = anim(p[0].buf, "m.mp4"); must(a.codec === "h264" && a.w === 300 && a.h === 300, JSON.stringify(a)); near(a.dur, 1, 0.1, "length"); }],
  // Speed changer: frame rate, total length, trim and thinning, video out.
  ["gif speed as before", "gif-speed-changer", ["anim.gif"], {}, (r, p) => { const a = anim(p[0].buf, "s.gif"); must(a.frames === 10, JSON.stringify(a)); near(a.dur, 0.7, 0.05, "1.5× of 1 s (GIF hundredths)"); }],
  ["gif speed 20 fps", "gif-speed-changer", ["anim.gif"], { how: "fps", fps: 20 }, (r, p) => { const a = anim(p[0].buf, "s.gif"); near(a.dur, 0.5, 0.03, "length"); }],
  ["gif speed total 3 s", "gif-speed-changer", ["anim.gif"], { how: "dur", dur: 3 }, (r, p) => { const a = anim(p[0].buf, "s.gif"); near(a.dur, 3, 0.03, "length"); }],
  ["gif speed trim 3–6 every 2nd", "gif-speed-changer", ["anim.gif"], { how: "speed", speed: 1, from: 3, to: 6, every: 2 }, (r, p) => { const a = anim(p[0].buf, "s.gif"); must(a.frames === 2, JSON.stringify(a)); near(a.dur, 0.4, 0.03, "length"); }],
  ["gif speed to WebM", "gif-speed-changer", ["anim.gif"], { speed: 2, afmt: "webm" }, (r, p) => { const a = anim(p[0].buf, "s.webm"); must(/vp8|vp9|av1/.test(a.codec), JSON.stringify(a)); near(a.dur, 0.5, 0.1, "length"); }],
  ["gif speed bad trim refused", "gif-speed-changer", ["anim.gif"], { from: 8, to: 4 }, (r) => must(/From/.test(JSON.stringify(r.failed ?? r.error ?? "")), JSON.stringify(r).slice(0, 200))],
  // Base64: one as before, many as JSON or CSS classes, SVG as text.
  ["base64 one as before", "image-to-base64", ["small.bmp"], {}, (r) => must(/^data:image\/(bmp|x-ms-bmp);base64,Qk/.test(r.text), r.text.slice(0, 60))],
  ["base64 many as JSON", "image-to-base64", ["small.bmp", "icon-b.png"], { as: "json" }, (r) => { const j = JSON.parse(r.text); must(Object.keys(j).join() === "small.bmp,icon-b.png" && j["icon-b.png"].startsWith("data:image/png;base64,"), r.text.slice(0, 120)); must(stat(r, "Images") === "2", JSON.stringify(r.stats)); }],
  ["base64 many as CSS classes", "image-to-base64", ["small.bmp", "icon-b.png"], { as: "css", re: "webp", cls: "bg" }, (r) => must(/^\.bg-small \{ background-image: url\("data:image\/webp;base64,/.test(r.text) && /\n\n\.bg-icon-b \{/.test(r.text), r.text.slice(0, 80))],
  ["base64 SVG as text", "image-to-base64", ["drawing.svg"], { svgtext: true }, (r) => must(/^data:image\/svg\+xml,%3Csvg/.test(r.text) && !/base64/.test(r.text), r.text.slice(0, 80))],
  // Time limits (kit-direct calls anything over 15 s a hang).
  ["to-KB 2 KB on 24 MP in time", "compress-image-to-kb", ["big.jpg"], { kb: 2 }, (r) => { must(r.ms < 15000, `${r.ms} ms`); const f = r.files[0]; must(f.size <= 2048 || /couldn't get under/.test(r.note ?? JSON.stringify(r)), `${f.size} bytes`); return `${r.ms} ms · ${f.size} bytes`; }],
  ["to-KB 200 KB on 24 MP in time", "compress-image-to-kb", ["big.jpg"], { kb: 200 }, (r) => { must(r.ms < 15000, `${r.ms} ms`); const f = r.files[0]; must(f.size <= 200 * 1024 && f.size > 150 * 1024, `${f.size} bytes`); return `${r.ms} ms · ${f.size} bytes`; }],
  // EXIF Remover: all of it as before, only the location, or chosen kinds; pixels untouched; PNG and WebP too.
  ["exif remove all as before", "exif-remover", ["camera.jpg"], {}, (r, p) => { const x = exifOf(p[0].buf, "jpg"); must(!x.ifd0.includes(0x010f) && !x.gps.length && !p[0].buf.includes("ns.adobe.com/xap") && !p[0].buf.includes(readFileSync(join(FX, "thumb.jpg")).subarray(200, 264)), JSON.stringify(x)); must(scanData(p[0].buf).equals(scanData(readFileSync(join(FX, "camera.jpg")))), "picture data changed"); }],
  ["exif remove only location", "exif-remover", ["camera.jpg"], { what: "gps" }, (r, p) => {
    const x = exifOf(p[0].buf, "jpg");
    must(!x.gps.length && !x.ifd0.includes(0x8825), `gps left ${JSON.stringify(x)}`);
    must(x.ifd0.includes(0x010f) && x.ifd0.includes(0x013b) && x.exif.includes(0x9003) && x.exif.includes(0xa431), `too much removed ${JSON.stringify(x)}`);
    must(!p[0].buf.includes("12,58.296N"), "XMP copy of the location left");
    must(!p[0].buf.includes(Buffer.from([0x00, 0x00, 0x00, 0x0c, 0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x3a])), "GPS numbers left in the file");
    must(scanData(p[0].buf).equals(scanData(readFileSync(join(FX, "camera.jpg")))), "picture data changed");
    return JSON.stringify(x);
  }],
  ["exif choose camera + thumbnail", "exif-remover", ["camera.jpg"], { what: "pick", x_gps: false, x_camera: true, x_dates: false, x_people: false, x_software: false, x_thumb: true }, (r, p) => {
    const x = exifOf(p[0].buf, "jpg");
    must(!x.ifd0.includes(0x010f) && !x.ifd0.includes(0x0110) && !x.exif.includes(0xa431), `camera left ${JSON.stringify(x)}`);
    must(!p[0].buf.includes("SN-998877") && !p[0].buf.includes("QACam"), "camera text left in the file");
    must(x.gps.length === 4 && x.ifd0.includes(0x013b) && x.ifd0.includes(0x0131) && x.exif.includes(0x9003), `kept ones went ${JSON.stringify(x)}`);
    must(!p[0].buf.includes(readFileSync(join(FX, "thumb.jpg")).subarray(200, 264)), "thumbnail left");
    return JSON.stringify(x);
  }],
  ["exif nothing chosen refused", "exif-remover", ["camera.jpg"], { what: "pick", x_gps: false, x_camera: false, x_dates: false, x_people: false, x_software: false, x_thumb: false }, (r) => must(/Choose at least one/.test(r.error ?? ""), r.error)],
  ["exif editor writes all", "exif-editor", ["camera.jpg"], { artist: "Ada QA", copyright: "© 2026 Ada", desc: "Test caption", date: "2024-05-06 14:30", gps: "set", lat: "-33.8568", lng: "151.2153" }, (r, p) => {
    const x = exifVals(p[0].buf, "jpg");
    must(x.artist === "Ada QA" && x.copyright === "© 2026 Ada" && x.desc === "Test caption", JSON.stringify(x));
    must(x.date === "2024:05:06 14:30:00" && x.taken === "2024:05:06 14:30:00" && Math.abs(x.lat + 33.8568) < 1e-4 && Math.abs(x.lng - 151.2153) < 1e-4, JSON.stringify(x));
    must(x.make && scanData(p[0].buf).equals(scanData(readFileSync(join(FX, "camera.jpg")))), "camera kept, picture data same");
    must(p[0].name === "camera-edited.jpg", p[0].name);
    return JSON.stringify(x);
  }],
  ["exif editor JPEG with none", "exif-editor", ["tall.jpg"], { artist: "Ada" }, (r, p) => { const x = exifVals(p[0].buf, "jpg"); must(x.artist === "Ada" && p[0].codec === "mjpeg", JSON.stringify(x)); must(scanData(p[0].buf).equals(scanData(readFileSync(join(FX, "tall.jpg")))), "picture data changed"); }],
  ["exif editor PNG remove location", "exif-editor", ["camera.png"], { gps: "remove", copyright: "Mine" }, (r, p) => { const x = exifVals(p[0].buf, "png"); must(!x.gps && x.copyright === "Mine" && x.make, JSON.stringify(x)); }],
  ["exif editor WebP batch", "exif-editor", ["camera.webp", "camera.png"], { date: "2020/01/02" }, (r, p) => { must(p.length === 2 && p[1].name === "camera-edited.png", `${p.length} ${p.map((x) => x.name)}`); const x = exifVals(p[0].buf, "webp"); must(x.taken === "2020:01:02 00:00:00" && p[0].codec === "webp", JSON.stringify(x)); }],
  ["exif editor bad date refused", "exif-editor", ["camera.jpg"], { date: "next tuesday" }, (r) => must(/isn't a date/.test(r.error ?? ""), r.error)],
  ["exif editor bad latitude refused", "exif-editor", ["camera.jpg"], { gps: "set", lat: "95", lng: "10" }, (r) => must(/Latitude/.test(r.error ?? ""), r.error)],
  ["exif editor nothing refused", "exif-editor", ["camera.jpg"], {}, (r) => must(/at least one/.test(r.error ?? ""), r.error)],
  ["exif editor on a simple WebP", "exif-editor", ["photo.webp"], { artist: "A" }, (r) => { const v = exifVals(Buffer.from(r.files[0].b64, "base64"), "webp"); must(v.artist === "A" && v.size[0] === 600 && v.size[1] === 900, JSON.stringify(v)); }],
  ["rotate JPEG lossless 90", "rotate-image", ["camera.jpg"], { a: "90", lossless: true }, (r, p) => { const x = exifVals(p[0].buf, "jpg"); must(x.orient === 6 && x.make === "QACam", JSON.stringify(x)); must(scanData(p[0].buf).equals(scanData(readFileSync(join(FX, "camera.jpg")))) && /no quality lost/.test(r.note), `re-encoded? ${r.note}`); }],
  ["rotate JPEG lossless 180 + mirror, no EXIF before", "rotate-image", ["tall.jpg"], { a: "180", flip: "h", lossless: true }, (r, p) => { const x = exifVals(p[0].buf, "jpg"); must(x.orient === 4, JSON.stringify(x)); must(scanData(p[0].buf).equals(scanData(readFileSync(join(FX, "tall.jpg")))), "picture data changed"); }],
  ["rotate JPEG lossless adds to its turn", "rotate-image", ["turned6.jpg"], { a: "90", lossless: true }, (r, p) => { const x = exifVals(p[0].buf, "jpg"); must(x.orient === 3, `6 then 90° right should be 3: ${x.orient}`); }],
  ["rotate lossless batch redraws the PNG", "rotate-image", ["tall.jpg", "wide.png"], { a: "-90", lossless: true }, (r, p) => { must(p.length === 2 && exifVals(p[0].buf, "jpg").orient === 8 && p[1].w === 800 && p[1].h === 1200 && /1 other picture was redrawn/.test(r.note), `${dims(p)} ${r.note}`); }],
  ["rotate lossless off as before", "rotate-image", ["tall.jpg"], { a: "90" }, (r, p) => must(p[0].w === 900 && p[0].h === 600, dims(p))],
  ["crop to a circle", "crop-image", ["wide.png"], { ratio: "1:1", mask: "ellipse" }, (r, p) => { must(p[0].w === 800 && p[0].h === 800, dims(p)); must(pixel(p[0].buf, 3, 3)[3] === 0 && pixel(p[0].buf, 400, 400)[3] === 255 && pixel(p[0].buf, 400, 3)[3] === 255, "outside clear, inside and edge middle solid"); }],
  ["crop rounded JPG gets the colour", "crop-image", ["tall.jpg"], { ratio: "free", mask: "round", rad: 20, mbg: "#00ff00" }, (r, p) => { must(p[0].codec === "mjpeg", p[0].codec); const k = pixel(p[0].buf, 2, 2); must(k[1] > 200 && k[0] < 60 && k[2] < 60, `corner ${k}`); }],
  ["crop rectangle as before", "crop-image", ["wide.png"], { ratio: "1:1" }, (r, p) => must(p[0].w === 800 && pixel(p[0].buf, 3, 3)[3] === 255, dims(p))],
  ["ascii text as before", "image-to-ascii", ["wide.png"], { w: 60 }, (r, p) => { const lines = r.text.trimEnd().split("\n"); must(p.length === 0 && lines.length === Math.round((60 * 800) / 1200 / 2.1) && lines[0].length === 60 && /^[@%#*+=\-:. \n]+$/.test(r.text), `${p.length} files, ${lines.length} × ${lines[0].length}`); }],
  ["ascii own characters", "image-to-ascii", ["wide.png"], { w: 40, set: "own", chars: "X- " }, (r) => must(/^[X\- \n]+$/.test(r.text) && /X/.test(r.text), r.text.slice(0, 80))],
  ["ascii one character refused", "image-to-ascii", ["wide.png"], { set: "own", chars: "#" }, (r) => must(/at least two characters/.test(r.error ?? ""), r.error)],
  ["ascii HTML in colour", "image-to-ascii", ["wide.png"], { w: 40, out: "html", color: true, bg: "#000000" }, (r) => { const h = Buffer.from(r.files.find((f) => f.name === "ascii.html")?.b64 ?? "", "base64").toString(); must(/<span style="color:#[0-9a-f]{6}">/.test(h) && /background:#000000/.test(h) && r.texts.some((t) => t.name === "ascii.txt"), h.slice(0, 200)); }],
  ["ascii SVG", "image-to-ascii", ["wide.png"], { w: 40, out: "svg", fs: 10 }, (r, p) => { const sv = p.find((x) => x.name === "ascii.svg").buf.toString(); must(/textLength="240.00"/.test(sv) && (sv.match(/<text /g) ?? []).length === Math.round((40 * 800) / 1200 / 2.1), sv.slice(0, 300)); }],
  ["ascii PNG in colour", "image-to-ascii", ["wide.png"], { w: 50, out: "png", color: true, bg: "#000000", fs: 8 }, (r, p) => { const png = p.find((x) => x.name === "ascii.png"); must(png.codec === "png" && png.h === Math.round((50 * 800) / 1200 / 2.1) * Math.round(8 * 1.15) + 16 && /50 × \d+ characters/.test(r.note), `${png.w}×${png.h} ${r.note}`); }],
  ["collage template big left", "photo-collage", ["dark.png", "white.png", "icon-b.png"], { layout: "template", tpl: "3l", W: 1200, whole: "1:1", gap: 0, r: 0, fmt: "png" }, (r, p) => { must(p[0].w === 1200 && p[0].h === 1200, dims(p)); const a = pixel(p[0].buf, 300, 600), b = pixel(p[0].buf, 900, 300), c = pixel(p[0].buf, 900, 900); must(a[0] === 40 && b[0] === 255 && c[2] === 255 && c[0] === 0, `${a} / ${b} / ${c}`); }],
  ["collage template says empty cells", "photo-collage", ["dark.png", "white.png"], { layout: "template", tpl: "9f" }, (r) => must(/7 cells left empty/.test(r.note), r.note)],
  ["collage template says extras unused", "photo-collage", ["dark.png", "white.png", "icon-b.png"], { layout: "template", tpl: "2v" }, (r) => must(/only the first 2 used/.test(r.note), r.note)],
  ["collage shadow", "photo-collage", ["dark.png", "dark.png"], { layout: "template", tpl: "2v", W: 1000, whole: "2:1", gap: 40, r: 0, shadow: true, fmt: "png" }, (r, p) => { const under = pixel(p[0].buf, 250, 474), far = pixel(p[0].buf, 500, 10); must(under[0] < 245 && far[0] > 250, `under ${under}, far ${far}`); }],
  ["card as before", "quote-card-maker", [], {}, (r, p) => must(p[0].codec === "png" && /^post-\d+x\d+\.png$/.test(r.files[0].name), `${p[0].codec} ${r.files[0].name}`)],
  ["card my colour, dark text on light", "quote-card-maker", [], { bgk: "colors", c1: "#00ff00", dir: "solid", size: "800x800", title: "HELLO" }, (r, p) => { const k = pixel(p[0].buf, 3, 3); must(k[1] === 255 && k[0] === 0, `corner ${k}`); }],
  ["card on a photo, darkened", "quote-card-maker", [], { bgk: "photo", photo: dataUrl("white.png"), dim: 0.5, size: "600x600", title: "x" }, (r, p) => { near(pixel(p[0].buf, 3, 3)[0], 128, 2, "white photo at half dark"); }],
  ["card fonts differ (Tinos)", "quote-card-maker", [], { font: "tinos", size: "600x600", title: "Quiet type" }, (r, p) => { cardHash.tinos = sha(p[0].buf); }],
  ["card fonts differ (Arimo)", "quote-card-maker", [], { font: "arimo", size: "600x600", title: "Quiet type" }, (r, p) => { must(cardHash.tinos && sha(p[0].buf) !== cardHash.tinos, "Tinos and Arimo drew the same picture: the font didn't load"); }],
  ["card 2x as JPG", "quote-card-maker", [], { size: "500x400", scale: "2", fmt: "jpeg" }, (r, p) => must(p[0].w === 1000 && p[0].h === 800 && p[0].codec === "mjpeg" && r.files[0].name === "post-500x400@2x.jpg", `${dims(p)} ${r.files[0].name}`)],
  ["og image 2x says its size", "og-image-generator", [], { scale: "2" }, (r, p) => must(p[0].w === 2400 && /og:image:width" content="2400"/.test(r.text), `${dims(p)} ${r.text}`)],
  ["og image logo top left", "og-image-generator", [], { logo: dataUrl("icon-b.png"), lpos: "tl" }, (r, p) => { const c = pixel(p[0].buf, 85, 85); must(c[2] > 240 && c[0] < 20, `logo ${c}`); }],
  ["thumbnail as before", "youtube-thumbnail-maker", ["wide.png"], {}, (r, p) => must(p[0].w === 1280 && p[0].h === 720 && p[0].codec === "mjpeg" && /under YouTube's 2 MB limit/.test(r.note), `${dims(p)} ${r.note}`)],
  ["thumbnail PNG over 2 MB says so", "youtube-thumbnail-maker", ["noisy.png"], { fmt: "png", dark: 0 }, (r, p) => must(p[0].codec === "png" && (p[0].size > 2097152 ? /over YouTube's 2 MB limit/ : /under/).test(r.note), `${p[0].size} ${r.note}`)],
  ["thumbnail centre, small line, logo", "youtube-thumbnail-maker", ["wide.png"], { pos: "center", t2: "part two", logo: dataUrl("icon-b.png"), lpos: "bl", font: "arimo" }, (r, p) => { const c = pixel(p[0].buf, 60, 680); must(c[2] > 200 && c[0] < 60, `logo bottom left ${c}`); }],
  ["profile every network", "profile-picture-maker", ["wide.png"], { every: true }, (r, p) => must(p.length >= 8 && r.files.some((f) => f.name === "profile-instagram-320.png") && p.every((x) => x.w === x.h), `${p.length} ${r.files.map((f) => f.name)}`)],
  ["profile outside colour as JPG", "profile-picture-maker", ["wide.png"], { out: "color", outc: "#00ff00", fmt: "jpeg", bg: "none" }, (r, p) => { const k = pixel(p[0].buf, 3, 3); must(p[0].codec === "mjpeg" && k[1] > 200 && k[0] < 60, `${p[0].codec} ${k}`); }],
  ["profile two-colour ring", "profile-picture-maker", ["wide.png"], { bg: "two", ring: "#ff0000", ring2: "#0000ff", ringw: 10, size: 400 }, (r, p) => { const a = pixel(p[0].buf, 60, 340), b = pixel(p[0].buf, 340, 60); must(a[0] > 150 && a[2] < 100 && b[2] > 150 && b[0] < 100, `bottom-left ${a} top-right ${b}`); }],
  ["exif PNG only location", "exif-remover", ["camera.png"], { what: "gps" }, (r, p) => { const x = exifOf(p[0].buf, "png"); must(!x.gps.length && x.ifd0.includes(0x010f), JSON.stringify(x)); }],
  ["exif WebP only dates + people", "exif-remover", ["camera.webp"], { what: "pick", x_gps: false, x_camera: false, x_dates: true, x_people: true, x_software: false, x_thumb: false }, (r, p) => { const x = exifOf(p[0].buf, "webp"); must(!x.ifd0.includes(0x013b) && !x.exif.includes(0x9003) && x.ifd0.includes(0x010f) && x.gps.length === 4, JSON.stringify(x)); }],
  // Placeholder: as before, presets, several sizes, looks, SVG data URI.
  ["placeholder as before", "placeholder-image", [], {}, (r, p) => must(p[0].w === 1200 && p[0].h === 630 && p[0].codec === "png", `${dims(p)} ${p[0].codec}`)],
  ["placeholder ad preset as WebP", "placeholder-image", [], { preset: "728x90", fmt: "webp" }, (r, p) => must(p[0].w === 728 && p[0].h === 90 && p[0].codec === "webp", `${dims(p)} ${p[0].codec}`)],
  ["placeholder border", "placeholder-image", [], { preset: "300x250", border: true, fg: "#ff0000" }, (r, p) => { const c = pixel(p[0].buf, 0, 125), m = pixel(p[0].buf, 20, 20); must(c[0] > 200 && c[1] < 60 && !(m[0] > 200 && m[1] < 60), `edge ${c}, inside ${m}`); }],
  ["placeholder several sizes", "placeholder-image", [], { preset: "list", list: "1200x630, 300x250, 160×600", style: "cross" }, (r, p) => must(p.map((x) => `${x.w}x${x.h}`).join() === "1200x630,300x250,160x600" && r.files[2].name === "placeholder-160x600.png", `${dims(p)} ${r.files.map((f) => f.name)}`)],
  ["placeholder SVG data URI", "placeholder-image", [], { fmt: "svg", style: "grid", uri: true, t: "Hero <img>" }, (r) => { const t = r.texts.find((x) => x.name === "placeholders.html")?.text ?? ""; must(/^<img src="data:image\/svg\+xml,%3Csvg /.test(t) && /width="1200" height="630"/.test(t) && /Hero &amp;lt;img&amp;gt;|Hero &lt;img&gt;/.test(decodeURIComponent(t)), t.slice(0, 160)); }],
  ["placeholder bad sizes refused", "placeholder-image", [], { preset: "list", list: "big, 0x5" }, (r) => must(/width x height|outside/.test(r.error ?? ""), r.error)],
  // Screenshot Beautifier and Device Mockup: as before, then the new looks, sizes and formats.
  ["beautifier as before", "screenshot-beautifier", ["wide.png"], {}, (r, p) => must(p[0].w === 1392 && p[0].h === 1034 && p[0].codec === "png", `${dims(p)} ${p[0].codec}`)],
  ["beautifier bottom edge, 16:9, 1600 wide", "screenshot-beautifier", ["wide.png"], { place: "bottom", ratio: "16:9", outW: 1600, bar: "browser" }, (r, p) => { must(p[0].w === 1600 && p[0].h === 900, dims(p)); const c = pixel(p[0].buf, 800, 899); must(!(c[0] > 240 && c[1] < 200), `bottom edge should be the screenshot ${c}`); }],
  ["beautifier blurred backdrop as JPG", "screenshot-beautifier", ["wide.png"], { bg: "blur", bar: "win", title: "Report", fmt: "jpeg" }, (r, p) => must(p[0].codec === "mjpeg" && p[0].w === 1392, `${dims(p)} ${p[0].codec}`)],
  ["mockup phone as before", "device-mockup", ["tall.jpg"], {}, (r, p) => must(p[0].w === 660 && p[0].h === 960 && p[0].codec === "png", `${dims(p)} ${p[0].codec}`)],
  ["mockup monitor on a backdrop", "device-mockup", ["wide.png"], { dev: "monitor", bg: "plain", bgc: "#00ff00", pad: 10, sh: 0.4 }, (r, p) => { must(p[0].w > 1300 && p[0].h > p[0].w * 0.7, dims(p)); const c = pixel(p[0].buf, 2, 2); must(c[1] > 240 && c[0] < 20, `corner ${c}`); }],
  // Adjust and filters: defaults change nothing; each new control does what it says.
  ["adjust defaults leave it alone", "adjust-image", ["noisy.png"], {}, (r, p) => { const db = cropPsnr(p[0].buf, "noisy.png", "640:480:0:0"); must(db >= 60, `PSNR ${db}`); }],
  ["adjust auto levels stretches", "adjust-image", ["flat.png"], { auto: true, fmt: "png" }, (r, p) => { const a = ylevels(readFileSync(join(FX, "flat.png"))), b = ylevels(p[0].buf); must(b.max - b.min > (a.max - a.min) + 60, `range ${a.min}-${a.max} → ${b.min}-${b.max}`); return `Y ${a.min}-${a.max} → ${b.min}-${b.max}`; }],
  ["adjust auto levels together keeps hue", "adjust-image", ["flat.png"], { auto: true, autoby: "all", fmt: "png" }, (r, p) => { const a = ylevels(readFileSync(join(FX, "flat.png"))), b = ylevels(p[0].buf); must(b.max - b.min > (a.max - a.min) + 40, `range ${a.min}-${a.max} → ${b.min}-${b.max}`); return `Y ${a.min}-${a.max} → ${b.min}-${b.max}`; }],
  ["levels defaults leave it alone", "levels-image", ["wide.png"], { fmt: "png" }, (r, p) => { const db = cropPsnr(p[0].buf, "wide.png", "1200:800:0:0"); must(db >= 99, `PSNR ${db}`); }],
  ["levels black and white points stretch", "levels-image", ["flat.png"], { ib: 90, iw: 165, fmt: "png" }, (r, p) => { const a = ylevels(readFileSync(join(FX, "flat.png"))), b = ylevels(p[0].buf); must(b.max - b.min > (a.max - a.min) + 60, `${a.min}-${a.max} → ${b.min}-${b.max}`); }],
  ["levels output white 128", "levels-image", ["white.png"], { ow: 128, fmt: "png" }, (r, p) => { const c = pixel(p[0].buf, 50, 50); near(c[0], 128, 1, "white → 128"); }],
  ["levels red channel only", "levels-image", ["white.png"], { ch: "r", ow: 0, fmt: "png" }, (r, p) => { const c = pixel(p[0].buf, 50, 50); must(c[0] === 0 && c[1] === 255 && c[2] === 255, `${c}`); }],
  ["levels midtones lighten", "levels-image", ["dark.png"], { gamma: 2, fmt: "png" }, (r, p) => { const c = pixel(p[0].buf, 50, 50); near(c[0], Math.round(255 * Math.sqrt(40 / 255)), 2, "gamma 2 on grey 40"); }],
  ["levels auto", "levels-image", ["flat.png"], { auto: true, fmt: "png" }, (r, p) => { const a = ylevels(readFileSync(join(FX, "flat.png"))), b = ylevels(p[0].buf); must(b.max - b.min > (a.max - a.min) + 40, `${a.min}-${a.max} → ${b.min}-${b.max}`); }],
  ["levels black over white refused", "levels-image", ["wide.png", "tall.jpg"], { ib: 200, iw: 100 }, (r) => must(/darker than input white/.test(r.error ?? ""), r.error)],
  ["curves default S-curve", "curves-image", ["flat.png"], { fmt: "png" }, (r, p) => { const a = ylevels(readFileSync(join(FX, "flat.png"))), b = ylevels(p[0].buf); must(b.max - b.min > a.max - a.min, `${a.min}-${a.max} → ${b.min}-${b.max}`); }],
  ["curves negative", "curves-image", ["white.png"], { preset: "negative", fmt: "png" }, (r, p) => { const c = pixel(p[0].buf, 50, 50); must(c[0] === 0 && c[2] === 0, `${c}`); }],
  ["curves my points", "curves-image", ["white.png"], { preset: "custom", pts: "0,0 255,128", fmt: "png" }, (r, p) => { near(pixel(p[0].buf, 50, 50)[1], 128, 1, "white through 255,128"); }],
  ["curves warm preset", "curves-image", ["dark.png"], { preset: "warm", fmt: "png" }, (r, p) => { const c = pixel(p[0].buf, 50, 50); must(c[0] > c[2] + 6 && c[1] === 40, `${c}`); }],
  ["curves blue channel typed", "curves-image", ["white.png"], { preset: "custom", pts: "", pb: "0,0 255,0", fmt: "png" }, (r, p) => { const c = pixel(p[0].buf, 50, 50); must(c[0] === 255 && c[2] === 0, `${c}`); }],
  ["curves bad points refused", "curves-image", ["white.png"], { preset: "custom", pts: "0,0 banana" }, (r) => must(/input,output pairs/.test(r.error ?? ""), r.error)],
  ["curves same input twice refused", "curves-image", ["white.png"], { preset: "custom", pts: "0,0 100,20 100,90 255,255" }, (r) => must(/input 100/.test(r.error ?? ""), r.error)],
  ["hsl reds towards orange", "hsl-image", ["icon-a.png"], { c: "red", red_h: 100, fmt: "png" }, (r, p) => { const c = pixel(p[0].buf, 20, 30); must(c[0] > 240 && c[1] > 100 && c[1] < 160 && c[2] < 10, `red → ${c}`); }],
  ["hsl reds to grey", "hsl-image", ["icon-a.png"], { red_s: -100, fmt: "png" }, (r, p) => { const c = pixel(p[0].buf, 20, 30); must(Math.abs(c[0] - c[1]) < 3 && Math.abs(c[1] - c[2]) < 3, `${c}`); }],
  ["hsl leaves greys", "hsl-image", ["dark.png"], { red_l: 100, blue_s: 100, green_h: -100, fmt: "png" }, (r, p) => { const c = pixel(p[0].buf, 50, 50); must(c[0] === 40 && c[2] === 40, `${c}`); }],
  ["hsl blues untouched by reds", "hsl-image", ["icon-b.png"], { red_s: -100, fmt: "png" }, (r, p) => { const c = pixel(p[0].buf, 10, 10); must(c[0] === 0 && c[1] === 0 && c[2] === 255, `blue → ${c}`); }],
  ["lut invert", "apply-lut", ["white.png"], { cube: "TITLE \"invert\"\nLUT_3D_SIZE 2\n1 1 1\n0 1 1\n1 0 1\n0 0 1\n1 1 0\n0 1 0\n1 0 0\n0 0 0", fmt: "png" }, (r, p) => { const c = pixel(p[0].buf, 50, 50); must(c[0] === 0 && c[1] === 0 && c[2] === 0, `${c}`); }],
  ["lut identity keeps", "apply-lut", ["wide.png"], { cube: "# identity\nLUT_3D_SIZE 2\nDOMAIN_MIN 0 0 0\nDOMAIN_MAX 1 1 1\n0.0 0.0 0.0\n1.0 0.0 0.0\n0.0 1.0 0.0\n1.0 1.0 0.0\n0.0 0.0 1.0\n1.0 0.0 1.0\n0.0 1.0 1.0\n1.0 1.0 1.0", fmt: "png" }, (r, p) => { const db = cropPsnr(p[0].buf, "wide.png", "1200:800:0:0"); must(db > 50, `PSNR ${db}`); }],
  ["lut 1D at half strength", "apply-lut", ["white.png"], { cube: "LUT_1D_SIZE 2\n1 1 1\n0 0 0", amt: 50, fmt: "png" }, (r, p) => { near(pixel(p[0].buf, 50, 50)[0], 128, 1, "half way to black"); }],
  ["lut short refused", "apply-lut", ["white.png"], { cube: "LUT_3D_SIZE 2\n0 0 0\n1 1 1" }, (r) => must(/2 × 2 × 2 entries but has 2/.test(r.error ?? ""), r.error)],
  ["lut empty refused", "apply-lut", ["white.png"], {}, (r) => must(/Open a .cube/.test(r.error ?? ""), r.error)],
  ["adjust shadows lift dark", "adjust-image", ["dark.png"], { sh: 100, fmt: "png" }, (r, p) => { const c = pixel(p[0].buf, 100, 100); must(c[0] > 40 + 25, `grey 40 → ${c}`); }],
  ["adjust vignette darkens corners only", "adjust-image", ["white.png"], { vig: 100, fmt: "png" }, (r, p) => { const k = pixel(p[0].buf, 0, 0), m = pixel(p[0].buf, 100, 100); must(k[0] < 80 && m[0] > 250, `corner ${k} centre ${m}`); }],
  ["blur everything but a box", "blur-image", ["wide.png"], { where: "outside", x: 25, y: 25, w: 50, h: 50, r: 20, fmt: "png" }, (r, p) => { const inside = cropPsnr(p[0].buf, "wide.png", "500:300:350:250"), all = cropPsnr(p[0].buf, "wide.png", "1200:800:0:0"); must(inside >= 99 && all < 35, `inside ${inside} dB, whole ${all} dB`); }],
  ["blur only a box", "blur-image", ["wide.png"], { where: "area", x: 0, y: 0, w: 50, h: 100, r: 20, fmt: "png" }, (r, p) => { const right = cropPsnr(p[0].buf, "wide.png", "590:800:610:0"), left = cropPsnr(p[0].buf, "wide.png", "590:800:0:0"); must(right >= 99 && left < 35, `right ${right} dB, left ${left} dB`); }],
  ["blur motion sideways keeps rows", "blur-image", ["wide.png"], { kind: "motion", r: 30, fmt: "png" }, (r, p) => { const db = cropPsnr(p[0].buf, "wide.png", "1200:800:0:0"); must(db < 40, `PSNR ${db}`); }],
  ["sharpen unsharp mask", "sharpen-image", ["noisy.png"], { how: "unsharp", amt: 1, rad: 2, thr: 0, fmt: "png" }, (r, p) => { const db = cropPsnr(p[0].buf, "noisy.png", "640:480:0:0"); must(db > 15 && db < 45, `PSNR ${db}`); }],
  ["grayscale red channel", "grayscale-image", ["icon-a.png"], { how: "r" }, (r, p) => { const c = pixel(p[0].buf, 20, 30); must(c[0] === 255 && c[1] === 255 && c[2] === 255, `red block as red channel ${c}`); }],
  ["grayscale as before", "grayscale-image", ["icon-a.png"], {}, (r, p) => { const c = pixel(p[0].buf, 20, 30); near(c[0], 54, 2, "luminance of red"); }],
  ["sepia at 0 changes nothing", "sepia-image", ["noisy.png"], { amt: 0, fmt: "png" }, (r, p) => { const db = cropPsnr(p[0].buf, "noisy.png", "640:480:0:0"); must(db >= 99, `PSNR ${db}`); }],
  ["invert light only keeps hue", "invert-image", ["icon-a.png"], { how: "light" }, (r, p) => { const c = pixel(p[0].buf, 20, 30); must(c[0] > c[1] + 60 && c[0] > c[2] + 60, `red stays red-ish ${c}`); }],
  ["invert as before", "invert-image", ["icon-a.png"], {}, (r, p) => { const c = pixel(p[0].buf, 20, 30); must(c[0] === 0 && c[1] === 255 && c[2] === 255, `${c}`); }],
  ["enlarger as before", "image-upscaler", ["small.bmp"], {}, (r, p) => must(p[0].w === 640 && p[0].h === 400, dims(p))],
  ["enlarger to 1000 wide, Lanczos", "image-upscaler", ["small.bmp"], { by: "width", tw: 1000, method: "lanczos" }, (r, p) => must(p[0].w === 1000 && p[0].h === 625, dims(p))],
  ["enlarger pixel art stays blocky", "image-upscaler", ["icon-a.png"], { s: "4", method: "nearest" }, (r, p) => { must(p[0].w === 400 && p[0].h === 320, dims(p)); const a = pixel(p[0].buf, 40, 80), b = pixel(p[0].buf, 39, 80); must(a.join() === "255,0,0,255" && b[3] === 0, `edge ${a} | ${b}`); }],
  // Padding, border, shape crop.
  ["padding as before", "add-padding-to-image", ["wide.png"], {}, (r, p) => { must(p[0].w === 1280 && p[0].h === 880, dims(p)); must(white(pixel(p[0].buf, 5, 5)), "white"); }],
  ["padding 10% blurred fill", "add-padding-to-image", ["wide.png"], { unit: "pct", t: 10, r: 10, b: 10, l: 10, fill: "blur" }, (r, p) => { must(p[0].w === 1440 && p[0].h === 960, dims(p)); must(!white(pixel(p[0].buf, 5, 5)), `corner ${pixel(p[0].buf, 5, 5)}`); }],
  ["padding stretched edges", "add-padding-to-image", ["icon-b.png"], { t: 10, r: 10, b: 10, l: 10, fill: "edge" }, (r, p) => { must(p[0].w === 44, dims(p)); must(pixel(p[0].buf, 0, 0).join() === "0,0,255,255", `corner ${pixel(p[0].buf, 0, 0)}`); }],
  ["border as before", "add-border-to-image", ["wide.png"], {}, (r, p) => must(p[0].w === 1248 && p[0].h === 848, dims(p))],
  ["border gradient over the edge", "add-border-to-image", ["wide.png"], { style: "gradient", inside: true, c: "#ff0000", c3: "#0000ff", w: 30 }, (r, p) => { must(p[0].w === 1200 && p[0].h === 800, dims(p)); const a = pixel(p[0].buf, 3, 3), b = pixel(p[0].buf, 1196, 796); must(a[0] > 200 && a[2] < 60 && b[2] > 200 && b[0] < 60, `${a} → ${b}`); }],
  ["border dashed", "add-border-to-image", ["wide.png"], { style: "dashed" }, (r, p) => must(p[0].w === 1248, dims(p))],
  ["circle as before", "circle-crop", ["wide.png"], {}, (r, p) => { must(p[0].w === 800 && p[0].h === 800 && p[0].codec === "png", `${dims(p)} ${p[0].codec}`); must(pixel(p[0].buf, 2, 2)[3] === 0 && pixel(p[0].buf, 400, 400)[3] === 255, "outside clear, inside solid"); }],
  ["hexagon as JPG on green", "circle-crop", ["wide.png"], { shape: "hex", fmt: "jpeg", bgk: "color", bg: "#00ff00" }, (r, p) => { must(p[0].codec === "mjpeg", p[0].codec); const c = pixel(p[0].buf, 2, 400); must(c[1] > 200 && c[0] < 60, `left of a pointy-top hexagon ${c}`); }],
  ["star 300 px soft edge", "circle-crop", ["wide.png"], { shape: "star", size: 300, feather: 5 }, (r, p) => { must(p[0].w === 300, dims(p)); must(pixel(p[0].buf, 150, 150)[3] === 255 && pixel(p[0].buf, 5, 5)[3] === 0, "centre solid, corner clear"); }],
];

for (const engine of engines()) {
  const browser = await launch(engine);
  const ctx = await browser.newContext({ bypassCSP: true });
  await ctx.route("**/*", async (r) => {
    const u = new URL(r.request().url());
    if (u.pathname === "/__qa/harness") return r.fulfill({ contentType: "text/html", body: "<!doctype html><meta charset=utf-8><title>qa</title><body></body>" });
    if (u.pathname.startsWith("/__qa/fx/")) { const p = join(FX, decodeURIComponent(u.pathname.slice(9))); return existsSync(p) ? r.fulfill({ body: readFileSync(p) }) : r.fulfill({ status: 404, body: "missing" }); }
    return r.continue();
  });
  const page = await ctx.newPage();
  await page.goto(base + "/__qa/harness");
  await page.addScriptTag({ content: code });
  await page.waitForFunction(() => !!window.QA);
  for (const [name, slug, files, o, check] of CASES) {
    if (only && !only.test(name)) continue;
    await R.test(engine, name, async () => {
      const r = await page.evaluate(([s, spec]) => window.QA.blobs(s, spec), [slug, { files, o }]);
      must(!r.error || /refused/.test(name), r.error);
      const p = (r.files ?? []).filter((f) => !/\.html$/.test(f.name)).map((f) => ({ ...size(Buffer.from(f.b64, "base64"), f.name), name: f.name, buf: Buffer.from(f.b64, "base64") }));
      return check(r, p) ?? dims(p);
    });
  }
  // A long PNG squeeze (oxipng) runs in a worker: the page keeps answering meanwhile.
  for (const [name, slug, o, files] of [["squeeze off the page: background at level 6", "background-generator", { e_level: 6 }, []], ["squeeze off the page: square 8000 px", "square-image", { size: 8000, bg: "color" }, ["wide.png"]]]) {
    if (only && !only.test(name)) continue;
    await R.test(engine, name, async () => {
      const r = await page.evaluate(async ([s, spec]) => {
        let gap = 0, last = performance.now();
        const t = setInterval(() => { const n = performance.now(); gap = Math.max(gap, n - last); last = n; }, 50);
        const x = await window.QA.blobs(s, spec);
        clearInterval(t);
        return { gap: Math.round(gap), ms: x.ms, error: x.error, files: x.files?.map((f) => ({ name: f.name, b64: f.b64 })) };
      }, [slug, { files, o }]);
      must(!r.error, r.error);
      const p = size(Buffer.from(r.files[0].b64, "base64"), r.files[0].name);
      must(p.codec === "png", JSON.stringify(p));
      must(r.gap < 3000, `the page froze for ${r.gap} ms (run took ${r.ms} ms)`);
      return `${r.ms} ms, longest freeze ${r.gap} ms`;
    });
  }
  // The crop box through the real page: drag a corner, move it, type a width, crop.
  for (const [label, vp] of [["desktop", { width: 1280, height: 900 }], ["phone", { width: 360, height: 740 }]]) {
    if (only && !only.test(`ui ${label}`)) continue;
    await R.test(engine, `ui crop box ${label}`, async () => {
      const c2 = await browser.newContext({ viewport: vp, hasTouch: label === "phone" });
      const pg = await c2.newPage();
      try {
        await pg.goto(`${base}/en/crop-image`, { waitUntil: "load" });
        await pg.waitForSelector('[data-kit-tool="crop-image"]', { timeout: 30000 });
        await pg.locator("[data-tray] input[type=file]").first().setInputFiles({ name: "wide.png", mimeType: "image/png", buffer: readFileSync(join(FX, "wide.png")) });
        await pg.waitForSelector("[data-crop-box]", { timeout: 20000 });
        const nums = () => pg.$$eval("[data-crop-num]", (els) => els.map((e) => +e.value));
        must(JSON.stringify(await nums()) === "[200,0,800,800]", `start ${await nums()}`);
        // Drag the bottom-right corner up and left: the box stays square.
        await pg.locator('[data-crop-handle="se"]').evaluate((e) => e.scrollIntoView({ block: "center", behavior: "instant" }));
        await pg.waitForTimeout(300);
        const h = await pg.locator('[data-crop-handle="se"]').boundingBox();
        const cx = h.x + h.width / 2, cy = h.y + h.height / 2, stage = await pg.locator("[data-cropbox] [data-grab=new]").boundingBox(), d = stage.width * 0.2;
        if (process.env.QA_DEBUG) console.log(label, h, await pg.evaluate(([a, b]) => { const e = document.elementFromPoint(a, b); return e?.outerHTML.slice(0, 120) + " | " + innerHeight + " " + scrollY; }, [cx, cy]));
        await pg.mouse.move(cx, cy); await pg.mouse.down();
        await pg.mouse.move(cx - d / 2, cy - d / 2, { steps: 4 }); await pg.mouse.move(cx - d, cy - d * 0.6, { steps: 4 });
        await pg.mouse.up();
        const [x, y, w, hh] = await nums();
        must(Math.abs(w - hh) <= 1 && w < 760 && w > 400 && Math.abs(x - 200) <= 1 && y === 0, `after corner drag ${[x, y, w, hh]}`);
        // Move by keyboard, then free shape with a typed width.
        await pg.locator("[data-crop-box]").focus();
        await pg.keyboard.press("Shift+ArrowDown");
        must((await nums())[1] === 10, `after Shift+↓ ${await nums()}`);
        await pg.locator("label", { hasText: /^Aspect/ }).locator("select").first().selectOption("free");
        await pg.locator("[data-crop-num=w]").fill("300");
        await pg.waitForFunction(() => document.querySelector("[data-crop-num=w]")?.value === "300");
        const want = await nums();
        // Run and read the result picture's size.
        const run = pg.locator("[data-kit-run]").first();
        if (await run.isEnabled().catch(() => false)) await run.click();
        const got = await pg.evaluate(() => new Promise((res) => { const t0 = Date.now(); const f = () => { const i = document.querySelector(".kw-out img"); if (i?.naturalWidth) res([i.naturalWidth, i.naturalHeight]); else if (Date.now() - t0 > 20000) res(null); else setTimeout(f, 200); }; f(); }));
        must(got && Math.abs(got[0] - want[2]) <= 1 && Math.abs(got[1] - want[3]) <= 1, `result ${got} vs box ${want}`);
        const wide = await pg.evaluate(() => document.documentElement.scrollWidth - innerWidth);
        must(wide <= 0, `page scrolls sideways by ${wide}px`);
        return `box ${want.join(",")} → ${got.join("×")}`;
      } finally { await c2.close(); }
    });
  }
  if (!only || only.test("ui pixelate box")) await R.test(engine, "ui pixelate box", async () => {
    const c2 = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const pg = await c2.newPage();
    try {
      await pg.goto(`${base}/en/pixelate-image`, { waitUntil: "load" });
      await pg.waitForSelector('[data-kit-tool="pixelate-image"]', { timeout: 30000 });
      await pg.locator("[data-tray] input[type=file]").first().setInputFiles({ name: "wide.png", mimeType: "image/png", buffer: readFileSync(join(FX, "wide.png")) });
      await pg.waitForTimeout(1500);
      must(!(await pg.locator("[data-crop-box]").count()), "box shown before 'Only a box' is on");
      await pg.locator("label", { hasText: /^Only a box/ }).first().click();
      await pg.waitForSelector("[data-crop-box]", { timeout: 10000 });
      const nums = await pg.$$eval("[data-crop-num]", (els) => els.map((e) => +e.value));
      must(JSON.stringify(nums) === "[360,240,480,320]", `box ${nums}`);
      await pg.locator("[data-crop-num=w]").fill("600");
      await pg.waitForFunction(() => document.querySelector("[data-crop-num=w]")?.value === "600");
      const label = await pg.locator("[data-crop-box]").getAttribute("aria-label");
      must(/^Area to pixelate/.test(label ?? ""), label);
      return `${nums} → w 600 · ${label}`;
    } finally { await c2.close(); }
  });
  for (const [label, vp] of [["desktop", { width: 1280, height: 900 }], ["phone", { width: 360, height: 740 }]]) {
    if (only && !only.test(`ui srcset ${label}`)) continue;
    await R.test(engine, `ui srcset ${label}`, async () => {
      const c2 = await browser.newContext({ viewport: vp, hasTouch: label === "phone" });
      const pg = await c2.newPage();
      try {
        await pg.goto(`${base}/en/image-resizer`, { waitUntil: "load" });
        await pg.waitForSelector('[data-kit-tool="image-resizer"]', { timeout: 30000 });
        await pg.locator("label", { hasText: /^Resize by/ }).locator("select").first().selectOption("set");
        await pg.locator("[data-tray] input[type=file]").first().setInputFiles({ name: "wide.png", mimeType: "image/png", buffer: readFileSync(join(FX, "wide.png")) });
        const run = pg.locator("[data-kit-run]").first();
        if (await run.isEnabled().catch(() => false)) await run.click();
        await pg.waitForSelector("[data-gallery-item]", { timeout: 30000 });
        await pg.waitForTimeout(500);
        const items = await pg.locator("[data-gallery-item]").count(), count = await pg.locator("[data-gallery-count]").first().innerText().catch(() => "");
        // 1200 px original: 320, 640 and 960 are made, 1280 and 1920 are not; plus srcset.html.
        must(items === 4, `gallery shows ${items} (${count})`);
        const wide = await pg.evaluate(() => document.documentElement.scrollWidth - innerWidth);
        must(wide <= 0, `page scrolls sideways by ${wide}px`);
        return `${items} items · ${count.replace(/\s+/g, " ")}`;
      } finally { await c2.close(); }
    });
  }
  const privacyUi = "compress intent mounted PNG privacy export";
  if (!only || only.test(privacyUi)) await R.test(engine, privacyUi, async () => {
    const cx = await browser.newContext({ viewport:{width:390,height:850}, isMobile:true, hasTouch:true, acceptDownloads:true });
    const page = await cx.newPage();
    let phase = "navigate";
    try {
      const slug = "image-compressor";
      await page.goto(`${base}/en/${slug}`,{waitUntil:"commit"});
      const app=page.locator(`[data-kit-tool="${slug}"]`);
      await page.waitForFunction(()=>{
        const field=document.querySelector('[data-kit-tool="image-compressor"] [data-tray] input[type=file]');
        return field&&Object.keys(field).some(k=>k.startsWith("__reactProps")&&field[k]?.onChange);
      },null,{timeout:30000});
      phase = "open phone Settings";
      const drawer=app.locator(".kw-panel .tk-grab").first();
      if(await drawer.isVisible()&&await drawer.getAttribute("aria-expanded")==="false")await drawer.click();
      const reveal = async (field, label) => {
        phase = "reveal " + label;
        await field.waitFor({state:"attached"});
        const group = field.locator("xpath=ancestor::details[1]");
        if (await group.count() && !(await group.evaluate(el=>el.open))) await group.locator("summary").click();
        await field.waitFor();
      };
      const meta=app.getByRole("checkbox",{name:/Keep the photo's details/,includeHidden:true});
      const fallback=app.getByRole("checkbox",{name:"Keep the original when it's already smaller",exact:true,includeHidden:true});
      await reveal(meta,"photo details");
      must(!(await meta.isChecked()),"photo details are opt-in");
      phase = "confirm smaller-original fallback detached by default";
      await fallback.waitFor({state:"detached"});
      await meta.check();
      await reveal(fallback,"smaller-original fallback after preserving metadata");
      await reveal(meta,"photo details after inspecting fallback");
      await meta.uncheck();
      phase = "confirm smaller-original fallback detached after stripping metadata";
      await fallback.waitFor({state:"detached"});
      const format=app.locator("#opt-fmt"),colors=app.locator("#opt-e_colors"),width=app.locator("#opt-maxw");
      await reveal(format,"output format");await format.selectOption("png");
      await reveal(colors,"PNG colors");await colors.selectOption("0");
      await reveal(width,"maximum width");await width.fill("320");
      phase = "upload synthetic JPEG";
      await app.locator("[data-tray] input[type=file]").first().setInputFiles(join(FX,"marked.jpg"));
      if(await drawer.isVisible()&&await drawer.getAttribute("aria-expanded")==="true")await drawer.click();
      phase = "wait for native PNG Download";
      const download=app.locator("section.kw-out").getByRole("button",{name:"Download",exact:true});await download.waitFor({timeout:45000});
      phase = "download and decode 320×240 PNG and check EXIF";
      const [event]=await Promise.all([page.waitForEvent("download",{timeout:15000}),download.click()]);
      must(event.suggestedFilename()==="marked.png",event.suggestedFilename());
      const bytes=readFileSync(await event.path()), h=Buffer.from([137,80,78,71,13,10,26,10]);
      must(bytes.subarray(0,8).equals(h)&&bytes.readUInt32BE(16)===320&&bytes.readUInt32BE(20)===240,"expected actual 320×240 PNG");
      const out=join(FX,"native-private.png");writeFileSync(out,bytes);ff("-xerror","-i",out,"-f","null","-");
      must(!bytes.includes(marker)&&!hasSyntheticGPS(bytes),"invented EXIF must not survive by default");
      return {ok:true,slug,scope:"mounted-decoded-output",optionKeys:["fmt","maxw","keepExif","keepSmaller"],optionValues:{fmt:"png",maxw:320,keepExif:false},detail:"Native 320×240 PNG; invented Artist and GPS tags absent"};
    }catch(error){throw new Error(`Mounted compressor (${phase}): ${error.message}`,{cause:error});}
    finally{await cx.close();}
  });
  await browser.close();
}
rmSync(FX, { recursive: true, force: true });
process.exitCode = R.finish() ? 1 : 0;
server?.kill();

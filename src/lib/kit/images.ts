import { cropRect } from "./lib/cropbox";
import { type KitTool, type Opt, type Out, type OutFile, type Vals, type Failure, type Ctx, why, fmt, pairOf, aliasOf, sel, tog, nm, rg, wide, tx, ta, col, bytes, own, ratioOf, batchify, batchSome } from "./types";
import { IMAGE_FORMATS, IMAGE_FORMAT_IDS, type ImageFormatId } from "../formats";
import { fmtOpt, fmtCheck, encControls, encFrom, imgFmt } from "./fmtopts";
import { ssimAny as ssimOf } from "./lib/similar";
import { comparePixels, pixelDelta } from "./lib/image-diff";
import { ruleFor, headOf, checkHead, fitHead, headInPhoto, type Head } from "./lib/headsize";
import { resizeWith, METHODS, type Method } from "./lib/resample";
import { type Fmt, type Cv, type G, type Entry, type Floor, canvas, ctx, decode, draw, resample, encode, encodeUnder, encodeLooksSame, shootOut, extOf, rename, mimeOf, ico, pixels, pdfPicture, put, convolve, roundRect, wrap, hexRgb, prepareImageCode } from "./lib/img";
import { readExif, setExifDpi, editImage, setTiffDpi, carryExif } from "./lib/exif";
import { crc32 } from "./lib/hash";
import { memoryBudget } from "../budget";
import { simulatePixels, CVD_TYPES } from "./lib/color";
import { chart } from "./lib/chart";
import { aiUpscale4, aiMatte, matteSize, tilesFor } from "./lib/ai";
import { km } from "./msg";

type Src = ImageBitmap | Cv;
// c: this file's own progress (0–1) and the Stop signal, for tools that take a while on one picture.
type Fn = (img: Src, o: Vals, file: File, i: number, c: { progress: (p: number) => void; signal?: AbortSignal }) => Cv | Promise<Cv>;

const ACCEPT = "image/*,.heic,.heif,.tif,.tiff,.avif,.svg,.jxl,.qoi,.ppm,.pgm,.pbm,.pnm,.pam,.tga,.pcx,.xbm,.icns,.cur";
// Convert Images also takes PDFs: each page becomes a picture.
const PDF_IN = ".pdf,application/pdf";
const CONV_ACCEPT = `${ACCEPT},${PDF_IN}`;
// HEIC, TIFF and SVG can't be written back: "same" saves them as JPG or PNG.
const outFmt = (o: Vals, f: File, fixed?: Fmt): Fmt => {
  const want = fixed ?? ((o.fmt as Fmt) || "same");
  if (want !== "same") return want;
  const m = mimeOf(f.name), ext = f.name.toLowerCase().split(".").pop() ?? "";
  if (/heic|heif|jfif/.test(ext)) return "jpeg";
  if (ext === "svg" || ext === "bmp" || ext === "gif" || ext === "ico") return "png";
  return m;
};

// What "looks identical" and the format shoot-out found for one picture.
type Mark = { race?: Entry[]; win?: Fmt; floor?: Floor; target: number };
const LOOKS: Fmt[] = ["jpeg", "webp", "avif", "jxl"];
const fmtLabel = (f: Fmt) => (f === "jpeg" ? "JPG" : f === "jxl" ? "JPEG XL" : f === "webp" ? "WebP" : f.toUpperCase());
const hasAlpha = (c: Cv) => { const d = ctx(c).getImageData(0, 0, c.width, c.height).data; for (let i = 3; i < d.length; i += 4) if (d[i] < 255) return true; return false; };
const s3 = (v: number) => v.toFixed(3);
// The words for each picture (its line in a gallery), a table for a single one, and one line for the whole run.
function markNotes(files: File[], out: { original: Blob; blob: Blob }[], marks: Map<File, Mark>): { note: string; table?: { head: string[]; rows: (string | number)[][] }; detail: Map<Blob, string> } {
  const detail = new Map<Blob, string>(), target = [...marks.values()][0]?.target ?? 0.98;
  let races = 0, notMet = 0, qMin = 1, qMax = 0, floors = 0;
  const wins = new Map<Fmt, number>();
  let table: { head: string[]; rows: (string | number)[][] } | undefined;
  for (const x of out) {
    const m = marks.get(x.original as File);
    if (!m) continue;
    if (m.race) {
      races++; wins.set(m.win!, (wins.get(m.win!) ?? 0) + 1);
      const ok = m.race.filter((e) => e.blob).sort((a, b) => a.blob!.size - b.blob!.size), best = m.race.find((e) => e.fmt === m.win);
      if (best && !best.met) notMet++;
      detail.set(x.original, `${ok.map((e) => `${fmtLabel(e.fmt)} ${bytes(e.blob!.size)}`).join(" · ")} → ${fmtLabel(m.win!)}`);
      if (files.length === 1) {
        const win = best?.blob?.size ?? 0;
        table = {
          head: [km("Format"), km("Size"), km("Quality"), "SSIM", km("Result")],
          rows: [...ok.map((e) => [fmtLabel(e.fmt), bytes(e.blob!.size), Math.round((e.quality ?? 0) * 100), s3(e.ssim ?? 0), e.fmt === m.win ? km("Smallest: saved") : !e.met ? km("Misses the target") : km("{n}% bigger", { n: Math.round((e.blob!.size / win - 1) * 100) })]),
            ...m.race.filter((e) => !e.blob).map((e) => [fmtLabel(e.fmt), "", "", "", e.skip ?? ""])],
        };
      }
    } else if (m.floor) {
      floors++; qMin = Math.min(qMin, m.floor.quality); qMax = Math.max(qMax, m.floor.quality);
      if (!m.floor.met) notMet++;
      detail.set(x.original, m.floor.met ? km("Quality {q}, SSIM {s}", { q: Math.round(m.floor.quality * 100), s: s3(m.floor.ssim) }) : km("Even the top quality only reaches SSIM {s}", { s: s3(m.floor.ssim) }));
    }
  }
  const miss = notMet ? ` · ${km("{n|one:# picture|other:# pictures} could not reach SSIM {t}: saved at the closest setting", { n: notMet, t: s3(target) })}` : "";
  if (races) {
    const w = [...wins].sort((a, b) => b[1] - a[1]).map(([f, n]) => `${fmtLabel(f)}${files.length > 1 ? ` ×${n}` : ""}`).join(", ");
    return { note: `${km("Format shoot-out at SSIM {t}: {w} smallest", { t: s3(target), w })}${miss}`, table, detail };
  }
  if (floors) {
    const q = Math.round(qMin * 100) === Math.round(qMax * 100) ? `${Math.round(qMin * 100)}` : `${Math.round(qMin * 100)}–${Math.round(qMax * 100)}`;
    const one = [...marks.values()][0]?.floor;
    return { note: `${floors === 1 && one ? km("Looks-identical floor: quality {q}, SSIM {s} (target {t})", { q, s: s3(one.ssim), t: s3(target) }) : km("Looks-identical floor: quality {q} per picture (target SSIM {t})", { q, t: s3(target) })}${miss}`, detail };
  }
  return { note: "", detail };
}

async function each(files: File[], o: Vals, fn: Fn, progress: (p: number) => void, fixed?: Fmt, suffix = "", zip = "images.zip", dpi = 0, c: Pick<Ctx, "signal" | "onFile"> = {}): Promise<Out> {
  if (!files.length) return { error: km("Add an image.") };
  const out: { name: string; blob: Blob; original: Blob; detail?: string }[] = [];
  const failed: Failure[] = [];
  const marks = new Map<File, Mark>();
  let before = 0;
  let stopped = 0;
  for (let i = 0; i < files.length; i++) {
    const f = files[i];
    if (c.signal?.aborted) { stopped = files.length - i; break; }
    c.onFile?.(f, { state: "working" });
    // One picture that won't open doesn't stop the rest: it's named in the note instead.
    let opened = false;
    try {
      const img = await decode(f);
      opened = true;
      // This file's share of the bar: the tool's own work, then the saving (a long PNG squeeze reports as it goes).
      let mine = 0;
      const step = (p: number) => { mine = Math.max(mine, Math.min(1, Math.max(0, p))); progress((i + mine) / files.length); };
      const cv = await fn(img, o, f, i, { progress: step, signal: c.signal });
      let ff = outFmt(o, f, fixed);
      const from = mine, x = { ...encFrom(o, f), onProgress: (p: number) => step(from + (0.98 - from) * p) }, kb = num(o.e_kb, 0);
      let blob: Blob;
      if (o.shoot) {
        // Each format at the lowest quality that still looks like the picture; the smallest file wins.
        const forms = (["avif", "webp", "jxl", "jpeg"] as Fmt[]).filter((k) => !(k === "jpeg" && hasAlpha(cv)));
        const target = num(o.shootSsim, 0.98), r = await shootOut(cv, forms, target, x, (p) => step(from + (0.98 - from) * p));
        if (!r.win?.blob) throw new Error(r.entries.find((e) => e.skip)?.skip ?? km("None of the formats could be measured in this browser."));
        if(!r.win.met) throw new Error(km("No measured format reached the requested quality. Choose a lower quality target."));
        ff = r.win.fmt; blob = r.win.blob;
        marks.set(f, { race: r.entries, win: r.win.fmt, target });
      } else if (o.looks && LOOKS.includes(ff)) {
        const target = num(o.looksSsim, 0.98), r = await encodeLooksSame(cv, ff, target, x);
        blob = r.blob;
        marks.set(f, { floor: r, target });
      } else blob = kb > 0 && IMAGE_FORMATS[ff as ImageFormatId]?.controls.includes("target") ? (await encodeUnder(cv, ff, kb * 1024, x)).blob : await encode(cv, ff, num(o.q, 0.9), true, x);
      // The photo's details (camera, date, place) carried over when asked; JPEG, PNG and WebP hold them.
      if (o.keepExif && (ff === "jpeg" || ff === "png" || ff === "webp")) blob = new Blob([carryExif(new Uint8Array(await f.arrayBuffer()), new Uint8Array(await blob.arrayBuffer())) as BlobPart], { type: blob.type });
      // Print tools: say the density, or the sheet prints at the viewer's default (often 72 or 96 DPI).
      if (dpi && (ff === "jpeg" || ff === "png")) blob = new Blob([writeDpi(new Uint8Array(await blob.arrayBuffer()), dpi) as BlobPart], { type: blob.type });
      if(o.shoot && num(o.shootCap,0)>0 && blob.size>num(o.shootCap,0)*1024)
        throw new Error(km("Smallest measured file at this quality is {size}. Increase the size limit or lower the quality target.",{size:bytes(blob.size)}));
      before += f.size;
      out.push({ name: rename(f.name, extOf(ff, f.name), suffix), blob, original: f });
      c.onFile?.(f, { state: "done", outputs: 1 });
    } catch (e) {
      if (files.length === 1) throw e;
      // A picture that opened but couldn't be done (the AI model is missing, say) says so, not "couldn't be opened".
      failed.push({ name: f.name, original: f, error: why(e, opened ? km("couldn't be done") : km("couldn't be opened as a picture")) });
      c.onFile?.(f, { state: "failed", error: failed[failed.length - 1].error });
    }
    progress((i + 1) / files.length);
  }
  // Every file failing the same way (the AI model is missing, say) is one reason, so it's the message.
  // (A reason of its own, not "couldn't be opened/done" with the browser's words after it.)
  const same = failed.length && failed.every((x) => x.error === failed[0].error) ? failed[0].error : "";
  const ownReason = same && !same.startsWith(km("couldn't be opened as a picture")) && !same.startsWith(km("couldn't be done"));
  if (!out.length) return { error: stopped ? km("Stopped before any file was done.") : ownReason ? same : km("None of the {n} files could be opened as pictures.", { n: files.length }), failed };
  const after = out.reduce((a, x) => a + x.blob.size, 0);
  const note = `${bytes(before)} → ${bytes(after)}` + (failed.length ? ` · ${km("Skipped {n} that couldn't be opened: {names}", { n: failed.length, names: `${failed.slice(0, 5).map((x) => x.name).join(", ")}${failed.length > 5 ? "…" : ""}` })}` : "") + (stopped ? ` · ${km("Stopped: {n} not done", { n: stopped })}` : "");
  // Several files in: a gallery even when one came out, so the ones that failed can be retried.
  if (!marks.size) return files.length === 1 ? { image: out[0].blob, name: out[0].name, note } : { files: out, zip, note, failed };
  const said = markNotes(files, out, marks);
  if (files.length === 1) {
    const r: Out = { image: out[0].blob, name: out[0].name, note: `${note}${said.note ? ` · ${said.note}` : ""}` };
    return said.table ? { parts: [r, { table: said.table }] } : r;
  }
  for (const x of out) x.detail = said.detail.get(x.original);
  return { files: out, zip, note: `${note}${said.note ? ` · ${said.note}` : ""}`, failed };
}
const num = (v: unknown, d: number) => (Number.isFinite(+String(v)) && String(v) !== "" ? +String(v) : d);

// An AI mask made crisper or softer, then grown (n > 0) or shrunk (n < 0) by n pixels.
// Each step is two one-dimensional passes (rows, then columns).
function refineMask(a: Uint8Array, w: number, h: number, edge: string, n: number): Uint8Array {
  const pass = (src: Uint8Array, r: number, rows: boolean, f: (row: number[]) => number) => {
    const out = new Uint8Array(src.length), win: number[] = [];
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      win.length = 0;
      for (let k = -r; k <= r; k++) win.push(rows ? src[y * w + Math.min(w - 1, Math.max(0, x + k))] : src[Math.min(h - 1, Math.max(0, y + k)) * w + x]);
      out[y * w + x] = f(win);
    }
    return out;
  };
  if (edge === "crisp") for (let j = 0; j < a.length; j++) { const t = Math.min(1, Math.max(0, (a[j] - 96) / 64)); a[j] = Math.round(255 * t * t * (3 - 2 * t)); }
  if (n) { const f = (v: number[]) => (n > 0 ? Math.max(...v) : Math.min(...v)), r = Math.abs(n); a = pass(pass(a, r, true, f), r, false, f); }
  if (edge === "soft") { const mean = (v: number[]) => Math.round(v.reduce((x, y) => x + y, 0) / v.length); a = pass(pass(a, 2, true, mean), 2, false, mean); }
  return a;
}

const im = (x: { slug: string; name: string; desc: string; opts?: Opt[]; fn: Fn; out?: Fmt; suffix?: string; featured?: boolean; keywords?: string; accept?: string; pdfTool?: string; noFmt?: boolean; dpi?: number; box?: KitTool["box"]; live?: boolean; actionLabel?: string }): KitTool => ({
  slug: x.slug, family: "images", name: x.name, desc: x.desc, input: "files", accept: x.accept ?? ACCEPT, featured: x.featured, keywords: x.keywords, pdfTool: x.pdfTool, live: x.live ?? true, perFile: true, box: x.box, actionLabel: x.actionLabel,
  opts: withControls(x.opts ?? [], x.noFmt ? [] : x.out ? encControls("fmt", x.out) : [fmtOpt, ...encControls("fmt")]),
  run: ({ files, o, progress, signal, onFile }) => each(files, o, x.fn, progress, x.out, x.suffix ?? "", `${x.slug}.zip`, x.dpi, { signal, onFile }),
});
const raw = (x: Omit<KitTool, "family">): KitTool => ({ family: "images", ...x });
// A tool's own options first; a format control it already has (its own Quality) isn't added twice.
const withControls = (own0: Opt[], add: Opt[]) => [...own0, ...add.filter((a) => !own0.some((b) => b.key === a.key))];

// What every converter offers besides quality: a size cap and, for formats
// without transparency, the colour that fills see-through areas.
// Off by default: a shared picture shouldn't say where it was taken unless its owner wants that.
export const keepExifOpt: Opt = { ...tog("keepExif", "Keep the photo's details (camera, date, place)"), group: "Details", help: "JPG, PNG and WebP keep them; the place too, so leave this off for pictures you share." };
const convOpts = (flat: boolean | "when"): Opt[] => [
  { ...own(sel("max", "Largest side", [["0", "Keep the original size"], ["4096", "4096 px"], ["2048", "2048 px"], ["1920", "1920 px"], ["1280", "1280 px"], ["800", "800 px"]]), { kind: "number", min: 16, max: 20000, unit: "px", default: "1600" }), group: "Size", help: "Only ever shrinks; smaller pictures stay as they are." },
  ...(flat ? [{ ...col("bg", "Fill transparent areas with", "#ffffff"), group: "Transparency", ...(flat === "when" ? { when: { key: "to", is: OPAQUE } } : {}), help: "JPG, BMP, PCX and the Netpbm and XBM formats can't be see-through." } as Opt] : []),
];
// Convert Images to PDF: all the pictures in one PDF (or one each), on pages their own size or on paper.
const pdfOutOpts: Opt[] = [
  { ...tog("pdfOne", "All pictures in one PDF", true), group: "PDF", when: { key: "to", is: ["pdf"] }, help: "Off: one PDF for each picture." },
  { ...sel("pdfPage", "Page size", [["fit", "Each page the picture's size"], ["a4", "A4"], ["letter", "Letter"], ["legal", "Legal"], ["a3", "A3"], ["a5", "A5"]]), group: "PDF", when: { key: "to", is: ["pdf"] }, help: "On paper, each picture is fitted inside the margins, turned the way it fits best." },
  { ...nm("pdfMargin", "Margin on paper", 10, 0, 100, 1, "mm"), group: "PDF", when: { key: "to", is: ["pdf"] } },
];
// PDF and SVG in: how sharp their pages and drawings come out as pictures.
const vectorInOpts: Opt[] = [
  { ...own(sel("pdfDpi", "PDF pages at", [["72", "72 DPI (screen)"], ["150", "150 DPI"], ["300", "300 DPI (print)"], ["600", "600 DPI"]], "150"), { kind: "number", min: 10, max: 2400, unit: "DPI", default: "200" }), group: "PDF and SVG in", when: { key: "from", is: ["any", "pdf"] } },
  { ...tx("pdfPages", "PDF pages (blank = all)", "", "1-3, 5"), group: "PDF and SVG in", when: { key: "from", is: ["any", "pdf"] } },
  { ...rg("svgScale", "SVG drawn at", 1, 0.25, 16, 0.25, "×"), group: "PDF and SVG in", when: { key: "from", is: ["any", "svg"] }, help: "Drawings stay sharp at any size: 2× makes a picture twice as wide." },
  { ...nm("svgW", "Or exact width (0 = use the scale)", 0, 0, 20000, 1, "px"), group: "PDF and SVG in", when: { key: "from", is: ["any", "svg"] } },
];
// The formats without transparency.
const OPAQUE = IMAGE_FORMAT_IDS.filter((f) => !IMAGE_FORMATS[f].alpha);
const convDraw = (img: Src, o: Vals, to: string) => {
  const max = num(o.max, 0), side = Math.max(img.width, img.height);
  const c = max && side > max ? resample(img, Math.max(1, Math.round((img.width * max) / side)), Math.max(1, Math.round((img.height * max) / side))) : draw(img);
  if (OPAQUE.includes(to as ImageFormatId) && o.bg) { const f = canvas(c.width, c.height), g = ctx(f); g.fillStyle = String(o.bg); g.fillRect(0, 0, f.width, f.height); g.drawImage(c, 0, 0); return f; }
  return c;
};

// The largest upright rectangle inside a w × h picture turned by `r` radians: what's
// left of a straightened photo once the see-through corners are cut away.
function inscribed(w: number, h: number, r: number): [number, number] {
  const long = Math.max(w, h), short = Math.min(w, h), sn = Math.abs(Math.sin(r)), cs = Math.abs(Math.cos(r));
  if (short <= 2 * sn * cs * long || Math.abs(sn - cs) < 1e-10) { const x = short / 2; return w >= h ? [x / sn, x / cs] : [x / cs, x / sn]; }
  const c2 = cs * cs - sn * sn;
  return [(w * cs - h * sn) / c2, (h * cs - w * sn) / c2];
}

// Convert Images: "From" narrows the file picker to one kind (the converter reads
// any picture whatever it says); each pair's page ("HEIC to JPG") is the same tool set to that pair.
const FROM: [string, string, string][] = [
  ["any", "Any image or PDF", CONV_ACCEPT], ["jpeg", "JPG", ".jpg,.jpeg,.jfif,image/jpeg"], ["png", "PNG", ".png,image/png"], ["webp", "WebP", ".webp,image/webp"],
  ["heic", "HEIC", ".heic,.heif,image/heic,image/heif"], ["avif", "AVIF", ".avif,image/avif"], ["tiff", "TIFF", ".tif,.tiff,image/tiff"], ["bmp", "BMP", ".bmp,image/bmp"],
  ["gif", "GIF", ".gif,image/gif"], ["svg", "SVG", ".svg,image/svg+xml"], ["ico", "ICO", ".ico,image/x-icon,image/vnd.microsoft.icon"], ["jxl", "JPEG XL", ".jxl,image/jxl"],
  ["pdf", "PDF", PDF_IN], ["qoi", "QOI", ".qoi"], ["pnm", "PPM / PGM / PBM / PAM", ".ppm,.pgm,.pbm,.pnm,.pam"], ["tga", "TGA", ".tga"], ["pcx", "PCX", ".pcx"],
  ["icns", "ICNS", ".icns"], ["cur", "CUR", ".cur"], ["xbm", "XBM", ".xbm"],
];
const fromOpt = sel("from", "From", FROM.map(([k, l]) => [k, l] as [string, string]), "any");
const IMAGE_PAIRS: [string, string, string, string][] = [
  ["jpg-to-png", "JPG", "png", ""],
  ["png-to-jpg", "PNG", "jpeg", "; transparency becomes white"],
  ["webp-to-png", "WebP", "png", ""],
  ["webp-to-jpg", "WebP", "jpeg", ""],
  ["png-to-webp", "PNG", "webp", ""],
  ["jpg-to-webp", "JPG", "webp", ""],
  ["heic-to-jpg", "HEIC", "jpeg", "; iPhone photos open anywhere"],
  ["heic-to-png", "HEIC", "png", ""],
  ["avif-to-jpg", "AVIF", "jpeg", ""],
  ["avif-to-png", "AVIF", "png", ""],
  ["tiff-to-jpg", "TIFF", "jpeg", ""],
  ["tiff-to-png", "TIFF", "png", ""],
  ["bmp-to-png", "BMP", "png", ""],
  ["gif-to-png", "GIF", "png", " (first frame)"],
  ["png-to-ico", "PNG", "ico", " with 16, 32, 48 and 64 px sizes"],
  ["svg-to-jpg", "SVG", "jpeg", ""],
  ["jpg-to-bmp", "JPG", "bmp", ""],
  ["png-to-pdf", "PNG", "pdf", "; one PDF or one per picture"],
  ["heic-to-pdf", "HEIC", "pdf", "; iPhone photos as one PDF"],
  ["webp-to-pdf", "WebP", "pdf", ""],
  ["pdf-to-png", "PDF", "png", "; every page, at the sharpness you pick"],
  ["pdf-to-webp", "PDF", "webp", "; every page"],
  ["png-to-svg", "PNG", "svg", ""],
  ["jpg-to-svg", "JPG", "svg", ""],
  ["png-to-icns", "PNG", "icns", " with every Mac icon size up to 1024 px"],
  ["png-to-tga", "PNG", "tga", ""],
  ["tga-to-png", "TGA", "png", ""],
];

// Pixel helpers (work on ImageData in place).
const clamp255 = (x: number) => (x < 0 ? 0 : x > 255 ? 255 : x);
export function adjust(d: Uint8ClampedArray, a: { b?: number; c?: number; s?: number; h?: number; exp?: number; temp?: number; tint?: number; gamma?: number; vib?: number }) {
  const b = (a.b ?? 0) * 2.55, c = (a.c ?? 0) / 100, cm = c >= 0 ? 1 / (1 - Math.min(0.99, c)) : 1 + c;
  const s = 1 + (a.s ?? 0) / 100, ex = 2 ** ((a.exp ?? 0) / 100 * 2), g = a.gamma ?? 1, t = (a.temp ?? 0) * 0.6, ti = (a.tint ?? 0) * 0.6, vib = (a.vib ?? 0) / 100;
  const hr = ((a.h ?? 0) * Math.PI) / 180, cos = Math.cos(hr), sin = Math.sin(hr);
  const m = [0.213 + cos * 0.787 - sin * 0.213, 0.715 - cos * 0.715 - sin * 0.715, 0.072 - cos * 0.072 + sin * 0.928, 0.213 - cos * 0.213 + sin * 0.143, 0.715 + cos * 0.285 + sin * 0.14, 0.072 - cos * 0.072 - sin * 0.283, 0.213 - cos * 0.213 - sin * 0.787, 0.715 - cos * 0.715 + sin * 0.715, 0.072 + cos * 0.928 + sin * 0.072];
  const lut = new Uint8ClampedArray(256);
  for (let i = 0; i < 256; i++) { let v = i * ex; v = (v - 128) * cm + 128 + b; v = 255 * (Math.max(0, v) / 255) ** (1 / g); lut[i] = clamp255(v); }
  for (let i = 0; i < d.length; i += 4) {
    let r = lut[d[i]] + t, gg = lut[d[i + 1]] - ti, bb = lut[d[i + 2]] - t;
    if (a.h) { const R = r, G0 = gg, B = bb; r = m[0] * R + m[1] * G0 + m[2] * B; gg = m[3] * R + m[4] * G0 + m[5] * B; bb = m[6] * R + m[7] * G0 + m[8] * B; }
    const l = 0.2126 * r + 0.7152 * gg + 0.0722 * bb;
    let sat = s;
    if (vib) { const mx = Math.max(r, gg, bb), mn = Math.min(r, gg, bb); sat *= 1 + vib * (1 - (mx - mn) / 255); }
    d[i] = clamp255(l + (r - l) * sat); d[i + 1] = clamp255(l + (gg - l) * sat); d[i + 2] = clamp255(l + (bb - l) * sat);
  }
}
const withPixels = (img: Src, f: (d: Uint8ClampedArray, w: number, h: number) => void) => { const c = draw(img), p = pixels(c); f(p.data, c.width, c.height); return put(c, p); };

export function boxBlur(d: Uint8ClampedArray, w: number, h: number, r: number, dir: "both" | "h" | "v" = "both") {
  if (r < 1) return;
  const tmp = new Uint8ClampedArray(d.length);
  const pass = (src: Uint8ClampedArray, dst: Uint8ClampedArray, horiz: boolean) => {
    const len = horiz ? w : h, lines = horiz ? h : w;
    for (let l = 0; l < lines; l++) for (let ch = 0; ch < 4; ch++) {
      let acc = 0;
      const at = (k: number) => (horiz ? (l * w + Math.min(len - 1, Math.max(0, k))) : (Math.min(len - 1, Math.max(0, k)) * w + l)) * 4 + ch;
      for (let k = -r; k <= r; k++) acc += src[at(k)];
      for (let k = 0; k < len; k++) { dst[at(k)] = acc / (2 * r + 1); acc += src[at(k + r + 1)] - src[at(k - r)]; }
    }
  };
  if (dir === "both") for (let i = 0; i < 3; i++) { pass(d, tmp, true); pass(tmp, d, false); }
  // One direction only (motion blur): three passes along it.
  else { const hz = dir === "h"; pass(d, tmp, hz); pass(tmp, d, hz); pass(d, tmp, hz); d.set(tmp); }
}

// Shadows and highlights (−100..100 each) on brightness, auto levels (each channel stretched to the full
// range, ignoring the darkest and brightest 0.5%), and a vignette (0..100, darker corners).
function tones(d: Uint8ClampedArray, w: number, h: number, a: { sh: number; hl: number; auto: boolean; vig: number; together?: boolean }) {
  if (a.auto) {
    // Each colour on its own (also takes out a cast), or one stretch for all three (keeps the colours).
    const n = d.length / 4, cut = n * (a.together ? 3 : 1) * 0.005;
    for (let ch = 0; ch < (a.together ? 1 : 3); ch++) {
      const hist = new Uint32Array(256);
      if (a.together) { for (let i = 0; i < d.length; i += 4) { hist[d[i]]++; hist[d[i + 1]]++; hist[d[i + 2]]++; } }
      else for (let i = ch; i < d.length; i += 4) hist[d[i]]++;
      let lo = 0, hi = 255, acc = 0;
      while (lo < 255 && (acc += hist[lo]) <= cut) lo++;
      acc = 0; while (hi > 0 && (acc += hist[hi]) <= cut) hi--;
      if (hi - lo < 8) continue;
      const lut = new Uint8ClampedArray(256); for (let v = 0; v < 256; v++) lut[v] = ((v - lo) * 255) / (hi - lo);
      if (a.together) { for (let i = 0; i < d.length; i += 4) { d[i] = lut[d[i]]; d[i + 1] = lut[d[i + 1]]; d[i + 2] = lut[d[i + 2]]; } }
      else for (let i = ch; i < d.length; i += 4) d[i] = lut[d[i]];
    }
  }
  if (a.sh || a.hl) {
    const sh = a.sh / 100, hl = a.hl / 100;
    for (let i = 0; i < d.length; i += 4) {
      const L = (0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]) / 255;
      const nL = Math.min(1, Math.max(0, L + sh * 0.4 * (1 - L) ** 2 * (L < 1 ? 1 : 0) + hl * 0.4 * L ** 2));
      const k = L > 0.002 ? nL / L : 1, add = L <= 0.002 ? nL * 255 : 0;
      d[i] = clamp255(d[i] * k + add); d[i + 1] = clamp255(d[i + 1] * k + add); d[i + 2] = clamp255(d[i + 2] * k + add);
    }
  }
  if (a.vig) {
    const cx = w / 2, cy = h / 2, R = Math.hypot(cx, cy), amt = a.vig / 100;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const t = Math.min(1, Math.max(0, (Math.hypot(x - cx, y - cy) / R - 0.35) / 0.65)), f = 1 - amt * 0.85 * t * t * (3 - 2 * t), i = (y * w + x) * 4;
      d[i] *= f; d[i + 1] *= f; d[i + 2] *= f;
    }
  }
}

// Turning a JPEG in 90° steps without re-saving it: the EXIF orientation flag is combined with the
// turn (and flip) asked for. Each flag value as the 2×2 matrix that takes the stored picture to the shown one.
const ORIENT: number[][] = [[], [1, 0, 0, 1], [-1, 0, 0, 1], [-1, 0, 0, -1], [1, 0, 0, -1], [0, 1, 1, 0], [0, -1, 1, 0], [0, -1, -1, 0], [0, 1, -1, 0]];
const mul2 = (a: number[], b: number[]) => [a[0] * b[0] + a[1] * b[2], a[0] * b[1] + a[1] * b[3], a[2] * b[0] + a[3] * b[2], a[2] * b[1] + a[3] * b[3]];
const losslessTurn = (t: KitTool): KitTool => {
  const run = t.run!;
  t.run = async (c) => {
    const { files, o } = c, isJ = (f: File) => /jpe?g$/i.test(f.type) || /\.jpe?g$/i.test(f.name);
    if (!o.lossless || o.a === "custom" || !files.some(isJ)) return run(c);
    const R = ({ "90": [0, -1, 1, 0], "-90": [0, 1, -1, 0], "180": [-1, 0, 0, -1] } as Record<string, number[]>)[String(o.a)] ?? ORIENT[1];
    const U = mul2(o.flip === "h" ? ORIENT[2] : o.flip === "v" ? ORIENT[4] : ORIENT[1], R);
    const out: OutFile[] = [], failed: Failure[] = [];
    let redrawn = 0;
    for (let i = 0; i < files.length; i++) {
      const f = files[i];
      if (c.signal?.aborted) break;
      c.onFile?.(f, { state: "working" });
      if (!isJ(f)) {
        const r = await Promise.resolve().then(() => run({ ...c, files: [f] })).catch((e: unknown) => ({ error: why(e, km("couldn't be opened as a picture")) }));
        if (r && typeof r === "object" && "image" in r) { out.push({ name: r.name, blob: r.image, original: f }); redrawn++; c.onFile?.(f, { state: "done", outputs: 1 }); }
        else { failed.push({ name: f.name, original: f, error: (r as { error?: string })?.error ?? km("couldn't be turned") }); c.onFile?.(f, { state: "failed", error: failed[failed.length - 1].error }); }
        continue;
      }
      const buf = await f.arrayBuffer();
      let cur = 1;
      try { const n = readExif(buf).Orientation; if (typeof n === "number" && n >= 1 && n <= 8) cur = n; } catch { /* unreadable EXIF: treat as upright */ }
      const N = mul2(U, ORIENT[cur]), code = ORIENT.findIndex((m, k) => k > 0 && m.join() === N.join());
      const r = editImage(buf, { orientation: code });
      if (typeof r === "string") { failed.push({ name: f.name, original: f, error: r }); c.onFile?.(f, { state: "failed", error: r }); }
      else { out.push({ name: f.name, blob: new Blob([r as BlobPart], { type: "image/jpeg" }), original: f }); c.onFile?.(f, { state: "done", outputs: 1 }); }
      c.progress((i + 1) / files.length);
    }
    if (!out.length) return { error: failed[0]?.error ?? km("Nothing was turned."), failed };
    const note = redrawn ? km("JPEGs turned without re-saving (orientation flag only, no quality lost); {n|one:# other picture was|other:# other pictures were} redrawn.", { n: redrawn }) : km("JPEGs turned without re-saving (orientation flag only, no quality lost).");
    return files.length === 1 ? { image: out[0].blob, name: out[0].name, note } : { files: out, zip: "rotate-image.zip", note, failed };
  };
  return t;
};

// Collage templates: [key, label, columns, rows, cells as [column, row, columns wide, rows tall]].
const COLLAGE_TEMPLATES: [string, string, number, number, [number, number, number, number][]][] = [
  ["2v", "2 side by side", 2, 1, [[0, 0, 1, 1], [1, 0, 1, 1]]],
  ["2h", "2 stacked", 1, 2, [[0, 0, 1, 1], [0, 1, 1, 1]]],
  ["3l", "3: big left, 2 right", 2, 2, [[0, 0, 1, 2], [1, 0, 1, 1], [1, 1, 1, 1]]],
  ["3t", "3: big top, 2 below", 2, 2, [[0, 0, 2, 1], [0, 1, 1, 1], [1, 1, 1, 1]]],
  ["3b", "3: 2 on top, big below", 2, 2, [[0, 0, 1, 1], [1, 0, 1, 1], [0, 1, 2, 1]]],
  ["3c", "3 columns", 3, 1, [[0, 0, 1, 1], [1, 0, 1, 1], [2, 0, 1, 1]]],
  ["3r", "3 rows", 1, 3, [[0, 0, 1, 1], [0, 1, 1, 1], [0, 2, 1, 1]]],
  ["4g", "4: 2 × 2", 2, 2, [[0, 0, 1, 1], [1, 0, 1, 1], [0, 1, 1, 1], [1, 1, 1, 1]]],
  ["4l", "4: big left, 3 right", 3, 3, [[0, 0, 2, 3], [2, 0, 1, 1], [2, 1, 1, 1], [2, 2, 1, 1]]],
  ["4t", "4: big top, 3 below", 3, 3, [[0, 0, 3, 2], [0, 2, 1, 1], [1, 2, 1, 1], [2, 2, 1, 1]]],
  ["4m", "4: magazine", 4, 2, [[0, 0, 2, 2], [2, 0, 2, 1], [2, 1, 1, 1], [3, 1, 1, 1]]],
  ["4c", "4 columns", 4, 1, [[0, 0, 1, 1], [1, 0, 1, 1], [2, 0, 1, 1], [3, 0, 1, 1]]],
  ["5a", "5: 2 over 3", 6, 2, [[0, 0, 3, 1], [3, 0, 3, 1], [0, 1, 2, 1], [2, 1, 2, 1], [4, 1, 2, 1]]],
  ["5l", "5: big left, 2 × 2 right", 4, 2, [[0, 0, 2, 2], [2, 0, 1, 1], [3, 0, 1, 1], [2, 1, 1, 1], [3, 1, 1, 1]]],
  ["5m", "5: tall middle, 2 each side", 4, 2, [[1, 0, 2, 2], [0, 0, 1, 1], [0, 1, 1, 1], [3, 0, 1, 1], [3, 1, 1, 1]]],
  ["6g", "6: 3 × 2", 3, 2, [[0, 0, 1, 1], [1, 0, 1, 1], [2, 0, 1, 1], [0, 1, 1, 1], [1, 1, 1, 1], [2, 1, 1, 1]]],
  ["6v", "6: 2 × 3", 2, 3, [[0, 0, 1, 1], [1, 0, 1, 1], [0, 1, 1, 1], [1, 1, 1, 1], [0, 2, 1, 1], [1, 2, 1, 1]]],
  ["6k", "6: big corner, 5 around", 3, 3, [[0, 0, 2, 2], [2, 0, 1, 1], [2, 1, 1, 1], [0, 2, 1, 1], [1, 2, 1, 1], [2, 2, 1, 1]]],
  ["7t", "7: big top, 2 rows of 3", 3, 4, [[0, 0, 3, 2], [0, 2, 1, 1], [1, 2, 1, 1], [2, 2, 1, 1], [0, 3, 1, 1], [1, 3, 1, 1], [2, 3, 1, 1]]],
  ["8g", "8: 4 × 2", 4, 2, [[0, 0, 1, 1], [1, 0, 1, 1], [2, 0, 1, 1], [3, 0, 1, 1], [0, 1, 1, 1], [1, 1, 1, 1], [2, 1, 1, 1], [3, 1, 1, 1]]],
  ["9g", "9: 3 × 3", 3, 3, [[0, 0, 1, 1], [1, 0, 1, 1], [2, 0, 1, 1], [0, 1, 1, 1], [1, 1, 1, 1], [2, 1, 1, 1], [0, 2, 1, 1], [1, 2, 1, 1], [2, 2, 1, 1]]],
  ["9f", "9: big centre, 8 around", 4, 4, [[1, 1, 2, 2], [0, 0, 1, 1], [1, 0, 1, 1], [2, 0, 1, 1], [3, 0, 1, 1], [0, 1, 1, 2], [3, 1, 1, 2], [0, 3, 2, 1], [2, 3, 2, 1]]],
  ["12g", "12: 4 × 3", 4, 3, Array.from({ length: 12 }, (_, i) => [i % 4, Math.floor(i / 4), 1, 1] as [number, number, number, number])],
  ["16g", "16: 4 × 4", 4, 4, Array.from({ length: 16 }, (_, i) => [i % 4, Math.floor(i / 4), 1, 1] as [number, number, number, number])],
];

// Check the options before any picture is opened: one clear message, not one per file.
const pre = (t: KitTool, check: (o: Vals) => string | null): KitTool => { const run = t.run; t.run = async (c) => { const e = check(c.o); return e ? { error: e } : run!(c); }; return t; };

function levelsLut(ib: number, iw: number, gamma: number, ob: number, ow: number) {
  const lut = new Uint8ClampedArray(256);
  for (let v = 0; v < 256; v++) { const t = Math.min(1, Math.max(0, (v - ib) / (iw - ib))); lut[v] = ob + Math.pow(t, 1 / gamma) * (ow - ob); }
  return lut;
}

// A smooth curve through points (0-255) that never overshoots them: monotone cubic (Fritsch–Carlson).
function curveLut(pts: [number, number][]) {
  const p = [...pts].sort((a, b) => a[0] - b[0]), n = p.length, lut = new Uint8ClampedArray(256), dx: number[] = [], m: number[] = [], t: number[] = [];
  for (let i = 0; i < n - 1; i++) { dx[i] = p[i + 1][0] - p[i][0]; m[i] = (p[i + 1][1] - p[i][1]) / dx[i]; }
  t[0] = m[0]; t[n - 1] = m[n - 2];
  for (let i = 1; i < n - 1; i++) t[i] = m[i - 1] * m[i] <= 0 ? 0 : (m[i - 1] + m[i]) / 2;
  for (let i = 0; i < n - 1; i++) {
    if (m[i] === 0) { t[i] = 0; t[i + 1] = 0; continue; }
    const a = t[i] / m[i], b = t[i + 1] / m[i], s = a * a + b * b;
    if (s > 9) { const k = 3 / Math.sqrt(s); t[i] = k * a * m[i]; t[i + 1] = k * b * m[i]; }
  }
  for (let x = 0; x < 256; x++) {
    if (x <= p[0][0]) { lut[x] = p[0][1]; continue; }
    if (x >= p[n - 1][0]) { lut[x] = p[n - 1][1]; continue; }
    let i = 0; while (x > p[i + 1][0]) i++;
    const h = dx[i], u = (x - p[i][0]) / h, u2 = u * u, u3 = u2 * u;
    lut[x] = (2 * u3 - 3 * u2 + 1) * p[i][1] + (u3 - 2 * u2 + u) * h * t[i] + (-2 * u3 + 3 * u2) * p[i + 1][1] + (u3 - u2) * h * t[i + 1];
  }
  return lut;
}
function parsePts(s: string, label: string): [number, number][] | string {
  const t = s.trim(), re = /(-?\d+(?:\.\d+)?)\s*[,:]\s*(-?\d+(?:\.\d+)?)/g;
  if (!t) return [];
  if (t.replace(re, "").replace(/[\s;|,]+/g, "")) return km("{label}: write input,output pairs from 0 to 255, like 0,0 128,150 255,255.", { label });
  const pts: [number, number][] = [];
  for (const m of t.matchAll(re)) { const x = +m[1], y = +m[2]; if (x < 0 || x > 255 || y < 0 || y > 255) return km("{label}: {pair} is outside 0 to 255.", { label, pair: m[0] }); pts.push([x, y]); }
  if (pts.length < 2) return km("{label}: a curve needs at least two points.", { label });
  const dup = pts.find((p, i) => pts.findIndex((q) => q[0] === p[0]) !== i);
  if (dup) return km("{label}: two points have the input {x}.", { label, x: dup[0] });
  return pts;
}
// [key, label, all colours, red, green, blue]
const CURVE_PRESETS: [string, string, string, string?, string?, string?][] = [
  ["contrast", "More contrast (S-curve)", "0,0 64,52 192,204 255,255"], ["strong", "Strong contrast", "0,0 64,38 192,218 255,255"],
  ["lighter", "Lighter", "0,0 128,160 255,255"], ["darker", "Darker", "0,0 128,96 255,255"], ["matte", "Faded matte", "0,36 64,74 192,198 255,236"],
  ["negative", "Negative", "0,255 255,0"], ["cross", "Cross-processed", "", "0,0 64,48 192,220 255,255", "0,0 64,58 192,206 255,255", "0,40 255,214"],
  ["warm", "Warm", "", "0,0 128,142 255,255", "", "0,0 128,112 255,255"], ["cool", "Cool", "", "0,0 128,114 255,255", "", "0,0 128,144 255,255"],
  ["custom", "My own points", ""],
];
function curveSet(o: Vals): string | { m: Uint8ClampedArray; r: Uint8ClampedArray; g: Uint8ClampedArray; b: Uint8ClampedArray } {
  const p = CURVE_PRESETS.find((x) => x[0] === o.preset) ?? CURVE_PRESETS[0];
  const get = (typed: unknown, preset: string | undefined, label: string) => { const q = parsePts(String(typed ?? "").trim() || preset || "", label); return typeof q === "string" ? q : q.length ? curveLut(q) : curveLut([[0, 0], [255, 255]]); };
  const m = get(o.preset === "custom" ? o.pts : "", p[2], km("Points")), r = get(o.pr, p[3], km("Red curve")), g = get(o.pg, p[4], km("Green curve")), b = get(o.pb, p[5], km("Blue curve"));
  for (const x of [m, r, g, b]) if (typeof x === "string") return x;
  return { m: m as Uint8ClampedArray, r: r as Uint8ClampedArray, g: g as Uint8ClampedArray, b: b as Uint8ClampedArray };
}
// [key, label, hue centre in degrees], in hue order.
const HSL_COLOURS: [string, string, number][] = [["red", "Reds", 0], ["orange", "Oranges", 30], ["yellow", "Yellows", 60], ["green", "Greens", 120], ["aqua", "Aquas", 180], ["blue", "Blues", 240], ["purple", "Purples", 270], ["magenta", "Magentas", 300]];

type Cube = { size: number; d1: boolean; data: Float32Array; min: number[]; max: number[] };
function parseCube(t: string): Cube | string {
  if (!t.trim()) return km("Open a .cube LUT file, or paste its text.");
  let size = 0, d1 = false, min = [0, 0, 0], max = [1, 1, 1];
  const vals: number[] = [];
  for (const raw of t.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line[0] === "#") continue;
    const w = line.split(/\s+/), k = w[0].toUpperCase();
    if (k === "LUT_3D_SIZE" || k === "LUT_1D_SIZE") { size = +w[1]; d1 = k === "LUT_1D_SIZE"; continue; }
    if (k === "DOMAIN_MIN") { min = w.slice(1, 4).map(Number); continue; }
    if (k === "DOMAIN_MAX") { max = w.slice(1, 4).map(Number); continue; }
    if (k === "LUT_3D_INPUT_RANGE" || k === "LUT_1D_INPUT_RANGE") { min = [+w[1], +w[1], +w[1]]; max = [+w[2], +w[2], +w[2]]; continue; }
    if (/^[A-Z][A-Z0-9_]*$/.test(k)) continue; // TITLE and other keywords
    if (w.length < 3) return km("This line isn't three numbers: \"{line}\".", { line: line.slice(0, 40) });
    vals.push(+w[0], +w[1], +w[2]);
  }
  if (!Number.isInteger(size) || size < 2 || size > (d1 ? 65536 : 256)) return km("This isn't a .cube LUT: it needs a LUT_3D_SIZE (2 to 256) or LUT_1D_SIZE line.");
  const want = d1 ? size : size ** 3;
  if (vals.length !== want * 3) return km("The LUT says {want} entries but has {got}.", { want: d1 ? size : `${size} × ${size} × ${size}`, got: vals.length / 3 });
  if (vals.some((v) => !Number.isFinite(v))) return km("The LUT has a value that isn't a number.");
  if (min.length < 3 || max.length < 3 || [...min, ...max].some((v) => !Number.isFinite(v)) || max.some((x, c) => x <= min[c])) return km("The LUT's DOMAIN_MIN and DOMAIN_MAX don't make sense.");
  return { size, d1, data: Float32Array.from(vals), min, max };
}
// Unsharp mask: add back `amt` times the difference from a blurred copy, where it's above `thr` (0..255).
function unsharp(d: Uint8ClampedArray, w: number, h: number, radius: number, amt: number, thr: number) {
  const b = d.slice();
  boxBlur(b, w, h, Math.max(1, Math.round(radius)));
  for (let i = 0; i < d.length; i += 4) for (let ch = 0; ch < 3; ch++) { const diff = d[i + ch] - b[i + ch]; if (Math.abs(diff) > thr) d[i + ch] = clamp255(d[i + ch] + diff * amt); }
}

export const FILTERS: Record<string, (d: Uint8ClampedArray) => void> = {
  grayscale: (d) => { for (let i = 0; i < d.length; i += 4) { const l = 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]; d[i] = d[i + 1] = d[i + 2] = l; } },
  sepia: (d) => { for (let i = 0; i < d.length; i += 4) { const [r, g, b] = [d[i], d[i + 1], d[i + 2]]; d[i] = 0.393 * r + 0.769 * g + 0.189 * b; d[i + 1] = 0.349 * r + 0.686 * g + 0.168 * b; d[i + 2] = 0.272 * r + 0.534 * g + 0.131 * b; } },
  invert: (d) => { for (let i = 0; i < d.length; i += 4) { d[i] = 255 - d[i]; d[i + 1] = 255 - d[i + 1]; d[i + 2] = 255 - d[i + 2]; } },
  vintage: (d) => { adjust(d, { c: -10, s: -30, temp: 18, b: 4 }); for (let i = 0; i < d.length; i += 4) { d[i] = d[i] * 0.9 + 25; d[i + 2] = d[i + 2] * 0.85 + 20; } },
  warm: (d) => adjust(d, { temp: 25, s: 8 }),
  cool: (d) => adjust(d, { temp: -25, s: 5 }),
  vivid: (d) => adjust(d, { s: 35, c: 12, vib: 30 }),
  dramatic: (d) => adjust(d, { c: 40, s: -15, exp: -8 }),
  fade: (d) => { adjust(d, { c: -30, s: -20 }); for (let i = 0; i < d.length; i += 4) { d[i] = d[i] * 0.85 + 30; d[i + 1] = d[i + 1] * 0.85 + 30; d[i + 2] = d[i + 2] * 0.85 + 34; } },
  noir: (d) => { FILTERS.grayscale(d); adjust(d, { c: 45 }); },
  "golden-hour": (d) => adjust(d, { temp: 35, tint: -6, exp: 6, s: 10 }),
  cyberpunk: (d) => { adjust(d, { c: 20, s: 40 }); for (let i = 0; i < d.length; i += 4) { d[i] = clamp255(d[i] * 1.05 + 20); d[i + 1] = d[i + 1] * 0.85; d[i + 2] = clamp255(d[i + 2] * 1.15 + 25); } },
  polaroid: (d) => { adjust(d, { c: -8, s: -12, temp: 10, b: 6 }); for (let i = 0; i < d.length; i += 4) d[i + 2] = clamp255(d[i + 2] + 12); },
  kodachrome: (d) => adjust(d, { c: 18, s: 25, temp: 8, tint: -4 }),
};

async function textOn(img: Src, draws: (g: G, w: number, h: number) => void, pad?: { top: number; bottom: number; bg: string }) {
  const c = canvas(img.width, img.height + (pad ? pad.top + pad.bottom : 0)), g = ctx(c);
  if (pad) { g.fillStyle = pad.bg; g.fillRect(0, 0, c.width, c.height); }
  g.drawImage(img, 0, pad?.top ?? 0);
  draws(g, c.width, c.height);
  return c;
}

const POS: [string, string][] = [["c", "Centre"], ["tl", "Top left"], ["t", "Top"], ["tr", "Top right"], ["l", "Left"], ["r", "Right"], ["bl", "Bottom left"], ["b", "Bottom"], ["br", "Bottom right"]];
const place = (pos: string, W: number, H: number, w: number, h: number, m: number): [number, number] => {
  const x = pos.includes("l") ? m : pos.includes("r") ? W - w - m : (W - w) / 2;
  const y = pos.startsWith("t") ? m : pos.startsWith("b") ? H - h - m : (H - h) / 2;
  return [x, y];
};

// The density a JPEG (JFIF) or PNG (pHYs) declares.
function readDpi(b: Uint8Array): number | null {
  if (b[0] === 0xff && b[1] === 0xd8) {
    if (b[6] === 0x4a && b[7] === 0x46 && (b[13] === 1 || b[13] === 2)) { const x = (b[14] << 8) | b[15]; return b[13] === 1 ? x : Math.round(x * 2.54); }
    // No JFIF density (or units 0, aspect only): the EXIF resolution, as cameras write it.
    try { const e = readExif(b.slice().buffer), x = e.XResolution, u = e.ResolutionUnit ?? 2; if (typeof x === "number" && x > 0 && (u === 2 || u === 3)) return Math.round(u === 3 ? x * 2.54 : x); } catch { /* no EXIF */ }
  }
  if (b[0] === 0x89) { let o = 8; const dv = new DataView(b.buffer, b.byteOffset); while (o + 8 < b.length) { const len = dv.getUint32(o), t = String.fromCharCode(...b.subarray(o + 4, o + 8)); if (t === "pHYs") return b[o + 16] === 1 ? Math.round(dv.getUint32(o + 8) * 0.0254) : null; if (t === "IDAT") break; o += 12 + len; } }
  // WebP (its EXIF chunk) and TIFF (its own tags) keep the resolution as EXIF does.
  if (kindOf(b) === "webp" || kindOf(b) === "tiff") { try { const e = readExif(b.slice().buffer), x = e.XResolution, u = e.ResolutionUnit ?? 2; if (typeof x === "number" && x > 0 && (u === 2 || u === 3)) return Math.round(u === 3 ? x * 2.54 : x); } catch { /* none */ } }
  return null;
}
const b64 = async (b: Blob) => { const u = new Uint8Array(await b.arrayBuffer()); let t = ""; for (let i = 0; i < u.length; i += 0x8000) t += String.fromCharCode(...u.subarray(i, i + 0x8000)); return btoa(t); };
// The name inside an embedded colour profile (JPEG APP2 ICC_PROFILE or PNG iCCP; PNG's is compressed, so only "yes").
function iccName(b: Uint8Array): string | null {
  const find = (s: string, from = 0) => { const t = new TextEncoder().encode(s); outer: for (let i = from; i < Math.min(b.length, 1 << 20) - t.length; i++) { for (let j = 0; j < t.length; j++) if (b[i + j] !== t[j]) continue outer; return i; } return -1; };
  if (b[0] === 0x89) return find("iCCP") > 0 ? (() => { const i = find("iCCP") + 4; let n = ""; for (let j = i; j < i + 80 && b[j]; j++) n += String.fromCharCode(b[j]); return n || "embedded"; })() : find("sRGB") > 0 ? "sRGB" : null;
  const at = find("ICC_PROFILE\0");
  if (at < 0) return null;
  const p = at + 14, dv = new DataView(b.buffer, b.byteOffset + p), n = dv.getUint32(128);
  for (let t = 0; t < n && t < 64; t++) {
    const sig = dv.getUint32(132 + t * 12), off = dv.getUint32(136 + t * 12);
    if (sig !== 0x64657363) continue; // 'desc'
    const type = dv.getUint32(off);
    if (type === 0x64657363) { const len = dv.getUint32(off + 8); let s = ""; for (let j = 0; j < len - 1 && j < 120; j++) s += String.fromCharCode(dv.getUint8(off + 12 + j)); return s.trim() || "embedded"; }
    if (type === 0x6d6c7563) { const rec = off + 16, len = dv.getUint32(rec + 4), so = dv.getUint32(rec + 8); let s = ""; for (let j = 0; j < len && j < 240; j += 2) s += String.fromCharCode(dv.getUint16(off + so + j)); return s.trim() || "embedded"; }
  }
  return "embedded";
}
// GPS from EXIF as decimal degrees.
function gpsOf(ex: Record<string, unknown>): { lat: number; lng: number; alt?: number } | null {
  const deg = (v: unknown) => (Array.isArray(v) ? (v as number[]).reduce((a, x, i) => a + x / 60 ** i, 0) : typeof v === "number" ? v : NaN);
  const lat = deg(ex.GPSLatitude), lng = deg(ex.GPSLongitude);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  return { lat: ex.GPSLatitudeRef === "S" ? -lat : lat, lng: ex.GPSLongitudeRef === "W" ? -lng : lng, ...(typeof ex.GPSAltitude === "number" ? { alt: ex.GPSAltitude } : {}) };
}
// The six colours covering the most of a picture, by 4-bit-per-channel buckets, kept apart from each other.
function mainColours(d: Uint8ClampedArray): string[] {
  const n = new Map<number, [number, number, number, number]>(), step = Math.max(1, Math.floor(d.length / 4 / 200000)) * 4;
  for (let i = 0; i < d.length; i += step) { if (d[i + 3] < 128) continue; const k = ((d[i] >> 4) << 8) | ((d[i + 1] >> 4) << 4) | (d[i + 2] >> 4), e = n.get(k); if (e) { e[0]++; e[1] += d[i]; e[2] += d[i + 1]; e[3] += d[i + 2]; } else n.set(k, [1, d[i], d[i + 1], d[i + 2]]); }
  const out: [number, number, number][] = [];
  for (const [c, r, g, b] of [...n.values()].sort((a, b) => b[0] - a[0])) {
    const m: [number, number, number] = [r / c, g / c, b / c];
    if (out.every((x) => Math.hypot(x[0] - m[0], x[1] - m[1], x[2] - m[2]) > 48)) out.push(m);
    if (out.length === 6) break;
  }
  return out.map((x) => "#" + x.map((v) => Math.round(v).toString(16).padStart(2, "0")).join(""));
}
function writeDpi(b: Uint8Array, dpi: number): Uint8Array {
  if (b[0] === 0xff && b[1] === 0xd8) {
    b = b.slice(); setExifDpi(b, dpi); // an EXIF density left behind would win in many apps
    if (b[2] === 0xff && b[3] === 0xe0 && b[6] === 0x4a) { const c = b; c[13] = 1; c[14] = dpi >> 8; c[15] = dpi & 255; c[16] = dpi >> 8; c[17] = dpi & 255; return c; }
    const app0 = new Uint8Array([0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46, 0, 1, 1, 1, dpi >> 8, dpi & 255, dpi >> 8, dpi & 255, 0, 0]);
    const c = new Uint8Array(b.length + app0.length); c.set(b.subarray(0, 2)); c.set(app0, 2); c.set(b.subarray(2), 2 + app0.length); return c;
  }
  if (b[0] === 0x89) {
    const dv = new DataView(b.buffer, b.byteOffset), ppm = Math.round(dpi / 0.0254);
    const chunk = new Uint8Array(21), cv = new DataView(chunk.buffer);
    cv.setUint32(0, 9); chunk.set([0x70, 0x48, 0x59, 0x73], 4); cv.setUint32(8, ppm); cv.setUint32(12, ppm); chunk[16] = 1;
    cv.setUint32(17, parseInt(crc32(chunk.subarray(4, 17)), 16));
    const parts: Uint8Array[] = [b.subarray(0, 8)];
    let o = 8, done = false;
    while (o + 8 <= b.length) { const len = dv.getUint32(o), t = String.fromCharCode(...b.subarray(o + 4, o + 8)); if (t === "pHYs") { o += 12 + len; continue; } if (t === "IDAT" && !done) { parts.push(chunk); done = true; } parts.push(b.subarray(o, o + 12 + len)); o += 12 + len; }
    const r = new Uint8Array(parts.reduce((a, x) => a + x.length, 0)); let p = 0; for (const x of parts) { r.set(x, p); p += x.length; } return r;
  }
  const k = kindOf(b);
  if (k === "webp" || k === "tiff") { const r = k === "webp" ? editImage(b.slice().buffer, { dpi }) : setTiffDpi(b, dpi); if (typeof r === "string") throw new Error(r); return r; }
  throw new Error(km("DPI can be set on JPG, PNG, WebP and TIFF files (AVIF, GIF and BMP pictures have no DPI field browsers or print apps read)."));
}
const kindOf = (b: Uint8Array) => (b[0] === 0xff && b[1] === 0xd8 ? "jpeg" : b[0] === 0x89 && b[1] === 0x50 ? "png" : b[0] === 0x52 && b[1] === 0x49 && b[8] === 0x57 && b[9] === 0x45 ? "webp" : (b[0] === 0x49 && b[1] === 0x49 && b[2] === 42) || (b[0] === 0x4d && b[1] === 0x4d && b[3] === 42) ? "tiff" : null);
const DPI_MIME = { jpeg: "image/jpeg", png: "image/png", webp: "image/webp", tiff: "image/tiff" } as const;

const FONT = "system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif";
const MEME = "Impact, 'Anton', 'Arial Black', 'Helvetica Neue', sans-serif";

// Remove a background colour, flooding in from the edges so the subject's own pixels survive.
function keyOut(d: Uint8ClampedArray, w: number, h: number, key: number[], tol: number, flood: boolean, feather: number) {
  const t2 = (tol * 4.42) ** 2;
  const dist = (i: number) => (d[i] - key[0]) ** 2 + (d[i + 1] - key[1]) ** 2 + (d[i + 2] - key[2]) ** 2;
  const mask = new Uint8Array(w * h);
  if (!flood) { for (let p = 0; p < w * h; p++) if (dist(p * 4) <= t2) mask[p] = 1; }
  else {
    const stack: number[] = [];
    for (let x = 0; x < w; x++) stack.push(x, (h - 1) * w + x);
    for (let y = 0; y < h; y++) stack.push(y * w, y * w + w - 1);
    while (stack.length) { const p = stack.pop()!; if (mask[p] || dist(p * 4) > t2) continue; mask[p] = 1; const x = p % w, y = (p / w) | 0; if (x > 0) stack.push(p - 1); if (x < w - 1) stack.push(p + 1); if (y > 0) stack.push(p - w); if (y < h - 1) stack.push(p + w); }
  }
  for (let p = 0; p < w * h; p++) if (mask[p]) d[p * 4 + 3] = 0;
  if (feather > 0) {
    const a = new Uint8ClampedArray(w * h * 4);
    for (let p = 0; p < w * h; p++) a[p * 4] = a[p * 4 + 1] = a[p * 4 + 2] = a[p * 4 + 3] = d[p * 4 + 3];
    boxBlur(a, w, h, Math.round(feather));
    for (let p = 0; p < w * h; p++) d[p * 4 + 3] = Math.min(d[p * 4 + 3], a[p * 4 + 3] * 1.2);
  }
  return mask.reduce((s, v) => s + v, 0) / (w * h);
}

function cornerColor(d: Uint8ClampedArray, w: number, h: number) {
  const pts = [0, w - 1, (h - 1) * w, h * w - 1].map((p) => p * 4);
  return [0, 1, 2].map((c) => Math.round(pts.reduce((a, p) => a + d[p + c], 0) / 4));
}

// Common sizes, by what they're for: [id, label, width, height].
export const SIZE_PRESETS: [string, string, number, number][] = [
  ["ig-post", "Instagram post, square (1080 × 1080)", 1080, 1080], ["ig-portrait", "Instagram portrait (1080 × 1350)", 1080, 1350], ["story", "Story or Reel (1080 × 1920)", 1080, 1920],
  ["yt-thumb", "YouTube thumbnail (1280 × 720)", 1280, 720], ["x-post", "X post (1600 × 900)", 1600, 900], ["x-header", "X header (1500 × 500)", 1500, 500],
  ["fb-cover", "Facebook cover (1640 × 624)", 1640, 624], ["li-banner", "LinkedIn banner (1584 × 396)", 1584, 396], ["og", "Link preview, Open Graph (1200 × 630)", 1200, 630],
  ["hd", "HD 720p (1280 × 720)", 1280, 720], ["fhd", "Full HD 1080p (1920 × 1080)", 1920, 1080], ["qhd", "QHD 1440p (2560 × 1440)", 2560, 1440], ["4k", "4K UHD (3840 × 2160)", 3840, 2160],
  ["iphone", "iPhone wallpaper (1179 × 2556)", 1179, 2556], ["android", "Android wallpaper (1080 × 2400)", 1080, 2400], ["ipad", "iPad wallpaper (2048 × 2732)", 2048, 2732],
  ["email", "Email header (600 × 200)", 600, 200], ["avatar", "Profile picture (400 × 400)", 400, 400], ["favicon", "Icon (512 × 512)", 512, 512],
  ["a4", "A4 print at 300 DPI (2480 × 3508)", 2480, 3508], ["letter", "US Letter at 300 DPI (2550 × 3300)", 2550, 3300], ["4x6", "4 × 6 in photo at 300 DPI (1200 × 1800)", 1200, 1800],
  ["passport-in", "Passport 35 × 45 mm at 300 DPI (413 × 531)", 413, 531], ["us-2x2", "US passport 2 × 2 in at 300 DPI (600 × 600)", 600, 600],
];
const MM = { mm: 1, cm: 10, in: 25.4 } as const;
const sizeOpts: Opt[] = [
  sel("mode", "Resize by", [["percent", "Percentage"], ["width", "Width"], ["height", "Height"], ["exact", "Exact size"], ["long", "Longest side"], ["preset", "A common size (social, screens, print)"], ["print", "Print size (cm, mm, inches)"], ["set", "Several sizes at once (srcset, @2x, @3x)"]]),
  { ...nm("pct", "Percent", 50, 1, 1000, 1, "%"), when: { key: "mode", is: ["percent"] } },
  { ...nm("w", "Width", 1200, 1, 20000, 1, "px"), when: { key: "mode", is: ["width", "exact"] } },
  { ...nm("h", "Height", 800, 1, 20000, 1, "px"), when: { key: "mode", is: ["height", "exact"] } },
  { ...nm("long", "Longest side", 1600, 1, 20000, 1, "px"), when: { key: "mode", is: ["long"] } },
  { ...sel("preset", "Size", SIZE_PRESETS.map(([id, l]) => [id, l] as [string, string])), when: { key: "mode", is: ["preset"] } },
  { ...nm("pw", "Print width (0 = from the height)", 10, 0, 1000, 0.1), when: { key: "mode", is: ["print"] } },
  { ...nm("ph", "Print height (0 = from the width)", 0, 0, 1000, 0.1), when: { key: "mode", is: ["print"] } },
  { ...sel("unit", "Unit", [["cm", "cm"], ["mm", "mm"], ["in", "inches"]]), when: { key: "mode", is: ["print"] } },
  { ...own(sel("dpi", "Print quality (DPI)", [["300", "300 (photos, print shops)"], ["150", "150 (posters seen from afar)"], ["600", "600 (line art)"], ["96", "96 (screen)"], ["72", "72 (old screens)"]]), { kind: "number", min: 10, max: 2400, unit: "DPI", default: "240" }), when: { key: "mode", is: ["print"] }, help: "Saved in JPG and PNG files, so it prints at this size." } as Opt,
  { ...sel("setKind", "Sizes", [["widths", "Widths for srcset"], ["retina", "1×, 2× and 3× of one width"]]), when: { key: "mode", is: ["set"] } },
  { ...tx("widths", "Widths (px, comma-separated)", "320, 640, 960, 1280, 1920"), when: { key: "setKind", is: ["widths"] } },
  { ...nm("base", "1× width", 400, 1, 10000, 1, "px"), when: { key: "setKind", is: ["retina"] } },
  { ...sel("fit", "Fit", [["contain", "Fit inside (no crop)"], ["cover", "Fill and crop"], ["stretch", "Stretch"], ["pad", "Fit and pad"], ["pad-alpha", "Transparent background"]]), when: { key: "mode", is: ["exact", "preset", "print"] }, help: "Kept in PNG, WebP, AVIF and the other formats with transparency. JPG and BMP get the background colour." },
  { ...col("padc", "Pad colour", "#ffffff"), when: { key: "fit", is: ["pad"] } },
  tog("noUp", "Don't enlarge small images"),
  tog("noDown", "Don't shrink large images"),
  { ...sel("method", "Resampling", METHODS), group: "Quality", help: "Lanczos keeps fine detail when shrinking; Nearest keeps pixel art blocky." },
  { ...tog("sharp", "Sharpen a little after shrinking"), group: "Quality" },
  { ...nm("mult", "Round sizes to a multiple of (0 = off)", 0, 0, 512, 1, "px"), group: "Quality", help: "Some video encoders and grids want sizes divisible by 2, 8 or 16." },
];
// The size asked for, before Fit: [width, height, fit applies].
function wantSize(W: number, H: number, o: Vals): [number, number, boolean] {
  if (o.mode === "percent") return [(W * +o.pct) / 100, (H * +o.pct) / 100, false];
  if (o.mode === "width") return [+o.w, (H * +o.w) / W, false];
  if (o.mode === "height") return [(W * +o.h) / H, +o.h, false];
  if (o.mode === "long") { const s = +o.long / Math.max(W, H); return [W * s, H * s, false]; }
  if (o.mode === "preset") { const p = SIZE_PRESETS.find((x) => x[0] === o.preset) ?? SIZE_PRESETS[0]; return [p[2], p[3], true]; }
  if (o.mode === "print") {
    const k = num(o.dpi, 300) / 25.4 * (MM[o.unit as keyof typeof MM] ?? 10), pw = num(o.pw, 0) * k, ph = num(o.ph, 0) * k;
    if (pw && ph) return [pw, ph, true];
    if (pw) return [pw, (H * pw) / W, false];
    if (ph) return [(W * ph) / H, ph, false];
    return [W, H, false];
  }
  return [+o.w, +o.h, true];
}
function resizeTo(img: Src, o: Vals, size?: [number, number, boolean]): Cv {
  const W = img.width, H = img.height, method = (o.method as Method) || "smooth", m = Math.max(0, Math.round(num(o.mult, 0)));
  const snap = (v: number) => Math.max(1, m > 1 ? Math.max(m, Math.round(v / m) * m) : Math.round(v));
  const [targetW, targetH, fits] = size ?? wantSize(W, H, o);
  const w = snap(targetW), h = snap(targetH);
  let actualW = w, actualH = h;
  const scaleToFit = fits && o.fit !== "stretch";
  if (scaleToFit) {
    const s = o.fit === "cover" ? Math.max(w / W, h / H) : Math.min(w / W, h / H);
    const round = o.fit === "contain" ? snap : (n: number) => Math.max(1, Math.round(n));
    actualW = round(W * s); actualH = round(H * s);
  }
  // Fit can crop or pad the destination without scaling up on both axes.
  // Judge the image pixels after calculating fit and rounding, not the box.
  if (o.noDown && (actualW < W || actualH < H)) return draw(img);
  if (o.noUp && (actualW > W || actualH > H)) {
    // Exact padding can reserve the requested box without enlarging the
    // picture. Keep the source pixels as-is when they fit within that box.
    if (!scaleToFit || (o.fit !== "pad" && o.fit !== "pad-alpha") || W > w || H > h) return draw(img);
    actualW = W; actualH = H;
  }
  const shrink = actualW < W && actualH < H;
  const finish = (c: Cv) => (o.sharp && shrink ? convolve(c, [0, -1, 0, -1, 5, -1, 0, -1, 0], 0.25) : c);
  const resized = resizeWith(img, actualW, actualH, method);
  if (!scaleToFit || o.fit === "contain") return finish(resized);
  const c = canvas(w, h), g = ctx(c);
  if (o.fit === "pad") { g.fillStyle = String(o.padc); g.fillRect(0, 0, w, h); }
  g.drawImage(resized, Math.round((w - resized.width) / 2), Math.round((h - resized.height) / 2));
  return finish(c);
}

const RATIOS: [string, string][] = [["free", "Free (use the numbers)"], ["1:1", "Square 1:1"], ["4:5", "Portrait 4:5"], ["3:4", "3:4"], ["2:3", "2:3"], ["9:16", "Story 9:16"], ["16:9", "Wide 16:9"], ["4:3", "4:3"], ["3:2", "3:2"], ["21:9", "Ultrawide 21:9"]];

// Every frame that fits in a third of the device's memory budget (300 at least),
// and how many the file has, so a cut is said, not silent.
async function grabFrames(file: File): Promise<{ frames: ImageBitmap[]; delays: number[]; total: number }> {
  const Dec = (globalThis as unknown as { ImageDecoder?: new (o: object) => { tracks: { ready: Promise<void>; selectedTrack: { frameCount: number } }; decode(o: object): Promise<{ image: VideoFrame }>; close(): void } }).ImageDecoder;
  if (!Dec) throw new Error(km("This browser can't split animations yet (needs ImageDecoder: Chrome, Edge or Opera)."));
  const dec = new Dec({ data: file.stream(), type: file.type || "image/gif" });
  await dec.tracks.ready;
  const total = dec.tracks.selectedTrack.frameCount, frames: ImageBitmap[] = [], delays: number[] = [];
  let n = total;
  for (let i = 0; i < n; i++) {
    const { image } = await dec.decode({ frameIndex: i });
    const bmp = await createImageBitmap(image);
    if (i === 0) n = Math.min(total, Math.max(300, Math.floor(memoryBudget() / 3 / Math.max(1, bmp.width * bmp.height * 4))));
    frames.push(bmp); delays.push((image.duration ?? 100000) / 1000); image.close();
  }
  dec.close();
  return { frames, delays, total };
}

// A passport photo at the size and DPI asked, alone or repeated on a print sheet.
// What the head-size check found for one photo.
type HeadReport = { src: Src; zoom: number; up: number; head: Head | null; before: number | null; after: number | null; fixed: boolean; ok: boolean; why: string };
// The person's mask from the on-device model (MODNet), as the head's top and chin. The model downloads once.
async function headReport(img: Src, o: Vals, rule: ReturnType<typeof ruleFor>, box: ReturnType<typeof passportBox>, progress: (p: number) => void, signal?: AbortSignal): Promise<HeadReport> {
  const zoom0 = +o.zoom || 1, up0 = +o.up || 0, none = { src: img, zoom: zoom0, up: up0, before: null, after: null, fixed: false };
  const [mw, mh] = matteSize("modnet", img.width, img.height);
  const m = await aiMatte("modnet", pixels(resample(img, mw, mh)).data, mw, mh, (x) => progress(x.phase === "download" ? (0.5 * x.done) / x.total : 0.5 + 0.4 * (x.done / x.total)), signal);
  const head = headOf(m, mw, mh);
  if (!head) return { ...none, head: null, ok: false, why: km("No head was found in this picture, so its size could not be checked.") };
  const at = headInPhoto(head, box.pw, box.ph, img.width, img.height, zoom0, up0 / 100), c0 = checkHead(rule, at.top, at.chin);
  let zoom = zoom0, up = up0, shown = at, fixed = false, src: Src = img;
  if (o.headFit && !c0.ok) {
    const f = fitHead(rule, head, box.pw, box.ph, img.width, img.height);
    zoom = f.zoom; up = f.up * 100; shown = headInPhoto(head, box.pw, box.ph, img.width, img.height, zoom, f.up); fixed = true;
  }
  // The background: everything but the person painted in the chosen colour.
  if (o.headBg) {
    const mc = canvas(mw, mh), md = new ImageData(mw, mh);
    for (let j = 0; j < m.length; j++) { md.data[j * 4] = md.data[j * 4 + 1] = md.data[j * 4 + 2] = 255; md.data[j * 4 + 3] = m[j]; }
    put(mc, md);
    const W = img.width, H = img.height, cut = draw(img), px = pixels(cut), a = pixels(draw(mc, W, H)).data;
    for (let j = 0; j < W * H; j++) px.data[j * 4 + 3] = (px.data[j * 4 + 3] * a[j * 4 + 3]) / 255;
    const under = canvas(W, H), g = ctx(under);
    g.fillStyle = String(o.bg); g.fillRect(0, 0, W, H); g.drawImage(put(cut, px), 0, 0);
    src = under;
  }
  const c1 = checkHead(rule, shown.top, shown.chin);
  const why = c1.ok ? "" : !c1.inside ? km("The head is cut off by the photo's edge. Use less zoom or move the photo.") : c1.high ? km("The head is too big for this size. Zoom out.") : km("The head is too small for this size. Zoom in.");
  return { src, zoom, up, head, before: c0.share, after: c1.share, fixed, ok: c1.ok, why };
}
const pct = (v: number) => `${Math.round(v * 100)}%`;
// A clear pass or fail for each photo, with the rule it was held to.
function withHeadReport(r: Out, files: File[], seen: Map<File, HeadReport>, rule: ReturnType<typeof ruleFor>): Out {
  if (typeof r !== "object" || "error" in r) return r;
  const range = `${pct(rule.min)}–${pct(rule.max)}`, line = (h: HeadReport) => (h.head ? `${h.ok ? km("Pass") : km("Fail")}: ${km("head {n} of the photo, rule {range}", { n: pct(h.after ?? 0), range })}${h.fixed ? ` · ${km("fitted from {n}", { n: pct(h.before ?? 0) })}` : ""}` : km("Fail: no head found"));
  if (files.length === 1 && "image" in r) {
    const h = seen.get(files[0]);
    if (!h) return r;
    return { parts: [{ ...r, note: `${r.note ?? ""} · ${line(h)}` }, { stats: [
      [km("Head size check"), h.ok ? km("Pass") : km("Fail")],
      [km("Head, chin to crown"), h.head ? `${pct(h.after ?? 0)} ${km("of the photo's height")}${h.fixed ? ` (${km("was {n} before fitting", { n: pct(h.before ?? 0) })})` : ""}` : "—"],
      [km("Allowed"), `${range} · ${rule.who}`],
      ...(h.why ? [[km("What to do"), h.why] as [string, string]] : []),
      ...(h.head ? [[km("How it was measured"), h.head.method === "neck" ? km("Crown from the person's outline; chin from where the neck narrows. An estimate: check it against the photo.") : km("Crown from the person's outline; chin estimated from the head's width (no neck showed). An estimate: check it against the photo.")] as [string, string]] : []),
    ] }] };
  }
  if (!("files" in r)) return r;
  let pass = 0;
  for (const x of r.files) { const h = x.original instanceof File ? seen.get(x.original) : undefined; if (h) { x.detail = line(h); if (h.ok) pass++; } }
  return { ...r, note: `${r.note ?? ""} · ${km("Head size: {pass} of {n} pass ({range}, {who})", { pass, n: r.files.length, range, who: rule.who })}` };
}
// The photo's size in mm and in pixels at the chosen DPI.
const passportBox = (o: Vals) => {
    const t = String(o.size), inch = /in|"/i.test(t), [mw, mh] = t.replace(/in(ch(es)?)?|"|mm/gi, "").split(/[x×*]/i).map((v) => Math.min(500, Math.max(5, (+v || 35) * (inch ? 25.4 : 1))));
    const dpi = Math.min(1200, Math.max(100, num(o.dpi, 300))), pw = Math.round((mw / 25.4) * dpi), ph = Math.round((mh / 25.4) * dpi);
    return { mw, mh, dpi, pw, ph };
};
const passportFn = (img: Src, o: Vals): Cv => {
    const { mw, mh, dpi, pw, ph } = passportBox(o);
    const photo = canvas(pw, ph), g = ctx(photo); g.fillStyle = String(o.bg); g.fillRect(0, 0, pw, ph);
    const s = Math.max(pw / img.width, ph / img.height) * +o.zoom, w = img.width * s, h = img.height * s;
    g.drawImage(resample(img, w, h), (pw - w) / 2, (ph - h) / 2 - (+o.up / 100) * ph);
    if (o.sheet === "single") return photo;
    const mm = (v: number) => Math.round((v / 25.4) * dpi);
    const [SW, SH] = o.sheet === "4x6" ? [6 * dpi, 4 * dpi] : o.sheet === "5x7" ? [7 * dpi, 5 * dpi] : o.sheet === "letter" ? [Math.round(8.5 * dpi), 11 * dpi] : [mm(210), mm(297)];
    const sheet = canvas(SW, SH), sg = ctx(sheet); sg.fillStyle = "#fff"; sg.fillRect(0, 0, SW, SH);
    const gap = mm(2.5), cols = Math.floor((SW - gap) / (pw + gap)), rows = Math.floor((SH - gap) / (ph + gap)), ox = (SW - cols * (pw + gap) + gap) / 2, oy = (SH - rows * (ph + gap) + gap) / 2;
    if (!cols || !rows) throw new Error(km("A {w}×{h} mm photo doesn't fit on that sheet. Pick a bigger sheet or One photo.", { w: mw, h: mh }));
    const want = num(o.copies, 0) > 0 ? Math.min(num(o.copies, 0), cols * rows) : cols * rows;
    for (let k = 0; k < want; k++) { const r = Math.floor(k / cols), cc = k % cols, x = ox + cc * (pw + gap), y = oy + r * (ph + gap); sg.drawImage(photo, x, y); if (o.border) { sg.strokeStyle = "#bbb"; sg.lineWidth = Math.max(1, dpi / 150); sg.strokeRect(x, y, pw, ph); } }
    return sheet;
};

// Convert Images' shoot-out and Image Compressor's floor both hold a picture to an SSIM target (lib/similar.ts).
const SSIM_CHOICES: [string, string][] = [["0.99", "Near-perfect (SSIM 0.99)"], ["0.98", "Looks identical (SSIM 0.98)"], ["0.95", "Slight softening (SSIM 0.95)"]];
const shootOpts: Opt[] = [
  { ...tog("shoot", "Format shoot-out: save the smallest of AVIF, WebP, JPEG XL and JPG", false), help: "Each picture is saved in every one of them at the same look, the sizes are shown side by side, and the smallest is kept. Takes the place of “Convert to”. A format this browser can't read back to measure sits out." },
  { ...nm("shootCap","Maximum file size (0 = no limit)",0,0,1000000,1,"KiB"), when:{key:"shoot",is:[true]} },
  { ...sel("shootSsim", "Same look means", SSIM_CHOICES, "0.98"), when: { key: "shoot", is: [true] }, help: "Each format is turned down until its difference from the original (SSIM, on brightness) is just under this." },
];
const looksOpts: Opt[] = [
  { ...tog("looks", "Looks-identical floor: the smallest file that still looks the same", false), help: "Finds, for each picture, the lowest quality whose difference from the original stays below what the eye sees. Takes the place of the quality setting. JPG, WebP, AVIF and JPEG XL only; PNG is lossless already." },
  { ...sel("looksSsim", "Looks the same means", SSIM_CHOICES, "0.98"), when: { key: "looks", is: [true] }, help: "SSIM compares structure on brightness; 1 is identical. 0.98 is hard to tell apart side by side." },
];

export const IMAGE_TOOLS: KitTool[] = [
  // ---- Convert
  im({ slug: "image-converter", name: "Convert Images", desc: "Any picture or PDF to JPG, PNG, WebP, AVIF, JPEG XL, GIF, BMP, TIFF, ICO, PDF, SVG, ICNS, TGA, QOI, PPM and more, from HEIC, SVG and the rest too, in bulk, with a size cap", featured: true, noFmt: true, accept: CONV_ACCEPT, keywords: "image converter jpg png webp pdf heic svg icns tga qoi ppm convert picture format", opts: [fromOpt, { ...sel("to", "Convert to", IMAGE_FORMAT_IDS.map((f) => [f, IMAGE_FORMATS[f].label] as [string, string]), "png"), check: fmtCheck } as Opt, ...shootOpts, ...encControls("to"), ...pdfOutOpts, ...vectorInOpts, ...convOpts("when"), keepExifOpt], fn: (img, o) => convDraw(img, o, String(o.to)) }),
  // ---- Resize, compress, crop
  im({ slug: "image-resizer", name: "Image Resizer", desc: "Resize by percent, width, height, exact size, a common size or print size in cm or inches; several sizes at once for srcset and @2x; Lanczos or pixel-art resampling", featured: true, keywords: "srcset retina 2x print cm inches dpi lanczos pixel art", opts: [...sizeOpts, keepExifOpt], fn: (img, o) => resizeTo(img, o) }),
  im({ slug: "image-compressor", name: "Image Compressor", desc: "Smaller JPG, WebP and PNG files; MozJPEG for the best JPGs", featured: true, noFmt: true, opts: [sel("fmt", "Save as", [["jpeg", "JPG (MozJPEG)"], ["webp", "WebP"], ["avif", "AVIF (smallest)"], ["jxl", "JPEG XL"], ["same", "Same as original"], ["png", "PNG (fewer colours, oxipng)"], ["tiff", IMAGE_FORMATS.tiff.label]]), ...encControls("fmt").filter((x) => x.key !== "e_meta").map((x) => (x.key === "q" ? { ...x, default: 0.75 } as Opt : x.key === "e_colors" ? { ...x, default: "256" } as Opt : x)), ...looksOpts, nm("maxw", "Shrink if wider than (0 = keep)", 0, 0, 20000, 1, "px"), { ...tog("keepSmaller", "Keep the original when it's already smaller", true), when: { key: "keepExif", is: [true] }, help: "A well-compressed file can come out bigger; then the original is kept as it was." }, keepExifOpt], fn: (img, o) => (+o.maxw && img.width > +o.maxw ? resample(img, +o.maxw, (img.height * +o.maxw) / img.width) : draw(img)) }),
  raw({ slug: "compress-image-to-kb", name: "Compress Image to a Size (KB)", desc: "Hit an exact file size or a range (20–50 KB for exam forms): JPG, WebP, AVIF, JPEG XL or PNG, exact pixel size if a form asks, and a tick for each file that lands in range", featured: true, input: "files", accept: ACCEPT, pdfTool: "exam-photo-resizer", keywords: "20kb 50kb 100kb target size exam form range", opts: [
    nm("kb", "Target size (at most)", 50, 2, 20000, 1, "KB"),
    { ...nm("minkb", "At least (0 = no minimum)", 0, 0, 20000, 1, "KB"), help: "Exam and job forms often want a range, like 20 to 50 KB." },
    sel("fmt", "Format", [["jpeg", "JPG"], ["webp", "WebP"], ["avif", "AVIF"], ["jxl", "JPEG XL"], ["png", "PNG (fewer colours, then fewer pixels)"]]),
    { ...nm("maxw", "Max width first (0 = keep)", 0, 0, 20000, 1, "px"), group: "Pixel size" },
    { ...nm("exw", "Exact width (0 = off)", 0, 0, 20000, 1, "px"), group: "Pixel size", help: "With both exact width and height, the photo is cropped to fill them, from the centre." },
    { ...nm("exh", "Exact height (0 = off)", 0, 0, 20000, 1, "px"), group: "Pixel size" },
    ...encControls("fmt").filter((x) => !["q", "e_kb", "e_lossless", "e_colors", "e_tiffz"].includes(x.key)),
  ], run: async ({ files, o, progress, signal, onFile }) => {
    if (!files.length) return { error: km("Add an image.") };
    const max = +o.kb * 1024, min = Math.min(num(o.minkb, 0) * 1024, max), f0 = o.fmt as Fmt;
    if (num(o.minkb, 0) > +o.kb) return { error: km("\"At least\" ({min} KB) is more than the target ({kb} KB).", { min: String(o.minkb), kb: String(o.kb) }) };
    const out: { name: string; blob: Blob; original: Blob }[] = [], notes: string[] = [], failed: Failure[] = [];
    let hit = 0;
    for (let i = 0; i < files.length; i++) {
      const f = files[i];
      if (signal?.aborted) break;
      onFile?.(f, { state: "working" });
      try {
        const img = await decode(f), ew = num(o.exw, 0), eh = num(o.exh, 0);
        let c: Cv;
        if (ew && eh) { const s = Math.max(ew / img.width, eh / img.height), big = resample(img, img.width * s, img.height * s); c = canvas(ew, eh); ctx(c).drawImage(big, Math.round((ew - big.width) / 2), Math.round((eh - big.height) / 2)); }
        else if (ew || eh) c = resample(img, ew || (img.width * eh) / img.height, eh || (img.height * ew) / img.width);
        else c = +o.maxw && img.width > +o.maxw ? resample(img, +o.maxw, (img.height * +o.maxw) / img.width) : draw(img);
        const x = encFrom(o, f);
        const exact = Boolean(ew || eh), maxWidth = num(o.maxw, 0);
        let r = await encodeUnder(c, f0, max, x, exact), grew = 0;
        // Under the minimum: best quality and full colour detail first, then more pixels (never past the exact size asked for).
        if (min && r.blob.size < min && f0 !== "png") { const b = await encode(c, f0, 1, true, { ...x, subsample: "444" }); if (b.size <= max && b.size > r.blob.size) r = { blob: b, quality: 1, scale: 1 }; }
        if (min && r.blob.size < min && f0 === "png" && r.colors) { const b = await encode(c, "png", 1, true, { ...x, colors: undefined }); if (b.size <= max) r = { blob: b, quality: 1, scale: 1, colors: 0 }; }
        if (min && r.blob.size < min && !exact) {
          for (let k = 0; k < 4 && r.blob.size < min; k++) {
            const preferred = Math.min(3, Math.sqrt(min / r.blob.size) * 1.08) * (grew || 1);
            const s = maxWidth ? Math.min(preferred, maxWidth / c.width) : preferred;
            if (s <= (grew || 1)) break;
            const big = resample(c, c.width * s, c.height * s), t = await encodeUnder(big, f0, max, x);
            if (t.blob.size > r.blob.size) { r = t; grew = s; } else break;
          }
        }
        const ok = r.blob.size <= max && r.blob.size >= min;
        if (ok) hit++;
        out.push({ name: rename(f.name, extOf(f0)), blob: r.blob, original: f });
        const how = [f0 === "png" ? (r.colors ? km("{n|one:# colour|other:# colours}", { n: r.colors }) : km("all colours")) : km("quality {n}", { n: Math.round(r.quality * 100) }), r.scale < 1 ? km("scaled to {n}%", { n: Math.round(r.scale * 100) }) : "", grew ? km("enlarged {k}× to reach the minimum", { k: fmt(grew, 2) }) : ""].filter(Boolean).join(", ");
        const verdict = ok ? (min ? km("✓ within {min}–{max}", { min: bytes(min), max: bytes(max) }) : km("✓ under {max}", { max: bytes(max) }))
          : r.blob.size > max ? (exact ? km("✗ exceeds {max} at the requested dimensions. Allow a smaller image or raise the size limit.", { max: bytes(max) }) : km("✗ couldn't get under {max}: this is the smallest it goes; try a lower max width", { max: bytes(max) }))
          : km("✗ under the minimum: the picture has too little detail; try a larger exact size or PNG");
        const factor = (grew || 1) * r.scale;
        notes.push(`${f.name}: ${Math.max(1, Math.round(c.width * factor))}×${Math.max(1, Math.round(c.height * factor))} · ${bytes(r.blob.size)} ${verdict} (${how})`);
        onFile?.(f, { state: "done", outputs: 1 });
      } catch (e) {
        if (files.length === 1) throw e;
        failed.push({ name: f.name, original: f, error: why(e, km("couldn't be opened as a picture")) });
        onFile?.(f, { state: "failed", error: failed[failed.length - 1].error });
      }
      progress((i + 1) / files.length);
    }
    if (!out.length) return { error: failed[0]?.error ?? km("Nothing was made."), failed };
    const head = files.length > 1 ? `${km("{hit} of {n} in range", { hit, n: out.length })} · ` : "";
    return out.length === 1 && files.length === 1 ? { image: out[0].blob, name: out[0].name, note: notes[0] } : { files: out, zip: "compressed.zip", note: head + notes.join(" · "), failed };
  } }),
  im({ slug: "crop-image", name: "Crop Image", desc: "Crop by dragging a box on the photo, or to a shape (1:1, 4:5, 9:16 and more) from any side, with exact numbers", box: { x: "x", y: "y", w: "w", h: "h", ratio: "ratio", anchor: "anchor" }, opts: [own(sel("ratio", "Aspect", RATIOS, "1:1"), { kind: "text", placeholder: "W:H, like 7:5", default: "7:5" }), { ...sel("anchor", "Keep", POS), help: "Where the shape sits inside the area when the area is wider or taller than it. With Free, the area is the crop." } as Opt, { ...rg("x", "Area left", 0, 0, 100, 0.1, "%"), group: "Area" } as Opt, { ...rg("y", "Area top", 0, 0, 100, 0.1, "%"), group: "Area" } as Opt, { ...rg("w", "Area width", 100, 1, 100, 0.1, "%"), group: "Area" } as Opt, { ...rg("h", "Area height", 100, 1, 100, 0.1, "%"), group: "Area" } as Opt,
    { ...sel("mask", "Shape", [["none", "Rectangle"], ["round", "Rounded corners"], ["ellipse", "Circle or oval"]]), group: "Shape", help: "Outside the shape is see-through in PNG, WebP and AVIF." } as Opt,
    { ...rg("rad", "Corner radius", 10, 1, 50, 0.5, "%"), group: "Shape", when: { key: "mask", is: ["round"] } } as Opt,
    { ...col("mbg", "Outside the shape in JPG and BMP", "#ffffff"), group: "Shape", when: { key: "mask", is: ["round", "ellipse"] }, help: "JPG and BMP can't be see-through." } as Opt,
  ], fn: (img, o, f) => {
    const { x, y, w, h } = cropRect(img.width, img.height, o);
    const c = canvas(w, h), g = ctx(c);
    if (o.mask === "round" || o.mask === "ellipse") {
      if (!IMAGE_FORMATS[outFmt(o, f, undefined) as ImageFormatId]?.alpha) { g.fillStyle = String(o.mbg || "#ffffff"); g.fillRect(0, 0, w, h); }
      g.save();
      if (o.mask === "ellipse") { g.beginPath(); g.ellipse(w / 2, h / 2, w / 2, h / 2, 0, 0, Math.PI * 2); } else roundRect(g, 0, 0, w, h, (Math.min(w, h) * num(o.rad, 10)) / 100);
      g.clip();
    }
    g.drawImage(img, x, y, w, h, 0, 0, c.width, c.height);
    if (o.mask === "round" || o.mask === "ellipse") g.restore();
    return c;
  } }),
  losslessTurn(im({ slug: "rotate-image", name: "Rotate Image", desc: "Rotate by 90°, 180° or any angle, straighten a tilted photo (corners cropped away), and flip in the same step", keywords: "straighten tilt flip mirror", opts: [
    sel("a", "Angle", [["90", "90° right"], ["-90", "90° left"], ["180", "180°"], ["0", "Don't rotate (flip only)"], ["custom", "Custom"]]),
    { ...rg("deg", "Degrees", 15, -180, 180, 0.1, "°"), when: { key: "a", is: ["custom"] }, help: "Plus turns clockwise. For a tilted horizon, small angles like 1.5° do it." },
    { ...sel("edge", "Corners", [["clear", "Leave see-through"], ["crop", "Crop them away (straighten)"], ["fill", "Fill with a colour"]]), when: { key: "a", is: ["custom"] } },
    { ...col("bg", "Corner colour", "#ffffff"), when: { key: "edge", is: ["fill"] } },
    sel("flip", "Flip too", [["none", "No"], ["h", "Left to right (mirror)"], ["v", "Top to bottom"]]),
    { ...tog("lossless", "JPEG: turn without re-saving"), when: { key: "a", is: ["90", "-90", "180", "0"] }, help: "Only the photo's orientation flag changes: no quality lost, same file size, everything else kept. Phones, browsers and photo apps show it turned; a few old programs ignore the flag. Other formats are redrawn as usual." },
  ], fn: (img, o) => {
    const deg = o.a === "custom" ? num(o.deg, 0) : num(o.a, 0), r = (deg * Math.PI) / 180, cs = Math.abs(Math.cos(r)), sn = Math.abs(Math.sin(r));
    // Older saved settings had a "fill corners" switch.
    const edge = o.a !== "custom" ? "clear" : o.fill && o.edge !== "crop" ? "fill" : String(o.edge ?? "clear");
    let W = img.width * cs + img.height * sn, H = img.width * sn + img.height * cs;
    if (edge === "crop" && deg % 90) [W, H] = inscribed(img.width, img.height, r);
    const c = canvas(W, H), g = ctx(c);
    if (edge === "fill") { g.fillStyle = String(o.bg); g.fillRect(0, 0, c.width, c.height); }
    g.imageSmoothingQuality = "high";
    g.translate(c.width / 2, c.height / 2);
    if (o.flip === "h") g.scale(-1, 1); else if (o.flip === "v") g.scale(1, -1);
    g.rotate(r); // drawn rotated, then flipped
    g.drawImage(img, -img.width / 2, -img.height / 2);
    return c;
  } })),
  im({ slug: "flip-image", name: "Flip Image", desc: "Mirror an image horizontally or vertically", opts: [sel("dir", "Flip", [["h", "Horizontal (mirror)"], ["v", "Vertical"], ["both", "Both"]])], fn: (img, o) => { const c = canvas(img.width, img.height), g = ctx(c); g.translate(o.dir !== "v" ? c.width : 0, o.dir !== "h" ? c.height : 0); g.scale(o.dir !== "v" ? -1 : 1, o.dir !== "h" ? -1 : 1); g.drawImage(img, 0, 0); return c; } }),
  im({ slug: "image-upscaler", name: "Image Enlarger", desc: "Make small images bigger: by 2×–16× or to an exact width, with Lanczos, bicubic or pixel-art scaling and light sharpening", keywords: "upscale enlarge", opts: [
    sel("by", "Enlarge", [["scale", "By a factor"], ["width", "To a width"], ["height", "To a height"]]),
    { ...own(sel("s", "Scale", [["2", "2×"], ["3", "3×"], ["4", "4×"]]), { kind: "number", min: 1.1, max: 16, step: "any", default: "1.5" }), when: { key: "by", is: ["scale"] } },
    { ...nm("tw", "Width", 2400, 2, 20000, 1, "px"), when: { key: "by", is: ["width"] } }, { ...nm("th", "Height", 2400, 2, 20000, 1, "px"), when: { key: "by", is: ["height"] } },
    { ...sel("method", "Scaling", [["smooth", "Smooth (as before)"], ["lanczos", "Lanczos (sharpest)"], ["bicubic", "Bicubic (soft, no halos)"], ["nearest", "Nearest pixel (pixel art, stays blocky)"]]) },
    rg("sharp", "Sharpen", 0.35, 0, 1, 0.05),
  ], fn: (img, o) => {
    const k = o.by === "width" ? num(o.tw, 2400) / img.width : o.by === "height" ? num(o.th, 2400) / img.height : +o.s;
    if (!(k > 0)) throw new Error(km("Choose how much bigger."));
    const W = Math.round(img.width * k), H = Math.round(img.height * k);
    let c: Cv;
    if (!o.method || o.method === "smooth") { c = draw(img); for (let s = 1; s < k; s *= 2) c = draw(c, Math.min(W, c.width * 2), Math.min(H, c.height * 2)); if (c.width !== W || c.height !== H) c = draw(c, W, H); }
    else c = resizeWith(img, W, H, o.method as Method);
    return +o.sharp && o.method !== "nearest" ? convolve(c, [0, -1, 0, -1, 5, -1, 0, -1, 0], +o.sharp) : c;
  } }),
  // Real-ESRGAN on this device (lib/ai-engine.ts): invents believable detail where Image Enlarger only smooths.
  im({ slug: "ai-image-upscaler", name: "AI Image Upscaler", desc: "Enlarge photos 2×–16× with an AI model (Real-ESRGAN) that redraws sharp detail, on your device: a 5 MB model downloads once, then it works offline", keywords: "ai upscale enhance super resolution real-esrgan sharpen low resolution", live: false, actionLabel: "Upscale with AI", opts: [
    sel("by", "Enlarge", [["scale", "By a factor"], ["width", "To a width"], ["height", "To a height"]]),
    { ...own(sel("s", "Scale", [["2", "2×"], ["3", "3×"], ["4", "4×"], ["8", "8× (two AI passes, slow)"]]), { kind: "number", min: 1.1, max: 16, step: "any", default: "6" }), when: { key: "by", is: ["scale"] }, help: "Up to 4× is one pass of the model; more is two (16 times the work)." },
    { ...nm("tw", "Width", 2400, 2, 20000, 1, "px"), when: { key: "by", is: ["width"] } }, { ...nm("th", "Height", 2400, 2, 20000, 1, "px"), when: { key: "by", is: ["height"] } },
    { ...rg("mix", "AI strength", 100, 0, 100, 5, "%"), help: "Below 100% blends in a plain Lanczos enlargement, for a less retouched look." },
  ], fn: async (img, o, _f, _i, c) => {
    const k = o.by === "width" ? num(o.tw, 2400) / img.width : o.by === "height" ? num(o.th, 2400) / img.height : num(o.s, 4);
    if (!(k > 1)) throw new Error(km("That's not bigger than the picture ({w} × {h} px): the AI only enlarges. Image Resizer makes pictures smaller.", { w: img.width, h: img.height }));
    if (k > 16) throw new Error(km("16× is the most. Choose a smaller size."));
    const passes = k > 4 ? 2 : 1, W = Math.round(img.width * k), H = Math.round(img.height * k);
    const mp = (img.width * img.height * 16 ** passes) / 1e6;
    if (mp > 120) throw new Error(passes > 1 ? km("Too big for the AI: its second pass would make {n} megapixels. Choose a smaller size, or use Image Enlarger for very large pictures.", { n: Math.round(mp) }) : km("Too big for the AI: its pass would make {n} megapixels. Choose a smaller size, or use Image Enlarger for very large pictures.", { n: Math.round(mp) }));
    const work = [tilesFor(img.width, img.height), passes > 1 ? tilesFor(img.width * 4, img.height * 4) : 0], all = work[0] + work[1];
    let cv: Cv = draw(img);
    for (let p = 0; p < passes; p++) {
      const d = pixels(cv);
      const before = p ? work[0] : 0;
      const out = await aiUpscale4(d.data, cv.width, cv.height, (x) => c.progress(x.phase === "download" ? (0.15 * x.done) / x.total : 0.15 + (0.85 * (before + x.done)) / all), c.signal);
      const n = canvas(cv.width * 4, cv.height * 4);
      cv = put(n, new ImageData(out as Uint8ClampedArray<ArrayBuffer>, n.width, n.height));
    }
    if (cv.width !== W || cv.height !== H) cv = resizeWith(cv, W, H, "lanczos");
    const mix = num(o.mix, 100) / 100;
    if (mix < 1) { const plain = resizeWith(img, W, H, "lanczos"), g = ctx(plain); g.globalAlpha = mix; g.drawImage(cv, 0, 0); cv = plain; }
    return cv;
  } }),
  im({ slug: "square-image", name: "Make Image Square", desc: "Fit any photo in a square without cropping: colour or blurred background", keywords: "instagram no crop", opts: [sel("bg", "Background", [["blur", "Blurred photo"], ["color", "Colour"], ["transparent", "Transparent"]]), { ...col("c", "Colour", "#ffffff"), when: { key: "bg", is: ["color"] } }, rg("pad", "Padding", 0, 0, 30, 1, "%"), nm("size", "Size (0 = keep)", 0, 0, 8000, 1, "px")], fn: (img, o) => {
    const S = +o.size || Math.max(img.width, img.height), c = canvas(S, S), g = ctx(c);
    if (o.bg === "color") { g.fillStyle = String(o.c); g.fillRect(0, 0, S, S); }
    if (o.bg === "blur") { const sm = resample(img, 64, 64), p = pixels(sm); boxBlur(p.data, 64, 64, 4); put(sm, p); g.imageSmoothingQuality = "high"; g.drawImage(sm, 0, 0, S, S); g.fillStyle = "rgb(0 0 0 / .08)"; g.fillRect(0, 0, S, S); }
    const inner = S * (1 - (2 * +o.pad) / 100), s = Math.min(inner / img.width, inner / img.height), w = img.width * s, h = img.height * s;
    g.drawImage(resample(img, w, h), (S - w) / 2, (S - h) / 2); return c;
  } }),
  im({ slug: "add-padding-to-image", name: "Add Padding / Extend Canvas", desc: "Add space around an image, on every side or just one, in pixels or percent, filled with a colour, see-through, a blurred copy or the stretched edges", opts: [
    nm("t", "Top", 40, 0, 4000, 1), nm("r", "Right", 40, 0, 4000, 1), nm("b", "Bottom", 40, 0, 4000, 1), nm("l", "Left", 40, 0, 4000, 1),
    { ...sel("unit", "In", [["px", "Pixels"], ["pct", "Percent of the picture's size"]]), help: "Percent: top and bottom of the height, left and right of the width." },
    tog("trans", "Transparent"), { ...sel("fill", "Fill", [["color", "Colour"], ["blur", "Blurred copy of the picture"], ["edge", "Stretch the edges"]]), when: { key: "trans", is: [false] } }, { ...col("c", "Colour", "#ffffff"), when: { key: "fill", is: ["color"] } },
  ], fn: (img, o) => {
    const k = (v: unknown, of: number) => (o.unit === "pct" ? (of * num(v, 0)) / 100 : num(v, 0));
    const T = Math.round(k(o.t, img.height)), R = Math.round(k(o.r, img.width)), B = Math.round(k(o.b, img.height)), Lf = Math.round(k(o.l, img.width));
    const c = canvas(img.width + Lf + R, img.height + T + B), g = ctx(c), W = c.width, H = c.height;
    if (!o.trans) {
      if (o.fill === "blur") { const s0 = resample(img, Math.max(1, img.width / 8), Math.max(1, img.height / 8)), sc = Math.max(W / img.width, H / img.height); g.save(); g.filter = `blur(${Math.max(W, H) / 60}px)`; g.drawImage(s0, (W - img.width * sc) / 2 - W * 0.05, (H - img.height * sc) / 2 - H * 0.05, img.width * sc * 1.1, img.height * sc * 1.1); g.restore(); }
      else if (o.fill === "edge") {
        // Each edge row or column of pixels stretched out to the canvas edge.
        const w0 = img.width, h0 = img.height;
        if (T) g.drawImage(img, 0, 0, w0, 1, Lf, 0, w0, T); if (B) g.drawImage(img, 0, h0 - 1, w0, 1, Lf, T + h0, w0, B);
        if (Lf) g.drawImage(img, 0, 0, 1, h0, 0, T, Lf, h0); if (R) g.drawImage(img, w0 - 1, 0, 1, h0, Lf + w0, T, R, h0);
        const corner = (sx: number, sy: number, dx: number, dy: number, dw: number, dh: number) => { if (dw && dh) g.drawImage(img, sx, sy, 1, 1, dx, dy, dw, dh); };
        corner(0, 0, 0, 0, Lf, T); corner(w0 - 1, 0, Lf + w0, 0, R, T); corner(0, h0 - 1, 0, T + h0, Lf, B); corner(w0 - 1, h0 - 1, Lf + w0, T + h0, R, B);
      } else { g.fillStyle = String(o.c); g.fillRect(0, 0, W, H); }
    }
    g.drawImage(img, Lf, T); return c;
  } }),
  im({ slug: "passport-photo-maker", name: "Passport Photo Maker", desc: "Crop to a country's passport or visa size at 300 or 600 DPI, lay out copies on a 4×6, 5×7, A4 or Letter sheet with cut lines, and keep the file under a size limit for online forms", pdfTool: "exam-photo-resizer", keywords: "visa id photo 35x45 2x2 oci canada schengen", noFmt: true, opts: [
    own(sel("size", "Photo size", [["35x45", "35×45 mm: India, UK, Schengen and EU, Australia, Japan, Korea, Russia and most"], ["51x51", "2×2 in (51×51 mm): US passport and visa, India OCI and visa"], ["33x48", "33×48 mm: China visa"], ["50x70", "50×70 mm: Canada passport"], ["35x50", "35×50 mm: Malaysia"], ["35x35", "35×35 mm"], ["40x50", "40×50 mm"]]), { kind: "text", placeholder: "W x H in mm, or 2x2in", default: "30x40" }),
    sel("sheet", "Output", [["single", "One photo"], ["4x6", "4×6 in print sheet"], ["5x7", "5×7 in print sheet"], ["a4", "A4 sheet"], ["letter", "US Letter sheet"]]),
    { ...nm("copies", "Copies on the sheet (0 = as many as fit)", 0, 0, 100, 1), when: { key: "sheet", is: ["4x6", "5x7", "a4", "letter"] } },
    rg("zoom", "Zoom", 1, 1, 2, 0.01), rg("up", "Move up", 0, -30, 30, 1, "%"), col("bg", "Background (if transparent)", "#ffffff"),
    { ...tog("headCheck", "Check the head size against this size's rule", false), help: "Finds the head with an AI model on your device (26 MB, downloads once, then works offline) and says Pass or Fail against the published head size for the chosen photo size. Nothing is uploaded." },
    { ...tog("headFit", "Fit the head automatically (zoom and move)", true), when: { key: "headCheck", is: [true] }, help: "Only when the head is outside the rule: zooms and moves the photo to put it in the middle of the allowed range." },
    { ...tog("headBg", "Replace the background with the colour above", false), when: { key: "headCheck", is: [true] }, help: "Everything but the person is painted in that colour, for forms that want a plain white background." },
    { ...tog("border", "Thin cut line", true), when: { key: "sheet", is: ["4x6", "5x7", "a4", "letter"] } },
    { ...own(sel("dpi", "Print quality", [["300", "300 DPI (photo labs, most forms)"], ["600", "600 DPI"], ["350", "350 DPI"]]), { kind: "number", min: 100, max: 1200, unit: "DPI", default: "400" }), group: "File" } as Opt,
    { ...sel("fmt", "Save as", [["jpeg", "JPG"], ["png", "PNG"]]), group: "File" },
    { ...nm("e_kb", "Largest file size (0 = no limit)", 0, 0, 20000, 1, "KB"), group: "File", when: { key: "fmt", is: ["jpeg"] }, help: "Online forms often cap the photo, like 240 KB or 50 KB." },
  ], fn: (img, o) => passportFn(img, o) }),
  // ---- Adjust and filter
  raw({ slug: "redact-image", name: "Redact Image", desc: "Black out, pixelate or blur faces, names and numbers in a photo or screenshot", featured: true, keywords: "censor hide blur face screenshot privacy blackout", input: "none", custom: "redact" }),
  raw({ slug: "image-editor", name: "Screenshot & Image Editor", desc: "Edit a screenshot like a Word document: retype the text already in it, move, copy, delete or replace any part, recolour buttons and backgrounds, and add text, pictures, arrows, shapes, highlights and blur", featured: true, keywords: "screenshot editor edit screenshot online change text in screenshot image editor picture editor annotate markup edit text in image replace text move object remove object recolor change colour arrow highlight blur", input: "none", custom: "imageeditor" }),
  raw({ slug: "photo-editor", name: "Photo Editor", desc: "Crop, straighten, adjust, filter, draw and add text to a photo, all in one place", featured: true, input: "none", custom: "photo" }),
  im({ slug: "adjust-image", name: "Adjust Brightness, Contrast and Colour", desc: "Exposure, contrast, shadows, highlights, saturation, warmth, tint, hue, gamma, vignette and auto levels", keywords: "brightness contrast saturation", opts: [rg("exp", "Exposure", 0, -100, 100), rg("b", "Brightness", 0, -100, 100), rg("c", "Contrast", 0, -100, 100), rg("s", "Saturation", 0, -100, 100), rg("vib", "Vibrance", 0, -100, 100), rg("temp", "Warmth", 0, -100, 100), rg("tint", "Tint", 0, -100, 100), rg("h", "Hue", 0, -180, 180, 1, "°"), rg("gamma", "Gamma", 1, 0.2, 3, 0.01), rg("sh", "Shadows", 0, -100, 100), rg("hl", "Highlights", 0, -100, 100), rg("vig", "Vignette", 0, 0, 100), { ...tog("auto", "Auto levels first"), help: "Stretches the tones to the full range (the darkest and brightest 0.5% aside): fixes flat or hazy photos." }, { ...sel("autoby", "Stretch", [["each", "Each colour on its own (also fixes a colour cast)"], ["all", "All colours together (keeps the colours)"]]), when: { key: "auto", is: [true] } }], fn: (img, o) => withPixels(img, (d, w, h) => { if (o.auto) tones(d, w, h, { sh: 0, hl: 0, auto: true, vig: 0, together: o.autoby === "all" }); adjust(d, { exp: +o.exp, b: +o.b, c: +o.c, s: +o.s, vib: +o.vib, temp: +o.temp, tint: +o.tint, h: +o.h, gamma: +o.gamma }); tones(d, w, h, { sh: num(o.sh, 0), hl: num(o.hl, 0), auto: false, vig: num(o.vig, 0) }); }) }),
  pre(im({ slug: "levels-image", name: "Levels", desc: "Set the black point, white point and midtones of a photo, for all colours or one channel, by hand or automatically", keywords: "levels black point white point midtones gamma histogram", opts: [
    sel("ch", "Channel", [["rgb", "All colours"], ["r", "Red"], ["g", "Green"], ["b", "Blue"]]),
    { ...tog("auto", "Find the black and white points for me"), help: "The darkest and brightest 0.5% of the picture become black and white." },
    { ...nm("ib", "Input black", 0, 0, 254), when: { key: "auto", is: [false] }, help: "Everything this dark or darker becomes the output black." },
    { ...nm("iw", "Input white", 255, 1, 255), when: { key: "auto", is: [false] }, help: "Everything this bright or brighter becomes the output white." },
    { ...rg("gamma", "Midtones", 1, 0.1, 5, 0.01), help: "Above 1 lightens the middle tones, below 1 darkens them." },
    nm("ob", "Output black", 0, 0, 255), nm("ow", "Output white", 255, 0, 255),
  ], fn: (img, o) => withPixels(img, (d) => {
    const chans = o.ch === "r" ? [0] : o.ch === "g" ? [1] : o.ch === "b" ? [2] : [0, 1, 2];
    let ib = num(o.ib, 0), iw = num(o.iw, 255);
    if (o.auto) {
      const hist = new Uint32Array(256);
      for (let i = 0; i < d.length; i += 4) for (const c of chans) hist[d[i + c]]++;
      const cut = (d.length / 4) * chans.length * 0.005;
      let acc = 0; ib = 0; while (ib < 254 && (acc += hist[ib]) <= cut) ib++;
      acc = 0; iw = 255; while (iw > ib + 1 && (acc += hist[iw]) <= cut) iw--;
    }
    const lut = levelsLut(ib, iw, num(o.gamma, 1), num(o.ob, 0), num(o.ow, 255));
    for (let i = 0; i < d.length; i += 4) for (const c of chans) d[i + c] = lut[d[i + c]];
  }) }), (o) => (!o.auto && num(o.ib, 0) >= num(o.iw, 255) ? km("Input black has to be darker than input white.") : null)),
  pre(im({ slug: "curves-image", name: "Curves", desc: "Tone curves for all colours and for red, green and blue, from presets or your own points", keywords: "curves tone curve s-curve contrast matte cross process rgb", opts: [
    { ...sel("preset", "Curve", CURVE_PRESETS.map(([k, l]) => [k, l] as [string, string])), help: "A preset, or your own points below. Red, green and blue curves are applied first, then this one." },
    { ...tx("pts", "Points (input,output)", "0,0 64,52 192,204 255,255"), when: { key: "preset", is: ["custom"] }, help: "Pairs from 0 to 255, like 0,0 128,150 255,255. The curve passes through each one smoothly." },
    { ...tx("pr", "Red curve", ""), group: "Channels", help: "Empty leaves red as the preset has it (most leave it alone)." },
    tx("pg", "Green curve", ""), tx("pb", "Blue curve", ""),
  ], fn: (img, o) => {
    const c = curveSet(o) as Exclude<ReturnType<typeof curveSet>, string>;
    return withPixels(img, (d) => {
      for (let i = 0; i < d.length; i += 4) { d[i] = c.m[c.r[d[i]]]; d[i + 1] = c.m[c.g[d[i + 1]]]; d[i + 2] = c.m[c.b[d[i + 2]]]; }
    });
  } }), (o) => { const c = curveSet(o); return typeof c === "string" ? c : null; }),
  im({ slug: "hsl-image", name: "HSL Colour Mixer", desc: "Change the hue, saturation and lightness of one colour range (reds, oranges, yellows, greens, aquas, blues, purples, magentas) and leave the rest", keywords: "hsl colour mixer selective color hue saturation luminance lightroom", opts: [
    { ...sel("c", "Colour", HSL_COLOURS.map(([k, l]) => [k, l] as [string, string])), help: "Each colour keeps its own settings: switch to set another. Greys and whites are never changed." },
    ...HSL_COLOURS.flatMap(([k, l]) => [
      { ...rg(`${k}_h`, `${l}: hue`, 0, -100, 100), when: { key: "c", is: [k] }, help: "Turns this colour towards its neighbours, up to 30° either way." } as Opt,
      { ...rg(`${k}_s`, `${l}: saturation`, 0, -100, 100), when: { key: "c", is: [k] } } as Opt,
      { ...rg(`${k}_l`, `${l}: lightness`, 0, -100, 100), when: { key: "c", is: [k] } } as Opt,
    ]),
  ], fn: (img, o) => withPixels(img, (d) => {
    // How much each hue (one per degree) moves, blending between neighbouring colour centres.
    const dh = new Float32Array(360), ds = new Float32Array(360), dl = new Float32Array(360);
    let any = false;
    for (let h = 0; h < 360; h++) {
      let i = HSL_COLOURS.length - 1;
      for (let k = 0; k < HSL_COLOURS.length; k++) if (HSL_COLOURS[k][2] <= h) i = k;
      const j = (i + 1) % HSL_COLOURS.length, a = HSL_COLOURS[i][2], b = HSL_COLOURS[j][2] + (j === 0 ? 360 : 0), w = 1 - (h - a) / (b - a);
      const v = (s: string) => w * num(o[`${HSL_COLOURS[i][0]}_${s}`], 0) / 100 + (1 - w) * num(o[`${HSL_COLOURS[j][0]}_${s}`], 0) / 100;
      dh[h] = v("h") * 30; ds[h] = v("s"); dl[h] = v("l");
      if (dh[h] || ds[h] || dl[h]) any = true;
    }
    if (!any) return;
    for (let i = 0; i < d.length; i += 4) {
      const r = d[i] / 255, g = d[i + 1] / 255, b = d[i + 2] / 255, mx = Math.max(r, g, b), mn = Math.min(r, g, b), L = (mx + mn) / 2, C = mx - mn;
      if (C < 1e-4) continue;
      const S = C / (1 - Math.abs(2 * L - 1));
      let H = mx === r ? ((g - b) / C) % 6 : mx === g ? (b - r) / C + 2 : (r - g) / C + 4; H *= 60; if (H < 0) H += 360;
      const k = Math.min(359, Math.floor(H)), sw = Math.min(1, S * 2);
      let h2 = (H + dh[k] + 360) % 360, s2 = ds[k] > 0 ? S + (1 - S) * ds[k] : S * (1 + ds[k]), l2 = L;
      if (dl[k]) l2 = dl[k] > 0 ? L + (1 - L) * dl[k] * 0.5 * sw : L * (1 + dl[k] * 0.5 * sw);
      s2 = Math.min(1, Math.max(0, s2)); h2 /= 60;
      const c2 = (1 - Math.abs(2 * l2 - 1)) * s2, x = c2 * (1 - Math.abs((h2 % 2) - 1)), m = l2 - c2 / 2;
      const [rr, gg, bb] = h2 < 1 ? [c2, x, 0] : h2 < 2 ? [x, c2, 0] : h2 < 3 ? [0, c2, x] : h2 < 4 ? [0, x, c2] : h2 < 5 ? [x, 0, c2] : [c2, 0, x];
      d[i] = (rr + m) * 255; d[i + 1] = (gg + m) * 255; d[i + 2] = (bb + m) * 255;
    }
  }) }),
  pre(im({ slug: "apply-lut", name: "Apply LUT (.cube)", desc: "Colour-grade photos with a .cube look-up table from Lightroom, Premiere, DaVinci Resolve or any LUT pack", keywords: "lut cube 3d lut colour grading film look preset", opts: [
    { ...ta("cube", "LUT (.cube)", "", 6), fromFile: ".cube,text/plain", placeholder: "Open a .cube file, or paste its text here", help: "3D and 1D LUTs, any size up to 256, with their DOMAIN_MIN/MAX or INPUT_RANGE." } as Opt,
    rg("amt", "Strength", 100, 0, 100, 1, "%"),
  ], fn: (img, o) => {
    const L = parseCube(String(o.cube)) as Cube, k = num(o.amt, 100) / 100;
    return withPixels(img, (d) => {
      const N = L.size, n1 = N - 1, D = L.data, lo = L.min, sp = L.max.map((x, c) => x - lo[c]);
      const at = (v: number, c: number) => { const t = ((v / 255 - lo[c]) / sp[c]) * n1; return t < 0 ? 0 : t > n1 ? n1 : t; };
      for (let i = 0; i < d.length; i += 4) {
        let r: number, g: number, b: number;
        if (L.d1) {
          const one = (c: number) => { const t = at(d[i + c], c), a = Math.floor(t), f = t - a, a2 = Math.min(n1, a + 1); return D[a * 3 + c] * (1 - f) + D[a2 * 3 + c] * f; };
          r = one(0); g = one(1); b = one(2);
        } else {
          const x = at(d[i], 0), y = at(d[i + 1], 1), z = at(d[i + 2], 2), x0 = Math.floor(x), y0 = Math.floor(y), z0 = Math.floor(z), x1 = Math.min(n1, x0 + 1), y1 = Math.min(n1, y0 + 1), z1 = Math.min(n1, z0 + 1), fx = x - x0, fy = y - y0, fz = z - z0;
          const idx = (a: number, b2: number, c: number) => ((c * N + b2) * N + a) * 3;
          const lerp3 = (ch: number) => {
            const c00 = D[idx(x0, y0, z0) + ch] * (1 - fx) + D[idx(x1, y0, z0) + ch] * fx, c10 = D[idx(x0, y1, z0) + ch] * (1 - fx) + D[idx(x1, y1, z0) + ch] * fx;
            const c01 = D[idx(x0, y0, z1) + ch] * (1 - fx) + D[idx(x1, y0, z1) + ch] * fx, c11 = D[idx(x0, y1, z1) + ch] * (1 - fx) + D[idx(x1, y1, z1) + ch] * fx;
            return (c00 * (1 - fy) + c10 * fy) * (1 - fz) + (c01 * (1 - fy) + c11 * fy) * fz;
          };
          r = lerp3(0); g = lerp3(1); b = lerp3(2);
        }
        d[i] = d[i] + (r * 255 - d[i]) * k; d[i + 1] = d[i + 1] + (g * 255 - d[i + 1]) * k; d[i + 2] = d[i + 2] + (b * 255 - d[i + 2]) * k;
      }
    });
  } }), (o) => { const L = parseCube(String(o.cube)); return typeof L === "string" ? L : null; }),
  im({ slug: "image-filters", name: "Photo Filters", desc: "One-tap looks: vintage, noir, golden hour, cyberpunk and more", featured: true, opts: [sel("f", "Filter", Object.keys(FILTERS).map((k) => [k, k[0].toUpperCase() + k.slice(1).replace("-", " ")] as [string, string]), "vintage"), rg("amt", "Strength", 1, 0, 1, 0.05)], fn: (img, o) => withPixels(img, (d) => { const orig = d.slice(); FILTERS[String(o.f)](d); const a = +o.amt; if (a < 1) for (let i = 0; i < d.length; i++) d[i] = orig[i] + (d[i] - orig[i]) * a; }) }),
  im({ slug: "grayscale-image", name: "Black and White Image", desc: "Convert photos to greyscale: natural, average, lightness or one colour channel", keywords: "grayscale greyscale black white", opts: [{ ...sel("how", "Method", [["lum", "Natural (how bright each colour looks)"], ["avg", "Average of red, green and blue"], ["light", "Lightness (brightest + darkest ÷ 2)"], ["r", "Red channel (dark skies, smooth skin)"], ["g", "Green channel"], ["b", "Blue channel (moody, grainy)"]]) }], fn: (img, o) => withPixels(img, (d) => {
    if (o.how === "lum" || !o.how) return FILTERS.grayscale(d);
    for (let i = 0; i < d.length; i += 4) { const r = d[i], g = d[i + 1], b = d[i + 2], v = o.how === "avg" ? (r + g + b) / 3 : o.how === "light" ? (Math.max(r, g, b) + Math.min(r, g, b)) / 2 : o.how === "r" ? r : o.how === "g" ? g : b; d[i] = d[i + 1] = d[i + 2] = v; }
  }) }),
  im({ slug: "sepia-image", name: "Sepia Filter", desc: "A warm, old-photo sepia tone, as strong as you like", opts: [rg("amt", "Strength", 1, 0, 1, 0.05)], fn: (img, o) => withPixels(img, (d) => { const orig = d.slice(); FILTERS.sepia(d); const a = num(o.amt, 1); if (a < 1) for (let i = 0; i < d.length; i++) d[i] = orig[i] + (d[i] - orig[i]) * a; }) }),
  im({ slug: "invert-image", name: "Invert Colors", desc: "Negative image: every colour flipped, or only light and dark (hues kept)", opts: [sel("how", "Invert", [["all", "Every colour (a negative)"], ["light", "Light and dark only (keeps hues, like a dark mode)"]])], fn: (img, o) => withPixels(img, (d) => { FILTERS.invert(d); if (o.how === "light") adjust(d, { h: 180 }); }) }),
  im({ slug: "blur-image", name: "Blur Image", desc: "Soft or motion blur over the whole image, a box you drag (faces, plates), or everything but it (background blur)", keywords: "blur background censor face", box: { x: "x", y: "y", w: "w", h: "h", when: { key: "where", is: ["area", "outside"] }, noun: "area" }, opts: [
    rg("r", "Radius", 6, 1, 60, 1, "px"), sel("kind", "Blur", [["smooth", "Smooth"], ["motion", "Motion (sideways)"], ["vmotion", "Motion (up and down)"]]),
    sel("where", "Where", [["all", "Whole picture"], ["area", "Only a box"], ["outside", "Everything but a box (background blur)"]]),
    { ...rg("x", "Box left", 30, 0, 100, 1, "%"), when: { key: "where", is: ["area", "outside"] } }, { ...rg("y", "Box top", 30, 0, 100, 1, "%"), when: { key: "where", is: ["area", "outside"] } },
    { ...rg("w", "Box width", 40, 1, 100, 1, "%"), when: { key: "where", is: ["area", "outside"] } }, { ...rg("h", "Box height", 40, 1, 100, 1, "%"), when: { key: "where", is: ["area", "outside"] } },
  ], fn: (img, o) => withPixels(img, (d, w, h) => {
    const orig = o.where === "area" || o.where === "outside" ? d.slice() : null;
    boxBlur(d, w, h, Math.round(+o.r / 2), o.kind === "motion" ? "h" : o.kind === "vmotion" ? "v" : "both");
    if (!orig) return;
    const r = cropRect(w, h, { ratio: "free", x: o.x, y: o.y, w: o.w, h: o.h }), x0 = Math.round(r.x), y0 = Math.round(r.y), x1 = Math.round(r.x + r.w), y1 = Math.round(r.y + r.h);
    // Put the sharp pixels back: outside the box for "only a box", inside it for "everything but".
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const inside = x >= x0 && x < x1 && y >= y0 && y < y1; if (inside === (o.where === "outside")) { const i = (y * w + x) * 4; d[i] = orig[i]; d[i + 1] = orig[i + 1]; d[i + 2] = orig[i + 2]; d[i + 3] = orig[i + 3]; } }
  }) }),
  im({ slug: "sharpen-image", name: "Sharpen Image", desc: "Crisp up soft photos: a quick sharpen, or an unsharp mask with radius and threshold", opts: [rg("amt", "Amount", 0.6, 0.1, 2, 0.05), sel("how", "Method", [["simple", "Quick (fine detail)"], ["unsharp", "Unsharp mask (like Photoshop)"]]), { ...rg("rad", "Radius", 2, 1, 20, 1, "px"), when: { key: "how", is: ["unsharp"] }, help: "Bigger brings out larger shapes; 1–3 for photos." }, { ...rg("thr", "Threshold", 3, 0, 50, 1), when: { key: "how", is: ["unsharp"] }, help: "Leaves smooth areas (skin, sky) alone where they differ less than this." }], fn: (img, o) => o.how === "unsharp" ? withPixels(img, (d, w, h) => unsharp(d, w, h, num(o.rad, 2), num(o.amt, 0.6), num(o.thr, 3))) : convolve(draw(img), [0, -1, 0, -1, 5, -1, 0, -1, 0], +o.amt) }),
  im({ slug: "pixelate-image", name: "Pixelate Image", desc: "Mosaic effect, whole image or a box you drag over a face or plate", keywords: "censor blur face mosaic", box: { x: "x", y: "y", w: "w", h: "h", when: { key: "area", is: [true] }, noun: "area to pixelate" }, opts: [rg("size", "Block size", 16, 2, 120, 1, "px"), tog("area", "Only a box"), { ...rg("x", "Box left", 30, 0, 100, 1, "%"), when: { key: "area", is: [true] } }, { ...rg("y", "Box top", 30, 0, 100, 1, "%"), when: { key: "area", is: [true] } }, { ...rg("w", "Box width", 40, 1, 100, 1, "%"), when: { key: "area", is: [true] } }, { ...rg("h", "Box height", 40, 1, 100, 1, "%"), when: { key: "area", is: [true] } }], fn: (img, o) => {
    const c = draw(img), g = ctx(c), s = +o.size;
    const [x, y, w, h] = o.area ? [(img.width * +o.x) / 100, (img.height * +o.y) / 100, (img.width * +o.w) / 100, (img.height * +o.h) / 100] : [0, 0, img.width, img.height];
    const small = canvas(Math.max(1, w / s), Math.max(1, h / s)); ctx(small).drawImage(c, x, y, w, h, 0, 0, small.width, small.height);
    g.imageSmoothingEnabled = false; g.drawImage(small, 0, 0, small.width, small.height, x, y, w, h); return c;
  } }),
  im({ slug: "posterize-image", name: "Posterize Image", desc: "Flat, poster-like colour bands", opts: [rg("levels", "Levels", 4, 2, 16)], fn: (img, o) => withPixels(img, (d) => { const n = +o.levels - 1; for (let i = 0; i < d.length; i += 4) for (let c = 0; c < 3; c++) d[i + c] = Math.round((d[i + c] / 255) * n) * (255 / n); }) }),
  im({ slug: "duotone-image", name: "Duotone Effect", desc: "Two-colour duotone, like Spotify posters", opts: [col("a", "Shadows", "#1e1b4b"), col("b", "Highlights", "#f472b6")], fn: (img, o) => withPixels(img, (d) => { const A = hexRgb(String(o.a)), B = hexRgb(String(o.b)); for (let i = 0; i < d.length; i += 4) { const t = (0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]) / 255; for (let c = 0; c < 3; c++) d[i + c] = A[c] + (B[c] - A[c]) * t; } }) }),
  im({ slug: "threshold-image", name: "Black and White Threshold", desc: "Pure black and white, for line art, stamps and scans", opts: [rg("t", "Threshold", 128, 1, 254), tog("auto", "Automatic (Otsu)", true)], fn: (img, o) => withPixels(img, (d) => {
    const lum = (i: number) => 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2];
    let t = +o.t;
    if (o.auto) { const hist = new Array(256).fill(0); for (let i = 0; i < d.length; i += 4) hist[Math.round(lum(i))]++; const total = d.length / 4; let sum = 0; for (let i = 0; i < 256; i++) sum += i * hist[i]; let sB = 0, wB = 0, best = 0; for (let i = 0; i < 256; i++) { wB += hist[i]; if (!wB) continue; const wF = total - wB; if (!wF) break; sB += i * hist[i]; const mB = sB / wB, mF = (sum - sB) / wF, v = wB * wF * (mB - mF) ** 2; if (v > best) { best = v; t = i; } } }
    for (let i = 0; i < d.length; i += 4) d[i] = d[i + 1] = d[i + 2] = lum(i) > t ? 255 : 0;
  }) }),
  im({ slug: "vignette-image", name: "Vignette", desc: "Darken (or lighten) the edges to frame the subject", opts: [rg("amt", "Strength", 0.5, 0, 1, 0.05), wide(rg("size", "Size", 0.6, 0.1, 1, 0.05), 0.01, 1.6), col("c", "Colour", "#000000")], fn: (img, o) => { const c = draw(img), g = ctx(c), r = Math.hypot(c.width, c.height) / 2, gr = g.createRadialGradient(c.width / 2, c.height / 2, r * +o.size * 0.6, c.width / 2, c.height / 2, r); const [R, G0, B] = hexRgb(String(o.c)); gr.addColorStop(0, `rgb(${R} ${G0} ${B} / 0)`); gr.addColorStop(1, `rgb(${R} ${G0} ${B} / ${o.amt})`); g.globalCompositeOperation = "source-atop"; g.fillStyle = gr; g.fillRect(0, 0, c.width, c.height); return c; } }),
  im({ slug: "add-noise-to-image", name: "Film Grain", desc: "Add film grain or noise", opts: [rg("amt", "Amount", 20, 1, 100), tog("mono", "Monochrome grain", true)], fn: (img, o) => withPixels(img, (d) => { const a = +o.amt; for (let i = 0; i < d.length; i += 4) { const n = (Math.random() - 0.5) * a * 2; if (o.mono) { d[i] += n; d[i + 1] += n; d[i + 2] += n; } else { d[i] += (Math.random() - 0.5) * a * 2; d[i + 1] += (Math.random() - 0.5) * a * 2; d[i + 2] += (Math.random() - 0.5) * a * 2; } } }) }),
  im({ slug: "tint-image", name: "Colorize / Tint Image", desc: "Wash a photo with one colour", opts: [col("c", "Colour", "#0ea5e9"), rg("amt", "Strength", 0.4, 0, 1, 0.05), sel("mode", "Mode", [["color", "Colourize (keeps light and dark)"], ["overlay", "Overlay"]])], fn: (img, o) => { const c = draw(img), g = ctx(c); if (+o.amt === 0) return c; const p = pixels(c), a = new Uint8Array(p.data.length / 4); let clear = false; for (let i = 0; i < a.length; i++) { a[i] = p.data[i * 4 + 3]; clear ||= a[i] !== 255; p.data[i * 4 + 3] = 255; } if (clear) put(c, p); g.globalCompositeOperation = o.mode === "color" ? "color" : "overlay"; g.globalAlpha = +o.amt; g.fillStyle = String(o.c); g.fillRect(0, 0, c.width, c.height); if (clear) { const tinted = pixels(c); for (let i = 0; i < a.length; i++) tinted.data[i * 4 + 3] = a[i]; put(c, tinted); } return c; } }),
  im({ slug: "emboss-image", name: "Emboss and Edge Detect", desc: "Emboss, edge detection and outline effects", opts: [sel("k", "Effect", [["emboss", "Emboss"], ["edges", "Edges"], ["outline", "Outline sketch"]])], fn: (img, o) => { if (o.k === "emboss") return convolve(draw(img), [-2, -1, 0, -1, 1, 1, 0, 1, 2]); const e = convolve(draw(img), [-1, -1, -1, -1, 8, -1, -1, -1, -1]); if (o.k === "edges") return e; return withPixels(e, (d) => { for (let i = 0; i < d.length; i += 4) { const v = 255 - Math.min(255, (d[i] + d[i + 1] + d[i + 2]) * 1.2); d[i] = d[i + 1] = d[i + 2] = v; } }); } }),
  im({ slug: "mirror-image", name: "Mirror Effect", desc: "Symmetrical images: reflect the left, right, top or bottom half", opts: [sel("side", "Keep", [["left", "Left half"], ["right", "Right half"], ["top", "Top half"], ["bottom", "Bottom half"]])], fn: (img, o) => {
    const c = draw(img), g = ctx(c), W = c.width, H = c.height;
    const horizontal = o.side === "left" || o.side === "right";
    const keepStart = o.side === "left" || o.side === "top";
    const span = horizontal ? W : H, half = Math.floor(span / 2);
    if (!half) return c;
    const source = keepStart ? 0 : span - half;
    const destination = keepStart ? span - half : 0;
    // Replace the other half, including its alpha. Odd sizes keep the
    // middle pixel intact rather than resampling from a half-pixel seam.
    if (horizontal) {
      g.clearRect(destination, 0, half, H);
      g.translate(W, 0);
      g.scale(-1, 1);
      g.drawImage(img, source, 0, half, H, source, 0, half, H);
    } else {
      g.clearRect(0, destination, W, half);
      g.translate(0, H);
      g.scale(1, -1);
      g.drawImage(img, 0, source, W, half, 0, source, W, half);
    }
    return c;
  } }),
  im({ slug: "color-blind-image-simulator", name: "Color Blindness Image Simulator", desc: "See a photo or design as colour-blind viewers do", opts: [sel("t", "Type", CVD_TYPES.map((t) => [t, t[0].toUpperCase() + t.slice(1)] as [string, string])), rg("sev", "Severity", 1, 0.1, 1, 0.05)], fn: (img, o) => withPixels(img, (d) => simulatePixels(d, String(o.t), +o.sev)) }),
  // ---- Frames, borders, shapes
  im({ slug: "add-border-to-image", name: "Add Border to Image", desc: "Solid, gradient, dashed, double-line or polaroid-style borders, rounded if you like, around the picture or over its edge", opts: [
    sel("style", "Style", [["solid", "Solid"], ["polaroid", "Polaroid"], ["double", "Double line"], ["gradient", "Gradient"], ["dashed", "Dashed line"]]), rg("w", "Width", 24, 1, 300, 1, "px"),
    col("c", "Colour", "#ffffff"), { ...col("c2", "Inner line", "#111111"), when: { key: "style", is: ["double", "dashed"] } }, { ...col("c3", "To colour", "#ec4899"), when: { key: "style", is: ["gradient"] } },
    rg("r", "Corner radius", 0, 0, 200, 1, "px"),
    { ...tog("inside", "Over the picture's edge (size stays the same)"), when: { key: "style", is: ["solid", "double", "gradient", "dashed"] } },
  ], fn: (img, o) => {
    const b = +o.w, inside = !!o.inside && o.style !== "polaroid", bottom = o.style === "polaroid" ? b * 4 : b;
    const c = inside ? canvas(img.width, img.height) : canvas(img.width + 2 * b, img.height + b + bottom), g = ctx(c);
    const paint = () => { if (o.style === "gradient") { const gr = g.createLinearGradient(0, 0, c.width, c.height); gr.addColorStop(0, String(o.c)); gr.addColorStop(1, String(o.c3 || "#ec4899")); return gr; } return String(o.c); };
    if (inside) {
      // The picture fills the canvas; the border is drawn over its outer `b` pixels.
      g.save(); roundRect(g, 0, 0, c.width, c.height, +o.r); g.clip(); g.drawImage(img, 0, 0);
      g.beginPath(); roundRect(g, 0, 0, c.width, c.height, +o.r); roundRect(g, b, b, c.width - 2 * b, c.height - 2 * b, Math.max(0, +o.r - b), false); g.fillStyle = paint(); g.fill("evenodd"); g.restore();
    } else { roundRect(g, 0, 0, c.width, c.height, +o.r); g.fillStyle = paint(); g.fill(); g.save(); roundRect(g, b, b, img.width, img.height, Math.max(0, +o.r - b)); g.clip(); g.drawImage(img, b, b); g.restore(); }
    if (o.style === "double" || o.style === "dashed") { g.strokeStyle = String(o.c2); g.lineWidth = Math.max(1, b / 8); if (o.style === "dashed") g.setLineDash([b / 2, b / 3]); g.strokeRect(b / 2, b / 2, c.width - b, c.height - b); g.setLineDash([]); }
    return c;
  } }),
  im({ slug: "rounded-corners", name: "Round Image Corners", desc: "Rounded corners, all four or just some, on a transparent or coloured background", opts: [rg("r", "Radius", 8, 0, 50, 0.5, "%"), sel("which", "Corners", [["all", "All four"], ["top", "Top two"], ["bottom", "Bottom two"], ["left", "Left two"], ["right", "Right two"], ["tl-br", "Top-left and bottom-right"]]), sel("bgk", "Outside the corners", [["clear", "Transparent"], ["color", "A colour"]]), { ...col("bg", "Colour", "#ffffff"), when: { key: "bgk", is: ["color"] } }, nm("bw", "Border", 0, 0, 200, 1, "px"), col("bc", "Border colour", "#111111"), { ...imgFmt("Save as", "png")[0], help: "JPG can't be see-through: corners are filled with the colour." }, ...imgFmt("Save as", "png").slice(1)], noFmt: true, fn: (img, o) => {
    const W = img.width, H = img.height, r = (Math.min(W, H) * num(o.r, 8)) / 100, w = String(o.which);
    const on = { tl: /all|top|left|tl-br/.test(w), tr: /all|top|right/.test(w), br: /all|bottom|right|tl-br/.test(w), bl: /all|bottom|left/.test(w) };
    const path = (g: G, x: number, y: number, ww: number, hh: number, rr: number) => { const k = (b: boolean) => (b ? Math.min(rr, ww / 2, hh / 2) : 0); const [a, b2, c2, d2] = [k(on.tl), k(on.tr), k(on.br), k(on.bl)]; g.beginPath(); g.moveTo(x + a, y); g.lineTo(x + ww - b2, y); g.arcTo(x + ww, y, x + ww, y + b2, b2); g.lineTo(x + ww, y + hh - c2); g.arcTo(x + ww, y + hh, x + ww - c2, y + hh, c2); g.lineTo(x + d2, y + hh); g.arcTo(x, y + hh, x, y + hh - d2, d2); g.lineTo(x, y + a); g.arcTo(x, y, x + a, y, a); g.closePath(); };
    const c = canvas(W, H), g = ctx(c);
    if (o.bgk === "color" || o.fmt === "jpeg") { g.fillStyle = String(o.bg || "#ffffff"); g.fillRect(0, 0, W, H); }
    // Clip both the source and the border to the very same outer corners.
    // Leave two centre pixels across the short side so an inside border
    // never covers the entire picture or inverts the inset path.
    const bw = Math.max(0, Math.min(num(o.bw, 0), (Math.min(W, H) - 2) / 2));
    g.save(); path(g, 0, 0, W, H, r); g.clip(); g.drawImage(img, 0, 0);
    if (bw > 0) { g.lineWidth = bw; g.strokeStyle = String(o.bc || "#111111"); path(g, bw / 2, bw / 2, W - bw, H - bw, Math.max(0, r - bw / 2)); g.stroke(); }
    g.restore();
    return c;
  } }),
  im({ slug: "circle-crop", name: "Circle Crop", desc: "Round profile pictures, or a squircle, hexagon, star, heart and more, with a ring, soft edge and a see-through or coloured background", keywords: "profile picture avatar round shape crop hexagon heart star squircle", opts: [
    sel("shape", "Shape", [["circle", "Circle"], ["squircle", "Squircle (app icon)"], ["hex", "Hexagon"], ["oct", "Octagon"], ["tri", "Triangle"], ["star", "Star"], ["heart", "Heart"]]),
    sel("pos", "Keep", POS, "c"), tog("ring", "Add a ring"), { ...col("rc", "Ring colour", "#ffffff"), when: { key: "ring", is: [true] } }, { ...rg("rw", "Ring width", 3, 0, 20, 0.5, "%"), when: { key: "ring", is: [true] } },
    { ...rg("feather", "Soft edge", 0, 0, 20, 0.5, "%"), help: "Fades the edge out instead of a hard cut." },
    sel("bgk", "Outside the shape", [["clear", "Transparent"], ["color", "A colour"]]), { ...col("bg", "Colour", "#ffffff"), when: { key: "bgk", is: ["color"] } },
    { ...nm("size", "Size (0 = as large as the picture allows)", 0, 0, 4000, 1, "px") },
    { ...imgFmt("Save as", "png")[0], help: "JPG can't be see-through: the outside is filled with the colour." }, ...imgFmt("Save as", "png").slice(1),
  ], noFmt: true, fn: (img, o) => {
    const s0 = Math.min(img.width, img.height), S = Math.round(num(o.size, 0)) || s0, c = canvas(S, S), g = ctx(c);
    // Which part of a long picture the shape keeps: the centre, or an edge or corner.
    const p = String(o.pos ?? "c"), x0 = p.includes("l") ? 0 : p.includes("r") ? img.width - s0 : (img.width - s0) / 2, y0 = p.includes("t") ? 0 : p.includes("b") ? img.height - s0 : (img.height - s0) / 2;
    const path = (gg: G, inset = 0) => {
      const h = S / 2, r = h - inset, poly = (n: number, rot: number, inner = 0) => { gg.beginPath(); const m = inner ? n * 2 : n; for (let i = 0; i < m; i++) { const a = rot + (i * Math.PI * 2) / m, rr = inner && i % 2 ? r * inner : r; gg.lineTo(h + rr * Math.cos(a), h + rr * Math.sin(a)); } gg.closePath(); };
      const kind = String(o.shape || "circle");
      if (kind === "squircle") { gg.beginPath(); for (let i = 0; i <= 200; i++) { const a = (i / 200) * Math.PI * 2, cs = Math.cos(a), sn = Math.sin(a); gg.lineTo(h + r * Math.sign(cs) * Math.abs(cs) ** 0.4, h + r * Math.sign(sn) * Math.abs(sn) ** 0.4); } gg.closePath(); }
      else if (kind === "hex") poly(6, -Math.PI / 2); else if (kind === "oct") poly(8, -Math.PI / 8); else if (kind === "tri") poly(3, -Math.PI / 2); else if (kind === "star") poly(5, -Math.PI / 2, 0.5);
      else if (kind === "heart") { gg.beginPath(); gg.moveTo(h, h + r * 0.95); gg.bezierCurveTo(h - r * 1.25, h + r * 0.1, h - r * 0.95, h - r * 0.95, h, h - r * 0.45); gg.bezierCurveTo(h + r * 0.95, h - r * 0.95, h + r * 1.25, h + r * 0.1, h, h + r * 0.95); gg.closePath(); }
      else { gg.beginPath(); gg.arc(h, h, r, 0, Math.PI * 2); }
    };
    // The shape as a mask (soft-edged when asked), the picture kept only inside it.
    const m = canvas(S, S), mg = ctx(m), fe = (S * num(o.feather, 0)) / 100;
    mg.fillStyle = "#000"; path(mg, fe); mg.fill();
    if (fe > 0) { const d = pixels(m); boxBlur(d.data, S, S, Math.max(1, Math.round(fe / 2))); put(m, d); }
    const pic = canvas(S, S), pg = ctx(pic); pg.drawImage(img, x0, y0, s0, s0, 0, 0, S, S); pg.globalCompositeOperation = "destination-in"; pg.drawImage(m, 0, 0);
    if (o.bgk === "color" || o.fmt === "jpeg" || o.fmt === "bmp") { g.fillStyle = String(o.bg || "#ffffff"); g.fillRect(0, 0, S, S); }
    g.drawImage(pic, 0, 0);
    if (o.ring) { const w = (S * +o.rw) / 100; g.save(); path(g, fe); g.clip(); g.lineWidth = w * 2; g.strokeStyle = String(o.rc); path(g, fe); g.stroke(); g.restore(); }
    return c;
  } }),
  im({ slug: "screenshot-beautifier", name: "Screenshot Beautifier", desc: "Gradient or blurred backdrop, padding, rounded corners, shadow and a macOS, Windows or browser window bar, at any size", featured: true, keywords: "screenshot mockup frame tweet", opts: [
    sel("bg", "Backdrop", [["sunset", "Sunset"], ["ocean", "Ocean"], ["candy", "Candy"], ["mint", "Mint"], ["night", "Night"], ["blur", "The screenshot, blurred"], ["two", "Your two colours"], ["plain", "Plain colour"], ["none", "Transparent"]]),
    { ...col("bgc", "Colour", "#f1f5f9"), when: { key: "bg", is: ["plain"] } }, { ...col("g1", "From", "#6366f1"), when: { key: "bg", is: ["two"] } }, { ...col("g2", "To", "#ec4899"), when: { key: "bg", is: ["two"] } }, { ...rg("ga", "Direction", 135, 0, 360, 1, "°"), when: { key: "bg", is: ["two"] } },
    rg("pad", "Padding", 8, 0, 25, 0.5, "%"), rg("r", "Radius", 14, 0, 60, 1, "px"), rg("sh", "Shadow", 0.35, 0, 1, 0.05),
    sel("bar", "Window bar", [["mac", "macOS"], ["none", "None"], ["dark", "macOS dark"], ["win", "Windows"], ["browser", "Browser with address"]]),
    { ...tx("title", "Window title", ""), when: { key: "bar", is: ["mac", "dark", "win"] } }, { ...tx("url", "Address", "allkit.site"), when: { key: "bar", is: ["browser"] } },
    tog("outline", "Thin outline (for dark screenshots)"),
    sel("place", "Place", [["center", "Centred"], ["bottom", "Rising from the bottom edge"]]),
    own(sel("ratio", "Canvas", [["auto", "Fit"], ["16:9", "16:9"], ["9:16", "9:16 (stories)"], ["4:3", "4:3"], ["1:1", "Square"], ["4:5", "4:5"]]), { kind: "text", placeholder: "W:H, like 3:2", default: "3:2" }),
    { ...nm("outW", "Final width (0 = as it comes)", 0, 0, 8000, 1, "px"), help: "Scales the finished picture, e.g. 1600 for social posts." },
    ...imgFmt("Save as", "png"),
  ], fn: (img, o) => {
    const barH = o.bar === "none" ? 0 : Math.max(28, Math.round(img.width * 0.035)), iw = img.width, ih = img.height + barH, bottom = o.place === "bottom";
    const p = (Math.max(iw, ih) * +o.pad) / 100;
    let W = iw + 2 * p, H = ih + (bottom ? 1 : 2) * p;
    if (o.ratio !== "auto") { const r = ratioOf(o.ratio); if (W / H > r) H = W / r; else W = H * r; }
    const c = canvas(W, H), g = ctx(c);
    const GR: Record<string, string[]> = { sunset: ["#ff9a8b", "#ff6a88", "#ff99ac"], ocean: ["#2193b0", "#6dd5ed", "#b4ecff"], candy: ["#a18cd1", "#fbc2eb", "#fad0c4"], mint: ["#84fab0", "#8fd3f4", "#e0f7fa"], night: ["#0f2027", "#203a43", "#2c5364"] };
    if (o.bg === "two") {
      // A line through the centre at the chosen angle (0° = left to right), reaching the corners.
      const a = (+o.ga * Math.PI) / 180, dx = Math.cos(a), dy = Math.sin(a), half = (Math.abs(W * dx) + Math.abs(H * dy)) / 2;
      const gr = g.createLinearGradient(W / 2 - dx * half, H / 2 - dy * half, W / 2 + dx * half, H / 2 + dy * half);
      gr.addColorStop(0, String(o.g1)); gr.addColorStop(1, String(o.g2)); g.fillStyle = gr; g.fillRect(0, 0, W, H);
    } else if (GR[String(o.bg)]) { const gr = g.createLinearGradient(0, 0, W, H); GR[String(o.bg)].forEach((s, i, a) => gr.addColorStop(i / (a.length - 1), s)); g.fillStyle = gr; g.fillRect(0, 0, W, H); }
    else if (o.bg === "plain") { g.fillStyle = String(o.bgc); g.fillRect(0, 0, W, H); }
    else if (o.bg === "blur") {
      // The screenshot itself, filling the canvas, blurred and a little darker.
      const k = Math.max(W / img.width, H / img.height), s = resample(img, Math.max(1, img.width * k / 8), Math.max(1, img.height * k / 8));
      g.save(); g.filter = `blur(${Math.max(W, H) / 60}px) brightness(.85)`; g.drawImage(s, -W * 0.05, -H * 0.05, W * 1.1, H * 1.1); g.restore();
    }
    const x = (W - iw) / 2, y = bottom ? H - ih : (H - ih) / 2, r = +o.r, dark = o.bar === "dark";
    // From the bottom edge: the lower corners sit below the canvas.
    const shape = () => roundRect(g, x, y, iw, bottom ? ih + r + 1 : ih, r);
    g.save(); g.shadowColor = `rgb(0 0 0 / ${o.sh})`; g.shadowBlur = Math.max(iw, ih) * 0.05; g.shadowOffsetY = Math.max(iw, ih) * 0.015; shape(); g.fillStyle = dark ? "#1f2937" : "#fff"; g.fill(); g.restore();
    g.save(); shape(); g.clip();
    if (barH) {
      g.fillStyle = dark ? "#1f2937" : o.bar === "win" ? "#ffffff" : o.bar === "browser" ? "#e5e7eb" : "#f3f4f6"; g.fillRect(x, y, iw, barH);
      g.textBaseline = "middle"; g.font = `${barH * 0.4}px ${FONT}`; g.fillStyle = dark ? "#d1d5db" : "#374151";
      if (o.bar === "win") {
        if (o.title) { g.textAlign = "left"; g.fillText(String(o.title), x + barH * 0.5, y + barH / 2); }
        // Minimise, maximise, close.
        const s = barH * 0.22, cy = y + barH / 2; g.strokeStyle = "#374151"; g.lineWidth = Math.max(1, barH / 28);
        [0, 1, 2].forEach((i) => { const cx = x + iw - barH * (0.75 + (2 - i) * 1.25); g.beginPath(); if (i === 0) { g.moveTo(cx - s, cy); g.lineTo(cx + s, cy); } else if (i === 1) g.rect(cx - s, cy - s, 2 * s, 2 * s); else { g.moveTo(cx - s, cy - s); g.lineTo(cx + s, cy + s); g.moveTo(cx + s, cy - s); g.lineTo(cx - s, cy + s); } g.stroke(); });
      } else {
        ["#ff5f57", "#febc2e", "#28c840"].forEach((cc, i) => { g.beginPath(); g.arc(x + barH * 0.6 + i * barH * 0.55, y + barH / 2, barH * 0.17, 0, Math.PI * 2); g.fillStyle = cc; g.fill(); });
        if (o.bar === "browser") { g.fillStyle = "#fff"; roundRect(g, x + barH * 2.4, y + barH * 0.2, Math.min(iw * 0.6, iw - barH * 3), barH * 0.6, barH * 0.3); g.fill(); g.fillStyle = "#6b7280"; g.textAlign = "left"; g.font = `${barH * 0.34}px ${FONT}`; g.fillText(String(o.url), x + barH * 2.75, y + barH / 2); }
        else if (o.title) { g.fillStyle = dark ? "#d1d5db" : "#374151"; g.textAlign = "center"; g.fillText(String(o.title), x + iw / 2, y + barH / 2); }
      }
      g.textAlign = "left";
    }
    g.drawImage(img, x, y + barH); g.restore();
    if (o.outline) { g.save(); shape(); g.strokeStyle = "rgb(255 255 255 / .18)"; g.lineWidth = Math.max(1, iw / 800); g.stroke(); g.restore(); }
    const ow = Math.round(num(o.outW, 0));
    return ow && ow !== Math.round(W) ? resizeWith(c, ow, (H * ow) / W, "lanczos") : c;
  } }),
  im({ slug: "device-mockup", name: "Device Mockup Generator", desc: "Put a screenshot in a phone, tablet, laptop, desktop monitor or browser frame, on a backdrop with a shadow if you like", keywords: "iphone mockup laptop frame", opts: [
    sel("dev", "Device", [["phone", "Phone"], ["laptop", "Laptop"], ["browser", "Browser window"], ["tablet", "Tablet"], ["monitor", "Desktop monitor"]]), col("body", "Frame colour", "#111827"),
    { ...sel("cut", "Camera", [["island", "Island"], ["notch", "Notch"], ["hole", "Punch hole"], ["none", "None"]]), when: { key: "dev", is: ["phone"] } },
    { ...tx("url", "Browser address", "allkit.site"), when: { key: "dev", is: ["browser"] } }, { ...tog("dark", "Dark browser bar"), when: { key: "dev", is: ["browser"] } },
    sel("bg", "Backdrop", [["none", "Transparent"], ["plain", "Colour"], ["two", "Two colours"]]), { ...col("bgc", "Colour", "#f1f5f9"), when: { key: "bg", is: ["plain"] } }, { ...col("g1", "From", "#6366f1"), when: { key: "bg", is: ["two"] } }, { ...col("g2", "To", "#ec4899"), when: { key: "bg", is: ["two"] } },
    { ...rg("pad", "Space around", 0, 0, 40, 1, "%"), help: "Room between the device and the edge (for the backdrop and shadow)." }, rg("sh", "Shadow", 0, 0, 1, 0.05),
    ...imgFmt("Save as", "png"),
  ], fn: (img, o) => {
    const dev = String(o.dev), body = String(o.body);
    let d: Cv;
    if (dev === "browser") { const bar = Math.round(img.width * 0.045), dk = !!o.dark; d = canvas(img.width, img.height + bar); const g = ctx(d); roundRect(g, 0, 0, d.width, d.height, bar * 0.4); g.clip(); g.fillStyle = dk ? "#1f2937" : "#e5e7eb"; g.fillRect(0, 0, d.width, bar); ["#ff5f57", "#febc2e", "#28c840"].forEach((cc, i) => { g.beginPath(); g.arc(bar * 0.6 + i * bar * 0.5, bar / 2, bar * 0.15, 0, Math.PI * 2); g.fillStyle = cc; g.fill(); }); g.fillStyle = dk ? "#374151" : "#fff"; roundRect(g, bar * 2.4, bar * 0.22, d.width * 0.6, bar * 0.56, bar * 0.28); g.fill(); g.fillStyle = dk ? "#d1d5db" : "#6b7280"; g.font = `${bar * 0.32}px ${FONT}`; g.textBaseline = "middle"; g.fillText(String(o.url), bar * 2.7, bar / 2); g.drawImage(img, 0, bar); }
    else if (dev === "laptop") { const bz = img.width * 0.035, sw = img.width + 2 * bz, sh = img.height + 2 * bz, baseH = sw * 0.06, ox = sw * 0.08; d = canvas(sw * 1.16, sh + baseH); const g = ctx(d); roundRect(g, ox, 0, sw, sh, bz); g.fillStyle = body; g.fill(); g.drawImage(img, ox + bz, bz); g.fillStyle = "#d1d5db"; roundRect(g, 0, sh, d.width, baseH * 0.55, baseH * 0.25); g.fill(); g.fillStyle = "#9ca3af"; roundRect(g, d.width / 2 - sw * 0.08, sh, sw * 0.16, baseH * 0.22, baseH * 0.1); g.fill(); }
    else if (dev === "monitor") {
      // Thin bezel, a deeper chin, a neck and a foot.
      const bz = img.width * 0.02, chin = img.width * 0.05, sw = img.width + 2 * bz, sh = img.height + bz + chin, neckH = sw * 0.12, footH = sw * 0.02;
      d = canvas(sw, sh + neckH + footH); const g = ctx(d);
      g.fillStyle = "#c7ccd4"; g.beginPath(); g.moveTo(sw * 0.44, sh); g.lineTo(sw * 0.56, sh); g.lineTo(sw * 0.585, sh + neckH); g.lineTo(sw * 0.415, sh + neckH); g.closePath(); g.fill();
      roundRect(g, sw * 0.33, sh + neckH, sw * 0.34, footH, footH / 2); g.fill();
      roundRect(g, 0, 0, sw, sh, bz * 1.5); g.fillStyle = body; g.fill(); g.drawImage(img, bz, bz);
    } else {
      const bz = img.width * (dev === "phone" ? 0.05 : 0.045), r = img.width * (dev === "phone" ? 0.14 : 0.06);
      d = canvas(img.width + 2 * bz, img.height + 2 * bz); const g = ctx(d);
      roundRect(g, 0, 0, d.width, d.height, r + bz); g.fillStyle = body; g.fill(); g.save(); roundRect(g, bz, bz, img.width, img.height, r); g.clip(); g.drawImage(img, bz, bz); g.restore();
      if (dev === "phone") {
        g.fillStyle = body; const cut = String(o.cut || "island"), w0 = img.width;
        if (cut === "island") { roundRect(g, d.width / 2 - w0 * 0.15, bz + w0 * 0.025, w0 * 0.3, w0 * 0.075, w0 * 0.04); g.fill(); }
        else if (cut === "notch") { roundRect(g, d.width / 2 - w0 * 0.25, bz - w0 * 0.05, w0 * 0.5, w0 * 0.12, w0 * 0.05); g.fill(); }
        else if (cut === "hole") { g.beginPath(); g.arc(d.width / 2, bz + w0 * 0.05, w0 * 0.028, 0, Math.PI * 2); g.fill(); }
      }
    }
    if (o.bg === "none" && !+o.sh && !+o.pad) return d;
    const m = (Math.max(d.width, d.height) * num(o.pad, 0)) / 100, c = canvas(d.width + 2 * m, d.height + 2 * m), g = ctx(c);
    if (o.bg === "plain") { g.fillStyle = String(o.bgc); g.fillRect(0, 0, c.width, c.height); }
    else if (o.bg === "two") { const gr = g.createLinearGradient(0, 0, c.width, c.height); gr.addColorStop(0, String(o.g1)); gr.addColorStop(1, String(o.g2)); g.fillStyle = gr; g.fillRect(0, 0, c.width, c.height); }
    if (+o.sh) { g.shadowColor = `rgb(0 0 0 / ${o.sh})`; g.shadowBlur = Math.max(d.width, d.height) * 0.04; g.shadowOffsetY = Math.max(d.width, d.height) * 0.015; }
    g.drawImage(d, m, m);
    return c;
  } }),
  im({ slug: "image-shadow", name: "Add Drop Shadow to Image", desc: "Soft drop shadow on a transparent PNG, for product shots and slides", out: "png", opts: [rg("blur", "Blur", 30, 0, 150, 1, "px"), rg("y", "Offset Y", 15, -100, 100, 1, "px"), rg("x", "Offset X", 0, -100, 100, 1, "px"), rg("op", "Opacity", 0.35, 0, 1, 0.05), col("c", "Colour", "#000000"), rg("r", "Corner radius", 0, 0, 100, 1, "px")], fn: (img, o) => { const m = +o.blur * 1.5 + Math.max(Math.abs(+o.x), Math.abs(+o.y)), c = canvas(img.width + 2 * m, img.height + 2 * m), g = ctx(c); const [R, G0, B] = hexRgb(String(o.c)); g.shadowColor = `rgb(${R} ${G0} ${B} / ${o.op})`; g.shadowBlur = +o.blur; g.shadowOffsetX = +o.x; g.shadowOffsetY = +o.y; if (+o.r) { const subject = canvas(img.width, img.height), sg = ctx(subject); roundRect(sg, 0, 0, img.width, img.height, +o.r); sg.clip(); sg.drawImage(img, 0, 0); g.drawImage(subject, m, m); } else g.drawImage(img, m, m); return c; } }),
  // ---- Text and watermark
  im({ slug: "image-watermark", name: "Watermark Image", desc: "Text watermark: corner, centre or tiled, with opacity and angle", featured: true, keywords: "watermark photos copyright", opts: [tx("t", "Text", "© Your Name"), sel("pos", "Position", [["tile", "Tiled"], ...POS]), rg("size", "Size", 5, 1, 30, 0.5, "% of width"), rg("op", "Opacity", 0.35, 0.05, 1, 0.05), rg("rot", "Angle", -30, -90, 90, 1, "°"), col("c", "Colour", "#ffffff"), tog("shadow", "Shadow", true)], fn: (img, o) => {
    const c = draw(img), g = ctx(c), fs = Math.max(8, (c.width * +o.size) / 100), t = String(o.t);
    g.font = `700 ${fs}px ${FONT}`; g.fillStyle = String(o.c); g.globalAlpha = +o.op; g.textBaseline = "middle";
    if (o.shadow) { g.shadowColor = "rgb(0 0 0 / .5)"; g.shadowBlur = fs / 6; }
    const tw = g.measureText(t).width;
    if (o.pos === "tile") { const sx = tw + fs * 3, sy = fs * 4; g.translate(c.width / 2, c.height / 2); g.rotate((+o.rot * Math.PI) / 180); const R = Math.hypot(c.width, c.height); for (let y = -R; y < R; y += sy) for (let x = -R + ((y / sy) % 2 ? sx / 2 : 0); x < R; x += sx) g.fillText(t, x, y); }
    else { const [x, y] = place(String(o.pos), c.width, c.height, tw, fs, fs); g.translate(x + tw / 2, y + fs / 2); if (o.pos === "c") g.rotate((+o.rot * Math.PI) / 180); g.fillText(t, -tw / 2, 0); }
    return c;
  } }),
  im({ slug: "logo-watermark", name: "Logo Watermark", desc: "Stamp your logo on many photos at once (first file is the logo)", opts: [sel("pos", "Position", POS, "br"), rg("size", "Logo width", 18, 3, 60, 1, "%"), rg("op", "Opacity", 0.8, 0.05, 1, 0.05), rg("m", "Margin", 3, 0, 20, 0.5, "%")], fn: async () => canvas(1, 1) }),
  im({ slug: "add-text-to-image", name: "Add Text to Image", desc: "Headlines and captions on photos, with outline or box", opts: [ta("t", "Text", "Hello there", 2), sel("pos", "Position", POS, "b"), rg("size", "Size", 7, 1, 30, 0.5, "% of width"), col("c", "Colour", "#ffffff"), sel("style", "Style", [["shadow", "Shadow"], ["outline", "Outline"], ["box", "Box behind"], ["plain", "Plain"]]), col("bc", "Box / outline colour", "#000000"), own(sel("weight", "Weight", ["400", "600", "800"], "800"), { kind: "number", min: 100, max: 900, step: 100, default: "700" }), sel("align", "Align", ["center", "left", "right"])], fn: (img, o) => {
    const c = draw(img), g = ctx(c), fs = Math.max(8, (c.width * +o.size) / 100), m = fs * 0.8;
    g.font = `${o.weight} ${fs}px ${FONT}`;
    const ls = wrap(g, String(o.t), c.width - 2 * m), lh = fs * 1.2, bw = Math.max(...ls.map((l) => g.measureText(l).width)), bh = ls.length * lh;
    const [x, y] = place(String(o.pos), c.width, c.height, bw, bh, m);
    if (o.style === "box") { g.fillStyle = String(o.bc); g.globalAlpha = 0.65; roundRect(g, x - fs * 0.4, y - fs * 0.25, bw + fs * 0.8, bh + fs * 0.4, fs * 0.25); g.fill(); g.globalAlpha = 1; }
    g.textBaseline = "top"; g.textAlign = o.align as CanvasTextAlign;
    const ax = o.align === "left" ? x : o.align === "right" ? x + bw : x + bw / 2;
    ls.forEach((l, i) => {
      if (o.style === "shadow") { g.shadowColor = "rgb(0 0 0 / .6)"; g.shadowBlur = fs / 5; g.shadowOffsetY = fs / 20; }
      if (o.style === "outline") { g.lineWidth = fs / 8; g.strokeStyle = String(o.bc); g.lineJoin = "round"; g.strokeText(l, ax, y + i * lh); }
      g.fillStyle = String(o.c); g.fillText(l, ax, y + i * lh); g.shadowColor = "transparent";
    });
    return c;
  } }),
  im({ slug: "meme-generator", name: "Meme Generator", desc: "Classic top and bottom meme text on any picture", featured: true, opts: [tx("top", "Top text", "WHEN THE PDF"), tx("bottom", "Bottom text", "NEVER LEAVES YOUR DEVICE"), rg("size", "Size", 9, 3, 20, 0.5, "%"), tog("caps", "ALL CAPS", true)], fn: (img, o) => {
    const c = draw(img), g = ctx(c), fs = (c.width * +o.size) / 100, m = fs * 0.4;
    g.font = `900 ${fs}px ${MEME}`; g.textAlign = "center"; g.fillStyle = "#fff"; g.strokeStyle = "#000"; g.lineWidth = fs / 7; g.lineJoin = "round";
    const draw1 = (s: string, top: boolean) => { const ls = wrap(g, o.caps ? s.toUpperCase() : s, c.width - 2 * m); ls.forEach((l, i) => { const y = top ? m + i * fs * 1.05 : c.height - m - (ls.length - 1 - i) * fs * 1.05; g.textBaseline = top ? "top" : "bottom"; g.strokeText(l, c.width / 2, y); g.fillText(l, c.width / 2, y); }); };
    if (String(o.top).trim()) draw1(String(o.top), true);
    if (String(o.bottom).trim()) draw1(String(o.bottom), false);
    return c;
  } }),
  im({ slug: "image-caption", name: "Add Caption Below Image", desc: "A caption bar above or below, like a news or quote card", opts: [ta("t", "Caption", "A caption that sits under the photo.", 2), sel("where", "Where", [["bottom", "Below"], ["top", "Above"]]), rg("size", "Size", 4, 1, 15, 0.5, "%"), col("bg", "Bar colour", "#ffffff"), col("c", "Text colour", "#111111"), sel("align", "Align", ["center", "left"])], fn: (img, o) => {
    const tmp = ctx(canvas(1, 1)), fs = (img.width * +o.size) / 100, m = fs; tmp.font = `500 ${fs}px ${FONT}`;
    const ls = wrap(tmp, String(o.t), img.width - 2 * m), barH = ls.length * fs * 1.35 + m * 1.4;
    return textOn(img, (g) => { g.font = `500 ${fs}px ${FONT}`; g.fillStyle = String(o.c); g.textBaseline = "top"; g.textAlign = o.align as CanvasTextAlign; const y0 = (o.where === "top" ? 0 : img.height) + m * 0.7; ls.forEach((l, i) => g.fillText(l, o.align === "left" ? m : img.width / 2, y0 + i * fs * 1.35)); }, { top: o.where === "top" ? barH : 0, bottom: o.where === "top" ? 0 : barH, bg: String(o.bg) });
  } }),
  // ---- Background and transparency
  im({ slug: "remove-background", name: "Remove Background (solid colour)", desc: "Clear white, green-screen or any plain backdrop to transparent", featured: true, keywords: "transparent background remove white green screen", out: "png", opts: [sel("key", "Background", [["auto", "Detect from corners"], ["white", "White"], ["green", "Green screen"], ["pick", "Pick a colour"]]), { ...col("c", "Colour", "#00ff00"), when: { key: "key", is: ["pick"] } }, wide(rg("tol", "Tolerance", 18, 1, 80), 0, 100), tog("flood", "Only connected to the edges (keeps the subject's own whites)", true), rg("feather", "Soften edge", 1, 0, 6)], fn: (img, o) => withPixels(img, (d, w, h) => { const key = o.key === "auto" ? cornerColor(d, w, h) : o.key === "white" ? [255, 255, 255] : o.key === "green" ? [0, 255, 0] : hexRgb(String(o.c)); keyOut(d, w, h, key, +o.tol, !!o.flood, +o.feather); }) }),
  // BiRefNet or MODNet on this device (lib/ai-engine.ts): finds the subject in any photo, where the tool above keys out one colour.
  im({ slug: "ai-background-remover", name: "AI Background Remover", desc: "Cut the subject out of any photo with an AI model, on your device: transparent, a new colour, a blurred backdrop or just the mask. The model downloads once, then it works offline", featured: true, keywords: "remove background ai cutout transparent png birefnet product photo portrait passport", out: "png", live: false, actionLabel: "Remove background", opts: [
    { ...sel("model", "Subject", [["any", "Anything: people, products, animals (181 MB model)"], ["people", "People only, faster (26 MB model)"]]), help: "The model downloads once and stays on this device; after that it works offline." },
    { ...sel("detail", "Detail", [["1024", "Best (1024 px)"], ["768", "Balanced (768 px)"], ["512", "Fast (512 px)"]]), when: { key: "model", is: ["any"] }, help: "The size the model looks at. Best keeps fine hair and edges; Fast takes about a quarter of the time." },
    sel("bg", "Background", [["clear", "Transparent"], ["color", "A colour"], ["blur", "The photo, blurred"], ["mask", "Just the mask (white on black)"]]),
    { ...col("c", "Colour", "#ffffff"), when: { key: "bg", is: ["color"] } },
    { ...rg("blur", "Blur", 16, 2, 60, 1, "px"), when: { key: "bg", is: ["blur"] } },
    sel("edge", "Edge", [["natural", "Natural (keeps hair soft)"], ["crisp", "Crisp"], ["soft", "Extra soft"]]),
    { ...rg("grow", "Grow or shrink the cut-out", 0, -10, 10, 1, "px"), help: "Below 0 trims a fringe of old background; above 0 keeps more around the subject." },
    tog("crop", "Crop to the subject"),
    { ...rg("pad", "Margin around it", 4, 0, 30, 1, "%"), when: { key: "crop", is: [true] } },
  ], fn: async (img, o, _f, _i, c) => {
    const model = o.model === "people" ? "modnet" : "birefnet";
    const [mw, mh] = matteSize(model, img.width, img.height, num(o.detail, 1024));
    const small = pixels(resample(img, mw, mh));
    const m = await aiMatte(model, small.data, mw, mh, (x) => c.progress(x.phase === "download" ? (0.6 * x.done) / x.total : 0.6 + 0.35 * (x.done / x.total)), c.signal);
    // The mask, back at the picture's size.
    const mc = canvas(mw, mh), md = new ImageData(mw, mh);
    for (let j = 0; j < m.length; j++) { md.data[j * 4] = md.data[j * 4 + 1] = md.data[j * 4 + 2] = 255; md.data[j * 4 + 3] = m[j]; }
    put(mc, md);
    const W = img.width, H = img.height;
    const full = pixels(draw(mc, W, H)).data;
    let a: Uint8Array = new Uint8Array(W * H);
    for (let j = 0; j < a.length; j++) a[j] = full[j * 4 + 3];
    a = refineMask(a, W, H, String(o.edge), Math.round(num(o.grow, 0)));
    const base = draw(img), d = pixels(base), p = d.data;
    if (o.bg === "mask") for (let j = 0; j < a.length; j++) { p[j * 4] = p[j * 4 + 1] = p[j * 4 + 2] = a[j]; p[j * 4 + 3] = 255; }
    else for (let j = 0; j < a.length; j++) p[j * 4 + 3] = (p[j * 4 + 3] * a[j]) / 255;
    let cv: Cv = put(base, d);
    if (o.bg === "color" || o.bg === "blur") {
      const under = canvas(W, H), g = ctx(under);
      if (o.bg === "color") { g.fillStyle = String(o.c); g.fillRect(0, 0, W, H); }
      else { g.drawImage(img, 0, 0); g.filter = `blur(${num(o.blur, 16)}px)`; g.drawImage(img, 0, 0); g.filter = "none"; }
      g.drawImage(cv, 0, 0);
      cv = under;
    }
    if (o.crop) {
      let x0 = W, y0 = H, x1 = -1, y1 = -1;
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (a[y * W + x] > 24) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
      if (x1 < 0) throw new Error(km("Found no subject to crop to. Try “Anything” or Best detail."));
      const m0 = Math.round((Math.max(x1 - x0, y1 - y0) * num(o.pad, 4)) / 100);
      x0 = Math.max(0, x0 - m0); y0 = Math.max(0, y0 - m0); x1 = Math.min(W - 1, x1 + m0); y1 = Math.min(H - 1, y1 + m0);
      const out = canvas(x1 - x0 + 1, y1 - y0 + 1);
      ctx(out).drawImage(cv, -x0, -y0);
      cv = out;
    }
    c.progress(1);
    return cv;
  } }),
  im({ slug: "signature-cleaner", name: "Signature Background Remover", desc: "Turn a photo of your signature into a clean transparent PNG", featured: true, keywords: "signature transparent png e-sign", out: "png", pdfTool: "sign-pdf", opts: [wide(rg("t", "Ink threshold", 150, 50, 230), 1, 254), col("ink", "Ink colour", "#0b2a8a"), tog("keepInk", "Keep the original ink colour"), tog("trim", "Trim to the signature", true)], fn: (img, o) => {
    const c = draw(img), p = pixels(c), d = p.data, [R, G0, B] = hexRgb(String(o.ink)), t = +o.t;
    let x0 = c.width, y0 = c.height, x1 = 0, y1 = 0;
    for (let i = 0; i < d.length; i += 4) {
      const l = 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2];
      const a = l >= t ? 0 : Math.min(255, ((t - l) / Math.max(1, t - 40)) * 255 * 1.6);
      if (!o.keepInk) { d[i] = R; d[i + 1] = G0; d[i + 2] = B; }
      d[i + 3] = a;
      if (a > 40) { const pp = i / 4, x = pp % c.width, y = (pp / c.width) | 0; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    }
    put(c, p);
    if (!o.trim || x1 <= x0) return c;
    const m = Math.round(Math.max(x1 - x0, y1 - y0) * 0.04), out = canvas(x1 - x0 + 2 * m, y1 - y0 + 2 * m);
    ctx(out).drawImage(c, x0 - m, y0 - m, out.width, out.height, 0, 0, out.width, out.height); return out;
  } }),
  im({ slug: "make-color-transparent", name: "Make a Colour Transparent", desc: "Every pixel of one colour becomes see-through", out: "png", opts: [col("c", "Colour", "#ffffff"), rg("tol", "Tolerance", 10, 0, 80)], fn: (img, o) => withPixels(img, (d, w, h) => { keyOut(d, w, h, hexRgb(String(o.c)), +o.tol, false, 0); }) }),
  im({ slug: "flatten-transparency", name: "Add Background to Transparent Image", desc: "Fill transparent areas with a colour", opts: [col("c", "Background", "#ffffff")], fn: (img, o) => { const c = canvas(img.width, img.height), g = ctx(c); g.fillStyle = String(o.c); g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0); return c; } }),
  im({ slug: "trim-image", name: "Trim Image Whitespace", desc: "Crop away empty, white or transparent borders automatically", opts: [rg("tol", "Tolerance", 12, 0, 80), nm("m", "Keep margin", 0, 0, 500, 1, "px")], fn: (img, o) => {
    const c = draw(img), p = pixels(c), d = p.data, W = c.width, H = c.height, bg = [d[0], d[1], d[2], d[3]], t = +o.tol * 4.42;
    const isBg = (i: number) => (bg[3] < 20 ? d[i + 3] < 20 : Math.hypot(d[i] - bg[0], d[i + 1] - bg[1], d[i + 2] - bg[2]) <= t);
    let x0 = W, y0 = H, x1 = -1, y1 = -1;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (!isBg((y * W + x) * 4)) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    if (x1 < 0) return c;
    const m = +o.m; x0 = Math.max(0, x0 - m); y0 = Math.max(0, y0 - m); x1 = Math.min(W - 1, x1 + m); y1 = Math.min(H - 1, y1 + m);
    const out = canvas(x1 - x0 + 1, y1 - y0 + 1); ctx(out).drawImage(c, x0, y0, out.width, out.height, 0, 0, out.width, out.height); return out;
  } }),
  // ---- Combine, split, layout
  raw({ slug: "combine-images", name: "Combine Images", desc: "Join images side by side, stacked or in a grid, with gaps, a border, alignment and labels", featured: true, keywords: "merge stitch join images", input: "files", accept: ACCEPT, opts: [
    sel("dir", "Direction", [["h", "Side by side"], ["v", "Stacked"], ["g", "Grid"]]), { ...nm("cols", "Columns", 2, 1, 100), when: { key: "dir", is: ["g"] } },
    sel("fitto", "Match", [["none", "Keep sizes"], ["h", "Same height (side by side, grid)"], ["w", "Same width (stacked)"]]),
    { ...sel("align", "Line up", [["center", "Middle"], ["start", "Top / left"], ["end", "Bottom / right"]]), help: "Where a smaller picture sits beside bigger ones." },
    rg("gap", "Gap", 0, 0, 200, 1, "px"), rg("pad", "Border around", 0, 0, 400, 1, "px"),
    col("bg", "Background", "#ffffff"), { ...tog("clear", "See-through background"), help: "Kept in PNG, WebP, AVIF and the other formats with transparency. JPG and BMP get the background colour." },
    sel("label", "Labels", [["none", "None"], ["name", "File names"], ["num", "Numbers"], ["both", "Number and file name"]]),
    { ...nm("lsize", "Label size", 18, 8, 200, 1, "px"), when: { key: "label", is: ["name", "num", "both"] } }, { ...col("lcol", "Label colour", "#374151"), when: { key: "label", is: ["name", "num", "both"] } },
    ...imgFmt("Save as", "png"),
  ], run: async ({ files, o }) => {
    if (files.length < 2) return { error: km("Add two or more images.") };
    let imgs: Src[] = await Promise.all(files.map(decode));
    if (o.fitto === "h" || o.fitto === "w") { const tgt = o.fitto === "h" ? Math.min(...imgs.map((i) => i.height)) : Math.min(...imgs.map((i) => i.width)); imgs = imgs.map((i) => (o.fitto === "h" ? resample(i, (i.width * tgt) / i.height, tgt) : resample(i, tgt, (i.height * tgt) / i.width))); }
    // One layout for all three: rows of `cols` pictures (side by side is one row, stacked one column),
    // each column as wide as its widest and each row as tall as its tallest, plus a label strip.
    const n = imgs.length, gap = num(o.gap, 0), pad = num(o.pad, 0), a = o.align === "start" ? 0 : o.align === "end" ? 1 : 0.5;
    const cols = o.dir === "h" ? n : o.dir === "v" ? 1 : Math.max(1, Math.min(n, Math.round(+o.cols) || 2));
    const lab = String(o.label || "none"), fs = num(o.lsize, 18), L = lab === "none" ? 0 : Math.round(fs * 1.6);
    const rows: Src[][] = [];
    for (let i = 0; i < n; i += cols) rows.push(imgs.slice(i, i + cols));
    const cw = Array.from({ length: cols }, (_, k) => Math.max(...rows.map((r) => r[k]?.width ?? 0)));
    const rh = rows.map((r) => Math.max(...r.map((i) => i.height)));
    const W = 2 * pad + cw.reduce((s, x) => s + x, 0) + gap * (cols - 1), H = 2 * pad + rh.reduce((s, x) => s + x + L, 0) + gap * (rows.length - 1);
    const f = o.fmt as Fmt, alpha = !!IMAGE_FORMATS[f as ImageFormatId]?.alpha, see = !!o.clear && alpha;
    const c = canvas(W, H), g = ctx(c);
    if (!see) { g.fillStyle = String(o.bg); g.fillRect(0, 0, W, H); }
    g.font = `${fs}px ${FONT}`; g.fillStyle = String(o.lcol || "#374151"); g.textAlign = "center"; g.textBaseline = "middle";
    let y = pad;
    rows.forEach((r, ri) => {
      let x = pad;
      r.forEach((im, k) => {
        g.drawImage(im, x + (cw[k] - im.width) * a, y + (rh[ri] - im.height) * a);
        if (L) {
          const i = ri * cols + k, base = files[i].name.replace(/\.[^.]+$/, "");
          let t = lab === "num" ? String(i + 1) : lab === "both" ? `${i + 1}. ${base}` : base;
          while (g.measureText(t).width > cw[k] && t.length > 2) t = t.slice(0, -2) + "…";
          g.fillText(t, x + cw[k] / 2, y + rh[ri] + L / 2);
        }
        x += cw[k] + gap;
      });
      y += rh[ri] + L + gap;
    });
    const note = `${km("{n|one:# picture|other:# pictures}", { n })} · ${W} × ${H} px${o.clear && !alpha ? ` · ${km("{format} has no transparency, so the background is {bg}", { format: IMAGE_FORMATS[f as ImageFormatId]?.label ?? f, bg: String(o.bg) })}` : ""}`;
    return { image: await encode(c, f, num(o.q, 0.92), true, encFrom(o)), name: `combined.${extOf(f)}`, note };
  } }),
  raw({ slug: "photo-collage", name: "Photo Collage Maker", desc: "A collage from several photos: grid, one big photo with the rest beside or below, a row, a column, or a mosaic that keeps every photo whole", keywords: "collage layout template grid mosaic", input: "files", accept: ACCEPT, opts: [
    sel("layout", "Layout", [["grid", "Grid"], ["template", "Template"], ["big-left", "One big, the rest beside it"], ["big-top", "One big, the rest below"], ["row", "One row"], ["column", "One column"], ["mosaic", "Mosaic (no cropping)"]]),
    { ...sel("tpl", "Template", COLLAGE_TEMPLATES.map(([k, l]) => [k, l] as [string, string])), when: { key: "layout", is: ["template"] }, help: "Photos fill the cells in the order you added them." },
    { ...nm("cols", "Columns (0 = auto)", 0, 0, 10), when: { key: "layout", is: ["grid"] } },
    { ...nm("cell", "Cell size", 600, 100, 2000, 1, "px"), when: { key: "layout", is: ["grid", "row", "column"] } },
    { ...own(sel("shape", "Cells", [["1:1", "Square"], ["4:5", "Portrait"], ["16:9", "Wide"]]), { kind: "text", placeholder: "W:H, like 3:2", default: "3:2" }), when: { key: "layout", is: ["grid", "row", "column"] } } as Opt,
    { ...nm("W", "Width", 2000, 200, 8000, 1, "px"), when: { key: "layout", is: ["big-left", "big-top", "mosaic", "template"] } },
    { ...own(sel("whole", "Whole collage", [["1:1", "Square"], ["4:5", "Portrait 4:5"], ["9:16", "Story 9:16"], ["16:9", "Wide 16:9"], ["3:2", "3:2"]]), { kind: "text", placeholder: "W:H", default: "2:1" }), when: { key: "layout", is: ["big-left", "big-top", "template"] } } as Opt,
    { ...rg("big", "Big photo takes", 60, 30, 80, 1, "%"), when: { key: "layout", is: ["big-left", "big-top"] } },
    rg("gap", "Gap", 12, 0, 80, 1, "px"), rg("r", "Corner radius", 12, 0, 100, 1, "px"), col("bg", "Background", "#ffffff"),
    { ...tog("shadow", "Drop shadow under each photo"), help: "Looks best with a gap of 16 px or more." },
    ...imgFmt("Save as", "jpeg"),
  ], run: async ({ files, o }) => {
    if (!files.length) return { error: km("Add photos.") };
    const imgs = await Promise.all(files.map(decode)), n = imgs.length, gap = num(o.gap, 12);
    // Each cell as [x, y, w, h] in pixels, then the photo fills (or, for mosaic, fits) it.
    let W = 0, H = 0, cells: [number, number, number, number][] = [], extra = "";
    const L = String(o.layout || "grid");
    if (L === "grid" || L === "row" || L === "column") {
      const cols = L === "row" ? n : L === "column" ? 1 : +o.cols || Math.ceil(Math.sqrt(n)), rows = Math.ceil(n / cols), cw = +o.cell, ch = cw / ratioOf(o.shape);
      W = cols * cw + (cols + 1) * gap; H = rows * ch + (rows + 1) * gap;
      cells = imgs.map((_, i) => [gap + (i % cols) * (cw + gap), gap + Math.floor(i / cols) * (ch + gap), cw, ch]);
    } else if (L === "template") {
      const t = COLLAGE_TEMPLATES.find((x) => x[0] === o.tpl) ?? COLLAGE_TEMPLATES[0], [, , tc, tr, tcells] = t;
      W = num(o.W, 2000); H = W / ratioOf(o.whole);
      const uw = (W - (tc + 1) * gap) / tc, uh = (H - (tr + 1) * gap) / tr;
      cells = tcells.map(([c0, r0, cw, rh]) => [gap + c0 * (uw + gap), gap + r0 * (uh + gap), cw * uw + (cw - 1) * gap, rh * uh + (rh - 1) * gap]);
      extra = n > cells.length ? ` · ${km("only the first {n} used (this template has {n} cells)", { n: cells.length })}` : n < cells.length ? ` · ${km("{n|one:# cell|other:# cells} left empty", { n: cells.length - n })}` : "";
    } else if (L === "big-left" || L === "big-top") {
      W = num(o.W, 2000); H = W / ratioOf(o.whole);
      const k = num(o.big, 60) / 100, rest = n - 1, left = L === "big-left";
      const bw = left && rest ? (W - 3 * gap) * k : W - 2 * gap, bh = !left && rest ? (H - 3 * gap) * k : H - 2 * gap;
      cells = [[gap, gap, bw, bh]];
      // The rest in one or two lines beside (or below) the big one.
      const lines = rest > 4 ? 2 : 1, per = Math.ceil(rest / lines);
      for (let i = 0; i < rest; i++) {
        const line = Math.floor(i / per), inLine = Math.min(per, rest - line * per), j = i - line * per;
        if (left) { const x0 = 2 * gap + bw, lw = (W - x0 - gap - (lines - 1) * gap) / lines, ch = (H - (inLine + 1) * gap) / inLine; cells.push([x0 + line * (lw + gap), gap + j * (ch + gap), lw, ch]); }
        else { const y0 = 2 * gap + bh, lh = (H - y0 - gap - (lines - 1) * gap) / lines, cw = (W - (inLine + 1) * gap) / inLine; cells.push([gap + j * (cw + gap), y0 + line * (lh + gap), cw, lh]); }
      }
    } else {
      // Mosaic: rows of photos at their own shapes, each row scaled to the full width.
      W = num(o.W, 2000);
      const target = W / Math.max(2, Math.round(Math.sqrt(n * 0.8))), inner = W - 2 * gap;
      let y = gap, row: number[] = [];
      const flush = (last: boolean) => {
        const ar = row.reduce((t, i) => t + imgs[i].width / imgs[i].height, 0), avail = inner - (row.length - 1) * gap;
        const h = last ? Math.min(target, avail / ar) : avail / ar;
        let x = gap; for (const i of row) { const w = h * (imgs[i].width / imgs[i].height); cells[i] = [x, y, w, h]; x += w + gap; }
        y += h + gap; row = [];
      };
      for (let i = 0; i < n; i++) { row.push(i); const ar = row.reduce((t, j) => t + imgs[j].width / imgs[j].height, 0); if ((inner - (row.length - 1) * gap) / ar <= target) flush(false); }
      if (row.length) flush(true);
      H = y;
    }
    const c = canvas(W, H), g = ctx(c); g.fillStyle = String(o.bg); g.fillRect(0, 0, c.width, c.height);
    if (o.shadow) {
      // Shadows first, all of them, so none falls across a neighbouring photo.
      g.save(); g.shadowColor = "rgba(0, 0, 0, 0.35)"; g.shadowBlur = Math.max(6, gap * 0.8); g.shadowOffsetY = Math.max(2, gap * 0.25); g.fillStyle = String(o.bg);
      imgs.forEach((_, i) => { const cell = cells[i]; if (cell) { roundRect(g, cell[0], cell[1], cell[2], cell[3], +o.r); g.fill(); } });
      g.restore();
    }
    imgs.forEach((im0, i) => { const cell = cells[i]; if (!cell) return; const [x, y, cw, ch] = cell, s = Math.max(cw / im0.width, ch / im0.height), w = im0.width * s, h = im0.height * s; g.save(); roundRect(g, x, y, cw, ch, +o.r); g.clip(); g.drawImage(resample(im0, w, h), x + (cw - w) / 2, y + (ch - h) / 2); g.restore(); });
    const f = (o.fmt as Fmt) || "jpeg";
    return { image: await encode(c, f, num(o.q, 0.92), true, encFrom(o)), name: `collage.${extOf(f)}`, note: `${km("{n|one:# photo|other:# photos}", { n })} · ${Math.round(W)} × ${Math.round(H)} px${extra}` };
  } }),
  raw({ slug: "contact-sheet", name: "Contact Sheet", desc: "Thumbnails of many images with file names, on one page or as a PDF", input: "files", accept: ACCEPT, opts: [
    nm("cols", "Columns", 5, 1, 12), nm("thumb", "Thumbnail size", 240, 60, 800, 1, "px"),
    { ...sel("fit", "Thumbnails", [["contain", "Whole picture"], ["cover", "Fill the square (crops)"]]) },
    tog("names", "Show file names", true), { ...tog("info", "Also show pixel size and file size"), when: { key: "names", is: [true] } },
    tx("title", "Title (top of the sheet)", ""),
    { ...nm("perpage", "Rows per sheet (0 = all on one)", 0, 0, 50), help: "Long sets split into several sheets (a ZIP, or pages of one PDF)." },
    col("bg", "Background", "#ffffff"), col("fg", "Text colour", "#374151"),
    ...imgFmt("Save as", "jpeg", [["pdf", "PDF (one sheet per page)"]]),
  ], run: async ({ files, o, progress }) => {
    if (!files.length) return { error: km("Add some images.") };
    const cols = Math.max(1, Math.round(+o.cols)), T = Math.max(1, Math.round(+o.thumb)), info = !!o.names && !!o.info, lab = o.names ? (info ? 40 : 22) : 0, gap = 16;
    const title = String(o.title || "").trim(), top = title ? 48 : 0, total = Math.ceil(files.length / cols), per = Math.round(+o.perpage) > 0 ? Math.round(+o.perpage) : total;
    const sheets: Cv[] = [];
    for (let s = 0; s < Math.ceil(total / per); s++) {
      const rows = Math.min(per, total - s * per), c = canvas(cols * (T + gap) + gap, top + rows * (T + lab + gap) + gap), g = ctx(c);
      g.fillStyle = String(o.bg); g.fillRect(0, 0, c.width, c.height); g.fillStyle = String(o.fg);
      if (title) { g.font = `600 22px ${FONT}`; g.textAlign = "left"; g.textBaseline = "middle"; g.fillText(Math.ceil(total / per) > 1 ? `${title} (${s + 1})` : title, gap, gap + 16); }
      g.textAlign = "center"; g.textBaseline = "alphabetic";
      for (let r = 0; r < rows * cols; r++) {
        const i = s * per * cols + r;
        if (i >= files.length) break;
        const im0 = await decode(files[i]), x = gap + (r % cols) * (T + gap), y = top + gap + Math.floor(r / cols) * (T + lab + gap);
        if (o.fit === "cover") { const k = Math.max(T / im0.width, T / im0.height), sw = T / k, sh = T / k; g.drawImage(resample(im0, im0.width * k, im0.height * k), ((im0.width - sw) / 2) * k, ((im0.height - sh) / 2) * k, T, T, x, y, T, T); }
        else { const k = Math.min(T / im0.width, T / im0.height), w = im0.width * k, h = im0.height * k; g.drawImage(resample(im0, w, h), x + (T - w) / 2, y + (T - h) / 2); }
        if (o.names) {
          g.font = `12px ${FONT}`;
          let nmx = files[i].name; while (g.measureText(nmx).width > T && nmx.length > 4) nmx = nmx.slice(0, -4) + "…";
          g.fillText(nmx, x + T / 2, y + T + 16);
          if (info) { g.font = `11px ${FONT}`; g.globalAlpha = 0.7; g.fillText(`${im0.width} × ${im0.height} · ${bytes(files[i].size)}`, x + T / 2, y + T + 32); g.globalAlpha = 1; }
        }
        im0.close?.();
        progress((i + 1) / files.length);
      }
      sheets.push(c);
    }
    const note = km("{n|one:# picture|other:# pictures} on {s|one:# sheet|other:# sheets}", { n: files.length, s: sheets.length });
    if (o.fmt === "pdf") {
      const { PDFDocument } = await import("pdf-lib");
      const doc = await PDFDocument.create();
      for (const c of sheets) { const jpg = await doc.embedJpg(new Uint8Array(await (await encode(c, "jpeg", 0.9)).arrayBuffer())); doc.addPage([c.width * 0.75, c.height * 0.75]).drawImage(jpg, { x: 0, y: 0, width: c.width * 0.75, height: c.height * 0.75 }); }
      doc.setTitle(title || "Contact sheet");
      return { pdf: new Blob([(await doc.save()) as BlobPart], { type: "application/pdf" }), name: "contact-sheet.pdf", note };
    }
    const f = o.fmt as Fmt, ext = extOf(f), blobs = await Promise.all(sheets.map((c) => encode(c, f, num(o.q, 0.9), true, encFrom(o))));
    if (blobs.length === 1) return { image: blobs[0], name: `contact-sheet.${ext}`, note };
    return { files: blobs.map((blob, i) => ({ name: `contact-sheet-${String(i + 1).padStart(String(blobs.length).length, "0")}.${ext}`, blob })), zip: "contact-sheets.zip", note };
  } }),
  raw({ slug: "split-scanned-photos", name: "Split Scanned Photos", desc: "Several photos scanned together? Find each one and save it as its own file, or crop the areas you type", keywords: "multi crop scan several photos flatbed extract crop many areas", input: "file", accept: ACCEPT, opts: [
    sel("mode", "Find", [["auto", "The photos automatically"], ["areas", "Areas I type"]]),
    { ...sel("bgk", "Scanner background", [["auto", "Work it out from the corners"], ["white", "White"], ["own", "My colour"]]), when: { key: "mode", is: ["auto"] } },
    { ...col("bg", "Background colour", "#ffffff"), when: { key: "bgk", is: ["own"] } },
    { ...rg("tol", "Tolerance", 40, 5, 120), when: { key: "mode", is: ["auto"] }, help: "How different from the background a pixel has to be to count as photo. Raise it for a noisy or tinted scan." },
    { ...rg("min", "Smallest photo", 2, 0.5, 30, 0.5, "%"), when: { key: "mode", is: ["auto"] }, help: "Of the whole scan; smaller marks (dust, a staple) are ignored." },
    { ...ta("areas", "Areas: left, top, width, height (one per line)", "0, 0, 50%, 50%\n50%, 50%, 50%, 50%", 4), when: { key: "mode", is: ["areas"] }, help: "Pixels, or percent with %. Each line becomes its own file." } as Opt,
    { ...nm("pad", "Margin", 0, -50, 200, 1, "px"), help: "Added around each crop; minus trims inside the edges." },
    ...imgFmt("Save as", "jpeg"),
  ], run: async ({ files, o }) => {
    const img = await decode(files[0]), W = img.width, H = img.height, base = files[0].name.replace(/\.[^.]+$/, "");
    const rects: [number, number, number, number][] = [];
    if (o.mode === "areas") {
      const lines = String(o.areas ?? "").split(/\n/).map((l) => l.trim()).filter(Boolean);
      for (const [n, l] of lines.entries()) {
        const v = l.split(/[,;\s]+/).filter(Boolean);
        if (v.length !== 4) return { error: km("Line {n} needs four values (left, top, width, height): \"{line}\".", { n: n + 1, line: l }) };
        const q = v.map((x, i) => { const pc = /%$/.test(x), k = parseFloat(x); return Number.isFinite(k) ? (pc ? (k / 100) * (i % 2 ? H : W) : k) : NaN; });
        if (q.some((x) => !Number.isFinite(x) || x < 0) || q[2] < 1 || q[3] < 1) return { error: km("Line {n} has a value that isn't a size: \"{line}\".", { n: n + 1, line: l }) };
        rects.push(q as [number, number, number, number]);
      }
      if (!rects.length) return { error: km("Type at least one area.") };
    } else {
      // Work on a small copy: mark what differs from the background, close small gaps, then find each blob.
      const k = Math.min(1, 800 / Math.max(W, H)), w = Math.max(1, Math.round(W * k)), h = Math.max(1, Math.round(H * k)), d = pixels(resample(img, w, h)).data;
      let bgc: number[];
      if (o.bgk === "white") bgc = [255, 255, 255];
      else if (o.bgk === "own") { const n = parseInt(String(o.bg).slice(1), 16); bgc = [(n >> 16) & 255, (n >> 8) & 255, n & 255]; }
      else { const at = (x: number, y: number) => [d[(y * w + x) * 4], d[(y * w + x) * 4 + 1], d[(y * w + x) * 4 + 2]], cs = [at(1, 1), at(w - 2, 1), at(1, h - 2), at(w - 2, h - 2)]; bgc = [0, 1, 2].map((c) => cs.map((p) => p[c]).sort((a, b) => a - b)[1]); }
      const tol = num(o.tol, 40);
      let m = new Uint8Array(w * h);
      for (let i = 0; i < w * h; i++) m[i] = Math.max(Math.abs(d[i * 4] - bgc[0]), Math.abs(d[i * 4 + 1] - bgc[1]), Math.abs(d[i * 4 + 2] - bgc[2])) > tol ? 1 : 0;
      // Closing (grow then shrink by 2 px): pale patches inside a photo don't split it in two.
      const grow = (src: Uint8Array, v: number) => { const out = new Uint8Array(src); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { if (src[y * w + x] === v) continue; for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) { const xx = x + dx, yy = y + dy; if (xx >= 0 && yy >= 0 && xx < w && yy < h && src[yy * w + xx] === v) { out[y * w + x] = v; dy = 3; break; } } } return out; };
      m = grow(grow(m, 1), 0);
      const seen = new Uint8Array(w * h), minA = (num(o.min, 2) / 100) * w * h, stack: number[] = [];
      for (let s0 = 0; s0 < w * h; s0++) {
        if (!m[s0] || seen[s0]) continue;
        let x0 = w, y0 = h, x1 = 0, y1 = 0, n = 0; stack.push(s0); seen[s0] = 1;
        while (stack.length) { const p = stack.pop()!, x = p % w, y = (p / w) | 0; n++; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; for (const q of [p - 1, p + 1, p - w, p + w]) if (q >= 0 && q < w * h && !seen[q] && m[q] && Math.abs((q % w) - x) <= 1) { seen[q] = 1; stack.push(q); } }
        if ((x1 - x0 + 1) * (y1 - y0 + 1) >= minA && n >= minA * 0.3) rects.push([x0 / k, y0 / k, (x1 - x0 + 1) / k, (y1 - y0 + 1) / k]);
      }
      if (!rects.length) return { error: km("Found no photos on this scan. Try a lower tolerance, a smaller \"Smallest photo\", or set the background colour.") };
      // Reading order: top to bottom, then left to right within a row.
      rects.sort((a, b) => (Math.abs(a[1] - b[1]) < Math.min(a[3], b[3]) / 2 ? a[0] - b[0] : a[1] - b[1]));
    }
    const pad = num(o.pad, 0), f = o.fmt as Fmt, out: OutFile[] = [];
    for (const [i, [x, y, rw, rh]] of rects.entries()) {
      const x0 = Math.max(0, Math.round(x - pad)), y0 = Math.max(0, Math.round(y - pad)), x1 = Math.min(W, Math.round(x + rw + pad)), y1 = Math.min(H, Math.round(y + rh + pad));
      if (x1 - x0 < 1 || y1 - y0 < 1) continue;
      const c = canvas(x1 - x0, y1 - y0); ctx(c).drawImage(img, x0, y0, x1 - x0, y1 - y0, 0, 0, x1 - x0, y1 - y0);
      out.push({ name: `${base}-${String(i + 1).padStart(String(rects.length).length, "0")}.${extOf(f, files[0].name)}`, blob: await encode(c, f, num(o.q, 0.92), true, encFrom(o, files[0])) });
    }
    if (!out.length) return { error: km("Every area falls outside the picture.") };
    return { files: out, zip: `${base}-photos.zip`, note: o.mode === "areas" ? km("{n|one:# area|other:# areas} from {w} × {h} px", { n: out.length, w: W, h: H }) : km("{n|one:# photo|other:# photos} from {w} × {h} px", { n: out.length, w: W, h: H }) };
  } }),
  raw({ slug: "split-image", name: "Split Image into Grid", desc: "Cut an image into tiles: a grid, tiles of an exact pixel size, or an Instagram carousel (square or 4:5) that swipes as one panorama", featured: true, keywords: "instagram grid carousel tiles slice panorama", input: "file", accept: ACCEPT, opts: [
    sel("by", "Split by", [["grid", "Columns and rows"], ["size", "Tile size in pixels"], ["carousel", "Instagram carousel (panorama)"]]),
    { ...nm("cols", "Columns", 3, 1, 20), when: { key: "by", is: ["grid"] } }, { ...nm("rows", "Rows", 1, 1, 20), when: { key: "by", is: ["grid"] } },
    { ...nm("tw", "Tile width", 512, 8, 10000, 1, "px"), when: { key: "by", is: ["size"] } }, { ...nm("th", "Tile height", 512, 8, 10000, 1, "px"), when: { key: "by", is: ["size"] }, help: "Tiles at the right and bottom edges are smaller when the picture doesn't divide evenly." },
    { ...nm("slides", "Slides", 3, 2, 20), when: { key: "by", is: ["carousel"] } },
    { ...sel("slide", "Slide shape", [["1080x1350", "Portrait 4:5 (1080 × 1350)"], ["1080x1080", "Square (1080 × 1080)"], ["1080x566", "Landscape (1080 × 566)"]]), when: { key: "by", is: ["carousel"] }, help: "The picture is cropped from the centre to fit the slides side by side." },
    { ...nm("overlap", "Overlap", 0, 0, 500, 1, "px"), when: { key: "by", is: ["grid", "size"] }, help: "Each tile takes this much of its neighbours too (for printing or stitching)." },
    ...imgFmt("Save as", "jpeg"),
  ], run: async ({ files, o, progress }) => {
    const img = await decode(files[0]), f = (o.fmt as Fmt) || "jpeg", out: { name: string; blob: Blob }[] = [];
    let src: CanvasImageSource & { width: number; height: number } = img, xs: number[] = [], ys: number[] = [];
    if (o.by === "carousel") {
      const [sw, sh] = String(o.slide).split("x").map(Number), n = Math.max(2, num(o.slides, 3)), W = sw * n, H = sh;
      const s = Math.max(W / img.width, H / img.height), big = resizeWith(img, img.width * s, img.height * s, "lanczos"), c = canvas(W, H);
      ctx(c).drawImage(big, Math.round((W - big.width) / 2), Math.round((H - big.height) / 2)); src = c;
      xs = Array.from({ length: n + 1 }, (_, i) => i * sw); ys = [0, H];
    } else if (o.by === "size") {
      const tw = Math.max(8, num(o.tw, 512)), th = Math.max(8, num(o.th, 512));
      for (let x = 0; x < img.width; x += tw) xs.push(x); xs.push(img.width);
      for (let y = 0; y < img.height; y += th) ys.push(y); ys.push(img.height);
      if (xs.length * ys.length > 2500) return { error: km("That makes {n} tiles; pick a bigger tile size (2,500 at most).", { n: (xs.length - 1) * (ys.length - 1) }) };
    } else {
      const cols = Math.max(1, num(o.cols, 3)), rows = Math.max(1, num(o.rows, 1));
      xs = Array.from({ length: cols + 1 }, (_, i) => (i * img.width) / cols); ys = Array.from({ length: rows + 1 }, (_, i) => (i * img.height) / rows);
    }
    const ov = o.by === "carousel" ? 0 : num(o.overlap, 0), R = ys.length - 1, C = xs.length - 1, pad = (n: number) => String(n).padStart(String(Math.max(R, C)).length, "0");
    for (let r = 0; r < R; r++) for (let c0 = 0; c0 < C; c0++) {
      const x0 = Math.max(0, xs[c0] - ov), y0 = Math.max(0, ys[r] - ov), x1 = Math.min(src.width, xs[c0 + 1] + ov), y1 = Math.min(src.height, ys[r + 1] + ov);
      const c = canvas(x1 - x0, y1 - y0); ctx(c).drawImage(src, x0, y0, x1 - x0, y1 - y0, 0, 0, c.width, c.height);
      out.push({ name: rename(files[0].name, extOf(f), o.by === "carousel" ? `-slide-${pad(c0 + 1)}` : `-${pad(r + 1)}-${pad(c0 + 1)}`), blob: await encode(c, f, num(o.q, 0.92), true, encFrom(o)) });
      progress(out.length / (R * C));
    }
    return { files: out, zip: "tiles.zip", note: o.by === "carousel" ? km("{n} slides: post them in order and they swipe as one picture.", { n: out.length }) : o.by === "grid" && R === 1 ? km("{n} tiles. Instagram grids post from the last tile to the first.", { n: out.length }) : km("{n|one:# tile|other:# tiles}", { n: out.length }) };
  } }),
  raw({ slug: "sprite-sheet-generator", name: "Sprite Sheet Generator", desc: "Pack icons or frames into one sprite sheet, with CSS and a JSON atlas for game engines", keywords: "texture atlas packer phaser pixi css sprites", input: "files", accept: ACCEPT, opts: [
    sel("layout", "Layout", [["grid", "Grid"], ["pack", "Packed tight (mixed sizes)"], ["row", "One row"], ["col", "One column"]]),
    { ...nm("cols", "Columns (0 = auto)", 0, 0, 50), when: { key: "layout", is: ["grid"] } },
    { ...nm("pad", "Padding", 2, 0, 50, 1, "px"), help: "Space around each sprite, so neighbours don't bleed in when scaled." },
    { ...tog("trim", "Trim see-through edges"), help: "Saves space. The JSON keeps where each sprite sat in its original, so game engines place it right; the CSS uses the trimmed size." },
    { ...tog("pow2", "Sheet size a power of two (512, 1024 …)"), help: "Some game engines and older graphics cards need it." },
    { ...sel("retina", "Pictures are", [["1", "Normal size"], ["2", "@2x (CSS shows them at half size)"], ["3", "@3x (CSS shows them at a third)"]]), help: "For sharp icons on high-density screens." },
    tx("prefix", "CSS class prefix", "sprite"),
    sel("data", "Also make", [["both", "CSS and JSON atlas"], ["css", "CSS"], ["json", "JSON atlas (Phaser, PixiJS, TexturePacker hash)"]]),
    ...imgFmt("Save as", "png"),
  ], run: async ({ files, o }) => {
    if (!files.length) return { error: km("Add some images.") };
    const pad = Math.max(0, num(o.pad, 2)), f = o.fmt as Fmt, ext = extOf(f), sheet = `sprite.${ext}`;
    type S = { name: string; cls: string; img: Src; sx: number; sy: number; w: number; h: number; ow: number; oh: number; x: number; y: number };
    const used = new Map<string, number>();
    const sprites: S[] = [];
    for (const file of files) {
      const img = await decode(file);
      let sx = 0, sy = 0, w = img.width, h = img.height;
      if (o.trim) {
        // The smallest box holding every pixel that isn't fully see-through.
        const d = pixels(draw(img)).data;
        let x0 = w, y0 = h, x1 = -1, y1 = -1;
        for (let y = 0; y < img.height; y++) for (let x = 0; x < img.width; x++) if (d[(y * img.width + x) * 4 + 3]) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
        if (x1 < 0) { w = 1; h = 1; } else { sx = x0; sy = y0; w = x1 - x0 + 1; h = y1 - y0 + 1; }
      }
      const base = file.name.replace(/\.[^.]+$/, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "sprite", k = (used.get(base) ?? 0) + 1;
      used.set(base, k);
      sprites.push({ name: file.name, cls: k > 1 ? `${base}-${k}` : base, img, sx, sy, w, h, ow: img.width, oh: img.height, x: 0, y: 0 });
    }
    // Place them; each takes its size plus padding on every side.
    const cw = (s: S) => s.w + 2 * pad, ch = (s: S) => s.h + 2 * pad;
    let W = 0, H = 0;
    if (o.layout === "row" || o.layout === "col") {
      let p = 0;
      for (const s of sprites) { if (o.layout === "row") { s.x = p + pad; s.y = pad; p += cw(s); } else { s.x = pad; s.y = p + pad; p += ch(s); } }
      W = o.layout === "row" ? p : Math.max(...sprites.map(cw)); H = o.layout === "row" ? Math.max(...sprites.map(ch)) : p;
    } else if (o.layout === "pack") {
      // Shelves: tallest first, left to right, a new shelf when the row is full. The width aims for a square sheet.
      const area = sprites.reduce((a, s) => a + cw(s) * ch(s), 0), maxW = Math.max(...sprites.map(cw)), lim = Math.max(maxW, Math.ceil(Math.sqrt(area) * 1.1));
      let x = 0, y = 0, shelf = 0;
      for (const s of [...sprites].sort((a, b) => ch(b) - ch(a) || cw(b) - cw(a))) {
        if (x + cw(s) > lim) { x = 0; y += shelf; shelf = 0; }
        s.x = x + pad; s.y = y + pad; x += cw(s); shelf = Math.max(shelf, ch(s)); W = Math.max(W, x);
      }
      H = y + shelf;
    } else {
      const cols = Math.round(+o.cols) || Math.ceil(Math.sqrt(sprites.length)), w0 = Math.max(...sprites.map(cw)), h0 = Math.max(...sprites.map(ch));
      sprites.forEach((s, i) => { s.x = (i % cols) * w0 + pad; s.y = Math.floor(i / cols) * h0 + pad; });
      W = Math.min(cols, sprites.length) * w0; H = Math.ceil(sprites.length / cols) * h0;
    }
    if (o.pow2) { const p2 = (v: number) => 2 ** Math.ceil(Math.log2(Math.max(1, v))); W = p2(W); H = p2(H); }
    const c = canvas(W, H), g = ctx(c);
    for (const s of sprites) g.drawImage(s.img, s.sx, s.sy, s.w, s.h, s.x, s.y, s.w, s.h);
    const r = Math.max(1, num(o.retina, 1)), px = (v: number) => `${+(v / r).toFixed(3)}px`, p = String(o.prefix || "sprite").trim() || "sprite";
    const css = [`.${p} { background-image: url(${sheet}); background-repeat: no-repeat; display: inline-block;${r > 1 ? ` background-size: ${px(W)} ${px(H)};` : ""} }`,
      ...sprites.map((s) => `.${p}-${s.cls} { width: ${px(s.w)}; height: ${px(s.h)}; background-position: ${s.x ? `-${px(s.x)}` : "0"} ${s.y ? `-${px(s.y)}` : "0"}; }`)].join("\n");
    const frames: Record<string, unknown> = {};
    for (const s of sprites) frames[s.name] = { frame: { x: s.x, y: s.y, w: s.w, h: s.h }, rotated: false, trimmed: s.w !== s.ow || s.h !== s.oh, spriteSourceSize: { x: s.sx, y: s.sy, w: s.w, h: s.h }, sourceSize: { w: s.ow, h: s.oh } };
    const json = JSON.stringify({ frames, meta: { app: "AllKit Sprite Sheet Generator", version: "1.0", image: sheet, format: "RGBA8888", size: { w: W, h: H }, scale: String(1 / r) } }, null, 2);
    const parts: Out[] = [{ image: await encode(c, f, num(o.q, 0.92), true, encFrom(o)), name: sheet, note: `${km("{n|one:# sprite|other:# sprites}", { n: sprites.length })} · ${W} × ${H} px` }];
    if (o.data !== "json") parts.push({ text: css, lang: "css", name: "sprite.css" });
    if (o.data !== "css") parts.push({ text: json, lang: "json", name: "sprite.json" });
    return { parts };
  } }),
  // ---- Animation
  raw({ slug: "gif-maker", name: "GIF Maker", desc: "Turn photos into an animated GIF", featured: true, keywords: "animated gif from images", input: "files", accept: ACCEPT, live: false, opts: [nm("delay", "Frame time", 500, 20, 10000, 10, "ms"), nm("w", "Width", 480, 16, 1600, 1, "px"), sel("fit", "Fit", [["cover", "Fill and crop"], ["contain", "Fit inside"]]), tog("dither", "Dither (smoother gradients, larger file)", true), tog("boomerang", "Boomerang (play back and forth)"), nm("loop", "Loops (0 = forever)", 0, 0, 100)], run: async ({ files, o, progress }) => {
    if (!files.length) return { error: km("Add images.") };
    const imgs = await Promise.all(files.map(decode)), W = +o.w, H = Math.round((W * imgs[0].height) / imgs[0].width);
    let frames = imgs.map((im0) => { const c = canvas(W, H), g = ctx(c); g.fillStyle = "#fff"; g.fillRect(0, 0, W, H); const s = o.fit === "cover" ? Math.max(W / im0.width, H / im0.height) : Math.min(W / im0.width, H / im0.height); const w = im0.width * s, h = im0.height * s; g.drawImage(resample(im0, w, h), (W - w) / 2, (H - h) / 2); return { data: g.getImageData(0, 0, W, H).data, w: W, h: H, delay: +o.delay }; });
    if (o.boomerang && frames.length > 2) frames = [...frames, ...frames.slice(1, -1).reverse()];
    progress(0.5);
    const { encodeGif } = await import("./lib/gif");
    const blob = encodeGif(frames, { loop: +o.loop, dither: !!o.dither });
    return { image: blob, name: "animation.gif", note: `${km("{n|one:# frame|other:# frames}", { n: frames.length })} · ${bytes(blob.size)}` };
  } }),
  raw({ slug: "gif-to-frames", name: "GIF to Frames", desc: "Split an animated GIF, WebP or APNG into frames: all of them, a range, or every few", input: "file", accept: ".gif,.webp,.png,.apng,image/gif,image/webp,image/apng", live: false, actionLabel: "Extract frames", opts: [...imgFmt("Save frames as", "png"), nm("from", "From frame", 1, 1, 100000), nm("to", "To frame (0 = last)", 0, 0, 100000), nm("step", "Keep every", 1, 1, 1000, 1, "frame(s)"), tog("sheet", "Also make one sprite sheet of them")], run: async ({ files, o, progress }) => {
    const { frames, delays, total } = await grabFrames(files[0]);
    const a = Math.max(1, num(o.from, 1)) - 1, b = Math.min(frames.length, num(o.to, 0) || frames.length), step = Math.max(1, num(o.step, 1));
    if (a >= b) return { error: km("The file has {n|one:# frame|other:# frames}; “From” must be below “To”.", { n: frames.length }) };
    const pick: number[] = []; for (let i = a; i < b; i += step) pick.push(i);
    const f = (o.fmt as Fmt) || "png", ext = f === "jpeg" ? "jpg" : f, out: { name: string; blob: Blob }[] = [];
    for (let k = 0; k < pick.length; k++) { const i = pick[k]; out.push({ name: `frame-${String(i + 1).padStart(String(total).length < 3 ? 3 : String(total).length, "0")}.${ext}`, blob: await encode(draw(frames[i]), f, num(o.q, 0.92), true, encFrom(o)) }); progress((k + 1) / pick.length); }
    if (o.sheet && pick.length) { const w = frames[0].width, h = frames[0].height, cols = Math.ceil(Math.sqrt(pick.length)), rows = Math.ceil(pick.length / cols), scale = Math.min(1, 8192 / Math.max(cols * w, rows * h)); const c = canvas(Math.round(cols * w * scale), Math.round(rows * h * scale)), g = ctx(c); pick.forEach((i, k) => g.drawImage(frames[i], (k % cols) * w * scale, Math.floor(k / cols) * h * scale, w * scale, h * scale)); out.push({ name: `sprite-sheet-${cols}x${rows}.png`, blob: await encode(c, "png") }); }
    return { files: out, zip: "frames.zip", note: total > frames.length ? km("{a} of {b} frames, {s} s in all (the file has {total}; only the first {b} fit in this device's memory)", { a: pick.length, b: frames.length, s: fmt(delays.reduce((x, y) => x + y, 0) / 1000, 2), total }) : km("{a} of {b} frames, {s} s in all", { a: pick.length, b: frames.length, s: fmt(delays.reduce((x, y) => x + y, 0) / 1000, 2) }) };
  } }),
  raw({ slug: "gif-speed-changer", name: "GIF Speed Changer", desc: "Speed up, slow down or reverse an animated GIF", input: "file", accept: ".gif,image/gif,.webp,image/webp", live: false, opts: [rg("speed", "Speed", 1.5, 0.1, 5, 0.05, "×"), tog("reverse", "Reverse"), nm("w", "Width (0 = keep)", 0, 0, 1600, 1, "px")], run: async ({ files, o }) => {
    const { frames, delays, total } = await grabFrames(files[0]);
    const W = +o.w || frames[0].width, H = Math.round((W * frames[0].height) / frames[0].width);
    let fr = frames.map((f, i) => ({ data: ctx(resample(f, W, H)).getImageData(0, 0, W, H).data, w: W, h: H, delay: Math.max(20, (delays[i] || 100) / +o.speed) }));
    if (o.reverse) fr = fr.reverse();
    const { encodeGif } = await import("./lib/gif");
    const blob = encodeGif(fr, { dither: false });
    return { image: blob, name: rename(files[0].name, "gif", "-edited"), note: `${km("{n|one:# frame|other:# frames}", { n: fr.length })} · ${bytes(blob.size)}${total > frames.length ? ` ${km("(the first {n} of {total}: more would not fit in this device's memory)", { n: frames.length, total })}` : ""}` };
  } }),
  // ---- Icons
  raw({ slug: "favicon-generator", name: "Favicon Generator", desc: "favicon.ico, favicon.svg (with a dark-mode look), PNG sizes, Apple touch icon, a maskable Android icon, Windows tiles and the web manifest, with the HTML to paste", featured: true, input: "file", accept: ACCEPT, opts: [
    tx("name", "Site name", "My Site"), col("theme", "Theme colour", "#ffffff"), rg("pad", "Padding", 0, 0, 30, 1, "%"), tog("round", "Rounded"),
    sel("ico", "Sizes in favicon.ico", [["s", "16, 32, 48"], ["l", "16 to 256"]]), tx("extra", "More PNG sizes (px, comma-separated)", "", "64, 128, 256"),
    { ...tog("svg", "favicon.svg too (sharp at every size)", true), group: "Extras" },
    { ...sel("dark", "In dark mode, favicon.svg shows", [["same", "The same icon"], ["invert", "Inverted colours"], ["white", "All white (for dark logos)"]]), group: "Extras", when: { key: "svg", is: [true] }, help: "Browsers with a dark tab bar switch to this look." },
    { ...tog("maskable", "Maskable Android icon (logo kept inside the safe circle)", true), group: "Extras" },
    { ...tog("tiles", "Windows tiles (mstile and browserconfig.xml)"), group: "Extras" },
  ], run: async ({ files, o }) => {
    const img = await decode(files[0]);
    // Typed sizes: whole pixels from 8 to 2048, each once, the standard ones left out.
    const std = new Set([16, 32, 180, 192, 512]);
    const extra = [...new Set(String(o.extra ?? "").split(/[\s,;x×]+/).map((v) => Math.round(+v)).filter((v) => v >= 8 && v <= 2048 && !std.has(v)))].sort((a, b) => a - b);
    const sq = (s: number, padPct = +o.pad, fill = false) => { const c = canvas(s, s), g = ctx(c), p = (s * padPct) / 100, inner = s - 2 * p, k = Math.min(inner / img.width, inner / img.height); if (o.round && !fill) { roundRect(g, 0, 0, s, s, s * 0.22); g.clip(); } if (+o.pad || o.round || fill) { g.fillStyle = String(o.theme); g.fillRect(0, 0, s, s); } g.drawImage(resizeWith(img, img.width * k, img.height * k, "lanczos"), (s - img.width * k) / 2, (s - img.height * k) / 2); return c; };
    const big = sq(512);
    const icons = [{ src: "/android-chrome-192x192.png", sizes: "192x192", type: "image/png" }, { src: "/android-chrome-512x512.png", sizes: "512x512", type: "image/png" }];
    const files0: { name: string; blob: Blob }[] = [
      { name: "favicon.ico", blob: await ico(big, o.ico === "l" ? [16, 24, 32, 48, 64, 128, 256] : [16, 32, 48]) },
      ...(await Promise.all([[16, "favicon-16x16.png"], [32, "favicon-32x32.png"], [180, "apple-touch-icon.png"], [192, "android-chrome-192x192.png"], [512, "android-chrome-512x512.png"], ...extra.map((s) => [s, `favicon-${s}x${s}.png`])].map(async ([s, n]) => ({ name: String(n), blob: await encode(sq(+s), "png") })))),
    ];
    // Maskable: launchers crop to a circle of 80% of the width, so the logo sits inside a 56.6% square, on the theme colour.
    if (o.maskable) { files0.push({ name: "maskable-icon-512x512.png", blob: await encode(sq(512, (100 - 80 / Math.SQRT2) / 2, true), "png") }); icons.push({ src: "/maskable-icon-512x512.png", sizes: "512x512", type: "image/png", purpose: "maskable" } as (typeof icons)[number]); }
    if (o.tiles) {
      files0.push({ name: "mstile-150x150.png", blob: await encode(sq(150), "png") }, { name: "mstile-310x310.png", blob: await encode(sq(310), "png") });
      files0.push({ name: "browserconfig.xml", blob: new Blob([`<?xml version="1.0" encoding="utf-8"?>\n<browserconfig><msapplication><tile><square150x150logo src="/mstile-150x150.png"/><square310x310logo src="/mstile-310x310.png"/><TileColor>${o.theme}</TileColor></tile></msapplication></browserconfig>\n`], { type: "application/xml" }) });
    }
    if (o.svg) {
      // An SVG source goes in as it is; a picture is embedded at 256 px. Dark mode swaps in a filtered copy.
      const isSvg = /svg/.test(files[0].type) || /\.svg$/i.test(files[0].name);
      // The source's own width/height come off its root tag (a second copy would make the file invalid);
      // without a viewBox, those sizes become one so the drawing still scales to fill.
      const fitSvg = (t: string) => t.replace(/<\?xml[^>]*>/, "").replace(/<!DOCTYPE[^>]*>/i, "").replace(/<svg\b([^>]*)>/, (_m, at: string) => {
        const w = /\swidth\s*=\s*["']([\d.]+)(?:px)?["']/.exec(at)?.[1], h = /\sheight\s*=\s*["']([\d.]+)(?:px)?["']/.exec(at)?.[1];
        const rest = at.replace(/\s(?:width|height)\s*=\s*("[^"]*"|'[^']*')/g, "");
        return `<svg width="100%" height="100%"${!/\sviewBox\s*=/.test(rest) && w && h ? ` viewBox="0 0 ${w} ${h}"` : ""}${rest}>`;
      });
      const inner = isSvg ? fitSvg(await files[0].text()) :`<image width="100%" height="100%" href="data:image/png;base64,${await b64(await encode(sq(256), "png"))}"/>`;
      const filt = o.dark === "invert" ? '<filter id="d"><feColorMatrix type="matrix" values="-1 0 0 0 1 0 -1 0 0 1 0 0 -1 0 1 0 0 0 1 0"/></filter>' : o.dark === "white" ? '<filter id="d"><feColorMatrix type="matrix" values="0 0 0 0 1 0 0 0 0 1 0 0 0 0 1 0 0 0 1 0"/></filter>' : "";
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256">${filt ? `<style>@media (prefers-color-scheme: dark) { #i { filter: url(#d); } }</style><defs>${filt}</defs>` : ""}<g id="i">${inner}</g></svg>`;
      files0.push({ name: "favicon.svg", blob: new Blob([svg], { type: "image/svg+xml" }) });
    }
    files0.push({ name: "site.webmanifest", blob: new Blob([JSON.stringify({ name: o.name, short_name: o.name, icons, theme_color: o.theme, background_color: o.theme, display: "standalone" }, null, 2)], { type: "application/manifest+json" }) });
    const html = [`<link rel="icon" href="/favicon.ico" sizes="48x48">`, ...(o.svg ? [`<link rel="icon" href="/favicon.svg" type="image/svg+xml">`] : []), `<link rel="icon" type="image/png" sizes="32x32" href="/favicon-32x32.png">`, `<link rel="icon" type="image/png" sizes="16x16" href="/favicon-16x16.png">`, `<link rel="apple-touch-icon" sizes="180x180" href="/apple-touch-icon.png">`, `<link rel="manifest" href="/site.webmanifest">`, ...(o.tiles ? [`<meta name="msapplication-config" content="/browserconfig.xml">`] : []), `<meta name="theme-color" content="${o.theme}">`].join("\n");
    return { parts: [{ files: files0, zip: "favicons.zip" }, { text: html, lang: "html", name: "head.html" }] };
  } }),
  raw({ slug: "app-icon-generator", name: "App Icon Generator", desc: "Every iOS, Android, macOS and watchOS icon size from one 1024 px image", input: "file", accept: ACCEPT, opts: [tog("ios", "iOS", true), tog("android", "Android", true), tog("adaptive", "Android adaptive icon (foreground and background layers)", false), tog("macos", "macOS", false), tog("watchos", "watchOS", false), col("bg", "Background (iOS, watchOS and adaptive can't be transparent)", "#ffffff"), tx("extra", "Extra sizes (px, comma-separated)", "")], run: async ({ files, o, progress }) => {
    const extra = String(o.extra ?? "").split(/[\s,;]+/).filter(Boolean).map(Number);
    if (extra.some((n) => !Number.isInteger(n) || n < 8 || n > 4096)) return { error: km("Extra sizes are whole numbers of pixels from 8 to 4096, like 64, 300.") };
    if (!o.ios && !o.android && !o.adaptive && !o.macos && !o.watchos && !extra.length) return { error: km("Pick at least one platform, or type an extra size.") };
    const img = await decode(files[0]), out: { name: string; blob: Blob }[] = [];
    const ios = [20, 29, 40, 58, 60, 76, 80, 87, 120, 152, 167, 180, 1024], android: [string, number][] = [["mipmap-mdpi", 48], ["mipmap-hdpi", 72], ["mipmap-xhdpi", 96], ["mipmap-xxhdpi", 144], ["mipmap-xxxhdpi", 192], ["playstore", 512]];
    // Adaptive layers are 108 dp; the part always shown is the middle 72 dp, so the picture fills 66 %.
    const adaptive: [string, number][] = [["mipmap-mdpi", 108], ["mipmap-hdpi", 162], ["mipmap-xhdpi", 216], ["mipmap-xxhdpi", 324], ["mipmap-xxxhdpi", 432]];
    const macos = [16, 32, 128, 256, 512], watchos = [48, 55, 58, 66, 80, 87, 88, 92, 100, 102, 108, 172, 196, 216, 234, 258, 1024];
    const mk = (s: number, flat: boolean, fill = 1) => { const c = canvas(s, s), g = ctx(c); if (flat) { g.fillStyle = String(o.bg); g.fillRect(0, 0, s, s); } const k = fill === 1 ? Math.max(s / img.width, s / img.height) : Math.min((s * fill) / img.width, (s * fill) / img.height); g.drawImage(resample(img, img.width * k, img.height * k), (s - img.width * k) / 2, (s - img.height * k) / 2); return c; };
    const plain = (s: number) => { const c = canvas(s, s), g = ctx(c); g.fillStyle = String(o.bg); g.fillRect(0, 0, s, s); return c; };
    const jobs: [string, () => ReturnType<typeof canvas>][] = [];
    if (o.ios) for (const s of ios) jobs.push([`ios/AppIcon-${s}.png`, () => mk(s, true)]);
    if (o.android) for (const [d, s] of android) jobs.push([`android/${d}/ic_launcher.png`, () => mk(s, false)]);
    if (o.adaptive) for (const [d, s] of adaptive) { jobs.push([`android/${d}/ic_launcher_foreground.png`, () => mk(s, false, 0.66)]); jobs.push([`android/${d}/ic_launcher_background.png`, () => plain(s)]); }
    // The macOS iconset: each size at 1x and 2x (512@2x is the 1024 px one).
    if (o.macos) for (const s of macos) for (const x of [1, 2]) jobs.push([`macos/icon_${s}x${s}${x === 2 ? "@2x" : ""}.png`, () => mk(s * x, false)]);
    if (o.watchos) for (const s of watchos) jobs.push([`watchos/AppIcon-${s}.png`, () => mk(s, true)]);
    for (const s of [...new Set(extra)]) jobs.push([`extra/icon-${s}.png`, () => mk(s, false)]);
    for (let i = 0; i < jobs.length; i++) { out.push({ name: jobs[i][0], blob: await encode(jobs[i][1](), "png") }); progress((i + 1) / jobs.length); }
    const largest = Math.max(...extra, o.ios || o.macos || o.watchos ? 1024 : 0, o.android ? 512 : 0, o.adaptive ? 432 : 0);
    return { files: out, zip: "app-icons.zip", note: Math.min(img.width, img.height) < largest ? km("Your image is smaller than {n} px; the largest icons will be soft.", { n: largest }) : undefined };
  } }),
  raw({ slug: "placeholder-image", name: "Placeholder Image Generator", desc: "Dummy images of any size, or many sizes at once, with dimensions or your text, plain or wireframe-crossed, as an image, SVG or ready data URI", input: "none", opts: [
    sel("preset", "Size", [["custom", "Width and height below"], ["1200x630", "Social share 1200 × 630"], ["1920x1080", "Full HD 1920 × 1080"], ["1080x1080", "Square post 1080 × 1080"], ["1080x1920", "Story 1080 × 1920"], ["728x90", "Leaderboard ad 728 × 90"], ["300x250", "Rectangle ad 300 × 250"], ["160x600", "Skyscraper ad 160 × 600"], ["150x150", "Avatar 150 × 150"], ["list", "Several sizes (a ZIP)"]]),
    { ...nm("w", "Width", 1200, 1, 8000, 1, "px"), when: { key: "preset", is: ["custom"] } }, { ...nm("h", "Height", 630, 1, 8000, 1, "px"), when: { key: "preset", is: ["custom"] } },
    { ...tx("list", "Sizes", "1200x630, 1080x1080, 300x250"), when: { key: "preset", is: ["list"] }, help: "Width x height, comma-separated." },
    col("bg", "Background", "#e2e8f0"), col("fg", "Text", "#64748b"), tx("t", "Text (empty = size)", ""),
    { ...nm("fsz", "Text size (0 = automatic)", 0, 0, 2000, 1, "px") },
    sel("style", "Look", [["plain", "Plain"], ["cross", "Crossed (wireframe)"], ["stripes", "Diagonal stripes"], ["grid", "Grid"]]), tog("border", "Border"),
    ...imgFmt("Format", "png", [["svg", "SVG"]]),
    { ...tog("uri", "Also give the data URI and <img> tag"), help: "Paste it straight into HTML or CSS, no file needed." },
  ], run: async ({ o }) => {
    const sizes: [number, number][] = o.preset === "list" ? String(o.list || "").split(/[,;\n]+/).map((x) => x.trim().match(/^(\d+)\s*[x×*]\s*(\d+)$/i)).filter((m): m is RegExpMatchArray => !!m).map((m) => [+m[1], +m[2]])
      : o.preset && o.preset !== "custom" ? [String(o.preset).split("x").map(Number) as [number, number]] : [[Math.round(+o.w), Math.round(+o.h)]];
    if (!sizes.length) return { error: km("Type the sizes as width x height, like 1200x630, 300x250.") };
    const bad = sizes.find(([w, h]) => !(w >= 1 && h >= 1 && w <= 8000 && h <= 8000));
    if (bad) return { error: km("{w} × {h} is outside 1 to 8000 px.", { w: bad[0], h: bad[1] }) };
    const svg = o.fmt === "svg", f = o.fmt as Fmt, esc = (x: string) => x.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
    const one = async (w: number, h: number) => {
      const t = String(o.t) || `${w} × ${h}`, fs = num(o.fsz, 0) || Math.max(10, Math.min(w, h) / 8), bg = String(o.bg), fg = String(o.fg), sw = Math.max(1, Math.round(Math.min(w, h) / 200));
      if (svg) {
        const deco = o.style === "cross" ? `<path d="M0 0L${w} ${h}M${w} 0L0 ${h}" stroke="${fg}" stroke-opacity=".35" stroke-width="${sw}"/>`
          : o.style === "stripes" ? `<defs><pattern id="p" width="24" height="24" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="12" height="24" fill="${fg}" fill-opacity=".12"/></pattern></defs><rect width="100%" height="100%" fill="url(#p)"/>`
          : o.style === "grid" ? `<defs><pattern id="p" width="40" height="40" patternUnits="userSpaceOnUse"><path d="M40 0H0V40" fill="none" stroke="${fg}" stroke-opacity=".25"/></pattern></defs><rect width="100%" height="100%" fill="url(#p)"/>` : "";
        const border = o.border ? `<rect x="${sw / 2}" y="${sw / 2}" width="${w - sw}" height="${h - sw}" fill="none" stroke="${fg}" stroke-width="${sw}"/>` : "";
        const text = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><rect width="100%" height="100%" fill="${bg}"/>${deco}${border}<text x="50%" y="50%" fill="${fg}" font-family="system-ui,sans-serif" font-size="${fs}" font-weight="600" text-anchor="middle" dominant-baseline="middle">${esc(t)}</text></svg>`;
        return { blob: new Blob([text], { type: "image/svg+xml" }), svg: text, name: `placeholder-${w}x${h}.svg` };
      }
      const c = canvas(w, h), g = ctx(c); g.fillStyle = bg; g.fillRect(0, 0, w, h);
      g.strokeStyle = fg; g.fillStyle = fg; g.lineWidth = sw;
      if (o.style === "cross") { g.globalAlpha = 0.35; g.beginPath(); g.moveTo(0, 0); g.lineTo(w, h); g.moveTo(w, 0); g.lineTo(0, h); g.stroke(); }
      else if (o.style === "stripes") { g.globalAlpha = 0.12; g.save(); g.beginPath(); g.rect(0, 0, w, h); g.clip(); for (let x = -h; x < w + h; x += 34) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x + 8.5, 0); g.lineTo(x + 8.5 - h, h); g.lineTo(x - h, h); g.closePath(); g.fill(); } g.restore(); }
      else if (o.style === "grid") { g.globalAlpha = 0.25; g.lineWidth = 1; g.beginPath(); for (let x = 40.5; x < w; x += 40) { g.moveTo(x, 0); g.lineTo(x, h); } for (let y = 40.5; y < h; y += 40) { g.moveTo(0, y); g.lineTo(w, y); } g.stroke(); g.lineWidth = sw; }
      g.globalAlpha = 1;
      if (o.border) g.strokeRect(sw / 2, sw / 2, w - sw, h - sw);
      g.font = `600 ${fs}px ${FONT}`; g.textAlign = "center"; g.textBaseline = "middle"; g.fillText(t, w / 2, h / 2);
      return { blob: await encode(c, f, num(o.q, 0.92), true, encFrom(o)), svg: "", name: `placeholder-${w}x${h}.${extOf(f)}` };
    };
    const made = [];
    for (const [w, h] of sizes) made.push(await one(w, h));
    const parts: Out[] = [];
    if (made.length === 1) parts.push(svg ? { svg: made[0].svg, name: made[0].name } : { image: made[0].blob, name: made[0].name });
    else parts.push({ files: made.map((m) => ({ name: m.name, blob: m.blob })), zip: "placeholders.zip", note: km("{n|one:# size|other:# sizes}", { n: made.length }) });
    if (o.uri) {
      const uris = await Promise.all(made.map(async (m) => {
        if (svg) return `data:image/svg+xml,${m.svg.replace(/"/g, "'").replace(/[%#<>{}]/g, (ch) => encodeURIComponent(ch))}`;
        const b = new Uint8Array(await m.blob.arrayBuffer()); let s = ""; for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
        return `data:${m.blob.type};base64,${btoa(s)}`;
      }));
      parts.push({ text: made.map((m, i) => { const [w, h] = sizes[i]; return `<img src="${uris[i]}" width="${w}" height="${h}" alt="">`; }).join("\n\n"), lang: "html", name: "placeholders.html" });
    }
    return parts.length === 1 ? parts[0] : { parts };
  } }),
  // ---- Info and data
  raw({ slug: "image-info", name: "Image Info and Metadata", desc: "Dimensions, megapixels, DPI, colour profile, transparency, every EXIF tag, GPS, histogram, main colours and a SHA-256 fingerprint; copy it all as JSON", keywords: "exif metadata color profile icc histogram hash", input: "files", accept: ACCEPT, run: async ({ files, progress }) => {
    if (!files.length) return { error: km("Add an image.") };
    const rows: (string | number)[][] = [], parts: Out[] = [], all: Record<string, unknown>[] = [];
    for (const [i, f] of files.entries()) {
      const buf = await f.arrayBuffer(), b = new Uint8Array(buf), img = await decode(f), c = draw(img), d = pixels(c).data;
      let alpha = false; for (let i = 3; i < d.length; i += 4 * 7) if (d[i] < 255) { alpha = true; break; }
      const ex = readExif(buf), g = (a: number, b0: number): number => (b0 ? g(b0, a % b0) : a), k = g(img.width, img.height);
      rows.push([f.name, `${img.width} × ${img.height}`, `${fmt((img.width * img.height) / 1e6, 2)} MP`, `${img.width / k}:${img.height / k}`, bytes(f.size), f.type || "—", readDpi(b) ?? "—", alpha ? km("Yes") : km("No"), [ex.Make, ex.Model].filter(Boolean).join(" ") || "—", (ex.DateTimeOriginal as string) ?? "—", (ex.GPSPosition as string) ?? "—"]);
      const icc = iccName(b), sha = [...new Uint8Array(await crypto.subtle.digest("SHA-256", buf))].map((x) => x.toString(16).padStart(2, "0")).join("");
      const gps = gpsOf(ex), colours = mainColours(d);
      const info = { file: f.name, width: img.width, height: img.height, bytes: f.size, type: f.type || null, dpi: readDpi(b), transparency: alpha, colourProfile: icc, sha256: sha, gps, mainColours: colours, exif: Object.fromEntries(Object.entries(ex).map(([key, v]) => [key, v instanceof Uint8Array || ArrayBuffer.isView(v) ? `${(v as Uint8Array).length} bytes` : v])) };
      all.push(info);
      if (files.length <= 5) {
        const H = [0, 1, 2, 3].map(() => new Array(64).fill(0)), step = Math.max(1, Math.floor(d.length / 4 / 400000)) * 4;
        for (let j = 0; j < d.length; j += step) { H[0][d[j] >> 2]++; H[1][d[j + 1] >> 2]++; H[2][d[j + 2] >> 2]++; H[3][Math.round(0.2126 * d[j] + 0.7152 * d[j + 1] + 0.0722 * d[j + 2]) >> 2]++; }
        const tags = Object.entries(info.exif).filter(([, v]) => v !== undefined && v !== "");
        parts.push({ stats: [[km("File"), f.name], [km("Colour profile"), icc ?? km("none (shown as sRGB)")], [km("Location"), gps ? `${fmt(gps.lat, 6)}, ${fmt(gps.lng, 6)}${gps.alt !== undefined ? ` · ${fmt(gps.alt, 0)} m` : ""}` : km("none")], ["SHA-256", sha]] });
        parts.push({ swatches: colours });
        parts.push({ svg: chart("area", Array.from({ length: 64 }, (_, x) => String(x * 4)), [{ name: km("Red"), values: H[0] }, { name: km("Green"), values: H[1] }, { name: km("Blue"), values: H[2] }, { name: km("Brightness"), values: H[3] }], km("Histogram: {name}", { name: f.name })), name: `${f.name.replace(/\.[^.]+$/, "")}-histogram.svg` });
        if (tags.length) parts.push({ table: { head: [km("EXIF tag"), km("Value")], rows: tags.map(([key, v]) => [key, Array.isArray(v) ? v.join(", ") : typeof v === "object" ? JSON.stringify(v) : String(v)]) } });
      }
      progress((i + 1) / files.length);
    }
    return { parts: [{ table: { head: [km("File"), km("Size (px)"), km("Megapixels"), km("Aspect"), km("File size"), km("Type"), "DPI", km("Transparency"), km("Camera"), km("Taken"), "GPS"], rows } }, ...parts, { text: JSON.stringify(files.length === 1 ? all[0] : all, null, 2), lang: "json", name: "image-info.json" }] };
  } }),
  raw({ slug: "change-image-dpi", name: "Change Image DPI", desc: "See each picture's DPI and print size, then set 72, 150, 300 or any DPI (or the print width you want) on JPG, PNG, WebP and TIFF without touching the pixels", keywords: "dpi ppi 300 dpi print size cm inches tiff webp", input: "files", accept: ".jpg,.jpeg,.png,.webp,.tif,.tiff,image/jpeg,image/png,image/webp,image/tiff", opts: [
    sel("by", "Set", [["dpi", "A DPI"], ["width", "A print width (works out the DPI)"]]),
    { ...own(sel("dpi", "DPI", [["300", "300 (photos, print shops)"], ["150", "150"], ["600", "600"], ["96", "96 (Windows screens)"], ["72", "72 (Mac, web)"]]), { kind: "number", min: 1, max: 2400, unit: "DPI", default: "240" }), when: { key: "by", is: ["dpi"] } } as Opt,
    { ...nm("pw", "Print width", 10, 0.1, 1000, 0.1), when: { key: "by", is: ["width"] }, help: "Each picture gets the DPI that makes it this wide on paper; its height follows." },
    { ...sel("unit", "Unit", [["cm", "cm"], ["mm", "mm"], ["in", "inches"]]), when: { key: "by", is: ["width"] } },
  ], run: async ({ files, o, progress }) => {
    if (!files.length) return { error: km("Add a JPG, PNG, WebP or TIFF.") };
    const out: { name: string; blob: Blob; original: Blob }[] = [], rows: (string | number)[][] = [], failed: Failure[] = [];
    const size = (px: number, d: number) => `${fmt((px / d) * 2.54, 1)} cm (${fmt(px / d, 2)} in)`;
    for (let i = 0; i < files.length; i++) {
      const f = files[i];
      try {
        const b = new Uint8Array(await f.arrayBuffer());
        const kind = kindOf(b);
        if (!kind) throw new Error(km("DPI can be set on JPG, PNG, WebP and TIFF files only (AVIF, GIF and BMP have no DPI field print apps read)."));
        const img = await decode(f), was = readDpi(b);
        const inch = num(o.pw, 10) / ({ cm: 2.54, mm: 25.4, in: 1 }[String(o.unit) as "cm"] ?? 2.54);
        const dpi = Math.max(1, Math.min(65535, Math.round(o.by === "width" ? img.width / inch : num(o.dpi, 300))));
        out.push({ name: f.name, blob: new Blob([writeDpi(b, dpi) as BlobPart], { type: f.type || DPI_MIME[kind] }), original: f });
        rows.push([f.name, `${img.width} × ${img.height}`, was ? `${fmt(was, 0)}` : km("none (apps assume 72 or 96)"), was ? km("{size} wide", { size: size(img.width, was) }) : "—", dpi, `${size(img.width, dpi)} × ${size(img.height, dpi)}`]);
      } catch (e) { failed.push({ name: f.name, original: f, error: why(e, km("couldn't be read")) }); }
      progress((i + 1) / files.length);
    }
    if (!out.length) return { error: failed[0]?.error ?? km("Nothing was changed."), failed };
    const table = { table: { head: [km("File"), km("Pixels"), km("DPI before"), km("Printed before"), km("DPI now"), km("Prints at")], rows } };
    const note = km("Pixels unchanged; only the print size changes.") + (failed.length ? ` ${km("Skipped {names}: {why}", { names: failed.map((x) => x.name).join(", "), why: failed[0].error })}` : "");
    return out.length === 1 && files.length === 1 ? { parts: [{ image: out[0].blob, name: out[0].name, note }, table] } : { parts: [{ files: out, zip: "dpi.zip", note, failed }, table] };
  } }),
  raw({ slug: "image-to-base64", name: "Image to Base64", desc: "A data URI, raw Base64, or ready HTML, CSS, Markdown and JSON for one image or many, optionally shrunk first", input: "files", accept: ACCEPT, opts: [
    sel("as", "Give me", [["uri", "Data URI"], ["raw", "Base64 only"], ["html", "HTML <img>"], ["css", "CSS background"], ["md", "Markdown image"], ["json", "JSON string"]]),
    sel("re", "Re-encode first", [["keep", "No, keep the file as it is"], ["webp", "As WebP (smaller)"], ["jpeg", "As JPG"], ["png", "As PNG"], ["avif", "As AVIF (smallest)"]]),
    { ...nm("max", "Largest side (0 = keep)", 0, 0, 8000, 1, "px"), when: { key: "re", is: ["webp", "jpeg", "png", "avif"] } }, { ...rg("q", "Quality", 0.85, 0.1, 1, 0.01), when: { key: "re", is: ["webp", "jpeg", "avif"] } },
    { ...tx("alt", "Alt text", ""), when: { key: "as", is: ["html", "md"] }, help: "With several images, empty uses each file's name." },
    { ...tog("svgtext", "SVG as URL-encoded text (smaller than Base64)"), help: "Only for SVG files kept as they are: data:image/svg+xml,… works in every browser and is about a quarter smaller." },
    { ...tx("cls", "CSS class prefix", "img"), when: { key: "as", is: ["css"] }, help: "With several images each gets .prefix-filename." },
  ], run: async ({ files, o, progress }) => {
    if (!files.length) return { error: km("Add an image.") };
    const many = files.length > 1, items: { name: string; uri: string; b64: string; size: number; enc: number }[] = [];
    for (const [i, f] of files.entries()) {
      let blob: Blob = f;
      if (o.re !== "keep") { const img = await decode(f), max = num(o.max, 0), side = Math.max(img.width, img.height); const c = max && side > max ? resample(img, Math.round((img.width * max) / side), Math.round((img.height * max) / side)) : draw(img); blob = await encode(c, o.re as Fmt, num(o.q, 0.85)); }
      const type = blob.type || f.type || "image/png", svg = blob === f && (/svg/.test(type) || /\.svg$/i.test(f.name));
      const b = new Uint8Array(await blob.arrayBuffer()); let s = ""; for (let k = 0; k < b.length; k += 0x8000) s += String.fromCharCode(...b.subarray(k, k + 0x8000));
      const b64 = btoa(s);
      // URL-encoding only what must be: quotes, %, #, <, >, and line breaks; the rest stays readable.
      const uri = svg && o.svgtext ? `data:image/svg+xml,${new TextDecoder().decode(b).replace(/\s+/g, " ").trim().replace(/"/g, "'").replace(/[%#<>{}]/g, (c) => encodeURIComponent(c))}` : `data:${svg ? "image/svg+xml" : type};base64,${b64}`;
      items.push({ name: f.name, uri, b64, size: f.size, enc: blob.size });
      progress((i + 1) / files.length);
    }
    const stem = (n: string) => n.replace(/\.[^.]+$/, ""), slug = (n: string) => stem(n).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "image";
    const altOf = (n: string) => String(o.alt ?? "").trim() || (many ? stem(n) : ""), q = (v: string) => v.replace(/"/g, "&quot;"), pre = String(o.cls || "img").trim() || "img";
    const one = (x: (typeof items)[number]) => o.as === "raw" ? x.b64 : o.as === "html" ? `<img src="${x.uri}" alt="${q(altOf(x.name))}">` : o.as === "css" ? (many ? `.${pre}-${slug(x.name)} { background-image: url("${x.uri}"); }` : `background-image: url("${x.uri}");`) : o.as === "md" ? `![${altOf(x.name)}](${x.uri})` : o.as === "json" ? JSON.stringify(x.uri) : x.uri;
    const text = !many ? one(items[0]) : o.as === "json" ? JSON.stringify(Object.fromEntries(items.map((x) => [x.name, x.uri])), null, 2) : items.map((x) => (o.as === "css" || o.as === "html" ? one(x) : o.as === "md" ? one(x) : `${x.name}\n${one(x)}`)).join("\n\n");
    const orig = items.reduce((s, x) => s + x.size, 0), enc = items.reduce((s, x) => s + x.enc, 0);
    const ext = o.as === "html" ? "html" : o.as === "css" ? "css" : o.as === "md" ? "md" : o.as === "json" ? "json" : "txt";
    return { parts: [{ stats: [...(many ? [[km("Images"), items.length] as [string, number]] : []), [km("Original"), bytes(orig)], ...(o.re !== "keep" ? [[km("Re-encoded"), bytes(enc)] as [string, string]] : []), [km("As text"), bytes(text.length)], [km("Overhead"), `${fmt((text.length / enc - 1) * 100, 0)}%`]] }, { text, lang: o.as === "html" ? "html" : o.as === "css" ? "css" : o.as === "json" ? "json" : undefined, name: `image-base64.${ext}` }] };
  } }),
  raw({ slug: "base64-to-image", name: "Base64 to Image", desc: "Paste a data URI or Base64 and get the image back", input: "text", sample: "data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHZpZXdCb3g9IjAgMCAxMDAgMTAwIj48Y2lyY2xlIGN4PSI1MCIgY3k9IjUwIiByPSI0MCIgZmlsbD0iIzhiNWNmNiIvPjwvc3ZnPg==", run: async ({ text }) => {
    if (!text.trim()) return { error: km("Paste a data: URI or Base64 text first.") };
    // data:[mime][;charset=…][;base64],data — parameters in any order; without ;base64 the data is percent-encoded text (common for SVG).
    const m = text.trim().match(/^data:([^,]*),([\s\S]*)$/i), params = (m?.[1] ?? "").split(";").map((x) => x.trim()), mime = params[0] || "image/png";
    const pct = (s: string) => { const out: number[] = []; for (const [t, h] of s.matchAll(/%([0-9a-f]{2})|[^%]+|%/gi)) out.push(...(h ? [parseInt(h, 16)] : new TextEncoder().encode(t))); return new Uint8Array(out); };
    try { const b = m && !params.slice(1).some((x) => x.toLowerCase() === "base64") ? pct(m[2]) : Uint8Array.from(atob((m ? m[2] : text).replace(/\s/g, "").replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0)); const blob = new Blob([b], { type: mime }); return { image: blob, name: `image.${mime.split("/")[1]?.replace("svg+xml", "svg").replace("jpeg", "jpg") ?? "png"}`, note: bytes(b.length) }; }
    catch { return { error: km("That isn't valid Base64.") }; }
  } }),
  raw({ slug: "compare-images", name: "Compare Images", desc: "Find what changed between two images: highlighted pixels, a heat map, side by side or overlaid, with PSNR and SSIM scores", keywords: "diff difference psnr ssim compare", input: "files", accept: ACCEPT, opts: [
    sel("view", "Show", [["highlight", "Changed pixels highlighted"], ["heat", "Heat map (how much each pixel changed)"], ["side", "Side by side"], ["onion", "Overlaid at half opacity"]]),
    sel("align", "Compare pixels at", [["actual", "Original sizes"], ["scale", "Scale both to the same size"]], "actual"),
    { ...wide(rg("tol", "Ignore differences under", 16, 0, 120), 0, 255), when: { key: "view", is: ["highlight"] } }, { ...col("hl", "Highlight", "#ff0055"), when: { key: "view", is: ["highlight"] } },
  ], run: async ({ files, o }) => {
    if (files.length < 2) return { error: km("Add two images.") };
    const [a, b] = await Promise.all(files.slice(0, 2).map(decode)), W = Math.max(a.width, b.width), H = Math.max(a.height, b.height);
    const scaled = o.align === "scale", sameSize = a.width === b.width && a.height === b.height;
    const frame = { width: W, height: H }, first = scaled ? frame : a, second = scaled ? frame : b;
    const aligned = (source: Src) => {
      if (scaled) return draw(source, W, H);
      const c = canvas(W, H);
      ctx(c).drawImage(source, 0, 0);
      return c;
    };
    const left = aligned(a), right = aligned(b), A = pixels(left).data, B = pixels(right).data;
    const tolerance = num(o.tol, 16);
    const { changed, highlighted, rgbSquaredError } = comparePixels(A, B, W, first, second, tolerance);
    const mse = rgbSquaredError / (W * H * 3), psnr = mse ? 10 * Math.log10((255 * 255) / mse) : Infinity, ssim = ssimOf(A, B, W, H);
    let out: Cv;
    if (o.view === "side") { out = canvas(W * 2 + 16, H); const g = ctx(out); g.fillStyle = "#fff"; g.fillRect(0, 0, out.width, H); g.drawImage(left, 0, 0); g.drawImage(right, W + 16, 0); }
    else if (o.view === "onion") { out = draw(left); const g = ctx(out); g.globalAlpha = 0.5; g.drawImage(right, 0, 0); }
    else {
      out = draw(left); const p = pixels(out), d = p.data, [R, G0, Bl] = hexRgb(String(o.hl));
      for (let i = 0; i < d.length; i += 4) {
        const dd = pixelDelta(A, B, i, W, first, second);
        if (o.view === "heat") { const t = Math.min(1, dd / 255); d[i] = 255 * Math.min(1, t * 2); d[i + 1] = 255 * Math.max(0, Math.min(1, t * 2 - 0.5)) * (t > 0.75 ? 1 : 0.6); d[i + 2] = 255 * (1 - Math.min(1, t * 3)) * 0.35; d[i + 3] = 255; }
        else if (dd > tolerance) { d[i] = R; d[i + 1] = G0; d[i + 2] = Bl; d[i + 3] = 255; } else { const l = (0.2126 * A[i] + 0.7152 * A[i + 1] + 0.0722 * A[i + 2]) * 0.35 + 165; d[i] = d[i + 1] = d[i + 2] = l; }
      }
      put(out, p);
    }
    const percent = (n: number) => `${fmt(n * 100 / (W * H), 3)}%`;
    const stats: [string, string][] = [
      [km("Pixel-identical at original size"), sameSize && !changed ? km("Yes ✓") : km("No")],
      [km("Pixels that differ"), percent(changed)],
      ...(o.view === "highlight" ? [[km("Highlighted pixels"), percent(highlighted)] as [string, string]] : []),
      ["RGB PSNR", Number.isFinite(psnr) ? km("{n} dB", { n: fmt(psnr, 2) }) : km("∞ (no RGB difference)")],
      ["SSIM", fmt(ssim, 4)],
      [km("Sizes"), km("{a} vs {b}", { a: `${a.width}×${a.height}`, b: `${b.width}×${b.height}` })],
      [km("Comparison"), scaled ? km("Scaled to {w}×{h}", { w: W, h: H }) : km("Original sizes")],
    ];
    return { parts: [{ stats }, { image: await encode(out, "png"), name: `${o.view === "side" ? "side-by-side" : o.view === "onion" ? "overlaid" : o.view === "heat" ? "heat-map" : "difference"}.png` }] };
  } }),
  raw({ slug: "image-histogram", name: "Image Histogram", desc: "Red, green, blue and brightness histograms, with clipping warnings", input: "file", accept: ACCEPT, run: async ({ files }) => {
    const img = await decode(files[0]), c = resample(img, Math.min(img.width, 800), Math.min(img.width, 800) * (img.height / img.width)), d = pixels(c).data, n = d.length / 4;
    const H = [0, 1, 2, 3].map(() => new Array(64).fill(0));
    for (let i = 0; i < d.length; i += 4) { H[0][d[i] >> 2]++; H[1][d[i + 1] >> 2]++; H[2][d[i + 2] >> 2]++; H[3][Math.round(0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]) >> 2]++; }
    const pct = (arr: number[]) => (arr.reduce((a, x) => a + x, 0) / n) * 100;
    return { parts: [{ stats: [[km("Shadows clipped"), `${fmt(pct(H[3].slice(0, 1)), 2)}%`], [km("Highlights clipped"), `${fmt(pct(H[3].slice(63)), 2)}%`], [km("Mean brightness"), fmt(H[3].reduce((a, x, i) => a + x * i * 4, 0) / n, 0)]] }, { svg: chart("area", Array.from({ length: 64 }, (_, i) => String(i * 4)), [{ name: km("Red"), values: H[0] }, { name: km("Green"), values: H[1] }, { name: km("Blue"), values: H[2] }, { name: km("Brightness"), values: H[3] }], km("Histogram")), name: "histogram.svg" }] };
  } }),
  raw({ slug: "image-to-ascii", name: "Image to ASCII Art", desc: "Turn a picture into text art, plain or in colour, as text, HTML, SVG or a PNG", keywords: "ascii art text art characters", input: "file", accept: ACCEPT, opts: [
    nm("w", "Width (characters)", 100, 20, 300),
    sel("set", "Characters", [["std", "Standard"], ["blocks", "Blocks ░▒▓█"], ["detailed", "Detailed"], ["binary", "0 and 1"], ["own", "My own"]]),
    { ...tx("chars", "Characters, darkest first", "#Oo:. "), when: { key: "set", is: ["own"] }, help: "Each pixel takes the character for its brightness; the last one is used for white." },
    tog("inv", "Invert (for dark backgrounds)"),
    { ...tog("auto", "Stretch the contrast first"), help: "Uses the whole range of characters on flat or hazy pictures." },
    sel("out", "Save as", [["txt", "Text"], ["html", "Web page (HTML)"], ["svg", "SVG"], ["png", "PNG picture"]]),
    { ...tog("color", "In colour"), when: { key: "out", is: ["html", "svg", "png"] }, help: "Each character takes the colour of its part of the picture." },
    { ...nm("fs", "Font size", 12, 4, 72, 1, "px"), when: { key: "out", is: ["html", "svg", "png"] } },
    { ...col("bg", "Background", "#ffffff"), when: { key: "out", is: ["html", "svg", "png"] } },
    { ...col("fg", "Text colour", "#111111"), when: { key: "color", is: [false] } },
  ], run: async ({ files, o }) => {
    const img = await decode(files[0]), W = Math.max(1, Math.round(+o.w)), H = Math.max(1, Math.round((W * img.height) / img.width / 2.1)), d = pixels(resample(img, W, H)).data;
    let chars = o.set === "own" ? [...String(o.chars ?? "")].filter((ch) => ch !== "\n" && ch !== "\r") : [...({ std: "@%#*+=-:. ", blocks: "█▓▒░ ", detailed: "$@B%8&WM#*oahkbdpqwmZO0QLCJUYXzcvunxrjft/\\|()1{}[]?-_+~<>i!lI;:,\"^`'. ", binary: "10 " }[String(o.set)] ?? "@%#*+=-:. ")];
    if (chars.length < 2) return { error: km("Give at least two characters, darkest first, like #O:. (ending in a space for white).") };
    if (o.inv) chars = chars.reverse();
    // Brightness of each cell, over white where see-through, then stretched if asked.
    const L = new Float32Array(W * H);
    for (let k = 0; k < W * H; k++) { const i = k * 4, a = d[i + 3] / 255; L[k] = (0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]) * a + 255 * (1 - a); }
    if (o.auto) { let lo = 255, hi = 0; for (const v of L) { if (v < lo) lo = v; if (v > hi) hi = v; } if (hi - lo > 4) for (let k = 0; k < L.length; k++) L[k] = ((L[k] - lo) * 255) / (hi - lo); }
    const at = (k: number) => chars[Math.min(chars.length - 1, Math.floor((L[k] / 256) * chars.length))];
    const rows: string[] = [];
    for (let y = 0; y < H; y++) { let r = ""; for (let x = 0; x < W; x++) r += at(y * W + x); rows.push(r); }
    const text = rows.join("\n") + "\n", out = String(o.out || "txt");
    if (out === "txt") return { text, name: "ascii.txt" };
    const hex = (k: number) => "#" + [0, 1, 2].map((c) => d[k * 4 + c].toString(16).padStart(2, "0")).join("");
    const esc = (t: string) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
    const fs = num(o.fs, 12), bg = String(o.bg || "#ffffff"), fg = String(o.fg || "#111111"), mono = "ui-monospace, Menlo, Consolas, 'DejaVu Sans Mono', monospace";
    // Runs of one colour share a span, so a big picture stays a reasonable size.
    const coloured = (y: number, wrap: (t: string, c: string) => string) => { let r = "", run = "", c0 = ""; for (let x = 0; x < W; x++) { const k = y * W + x, c = hex(k); if (c !== c0 && run) { r += wrap(run, c0); run = ""; } c0 = c; run += at(k); } return r + (run ? wrap(run, c0) : ""); };
    let part: Out;
    if (out === "html") {
      const body = o.color ? rows.map((_, y) => coloured(y, (t, c) => `<span style="color:${c}">${esc(t)}</span>`)).join("\n") : esc(text);
      part = { html: `<!doctype html><html><head><meta charset="utf-8"><title>ASCII art</title><style>body{margin:0;background:${bg}}pre{margin:0;padding:16px;font:${fs}px/1.15 ${mono};color:${fg};white-space:pre}</style></head><body><pre>${body}</pre></body></html>\n`, name: "ascii.html" };
    } else if (out === "svg") {
      const cw = fs * 0.6, lh = fs * 1.15, pad = 8;
      const lines = rows.map((r, y) => `<text x="${pad}" y="${(pad + fs + y * lh).toFixed(2)}" textLength="${(W * cw).toFixed(2)}" lengthAdjust="spacingAndGlyphs">${o.color ? coloured(y, (t, c) => `<tspan fill="${c}">${esc(t)}</tspan>`) : esc(r)}</text>`).join("");
      part = { svg: `<svg xmlns="http://www.w3.org/2000/svg" width="${Math.ceil(W * cw + 2 * pad)}" height="${Math.ceil(H * lh + 2 * pad)}"><rect width="100%" height="100%" fill="${bg}"/><g font-family="${mono.replace(/'/g, "")}" font-size="${fs}" fill="${fg}" xml:space="preserve">${lines}</g></svg>`, name: "ascii.svg" };
    } else {
      const m = canvas(1, 1), g0 = ctx(m); g0.font = `${fs}px ${mono}`;
      const cw = g0.measureText("M").width, lh = Math.round(fs * 1.15), pad = 8, c = canvas(Math.ceil(W * cw + 2 * pad), H * lh + 2 * pad), g = ctx(c);
      g.fillStyle = bg; g.fillRect(0, 0, c.width, c.height); g.font = `${fs}px ${mono}`; g.textBaseline = "top"; g.fillStyle = fg;
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const k = y * W + x, ch = at(k); if (ch === " ") continue; if (o.color) g.fillStyle = hex(k); g.fillText(ch, pad + x * cw, pad + y * lh); }
      part = { image: await encode(c, "png"), name: "ascii.png", note: `${km("{w} × {h} characters", { w: W, h: H })} · ${c.width} × ${c.height} px` };
    }
    return { parts: [part, { text, name: "ascii.txt" }] };
  } }),
  // ---- More effects
  im({ slug: "edge-detection", name: "Edge Detection", desc: "Outline the edges in a photo (Sobel), as white on black or ink on paper", keywords: "outline sobel line art", opts: [sel("style", "Style", [["dark", "White lines on black"], ["light", "Dark lines on white"], ["color", "Coloured edges"]]), rg("k", "Strength", 1.5, 0.5, 5, 0.1), rg("t", "Ignore faint edges", 10, 0, 120)], fn: (img, o) => withPixels(img, (d, w, h) => {
    const l = new Float32Array(w * h); for (let i = 0; i < w * h; i++) l[i] = 0.2126 * d[i * 4] + 0.7152 * d[i * 4 + 1] + 0.0722 * d[i * 4 + 2];
    const src = o.style === "color" ? new Uint8ClampedArray(d) : null, k = +o.k, t = +o.t;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const at = (dx: number, dy: number) => l[Math.min(h - 1, Math.max(0, y + dy)) * w + Math.min(w - 1, Math.max(0, x + dx))];
      const gx = -at(-1, -1) - 2 * at(-1, 0) - at(-1, 1) + at(1, -1) + 2 * at(1, 0) + at(1, 1), gy = -at(-1, -1) - 2 * at(0, -1) - at(1, -1) + at(-1, 1) + 2 * at(0, 1) + at(1, 1);
      let m = Math.hypot(gx, gy) * k / 4; m = m < t ? 0 : Math.min(255, m);
      const i = (y * w + x) * 4;
      if (src) { const f = m / 255; d[i] = src[i] * f; d[i + 1] = src[i + 1] * f; d[i + 2] = src[i + 2] * f; } else { const v = o.style === "light" ? 255 - m : m; d[i] = d[i + 1] = d[i + 2] = v; }
      d[i + 3] = 255;
    }
  }) }),
  im({ slug: "photo-to-sketch", name: "Photo to Pencil Sketch", desc: "Turn a photo into a pencil drawing (colour-dodge sketch)", featured: true, keywords: "sketch drawing pencil effect cartoon", opts: [rg("r", "Line softness", 8, 1, 40), rg("dark", "Darkness", 1.2, 0.5, 3, 0.05), tog("color", "Keep some colour")], fn: (img, o) => withPixels(img, (d, w, h) => {
    const src = new Uint8ClampedArray(d), g = new Uint8ClampedArray(d.length);
    for (let i = 0; i < d.length; i += 4) { const v = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]; g[i] = g[i + 1] = g[i + 2] = 255 - v; g[i + 3] = 255; }
    boxBlur(g, w, h, Math.max(1, Math.round((+o.r * Math.max(w, h)) / 1200)));
    for (let i = 0; i < d.length; i += 4) {
      const base = 0.299 * src[i] + 0.587 * src[i + 1] + 0.114 * src[i + 2], b = g[i], v = b >= 255 ? 255 : Math.min(255, (base * 255) / (255 - b));
      const s = 255 * (v / 255) ** +o.dark;
      if (o.color) { const f = s / 255; d[i] = s * 0.75 + src[i] * f * 0.25; d[i + 1] = s * 0.75 + src[i + 1] * f * 0.25; d[i + 2] = s * 0.75 + src[i + 2] * f * 0.25; } else d[i] = d[i + 1] = d[i + 2] = s;
    }
  }) }),
  im({ slug: "halftone-generator", name: "Halftone Effect", desc: "Comic and newspaper-style dots, mono or CMYK", keywords: "halftone dots comic pop art", opts: [rg("cell", "Dot size", 10, 3, 60, 1, "px"), sel("mode", "Style", [["mono", "Black dots"], ["cmyk", "CMYK colour"], ["color", "Coloured dots"]]), rg("angle", "Angle", 45, 0, 90, 1, "°"), col("bg", "Paper", "#ffffff")], fn: (img, o) => {
    const c = draw(img), w = c.width, h = c.height, p = pixels(c).data, out = canvas(w, h), g = ctx(out), cell = +o.cell;
    g.fillStyle = String(o.bg); g.fillRect(0, 0, w, h);
    const lum = (x: number, y: number) => { const i = (Math.min(h - 1, Math.max(0, Math.round(y))) * w + Math.min(w - 1, Math.max(0, Math.round(x)))) * 4; return [p[i], p[i + 1], p[i + 2]]; };
    const screens: [number, string, (r: number, gg: number, b: number) => number][] = o.mode === "cmyk"
      ? [[15, "rgb(0 174 239 / .85)", (r, gg, b) => { const k = 1 - Math.max(r, gg, b) / 255; return k >= 1 ? 0 : (1 - r / 255 - k) / (1 - k); }], [75, "rgb(236 0 140 / .85)", (r, gg, b) => { const k = 1 - Math.max(r, gg, b) / 255; return k >= 1 ? 0 : (1 - gg / 255 - k) / (1 - k); }], [0, "rgb(255 236 0 / .85)", (r, gg, b) => { const k = 1 - Math.max(r, gg, b) / 255; return k >= 1 ? 0 : (1 - b / 255 - k) / (1 - k); }], [45, "rgb(0 0 0 / .9)", (r, gg, b) => 1 - Math.max(r, gg, b) / 255]]
      : [[+o.angle, "#000", (r, gg, b) => 1 - (0.299 * r + 0.587 * gg + 0.114 * b) / 255]];
    for (const [deg, color, amount] of screens) {
      const a = (deg * Math.PI) / 180, cos = Math.cos(a), sin = Math.sin(a), R = Math.hypot(w, h);
      g.fillStyle = color;
      for (let u = -R; u < R; u += cell) for (let v = -R; v < R; v += cell) {
        const x = w / 2 + u * cos - v * sin, y = h / 2 + u * sin + v * cos;
        if (x < -cell || y < -cell || x > w + cell || y > h + cell) continue;
        const [r, gg, b] = lum(x, y), t = Math.max(0, Math.min(1, amount(r, gg, b))), rad = (cell / 2) * Math.SQRT2 * Math.sqrt(t);
        if (rad < 0.3) continue;
        if (o.mode === "color") g.fillStyle = `rgb(${r} ${gg} ${b})`;
        g.beginPath(); g.arc(x, y, o.mode === "color" ? (cell / 2) * Math.SQRT2 * 0.9 * Math.sqrt(1 - (0.299 * r + 0.587 * gg + 0.114 * b) / 255 * 0.7) : rad, 0, Math.PI * 2); g.fill();
      }
    }
    return out;
  } }),
  im({ slug: "solarize-image", name: "Solarize Image", desc: "The darkroom solarisation effect: bright tones flip to dark", keywords: "solarize sabattier effect", opts: [rg("t", "Threshold", 128, 0, 255)], fn: (img, o) => withPixels(img, (d) => { const t = +o.t; for (let i = 0; i < d.length; i += 4) for (let c = 0; c < 3; c++) if (d[i + c] > t) d[i + c] = 255 - d[i + c]; }) }),
  im({ slug: "colorize-image", name: "Colourise Image", desc: "Give a photo one colour tone, keeping light and shade", keywords: "colorize monochrome tone tint photo", opts: [col("c", "Colour", "#2563eb"), rg("amt", "Strength", 100, 0, 100, 1, "%"), tog("light", "Keep highlights white", true)], fn: (img, o) => withPixels(img, (d) => {
    const [cr, cg, cb] = hexRgb(String(o.c)), a = +o.amt / 100;
    for (let i = 0; i < d.length; i += 4) {
      const l = (0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]) / 255;
      // Shadows go to black, mids to the colour, highlights to white.
      const f = (c: number) => (o.light ? (l < 0.5 ? c * l * 2 : c + (255 - c) * (l - 0.5) * 2) : c * l);
      d[i] += (f(cr) - d[i]) * a; d[i + 1] += (f(cg) - d[i + 1]) * a; d[i + 2] += (f(cb) - d[i + 2]) * a;
    }
  }) }),
  im({ slug: "green-screen-remover", name: "Green Screen Remover", desc: "Remove a green or blue screen with soft edges and spill clean-up", keywords: "chroma key green screen transparent", out: "png", opts: [sel("key", "Screen", [["green", "Green"], ["blue", "Blue"], ["pick", "Pick a colour"]]), { ...col("kc", "Screen colour", "#00b140"), when: { key: "key", is: ["pick"] } }, rg("tol", "Tolerance", 40, 5, 100), rg("soft", "Edge softness", 30, 0, 100), tog("spill", "Remove colour spill", true)], fn: (img, o) => withPixels(img, (d) => {
    const g = o.key === "green", tol = +o.tol / 100, soft = Math.max(0.001, +o.soft / 100);
    if (o.key === "pick") {
      // Any screen colour: how far each pixel's hue and saturation (YCbCr chroma) are from it.
      const [kr, kg, kb] = hexRgb(String(o.kc));
      const cb = (r: number, gg: number, b: number) => -0.1687 * r - 0.3313 * gg + 0.5 * b, cr = (r: number, gg: number, b: number) => 0.5 * r - 0.4187 * gg - 0.0813 * b;
      const kcb = cb(kr, kg, kb), kcr = cr(kr, kg, kb), from = tol * 0.25, ramp = soft * 0.3 + 0.001;
      for (let i = 0; i < d.length; i += 4) {
        const r = d[i], gg = d[i + 1], b = d[i + 2];
        const dist = Math.hypot(cb(r, gg, b) - kcb, cr(r, gg, b) - kcr) / 255;
        const alpha = Math.min(1, Math.max(0, (dist - from) / ramp));
        d[i + 3] = Math.round(d[i + 3] * alpha);
        // Spill: an edge pixel keeps its brightness but loses the screen's tint.
        if (o.spill && alpha < 1) { const y = 0.299 * r + 0.587 * gg + 0.114 * b, k = 1 - alpha; d[i] = r + (y - r) * k; d[i + 1] = gg + (y - gg) * k; d[i + 2] = b + (y - b) * k; }
      }
      return;
    }
    for (let i = 0; i < d.length; i += 4) {
      const r = d[i], gg = d[i + 1], b = d[i + 2], key = g ? gg : b, other = g ? Math.max(r, b) : Math.max(r, gg);
      const k = (key - other) / 255; // how strongly the key colour dominates
      const alpha = 1 - Math.min(1, Math.max(0, (k - tol * 0.4) / (soft * 0.5 + 0.001)));
      d[i + 3] = Math.round(d[i + 3] * alpha);
      if (o.spill && key > other) { if (g) d[i + 1] = other; else d[i + 2] = other; }
    }
  }) }),
  im({ slug: "pixel-art-converter", name: "Pixel Art Converter", desc: "Turn a picture into chunky pixel art with a limited palette", keywords: "8-bit pixel art retro sprite", opts: [nm("px", "Pixels across", 64, 8, 512, 1), sel("pal", "Palette", [["16", "16 colours"], ["8", "8 colours"], ["32", "32 colours"], ["gb", "Game Boy (4 greens)"], ["bw", "Black and white"], ["none", "Keep colours"]]), tog("grid", "Show pixel grid"), nm("scale", "Output size (× pixels)", 10, 1, 40, 1)], fn: (img, o) => {
    const n = +o.px, sw = n, sh = Math.max(1, Math.round((img.height / img.width) * n)), small = resample(img, sw, sh), p = pixels(small), d = p.data;
    const GB = [[15, 56, 15], [48, 98, 48], [139, 172, 15], [155, 188, 15]];
    let pal: number[][] | null = o.pal === "gb" ? GB : o.pal === "bw" ? [[0, 0, 0], [255, 255, 255]] : null;
    if (!pal && o.pal !== "none") {
      // Median cut on the small image.
      const want = +o.pal, boxes: number[][][] = [[]];
      for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 127) boxes[0].push([d[i], d[i + 1], d[i + 2]]);
      while (boxes.length < want) {
        boxes.sort((a, b) => b.length - a.length); const bx = boxes.shift()!; if (bx.length < 2) { boxes.push(bx); break; }
        // A reduce, not Math.max(...): a 512-px-wide picture has 260k+ pixels, past the argument limit.
        const rng = [0, 1, 2].map((c) => { let lo = 255, hi = 0; for (const x of bx) { if (x[c] < lo) lo = x[c]; if (x[c] > hi) hi = x[c]; } return hi - lo; }), ch = rng.indexOf(Math.max(...rng));
        bx.sort((a, b) => a[ch] - b[ch]); boxes.push(bx.slice(0, bx.length >> 1), bx.slice(bx.length >> 1));
      }
      pal = boxes.filter((b) => b.length).map((b) => [0, 1, 2].map((c) => Math.round(b.reduce((s, x) => s + x[c], 0) / b.length)));
    }
    if (pal) for (let i = 0; i < d.length; i += 4) { let best = pal[0], bd = Infinity; for (const c of pal) { const dd = (c[0] - d[i]) ** 2 * 0.3 + (c[1] - d[i + 1]) ** 2 * 0.59 + (c[2] - d[i + 2]) ** 2 * 0.11; if (dd < bd) { bd = dd; best = c; } } d[i] = best[0]; d[i + 1] = best[1]; d[i + 2] = best[2]; d[i + 3] = d[i + 3] > 127 ? 255 : 0; }
    put(small, p);
    const k = +o.scale, out = canvas(sw * k, sh * k), g = ctx(out); g.imageSmoothingEnabled = false; g.drawImage(small, 0, 0, sw * k, sh * k);
    if (o.grid && k >= 4) { g.strokeStyle = "rgb(0 0 0 / .15)"; g.lineWidth = 1; for (let x = 0; x <= sw; x++) { g.beginPath(); g.moveTo(x * k + 0.5, 0); g.lineTo(x * k + 0.5, sh * k); g.stroke(); } for (let y = 0; y <= sh; y++) { g.beginPath(); g.moveTo(0, y * k + 0.5); g.lineTo(sw * k, y * k + 0.5); g.stroke(); } }
    return out;
  } }),
  im({ slug: "window-frame", name: "macOS and Windows Window Frame", desc: "Put a screenshot in a macOS or Windows window, light or dark", keywords: "macos window frame screenshot windows 11 chrome", out: "png", opts: [sel("os", "Style", [["mac", "macOS"], ["win", "Windows 11"]]), sel("theme", "Theme", [["light", "Light"], ["dark", "Dark"]]), tx("title", "Window title", ""), rg("pad", "Backdrop padding", 6, 0, 20, 0.5, "%"), sel("bg", "Backdrop", [["none", "Transparent"], ["soft", "Soft gradient"], ["plain", "Plain"]], "soft")], fn: (img, o) => {
    const w = img.width, h = img.height, bar = Math.round(Math.max(28, w * 0.035)), dark = o.theme === "dark", r = Math.round(bar * 0.35), pad = Math.round((Math.max(w, h) * +o.pad) / 100);
    const c = canvas(w + pad * 2, h + bar + pad * 2), g = ctx(c);
    if (o.bg === "soft") { const gr = g.createLinearGradient(0, 0, c.width, c.height); gr.addColorStop(0, dark ? "#312e81" : "#e0e7ff"); gr.addColorStop(1, dark ? "#831843" : "#fce7f3"); g.fillStyle = gr; g.fillRect(0, 0, c.width, c.height); }
    else if (o.bg === "plain") { g.fillStyle = dark ? "#1f2937" : "#f3f4f6"; g.fillRect(0, 0, c.width, c.height); }
    g.save(); if (pad) { g.shadowColor = "rgb(0 0 0 / .35)"; g.shadowBlur = pad * 0.6; g.shadowOffsetY = pad * 0.2; }
    roundRect(g, pad, pad, w, h + bar, o.os === "mac" ? r * 1.6 : r * 0.9); g.fillStyle = dark ? "#2b2b2f" : "#f6f6f6"; g.fill(); g.restore();
    g.save(); roundRect(g, pad, pad, w, h + bar, o.os === "mac" ? r * 1.6 : r * 0.9); g.clip(); g.drawImage(img, pad, pad + bar, w, h); g.restore();
    const cy = pad + bar / 2;
    if (o.os === "mac") { ["#ff5f57", "#febc2e", "#28c840"].forEach((col, i) => { g.beginPath(); g.arc(pad + bar * 0.6 + i * bar * 0.55, cy, bar * 0.18, 0, Math.PI * 2); g.fillStyle = col; g.fill(); }); }
    else { const s = bar * 0.28, fg = dark ? "#e5e7eb" : "#1f2937"; g.strokeStyle = fg; g.lineWidth = Math.max(1, bar / 28); const xs = [pad + w - bar * 2.6, pad + w - bar * 1.6, pad + w - bar * 0.6]; g.beginPath(); g.moveTo(xs[0] - s / 2, cy); g.lineTo(xs[0] + s / 2, cy); g.stroke(); g.strokeRect(xs[1] - s / 2, cy - s / 2, s, s); g.beginPath(); g.moveTo(xs[2] - s / 2, cy - s / 2); g.lineTo(xs[2] + s / 2, cy + s / 2); g.moveTo(xs[2] + s / 2, cy - s / 2); g.lineTo(xs[2] - s / 2, cy + s / 2); g.stroke(); }
    if (String(o.title)) { g.fillStyle = dark ? "#d1d5db" : "#4b5563"; g.font = `500 ${Math.round(bar * 0.42)}px ${FONT}`; g.textBaseline = "middle"; g.textAlign = o.os === "mac" ? "center" : "left"; g.fillText(String(o.title), o.os === "mac" ? pad + w / 2 : pad + bar * 0.5, cy); }
    return c;
  } }),
  raw({ slug: "background-generator", name: "Background Generator", desc: "Gradient, mesh, dotted and wavy backgrounds as PNG or JPG, any size", keywords: "wallpaper background gradient desktop phone", input: "none", live: true, opts: [sel("kind", "Style", [["mesh", "Mesh gradient"], ["linear", "Linear gradient"], ["dots", "Dots"], ["waves", "Waves"], ["grain", "Grainy gradient"]]), own(sel("size", "Size", [["1920x1080", "Desktop 1920 × 1080"], ["2560x1440", "Desktop 2560 × 1440"], ["1170x2532", "Phone 1170 × 2532"], ["1500x500", "X / Twitter header"], ["1584x396", "LinkedIn banner"], ["1200x630", "Social card"]]), { kind: "text", placeholder: "W x H in px, like 1080x1080", default: "1080x1080" }), col("a", "Colour 1", "#a78bfa"), col("b", "Colour 2", "#f9a8d4"), col("c", "Colour 3", "#93c5fd"), { ...rg("angle", "Gradient direction", 135, 0, 360, 1, "°"), when: { key: "kind", is: ["linear"] } }, { ...nm("spacing", "Dot spacing (0 = automatic)", 0, 0, 500, 1, "px"), when: { key: "kind", is: ["dots"] } }, nm("seed", "Variation", 1, 1, 999), ...imgFmt("Format", "png")], run: async ({ o }) => {
    const size = String(o.size).match(/^\s*([1-9]\d{0,4})\s*[x×*]\s*([1-9]\d{0,4})\s*$/i);
    if (!size) return { error: km("Enter width and height in pixels, like 1920 × 1080.") };
    const w = +size[1], h = +size[2];
    if (w > 16384 || h > 16384 || w * h > 33_554_432) return { error: km("Choose a canvas up to 33 megapixels and no side over 16,384 pixels.") };
    const c = canvas(w, h), g = ctx(c), cols = [String(o.a), String(o.b), String(o.c)];
    let s = +o.seed * 9301 + 49297; const rnd = () => ((s = (s * 9301 + 49297) % 233280) / 233280);
    if (o.kind === "linear") {
      const radians = num(o.angle, 135) * Math.PI / 180, dx = Math.sin(radians), dy = -Math.cos(radians);
      const reach = (Math.abs(dx) * w + Math.abs(dy) * h) / 2;
      const gr = g.createLinearGradient(w / 2 - dx * reach, h / 2 - dy * reach, w / 2 + dx * reach, h / 2 + dy * reach);
      cols.forEach((x, i) => gr.addColorStop(i / 2, x)); g.fillStyle = gr; g.fillRect(0, 0, w, h);
    }
    else { g.fillStyle = cols[0]; g.fillRect(0, 0, w, h); }
    if (o.kind === "mesh" || o.kind === "grain") { for (let i = 0; i < 6; i++) { const x = rnd() * w, y = rnd() * h, r = Math.max(w, h) * (0.35 + rnd() * 0.45), gr = g.createRadialGradient(x, y, 0, x, y, r), col0 = cols[i % 3]; gr.addColorStop(0, col0); gr.addColorStop(1, col0 + "00"); g.fillStyle = gr; g.fillRect(0, 0, w, h); } }
    if (o.kind === "dots") {
      const requested = Math.round(num(o.spacing, 0));
      // Keep at least one pixel per step and bound the number of draw calls.
      const minGap = Math.max(1, Math.ceil(Math.sqrt(w * h / 60_000)));
      if (requested && requested < minGap) return { error: km("Use at least {n} pixels between dots for this canvas size.", { n: minGap }) };
      const gap = requested || Math.max(minGap, Math.round(Math.min(w, h) / 24));
      g.fillStyle = cols[1];
      for (let y = gap / 2; y < h; y += gap) for (let x = gap / 2; x < w; x += gap) {
        g.beginPath();
        g.arc(x, y, gap * 0.12 * (0.6 + rnd() * 0.8), 0, Math.PI * 2);
        g.fill();
      }
    }
    if (o.kind === "waves") { for (let k = 0; k < 6; k++) { g.beginPath(); const base = h * (0.3 + k * 0.12), amp = h * (0.04 + rnd() * 0.05), f = (1 + rnd() * 2) * Math.PI * 2 / w, ph = rnd() * 10; g.moveTo(0, h); for (let x = 0; x <= w; x += 8) g.lineTo(x, base + Math.sin(x * f + ph) * amp); g.lineTo(w, h); g.closePath(); g.fillStyle = cols[1 + (k % 2)] + "55"; g.fill(); } }
    if (o.kind === "grain") { const p = pixels(c); for (let i = 0; i < p.data.length; i += 4) { const n = (rnd() - 0.5) * 36; p.data[i] += n; p.data[i + 1] += n; p.data[i + 2] += n; } put(c, p); }
    return { image: await encode(c, o.fmt as Fmt, num(o.q, 0.92), true, encFrom(o)), name: `background-${w}x${h}.${extOf(o.fmt as Fmt)}`, note: `${w} × ${h}` };
  } }),
  raw({ slug: "text-favicon", name: "Text or Emoji Favicon", desc: "A favicon from letters or an emoji: ICO, PNGs and the HTML to paste", keywords: "letter favicon emoji icon generator", input: "none", live: true, opts: [tx("t", "Letters or emoji", "N"), col("bg", "Background", "#7c3aed"), col("fg", "Text colour", "#ffffff"), sel("shape", "Shape", [["round", "Rounded square"], ["circle", "Circle"], ["square", "Square"], ["none", "No background"]]), rg("size", "Text size", 62, 30, 95, 1, "%"), own(sel("weight", "Weight", [["800", "Heavy"], ["600", "Bold"], ["400", "Regular"]]), { kind: "number", min: 100, max: 900, step: 100, default: "700" })], run: async ({ o }) => {
    const t = [...String(o.t)].slice(0, 3).join("") || "N", N = 512, c = canvas(N, N), g = ctx(c);
    if (o.shape !== "none") { g.fillStyle = String(o.bg); if (o.shape === "circle") { g.beginPath(); g.arc(N / 2, N / 2, N / 2, 0, Math.PI * 2); g.fill(); } else if (o.shape === "round") { roundRect(g, 0, 0, N, N, N * 0.22); g.fill(); } else g.fillRect(0, 0, N, N); }
    const fs = (N * +o.size) / 100 / Math.max(1, [...t].length * 0.62); g.fillStyle = String(o.fg); g.font = `${o.weight} ${fs}px ${FONT}`; g.textAlign = "center"; g.textBaseline = "middle";
    const m = g.measureText(t), dy = (m.actualBoundingBoxAscent - m.actualBoundingBoxDescent) / 2; g.fillText(t, N / 2, N / 2 + dy);
    const png = async (s: number) => encode(resample(c, s, s), "png");
    const files = [{ name: "favicon.ico", blob: await ico(c, [16, 32, 48]) }, { name: "favicon-32.png", blob: await png(32) }, { name: "apple-touch-icon.png", blob: await png(180) }, { name: "icon-192.png", blob: await png(192) }, { name: "icon-512.png", blob: await png(512) }];
    const html = `<link rel="icon" href="/favicon.ico" sizes="48x48">\n<link rel="icon" href="/favicon-32.png" type="image/png" sizes="32x32">\n<link rel="apple-touch-icon" href="/apple-touch-icon.png">`;
    return { parts: [{ image: files[4].blob, name: "icon-512.png" }, { files, zip: "favicon.zip" }, { text: html, lang: "html", name: "head.html" }] };
  } }),
];

// The same editor at the address people search for.
const ie0 = IMAGE_TOOLS.find((t) => t.slug === "image-editor")!;
IMAGE_TOOLS.splice(IMAGE_TOOLS.indexOf(ie0) + 1, 0, aliasOf(ie0, "screenshot-editor", "Screenshot Editor", "Upload a screenshot and change anything in it like a Word document: retype its text, move, copy, delete or replace any part, recolour buttons and backgrounds, add pictures, arrows and blur",
  "screenshot editor edit screenshot change text in screenshot fake screenshot edit edit screenshot text online remove from screenshot annotate screenshot markup"));

// The logo watermark needs the first file as the logo, so it gets its own run.
const logoTool = IMAGE_TOOLS.find((t) => t.slug === "logo-watermark")!;
logoTool.perFile = false; // the first file is the logo
logoTool.run = async ({ files, o, progress, signal, onFile }) => {
  if (files.length < 2) return { error: km("Add your logo first, then the photos.") };
  const logo = await decode(files[0]);
  return each(files.slice(1), o, (img) => { const c = draw(img), g = ctx(c), w = (c.width * +o.size) / 100, h = (logo.height * w) / logo.width, [x, y] = place(String(o.pos), c.width, c.height, w, h, (c.width * +o.m) / 100); g.globalAlpha = +o.op; g.drawImage(resample(logo, w, h), x, y); return c; }, progress, undefined, "-logo", "watermarked.zip", 0, { signal, onFile });
};

// The image converter takes its format from "Convert to".
const conv0 = IMAGE_TOOLS.find((t) => t.slug === "image-converter")!;
conv0.run = async ({ files, o, progress, signal, onFile }) => {
  if (!files.length) return { error: km("Add an image.") };
  // PDF pages and SVG drawings first become pictures (each told about as the file it came from).
  const vec = files.some((f) => isPdf(f) || (isSvg(f) && (num(o.svgScale, 1) !== 1 || num(o.svgW, 0) > 0)));
  const { list, parent, failed } = vec ? await vectorsIn(files, o, signal, onFile) : { list: files, parent: new Map<File, File>(), failed: [] as Failure[] };
  if (!list.length) return { error: failed[0]?.error ?? km("Add an image."), failed };
  const tell: Ctx["onFile"] = onFile && ((f, st) => onFile(parent.get(f) ?? f, st));
  const r = String(o.to) === "pdf" ? await toPdf(list, o, progress, signal, tell) : await each(list, o, (img) => convDraw(img, o, String(o.to)), progress, o.to as Fmt, "", "images.zip", 0, { signal, onFile: tell });
  if (typeof r !== "object" || !r || !("files" in r || "error" in r)) return r;
  if (!failed.length && !parent.size) return r;
  const errors = (r.failed ?? []).map((x) => {
    const original = parent.get(x.original) ?? x.original;
    return { ...x, original, name: original.name };
  });
  return { ...r, ...("files" in r ? { files: r.files.map((f) => ({ ...f, original: f.original instanceof File ? parent.get(f.original) ?? f.original : f.original })) } : {}),
    failed: [...failed, ...errors] };
};
const isPdf = (f: File) => /\.pdf$/i.test(f.name) || f.type === "application/pdf";
const isSvg = (f: File) => /\.svg$/i.test(f.name) || f.type === "image/svg+xml";
const baseOf = (n: string) => n.replace(/\.[^.]+$/, "");
const pngFile = async (c: HTMLCanvasElement | OffscreenCanvas, name: string) => {
  const blob = c instanceof OffscreenCanvas ? await c.convertToBlob({ type: "image/png" }) : await new Promise<Blob>((ok, no) => (c as HTMLCanvasElement).toBlob((b) => (b ? ok(b) : no(new Error(km("The page couldn't be drawn.")))), "image/png"));
  return new File([blob], name, { type: "image/png" });
};
// Each PDF's pages (those asked for, at the DPI asked) and each SVG at the scale asked, as PNG files.
async function vectorsIn(files: File[], o: Vals, signal: AbortSignal | undefined, onFile: Ctx["onFile"]): Promise<{ list: File[]; parent: Map<File, File>; failed: Failure[] }> {
  const list: File[] = [], parent = new Map<File, File>(), failed: Failure[] = [];
  for (const f of files) {
    if (signal?.aborted) break;
    try {
      if (isPdf(f)) {
        onFile?.(f, { state: "working" });
        const { openPdf, closePdf, renderPage, pageSet } = await import("../pdf/common");
        const doc = await openPdf(new Uint8Array(await f.arrayBuffer()));
        try {
          if (!doc.numPages) throw new Error(km("This PDF has no pages."));
          const want = [...pageSet(String(o.pdfPages ?? ""), doc.numPages)].sort((a, b) => a - b), dpi = Math.max(10, Math.min(2400, num(o.pdfDpi, 150)));
          if (!want.length) throw new Error(km("None of those pages are in this PDF (it has {n}).", { n: doc.numPages }));
          for (const i of want) {
            if (signal?.aborted) break;
            const page = await doc.getPage(i + 1), cv = await renderPage(page, dpi / 72, "#ffffff", { signal });
            const pf = await pngFile(cv, `${baseOf(f.name)}${doc.numPages > 1 ? `-page-${i + 1}` : ""}.png`);
            cv.width = cv.height = 0;
            list.push(pf); parent.set(pf, f);
          }
        } finally { void closePdf(doc); }
      } else if (isSvg(f) && (num(o.svgScale, 1) !== 1 || num(o.svgW, 0) > 0)) {
        const url = URL.createObjectURL(f);
        try {
          const img = new Image();
          img.src = url;
          try { await img.decode(); } catch { throw new Error(km("“{name}” couldn't be drawn: the SVG has an error in it. Try SVG Optimizer or open it in a browser to see where.", { name: f.name })); }
          const w0 = img.naturalWidth || 300, h0 = img.naturalHeight || 150, s = num(o.svgW, 0) > 0 ? num(o.svgW, 0) / w0 : num(o.svgScale, 1);
          const cv = canvas(w0 * s, h0 * s);
          ctx(cv).drawImage(img, 0, 0, cv.width, cv.height);
          const pf = await pngFile(cv, `${baseOf(f.name)}.png`);
          list.push(pf); parent.set(pf, f);
        } finally { URL.revokeObjectURL(url); }
      } else list.push(f);
    } catch (e) {
      failed.push({ name: f.name, original: f, error: why(e, isPdf(f) ? km("couldn't be opened as a PDF") : km("couldn't be opened as a picture")) });
      onFile?.(f, { state: "failed", error: failed[failed.length - 1].error });
      if (files.length === 1) throw e;
    }
  }
  return { list, parent, failed };
}
// Pictures to PDF: all in one (in the order given) or one each, on pages their size or on paper.
async function toPdf(files: File[], o: Vals, progress: (p: number) => void, signal: AbortSignal | undefined, onFile: Ctx["onFile"]): Promise<Out> {
  const { pdfOfPictures } = await import("./lib/rawimg");
  const one = o.pdfOne !== false, page = String(o.pdfPage || "fit"), margin = num(o.pdfMargin, 10), q = num(o.q, 0.9);
  const made: { name: string; blob: Blob; original: Blob }[] = [], failed: Failure[] = [], pics: { pic: Awaited<ReturnType<typeof pdfPicture>>; f: File }[] = [];
  let before = 0;
  for (let i = 0; i < files.length; i++) {
    const f = files[i];
    if (signal?.aborted) break;
    onFile?.(f, { state: "working" });
    try {
      const pic = await pdfPicture(convDraw(await decode(f), o, "pdf"), q);
      before += f.size;
      if (one) pics.push({ pic, f });
      else made.push({ name: rename(f.name, "pdf"), blob: new Blob([(await pdfOfPictures([pic], page, margin, baseOf(f.name))) as BlobPart], { type: "application/pdf" }), original: f });
      onFile?.(f, { state: "done", outputs: 1 });
    } catch (e) {
      if (files.length === 1) throw e;
      failed.push({ name: f.name, original: f, error: why(e, km("couldn't be opened as a picture")) });
      onFile?.(f, { state: "failed", error: failed[failed.length - 1].error });
    }
    progress((i + 1) / (files.length + 1));
  }
  if (one && pics.length) {
    const name = pics.length === 1 ? rename(pics[0].f.name, "pdf") : "images.pdf";
    const blob = new Blob([(await pdfOfPictures(pics.map((x) => x.pic), page, margin, baseOf(name))) as BlobPart], { type: "application/pdf" });
    progress(1);
    const note = `${km("{n|one:# page|other:# pages}", { n: pics.length })} · ${bytes(before)} → ${bytes(blob.size)}${failed.length ? ` · ${km("Skipped {n} that couldn't be opened: {names}", { n: failed.length, names: failed.slice(0, 5).map((x) => x.name).join(", ") })}` : ""}`;
    return failed.length ? { files: [{ name, blob }], zip: "images.zip", note, failed } : { pdf: blob, name, note };
  }
  progress(1);
  if (!made.length) return { error: failed[0]?.error ?? km("Add an image."), failed };
  return made.length === 1 && files.length === 1 ? { pdf: made[0].blob, name: made[0].name } : { files: made, zip: "pdfs.zip", failed };
}

// The resizer: print sizes carry their DPI into the file; "several sizes" makes a set per
// picture (widths for srcset, or 1×/2×/3×) plus the <img> code that uses them.
const rs0 = IMAGE_TOOLS.find((t) => t.slug === "image-resizer")!;
rs0.run = async ({ files, o, progress, signal, onFile }) => {
  if (o.mode === "print") return each(files, o, (img) => resizeTo(img, o), progress, undefined, "", "resized.zip", Math.round(num(o.dpi, 300)), { signal, onFile });
  if (o.mode !== "set") return each(files, o, (img) => resizeTo(img, o), progress, undefined, "", "resized.zip", 0, { signal, onFile });
  if (!files.length) return { error: km("Add an image.") };
  const retina = o.setKind === "retina";
  const widths = retina ? [1, 2, 3].map((k) => Math.round(num(o.base, 400) * k)) : [...new Set(String(o.widths).split(/[\s,;]+/).map((v) => Math.round(+v)).filter((v) => v > 0 && v <= 20000))].sort((a, b) => a - b);
  if (!widths.length) return { error: km("Type at least one width, like 320, 640, 1280.") };
  const out: { name: string; blob: Blob; original?: Blob }[] = [], failed: Failure[] = [], skipped: string[] = [], html: string[] = [];
  for (let i = 0; i < files.length; i++) {
    const f = files[i];
    if (signal?.aborted) break;
    onFile?.(f, { state: "working" });
    try {
      const img = await decode(f), ff = outFmt(o, f), x = encFrom(o, f), kb = num(o.e_kb, 0), made: [string, number, number][] = [];
      for (const [j, w] of widths.entries()) {
        if (w > img.width) { skipped.push(km("{name} at {w} px (the original is {orig} px wide)", { name: f.name, w, orig: img.width })); continue; }
        const h = Math.round((img.height * w) / img.width), c = resizeTo(img, o, [w, h, false]);
        const blob = kb > 0 && IMAGE_FORMATS[ff as ImageFormatId]?.controls.includes("target") ? (await encodeUnder(c, ff, kb * 1024, x)).blob : await encode(c, ff, num(o.q, 0.9), true, x);
        const name = rename(f.name, extOf(ff, f.name), retina ? (j ? `@${j + 1}x` : "") : `-${w}w`);
        out.push({ name, blob, original: f }); made.push([name, w, h]);
      }
      if (made.length) {
        const [n0, w0, h0] = made[0], alt = f.name.replace(/\.[^.]+$/, "").replace(/[-_]+/g, " ").replace(/"/g, "&quot;");
        html.push(retina
          ? `<img src="${n0}" srcset="${made.map(([n], k) => `${n} ${k + 1}x`).join(", ")}" width="${w0}" height="${h0}" alt="${alt}">`
          : `<img src="${made[Math.min(1, made.length - 1)][0]}" srcset="${made.map(([n, w]) => `${n} ${w}w`).join(", ")}" sizes="(max-width: ${made[made.length - 1][1]}px) 100vw, ${made[made.length - 1][1]}px" width="${made[made.length - 1][1]}" height="${made[made.length - 1][2]}" alt="${alt}">`);
      }
      onFile?.(f, { state: "done", outputs: made.length });
    } catch (e) {
      failed.push({ name: f.name, original: f, error: why(e, km("couldn't be opened as a picture")) });
      onFile?.(f, { state: "failed", error: failed[failed.length - 1].error });
    }
    progress((i + 1) / files.length);
  }
  if (!out.length) return { error: skipped.length ? km("Every size is bigger than the picture ({what}). Pick smaller widths.", { what: skipped[0] }) : failed[0]?.error ?? km("Nothing was made."), failed };
  out.push({ name: "srcset.html", blob: new Blob([`<!-- Paste where the picture goes. Generated by AllKit. -->\n${html.join("\n")}\n`], { type: "text/html" }) });
  const note = km("{n|one:# picture|other:# pictures} from {f|one:# file|other:# files} · srcset.html has the <img> code", { n: out.length - 1, f: files.length }) + (skipped.length ? ` · ${km("Not made (would be enlarged): {list}", { list: `${skipped.slice(0, 4).join(", ")}${skipped.length > 4 ? "…" : ""}` })}` : "") + (failed.length ? ` · ${km("Skipped {n} that couldn't be opened", { n: failed.length })}` : "");
  return { files: out, zip: "sizes.zip", note, failed };
};

// Rotate says when the camera's tag already turned the photo upright, so an extra 90° isn't a surprise.
const rot0 = IMAGE_TOOLS.find((t) => t.slug === "rotate-image")!, rotRun = rot0.run!;
rot0.run = async (c) => {
  const r = await rotRun(c);
  const turned: string[] = [];
  for (const f of c.files.slice(0, 50)) { if (!/\.jpe?g$|\.jfif$/i.test(f.name)) continue; try { const n = readExif(await f.slice(0, 131072).arrayBuffer()).Orientation; if (typeof n === "number" && n > 1) turned.push(f.name); } catch { /* no EXIF */ } }
  if (turned.length && r && typeof r === "object" && !("error" in r && r.error)) { const x = r as { note?: string }; x.note = `${x.note ?? ""} · ${turned.length === 1 ? km("{name} had a camera rotation tag; it was turned upright first, as photo apps show it", { name: turned[0] }) : km("{n} photos had a camera rotation tag; they were turned upright first, as photo apps show them", { n: turned.length })}`; }
  return r;
};

// Passport photos carry the DPI they were laid out at, so they print at the true size.
const pp0 = IMAGE_TOOLS.find((t) => t.slug === "passport-photo-maker")!;
pp0.run = async ({ files, o, progress, signal, onFile }) => {
  const dpi = Math.round(Math.min(1200, Math.max(100, num(o.dpi, 300))));
  if (!o.headCheck) return each(files, o, (img) => passportFn(img, o), progress, undefined, "", "passport-photos.zip", dpi, { signal, onFile });
  const rule = ruleFor(String(o.size)), box = passportBox(o), seen = new Map<File, HeadReport>();
  const r = await each(files, o, async (img, _o, f, _i, c) => {
    const rep = await headReport(img, o, rule, box, c.progress, c.signal);
    seen.set(f, rep);
    return passportFn(rep.src, { ...o, zoom: rep.zoom, up: rep.up });
  }, progress, undefined, "", "passport-photos.zip", dpi, { signal, onFile });
  return withHeadReport(r, files, seen, rule);
};

// ---- Animations (GIF, animated WebP, APNG in; GIF, MP4 or WebM out)
// Every tool reads the frames with their timing, changes them, and writes them back
// with the same output choices: colours, dither and loops for GIF; a video codec otherwise.
type Anim = { frames: Cv[]; delays: number[] };
const ANIM_ACCEPT = ".gif,.webp,.png,.apng,image/gif,image/webp,image/apng";
const animOut = (def: "gif" | "mp4" = "gif"): Opt[] => [
  { ...sel("afmt", "Save as", def === "gif" ? [["gif", "GIF"], ["mp4", "MP4 video (much smaller)"], ["webm", "WebM video"]] : [["mp4", "MP4 video"], ["webm", "WebM video"], ["gif", "GIF"]]), group: "Output" },
  { ...own(sel("colors", "Colours", [["256", "256 (best)"], ["128", "128"], ["64", "64"], ["32", "32"], ["16", "16"]]), { kind: "number", min: 2, max: 256, default: "48" }), group: "Output", when: { key: "afmt", is: ["gif"] }, help: "Fewer colours make a smaller GIF." } as Opt,
  { ...tog("dither", "Dither (smoother gradients, bigger file)", true), group: "Output", when: { key: "afmt", is: ["gif"] } },
  { ...nm("loop", "Loops (0 = forever)", 0, 0, 1000), group: "Output", when: { key: "afmt", is: ["gif"] } },
  { ...nm("vloops", "Repeat in the video", 1, 1, 100, 1, "×"), group: "Output", when: { key: "afmt", is: ["mp4", "webm"] }, help: "Videos don't loop by themselves; this plays the animation several times in one file." },
];
async function writeAnim(a: Anim, o: Vals, base0: string, before: number): Promise<Out> {
  if (!a.frames.length) return { error: km("No frames left to save.") };
  const f = String(o.afmt || "gif");
  if (f === "gif") {
    const { encodeGif } = await import("./lib/gif");
    const blob = encodeGif(a.frames.map((c, i) => ({ data: ctx(c).getImageData(0, 0, c.width, c.height).data, w: c.width, h: c.height, delay: Math.max(20, a.delays[i] || 100) })), { loop: num(o.loop, 0), dither: o.dither !== false, colors: num(o.colors, 256) });
    return { image: blob, name: `${base0}.gif`, note: `${km("{n|one:# frame|other:# frames}", { n: a.frames.length })} · ${a.frames[0].width} × ${a.frames[0].height} · ${bytes(before)} → ${bytes(blob.size)}` };
  }
  const { lib, formatOf, CODECS_FOR } = await import("./lib/vconv");
  const m = await lib(), fmtId = f === "webm" ? "webm" : "mp4";
  // Video sizes must be even: pad by a pixel where needed.
  const W = a.frames[0].width + (a.frames[0].width % 2), H = a.frames[0].height + (a.frames[0].height % 2);
  let codec: (typeof CODECS_FOR)["mp4"][number] | undefined;
  for (const c of CODECS_FOR[fmtId]) if (c !== "hevc" && (await m.canEncodeVideo(c, { width: W, height: H }))) { codec = c; break; }
  if (!codec) throw new Error(km("This browser can't write {format} video. Save as GIF instead.", { format: fmtId.toUpperCase() }));
  const output = new m.Output({ format: formatOf(m, fmtId), target: new m.BufferTarget() });
  const cv = new OffscreenCanvas(W, H), g = cv.getContext("2d")!;
  const src = new m.CanvasSource(cv, { codec, bitrate: new m.Quality("high") });
  output.addVideoTrack(src, { frameRate: Math.min(60, Math.max(1, Math.round(1000 / (a.delays.reduce((x, y) => x + y, 0) / a.delays.length || 100)))) });
  await output.start();
  let t = 0;
  for (let k = 0; k < Math.max(1, num(o.vloops, 1)); k++) for (const [i, c] of a.frames.entries()) {
    g.fillStyle = "#fff"; g.fillRect(0, 0, W, H); g.drawImage(c, 0, 0);
    const d = Math.max(20, a.delays[i] || 100) / 1000; await src.add(t, d); t += d;
  }
  await output.finalize();
  const blob = new Blob([(output.target as InstanceType<typeof m.BufferTarget>).buffer!], { type: fmtId === "webm" ? "video/webm" : "video/mp4" });
  return { video: blob, name: `${base0}.${fmtId}`, note: `${km("{n|one:# frame|other:# frames}", { n: a.frames.length })} · ${fmt(t, 2)} s · ${bytes(before)} → ${bytes(blob.size)}` };
}
const animTool = (x: { slug: string; name: string; desc: string; keywords?: string; opts: Opt[]; box?: KitTool["box"]; def?: "gif" | "mp4"; suffix: string; fx: (a: Anim, o: Vals, first: ImageBitmap) => Anim | Promise<Anim> }): KitTool => batchify(raw({
  slug: x.slug, name: x.name, desc: x.desc, keywords: x.keywords, input: "file", accept: ANIM_ACCEPT, live: false, box: x.box, opts: [...x.opts, ...animOut(x.def)],
  run: async ({ files, o, progress }) => {
    const { frames, delays, total } = await grabFrames(files[0]);
    progress(0.3);
    const a = await x.fx({ frames: frames.map((f) => draw(f)), delays }, o, frames[0]);
    progress(0.6);
    const r = await writeAnim(a, o, `${files[0].name.replace(/\.[^.]+$/, "")}${x.suffix}`, files[0].size);
    if (total > frames.length && r && typeof r === "object" && "note" in r) { const y = r as { note?: string }; y.note = `${y.note} · ${km("only the first {n} of {total} frames fit in this device's memory", { n: frames.length, total })}`; }
    return r;
  },
}));
const mapFrames = (a: Anim, f: (c: Cv) => Cv): Anim => ({ frames: a.frames.map(f), delays: a.delays });

IMAGE_TOOLS.push(
  animTool({ slug: "gif-resizer", name: "GIF Resizer", desc: "Resize an animated GIF, WebP or APNG by width, height or percent, every frame and its timing kept", keywords: "resize gif smaller animation", suffix: "-resized",
    opts: [sel("mode", "Resize by", [["width", "Width"], ["height", "Height"], ["percent", "Percentage"]]), { ...nm("w", "Width", 320, 8, 4000, 1, "px"), when: { key: "mode", is: ["width"] } }, { ...nm("h", "Height", 240, 8, 4000, 1, "px"), when: { key: "mode", is: ["height"] } }, { ...nm("pct", "Percent", 50, 1, 400, 1, "%"), when: { key: "mode", is: ["percent"] } }, { ...sel("method", "Resampling", METHODS), help: "Nearest keeps pixel art blocky." }],
    fx: (a, o) => { const W0 = a.frames[0].width, H0 = a.frames[0].height, k = o.mode === "height" ? num(o.h, 240) / H0 : o.mode === "percent" ? num(o.pct, 50) / 100 : num(o.w, 320) / W0; return mapFrames(a, (c) => resizeWith(c, W0 * k, H0 * k, (o.method as Method) || "smooth")); } }),
  animTool({ slug: "gif-cropper", name: "GIF Cropper", desc: "Crop an animated GIF, WebP or APNG: drag a box on the first frame or pick a shape", keywords: "crop gif animation", suffix: "-cropped", box: { x: "x", y: "y", w: "w", h: "h", ratio: "ratio", noun: "crop box" },
    opts: [sel("ratio", "Shape", RATIOS, "free"), { ...rg("x", "Area left", 0, 0, 100, 0.1, "%"), group: "Area" }, { ...rg("y", "Area top", 0, 0, 100, 0.1, "%"), group: "Area" }, { ...rg("w", "Area width", 100, 1, 100, 0.1, "%"), group: "Area" }, { ...rg("h", "Area height", 100, 1, 100, 0.1, "%"), group: "Area" }],
    fx: (a, o) => { const r = cropRect(a.frames[0].width, a.frames[0].height, { ...o, anchor: "c" }); return mapFrames(a, (c) => { const d = canvas(r.w, r.h); ctx(d).drawImage(c, r.x, r.y, r.w, r.h, 0, 0, d.width, d.height); return d; }); } }),
  animTool({ slug: "gif-reverse", name: "Reverse GIF", desc: "Play an animated GIF backwards, or back and forth (boomerang)", keywords: "reverse gif boomerang backwards", suffix: "-reversed",
    opts: [sel("how", "Play", [["reverse", "Backwards"], ["boomerang", "Forwards, then backwards (boomerang)"], ["back-forth", "Backwards, then forwards"]])],
    fx: (a, o) => { const idx = a.frames.map((_, i) => i), rev = [...idx].reverse(), seq = o.how === "boomerang" ? [...idx, ...rev.slice(1, -1)] : o.how === "back-forth" ? [...rev, ...idx.slice(1, -1)] : rev; return { frames: seq.map((i) => a.frames[i]), delays: seq.map((i) => a.delays[i]) }; } }),
  animTool({ slug: "gif-rotate", name: "Rotate or Flip GIF", desc: "Turn an animated GIF by 90°, 180° or 270°, or mirror it, every frame", keywords: "rotate gif flip mirror", suffix: "-rotated",
    opts: [sel("a", "Turn", [["90", "90° right"], ["-90", "90° left"], ["180", "180°"], ["0", "Don't turn"]]), sel("flip", "Flip", [["none", "No"], ["h", "Left to right (mirror)"], ["v", "Top to bottom"]])],
    fx: (a, o) => mapFrames(a, (c) => { const r = (num(o.a, 0) * Math.PI) / 180, side = Math.abs(num(o.a, 0)) === 90, d = canvas(side ? c.height : c.width, side ? c.width : c.height), g = ctx(d); g.translate(d.width / 2, d.height / 2); if (o.flip === "h") g.scale(-1, 1); else if (o.flip === "v") g.scale(1, -1); g.rotate(r); g.drawImage(c, -c.width / 2, -c.height / 2); return d; }) }),
  animTool({ slug: "gif-optimizer", name: "GIF Optimizer", desc: "Make an animated GIF smaller: fewer colours, fewer frames, smaller size; says how much it saved", keywords: "compress gif optimize smaller reduce size", suffix: "-small",
    opts: [nm("every", "Keep every", 1, 1, 10, 1, "frame(s)"), nm("maxw", "Largest width (0 = keep)", 0, 0, 4000, 1, "px")],
    fx: (a, o) => {
      const step = Math.max(1, Math.round(num(o.every, 1))), mw = num(o.maxw, 0), frames: Cv[] = [], delays: number[] = [];
      // Dropped frames give their time to the one kept, so the length stays the same.
      for (let i = 0; i < a.frames.length; i += step) { let c = a.frames[i]; if (mw && c.width > mw) c = resizeWith(c, mw, (c.height * mw) / c.width, "lanczos"); frames.push(c); delays.push(a.delays.slice(i, i + step).reduce((x, y) => x + (y || 100), 0)); }
      return { frames, delays };
    } }),
  animTool({ slug: "add-text-to-gif", name: "Add Text to GIF", desc: "Put a caption on an animated GIF: size, colour, outline, top, middle or bottom, on all frames or some", keywords: "caption meme gif text", suffix: "-text",
    opts: [tx("text", "Text", "When it finally works"), rg("size", "Size", 10, 3, 30, 0.5, "% of height"), sel("pos", "Where", [["b", "Bottom"], ["t", "Top"], ["c", "Middle"]]), col("color", "Colour", "#ffffff"), col("stroke", "Outline", "#000000"), nm("from", "From frame", 1, 1, 100000), nm("to", "To frame (0 = last)", 0, 0, 100000)],
    fx: (a, o) => { const from = Math.max(1, num(o.from, 1)) - 1, to = num(o.to, 0) || a.frames.length; return { delays: a.delays, frames: a.frames.map((c, i) => { if (i < from || i >= to || !String(o.text).trim()) return c; const g = ctx(c), px = Math.max(8, (c.height * num(o.size, 10)) / 100); g.font = `800 ${px}px Impact, "Arial Black", system-ui, sans-serif`; g.textAlign = "center"; g.textBaseline = o.pos === "t" ? "top" : o.pos === "c" ? "middle" : "bottom"; const lines = wrap(g, String(o.text), c.width * 0.92), lh = px * 1.1, y0 = o.pos === "t" ? c.height * 0.04 : o.pos === "c" ? c.height / 2 - ((lines.length - 1) * lh) / 2 : c.height * 0.96 - (lines.length - 1) * lh; g.lineJoin = "round"; g.lineWidth = px / 7; g.strokeStyle = String(o.stroke); g.fillStyle = String(o.color); lines.forEach((l, k) => { g.strokeText(l, c.width / 2, y0 + k * lh); g.fillText(l, c.width / 2, y0 + k * lh); }); return c; }) }; } }),
  animTool({ slug: "gif-to-mp4", name: "GIF to MP4", desc: "Turn an animated GIF, WebP or APNG into an MP4 or WebM video, often 5 to 10 times smaller; repeat it as many times as you like", keywords: "gif to video mp4 webm convert", suffix: "", def: "mp4", opts: [], fx: (a) => a }),
  raw({ slug: "gif-loop-count", name: "Change GIF Loop Count", desc: "Make a GIF play forever, once, or a set number of times, without re-encoding a single frame", keywords: "gif loop forever once repeat", input: "files", accept: ".gif,image/gif", opts: [own(sel("plays", "Plays", [["0", "Forever"], ["1", "Once"], ["2", "Twice"], ["3", "3 times"]]), { kind: "number", min: 1, max: 65536, default: "5" })], run: async ({ files, o }) => {
    if (!files.length) return { error: km("Add a GIF.") };
    const out: { name: string; blob: Blob; original: Blob }[] = [], failed: Failure[] = [];
    for (const f of files) {
      try { out.push({ name: f.name, blob: new Blob([setGifLoops(new Uint8Array(await f.arrayBuffer()), num(o.plays, 0)) as BlobPart], { type: "image/gif" }), original: f }); }
      catch (e) { failed.push({ name: f.name, original: f, error: why(e, km("isn't a GIF")) }); }
    }
    if (!out.length) return { error: failed[0]?.error ?? km("Add a GIF."), failed };
    const said = num(o.plays, 0) ? km("Now plays {n|one:# time|other:# times}; frames untouched.", { n: num(o.plays, 0) }) : km("Now plays forever; frames untouched.");
    return out.length === 1 && files.length === 1 ? { image: out[0].blob, name: out[0].name, note: said } : { files: out, zip: "gifs.zip", note: said, failed };
  } }),
);
// GIF Maker and GIF Speed Changer save through the same GIF / MP4 / WebM writer as the other
// animation tools (they sit earlier in the list, so they're filled in here).
const SHAPES: [string, string][] = [["first", "Same as the first picture"], ["1:1", "Square 1:1"], ["4:5", "Portrait 4:5"], ["16:9", "Wide 16:9"], ["9:16", "Story 9:16"], ["4:3", "4:3"]];
Object.assign(IMAGE_TOOLS.find((t) => t.slug === "gif-maker")!, raw({ slug: "gif-maker", name: "GIF Maker", desc: "Turn photos into an animated GIF, MP4 or WebM, with a time for each frame and crossfades", featured: true, keywords: "animated gif from images slideshow", input: "files", accept: ACCEPT, live: false, opts: [
  nm("delay", "Frame time", 500, 20, 10000, 10, "ms"),
  { ...tx("delays", "Time for each picture (optional)", "", "e.g. 1500, 400, 400"), help: "In milliseconds, in order, comma-separated. Pictures without one use the frame time above." },
  { ...nm("fade", "Crossfade", 0, 0, 2000, 50, "ms"), help: "Blends each picture into the next with in-between frames (one every 50 ms)." },
  nm("w", "Width", 480, 16, 1600, 1, "px"), sel("shape", "Shape", SHAPES),
  sel("fit", "Fit", [["cover", "Fill and crop"], ["contain", "Fit inside"]]), { ...col("bg", "Background", "#ffffff"), when: { key: "fit", is: ["contain"] } },
  tog("boomerang", "Boomerang (play back and forth)"),
  ...animOut("gif"),
], run: async ({ files, o, progress }) => {
  if (!files.length) return { error: km("Add images.") };
  const imgs = await Promise.all(files.map(decode)), W = Math.round(num(o.w, 480));
  const shape = String(o.shape || "first"), r = shape === "first" ? imgs[0].width / imgs[0].height : ratioOf(shape), H = Math.max(1, Math.round(W / r));
  const list = String(o.delays || "").split(/[\s,;]+/).filter(Boolean).map(Number), base = num(o.delay, 500);
  const frames0 = imgs.map((im0) => { const c = canvas(W, H), g = ctx(c); g.fillStyle = String(o.bg || "#fff"); g.fillRect(0, 0, W, H); const s = o.fit === "cover" ? Math.max(W / im0.width, H / im0.height) : Math.min(W / im0.width, H / im0.height); const w = im0.width * s, h = im0.height * s; g.drawImage(resample(im0, w, h), (W - w) / 2, (H - h) / 2); return c; });
  let seq = frames0.map((c, i) => ({ c, d: Math.max(20, Number.isFinite(list[i]) && list[i] > 0 ? list[i] : base) }));
  if (o.boomerang && seq.length > 2) seq = [...seq, ...seq.slice(1, -1).reverse()];
  progress(0.4);
  // Crossfades: blended frames between each picture and the next (and back to the first when it loops).
  const steps = Math.round(num(o.fade, 0) / 50), out: { c: Cv; d: number }[] = [];
  seq.forEach((x, i) => {
    out.push(x);
    const nx = seq[(i + 1) % seq.length];
    if (!steps || seq.length < 2 || (i === seq.length - 1 && String(o.afmt || "gif") === "gif" && num(o.loop, 0) === 1)) return;
    for (let k = 1; k <= steps; k++) { const c = canvas(W, H), g = ctx(c); g.drawImage(x.c, 0, 0); g.globalAlpha = k / (steps + 1); g.drawImage(nx.c, 0, 0); out.push({ c, d: 50 }); }
  });
  progress(0.6);
  return writeAnim({ frames: out.map((x) => x.c), delays: out.map((x) => x.d) }, o, "animation", files.reduce((s, f) => s + f.size, 0));
} }));
Object.assign(IMAGE_TOOLS.find((t) => t.slug === "gif-speed-changer")!, animTool({ slug: "gif-speed-changer", name: "GIF Speed Changer", desc: "Speed up, slow down, set the frame rate or total length of an animated GIF, WebP or APNG; trim it, thin out frames or play it backwards", keywords: "gif speed slow fast fps trim", suffix: "-edited",
  opts: [
    sel("how", "Change", [["speed", "Speed"], ["fps", "Frame rate"], ["dur", "Total length"]]),
    { ...rg("speed", "Speed", 1.5, 0.1, 5, 0.05, "×"), when: { key: "how", is: ["speed"] } },
    { ...nm("fps", "Frames per second", 10, 1, 50), when: { key: "how", is: ["fps"] }, help: "Every frame gets the same time. GIFs count time in hundredths of a second, so 50 is the most." },
    { ...nm("dur", "Total length", 2, 0.1, 600, 0.1, "s"), when: { key: "how", is: ["dur"] }, help: "Each frame keeps its share of the time." },
    { ...nm("from", "From frame", 1, 1, 100000), group: "Trim" }, { ...nm("to", "To frame (0 = last)", 0, 0, 100000), group: "Trim" },
    { ...nm("every", "Keep every", 1, 1, 20, 1, "frame(s)"), group: "Trim", help: "2 keeps every other frame: a smaller file, same speed (the dropped frames' time goes to the ones kept)." },
    tog("reverse", "Reverse"), nm("w", "Width (0 = keep)", 0, 0, 1600, 1, "px"),
  ],
  fx: (a, o) => {
    const n = a.frames.length, from = Math.min(n, Math.max(1, Math.round(num(o.from, 1)))) - 1, to = Math.min(n, Math.round(num(o.to, 0)) || n), every = Math.max(1, Math.round(num(o.every, 1)));
    if (from >= to) throw new Error(km("The animation has {n|one:# frame|other:# frames}; “From” must be below “To”.", { n }));
    let frames: Cv[] = [], delays: number[] = [];
    for (let i = from; i < to; i += every) { frames.push(a.frames[i]); let d = 0; for (let j = i; j < Math.min(i + every, to); j++) d += a.delays[j] || 100; delays.push(d); }
    const total = delays.reduce((s, d) => s + d, 0);
    delays = o.how === "fps" ? delays.map(() => 1000 / Math.max(1, num(o.fps, 10))) : o.how === "dur" ? delays.map((d) => (d * num(o.dur, 2) * 1000) / total) : delays.map((d) => d / Math.max(0.01, num(o.speed, 1.5)));
    delays = delays.map((d) => Math.max(20, Math.round(d / 10) * 10));
    if (o.reverse) { frames = frames.reverse(); delays = delays.reverse(); }
    const W = Math.round(num(o.w, 0));
    if (W && W !== frames[0].width) { const H = Math.round((W * frames[0].height) / frames[0].width); frames = frames.map((c) => resample(c, W, H)); }
    return { frames, delays };
  } }));

// The GIF's NETSCAPE2.0 loop block, set without touching the frames: `plays` 0 is forever,
// 1 is once (the block is removed), n plays n times (the block says n − 1 repeats).
export function setGifLoops(b: Uint8Array, plays: number): Uint8Array {
  if (String.fromCharCode(...b.subarray(0, 6)) !== "GIF89a" && String.fromCharCode(...b.subarray(0, 6)) !== "GIF87a") throw new Error(km("That isn't a GIF."));
  let p = 13;
  if (b[10] & 0x80) p += 3 * 2 ** ((b[10] & 7) + 1);
  // Find an existing loop block before the first image.
  let at = -1, end = -1;
  for (let q = p; q < b.length;) {
    if (b[q] === 0x21) {
      if (b[q + 1] === 0xff && String.fromCharCode(...b.subarray(q + 3, q + 14)) === "NETSCAPE2.0") { at = q; }
      let r = q + 2; while (r < b.length && b[r]) r += b[r] + 1; r++;
      if (at === q) { end = r; break; }
      q = r;
    } else break;
  }
  const block = plays === 1 ? new Uint8Array(0) : new Uint8Array([0x21, 0xff, 11, ...new TextEncoder().encode("NETSCAPE2.0"), 3, 1, (plays ? plays - 1 : 0) & 255, ((plays ? plays - 1 : 0) >> 8) & 255, 0]);
  const head = b.subarray(0, at >= 0 ? at : p), tail = b.subarray(at >= 0 ? end : p), r = new Uint8Array(head.length + block.length + tail.length);
  r.set(head); r.set(block, head.length); r.set(tail, head.length + block.length);
  if (b[0] === 0x47 && r[4] === 0x37) r[4] = 0x39; // a loop block needs GIF89a
  return r;
}

// A byte-for-byte fallback must not undo requested resizing, format, or privacy.
async function canKeepCompressedOriginal(original: File, encoded: Blob, o: Vals) {
  if (o.keepSmaller === false || o.keepExif !== true || +o.maxw > 0 || +o.e_kb > 0 || o.looks || o.e_lossless || encoded.size < original.size) return false;
  const format = outFmt(o, original);
  const type = format === "jpeg" || format === "png" || format === "webp" ? `image/${format}` : "";
  if (encoded.type !== type || (format === "png" && +o.e_colors > 0) || (format === "jpeg" && (o.e_sub === "420" || o.e_sub === "444"))) return false;
  const h = new Uint8Array(await original.slice(0, 12).arrayBuffer());
  const ascii = (at: number, value: string) => [...value].every((ch, i) => h[at + i] === ch.charCodeAt(0));
  if (encoded.type === "image/jpeg") return h[0] === 0xff && h[1] === 0xd8 && h[2] === 0xff;
  if (encoded.type === "image/png") return [137, 80, 78, 71, 13, 10, 26, 10].every((n, i) => h[i] === n);
  if (encoded.type === "image/webp") return ascii(0, "RIFF") && ascii(8, "WEBP");
  return false;
}
const cmp0 = IMAGE_TOOLS.find((t) => t.slug === "image-compressor")!, cmpRun = cmp0.run!;
cmp0.run = async (c) => {
  // The tool-level photo-details switch is authoritative, including saved recipes.
  // Ignore the former format-specific setting so stale keys cannot restore metadata.
  const r = await cmpRun({ ...c, o: { ...c.o, e_meta: "strip", keepExif: c.o.keepExif === true } });
  if (!r || typeof r !== "object" || "error" in r) return r;
  const list: { name: string; blob: Blob; original?: Blob }[] = "files" in r ? (r.files as { name: string; blob: Blob; original?: Blob }[]) : "image" in r ? [{ name: r.name, blob: r.image, original: c.files[0] }] : [];
  let kept = 0, before = 0, after = 0;
  for (const x of list) {
    const o0 = x.original;
    if (o0 instanceof File && await canKeepCompressedOriginal(o0, x.blob, c.o)) { x.blob = o0; x.name = (o0 as File).name ?? x.name; kept++; }
    before += o0?.size ?? 0; after += x.blob.size;
  }
  const saved = before ? Math.round((1 - after / before) * 100) : 0;
  const keptSaid = !kept ? "" : kept === 1 && list.length === 1 ? km("It was already smaller than this setting makes it: kept as it was") : kept === 1 ? km("1 of {n} was already smaller than this setting makes it: kept as it was", { n: list.length }) : km("{kept} of {n} were already smaller than this setting makes them: kept as they were", { kept, n: list.length });
  const note = `${bytes(before)} → ${bytes(after)} (${saved >= 0 ? km("{n}% smaller", { n: saved }) : km("{n}% bigger", { n: -saved })})${keptSaid ? ` · ${keptSaid}` : ""}`;
  if ("image" in r && list[0]) return { ...r, image: list[0].blob, name: list[0].name, note };
  // What each() said after its "before → after" (files skipped, the run stopped), in whichever language.
  return { ...r, note: note + (((r as { note?: string }).note ?? "").match(/ · .*$/)?.[0] ?? "") };
};

// What this family's tools load on demand, for the offline warm-up (components/kit/KitWorkspace.tsx).
export const prepare = prepareImageCode;
// One-file tools that make files take many: each is done on its own with the same settings.
batchSome(IMAGE_TOOLS, ["split-scanned-photos", "split-image", "gif-to-frames"]);
// The cut-out screen with a refine brush (components/kit/custom/CutoutRefine.tsx); the options above are its settings.
IMAGE_TOOLS.find((t) => t.slug === "ai-background-remover")!.custom = "cutout";

// Convert Images' pair pages, made last so they carry everything the converter has.
conv0.convert = { from: "from", to: "to", accept: Object.fromEntries(FROM.map(([k, , acc]) => [k, acc])) };
const fmtName = (f: string) => (f === "jpeg" ? "JPG" : f.toUpperCase());
for (const [slug, from, to, extra] of IMAGE_PAIRS) {
  const key = FROM.find(([, l]) => l === from)![0];
  IMAGE_TOOLS.push(pairOf(conv0, slug, `${from} to ${fmtName(to)}`, `Convert ${from} ${from === "PDF" ? "pages" : "images"} to ${fmtName(to)} (or any other format) in your browser, in bulk${extra}`, { from: key, to }, `${from} ${to} convert`));
}
// Pages people search for by other names: any pictures into one PDF, and SVG drawn sharp as PNG
// (once a Design tool of its own; its address and name are kept).
IMAGE_TOOLS.push(
  pairOf(conv0, "images-to-pdf", "Images to PDF", "Put JPG, PNG, HEIC, WebP or any pictures into one PDF (or one each), on A4, Letter or pages their own size, in your browser", { from: "any", to: "pdf" }, "images to pdf photos to pdf pictures to pdf convert"),
  pairOf(conv0, "svg-to-png", "SVG to PNG", "Render SVG files to sharp PNGs at any size", { from: "svg", to: "png", svgScale: 2 }, "svg to png render rasterize convert"),
);

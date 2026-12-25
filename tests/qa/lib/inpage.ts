// Runs inside the browser under test (bundled by tests/qa/lib/bundle.mjs with
// the whole kit). window.QA.run(slug, spec) calls a kit tool's run() the way
// KitWorkspace does and describes what came back: decoded images, audio and
// video, parsed PDFs, SVG and JSON, and text flags such as NaN or undefined.
import { KIT } from "@/lib/kit";
import { runKitTool, type Out, type Vals } from "@/lib/kit/types";
import { PDFDocument } from "pdf-lib";
import { readExif } from "@/lib/kit/lib/exif";

type Spec = { text?: string; text2?: string; files?: string[]; o?: Vals; full?: boolean; abortOnFrame?: boolean };

let FULL = false;
const fxCache = new Map<string, Promise<File>>();
// Fixtures come from the Node side through a routed URL, named as on disk
// (an "as" suffix renames: "empty.txt>empty.png").
const fx = (n: string) => {
  if (!fxCache.has(n)) {
    const [src, as] = n.split(">");
    fxCache.set(n, fetch(`/__qa/fx/${src}`).then(async (r) => {
      if (!r.ok) throw new Error(`fixture ${src}: ${r.status}`);
      const b = await r.blob();
      const name = as ?? src;
      const ext = name.split(".").pop()!.toLowerCase();
      const type = ({ png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp", gif: "image/gif", bmp: "image/bmp", tiff: "image/tiff", avif: "image/avif", svg: "image/svg+xml", ico: "image/x-icon", heic: "image/heic", pdf: "application/pdf", csv: "text/csv", tsv: "text/tab-separated-values", json: "application/json", txt: "text/plain", zip: "application/zip", wav: "audio/wav", mp3: "audio/mpeg", ogg: "audio/ogg", m4a: "audio/mp4", flac: "audio/flac", mp4: "video/mp4", webm: "video/webm", mov: "video/quicktime", ttf: "font/ttf", docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation" } as Record<string, string>)[ext] ?? "";
      return new File([b], name, { type });
    }));
  }
  return fxCache.get(n)!;
};

const BAD = /\bNaN\b|\bundefined\b|\[object [A-Z]\w*\]|\bInfinity\b|Invalid Date/;
const BAD_CELL = /^(null|undefined|NaN)$|\bNaN\b|\bundefined\b|\[object [A-Z]\w*\]|\bInfinity\b|Invalid Date/;
const flag = (s: string, flags: Set<string>, cell = false) => {
  const m = String(s).match(cell ? BAD_CELL : BAD);
  if (m) flags.add(`text has "${m[0]}"`);
};

async function decodeImage(blob: Blob) {
  const url = URL.createObjectURL(blob);
  try {
    const img = new Image();
    img.src = url;
    await Promise.race([img.decode(), new Promise((_, rej) => setTimeout(() => rej(new Error("decode timeout")), 8000))]);
    // The last pixel's colour: row-by-row decoding errors pile up there.
    const c = document.createElement("canvas"); c.width = img.naturalWidth; c.height = img.naturalHeight;
    const g = c.getContext("2d")!; g.drawImage(img, 0, 0);
    const p = c.width && c.height ? g.getImageData(c.width - 1, c.height - 1, 1, 1).data : [0, 0, 0];
    return { w: img.naturalWidth, h: img.naturalHeight, last: `${p[0]},${p[1]},${p[2]}` };
  } finally { URL.revokeObjectURL(url); }
}

async function decodeAudio(blob: Blob) {
  const Ctx = window.OfflineAudioContext || (window as unknown as { webkitOfflineAudioContext: typeof OfflineAudioContext }).webkitOfflineAudioContext;
  const ctx = new Ctx(1, 44100, 44100);
  const bytes = await blob.arrayBuffer();
  // Chromium can't decode AIFF at all, so an AIFF's header is read instead (its COMM chunk).
  const v = new DataView(bytes), tag = (o: number) => String.fromCharCode(...new Uint8Array(bytes, o, 4));
  if (bytes.byteLength >= 54 && tag(0) === "FORM" && tag(8) === "AIFF" && tag(12) === "COMM") {
    const ch = v.getUint16(20), frames = v.getUint32(22), rate = v.getUint32(30) / 2 ** (31 - (v.getUint16(28) - 16383));
    if (!ch || !rate || tag(38) !== "SSND" || v.getUint32(42) - 8 !== frames * ch * (v.getUint16(26) / 8)) throw new Error("bad AIFF header");
    return { duration: +(frames / rate).toFixed(3), channels: ch, rate };
  }
  const buf = await ctx.decodeAudioData(bytes);
  return { duration: +buf.duration.toFixed(3), channels: buf.numberOfChannels, rate: buf.sampleRate };
}

async function decodeVideo(blob: Blob) {
  const url = URL.createObjectURL(blob);
  try {
    const v = document.createElement("video");
    v.muted = true;
    v.preload = "metadata";
    v.src = url;
    await Promise.race([
      new Promise((res, rej) => { v.onloadedmetadata = res; v.onerror = () => rej(new Error(`video error ${v.error?.code}`)); }),
      new Promise((_, rej) => setTimeout(() => rej(new Error("metadata timeout")), 8000)),
    ]);
    return { duration: Number.isFinite(v.duration) ? +v.duration.toFixed(2) : String(v.duration), w: v.videoWidth, h: v.videoHeight };
  } finally { URL.revokeObjectURL(url); }
}

async function describeBlob(blob: Blob, name: string) {
  const d: Record<string, unknown> = { name, size: blob.size, type: blob.type };
  if (!blob.size) { d.problem = "empty blob"; return d; }
  // Full runs: a hash of the bytes, so two outputs of the same size can still be told apart.
  if (FULL && blob.size < 64e6) d.sha = [...new Uint8Array(await crypto.subtle.digest("SHA-256", await blob.arrayBuffer()))].slice(0, 8).map((x) => x.toString(16).padStart(2, "0")).join("");
  const ext = name.split(".").pop()!.toLowerCase();
  try {
    if (/^image\//.test(blob.type) || /^(png|jpe?g|webp|gif|bmp|ico|avif|svg)$/.test(ext)) {
      if (ext === "icns" || ext === "tga") {
        const { decodeTga, largestInIcns } = await import("../../../src/lib/kit/lib/rawimg");
        const bytes = new Uint8Array(await blob.arrayBuffer());
        if (ext === "icns") Object.assign(d, await decodeImage(largestInIcns(bytes)));
        else {
          const { w, h } = decodeTga(bytes);
          Object.assign(d, { w, h });
        }
        if (!d.w || !d.h) d.problem = "empty image";
      } else if (ext === "ico" || blob.type === "image/x-icon" || blob.type === "image/vnd.microsoft.icon") {
        const b = new Uint8Array(await blob.slice(0, 6).arrayBuffer());
        d.ico = b[0] === 0 && b[2] === 1 ? `ICO ${b[4]} image(s)` : "bad ICO header";
        if (b[2] !== 1) d.problem = "bad ICO header";
      } else if (ext === "bmp" || blob.type === "image/bmp") {
        const b = new Uint8Array(await blob.slice(0, 2).arrayBuffer());
        if (!(b[0] === 0x42 && b[1] === 0x4d)) d.problem = "bad BMP header";
        Object.assign(d, await decodeImage(blob).catch(() => ({})));
      } else if (blob.type === "image/tiff" || ext === "tif" || ext === "tiff") {
        const b = new Uint8Array(await blob.slice(0, 4).arrayBuffer());
        if (!((b[0] === 0x49 && b[1] === 0x49) || (b[0] === 0x4d && b[1] === 0x4d))) d.problem = "bad TIFF header";
      } else if (ext === "tga") {
        // Check the entire BGRA payload, including the encoder's RLE packets.
        // Chromium doesn't read the TGA container natively.
        const b = new DataView(await blob.arrayBuffer());
        const w = b.getUint16(12, true), h = b.getUint16(14, true), kind = b.getUint8(2);
        if (!w || !h || b.getUint8(1) !== 0 || ![2, 10].includes(kind) || b.getUint8(16) !== 32) throw new Error("invalid BGRA TGA");
        const footer = new TextDecoder().decode(new Uint8Array(b.buffer).slice(-18)) === "TRUEVISION-XFILE.\0";
        const end = b.byteLength - (footer ? 26 : 0);
        let at = 18 + b.getUint8(0), pixels = 0;
        if (kind === 2) { pixels = w * h; at += pixels * 4; }
        while (kind === 10 && at < end && pixels < w * h) {
          const packet = b.getUint8(at++), count = (packet & 127) + 1;
          pixels += count;
          at += (packet & 128 ? 1 : count) * 4;
        }
        if (at !== end || pixels !== w * h) throw new Error("truncated or oversized TGA image data");
        Object.assign(d, { w, h });
      } else if (ext === "icns") {
        // Verify each enclosed PNG with the actual browser decoder. Valid
        // icon wrappers aren't themselves an image type Chromium understands.
        const b = new DataView(await blob.arrayBuffer());
        if (b.getUint32(0) !== 0x69636e73 || b.getUint32(4) !== b.byteLength) throw new Error("bad ICNS header");
        const sizes = new Map([[0x69637034, 16], [0x69637035, 32], [0x69637036, 64], [0x69633037, 128], [0x69633038, 256], [0x69633039, 512], [0x69633130, 1024]]);
        const frames: number[] = [];
        for (let at = 8; at < b.byteLength;) {
          const size = sizes.get(b.getUint32(at)), chunk = b.getUint32(at + 4);
          if (!size || chunk <= 8 || at + chunk > b.byteLength || frames.includes(size)) throw new Error("bad ICNS icon record");
          const image = await decodeImage(blob.slice(at + 8, at + chunk, "image/png"));
          if (image.w !== size || image.h !== size) throw new Error("ICNS icon dimensions do not match the record type");
          frames.push(size);
          at += chunk;
        }
        if (!frames.length) throw new Error("empty ICNS");
        Object.assign(d, { w: Math.max(...frames), h: Math.max(...frames), frames });
      } else {
        Object.assign(d, await decodeImage(blob));
        if (!d.w || !d.h) d.problem = "image decodes to 0×0";
        // Which metadata survived, for the EXIF tools' oracles.
        if (blob.type === "image/jpeg" || /^jpe?g$/.test(ext)) { const x = readExif(await blob.arrayBuffer()); d.exif = Object.entries(x).filter(([k]) => /Orientation|GPS|Make|Model|DateTime/.test(k)).map(([k, v]) => `${k}=${v}`).join(" ") || "none"; }
      }
    } else if (/^audio\//.test(blob.type) || /^(wav|mp3|ogg|m4a|flac|opus)$/.test(ext)) {
      Object.assign(d, await decodeAudio(blob));
      if (!(Number(d.duration) > 0)) d.problem = "audio has no duration";
    } else if (/^video\//.test(blob.type) || /^(mp4|webm|mov)$/.test(ext)) {
      Object.assign(d, await decodeVideo(blob));
    } else if (blob.type === "application/pdf" || ext === "pdf") {
      const bytes = new Uint8Array(await blob.arrayBuffer());
      if (new TextDecoder().decode(bytes.slice(0, 5)) !== "%PDF-") d.problem = "no %PDF- header";
      const doc = await PDFDocument.load(bytes, { ignoreEncryption: true });
      d.pages = doc.getPageCount();
      d.size0 = doc.getPageCount() ? doc.getPage(0).getSize() : null;
      if (!d.pages) d.problem = "PDF has 0 pages";
      if (FULL && bytes.length < 4e6) { let bin = ""; for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000)); d.b64 = btoa(bin); }
    } else if (ext === "json") {
      JSON.parse(await blob.text());
      d.json = "ok";
    } else if (/^(txt|csv|md|html|xml|svg|tsv|js|css|ics|vcf|srt|vtt)$/.test(ext)) {
      const t = await blob.text();
      d.head = t.slice(0, 200);
      if (!t.trim()) d.problem = "empty text file";
    } else if (ext === "epub") {
      const { unzipSync, strFromU8 } = await import("fflate");
      const bytes = new Uint8Array(await blob.arrayBuffer()), h = new DataView(bytes.buffer);
      if (h.getUint32(0, true) !== 0x04034b50 || h.getUint16(8, true) !== 0
        || h.getUint16(26, true) !== 8 || h.getUint16(28, true) !== 0 || strFromU8(bytes.subarray(30, 38)) !== "mimetype") {
        throw new Error("EPUB mimetype isn't the first uncompressed ZIP entry");
      }
      const entries = unzipSync(bytes);
      const read = (path: string) => entries[path] ? strFromU8(entries[path]) : "";
      if (read("mimetype") !== "application/epub+zip" || !read("META-INF/container.xml").includes("OEBPS/content.opf")) throw new Error("bad EPUB package");
      const opf = read("OEBPS/content.opf"), nav = read("OEBPS/nav.xhtml"), chapter = read("OEBPS/chapter.xhtml");
      if (!opf.includes("chapter.xhtml") || !nav.includes('epub:type="toc"') || !chapter.includes("http://www.w3.org/1999/xhtml")) throw new Error("missing EPUB content or navigation");
      d.epub = { title: /<dc:title>([^<]*)<\/dc:title>/.exec(opf)?.[1], nav, chapter };
    } else if (ext === "zip") {
      const b = new Uint8Array(await blob.slice(0, 2).arrayBuffer());
      if (!(b[0] === 0x50 && b[1] === 0x4b)) d.problem = "bad ZIP header";
    }
  } catch (e) {
    d.problem = `cannot decode: ${(e as Error).message?.slice(0, 120)}`;
  }
  return d;
}

async function describe(out: Out, flags: Set<string>, full: boolean): Promise<unknown> {
  const cut = (s: string) => (full || s.length <= 600 ? s : s.slice(0, 600) + `…(${s.length})`);
  if (out == null) { flags.add("null output"); return { kind: "null" }; }
  if (typeof out === "string") {
    if (!out.trim()) flags.add("empty text");
    flag(out, flags);
    return { kind: "text", len: out.length, text: cut(out) };
  }
  if ("parts" in out) return { kind: "parts", parts: await Promise.all(out.parts.map((p) => describe(p, flags, full))) };
  if ("error" in out) return { kind: "error", error: out.error };
  if ("text" in out) {
    if (!out.text.trim()) flags.add("empty text");
    flag(out.text, flags);
    const d: Record<string, unknown> = { kind: "text", lang: out.lang, name: out.name, len: out.text.length, text: cut(out.text) };
    if (out.lang === "json") { try { JSON.parse(out.text); } catch (e) { flags.add("lang json but invalid JSON: " + (e as Error).message.slice(0, 60)); } }
    return d;
  }
  if ("stats" in out) {
    for (const [k, v] of out.stats) { flag(String(k), flags, true); flag(String(v), flags, true); }
    if (!out.stats.length) flags.add("no stats");
    return { kind: "stats", stats: out.stats.map(([k, v]) => [k, String(v)]), note: out.note };
  }
  if ("table" in out) {
    const { head, rows } = out.table;
    for (const r of rows.slice(0, 200)) for (const c of r) flag(String(c), flags, true);
    if (rows.some((r) => r.length !== head.length)) flags.add("table row width ≠ header width");
    return { kind: "table", head, rows: rows.length, sample: full ? rows : rows.slice(0, 4) };
  }
  if ("html" in out) {
    const doc = new DOMParser().parseFromString(out.html, "text/html");
    const txt = doc.body?.textContent ?? "";
    flag(txt, flags);
    if (!out.html.trim()) flags.add("empty html");
    return { kind: "html", len: out.html.length, text: cut(txt.replace(/\s+/g, " ").trim()) };
  }
  if ("css" in out) {
    const el = document.createElement("div");
    el.setAttribute("style", out.preview);
    if (!el.style.length && out.preview.trim()) flags.add("preview style doesn't parse");
    flag(out.css, flags);
    return { kind: "css", css: cut(out.css) };
  }
  if ("svg" in out) {
    const doc = new DOMParser().parseFromString(out.svg, "image/svg+xml");
    if (doc.querySelector("parsererror")) flags.add("SVG doesn't parse");
    let dim: unknown = null;
    try { dim = await decodeImage(new Blob([out.svg], { type: "image/svg+xml" })); } catch (e) { flags.add("SVG doesn't render: " + (e as Error).message); }
    flag(out.svg.replace(/<[^>]+>/g, " "), flags);
    return { kind: "svg", len: out.svg.length, dim, text: cut(out.svg.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim()) };
  }
  if ("swatches" in out) {
    const bad = out.swatches.filter((c) => !CSS.supports("color", c));
    if (bad.length) flags.add(`invalid colours: ${bad.slice(0, 3).join(" ")}`);
    if (!out.swatches.length) flags.add("no swatches");
    return { kind: "swatches", swatches: out.swatches };
  }
  for (const k of ["image", "audio", "video", "pdf"] as const) {
    if (k in out) {
      const o = out as unknown as Record<string, Blob | string | undefined>;
      const d = await describeBlob(o[k] as Blob, o.name as string);
      if (d.problem) flags.add(`${k}: ${d.problem}`);
      if (o.note) flag(String(o.note), flags);
      return { kind: k, note: o.note, ...d };
    }
  }
  if ("files" in out) {
    if (!out.files.length) flags.add("no files");
    const list = [];
    for (const f of out.files.slice(0, 12)) {
      const d = await describeBlob(f.blob, f.name);
      if (d.problem) flags.add(`file ${f.name}: ${d.problem}`);
      list.push(d);
    }
    return { kind: "files", count: out.files.length, note: out.note, files: list };
  }
  flags.add("unknown output shape");
  return { kind: "unknown", keys: Object.keys(out) };
}

const tools = new Map(KIT.map((t) => [t.slug, t]));

async function run(slug: string, spec: Spec) {
  const tool = tools.get(slug);
  if (!tool?.run) return { status: "no-run" };
  const defaults = Object.fromEntries((tool.opts ?? []).map((x) => [x.key, x.default])) as Vals;
  const files = await Promise.all((spec.files ?? []).map(fx));
  FULL = !!spec.full;
  const flags = new Set<string>();
  const t0 = performance.now();
  let out: Out;
  let progressCalls = 0;
  try {
    out = await runKitTool(tool, { text: spec.text ?? "", text2: spec.text2 ?? "", files, o: { ...defaults, ...(spec.o ?? {}) }, progress: () => { progressCalls++; } });
  } catch (e) {
    // KitWorkspace shows a thrown error's message as the result.
    return { status: "threw", ms: Math.round(performance.now() - t0), error: String((e as Error)?.message ?? e).slice(0, 300), stack: String((e as Error)?.stack ?? "").slice(0, 800) };
  }
  const ms = Math.round(performance.now() - t0);
  const d = await describe(out, flags, !!spec.full);
  // Compare with this engine's own colour-managed decode of the original.
  if (spec.files?.[0] === "cmyk.jpg" && slug === "exif-remover") {
    Object.assign(d as object, { sourcePixel: (await decodeImage(files[0])).last });
  }
  const err = (d as { kind: string; error?: string }).kind === "error" ? (d as { error: string }).error : null;
  return { status: err ? "error" : "ok", ms, out: d, flags: [...flags], error: err ?? undefined, progressCalls };
}

// The files a run made, as base64, for checks on the Node side (ffprobe, unzip).
async function blobs(slug: string, spec: Spec) {
  const tool = tools.get(slug);
  if (!tool?.run) return { error: "no run" };
  const defaults = Object.fromEntries((tool.opts ?? []).map((x) => [x.key, x.default])) as Vals;
  const files = await Promise.all((spec.files ?? []).map(fx));
  const t0 = performance.now();
  let out: Out;
  const controller = spec.abortOnFrame ? new AbortController() : undefined;
  try { out = await runKitTool(tool, { text: spec.text ?? "", text2: spec.text2 ?? "", files, o: { ...defaults, ...(spec.o ?? {}) }, signal: controller?.signal, progress: (p) => { if (p > 0) controller?.abort(); } }); }
  catch (e) { return { error: String((e as Error)?.message ?? e).slice(0, 400) }; }
  const ms = Math.round(performance.now() - t0);
  const o = out as Record<string, unknown>;
  if (typeof o.error === "string") return { error: o.error, ms };
  const flat = (x: Record<string, unknown>): { name: string; blob: Blob }[] => Array.isArray(x.parts) ? (x.parts as Record<string, unknown>[]).flatMap(flat) : Array.isArray(x.files) ? (x.files as { name: string; blob: Blob }[]) : [...(["video", "audio", "image", "pdf"] as const).filter((k) => x[k] instanceof Blob).map((k) => ({ name: String(x.name ?? k), blob: x[k] as Blob })),
    // An HTML page or an SVG with a file name is a download too.
    ...(["html", "svg"] as const).filter((k) => typeof x[k] === "string" && typeof x.name === "string").map((k) => ({ name: String(x.name), blob: new Blob([x[k] as string], { type: k === "html" ? "text/html" : "image/svg+xml" }) }))];
  const list = flat(o);
  const b64 = async (b: Blob) => { const u = new Uint8Array(await b.arrayBuffer()); let s = ""; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000)); return btoa(s); };
  const parts = Array.isArray(o.parts) ? (o.parts as Record<string, unknown>[]) : [o];
  const stats = parts.find((x) => Array.isArray(x.stats))?.stats, table = parts.find((x) => x.table)?.table, text = parts.find((x) => typeof x.text === "string")?.text, texts = parts.filter((x) => typeof x.text === "string").map((x) => ({ name: x.name, text: x.text }));
  return { ms, note: o.note ?? parts.find((x) => typeof x.note === "string")?.note, stats, table, text, texts, failed: o.failed ?? parts.find((x) => x.failed)?.failed, files: await Promise.all(list.map(async (f) => ({ name: f.name, type: f.blob.type, size: f.blob.size, b64: await b64(f.blob) }))) };
}

// A converter whose From starts on a file format (Excel) takes a file there, as its page does.
const startsOnFile = (t: (typeof KIT)[number]) => {
  const from = t.convert?.from, start = from ? t.opts?.find((o) => o.key === from)?.default : undefined;
  return typeof start === "string" && !!t.convert?.files?.includes(start) ? start : null;
};
const meta = KIT.map((t) => ({
  slug: t.slug, family: t.family, input: startsOnFile(t) ? "file" : t.input, accept: startsOnFile(t) ? t.convert?.accept?.[startsOnFile(t)!] ?? t.accept : t.accept, custom: t.custom, live: t.live, convert: t.convert, under: t.under,
  sample: t.sample, sample2: t.sample2,
  opts: (t.opts ?? []).map((o) => ({ ...o, choices: "choices" in o ? o.choices.map((c) => (Array.isArray(c) ? c[0] : c)) : undefined })),
}));

(window as unknown as { QA: unknown }).QA = { run, meta, blobs };

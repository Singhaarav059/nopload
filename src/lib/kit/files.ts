import { type KitTool, type Out, fmt, sel, tog, nm, tx, ta, pw, bytes, own, num, batchSome } from "./types";
import { md5, crc32, crc32Update, crc32Hex, hex } from "./lib/hash";
import { chart } from "./lib/chart";
import { km } from "./msg";

const f = (x: Omit<KitTool, "family" | "input"> & Partial<Pick<KitTool, "input">>): KitTool => ({ family: "files", input: "files", ...x });
const sha256 = async (b: Uint8Array) => hex(new Uint8Array(await crypto.subtle.digest("SHA-256", b as BufferSource)));

// What a file really is, from its first bytes (not its name).
export function sniff(b: Uint8Array, name = ""): { type: string; mime: string; ext: string } {
  const at = (o: number, ...xs: number[]) => xs.every((x, i) => b[o + i] === x);
  const s = (o: number, len: number) => String.fromCharCode(...b.subarray(o, o + len));
  if (at(0, 0x25, 0x50, 0x44, 0x46)) return { type: `PDF document (version ${s(5, 3)})`, mime: "application/pdf", ext: "pdf" };
  if (at(0, 0x89, 0x50, 0x4e, 0x47)) return { type: "PNG image", mime: "image/png", ext: "png" };
  if (at(0, 0xff, 0xd8, 0xff)) return { type: "JPEG image", mime: "image/jpeg", ext: "jpg" };
  if (s(0, 4) === "GIF8") return { type: "GIF image", mime: "image/gif", ext: "gif" };
  if (s(0, 4) === "RIFF") { const k = s(8, 4); return k === "WEBP" ? { type: "WebP image", mime: "image/webp", ext: "webp" } : k === "WAVE" ? { type: "WAV audio", mime: "audio/wav", ext: "wav" } : k === "AVI " ? { type: "AVI video", mime: "video/x-msvideo", ext: "avi" } : { type: `RIFF (${k})`, mime: "application/octet-stream", ext: "riff" }; }
  if (s(4, 4) === "ftyp") {
    const brand = s(8, 4);
    if (/avif|avis/.test(brand)) return { type: "AVIF image", mime: "image/avif", ext: "avif" };
    if (/heic|heix|mif1|msf1|heim|heis|hevc/.test(brand)) return { type: "HEIC/HEIF image", mime: "image/heic", ext: "heic" };
    if (/qt {2}/.test(brand)) return { type: "QuickTime video", mime: "video/quicktime", ext: "mov" };
    if (/M4A |M4B /.test(brand)) return { type: "M4A audio", mime: "audio/mp4", ext: "m4a" };
    if (/3gp/.test(brand)) return { type: "3GP video", mime: "video/3gpp", ext: "3gp" };
    return { type: `MP4 video (${brand.trim()})`, mime: "video/mp4", ext: "mp4" };
  }
  if (at(0, 0x50, 0x4b, 0x03, 0x04) || at(0, 0x50, 0x4b, 0x05, 0x06)) {
    const head = s(0, Math.min(b.length, 4000));
    if (head.includes("word/")) return { type: "Word document (DOCX)", mime: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", ext: "docx" };
    if (head.includes("xl/")) return { type: "Excel workbook (XLSX)", mime: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", ext: "xlsx" };
    if (head.includes("ppt/")) return { type: "PowerPoint (PPTX)", mime: "application/vnd.openxmlformats-officedocument.presentationml.presentation", ext: "pptx" };
    if (head.includes("mimetypeapplication/epub")) return { type: "EPUB e-book", mime: "application/epub+zip", ext: "epub" };
    if (head.includes("mimetypeapplication/vnd.oasis.opendocument.text")) return { type: "OpenDocument text (ODT)", mime: "application/vnd.oasis.opendocument.text", ext: "odt" };
    if (head.includes("AndroidManifest.xml")) return { type: "Android app (APK)", mime: "application/vnd.android.package-archive", ext: "apk" };
    if (head.includes("META-INF/MANIFEST.MF")) return { type: "Java archive (JAR)", mime: "application/java-archive", ext: "jar" };
    return { type: "ZIP archive", mime: "application/zip", ext: "zip" };
  }
  if (at(0, 0x1f, 0x8b)) return { type: "GZIP archive", mime: "application/gzip", ext: "gz" };
  if (at(0, 0x37, 0x7a, 0xbc, 0xaf, 0x27, 0x1c)) return { type: "7-Zip archive", mime: "application/x-7z-compressed", ext: "7z" };
  if (s(0, 4) === "Rar!") return { type: "RAR archive", mime: "application/vnd.rar", ext: "rar" };
  if (s(0, 3) === "BZh") return { type: "BZIP2 archive", mime: "application/x-bzip2", ext: "bz2" };
  if (at(0, 0xfd, 0x37, 0x7a, 0x58, 0x5a, 0x00)) return { type: "XZ archive", mime: "application/x-xz", ext: "xz" };
  if (b.length > 262 && s(257, 5) === "ustar") return { type: "TAR archive", mime: "application/x-tar", ext: "tar" };
  // ADTS AAC shares MP3's frame sync; its layer bits are 00, which MP3 never uses.
  if (b[0] === 0xff && (b[1] & 0xf6) === 0xf0) return { type: "AAC audio (ADTS)", mime: "audio/aac", ext: "aac" };
  if (s(0, 3) === "ID3" || (b[0] === 0xff && (b[1] & 0xe0) === 0xe0 && (b[1] & 6) !== 0)) return { type: "MP3 audio", mime: "audio/mpeg", ext: "mp3" };
  if (s(0, 4) === "OggS") return { type: "Ogg audio/video", mime: "audio/ogg", ext: "ogg" };
  if (s(0, 4) === "fLaC") return { type: "FLAC audio", mime: "audio/flac", ext: "flac" };
  if (s(0, 4) === "MThd") return { type: "MIDI", mime: "audio/midi", ext: "mid" };
  if (at(0, 0x1a, 0x45, 0xdf, 0xa3)) return s(0, 64).includes("webm") ? { type: "WebM video", mime: "video/webm", ext: "webm" } : { type: "Matroska video (MKV)", mime: "video/x-matroska", ext: "mkv" };
  if (s(0, 2) === "MZ") return { type: "Windows program (EXE/DLL)", mime: "application/vnd.microsoft.portable-executable", ext: "exe" };
  if (at(0, 0x7f, 0x45, 0x4c, 0x46)) return { type: "Linux program (ELF)", mime: "application/x-elf", ext: "elf" };
  if (at(0, 0xcf, 0xfa, 0xed, 0xfe) || at(0, 0xca, 0xfe, 0xba, 0xbe) && b[7] < 20) return { type: "macOS program (Mach-O)", mime: "application/x-mach-binary", ext: "macho" };
  if (at(0, 0xca, 0xfe, 0xba, 0xbe)) return { type: "Java class file", mime: "application/java-vm", ext: "class" };
  if (at(0, 0x00, 0x61, 0x73, 0x6d)) return { type: "WebAssembly module", mime: "application/wasm", ext: "wasm" };
  if (s(0, 15) === "SQLite format 3") return { type: "SQLite database", mime: "application/vnd.sqlite3", ext: "sqlite" };
  if (s(0, 4) === "wOFF") return { type: "WOFF font", mime: "font/woff", ext: "woff" };
  if (s(0, 4) === "wOF2") return { type: "WOFF2 font", mime: "font/woff2", ext: "woff2" };
  if (at(0, 0, 1, 0, 0) || s(0, 4) === "true") return { type: "TrueType font", mime: "font/ttf", ext: "ttf" };
  if (s(0, 4) === "OTTO") return { type: "OpenType font", mime: "font/otf", ext: "otf" };
  if (s(0, 2) === "BM") return { type: "BMP image", mime: "image/bmp", ext: "bmp" };
  if (at(0, 0, 0, 1, 0)) return { type: "Windows icon (ICO)", mime: "image/x-icon", ext: "ico" };
  if (s(0, 4) === "II*\0" || s(0, 4) === "MM\0*") return { type: "TIFF image", mime: "image/tiff", ext: "tif" };
  if (s(0, 4) === "8BPS") return { type: "Photoshop document (PSD)", mime: "image/vnd.adobe.photoshop", ext: "psd" };
  if (s(0, 5) === "{\\rtf") return { type: "Rich Text (RTF)", mime: "application/rtf", ext: "rtf" };
  if (s(0, 4) === "%!PS") return { type: "PostScript", mime: "application/postscript", ext: "ps" };
  if (at(0, 0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1)) return { type: "Old Office document (DOC/XLS/PPT/MSG)", mime: "application/x-ole-storage", ext: /\.(doc|xls|ppt|msg)$/i.exec(name)?.[1] ?? "doc" };
  if (b.length > 0x8006 && s(0x8001, 5) === "CD001") return { type: "Disc image (ISO)", mime: "application/x-iso9660-image", ext: "iso" };
  if (s(0, 7) === "BEGIN:V") return { type: s(0, 15).includes("VCARD") ? "Contact card (vCard)" : "Calendar (iCalendar)", mime: s(0, 15).includes("VCARD") ? "text/vcard" : "text/calendar", ext: s(0, 15).includes("VCARD") ? "vcf" : "ics" };
  // Text: decide by content.
  const sample = b.subarray(0, 4096);
  const bin = sample.some((x) => x === 0) && !(sample[0] === 0xff && sample[1] === 0xfe) && !(sample[0] === 0xfe && sample[1] === 0xff);
  if (!bin) {
    const t = new TextDecoder().decode(sample).trimStart();
    if (/^<svg[\s>]/i.test(t) || (/^<\?xml/.test(t) && t.includes("<svg"))) return { type: "SVG image", mime: "image/svg+xml", ext: "svg" };
    if (/^<!doctype html|^<html/i.test(t)) return { type: "HTML page", mime: "text/html", ext: "html" };
    if (/^<\?xml/.test(t)) return { type: "XML", mime: "application/xml", ext: "xml" };
    if (/^[[{]/.test(t)) { try { JSON.parse(new TextDecoder().decode(b)); return { type: "JSON", mime: "application/json", ext: "json" }; } catch { /* not JSON */ } }
    if (/^#!/.test(t)) return { type: "Script", mime: "text/x-script", ext: "sh" };
    const firstLine = t.split("\n")[0];
    if ((firstLine.match(/,/g)?.length ?? 0) >= 2) return { type: "CSV (comma-separated)", mime: "text/csv", ext: "csv" };
    return { type: "Plain text", mime: "text/plain", ext: "txt" };
  }
  return { type: "Unknown binary", mime: "application/octet-stream", ext: "bin" };
}

const encodingOf = (b: Uint8Array) => {
  if (b[0] === 0xef && b[1] === 0xbb && b[2] === 0xbf) return "UTF-8 with BOM";
  if (b[0] === 0xff && b[1] === 0xfe) return "UTF-16 LE";
  if (b[0] === 0xfe && b[1] === 0xff) return "UTF-16 BE";
  // stream: a character cut in two at the 1 MiB sample's end isn't an error.
  const sample = b.subarray(0, 1 << 20);
  try { new TextDecoder("utf-8", { fatal: true }).decode(sample, { stream: true }); return sample.some((x) => x >= 0x80) ? "UTF-8" : "ASCII"; } catch { return "Not UTF-8 (Latin-1 / Windows-1252?)"; }
};

function hexDump(b: Uint8Array, start: number, len: number) {
  const out: string[] = [];
  for (let o = start; o < Math.min(b.length, start + len); o += 16) {
    const row = b.subarray(o, o + 16);
    const hx = [...row].map((x) => x.toString(16).padStart(2, "0")).join(" ").padEnd(47);
    out.push(`${o.toString(16).padStart(8, "0")}  ${hx.slice(0, 23)} ${hx.slice(24)}  |${[...row].map((x) => (x >= 32 && x < 127 ? String.fromCharCode(x) : ".")).join("")}|`);
  }
  return out.join("\n");
}

type Entry = { name: string; size: number; originalSize: number; compression: number };
// From the central directory alone, so a ZIP of any size is listed at once.
async function listZip(file: File): Promise<Entry[]> {
  const { zipEntries } = await import("./lib/zipread");
  return (await zipEntries(file)).map((e) => ({ name: e.name, size: e.csize, originalSize: e.usize, compression: e.method }));
}

// "⚠ …" when a file's name doesn't match what its bytes say it is.
const extNote = (name: string, t: { ext: string }) => {
  const ext = name.includes(".") ? name.split(".").pop()!.toLowerCase() : "";
  const same = !ext || t.ext === ext || (t.ext === "jpg" && /^(jpe?g|jfif)$/.test(ext)) || (t.ext === "tif" && ext === "tiff") || (t.ext === "html" && ext === "htm") || (t.ext === "mid" && ext === "midi") || (t.ext === "mp4" && /^(m4v|m4a)$/.test(ext)) || (t.ext === "txt" && /md|log|ini|cfg|txt|ts|js|py|css|yml|yaml|toml/.test(ext));
  return same ? "✓" : km("⚠ named .{ext}, looks like .{real}", { ext, real: t.ext });
};

const caseFn = (s: string, k: string) => (k === "lower" ? s.toLowerCase() : k === "upper" ? s.toUpperCase() : k === "kebab" ? s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") : k === "snake" ? s.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "") : k === "title" ? s.replace(/\b\w/g, (c) => c.toUpperCase()) : s);

export const FILE_TOOLS: KitTool[] = [
  f({ slug: "folder-inspector", name: "Folder Inspector", desc: "What's in a folder: sizes by type and subfolder, biggest files, duplicates", keywords: "directory disk usage space analyzer tree", input: "none", custom: "folder" }),
  f({ slug: "file-inspector", name: "File Inspector", desc: "What a file really is: type from its bytes, size, dates, encoding and hashes", featured: true, run: async ({ files, progress }) => {
    const rows: (string | number)[][] = []; let i = 0;
    for (const file of files) {
      const b = new Uint8Array(await file.arrayBuffer()), t = sniff(b, file.name);
      rows.push([file.name, t.type, extNote(file.name, t), bytes(file.size), new Date(file.lastModified).toLocaleString(), t.mime.startsWith("text") || /json|xml|csv|svg/.test(t.mime) ? encodingOf(b) : "—", await sha256(b)]);
      progress(++i / files.length);
    }
    return { table: { head: [km("File"), km("Detected type"), km("Extension"), km("Size"), km("Modified"), km("Encoding"), "SHA-256"], rows } };
  } }),
  f({ slug: "file-type-detector", name: "File Type Detector", desc: "Identify unknown files and files with the wrong extension", run: async ({ files }) => ({ table: { head: [km("File"), km("Really is"), km("MIME type"), km("Suggested extension"), km("Name matches")], rows: await Promise.all(files.map(async (x) => { const t = sniff(new Uint8Array(await x.slice(0, 65536).arrayBuffer()), x.name); return [x.name, t.type, t.mime, `.${t.ext}`, extNote(x.name, t)]; })) } }) }),
  f({ slug: "zip-creator", name: "Create ZIP", desc: "Zip files together, with compression level, size savings and an optional AES-256 password", featured: true, live: false, keywords: "zip compress archive password protect encrypt aes 256 winzip 7-zip", opts: [
    tx("name", "ZIP name", "archive"),
    sel("level", "Compression", [["6", "Normal"], ["9", "Maximum"], ["1", "Fast"], ["0", "Store only"]]),
    { ...sel("lock", "Password", [["none", "No password"], ["aes", "AES-256 (7-Zip, WinZip, WinRAR, Keka, The Unarchiver)"], ["zipcrypto", "ZipCrypto (weak; opens in Windows Explorer and macOS Archive Utility)"]]), group: "Protection", help: "File names inside a ZIP stay readable; only the contents are locked." },
    { ...pw("pass"), when: { key: "lock", is: ["aes", "zipcrypto"] } },
    { ...pw("pass2", "Password again"), when: { key: "lock", is: ["aes", "zipcrypto"] } },
  ], run: async ({ files, o, progress }) => {
    // Files picked from a folder keep their place in it.
    const level = +o.level as 0 | 1 | 6 | 9, before = files.reduce((a, x) => a + x.size, 0), lock = String(o.lock ?? "none");
    const list = files.map((x) => ({ name: x.webkitRelativePath || x.name, blob: x, level, time: x.lastModified || undefined }));
    let zip: Blob;
    try {
      if (lock === "aes" || lock === "zipcrypto") {
        const pass = String(o.pass ?? "");
        if (!pass) return { error: km("Type a password, or choose No password.") };
        if (pass !== String(o.pass2 ?? "")) return { error: km("The two passwords don't match.") };
        const { zipEncrypted, ZipTooLargeError } = await import("./lib/zipaes");
        try { zip = await zipEncrypted(list, pass, lock, progress); }
        catch (e) { if (e instanceof ZipTooLargeError) return { error: km("A ZIP can hold up to 4 GB and 65,535 files. Make two archives, or more.") }; throw e; }
      } else {
        const { zipBlob, ZipTooLargeError } = await import("../zipstream");
        try { zip = await zipBlob(list, progress); }
        catch (e) { if (e instanceof ZipTooLargeError) return { error: km("A ZIP can hold up to 4 GB and 65,535 files. Make two archives, or more.") }; throw e; }
      }
    } catch (e) { throw e; }
    const size = km("{n|one:# file|other:# files} · {before} → {after} ({pct}% smaller)", { n: files.length, before: bytes(before), after: bytes(zip.size), pct: fmt((1 - zip.size / Math.max(1, before)) * 100, 1) });
    const how = lock === "aes" ? km("Locked with AES-256. Open it with 7-Zip, WinZip, WinRAR, Keka or The Unarchiver; Windows Explorer and macOS Archive Utility can't open AES ZIPs.") : lock === "zipcrypto" ? km("Locked with ZipCrypto, which opens almost anywhere but can be cracked: use AES-256 for anything sensitive.") : "";
    const ascii = lock === "zipcrypto" && /[^\x20-\x7e]/.test(String(o.pass)) ? km("Some apps can't take letters beyond plain English in a ZipCrypto password.") : "";
    return { files: [{ name: `${String(o.name).replace(/\.zip$/i, "") || "archive"}.zip`, blob: zip }], note: [size, how, ascii].filter(Boolean).join(" ") };
  } }),
  f({ slug: "zip-extractor", name: "Extract ZIP", desc: "Open a ZIP and save any or all of its files; nothing is uploaded", featured: true, input: "file", accept: ".zip,.docx,.xlsx,.pptx,.epub,.apk,.jar,.odt,application/zip", opts: [tx("only", "Only files matching (optional, e.g. *.jpg)", "")], run: async ({ files, o, progress, signal }) => {
    const { zipEntries, zipEntryBlob, ZipReadError } = await import("./lib/zipread");
    const pat = String(o.only).trim(), re = pat ? new RegExp(`^${pat.split("*").map((p) => p.replace(/[.+?^${}()|[\]\\]/g, "\\$&")).join(".*")}$`, "i") : null;
    // Each entry is read from its own part of the file, so a ZIP of any size opens.
    const out: { name: string; blob: Blob }[] = [], skipped: string[] = [];
    try {
      const list = (await zipEntries(files[0])).filter((e) => !e.name.endsWith("/") && (!re || re.test(e.name.split("/").pop() ?? "")));
      const total = list.reduce((n, e) => n + e.csize, 0);
      let done = 0;
      for (const e of list) {
        signal?.throwIfAborted();
        if (e.flags & 1) return { error: km("This ZIP is password-protected, which isn't supported yet.") };
        try { out.push({ name: e.name, blob: await zipEntryBlob(files[0], e, (n) => progress(total ? (done += n) / total : 1), signal) }); }
        catch (err) { if (err instanceof ZipReadError && /^method/.test(err.message)) skipped.push(e.name); else throw err; }
      }
    } catch (e) { signal?.throwIfAborted(); return { error: km("Couldn't read this ZIP: {why}", { why: (e as Error).message }) }; }
    signal?.throwIfAborted();
    const unpacked = { n: out.length, size: bytes(out.reduce((n, x) => n + x.blob.size, 0)) }; const note = skipped.length ? km("{n|one:# file|other:# files}, {size} unpacked; {skipped} packed in a way this can't open (not Deflate): {names}", { ...unpacked, skipped: skipped.length, names: `${skipped.slice(0, 5).join(", ")}${skipped.length > 5 ? "…" : ""}` }) : km("{n|one:# file|other:# files}, {size} unpacked", unpacked);
    return out.length ? { files: out, note } : { error: skipped.length ? note : km("No files matched.") };
  } }),
  f({ slug: "zip-viewer", name: "ZIP Viewer", desc: "List what's inside a ZIP without extracting: sizes, ratios, folders", input: "file", accept: ".zip,.docx,.xlsx,.pptx,.epub,.apk,.jar,application/zip", run: async ({ files }) => {
    const list = await listZip(files[0]), fl = list.filter((e) => !e.name.endsWith("/")), total = fl.reduce((a, e) => a + e.originalSize, 0);
    const bomb = total > files[0].size * 200 && total > 1e9;
    return { parts: [{ stats: [[km("Files"), fl.length], [km("Folders"), new Set(fl.map((e) => e.name.split("/").slice(0, -1).join("/")).filter(Boolean)).size], [km("Packed"), bytes(files[0].size)], [km("Unpacked"), bytes(total)], [km("Ratio"), `${fmt(total / Math.max(1, files[0].size), 1)}×`], [km("Safety"), bomb ? km("⚠ Expands enormously: possible zip bomb") : km("Looks normal")]] }, { table: { head: [km("Path"), km("Size"), km("Packed"), km("Method")], rows: fl.map((e) => [e.name, bytes(e.originalSize), bytes(e.size), e.compression === 0 ? km("Stored") : e.compression === 8 ? "Deflate" : `#${e.compression}`]) } }] };
  } }),
  f({ slug: "file-size-analyzer", name: "File Size Analyzer", desc: "Which files and file types take the space, as a table and chart", run: async ({ files }) => {
    const byType: Record<string, { n: number; size: number }> = {};
    for (const x of files) { const t = (x.name.split(".").pop() ?? "other").toLowerCase(); byType[t] ??= { n: 0, size: 0 }; byType[t].n++; byType[t].size += x.size; }
    const types = Object.entries(byType).sort((a, b) => b[1].size - a[1].size), total = files.reduce((a, x) => a + x.size, 0);
    return { parts: [{ stats: [[km("Files"), files.length], [km("Total"), bytes(total)], [km("Largest"), files.length ? `${[...files].sort((a, b) => b.size - a.size)[0].name}` : "—"], [km("Average"), bytes(total / Math.max(1, files.length))]] }, { svg: chart("donut", types.slice(0, 8).map(([t]) => `.${t}`), [{ name: km("Size"), values: types.slice(0, 8).map(([, v]) => v.size) }], km("Space by type")), name: "sizes.svg" }, { table: { head: [km("File"), km("Size"), km("% of total")], rows: [...files].sort((a, b) => b.size - a.size).map((x) => [x.name, bytes(x.size), `${fmt((x.size / Math.max(1, total)) * 100, 1)}%`]) } }] };
  } }),
  f({ slug: "batch-file-renamer", name: "Batch File Renamer", desc: "Rename many files with numbering, find and replace, case and dates", featured: true, live: true, opts: [tx("pattern", "Pattern ({name} {n} {ext} {date})", "{name}-{n}"), nm("start", "Start number", 1, 0, 1e6), nm("step", "Step", 1, 1, 1e6), nm("pad", "Number digits", 3, 1, 8), tx("find", "Find", ""), tx("rep", "Replace with", ""), sel("case", "Case", [["keep", "Keep"], ["lower", "lowercase"], ["upper", "UPPERCASE"], ["kebab", "kebab-case"], ["snake", "snake_case"], ["title", "Title Case"]]), sel("sort", "Order", [["given", "As added"], ["name", "By name"], ["date", "By date modified"], ["size", "By size"]])], run: async ({ files, o }) => {
    const step = o.step === undefined ? 1 : Number(o.step);
    if (!Number.isSafeInteger(step) || step < 1 || step > 1e6) return { error: km("Bad step in \"{field}\": it must be a whole number from 1", { field: km("Step") }) };
    const list = [...files];
    if (o.sort === "name") list.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
    if (o.sort === "date") list.sort((a, b) => a.lastModified - b.lastModified);
    if (o.sort === "size") list.sort((a, b) => a.size - b.size);
    const used = new Set<string>();
    const named = list.map((x, i) => {
      const dot = x.name.lastIndexOf("."), base = dot > 0 ? x.name.slice(0, dot) : x.name, ext = dot > 0 ? x.name.slice(dot + 1) : "";
      let nb = base; if (String(o.find)) nb = nb.split(String(o.find)).join(String(o.rep));
      const d = new Date(x.lastModified), date = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
      const tokens = { name: nb, n: String(+o.start + i * step).padStart(+o.pad, "0"), date, ext };
      // Expand only tokens written in the pattern, not braces or dollar signs from a filename.
      let n = String(o.pattern).replace(/\{(name|n|date|ext)\}/g, (_, key: keyof typeof tokens) => tokens[key]);
      n = caseFn(n, String(o.case)).replace(/[\\/:*?"<>|]/g, "_");
      let full = ext && !String(o.pattern).includes("{ext}") ? `${n}.${ext.toLowerCase()}` : n, k = 2;
      while (used.has(full)) full = full.replace(/(\.[^.]*)?$/, `-${k++}$1`);
      used.add(full);
      return { from: x.name, name: full, blob: x as Blob };
    });
    return { parts: [{ table: { head: [km("Before"), km("After")], rows: named.map((x) => [x.from, x.name]) } }, { files: named.map(({ name, blob }) => ({ name, blob })), zip: "renamed.zip" }] };
  } }),
  f({ slug: "duplicate-file-finder", name: "Duplicate File Finder", desc: "Find identical files by content (SHA-256), or the same name, whatever folder they came from", opts: [sel("by", "Same when", [["content", "The contents match (SHA-256)"], ["name", "The names match"], ["namesize", "The names and sizes match"]]), tog("ci", "Names: ignore upper and lower case", true), tog("empty", "Skip empty files", true)], run: async ({ files, o, progress }) => {
    const groups: Record<string, File[]> = {}; let i = 0;
    const nameOf = (x: File) => (o.ci ? x.name.toLowerCase() : x.name);
    for (const x of files) {
      if (o.empty && !x.size) { progress(++i / files.length); continue; }
      const h = o.by === "name" ? nameOf(x) : o.by === "namesize" ? `${nameOf(x)}\u0000${x.size}` : await sha256(new Uint8Array(await x.arrayBuffer()));
      (groups[h] ??= []).push(x); progress(++i / files.length);
    }
    const dupes = Object.values(groups).filter((g) => g.length > 1), wasted = dupes.reduce((a, g) => a + g[0].size * (g.length - 1), 0);
    return { parts: [{ stats: [[km("Files checked"), files.length], [km("Duplicate groups"), dupes.length], [km("Extra copies"), dupes.reduce((a, g) => a + g.length - 1, 0)], ...(o.by === "content" ? [[km("Space wasted"), bytes(wasted)] as [string, string]] : [])] }, dupes.length ? { table: { head: [km("Group"), km("File"), km("Size")], rows: dupes.flatMap((g, k) => g.map((x) => [k + 1, x.webkitRelativePath || x.name, bytes(x.size)])) } } : km("No duplicates found.")] };
  } }),
  f({ slug: "compare-two-files", name: "Compare Two Files", desc: "Are two files identical? Sizes, checksums and every range of bytes that differs", opts: [nm("ranges", "Differing ranges to list", 50, 1, 100000)], run: async ({ files, o, progress }) => {
    if (files.length < 2) return { error: km("Add two files.") };
    // Read in 8 MB slices, so files of any size compare without being held whole.
    const [fa, fb] = files, end = Math.max(fa.size, fb.size), SLICE = 8 * 1024 * 1024, most = Math.max(1, Math.floor(num(o.ranges, 50)));
    const ranges: [number, number][] = [];
    let diff = 0, open = -1, crcA = 0xffffffff, crcB = 0xffffffff, more = false;
    const close = (at: number) => { if (open < 0) return; if (ranges.length < most) ranges.push([open, at]); else more = true; open = -1; };
    for (let at = 0; at < end; at += SLICE) {
      const [a, b] = await Promise.all([fa, fb].map(async (x) => new Uint8Array(await x.slice(at, at + SLICE).arrayBuffer())));
      crcA = crc32Update(crcA, a); crcB = crc32Update(crcB, b);
      const n = Math.min(SLICE, end - at);
      for (let i = 0; i < n; i++) {
        const same = i < a.length && i < b.length && a[i] === b[i];
        if (!same) { diff++; if (open < 0) open = at + i; } else close(at + i);
      }
      progress(Math.min(1, (at + SLICE) / end));
    }
    close(end);
    const first = ranges[0]?.[0] ?? -1;
    // SHA-256 needs the whole file at once: given for files up to 512 MB.
    const sha = async (x: File) => (x.size <= 512 * 1024 * 1024 ? ` · SHA-256 ${(await sha256(new Uint8Array(await x.arrayBuffer()))).slice(0, 16)}…` : "");
    const at = (k: number) => `${fmt(k, 0)} (0x${k.toString(16)})`;
    const dump = async (x: File, from: number) => hexDump(new Uint8Array(await x.slice(from, from + 96).arrayBuffer()), 0, 96).replace(/^([0-9a-f]{8})/gm, (m) => (parseInt(m, 16) + from).toString(16).padStart(8, "0"));
    const from = Math.max(0, first - 32) & ~15;
    return { parts: [
      { stats: [[km("Identical"), first < 0 ? km("Yes ✓") : km("No")], [km("First difference at byte"), first < 0 ? "—" : at(first)], [km("Bytes that differ"), fmt(diff, 0)], [km("Differing ranges"), first < 0 ? "0" : (more ? km("{n}+ (the first listed)", { n: fmt(ranges.length, 0) }) : fmt(ranges.length, 0))],
        [fa.name, `${bytes(fa.size)} · CRC32 ${crc32Hex(crcA)}${await sha(fa)}`], [fb.name, `${bytes(fb.size)} · CRC32 ${crc32Hex(crcB)}${await sha(fb)}`]] },
      ...(first >= 0 ? [
        { table: { head: [km("From byte"), km("To byte"), km("Length")], rows: ranges.map(([s, e]) => [at(s), at(e - 1), fmt(e - s, 0)]) } },
        { text: `${fa.name}\n${await dump(fa, from)}\n\n${fb.name}\n${await dump(fb, from)}` },
      ] : []),
    ] };
  } }),
  f({ slug: "hex-viewer", name: "Hex Viewer", desc: "See any file's raw bytes as hex and ASCII", input: "file", opts: [nm("from", "Start at byte", 0, 0), nm("len", "Bytes to show", 4096, 16, 262144)], run: async ({ files, o }) => { if (+o.from >= files[0].size && files[0].size) return { error: km("The file is {n} bytes; start below that.", { n: fmt(files[0].size, 0) }) }; const b = new Uint8Array(await files[0].slice(+o.from, +o.from + +o.len).arrayBuffer()); return { parts: [{ stats: [[km("File size"), bytes(files[0].size)], [km("Showing"), `${fmt(+o.from, 0)}–${fmt(+o.from + b.length, 0)}`], [km("Type"), sniff(new Uint8Array(await files[0].slice(0, 65536).arrayBuffer()), files[0].name).type]] }, { text: hexDump(b, 0, b.length).replace(/^([0-9a-f]{8})/gm, (m) => (parseInt(m, 16) + +o.from).toString(16).padStart(8, "0")) }] }; } }),
  f({ slug: "file-checksum", name: "File Checksum Calculator", desc: "MD5, SHA-1, SHA-256, SHA-512 and CRC32 for many files at once, and check a file against the checksum you were given", opts: [{ ...ta("expect", "Expected checksum (optional)", "", 2), help: "Paste the hash from the download page; it is checked against every file." }, sel("sums", "Checksum file to save", [["3", "SHA256SUMS"], ["4", "SHA512SUMS"], ["2", "SHA1SUMS"], ["1", "MD5SUMS"]]), tog("upper", "Upper-case letters")], run: async ({ files, o, progress }) => {
    const rows: string[][] = []; let i = 0;
    for (const x of files) { const b = new Uint8Array(await x.arrayBuffer()); const sha = async (al: string) => hex(new Uint8Array(await crypto.subtle.digest(al, b as BufferSource))); rows.push([x.name, md5(b), await sha("SHA-1"), await sha("SHA-256"), await sha("SHA-512"), crc32(b)]); progress(++i / files.length); }
    const up = (v: string) => (o.upper ? v.toUpperCase() : v), col = +o.sums || 3, label = ["", "MD5", "SHA1", "SHA256", "SHA512"][col];
    const shown = rows.map((r) => [r[0], ...r.slice(1).map(up)]);
    const want = String(o.expect ?? "").trim().toLowerCase().replace(/^[a-z0-9-]+[:=]\s*/, "").replace(/\s.*$/, "");
    const check: Out[] = [];
    if (want) {
      const hits = rows.flatMap((r) => r.slice(1).map((h, k) => (h.toLowerCase() === want ? `${r[0]} (${["MD5", "SHA-1", "SHA-256", "SHA-512", "CRC32"][k]})` : ""))).filter(Boolean);
      check.push({ stats: [[km("Matches the expected checksum"), hits.length ? km("Yes ✓ {files}", { files: hits.join(", ") }) : km("No ✗ none of the files has this checksum")], [km("Expected"), want.slice(0, 40) + (want.length > 40 ? "…" : "")]] });
    }
    // GNU checksum manifests need an escape marker at the beginning of
    // the record if the filename has a literal backslash or line break.
    const line = (r: string[]) => {
      const needsEscape = /[\\\n\r]/.test(r[0]);
      const filename = needsEscape ? r[0].replace(/\\/g, "\\\\").replace(/\n/g, "\\n").replace(/\r/g, "\\r") : r[0];
      return `${needsEscape ? "\\" : ""}${up(r[col])}  ${filename}`;
    };
    return { parts: [...check, { table: { head: [km("File"), "MD5", "SHA-1", "SHA-256", "SHA-512", "CRC32"], rows: shown }, csv: true }, { text: rows.map(line).join("\n"), name: `${label}SUMS` }] };
  } }),
  f({ slug: "file-splitter", name: "File Splitter", desc: "Split a big file into parts by size or into a set number of parts, for email or upload limits", input: "file", live: false, opts: [sel("by", "Split", [["size", "Into parts of a size"], ["count", "Into a number of parts"]]), { ...own(sel("mb", "Part size", [["8", "8 MB (Outlook)"], ["20", "20 MB (Gmail)"], ["25", "25 MB"], ["100", "100 MB"], ["2000", "2 GB"]]), { kind: "number", min: 0.1, max: 4000, step: "any", unit: "MB", default: "10" }), when: { key: "by", is: ["size"] } }, { ...nm("n", "Number of parts", 3, 2, 2000), when: { key: "by", is: ["count"] } }, tog("sums", "Add a SHA-256 checksum file", true)], run: async ({ files, o, progress }) => {
    const x = files[0], count = o.by === "count" ? Math.max(2, Math.round(num(o.n, 3))) : 0;
    const size = count ? Math.max(1, Math.ceil(x.size / count)) : Math.max(1024, Math.round(num(o.mb, 10) * 1024 * 1024));
    const n = count ? Math.min(count, x.size) : Math.ceil(x.size / size);
    if (n > 2000) return { error: km("That would make over 2,000 parts; choose a bigger part size.") };
    if (n < 2) return { files: [{ name: x.name, blob: x }], note: km("The file is {size}: already smaller than one part, so there's nothing to split.", { size: bytes(x.size) }) };
    const out: { name: string; blob: Blob }[] = [];
    // For a requested count, spread the remainder across the first parts instead of rounding away a part.
    const shortSize = count ? Math.floor(x.size / n) : size, extra = count ? x.size % n : 0;
    let offset = 0;
    for (let i = 0; i < n; i++) {
      const end = offset + shortSize + (i < extra ? 1 : 0);
      out.push({ name: `${x.name}.${String(i + 1).padStart(3, "0")}`, blob: x.slice(offset, end) });
      offset = end;
      progress((i + 1) / n);
    }
    if (o.sums && x.size <= 1024 * 1024 * 1024) { const h = await sha256(new Uint8Array(await x.arrayBuffer())); out.push({ name: `${x.name}.sha256`, blob: new Blob([`${h}  ${x.name}\n`], { type: "text/plain" }) }); }
    return { files: out, zip: `${x.name}-parts.zip`, note: km("{n} parts of up to {size}. Join them with File Joiner, or: {command}", { n, size: bytes(size), command: `cat ${x.name}.0* > ${x.name}` }) };
  } }),
  f({ slug: "file-joiner", name: "File Joiner", desc: "Join split parts (.001, .002… or any order) back into one file", live: false, opts: [tx("name", "Output name (empty = guess)", ""), tog("verify", "Verify matching SHA-256 checksum file", true)], run: async ({ files, o, signal }) => {
    signal?.throwIfAborted();
    if (!files.length) return { error: km("Add the parts.") };
    let parts = [...files].sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
    let verified = false;
    let blob: Blob | undefined;
    let original: string | undefined;
    if (o.verify !== false) {
      // File Splitter produces <name>.001…<name>.2000 and optionally <name>.sha256.
      // A .sha256 file without any matching numbered parts remains ordinary input.
      // An explicitly unchecked verification option always preserves raw concatenation.
      const numbered = (name: string) => {
        const m = /^([\s\S]+)\.(\d{3,4})$/.exec(name);
        const n = m ? Number(m[2]) : 0;
        return m && n >= 1 && n <= 2000 && m[2] === String(n).padStart(3, "0") ? { base: m[1], n } : null;
      };
      const bases = new Set(parts.map((p) => numbered(p.name)?.base).filter((x): x is string => x !== undefined));
      // A canonically equivalent but differently spelled Unicode name is ambiguous, not raw data.
      // It is detected here but only exact matching names may be verified below.
      const normalizedBases = new Set([...bases].map((base) => base.normalize("NFC")));
      const manifests = parts.filter((p) => p.name.endsWith(".sha256") && normalizedBases.has(p.name.slice(0, -7).normalize("NFC")));
      if (manifests.length) {
        if (manifests.length !== 1) return { error: km("Select only the parts of one file and its matching checksum file.") };
        const manifest = manifests[0], base = manifest.name.slice(0, -7);
        const data = parts.filter((p) => p !== manifest).map((p) => ({ p, part: numbered(p.name) }));
        if (data.some(({ part }) => part?.base !== base)) return { error: km("Select only the parts of one file and its matching checksum file.") };
        data.sort((a, b) => a.part!.n - b.part!.n);
        if (data.some(({ part }, i) => part!.n !== i + 1)) return { error: km("The joined file does not match its SHA-256 checksum. Check for missing, duplicated or damaged parts.") };
        // Match the entire generated two-space checksum line, including the original filename.
        // Never parse an arbitrary .sha256 as a manifest solely by extension.
        const invalid = () => ({ error: km("The matching checksum file is invalid. Turn off checksum verification only if you want to join it as data.") });
        if (manifest.size > 16384) return invalid();
        const line = await manifest.text(), hash = line.slice(0, 64);
        signal?.throwIfAborted();
        if (!/^[0-9a-fA-F]{64}$/.test(hash) || (line.slice(64) !== `  ${base}\n` && line.slice(64) !== `  ${base}\r\n`)) return invalid();
        parts = data.map(({ p }) => p);
        blob = new Blob(parts);
        if (blob.size > 1024 * 1024 * 1024) return { error: km("Checksum verification is limited to 1 GB. Remove the checksum file to join without verification.") };
        const joinedBytes = new Uint8Array(await blob.arrayBuffer());
        signal?.throwIfAborted();
        const actualHash = await sha256(joinedBytes);
        signal?.throwIfAborted();
        if (actualHash !== hash.toLowerCase()) return { error: km("The joined file does not match its SHA-256 checksum. Check for missing, duplicated or damaged parts.") };
        original = base;
        verified = true;
      }
    }
    signal?.throwIfAborted();
    const name = String(o.name) || original || parts[0].name.replace(/\.(part)?0*1$|\.\d{3}$/i, "");
    return { files: [{ name, blob: blob ?? new Blob(parts) }], note: [km("Joined in this order: {names}", { names: parts.map((p) => p.name).join(", ") }), verified ? km("SHA-256 checksum verified.") : ""].filter(Boolean).join(" ") };
  } }),
  f({ slug: "text-encoding-converter", name: "Text Encoding Converter", desc: "Fix garbled text: convert Latin-1, Windows-1252, UTF-16 and more to UTF-8", featured: false, opts: [own(sel("from", "Read as", [["auto", "Detect"], ["utf-8", "UTF-8"], ["windows-1252", "Windows-1252 / Latin-1"], ["utf-16le", "UTF-16 LE"], ["utf-16be", "UTF-16 BE"], ["iso-8859-2", "ISO-8859-2 (Central European)"], ["windows-1251", "Windows-1251 (Cyrillic)"], ["shift_jis", "Shift-JIS"], ["gbk", "GBK (Chinese)"], ["big5", "Big5"]]), { kind: "text", placeholder: "Any encoding label, like euc-kr, koi8-r or windows-874", default: "euc-kr" }), tog("bom", "Add a BOM (helps Excel open CSVs)"), sel("eol", "Line endings", [["keep", "Keep"], ["lf", "LF (Mac, Linux)"], ["crlf", "CRLF (Windows)"]])], run: async ({ files, o }) => {
    const out = [];
    for (const x of files) {
      const b = new Uint8Array(await x.arrayBuffer());
      let enc = String(o.from);
      if (enc === "auto") { const e = encodingOf(b); enc = e.startsWith("UTF-16 LE") ? "utf-16le" : e.startsWith("UTF-16 BE") ? "utf-16be" : e.startsWith("Not UTF-8") ? "windows-1252" : "utf-8"; }
      // NUL bytes outside UTF-16 mean a binary file (an image, a PDF…), not text.
      if (!enc.startsWith("utf-16") && b.subarray(0, 8192).includes(0)) return { error: km("{name} isn't a text file (it looks like an image, PDF or other binary file).", { name: x.name }) };
      let dec: TextDecoder;
      try { dec = new TextDecoder(enc.trim()); } catch { throw new Error(km("\"{enc}\" isn't an encoding this browser knows (try euc-kr, koi8-r or windows-874).", { enc })); }
      let t = dec.decode(b).replace(/^﻿/, "");
      if (o.eol === "lf") t = t.replace(/\r\n?/g, "\n"); if (o.eol === "crlf") t = t.replace(/\r\n?|\n/g, "\r\n");
      out.push({ name: x.name, blob: new Blob([o.bom ? "﻿" : "", t], { type: "text/plain;charset=utf-8" }) });
    }
    return { files: out, zip: "utf8.zip", note: km("Saved as UTF-8.") };
  } }),
];
// One-file tools that make files take many: each is done on its own with the same settings.
batchSome(FILE_TOOLS, ["zip-extractor", "file-splitter"]);

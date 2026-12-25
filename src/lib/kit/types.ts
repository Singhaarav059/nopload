// The everyday toolkit beside the PDF tools: images, text, data, developer,
// design, files, utilities, business, social, security and media. Each tool
// is one small declaration; components/kit/KitWorkspace.tsx runs any of them.
// Everything here runs in the browser tab. Nothing is uploaded.
import { km } from "./msg";

export type FamilyId =
  | "images" | "pdf" | "data" | "developer" | "text" | "design"
  | "files" | "utilities" | "business" | "social" | "security" | "media";

// One family's colour, borrowed from the PDF families' tints (globals.css).
export const FAMILY_TINT: Record<FamilyId, string> = {
  images: "convertTo", pdf: "edit", data: "convertFrom", developer: "edit", text: "organize", design: "convertTo",
  files: "optimize", utilities: "organize", business: "optimize", social: "security", security: "security", media: "convertFrom",
};

// `help`: one line under the control; `group`: a heading over the options that share it;
// `note`: a line worked out from the current settings and the files in hand (what the
// choice will make, how long it will take), shown under the control before the run.
export type Opt = OptBase & ({ help?: string; group?: string; note?: OptNote });
// What a note knows of the input: how many files, and their pixels in all (0 when unknown or not pictures).
export type OptInfo = { files: number; pixels: number };
export type OptNote = (o: Vals, info: OptInfo) => string | null | Promise<string | null>;
type OptBase =
  // `secret`: typed like a password (hidden, with a Show button, never autofilled).
  | { key: string; label: string; type: "text"; default: string; placeholder?: string; secret?: boolean; when?: When }
  // `fromFile`: also an "Open a file" picker (this accept list) that reads a text file into the box.
  | { key: string; label: string; type: "textarea"; default: string; placeholder?: string; rows?: number; fromFile?: string; when?: When }
  | { key: string; label: string; type: "number"; default: number; min?: number; max?: number; step?: number; unit?: string; when?: When }
  // The slider runs min..max; a value can be typed beside it from typedMin to
  // typedMax (by default: 10 times the slider's reach, or just min..max when
  // `hard` — or a rule in KitWorkspace's hardRange — says max is the real end).
  | { key: string; label: string; type: "range"; default: number; min: number; max: number; step?: number; unit?: string; typedMin?: number; typedMax?: number; hard?: boolean; when?: When }
  // `custom`: a "Custom…" entry that takes a typed value, stored as typed (a string).
  // `check`: whether this browser can do a choice (a format it can write); a string is why not, shown beside the choice, which is then disabled.
  | { key: string; label: string; type: "select"; default: string; choices: (string | [string, string])[]; custom?: Custom; when?: When; check?: (value: string) => true | string | Promise<true | string> }
  | { key: string; label: string; type: "toggle"; default: boolean; when?: When }
  | { key: string; label: string; type: "color"; default: string; when?: When }
  | { key: string; label: string; type: "date"; default: string; when?: When }
  | { key: string; label: string; type: "datetime"; default: string; when?: When }
  // A picture (PNG or JPEG) chosen from a file, kept as a data URL; "" = none.
  | { key: string; label: string; type: "image"; default: string; maxBytes?: number; when?: When };

// A select's own value: a number from min to max, or text (a size "1080x1350",
// a ratio "4:5", a delimiter) the tool parses as it parses its choices.
export type Custom = { kind: "number"; min: number; max: number; step?: number | "any"; unit?: string; default: string } | { kind: "text"; placeholder?: string; default: string };

// Show an option only while another holds one of these values.
export type When = { key: string; is: (string | boolean)[] };

export type Vals = Record<string, string | number | boolean>;

// What a tool hands back. The workspace knows how to show each.
export type Out =
  | string
  | { text: string; lang?: string; name?: string }
  | { stats: [string, string | number][]; note?: string }
  | { table: { head: string[]; rows: (string | number)[][] }; csv?: boolean; note?: string }
  | { html: string; name?: string } // shown in a sandboxed frame, scripts off
  | { css: string; preview: string; inner?: string } // a live preview element styled by `preview`
  | { svg: string; name?: string; payload?: string }
  | { swatches: string[] }
  | { image: Blob; name: string; note?: string }
  | { audio: Blob; name: string; note?: string }
  | { video: Blob; name: string; note?: string }
  | { pdf: Blob; name: string; note?: string }
  | { files: OutFile[]; zip?: string; note?: string; failed?: Failure[] }
  | { error: string; failed?: Failure[] }
  | { parts: Out[] };

// An input file a batch tool couldn't do, and why (the rest of the batch goes on).
export type Failure = { name: string; original: File; error: string };
// Settings a waveform drives: a part (from + to, or from + len), fades, or Remove Silence's pauses.
// A box drawn on the first picture (Crop Image, Pixelate's area). `when` shows it only while a setting is on; `noun` names it.
export type BoxSpec = { x: string; y: string; w: string; h: string; ratio?: string; anchor?: string; when?: { key: string; is: unknown[] }; noun?: string };
export type WaveSpec = { from?: string; to?: string; len?: string; fin?: string; fout?: string; pauses?: boolean };

// Why a file failed, in words: what went wrong, then the browser's own message if it adds anything.
export const why = (e: unknown, what: string) => {
  const m = String((e as Error)?.message ?? "").trim();
  if (!m || /^(undefined|null|\w*Error)$/.test(m)) return what;
  // Our own messages already say it in words; the browser's get the plain reason first.
  // Any script: a capital, or a letter from a script without case (Hindi, Chinese…), which may not use spaces either.
  if (/^[“"„«「\p{Lu}\p{Lo}]/u.test(m) && /[ \p{Lo}]/u.test(m) && m.length <= 160 && !/\b(DOMException|undefined|null|NaN)\b/.test(m)) return m;
  return `${what} (${m.length > 100 ? `${m.slice(0, 100)}…` : m})`;
};

// One result file. `original`: the input it came from (before/after view); `folder`: groups results by input in the ZIP.
export type OutFile = { name: string; blob: Blob; original?: Blob; folder?: string; detail?: string; page?: number; time?: number; from?: string };

export type Ctx = {
  text: string; // the main text field
  text2: string; // the second field (diff, compare)
  files: File[];
  o: Vals;
  // Draw progress while a long job runs.
  progress: (p: number) => void;
  // Stop: batch tools end after the file in hand and return what's done.
  signal?: AbortSignal;
  // Batch tools say when each file starts, is done or fails.
  onFile?: (f: File, s: { state: "working" } | { state: "done"; outputs: number } | { state: "failed"; error: string }) => void;
};

export type Input =
  | "text" // one text field
  | "two" // two text fields side by side
  | "none" // only options (calculators, generators)
  | "file" // one file
  | "files"; // several files

export type KitTool = {
  slug: string;
  family: FamilyId;
  name: string;
  desc: string;
  keywords?: string;
  input: Input;
  accept?: string; // for file inputs: "image/*", ".csv,.tsv", …
  opts?: Opt[];
  sample?: string; // shown in an empty text field, ready to try
  sample2?: string;
  // Recompute while typing (cheap tools). Off: a button runs it.
  live?: boolean;
  run?: (c: Ctx) => Out | Promise<Out>;
  // A purpose-built screen instead of the generic one (components/kit/custom).
  custom?: string;
  // Each input file is done on its own (a batch), so the first file alone is a fair preview.
  perFile?: boolean;
  // A waveform of the first file with a draggable selection, tied to these settings.
  wave?: WaveSpec;
  // A box drawn over the first picture, tied to these settings (percent of the picture).
  box?: BoxSpec;
  featured?: boolean;
  // The family's one converter: a From → To bar leads the page, on these option keys
  // (`from` may be left out where the input says what it is). `accept`: what the file
  // picker takes for a "From" value; `files`: "From" values that take a file instead of
  // typed text (the tool's input is text otherwise).
  // `many`: those files may come several at a time (each converted on its own).
  convert?: { from?: string; to: string; accept?: Record<string, string>; files?: string[]; many?: boolean };
  // A page for one pair ("JPG to PNG") that opens its family's converter set to the pair.
  // It keeps its address for search; lists show the converter, not each pair.
  under?: string;
  // With `under`: the same tool under a name people search for ("Screenshot Editor"), not a
  // pair of a converter: no "Popular conversions" links to or from it.
  alias?: boolean;
  // A PDF tool elsewhere on the site that does this better: the page points there.
  pdfTool?: string;
  // Words on the workspace: the main button, the text fields, the empty result.
  actionLabel?: string;
  inputLabel?: string;
  input2Label?: string;
  emptyHint?: string;
};

// A pair's page: the converter `base` under another address and name, set to the pair.
export const pairOf = (base: KitTool, slug: string, name: string, desc: string, set: Vals, keywords?: string): KitTool => ({
  ...base, slug, name, desc, keywords: keywords ?? `${name.toLowerCase()} convert`, featured: false, under: base.slug,
  opts: (base.opts ?? []).map((x) => (x.key in set ? ({ ...x, default: set[x.key] } as Opt) : x)),
});

// Another address and name for the same tool, kept out of the lists like a pair's page (its
// name still finds the tool in search).
export const aliasOf = (base: KitTool, slug: string, name: string, desc: string, keywords?: string): KitTool => ({
  ...base, slug, name, desc, keywords: keywords ?? base.keywords, featured: false, under: base.slug, alias: true,
});

export type Family = { id: FamilyId; name: string; blurb: string; slug: string };

export const FAMILIES: Family[] = [
  { id: "images", name: "Images", blurb: "Edit, convert, compress and transform images.", slug: "image-tools" },
  { id: "pdf", name: "PDF extras", blurb: "Inspect, count, view and convert PDFs, beside the main PDF tools.", slug: "pdf-extras" },
  { id: "data", name: "Data", blurb: "Explore, clean, chart and convert CSV and JSON.", slug: "data-tools" },
  { id: "developer", name: "Developer", blurb: "Formatters, encoders, generators and references.", slug: "developer-tools" },
  { id: "text", name: "Text", blurb: "Write, clean, count and transform text.", slug: "text-tools" },
  { id: "design", name: "Design", blurb: "Colour, gradients, CSS effects, SVG and type.", slug: "design-tools" },
  { id: "files", name: "Files", blurb: "Inspect, zip, hash, rename and compare files.", slug: "file-tools" },
  { id: "utilities", name: "Utilities", blurb: "Unit converters, calculators, QR codes and timers.", slug: "utility-tools" },
  { id: "business", name: "Business", blurb: "Invoices, receipts and the numbers behind a business.", slug: "business-tools" },
  { id: "social", name: "Social", blurb: "Post images, captions and character limits.", slug: "social-media-tools" },
  { id: "security", name: "Security", blurb: "Passwords, keys, hashing and encryption, all local.", slug: "security-tools" },
  { id: "media", name: "Media", blurb: "Audio and video: trim, convert, record and generate.", slug: "media-tools" },
];

// Small helpers for tool code.
export const lines = (s: string) => s.split(/\r?\n/);
export const num = (v: unknown, d = 0) => {
  const n = typeof v === "number" ? v : parseFloat(String(v));
  return Number.isFinite(n) ? n : d;
};
export const fmt = (n: number, digits = 2) =>
  Number.isFinite(n) ? n.toLocaleString("en-US", { maximumFractionDigits: digits }) : "—";
export const money = (n: number, cur = "") => (cur ? cur + " " : "") + fmt(n, 2);
export const bytes = (n: number) => {
  if (!Number.isFinite(n)) return "—";
  const u = ["B", "KB", "MB", "GB", "TB"];
  let i = 0;
  while (n >= 1024 && i < u.length - 1) { n /= 1024; i++; }
  return `${i ? n.toFixed(n < 10 ? 2 : 1) : n} ${u[i]}`;
};
export const sel = (key: string, label: string, choices: (string | [string, string])[], def?: string): Opt =>
  ({ key, label, type: "select", choices, default: def ?? (Array.isArray(choices[0]) ? choices[0][0] : choices[0]) });
// A select that also takes a typed value (see Custom).
// A shape typed as "W:H" (also "WxH" or "W/H"), as width over height.
export function ratioOf(v: unknown): number {
  const [a, b] = String(v).split(/\s*[:x×/]\s*/i).map(Number);
  const r = a / b;
  if (!(r > 0 && Number.isFinite(r))) throw new Error(`"${String(v)}" isn't a shape: type it as width:height, like 3:2.`);
  return r;
}

// Settings that show: a setting tied to another shows only while that one shows and has a matching value.
export function shownOpts(opts: Opt[], o: Vals): Opt[] {
  const by = new Map(opts.map((x) => [x.key, x]));
  const on = (x: Opt, depth = 0): boolean => !x.when || (depth < 8 && x.when.is.includes(o[x.when.key] as string | boolean) && (!by.get(x.when.key) || on(by.get(x.when.key)!, depth + 1)));
  return opts.filter((x) => on(x));
}
export const own = (o: Opt, custom: Custom): Opt => (o.type === "select" ? { ...o, custom } : o);
export const tog = (key: string, label: string, def = false): Opt => ({ key, label, type: "toggle", default: def });
export const nm = (key: string, label: string, def: number, min?: number, max?: number, step?: number, unit?: string): Opt =>
  ({ key, label, type: "number", default: def, min, max, step, unit });
export const rg = (key: string, label: string, def: number, min: number, max: number, step = 1, unit?: string): Opt =>
  ({ key, label, type: "range", default: def, min, max, step, unit });
// A slider whose typed value may go past its ends, to where the setting still means something.
export const wide = (o: Opt, typedMin: number | undefined, typedMax: number | undefined): Opt => (o.type === "range" ? { ...o, typedMin, typedMax } : o);
export const tx = (key: string, label: string, def = "", placeholder?: string): Opt => ({ key, label, type: "text", default: def, placeholder });
export const pw = (key: string, label = "Password"): Opt => ({ key, label, type: "text", default: "", secret: true });
export const ta = (key: string, label: string, def = "", rows = 4): Opt => ({ key, label, type: "textarea", default: def, rows });
export const col = (key: string, label: string, def: string): Opt => ({ key, label, type: "color", default: def });
export const pic = (key: string, label: string, maxBytes = 4 * 1024 * 1024): Opt => ({ key, label, type: "image", default: "", maxBytes });
export const blobText = (s: string, type = "text/plain") => new Blob([s], { type: `${type};charset=utf-8` });

// Ranges whose max is the real end, not just as far as the slider goes:
// shares (0–1, or % of something), angles, 8-bit levels, colour distances and
// audio levels past which the result breaks or clips. The rest take a typed
// value up to 10 times the slider's reach.
const HARD_KEYS = new Set(["q", "op", "opacity", "alpha", "amt", "sev", "vol", "deg", "angle", "rot", "hue", "tol", "soft", "t", "th", "cents", "pitch", "dark", "sh", "gs", "inv", "sep", "contrast", "border", "a", "skx", "sky", "rx", "ry", "x", "y", "w", "h", "cw", "ch", "target"]);
const HARD = new Set([
  "rounded-corners:r", "square-image:pad", "favicon-generator:pad", "circle-crop:rw", "text-favicon:size", "logo-watermark:size",
  "adjust-image:b", "adjust-image:c", "neumorphism-generator:int", "wave-generator:height", "border-radius-generator:tl", "border-radius-generator:tr",
  "border-radius-generator:br", "border-radius-generator:bl", "border-radius-generator:tl2", "border-radius-generator:tr2", "border-radius-generator:br2",
  "border-radius-generator:bl2", "text-to-speech:rate", "video-speed-changer:s", "frequency-sweep:b", "tone-generator:f", "ringtone-maker:len", "noise-generator:dur",
]);
export function typedRange(slug: string, x: Extract<Opt, { type: "range" }>): [number, number] {
  const hard = x.hard ?? (HARD.has(`${slug}:${x.key}`) || HARD_KEYS.has(x.key) || /%|°|deg/.test(x.unit ?? "") || (x.min >= 0 && x.max <= 1));
  if (hard) return [x.typedMin ?? x.min, x.typedMax ?? x.max];
  const reach = x.max - Math.min(0, x.min);
  return [x.typedMin ?? (x.min < 0 ? x.min * 10 : x.min), x.typedMax ?? x.max + reach * 9];
}

// Options as the page hands them to run(): an empty number field means its
// default, and a typed number stays inside the field's own limits.
export function normalizeOpts(tool: Pick<KitTool, "opts" | "slug">, o: Vals): Vals {
  const out: Vals = { ...o };
  for (const x of tool.opts ?? []) {
    const v = out[x.key];
    if (v === undefined) { out[x.key] = x.default; continue; }
    if (x.type === "color") { if (typeof v !== "string" || !(/^#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(v) || (typeof CSS !== "undefined" && CSS.supports?.("color", v)))) out[x.key] = x.default; continue; }
    if (x.type !== "number" && x.type !== "range") continue;
    let n = typeof v === "number" ? v : Number(v);
    if (!Number.isFinite(n)) { out[x.key] = x.default; continue; }
    const [lo, hi] = x.type === "range" ? typedRange(tool.slug, x) : [x.min, x.max];
    if (lo !== undefined) n = Math.max(lo, n);
    if (hi !== undefined) n = Math.min(hi, n);
    out[x.key] = n;
  }
  return out;
}

// A JSON.parse failure in words: where it broke and what was expected.
export function jsonProblem(e: unknown, src?: string): string | null {
  if (!(e instanceof SyntaxError) || !/JSON/.test(e.message)) return null;
  const m = e.message;
  if (/end of JSON input/.test(m)) return src?.trim() ? km("This JSON stops too early: a bracket, brace or quote isn't closed.") : km("Paste some JSON first.");
  const pos = Number(m.match(/position (\d+)/)?.[1] ?? NaN);
  const ch = src !== undefined && Number.isFinite(pos) ? src[pos] : m.match(/Unexpected token '(.)'/)?.[1];
  if (src !== undefined && Number.isFinite(pos)) {
    const line = src.slice(0, pos).split("\n").length, col = pos - src.lastIndexOf("\n", pos - 1);
    return ch
      ? km("This isn't valid JSON at line {line}, column {col}: “{ch}” isn't allowed there. Check for a missing comma, a trailing comma, or quotes around a key.", { line, col, ch })
      : km("This isn't valid JSON at line {line}, column {col}. Check for a missing comma, a trailing comma, or quotes around a key.", { line, col });
  }
  return ch
    ? km("This isn't valid JSON: “{ch}” isn't allowed there. Check for a missing comma, a trailing comma, or quotes around a key.", { ch })
    : km("This isn't valid JSON. Check for a missing comma, a trailing comma, or quotes around a key.");
}

// The same for XML (and SVG): DOMParser's <parsererror> holds the browser's own
// page ("This page contains the following errors: … Below is a rendering…"),
// so only the line, column and reason are kept from it, and text that isn't
// markup at all is told so.
export function xmlProblem(doc: Document, src: string, what = "XML"): string | null {
  const err = doc.querySelector("parsererror");
  if (!err) return null;
  const t = src.trim();
  if (!t) return km("Paste some {what} first.", { what });
  const raw = err.textContent ?? "";
  // Chrome and Safari: "error on line 3 at column 7: Opening and ending tag mismatch…";
  // Firefox: "XML Parsing Error: mismatched tag…\nLine Number 3, Column 7:".
  const wk = raw.match(/line (\d+) at column (\d+):\s*([^\n]*)/i);
  const ff = raw.match(/Line Number (\d+), Column (\d+)/i);
  const line = wk?.[1] ?? ff?.[1], col = wk?.[2] ?? ff?.[2];
  const why = (wk?.[3] ?? raw.match(/XML Parsing Error:\s*([^\n]*)/i)?.[1] ?? "").trim().replace(/[.\s]+$/, "");
  if (!t.startsWith("<")) return /^[[{]/.test(t) ? km("This looks like JSON, not {what}. {what} starts with a tag, like <root>.", { what }) : km("This isn't {what}: {what} starts with a tag, like <root>.", { what });
  // The browser's reason (`why`) is in the browser's language already.
  const fix = km("Check for a tag that isn't closed, or a stray < or &.");
  if (line) return why ? km("This isn't well-formed {what} at line {line}, column {col}: {why}. {fix}", { what, line, col: col ?? "", why, fix }) : km("This isn't well-formed {what} at line {line}, column {col}. {fix}", { what, line, col: col ?? "", fix });
  return why ? km("This isn't well-formed {what}: {why}. {fix}", { what, why, fix }) : km("This isn't well-formed {what}. {fix}", { what, fix });
}

// Runs a tool the way the page does: options normalized, empty input and
// unreadable JSON answered in words instead of an engine error.
// A one-file tool made into a batch: each file runs on its own with the same settings,
// one that fails is named and the rest go on, Stop keeps what's done. One file in gives
// exactly what the tool always gave.
export function batchify(tool: KitTool, zip = `${tool.slug}.zip`): KitTool {
  if (tool.input !== "file" || !tool.run || tool.custom) return tool;
  const one = tool.run;
  return {
    ...tool, input: "files", perFile: true,
    run: async (c) => {
      if (c.files.length <= 1) return one(c);
      const out: OutFile[] = [], failed: Failure[] = [];
      let stopped = 0;
      for (let i = 0; i < c.files.length; i++) {
        if (c.signal?.aborted) { stopped = c.files.length - i; break; }
        const f = c.files[i];
        c.onFile?.(f, { state: "working" });
        let r: Out;
        try { r = await one({ ...c, files: [f], progress: (p) => c.progress((i + p) / c.files.length) }); }
        catch (e) { r = { error: why(e, km("couldn't be done")) }; }
        const got = filesOf(r, f);
        if ("error" in got) { failed.push({ name: f.name, original: f, error: got.error }); c.onFile?.(f, { state: "failed", error: got.error }); }
        else { out.push(...got.files); c.onFile?.(f, { state: "done", outputs: got.files.length }); }
        c.progress((i + 1) / c.files.length);
      }
      if (!out.length) return { error: stopped ? km("Stopped before any file was done.") : failed[0]?.error ?? km("Nothing came out."), failed };
      // Two inputs with the same name would give two outputs with the same name: number the repeats.
      const seen = new Map<string, number>();
      for (const f of out) { const n = seen.get(f.name) ?? 0; seen.set(f.name, n + 1); if (n) f.name = f.name.replace(/(\.[^.]+)?$/, (x) => ` (${n + 1})${x}`); }
      return { files: out, zip, failed, note: [km("{n} done", { n: out.length }), failed.length ? km("{n} failed", { n: failed.length }) : "", stopped ? km("Stopped: {n} not done", { n: stopped }) : ""].filter(Boolean).join(" · ") };
    },
  };
}
// The files in one run's result (an error, or text and stats, can't go in a batch).
export function filesOf(r: Out, from: File): { files: OutFile[] } | { error: string } {
  if (typeof r === "string") return { error: km("This tool gives text, not files.") };
  if ("error" in r) return { error: r.error };
  if ("files" in r) return { files: r.files.map((f) => ({ ...f, original: f.original ?? from, detail: f.detail ?? r.note })) };
  for (const k of ["image", "audio", "video", "pdf"] as const) if (k in r) { const x = r as { name: string; note?: string } & Record<typeof k, Blob>; return { files: [{ name: x.name, blob: x[k], original: from, detail: x.note }] }; }
  if ("svg" in r) return { files: [{ name: r.name ?? `${from.name.replace(/\.[^.]+$/, "")}.svg`, blob: new Blob([r.svg], { type: "image/svg+xml" }), original: from }] };
  // A named text or page (PDF to Text, PDF to HTML) saves as that file.
  if ("text" in r && r.name) return { files: [{ name: r.name, blob: new Blob([r.text], { type: "text/plain;charset=utf-8" }), original: from }] };
  if ("html" in r && r.name) return { files: [{ name: r.name, blob: new Blob([r.html], { type: "text/html;charset=utf-8" }), original: from }] };
  if ("parts" in r) {
    // A sound or picture with a preview beside it (a waveform drawing): the batch keeps the sound or picture.
    const err = r.parts.find((p) => typeof p === "object" && "error" in p) as { error: string } | undefined;
    if (err) return { error: err.error };
    const media = r.parts.filter((p) => typeof p === "object" && ["image", "audio", "video", "pdf", "files"].some((k) => k in p));
    const all = (media.length ? media : r.parts).map((p) => filesOf(p, from)).filter((x): x is { files: OutFile[] } => "files" in x);
    // A page shown and its source to copy are one file: keep the first of each name.
    const files = all.flatMap((x) => x.files).filter((f, i, a) => a.findIndex((g) => g.name === f.name) === i);
    return files.length ? { files } : { error: km("Nothing to save from this file.") };
  }
  return { error: km("This tool gives a result to read, not a file.") };
}

// Batch these tools of a family in place (see batchify).
export function batchSome(tools: KitTool[], slugs: string[]) {
  const want = new Set(slugs);
  tools.forEach((t, i) => { if (want.has(t.slug)) tools[i] = batchify(t); });
}

export async function runKitTool(tool: KitTool, c: Ctx): Promise<Out> {
  if (!tool.run) return { error: km("This tool has its own screen.") };
  const ctx = { ...c, o: normalizeOpts(tool, c.o) };
  if ((tool.input === "file" || tool.input === "files") && !c.files.length) return { error: km("Add a file first.") };
  try {
    return await tool.run(ctx);
  } catch (e) {
    const empty = tool.input === "file" || tool.input === "files" ? !c.files.length : tool.input !== "none" && !c.text.trim() && !(tool.input === "two" && c.text2.trim());
    if (empty) return { error: tool.input === "file" || tool.input === "files" ? km("Add a file first.") : km("Paste or type something first.") };
    const j = jsonProblem(e, c.text);
    if (j) return { error: j };
    throw e;
  }
}

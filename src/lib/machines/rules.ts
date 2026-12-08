// Which machine a tool shows while it works (components/Machine.tsx), from its
// address alone, so the tool page doesn't ship the registry for it: one machine
// per kind of action (40), and per tool the formats on its labels, the kind of
// document it handles, its family's mark and how many items it works on.
// The rules follow docs/design/glass/machines-plan.md (tools/actions.py there);
// tests/machines.mjs checks that every slug in src/lib/tools.ts and src/lib/kit/*.ts
// is caught by a rule, not by the family fallback.
// No imports: Node loads this file as it is in the test.

export const KINDS = [
  "compress", "merge", "split", "extract", "cutout", "remove", "reorder", "rotate", "crop", "resize",
  "render", "bind", "typeset", "convert", "cipher", "redact", "protect", "unlock", "verify", "stamp",
  "scan", "speak", "distill", "compose", "calc", "time", "hash", "compare", "count", "inspect",
  "codes", "random", "record", "retime", "tone", "synth", "format", "snippet", "mixer", "archive",
] as const;
export type Kind = (typeof KINDS)[number];

// What the machine handles: a sheet of paper, a photo print, a film strip, an audio
// tape card, a spreadsheet, a text card, a code card, a parcel of files, a metal key tag.
export type Doc = "paper" | "photo" | "film" | "tape" | "sheet" | "text" | "code" | "parcel" | "token";

export type Variant = {
  slug: string;
  kind: Kind;
  from: string; // format codes on the labels, never words: "PDF", "CSV"
  to: string;
  doc: Doc;
  mark: string; // the family's muted paint, one small mark on the document
  n: number; // items worked on (pages, files, frames)
  seed: number; // 0..1, small per-tool differences (scene, line lengths)
};

// Tools the regular expressions would misfile.
const EXACT: Record<string, Kind> = {
  "coin-flip": "random", "split-bill": "calc", "cidr-splitter": "calc", "dpi-calculator": "calc", "prime-checker": "calc",
  "diff-checker": "compare", "case-converter": "format", "color-picker": "inspect", "image-color-picker": "inspect",
  "device-mockup": "render", "batch-file-renamer": "format", "git-branch-name": "snippet", "frequency-sweep": "synth",
  "audio-spectrogram": "inspect", "csv-chart": "compose", "csv-cleaner": "redact", "csv-duplicates": "remove",
  "csv-missing": "count", "duplicate-file-finder": "compare", "markdown-preview": "compose", "pdf-extras": "inspect",
  "split-pdf-pages-in-half": "split", "flatten-pdf": "compose", "stereo-to-mono": "retime", "json-sort-keys": "reorder",
  "contrast-checker": "verify", "hmac-signature-verifier": "hash", "wifi-qr": "codes", "upi-qr": "codes", "vcard-qr": "codes",
  "sms-email-qr": "codes", "image-shadow": "tone", "palette-from-image": "extract", "color-converter": "convert",
};

// First match wins (the order matters: "compress" before "convert", "-to-" late).
const RULES: [Kind, RegExp][] = [
  ["archive", /^zip-/],
  ["compress", /compress|optimiz|minif/],
  ["merge", /merge|joiner|combine|alternate-mix|join-lines|images-to-video|photo-collage|contact-sheet|^n-up|sprite-sheet|pdf-booklet/],
  ["split", /split|gif-to-frames/],
  ["extract", /extract|link-extractor|video-to-mp3|video-frame|video-thumbnail|pdf-attachments/],
  ["cutout", /background-remover|remove-background|green-screen|make-color-transparent|signature-cleaner|flatten-transparency/],
  ["remove", /^remove-|emoji-remover|duplicate-(lines|word)|unique-words|trim-whitespace/],
  ["reorder", /organize|reverse-(pdf|lines|text)|sort|shuffle|transpose|odd-even/],
  ["rotate", /rotate|flip|mirror/],
  ["crop", /crop|trim|circle-crop|square-image|margins/],
  ["resize", /resiz|upscal|dpi|padding|exam-photo|passport|profile-picture|app-icon|favicon|page-size/],
  ["render", /pdf-to-jpg|code-to-image|pdf-slideshow|screenshot|og-image|youtube-thumbnail|quote-card/],
  ["bind", /jpg-to-pdf|scan-to-pdf|text-to-pdf|markdown-to-pdf|html-to-pdf|word-to-pdf|excel-to-pdf|powerpoint-to-pdf|pdf-to-pdfa/],
  ["typeset", /pdf-to-(word|excel|powerpoint|html|markdown|text)/],
  ["redact", /redact|exif-remover|sanitize|url-cleaner|utm-cleaner|strip-html|text-cleaner/],
  ["protect", /protect|encrypt/],
  ["unlock", /unlock|decrypt|repair/],
  ["verify", /verify|validator|checker|luhn|regex-tester|jwt-inspect|jwt-decoder/],
  ["stamp", /sign-pdf|watermark|bates|page-numbers|header-footer|add-date|edit-pdf-metadata|exif-editor/],
  ["scan", /ocr|qr-scanner|image-caption|search-in-pdf/],
  ["speak", /text-to-speech|read-pdf-aloud|voice/],
  ["distill", /summarize|chat-with|translate/],
  ["compose", /editor|edit-|^add-(text|audio|border|noise)|burn-subtitles|insert-blank|duplicate-pdf|pdf-forms|playground|studio|find-replace|gif-maker|accessible|meme|clean-up-scans/],
  ["cipher", /base64|base32|hex-|binary|octal|roman|morse|rot13|nato|unicode|url-(en|de)code|html-(entities|decode)|code-point|number-base|ascii|escape|unescape|encoding|fancy|code-converter|invisible/],
  ["convert", /convert|-to-|yaml-json|data-converter/],
  ["calc", /calculator|interest|emi|sip|mortgage|loan|tip|vat|discount|percent|ratio|factorial|gcd|prime|quadratic|logarithm|exponent|modulo|fraction|rule-of-72|cagr|inflation|lumpsum|savings|unit-price|unit-converter|golden|px-to-rem|clamp|subnet|ipv6|ip-|cidr|chmod|amount-in-words|number-to-words|weighted|proportion|number-formatter|grid-calculator|line-height/],
  ["time", /timer|stopwatch|pomodoro|countdown|clock|timezone|timestamp|unix|relative-time|iso-8601|cron|week-number|working-days|date|duration|time-calculator|age-calculator|add-days/],
  ["hash", /(^|-)hash(-|$)|checksum|hmac/],
  ["compare", /diff|compare/],
  ["count", /count|reading-time|frequency|statistics|analy|histogram|size|percentile|standard-deviation|average|correlation|data-quality|repeated|whitespace/],
  ["inspect", /info|inspect|viewer|detector|lookup|user-agent|keyboard|http-status|parser|font-pairing|fonts|bookmarks/],
  ["codes", /qr|barcode|(^|-)ean-|upc|data-matrix|pin-generator/],
  ["random", /uuid|ulid|nanoid|random|lorem|mock|password|passphrase|secret|key|dice|coin|picker|totp|jwt-generator|name/],
  ["record", /recorder|webcam|screen/],
  ["retime", /speed|tempo|loop|reverse-(video|audio)|gif-reverse|fade|stabilize|mute|pitch|volume/],
  ["tone", /adjust|levels|curves|hsl|tint|sepia|grayscale|invert|posterize|solarize|threshold|duotone|vignette|sharpen|blur|noise|emboss|edge-detection|halftone|pixel|colorize|filters|apply-lut|sketch|color-blind|rounded-corners/],
  ["synth", /tone|sweep|binaural|dtmf|waveform|ringtone|metronome|wave-generator/],
  ["format", /format|beautif|prettif|toc|flatten|unflatten|schema|json-path|sql-|line-ending|line-numbers|wrap|join|smart-quotes|case|slug|prefix|instagram-line|repeater|social-text/],
  ["snippet", /curl|fetch|axios|httpie|requests|builder|query-string|gitignore|conventional|share-link|whatsapp|youtube|utm|embed|http-client|vcard|sms|wifi|upi/],
  ["mixer", /palette|color|gradient|css-|glass|neumorph|neo-brutal|blob|mesh|pattern|button|flexbox|border-radius|shadow|type-scale|spacing|shades|squircle|cubic|loader|svg-to-css|font-stack|aspect-ratio|placeholder|background-generator|mockup|window-frame/],
];

// A kind for a tool no rule knows yet, by its family (never used for today's tools; the test checks).
const BY_FAMILY: Record<string, Kind> = {
  pdf: "compose", images: "tone", media: "retime", data: "format", text: "format", developer: "format",
  design: "mixer", files: "inspect", utilities: "calc", business: "compose", social: "format", security: "protect",
};

// Each family's mark: muted paints that sit with steel and paper (no green).
const MARK: Record<string, string> = {
  pdf: "#A65A47", images: "#8A6A7E", media: "#4F6D8A", text: "#A3874E", data: "#3E5C8A", design: "#A86A78",
  files: "#9A8C73", developer: "#1F2B4D", security: "#1F2B4D", utilities: "#6E7680", business: "#7A6A55", social: "#8A5F6E",
};

// Words in addresses that name a format, and the code printed for each.
const CODE: Record<string, string> = {
  jpg: "JPG", jpeg: "JPG", png: "PNG", webp: "WEBP", avif: "AVIF", heic: "HEIC", gif: "GIF", svg: "SVG", bmp: "BMP", tiff: "TIFF", ico: "ICO",
  image: "JPG", images: "JPG", photo: "JPG", pdf: "PDF", pdfa: "PDF/A", word: "DOCX", docx: "DOCX", excel: "XLSX", xlsx: "XLSX",
  powerpoint: "PPTX", pptx: "PPTX", html: "HTML", markdown: "MD", md: "MD", text: "TXT", txt: "TXT", csv: "CSV", tsv: "TSV",
  json: "JSON", yaml: "YAML", xml: "XML", sql: "SQL", toml: "TOML", mp4: "MP4", video: "MP4", webm: "WEBM", mov: "MOV",
  mp3: "MP3", wav: "WAV", ogg: "OGG", audio: "MP3", base64: "B64", hex: "HEX", binary: "BIN", css: "CSS", js: "JS",
  scan: "IMG", code: "CODE", speech: "WAV", frames: "PNG", url: "URL", zip: "ZIP", file: "FILE", epub: "EPUB",
};
const FAMILY_CODE: Record<string, string> = {
  pdf: "PDF", images: "JPG", media: "MP4", data: "CSV", text: "TXT", developer: "JS", design: "CSS",
  files: "FILE", utilities: "NUM", business: "PDF", social: "TXT", security: "KEY",
};

// The family when the caller doesn't know it (a PDF tool page knows it is "pdf").
function familyOf(s: string): string {
  if (/pdf|pages?\b|blank|sign-|watermark|bates|ocr|redact|organize|scan-|booklet|n-up/.test(s)) return "pdf";
  if (/video|audio|mp3|mp4|gif|tone|wave|metronome|sound|voice|webcam|screen-rec|binaural|dtmf|ringtone|tempo|pitch/.test(s)) return "media";
  if (/image|photo|jpg|png|webp|heic|svg|favicon|icon|crop|resize|upscal|background|exif|picture|collage|meme/.test(s)) return "images";
  if (/csv|json|xml|yaml|sql|excel|data|table|tsv/.test(s)) return "data";
  if (/css|color|gradient|shadow|palette|font|blob|glass|pattern|button|radius|mockup/.test(s)) return "design";
  if (/zip|file|folder/.test(s)) return "files";
  if (/hash|encrypt|decrypt|password|hmac|jwt|secret|key|totp/.test(s)) return "security";
  if (/calculator|timer|clock|date|time|unit|age|bmi|emi|loan|interest/.test(s)) return "utilities";
  if (/hashtag|instagram|tweet|thread|whatsapp|youtube|social|mention/.test(s)) return "social";
  if (/text|line|word|case|lorem|character|paragraph|markdown/.test(s)) return "text";
  return "developer";
}

function docOf(s: string, family: string, kind: Kind, from: string): Doc {
  if (kind === "archive") return "parcel";
  if (/audio|mp3|wav|sound|voice|tone|speech|silence|ringtone|tempo|pitch|volume|binaural|dtmf|metronome|wave|stereo/.test(s)) return "tape";
  if (/video|gif|film|frames|webcam|screen-rec|slideshow|stabilize/.test(s) || from === "MP4") return "film";
  if (/image|photo|jpg|png|webp|heic|svg|favicon|icon|picture|collage|meme|scan|exif|background|thumbnail|passport|crop|signature|lut|sepia|duotone|vignette|blur|sharpen/.test(s)) return "photo";
  if (/pdf|word|docx|powerpoint|page|bates|watermark|booklet/.test(s)) return "paper";
  if (/csv|excel|xlsx|tsv|sql|table|spreadsheet|data/.test(s) || family === "data") return "sheet";
  if (/zip|file|folder/.test(s) || family === "files") return "parcel";
  if (family === "security" || /hash|hmac|jwt|key|password|secret|totp|encrypt|decrypt|checksum/.test(s)) return "token";
  if (family === "developer" || family === "design" || /json|css|html|js|code|regex|base64|url|curl|http/.test(s)) return "code";
  if (family === "images") return "photo";
  if (family === "media") return "film";
  if (family === "pdf" || family === "business") return "paper";
  return "text";
}

function hash(s: string) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return (h >>> 0) / 4294967296;
}

export function kindOf(slug: string, family?: string): { kind: Kind; ruled: boolean } {
  const s = slug.toLowerCase();
  const hit = EXACT[s] ?? RULES.find(([, re]) => re.test(s))?.[0];
  return hit ? { kind: hit, ruled: true } : { kind: BY_FAMILY[family ?? familyOf(s)] ?? "compose", ruled: false };
}

export function machineFor(slug: string, family?: string): Variant {
  const s = slug.toLowerCase();
  const fam = family ?? familyOf(s);
  const { kind } = kindOf(s, fam);
  const words = s.split("-");
  const code = (w?: string) => (w ? CODE[w] : undefined);
  const t = words.indexOf("to");
  // "csv-to-json" → CSV → JSON; "image-converter" → the family's code both sides.
  const first = words.map(code).find(Boolean);
  const from = (t > 0 && code(words[t - 1])) || first || FAMILY_CODE[fam] || "FILE";
  const to = (t > 0 && code(words[t + 1])) || (kind === "render" ? "JPG" : kind === "bind" ? "PDF" : kind === "archive" && /creator/.test(s) ? "ZIP" : from);
  const seed = hash(s);
  const n = kind === "merge" ? 3 + Math.floor(seed * 2) : kind === "split" ? 2 + Math.floor(seed * 2) * 2 : 3;
  return { slug: s, kind, from, to, doc: docOf(s, fam, kind, from), mark: MARK[fam] ?? "#6E7680", n, seed };
}

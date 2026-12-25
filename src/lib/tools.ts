// Every tool, declared once. Pages, the grid, option panels, workflows and
// processing all read from here.

import { STATIC } from "./mode";
import { MAX_OCR_LANGS } from "./ocr-langs";
import { LOCALE_CODES } from "./i18n/locales";

export type CategoryId =
  | "organize"
  | "optimize"
  | "convertTo"
  | "convertFrom"
  | "edit"
  | "security";

export const CATEGORIES: { id: CategoryId }[] = [
  { id: "organize" },
  { id: "optimize" },
  { id: "convertTo" },
  { id: "convertFrom" },
  { id: "edit" },
  { id: "security" },
];

// How the workspace behaves once files are in.
//  files   – list of files, options sidebar, one action
//  pages   – page thumbnails you select, rotate, reorder or delete
//  editor  – a page canvas you draw on (edit, sign, redact, crop, forms)
//  scan    – camera capture
//  compare – two files side by side
//  check   – a report on the file's signatures, nothing to download
//  url     – a web address instead of a file
//  chat    – questions about one file, answered with page citations
//  view    – the file to read, full screen, nothing to download
export type ToolMode = "files" | "pages" | "editor" | "scan" | "compare" | "check" | "url" | "chat" | "listen" | "view";

// A select's `custom`: a "Custom…" entry beside the choices, for a number
// typed in (`default` when first picked; it must not be one of the choices).
// The value stays a string ("6", "12"), so processing reads it like a choice.
export type CustomValue = { min: number; max: number; step?: number; unit?: string; default: string };

export type OptionDef =
  | { key: string; type: "select"; choices: string[]; default: string; custom?: CustomValue; when?: Cond }
  // Up to `max` of the choices, joined with "+" ("eng+hin"), in the order picked.
  | { key: string; type: "multi"; choices: string[]; max: number; default: string; when?: Cond }
  | { key: string; type: "toggle"; default: boolean; when?: Cond }
  | { key: string; type: "number"; min: number; max: number; step?: number; default: number; when?: Cond; noteKey?: string }
  // The slider runs from min to max; typedMin and typedMax widen what can be typed beside it.
  | { key: string; type: "range"; min: number; max: number; step?: number; default: number; unit?: string; typedMin?: number; typedMax?: number; when?: Cond }
  // `lines`: a box of that many lines, not one line.
  | { key: string; type: "text"; default: string; placeholder?: string; lines?: number; when?: Cond }
  // `strength`: a strength meter and a suggested password, which also fills `confirm`.
  | { key: string; type: "password"; default: string; when?: Cond; strength?: boolean; confirm?: string }
  | { key: string; type: "color"; default: string; when?: Cond }
  | { key: string; type: "position"; default: string; grid: 6 | 9; when?: Cond }
  | { key: string; type: "image"; when?: Cond }
  // A font file (TrueType, OpenType, WOFF, WOFF2) for the "custom" font choice.
  | { key: string; type: "font"; when?: Cond };

// Show an option only when another option has one of these values.
// unset: also met while nothing has set the key (a value no option holds, like pdfaRaster).
export type Cond = { key: string; is: (string | boolean)[]; unset?: boolean };

export type ToolId =
  | "merge" | "split" | "extract" | "remove" | "organize" | "scan"
  | "compress" | "repair" | "ocr" | "examKit"
  | "jpgToPdf" | "wordToPdf" | "pptToPdf" | "excelToPdf" | "htmlToPdf"
  | "pdfToJpg" | "pdfToWord" | "pdfToPpt" | "pdfToExcel" | "pdfToPdfa" | "pdfToMarkdown" | "summarize" | "chat" | "translate"
  | "rotate" | "pageNumbers" | "watermark" | "crop" | "edit" | "forms"
  | "unlock" | "protect" | "sign" | "verify" | "redact" | "compare"
  | "metadata" | "bookmarks" | "flatten" | "attachments" | "sanitize" | "linearize"
  | "nUp" | "booklet" | "removeBlank" | "mix" | "resize" | "grayscale" | "headerFooter"
  | "listen" | "accessible" | "cleanScans" | "view";

export type Tool = {
  id: ToolId;
  slug: string;
  category: CategoryId;
  icon: string; // lucide icon name, see components/ToolIcon
  mode: ToolMode;
  runtime: "browser" | "server";
  accept: string[]; // file extensions without the dot
  multiple: boolean;
  minFiles?: number;
  // Takes other kinds of file only alongside a PDF (Attachments adds them to one).
  needsPdf?: boolean;
  options: OptionDef[];
  // Can be a step in a saved workflow (no interactive canvas, PDF in → PDF out).
  chainable?: boolean;
  isNew?: boolean;
  // The dictionary key of its description, when not tool.<id>.desc (see descKey).
  desc?: string;
  // Uses the server AI (src/lib/ai/cloud.ts).
  ai?: true;
};

const PDF = ["pdf"];
// What can be attached to a PDF (src/lib/pdf/structure.ts attachments).
const ATTACHABLE = ["pdf", "txt", "csv", "xml", "json", "md", "html", "png", "jpg", "jpeg", "gif", "webp", "svg", "docx", "xlsx", "pptx", "odt", "ods", "odp", "zip"];
const IMAGES = ["jpg", "jpeg", "png", "webp", "gif", "bmp", "heic", "heif", "tif", "tiff", "avif", "svg"];

// Languages PaddleOCR's PP-OCRv5 model reads at least about as well as Tesseract
// (Tesseract codes), for high-accuracy OCR. tests/ocr-accuracy.mjs holds each to that.
// Not Greek (no accented letters or final sigma), French (« » œ ï î) or Portuguese (ã).
export const PADDLE_LANGS = ["eng", "deu", "ita", "spa", "nld", "swe", "cat", "ind", "msa", "swa", "chi_sim", "chi_tra", "jpn"];

// Tesseract's languages (tessdata_best, Apache-2.0), one vendored model each
// (scripts/vendor.mjs), downloaded only when picked. Every @tesseract.js-data
// package with an LSTM model; names come from src/lib/ocr-langs.ts.
export const OCR_LANGS = [
  "afr", "amh", "ara", "asm", "aze", "aze_cyrl", "bel", "ben", "bod", "bos", "bre", "bul",
  "cat", "ceb", "ces", "chi_sim", "chi_sim_vert", "chi_tra", "chi_tra_vert", "chr", "cos", "cym", "dan", "deu",
  "div", "dzo", "ell", "eng", "enm", "epo", "est", "eus", "fao", "fas", "fil", "fin",
  "fra", "frk", "frm", "fry", "gla", "gle", "glg", "grc", "guj", "hat", "heb", "hin",
  "hrv", "hun", "hye", "iku", "ind", "isl", "ita", "ita_old", "jav", "jpn", "jpn_vert", "kan",
  "kat", "kat_old", "kaz", "khm", "kir", "kmr", "kor", "kor_vert", "lao", "lat", "lav", "lit",
  "ltz", "mal", "mar", "mkd", "mlt", "mon", "mri", "msa", "mya", "nep", "nld", "nor",
  "oci", "ori", "pan", "pol", "por", "pus", "que", "ron", "rus", "san", "sin", "slk",
  "slv", "snd", "spa", "spa_old", "sqi", "srp", "srp_latn", "sun", "swa", "swe", "syr", "tam",
  "tat", "tel", "tgk", "tha", "tir", "ton", "tur", "uig", "ukr", "urd", "uzb", "uzb_cyrl",
  "vie", "yid", "yor",
];

// Paper sizes beside a page's own; "custom" takes pageWidth × pageHeight in mm
// (src/lib/pdf/impose.ts paperSize).
const SHEETS = ["same", "a4", "letter", "a3", "a5", "legal", "custom"];
const PAPER_MM = (on: Cond): OptionDef[] => [
  { key: "pageWidth", type: "number", min: 10, max: 5080, default: 210, when: on },
  { key: "pageHeight", type: "number", min: 10, max: 5080, default: 297, when: on },
];
// A resolution to read or draw pages at, typed in beside the presets.
const DPI: CustomValue = { min: 72, max: 1200, unit: "dpi", default: "400" };
// A margin for page numbers and headers, in millimetres, beside the presets.
const MARGIN_MM: CustomValue = { min: 0, max: 200, step: 0.5, unit: "mm", default: "10" };

// Compress to a size: the sizes offered, in KB.
const TARGET_KB = ["100", "200", "300", "500", "1000", "custom"];

// PDF to Word, Excel, PowerPoint and Markdown read scanned pages with OCR first (ocr.ts autoOcr).
const AUTO_OCR: OptionDef[] = [
  { key: "ocr", type: "select", choices: ["auto", "off"], default: "auto" },
  { key: "ocrLang", type: "multi", choices: OCR_LANGS, max: MAX_OCR_LANGS, default: "eng", when: { key: "ocr", is: ["auto"] } },
];

const ALL: Tool[] = [
  // ── Organise
  {
    id: "merge", slug: "merge-pdf", category: "organize", icon: "Combine", mode: "files",
    runtime: "browser", accept: PDF, multiple: true, minFiles: 2, chainable: true,
    // mergeDuplex: a blank page after each file with an odd page count (not the last),
    // so every file starts on the front of a sheet when printed double-sided.
    // mergePages: one line of pages per file, in the order shown (an empty line = all of it).
    options: [
      { key: "bookmarks", type: "toggle", default: true }, { key: "mergeDuplex", type: "toggle", default: false },
      { key: "mergeSeparator", type: "toggle", default: false },
      { key: "mergeFirstPages", type: "toggle", default: false },
      { key: "mergePages", type: "text", lines: 4, default: "", placeholder: "1-3\n\n5-9", when: { key: "mergeFirstPages", is: [false] } },
      // mergeContents: a linked contents page first, from the file names or from their bookmarks too.
      { key: "mergeContents", type: "toggle", default: false },
      { key: "mergeContentsFrom", type: "select", choices: ["names", "bookmarks"], default: "names", when: { key: "mergeContents", is: [true] } },
    ],
  },
  {
    id: "split", slug: "split-pdf", category: "organize", icon: "Split", mode: "files",
    runtime: "browser", accept: PDF, multiple: true,
    options: [
      { key: "splitMode", type: "select", choices: ["ranges", "every", "size", "bookmarks", "parts", "counts", "oddeven", "blank", "text", "smart"], default: "ranges" },
      { key: "splitParts", type: "number", min: 2, max: 10000, default: 2, when: { key: "splitMode", is: ["parts"] } },
      { key: "splitCounts", type: "text", default: "2, 3", placeholder: "3, 5, 2", when: { key: "splitMode", is: ["counts"] } },
      { key: "dropBlank", type: "toggle", default: true, when: { key: "splitMode", is: ["blank", "smart"] } },
      { key: "splitText", type: "text", default: "Invoice", placeholder: "Invoice no.", when: { key: "splitMode", is: ["text"] } },
      { key: "splitTextNames", type: "toggle", default: true, when: { key: "splitMode", is: ["text"] } },
      { key: "ranges", type: "text", default: "1-2, 3-4", placeholder: "1-3, 4, 5-8", when: { key: "splitMode", is: ["ranges"] } },
      { key: "every", type: "number", min: 1, max: 100000, default: 1, when: { key: "splitMode", is: ["every"] } },
      { key: "maxSize", type: "number", min: 1, max: 512000, default: 5, when: { key: "splitMode", is: ["size"] } },
      { key: "sizeUnit", type: "select", choices: ["MB", "KB"], default: "MB", when: { key: "splitMode", is: ["size"] } },
      { key: "allowCompression", type: "toggle", default: false, when: { key: "splitMode", is: ["size"] } },
      { key: "bookmarkLevel", type: "number", min: 1, max: 9, default: 1, when: { key: "splitMode", is: ["bookmarks"] } },
      { key: "mergeRanges", type: "toggle", default: false, when: { key: "splitMode", is: ["ranges"] } },
    ],
  },
  {
    id: "extract", slug: "extract-pages", category: "organize", icon: "FileOutput", mode: "pages",
    runtime: "browser", accept: PDF, multiple: false,
    options: [{ key: "separate", type: "toggle", default: false }],
  },
  {
    id: "remove", slug: "remove-pages", category: "organize", icon: "FileMinus", mode: "pages",
    runtime: "browser", accept: PDF, multiple: false, options: [],
  },
  {
    id: "organize", slug: "organize-pdf", category: "organize", icon: "LayoutGrid", mode: "pages",
    runtime: "browser", accept: PDF, multiple: true, options: [],
  },
  // Print and scan helpers (src/lib/pdf/impose.ts).
  {
    id: "nUp", slug: "n-up-pdf", category: "organize", icon: "Grid2x2", mode: "files",
    runtime: "browser", accept: PDF, multiple: true, chainable: true, isNew: true,
    options: [
      // Any number of pages a sheet (src/lib/pdf/impose.ts gridFor).
      { key: "nupPages", type: "select", choices: ["2", "4", "9"], default: "2", custom: { min: 1, max: 1024, default: "6" } },
      { key: "sheetSize", type: "select", choices: SHEETS, default: "same" },
      ...PAPER_MM({ key: "sheetSize", is: ["custom"] }),
      // Order of the pages on a sheet: across then down, down then across, or right to left (Arabic, Persian, Urdu).
      { key: "nupOrder", type: "select", choices: ["rows", "columns", "rtl"], default: "rows" },
      // The sheet's outer margin: automatic (3 % of the short side, thinner past 16 a sheet), none, or millimetres.
      { key: "nupMargin", type: "select", choices: ["auto", "none"], default: "auto", custom: { min: 0, max: 100, step: 0.5, unit: "mm", default: "5" } },
      { key: "nupFrame", type: "toggle", default: false },
    ],
  },
  {
    id: "booklet", slug: "pdf-booklet", category: "organize", icon: "BookOpen", mode: "files",
    runtime: "browser", accept: PDF, multiple: true, chainable: true, isNew: true,
    options: [
      { key: "sheetSize", type: "select", choices: SHEETS, default: "same" },
      ...PAPER_MM({ key: "sheetSize", is: ["custom"] }),
      { key: "binding", type: "select", choices: ["left", "right"], default: "left" },
      // Sheets folded together into each signature; "all" is one signature.
      { key: "signatureSheets", type: "select", choices: ["all", "4", "8"], default: "all", custom: { min: 1, max: 1000, default: "5" } },
      { key: "creepDirection", type: "select", choices: ["off", "inner", "outer"], default: "off" },
      { key: "creepAmount", type: "number", min: 0, max: 20, step: 0.1, default: 0, when: { key: "creepDirection", is: ["inner", "outer"] }, noteKey: "opt.creepAmount.note" },
    ],
  },
  {
    id: "removeBlank", slug: "remove-blank-pages", category: "organize", icon: "Eraser", mode: "files",
    runtime: "browser", accept: PDF, multiple: true, chainable: true, isNew: true,
    options: [
      { key: "blankLevel", type: "select", choices: ["strict", "normal", "lenient", "custom"], default: "normal" },
      // % of the page dark enough to be ink; "normal" is 0.005.
      { key: "blankInk", type: "number", min: 0, max: 100, step: 0.001, default: 0.005, when: { key: "blankLevel", is: ["custom"] } },
      // Off: a mark in the outer 4 % (a page number, a note in the margin) keeps the page.
      { key: "blankEdges", type: "toggle", default: true },
    ],
  },
  {
    // Page 1 of each file, then page 2 of each…; the order of the files counts.
    id: "mix", slug: "alternate-mix-pdf", category: "organize", icon: "Shuffle", mode: "files",
    runtime: "browser", accept: PDF, multiple: true, minFiles: 2, isNew: true,
    // Pages from each file at a time (PDFsam's step), and either file back to front.
    options: [
      { key: "mixStep", type: "number", min: 1, max: 1000, default: 1 },
      { key: "mixStep2", type: "number", min: 1, max: 1000, default: 1 },
      { key: "mixReverse", type: "toggle", default: false },
      { key: "mixReverseFirst", type: "toggle", default: false },
    ],
  },
  {
    id: "scan", slug: "scan-to-pdf", category: "organize", icon: "ScanLine", mode: "scan",
    runtime: "browser", accept: IMAGES, multiple: true,
    options: [
      { key: "filter", type: "select", choices: ["document", "bw", "grayscale", "color"], default: "document" },
      { key: "pageSize", type: "select", choices: ["fit", "a4", "letter", "a3", "a5", "legal", "custom"], default: "a4" },
      ...PAPER_MM({ key: "pageSize", is: ["custom"] }),
      { key: "orientation", type: "select", choices: ["auto", "portrait", "landscape"], default: "auto", when: { key: "pageSize", is: ["a4", "letter", "a3", "a5", "legal"] } },
      { key: "margin", type: "range", min: 0, max: 50, typedMax: 500, default: 0, unit: " mm", when: { key: "pageSize", is: ["a4", "letter", "a3", "a5", "legal", "custom"] } },
      { key: "separate", type: "toggle", default: false },
    ],
  },
  // ── Optimise
  {
    id: "compress", slug: "compress-pdf", category: "optimize", icon: "Shrink", mode: "files",
    runtime: "browser", accept: PDF, multiple: true, chainable: true,
    options: [
      // A size to get under, in KB of 1,024 bytes (src/lib/pdf/targetsize.ts), or "off" for a level.
      { key: "targetKb", type: "select", choices: ["off", ...TARGET_KB], default: "off" },
      { key: "customKb", type: "number", min: 1, max: 10000000, default: 150, when: { key: "targetKb", is: ["custom"] } },
      { key: "allowGray", type: "toggle", default: false, when: { key: "targetKb", is: TARGET_KB } },
      { key: "allowRaster", type: "toggle", default: false, when: { key: "targetKb", is: TARGET_KB } },
      { key: "level", type: "select", choices: ["extreme", "recommended", "light", "custom"], default: "recommended", when: { key: "targetKb", is: ["off"] } },
      // src/lib/pdf/optimize.ts levelSettings.
      { key: "imageDpi", type: "number", min: 36, max: 1200, default: 150, when: { key: "level", is: ["custom"] } },
      { key: "imageQuality", type: "range", min: 10, max: 100, default: 70, unit: "%", when: { key: "level", is: ["custom"] } },
      { key: "compressGray", type: "toggle", default: false, when: { key: "targetKb", is: ["off"] } },
      // Off by default: a compressed file keeps everything but its pixels' weight.
      { key: "stripMeta", type: "toggle", default: false },
      { key: "stripFiles", type: "toggle", default: false },
    ],
  },
  {
    // Photos and signatures at the pixel size and KB range application forms
    // ask for (src/lib/pdf/examkit.ts). The presets are examples.
    id: "examKit", slug: "exam-photo-resizer", category: "optimize", icon: "SquareUser", mode: "files",
    runtime: "browser", accept: IMAGES, multiple: true, isNew: true,
    options: [
      { key: "examPreset", type: "select", choices: ["photo", "signature", "thumb", "declaration", "passport", "custom"], default: "photo" },
      { key: "examWidth", type: "number", min: 1, max: 16384, default: 200, when: { key: "examPreset", is: ["custom"] } },
      { key: "examHeight", type: "number", min: 1, max: 16384, default: 230, when: { key: "examPreset", is: ["custom"] } },
      { key: "examMinKb", type: "number", min: 0, max: 100000, default: 10, when: { key: "examPreset", is: ["custom"] } },
      { key: "examMaxKb", type: "number", min: 1, max: 100000, default: 50, when: { key: "examPreset", is: ["custom"] } },
      { key: "examFit", type: "select", choices: ["crop", "pad"], default: "crop" },
      // Which part a crop keeps (src/lib/pdf/examkit.ts frame).
      { key: "examAnchor", type: "position", default: "middle-center", grid: 9, when: { key: "examFit", is: ["crop"] } },
      { key: "examGray", type: "toggle", default: false },
      // Printed in a white strip under the photo, as some forms ask
      // (src/lib/pdf/examkit.ts band). Empty prints nothing.
      { key: "examName", type: "text", default: "", when: { key: "examPreset", is: ["photo", "passport", "custom"] } },
      { key: "examDate", type: "text", default: "", placeholder: "DD.MM.YYYY", when: { key: "examPreset", is: ["photo", "passport", "custom"] } },
      // Written in the JPEG's JFIF header (src/lib/pdf/examkit.ts withDpi).
      { key: "examDpi", type: "select", choices: ["none", "200", "300"], default: "none", custom: { min: 1, max: 2400, unit: "dpi", default: "600" } },
    ],
  },
  {
    // Linearized for fast web view (src/lib/pdf/structure.ts).
    id: "linearize", slug: "optimize-pdf-for-web", category: "optimize", icon: "Zap", mode: "files",
    runtime: "browser", accept: PDF, multiple: true, chainable: true, isNew: true, options: [],
  },
  {
    // Tagged for screen readers (src/lib/pdf/tag.ts).
    id: "accessible", slug: "accessible-pdf", category: "optimize", icon: "Accessibility", mode: "files",
    runtime: "browser", accept: PDF, multiple: true, chainable: true, isNew: true,
    options: [
      // Blank: the document's own title, else its first heading.
      { key: "accTitle", type: "text", default: "" },
      // A language tag ("en", "hi"); blank: detected from the text.
      { key: "accLang", type: "text", default: "", placeholder: "auto" },
    ],
  },
  {
    // Every colour turned grey (src/lib/pdf/gray.ts).
    id: "grayscale", slug: "grayscale-pdf", category: "optimize", icon: "Contrast", mode: "files",
    runtime: "browser", accept: PDF, multiple: true, chainable: true, isNew: true,
    // Off: only text and drawings turn grey (saves colour ink, keeps photos as they are).
    options: [{ key: "grayImages", type: "toggle", default: true }],
  },
  {
    id: "repair", slug: "repair-pdf", category: "optimize", icon: "Wrench", mode: "files",
    runtime: "browser", accept: PDF, multiple: true, chainable: true, options: [],
  },
  {
    id: "ocr", slug: "ocr-pdf", category: "optimize", icon: "ScanText", mode: "files",
    runtime: "browser", accept: PDF, multiple: true, chainable: true,
    options: [
      { key: "ocrLang", type: "multi", choices: OCR_LANGS, max: MAX_OCR_LANGS, default: "eng" },
      // PaddleOCR (src/lib/pdf/paddle.ts); downloads about 36 MB the first time.
      { key: "ocrEngine", type: "select", choices: ["standard", "accurate"], default: "standard", when: { key: "ocrLang", is: PADDLE_LANGS } },
      { key: "dpi", type: "select", choices: ["150", "200", "300"], default: "200", custom: DPI },
      // Pages with text are read too; words already there aren't added twice (src/lib/pdf/ocr.ts).
      { key: "ocrForce", type: "toggle", default: false },
      // After reading: the words it was unsure of are underlined on the page to fix before saving (src/components/workspace/OcrProof.tsx).
      { key: "ocrProof", type: "toggle", default: true },
    ],
  },
  {
    // Scanned pages straightened, turned upright, trimmed and whitened (src/lib/pdf/cleanscan.ts).
    id: "cleanScans", slug: "clean-up-scans", category: "optimize", icon: "BrushCleaning", mode: "files",
    runtime: "browser", accept: PDF, multiple: true, chainable: true, isNew: true,
    options: [
      { key: "cleanStraighten", type: "toggle", default: true },
      { key: "cleanUpright", type: "toggle", default: true },
      { key: "cleanBorders", type: "toggle", default: true },
      { key: "cleanMarks", type: "toggle", default: true },
      { key: "cleanWhiten", type: "toggle", default: true },
      { key: "cleanColor", type: "select", choices: ["keep", "gray", "bw"], default: "keep" },
      { key: "dpi", type: "select", choices: ["150", "200", "300"], default: "200" },
      { key: "cleanOcr", type: "toggle", default: true },
      { key: "ocrLang", type: "multi", choices: OCR_LANGS, max: MAX_OCR_LANGS, default: "eng", when: { key: "cleanOcr", is: [true] } },
    ],
  },
  // ── Convert to PDF
  {
    id: "jpgToPdf", slug: "jpg-to-pdf", category: "convertTo", icon: "ImagePlus", mode: "files",
    runtime: "browser", accept: IMAGES, multiple: true,
    options: [
      { key: "pageSize", type: "select", choices: ["fit", "a4", "a3", "a5", "letter", "legal", "custom"], default: "a4" },
      // Millimetres (src/lib/pdf/convert.ts imagesToPdf).
      { key: "pageWidth", type: "number", min: 10, max: 5000, default: 210, when: { key: "pageSize", is: ["custom"] } },
      { key: "pageHeight", type: "number", min: 10, max: 5000, default: 297, when: { key: "pageSize", is: ["custom"] } },
      { key: "orientation", type: "select", choices: ["auto", "portrait", "landscape"], default: "auto", when: { key: "pageSize", is: ["a4", "a3", "a5", "letter", "legal"] } },
      { key: "margin", type: "range", min: 0, max: 50, typedMax: 500, default: 7, unit: " mm", when: { key: "pageSize", is: ["a4", "a3", "a5", "letter", "legal", "custom"] } },
      // How each picture sits in the page (src/lib/pdf/convert.ts imagesToPdf `fit`).
      { key: "imageFit", type: "select", choices: ["contain", "cover", "stretch"], default: "contain", when: { key: "pageSize", is: ["a4", "a3", "a5", "letter", "legal", "custom"] } },
      // A grid of pictures on each page, like an ID card's two sides (src/lib/pdf/convert.ts cellsFor).
      { key: "perPage", type: "select", choices: ["1", "2", "4", "6", "9"], default: "1", when: { key: "pageSize", is: ["a4", "a3", "a5", "letter", "legal", "custom"] } },
      { key: "separate", type: "toggle", default: false },
    ],
  },
  {
    id: "wordToPdf", slug: "word-to-pdf", category: "convertTo", icon: "FileType", mode: "files",
    runtime: "server", accept: ["docx", "doc", "odt", "rtf"], multiple: true, options: [],
  },
  {
    id: "pptToPdf", slug: "powerpoint-to-pdf", category: "convertTo", icon: "Presentation", mode: "files",
    runtime: "server", accept: ["pptx", "ppt", "odp"], multiple: true, options: [],
  },
  {
    id: "excelToPdf", slug: "excel-to-pdf", category: "convertTo", icon: "Sheet", mode: "files",
    runtime: "server", accept: ["xlsx", "xls", "ods", "csv"], multiple: true,
    options: [{ key: "orientation", type: "select", choices: ["auto", "portrait", "landscape"], default: "auto" }],
  },
  {
    id: "htmlToPdf", slug: "html-to-pdf", category: "convertTo", icon: "Globe", mode: "url",
    runtime: "server", accept: ["html", "htm"], multiple: false,
    options: [
      { key: "pageSize", type: "select", choices: ["a4", "letter", "single"], default: "a4" },
      { key: "orientation", type: "select", choices: ["portrait", "landscape"], default: "portrait", when: { key: "pageSize", is: ["a4", "letter"] } },
      { key: "screenWidth", type: "select", choices: ["1440", "1024", "390"], default: "1440" },
      { key: "hideOverlays", type: "toggle", default: true },
    ],
  },
  // ── Convert from PDF
  {
    id: "pdfToJpg", slug: "pdf-to-jpg", category: "convertFrom", icon: "Images", mode: "files",
    runtime: "browser", accept: PDF, multiple: true,
    options: [
      { key: "jpgMode", type: "select", choices: ["pages", "images", "figures"], default: "pages" },
      { key: "format", type: "select", choices: ["jpg", "png", "webp", "avif", "tiff", "bmp", "gif"], default: "jpg", when: { key: "jpgMode", is: ["pages", "figures"] } },
      // Figures: each chart, diagram and photo cropped out at this sharpness, named from its caption (convert.ts extractFigures).
      { key: "figDpi", type: "select", choices: ["150", "300", "600"], default: "300", when: { key: "jpgMode", is: ["figures"] } },
      { key: "figVector", type: "toggle", default: true, when: { key: "jpgMode", is: ["figures"] } },
      { key: "figMin", type: "number", min: 10, max: 400, step: 5, default: 50, when: { key: "jpgMode", is: ["figures"] } },
      { key: "dpi", type: "select", choices: ["72", "150", "300", "custom", "width"], default: "150", when: { key: "jpgMode", is: ["pages"] } },
      // Past what the device can draw, the page is drawn at the most that fits and says so (src/lib/pdf/convert.ts).
      { key: "customDpi", type: "number", min: 10, max: 2400, step: 1, default: 200, when: { key: "dpi", is: ["custom"] } },
      { key: "pxWidth", type: "number", min: 16, max: 20000, step: 1, default: 1600, when: { key: "dpi", is: ["width"] } },
      { key: "imageQuality", type: "range", min: 10, max: 100, default: 92, unit: "%", when: { key: "format", is: ["jpg", "webp", "avif"] } },
      { key: "pageRange", type: "text", default: "", placeholder: "all", when: { key: "jpgMode", is: ["pages", "figures"] } },
      { key: "transparent", type: "toggle", default: false, when: { key: "format", is: ["png", "webp", "avif", "tiff", "gif"] } },
      { key: "grayPages", type: "toggle", default: false, when: { key: "jpgMode", is: ["pages"] } },
      // Pixels a side (by area); 0 keeps every picture (src/lib/pdf/convert.ts extractImages).
      { key: "imageMin", type: "number", min: 0, max: 10000, default: 64, when: { key: "jpgMode", is: ["images"] } },
    ],
  },
  {
    id: "pdfToWord", slug: "pdf-to-word", category: "convertFrom", icon: "FileText", mode: "files",
    runtime: "browser", accept: PDF, multiple: true,
    options: [{ key: "wordMode", type: "select", choices: ["editable", "exact"], default: "editable" }, { key: "pictureQuality", type: "select", choices: ["standard", "high"], default: "standard" }, { key: "wordRerender", type: "toggle", default: false, when: { key: "wordMode", is: ["editable"] } }, ...AUTO_OCR],
  },
  {
    id: "pdfToPpt", slug: "pdf-to-powerpoint", category: "convertFrom", icon: "MonitorPlay", mode: "files",
    runtime: "browser", accept: PDF, multiple: true,
    options: [{ key: "pptText", type: "toggle", default: true }, { key: "pictureQuality", type: "select", choices: ["standard", "high"], default: "standard" }, ...AUTO_OCR],
  },
  {
    id: "pdfToExcel", slug: "pdf-to-excel", category: "convertFrom", icon: "Table", mode: "files",
    runtime: "browser", accept: PDF, multiple: true,
    options: [
      // Layout: everything on the page, where it is. Tables: only the tables, joined across pages, as data (sheets.ts).
      // Statement: the transactions as one list, dates as dates, and a summary proving opening + in − out = closing.
      { key: "excelMode", type: "select", choices: ["layout", "tables", "statement"], default: "layout" },
      { key: "sheetPer", type: "select", choices: ["page", "document"], default: "page", when: { key: "excelMode", is: ["layout"] } },
      // Several statements: one workbook, every transaction by date, each closing balance checked against the next opening one.
      { key: "oneBook", type: "toggle", default: true, when: { key: "excelMode", is: ["statement"] } },
      // "swiggy, zomato = Food", one rule per line: the first one whose words are in the narration names the category.
      { key: "payeeRules", type: "text", lines: 3, default: "", placeholder: "swiggy, zomato = Food\nrent = Housing", when: { key: "excelMode", is: ["statement"] } },
      { key: "excelFormat", type: "select", choices: ["xlsx", "csv"], default: "xlsx" },
      // Rows that say they're totals must add up; a statement's balance must follow from its money in and out.
      { key: "totalsCheck", type: "toggle", default: true },
      ...AUTO_OCR,
    ],
  },
  {
    id: "pdfToPdfa", slug: "pdf-to-pdfa", category: "convertFrom", icon: "Archive", mode: "files",
    runtime: "browser", accept: PDF, multiple: true, chainable: true,
    options: [
      { key: "pdfaLevel", type: "select", choices: ["1b", "1a", "2b", "2u", "2a", "3b", "3u", "3a"], default: "2b" },
      // pdfaRaster isn't an option: the workspace sets it once it knows whether some page must become an image.
      // Workflow steps never set it, and show both.
      { key: "pdfaDpi", type: "select", choices: ["150", "200", "300"], default: "200", custom: DPI, when: { key: "pdfaRaster", is: [true], unset: true } },
      { key: "keepText", type: "toggle", default: true, when: { key: "pdfaRaster", is: [true], unset: true } },
    ],
  },
  {
    id: "pdfToMarkdown", slug: "pdf-to-markdown", category: "convertFrom", icon: "Hash", mode: "files",
    runtime: "browser", accept: PDF, multiple: true, isNew: true,
    options: [{ key: "pageBreaks", type: "toggle", default: false }, ...AUTO_OCR],
  },
  {
    // src/lib/ai/summarize.ts: the server AI writes the key points.
    id: "summarize", slug: "summarize-pdf", category: "convertFrom", icon: "TextQuote", mode: "files",
    runtime: "browser", accept: PDF, multiple: true, isNew: true, ai: true,
    options: [
      { key: "summaryLength", type: "select", choices: ["short", "medium", "long"], default: "medium" },
      { key: "summaryLang", type: "select", choices: ["same", ...LOCALE_CODES], default: "same" },
      // src/lib/ai/scrub.ts: emails, numbers, IDs swapped for placeholders before sending.
      { key: "scrub", type: "toggle", default: true },
    ],
  },
  {
    // src/lib/ai/chat.ts: the server AI answers from the PDF's own text, citing pages.
    id: "chat", slug: "chat-with-pdf", category: "convertFrom", icon: "MessagesSquare", mode: "chat",
    runtime: "browser", accept: PDF, multiple: false, isNew: true, ai: true,
    // Scanned pages are read like the PDF conversions read them.
    options: [{ key: "scrub", type: "toggle", default: true }, ...AUTO_OCR],
  },
  {
    // src/lib/ai/speak.ts: the browser's own voices, in reading order.
    id: "listen", slug: "read-pdf-aloud", category: "convertFrom", icon: "AudioLines", mode: "listen",
    runtime: "browser", accept: PDF, multiple: false, isNew: true, options: [],
  },
  {
    // src/lib/ai/translate.ts: the server AI translates block by block.
    id: "translate", slug: "translate-pdf", category: "convertFrom", icon: "Languages", mode: "files",
    runtime: "browser", accept: PDF, multiple: true, isNew: true, ai: true,
    options: [
      { key: "translateLang", type: "select", choices: [...LOCALE_CODES], default: "es" },
      { key: "translateFormat", type: "select", choices: ["pdf", "md"], default: "pdf" },
      { key: "scrub", type: "toggle", default: true },
    ],
  },
  // ── Edit
  {
    // src/components/workspace/ViewerView.tsx: pages first, controls out of the way.
    id: "view", slug: "pdf-viewer", category: "edit", icon: "BookOpenText", mode: "view",
    runtime: "browser", accept: PDF, multiple: false, isNew: true, options: [],
  },
  {
    id: "rotate", slug: "rotate-pdf", category: "edit", icon: "RotateCw", mode: "pages",
    runtime: "browser", accept: PDF, multiple: true, chainable: true,
    // 0 leaves the turning to the per-page arrows.
    options: [{ key: "angle", type: "select", choices: ["0", "90", "180", "270"], default: "90" }],
  },
  {
    id: "pageNumbers", slug: "add-page-numbers", category: "edit", icon: "ListOrdered", mode: "files",
    runtime: "browser", accept: PDF, multiple: true, chainable: true,
    options: [
      { key: "position", type: "position", grid: 6, default: "bottom-center" },
      // A number that would sit on content moves to the least-inked margin place of its page.
      { key: "freeMargin", type: "toggle", default: true },
      { key: "numberFormat", type: "select", choices: ["n", "pageN", "nOfTotal", "pageNOfTotal", "custom", "bates"], default: "n" },
      // {page} and {pages}; {filename} and {date} work too.
      { key: "template", type: "text", default: "{page} / {pages}", when: { key: "numberFormat", is: ["custom"] } },
      { key: "batesPrefix", type: "text", default: "", placeholder: "ABC", when: { key: "numberFormat", is: ["bates"] } },
      { key: "batesDigits", type: "number", min: 1, max: 20, default: 6, when: { key: "numberFormat", is: ["bates"] } },
      { key: "numberStyle", type: "select", choices: ["1", "i", "I", "a", "A"], default: "1", when: { key: "numberFormat", is: ["n", "pageN", "nOfTotal", "pageNOfTotal", "custom"] } },
      { key: "startAt", type: "number", min: 0, max: 1e12, default: 1 },
      { key: "pageRange", type: "text", default: "", placeholder: "all" },
      { key: "skipFirstPages", type: "number", min: 0, max: 1e7, default: 0 },
      { key: "skipLastPages", type: "number", min: 0, max: 1e7, default: 0 },
      // Several files numbered as one set, in the order given (run.ts), and a
      // table of each file's first and last number as one more PDF.
      // Bates numbers run on from file to file, as a set's do (on unless turned off); other numbers start again in each file.
      { key: "continueNumbers", type: "toggle", default: true, when: { key: "numberFormat", is: ["bates"] } },
      { key: "exhibitIndex", type: "toggle", default: false, when: { key: "continueNumbers", is: [true] } },
      // "document": the body font and size of the file's own text.
      { key: "font", type: "select", choices: ["document", "helvetica", "arimo", "tinos", "cousine", "noto", "custom"], default: "document" },
      { key: "fontFile", type: "font", when: { key: "font", is: ["custom"] } },
      { key: "fontSize", type: "range", min: 6, max: 36, typedMin: 1, typedMax: 400, default: 11, unit: "pt", when: { key: "font", is: ["helvetica", "arimo", "tinos", "cousine", "noto", "custom"] } },
      { key: "color", type: "color", default: "#1f2937" },
      { key: "margin", type: "select", choices: ["small", "normal", "large"], default: "normal", custom: MARGIN_MM },
      { key: "facing", type: "toggle", default: false },
    ],
  },
  {
    id: "watermark", slug: "add-watermark", category: "edit", icon: "Stamp", mode: "files",
    runtime: "browser", accept: PDF, multiple: true, chainable: true,
    options: [
      { key: "markType", type: "select", choices: ["text", "image"], default: "text" },
      // {filename} and {date} are filled in per file.
      { key: "markText", type: "text", default: "CONFIDENTIAL", when: { key: "markType", is: ["text"] } },
      // One copy per name, a line each; zipped. {name} in the text, else the name follows it.
      { key: "recipients", type: "text", lines: 3, default: "", placeholder: "Priya\nSam", when: { key: "markType", is: ["text"] } },
      { key: "font", type: "select", choices: ["helvetica", "arimo", "tinos", "cousine", "noto", "custom"], default: "helvetica", when: { key: "markType", is: ["text"] } },
      { key: "fontFile", type: "font", when: { key: "font", is: ["custom"] } },
      { key: "markImage", type: "image", when: { key: "markType", is: ["image"] } },
      { key: "fontSize", type: "range", min: 8, max: 160, typedMin: 1, typedMax: 2000, default: 56, unit: "pt", when: { key: "markType", is: ["text"] } },
      { key: "color", type: "color", default: "#d33f6a", when: { key: "markType", is: ["text"] } },
      { key: "markBox", type: "toggle", default: false, when: { key: "markType", is: ["text"] } },
      { key: "imageScale", type: "range", min: 5, max: 100, typedMin: 1, default: 40, unit: "%", when: { key: "markType", is: ["image"] } },
      { key: "position", type: "position", grid: 9, default: "middle-center" },
      { key: "mosaic", type: "toggle", default: false },
      // How far a mark at an edge or corner sits from it (24 pt before this option).
      { key: "markInset", type: "range", min: 0, max: 50, step: 0.5, typedMax: 500, default: 8.5, unit: "mm", when: { key: "mosaic", is: [false] } },
      { key: "tileSpacing", type: "range", min: 60, max: 300, step: 10, typedMin: 10, typedMax: 2000, default: 100, unit: "%", when: { key: "mosaic", is: [true] } },
      { key: "opacity", type: "range", min: 5, max: 100, typedMin: 1, default: 30, unit: "%" },
      { key: "rotation", type: "range", min: -180, max: 180, default: 45, unit: "°" },
      { key: "layer", type: "select", choices: ["over", "under"], default: "over" },
      { key: "pageRange", type: "text", default: "", placeholder: "all" },
    ],
  },
  {
    // Several files: the box drawn on the first applies to every one.
    id: "crop", slug: "crop-pdf", category: "edit", icon: "Crop", mode: "editor",
    runtime: "browser", accept: PDF, multiple: true,
    options: [{ key: "cropScope", type: "select", choices: ["all", "current"], default: "all" }],
  },
  {
    id: "edit", slug: "edit-pdf", category: "edit", icon: "PenLine", mode: "editor",
    runtime: "browser", accept: PDF, multiple: false, options: [],
  },
  {
    id: "forms", slug: "pdf-forms", category: "edit", icon: "TextCursorInput", mode: "editor",
    runtime: "browser", accept: PDF, multiple: false,
    options: [{ key: "flatten", type: "toggle", default: false }],
  },
  {
    id: "headerFooter", slug: "add-header-footer", category: "edit", icon: "PanelTop", mode: "files",
    runtime: "browser", accept: PDF, multiple: true, chainable: true, isNew: true,
    options: [
      // {page}, {pages}, {filename} and {date} are filled in.
      { key: "hfHeader", type: "text", default: "" },
      { key: "hfFooter", type: "text", default: "{page} / {pages}" },
      { key: "hfAlign", type: "select", choices: ["center", "left", "right"], default: "center" },
      { key: "pageRange", type: "text", default: "", placeholder: "all" },
      { key: "hfSkipFirst", type: "number", min: 0, max: 1e7, default: 0 },
      // What {page} counts from and how it is written (the Page numbers strings).
      { key: "startAt", type: "number", min: 0, max: 1e12, default: 1 },
      { key: "numberStyle", type: "select", choices: ["1", "i", "I", "a", "A"], default: "1" },
      { key: "font", type: "select", choices: ["helvetica", "arimo", "tinos", "cousine", "noto", "custom"], default: "helvetica" },
      { key: "fontFile", type: "font", when: { key: "font", is: ["custom"] } },
      { key: "fontSize", type: "range", min: 6, max: 36, typedMin: 1, typedMax: 400, default: 10, unit: "pt" },
      { key: "color", type: "color", default: "#1f2937" },
      { key: "margin", type: "select", choices: ["small", "normal", "large"], default: "normal", custom: MARGIN_MM },
    ],
  },
  {
    id: "resize", slug: "resize-pdf", category: "edit", icon: "Scaling", mode: "files",
    runtime: "browser", accept: PDF, multiple: true, chainable: true, isNew: true,
    options: [
      { key: "pageSize", type: "select", choices: ["a4", "letter", "a3", "a5", "legal", "custom"], default: "a4" },
      ...PAPER_MM({ key: "pageSize", is: ["custom"] }),
      // Auto: each page keeps the way it faces (landscape pages on landscape paper).
      { key: "orientation", type: "select", choices: ["auto", "portrait", "landscape"], default: "auto", when: { key: "pageSize", is: ["a4", "letter", "a3", "a5", "legal"] } },
      { key: "margin", type: "range", min: 0, max: 50, typedMax: 200, default: 0, unit: " mm" },
      // Small pages stay their size on bigger paper, centred, instead of being blown up.
      { key: "resizeNoUp", type: "toggle", default: false },
    ],
  },
  // Document structure (src/lib/pdf/structure.ts).
  {
    id: "metadata", slug: "edit-pdf-metadata", category: "edit", icon: "Tags", mode: "files",
    runtime: "browser", accept: PDF, multiple: true, chainable: true, isNew: true,
    options: [
      { key: "metaMode", type: "select", choices: ["edit", "clear"], default: "edit" },
      // Blank keeps what the file has.
      { key: "metaTitle", type: "text", default: "", when: { key: "metaMode", is: ["edit"] } },
      { key: "metaAuthor", type: "text", default: "", when: { key: "metaMode", is: ["edit"] } },
      { key: "metaSubject", type: "text", default: "", when: { key: "metaMode", is: ["edit"] } },
      { key: "metaKeywords", type: "text", default: "", when: { key: "metaMode", is: ["edit"] } },
      { key: "metaCreator", type: "text", default: "", when: { key: "metaMode", is: ["edit"] } },
      { key: "metaProducer", type: "text", default: "", when: { key: "metaMode", is: ["edit"] } },
      { key: "metaCreated", type: "text", default: "", placeholder: "2024-05-31 14:30", when: { key: "metaMode", is: ["edit"] } },
      { key: "metaLang", type: "text", default: "", placeholder: "en-GB", when: { key: "metaMode", is: ["edit"] } },
    ],
  },
  {
    id: "bookmarks", slug: "pdf-bookmarks", category: "edit", icon: "Bookmark", mode: "files",
    runtime: "browser", accept: PDF, multiple: true, chainable: true, isNew: true,
    options: [
      { key: "bookmarkMode", type: "select", choices: ["auto", "remove", "list"], default: "auto" },
      { key: "bookmarkDepth", type: "number", min: 1, max: 6, default: 2, when: { key: "bookmarkMode", is: ["auto"] } },
      // "Title page" per line; two spaces in puts a bookmark under the one above (structure.ts parseOutline).
      { key: "bookmarkList", type: "text", lines: 8, default: "Introduction 1\n  Background 1\nResults 2", when: { key: "bookmarkMode", is: ["list"] } },
    ],
  },
  {
    id: "flatten", slug: "flatten-pdf", category: "edit", icon: "Layers", mode: "files",
    runtime: "browser", accept: PDF, multiple: true, chainable: true, isNew: true,
    options: [{ key: "flattenWhat", type: "select", choices: ["all", "forms"], default: "all" }],
  },
  {
    // Add: the first PDF gets the other files. Extract and remove: each PDF.
    id: "attachments", slug: "pdf-attachments", category: "edit", icon: "Paperclip", mode: "files",
    runtime: "browser", accept: ATTACHABLE, multiple: true, isNew: true, needsPdf: true,
    options: [{ key: "attachMode", type: "select", choices: ["extract", "add", "remove"], default: "extract" }],
  },
  // ── Security
  {
    id: "sanitize", slug: "sanitize-pdf", category: "security", icon: "ShieldX", mode: "files",
    runtime: "browser", accept: PDF, multiple: true, chainable: true, isNew: true,
    options: [
      { key: "sanScripts", type: "toggle", default: true },
      { key: "sanFiles", type: "toggle", default: true },
      { key: "sanLinks", type: "toggle", default: true },
      { key: "sanMetadata", type: "toggle", default: true },
      { key: "sanForms", type: "toggle", default: false },
    ],
  },
  {
    id: "unlock", slug: "unlock-pdf", category: "security", icon: "LockOpen", mode: "files",
    runtime: "browser", accept: PDF, multiple: true,
    options: [{ key: "password", type: "password", default: "" }],
  },
  {
    id: "protect", slug: "protect-pdf", category: "security", icon: "Lock", mode: "files",
    runtime: "browser", accept: PDF, multiple: true, chainable: true,
    options: [
      // Off: anyone can open the file, and the permissions below still apply.
      { key: "openPassword", type: "toggle", default: true },
      { key: "password", type: "password", default: "", strength: true, confirm: "confirmPassword", when: { key: "openPassword", is: [true] } },
      { key: "confirmPassword", type: "password", default: "", when: { key: "openPassword", is: [true] } },
      { key: "allowPrint", type: "toggle", default: true },
      { key: "allowPrintHigh", type: "toggle", default: true, when: { key: "allowPrint", is: [true] } },
      { key: "allowCopy", type: "toggle", default: true },
      { key: "allowModify", type: "toggle", default: false },
      { key: "allowAnnotate", type: "toggle", default: false },
      { key: "allowForms", type: "toggle", default: false },
      { key: "allowAssemble", type: "toggle", default: false },
      { key: "ownerPassword", type: "password", default: "" },
      { key: "encryption", type: "select", choices: ["aes256", "aes128"], default: "aes256" },
    ],
  },
  {
    id: "sign", slug: "sign-pdf", category: "security", icon: "Signature", mode: "editor",
    runtime: "browser", accept: PDF, multiple: false, options: [],
  },
  {
    id: "verify", slug: "verify-pdf-signature", category: "security", icon: "ShieldCheck", mode: "check",
    runtime: "browser", accept: PDF, multiple: false, options: [], isNew: true,
  },
  {
    // Several files: searches and presets run on every one (src/lib/pdf/security.ts redactSearches).
    id: "redact", slug: "redact-pdf", category: "security", icon: "SquareSlash", mode: "editor",
    runtime: "browser", accept: PDF, multiple: true,
    options: [
      { key: "redactDpi", type: "select", choices: ["150", "200", "300"], default: "200", custom: DPI },
      // How the boxes look; what is under them goes either way (src/lib/pdf/security.ts decorate).
      { key: "redactFill", type: "color", default: "#000000" },
      { key: "redactLabel", type: "text", default: "" },
      // Found text becomes Person A, Email 1, XXXX1234 (the same text, the same placeholder) with a private key file (src/lib/pdf/security.ts makePseudonymizer).
      { key: "redactPseudo", type: "toggle", default: false },
      // Scanned pages are read with OCR before searching (src/lib/pdf/security.ts searchable).
      { key: "ocrLang", type: "multi", choices: OCR_LANGS, max: MAX_OCR_LANGS, default: "eng" },
    ],
  },
  {
    id: "compare", slug: "compare-pdf", category: "security", icon: "GitCompare", mode: "compare",
    runtime: "browser", accept: PDF, multiple: true, minFiles: 2, options: [],
  },
];

// Without a server, Office files go through LibreOffice in the browser
// (src/lib/office/libreoffice.ts), which writes a real PDF and reads every
// format; Standard lays them out in the browser and draws the PDF there
// (src/lib/office/topdf.ts). Automatic uses LibreOffice where the device can
// take it (src/lib/office/route.ts). HTML files always print.
const FIDELITY: OptionDef = { key: "fidelity", type: "select", choices: ["auto", "standard", "high"], default: "auto" };
export const LIGHT_OFFICE = ["docx", "pptx", "xlsx", "csv"];
// LibreOffice's export options (src/lib/office/export.ts). Automatic may still
// print, which leaves them out.
const LO: Cond = { key: "fidelity", is: ["auto", "high"] };
const EXPORT: OptionDef[] = [
  { key: "officeRange", type: "text", default: "", placeholder: "1-3, 5", when: LO },
  { key: "officeImages", type: "select", choices: ["high", "medium", "low", "lossless"], default: "high", when: LO },
  { key: "officePdfa", type: "select", choices: ["off", "1b", "2b", "3b"], default: "off", when: LO },
  { key: "officeBookmarks", type: "toggle", default: true, when: LO },
  { key: "officeTagged", type: "toggle", default: false, when: LO },
];
const IN_BROWSER: Partial<Record<ToolId, Partial<Tool>>> = {
  wordToPdf: { accept: ["docx", "doc", "odt", "rtf"], options: [FIDELITY, ...EXPORT] },
  pptToPdf: {
    accept: ["pptx", "ppt", "odp"],
    options: [
      FIDELITY,
      { key: "slideNotes", type: "select", choices: ["slides", "both", "notes"], default: "slides", when: LO },
      { key: "hiddenSlides", type: "toggle", default: false, when: LO },
      ...EXPORT,
    ],
  },
  excelToPdf: {
    accept: ["xlsx", "xls", "ods", "csv"],
    // LibreOffice follows each sheet's own page setup, so orientation is for standard only.
    options: [
      FIDELITY,
      { key: "orientation", type: "select", choices: ["auto", "portrait", "landscape"], default: "auto", when: { key: "fidelity", is: ["standard"] } },
      { key: "sheetFit", type: "select", choices: ["file", "width", "page"], default: "file", when: LO },
      { key: "sheetPick", type: "text", default: "", placeholder: "1, 3", when: LO },
      ...EXPORT,
    ],
  },
  // An HTML file, a zipped page or pasted HTML; a URL would need a server.
  htmlToPdf: {
    mode: "files",
    desc: "tool.htmlToPdf.descStatic",
    accept: ["html", "htm", "zip"],
    options: [
      { key: "pageSize", type: "select", choices: ["a4", "letter", "a3", "a5", "legal", "custom"], default: "a4" },
      ...PAPER_MM({ key: "pageSize", is: ["custom"] }),
      { key: "orientation", type: "select", choices: ["portrait", "landscape"], default: "portrait", when: { key: "pageSize", is: ["a4", "letter", "a3", "a5", "legal"] } },
      { key: "margin", type: "select", choices: ["none", "small", "large"], default: "small", custom: { min: 0, max: 200, step: 0.5, unit: "mm", default: "8" } },
      // The width the page is laid out at, in CSS pixels.
      { key: "screenWidth", type: "select", choices: ["page", "1440", "1024", "390"], default: "page", custom: { min: 200, max: 10000, unit: "px", default: "800" } },
    ],
  },
};

// The server build converts Office files on our server, and offers the static
// build's in-browser conversion beside it: "In your browser" sends nothing.
// Its options show only when it's chosen; the server's own show only otherwise.
const WHERE: OptionDef = { key: "officeWhere", type: "select", choices: ["server", "browser"], default: "server" };
const ON_SERVER: Cond = { key: "officeWhere", is: ["server"] };
const orBrowser = (t: Tool): Tool => ({
  ...t,
  options: [
    WHERE,
    ...t.options.map((o) => ({ ...o, when: o.when ?? ON_SERVER })),
    ...(IN_BROWSER[t.id]?.options ?? []).map((o) => (o.when ? o : { ...o, when: { key: "officeWhere", is: ["browser"] } })),
  ],
});

export const TOOLS: Tool[] = STATIC
  ? ALL.map((t) => (t.runtime === "server" ? { ...t, ...IN_BROWSER[t.id], runtime: "browser" } : t))
  : ALL.map((t) => (t.id === "wordToPdf" || t.id === "pptToPdf" || t.id === "excelToPdf" ? orBrowser(t) : t));

// A build can describe a tool differently (the static HTML to PDF takes no URL).
export const descKey = (tool: Tool) => tool.desc ?? `tool.${tool.id}.desc`;

export const toolBySlug = (slug: string) => TOOLS.find((t) => t.slug === slug);
export const toolById = (id: ToolId) => TOOLS.find((t) => t.id === id)!;

export function defaultOptions(tool: Tool): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const o of tool.options) if ("default" in o) out[o.key] = o.default;
  return out;
}

// With `defs`, an option shown only for another option's value is also hidden
// while that other option is (PDF to JPG's custom dpi, under the hidden dpi).
export function optionVisible(o: OptionDef, values: Record<string, unknown>, defs?: OptionDef[]): boolean {
  if (!o.when) return true;
  const v = values[o.when.key];
  if (!((v === undefined && !!o.when.unset) || o.when.is.includes(v as string | boolean))) return false;
  const parent = defs?.find((d) => d.key === o.when!.key);
  return !parent || parent === o || optionVisible(parent, values, defs);
}

// Per task, for tools that run on the server. Tools that run on the device
// have no cap: past the device's memory budget (src/lib/budget.ts) the
// workspace only warns.
export const LIMITS = { files: 100, mb: 200 };

// How much each tool is used, most first: the order tools are shown in,
// within the top cards and within each family. Tools not listed follow.
export const RANK: ToolId[] = [
  "compress", "merge", "edit", "sign", "pdfToWord", "split", "jpgToPdf", "chat",
  "protect", "pdfToJpg", "rotate", "organize", "wordToPdf", "unlock", "summarize", "ocr",
  "pdfToExcel", "watermark", "pageNumbers", "extract", "remove", "redact", "translate", "excelToPdf",
  "pptToPdf", "pdfToPpt", "crop", "forms", "examKit", "scan", "compare", "listen", "htmlToPdf",
  "resize", "flatten", "metadata", "headerFooter", "removeBlank", "grayscale", "repair", "cleanScans",
  "pdfToPdfa", "pdfToMarkdown", "bookmarks", "attachments", "nUp", "booklet", "mix", "linearize",
  "accessible", "sanitize", "verify",
];
const rankOf = (id: ToolId) => {
  const i = RANK.indexOf(id);
  return i < 0 ? RANK.length : i;
};
export const byRank = <T extends { id: ToolId }>(list: T[]) => [...list].sort((a, b) => rankOf(a.id) - rankOf(b.id));

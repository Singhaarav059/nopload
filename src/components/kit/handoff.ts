// A file dropped on "Drop anything" travels to the tool the user picks, so it
// opens already loaded. It lives in memory only and expires after a short while.
type Handoff = { files: File[]; text?: string; at: number };
let pending: Handoff | null = null;

export function setHandoff(files: File[], text?: string) { pending = { files, text, at: Date.now() }; }
// Read without clearing, so React's double render in development sees it too.
export function peekHandoff(): Handoff | null { return pending && Date.now() - pending.at < 60_000 ? pending : null; }
export function clearHandoff() { pending = null; }

// Whether a file fits an <input accept> list (".pdf,image/*,…"); no list takes anything.
export function accepts(accept: string | undefined, f: File) {
  if (!accept) return true;
  const name = f.name.toLowerCase(), type = f.type.toLowerCase();
  return accept.split(",").map((a) => a.trim().toLowerCase()).some((a) => (a.startsWith(".") ? name.endsWith(a) : a.endsWith("/*") ? type.startsWith(a.slice(0, -1)) : type === a));
}

// What a dropped file is, and the tools that make sense for it, best first.
// PDF tools on the main site are listed by slug too; the kit filters out any slug it doesn't know.
export type Kind = "pdf" | "image" | "svg" | "heic" | "audio" | "video" | "csv" | "json" | "xml" | "yaml" | "markdown" | "text" | "excel" | "word" | "powerpoint" | "zip" | "font" | "other";

export function kindOf(f: File): Kind {
  const n = f.name.toLowerCase(), ext = n.split(".").pop() ?? "", t = f.type;
  if (t === "application/pdf" || ext === "pdf") return "pdf";
  if (ext === "svg" || t === "image/svg+xml") return "svg";
  if (/^(heic|heif)$/.test(ext)) return "heic";
  if (t.startsWith("image/") || /^(jpe?g|png|webp|gif|bmp|avif|tiff?|ico|jfif)$/.test(ext)) return "image";
  if (t.startsWith("audio/") || /^(mp3|wav|m4a|aac|ogg|oga|opus|flac)$/.test(ext)) return "audio";
  if (t.startsWith("video/") || /^(mp4|webm|mov|m4v|mkv|avi)$/.test(ext)) return "video";
  if (/^(csv|tsv)$/.test(ext)) return "csv";
  if (ext === "json" || t === "application/json") return "json";
  if (ext === "xml") return "xml";
  if (/^ya?ml$/.test(ext)) return "yaml";
  if (/^(md|markdown|mdx)$/.test(ext)) return "markdown";
  if (/^(xlsx|xls|ods)$/.test(ext)) return "excel";
  if (/^(docx|doc|odt|rtf)$/.test(ext)) return "word";
  if (/^(pptx|ppt|odp)$/.test(ext)) return "powerpoint";
  if (/^(zip|jar|apk|epub)$/.test(ext)) return "zip";
  if (/^(ttf|otf|woff2?)$/.test(ext)) return "font";
  if (t.startsWith("text/") || /^(txt|log|ini|conf|env|html?|css|js|ts|tsx|jsx|py|rb|go|rs|java|c|h|cpp|sh|sql)$/.test(ext)) return "text";
  return "other";
}

const ANY = ["file-inspector", "file-checksum", "encrypt-file", "zip-creator", "hex-viewer"];
export const SUGGEST: Record<Kind, string[]> = {
  pdf: ["compress-pdf", "merge-pdf", "split-pdf", "pdf-to-jpg", "pdf-to-word", "edit-pdf", "sign-pdf", "ocr-pdf", "pdf-to-text", "pdf-slideshow", "pdf-inspector", "pdf-image-extractor", "pdf-page-counter", "search-in-pdf", "bates-numbering", "protect-pdf", "rotate-pdf"],
  image: ["image-compressor", "image-resizer", "image-converter", "crop-image", "photo-editor", "redact-image", "remove-background", "ai-background-remover", "compress-image-to-kb", "jpg-to-pdf", "exif-viewer", "exif-remover", "exif-editor", "image-watermark", "image-upscaler", "ai-image-upscaler", "photo-to-sketch", "image-color-picker", "image-to-base64", "favicon-generator"],
  svg: ["svg-to-png", "svg-optimizer", "svg-to-jpg", "svg-to-css", "svg-inspector", "favicon-generator"],
  heic: ["heic-to-jpg", "heic-to-png", "image-compressor", "image-resizer", "jpg-to-pdf", "exif-viewer"],
  audio: ["audio-trimmer", "audio-converter", "change-audio-volume", "audio-tempo-changer", "audio-pitch-changer", "audio-fade", "stereo-to-mono", "audio-spectrogram", "waveform-generator", "remove-silence", "ringtone-maker", "audio-info"],
  video: ["video-to-gif", "video-compressor", "video-trimmer", "video-crop", "video-converter", "extract-audio-from-video", "mute-video", "rotate-video", "video-frame-extractor", "video-contact-sheet", "video-thumbnail", "video-info"],
  csv: ["csv-studio", "data-quality-report", "csv-to-json", "csv-to-excel", "csv-chart", "csv-cleaner", "csv-analyzer", "csv-to-sql", "csv-validator", "csv-duplicates"],
  json: ["json-formatter", "json-viewer", "json-to-csv", "json-to-yaml", "json-to-typescript", "json-validator", "json-to-xml"],
  xml: ["xml-formatter", "xml-to-json", "xml-validator"],
  yaml: ["yaml-formatter", "yaml-json"],
  markdown: ["markdown-to-pdf", "markdown-preview", "markdown-to-html", "markdown-toc", "markdown-formatter", "word-counter"],
  text: ["text-to-pdf", "word-counter", "text-analyzer", "case-converter", "text-cleaner", "text-redactor", "text-encoding-converter"],
  excel: ["excel-to-pdf", "excel-to-csv"],
  word: ["word-to-pdf"],
  powerpoint: ["powerpoint-to-pdf"],
  zip: ["zip-extractor", "zip-viewer"],
  font: ["font-inspector"],
  other: [],
};
export const suggestionsFor = (k: Kind) => [...SUGGEST[k], ...ANY];
// Kinds whose tools mostly take pasted text: the file's text goes along too.
export const TEXTY: Kind[] = ["csv", "json", "xml", "yaml", "markdown", "text"];

export const PDF_SITE_NAMES: Record<string, string> = {
  "compress-pdf": "Compress PDF", "merge-pdf": "Merge PDF", "split-pdf": "Split PDF", "pdf-to-jpg": "PDF to JPG", "pdf-to-word": "PDF to Word", "edit-pdf": "Edit PDF", "sign-pdf": "Sign PDF", "ocr-pdf": "OCR PDF", "protect-pdf": "Protect PDF", "rotate-pdf": "Rotate PDF",
  "jpg-to-pdf": "Images to PDF", "excel-to-pdf": "Excel to PDF", "word-to-pdf": "Word to PDF", "powerpoint-to-pdf": "PowerPoint to PDF",
};

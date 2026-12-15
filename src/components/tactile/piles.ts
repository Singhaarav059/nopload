// Use the English catalog, not the translated title, so groups stay stable.
export const PILES = ["convert", "shape", "edit", "make", "check", "more"] as const;
export type PileId = (typeof PILES)[number];

const CURATED: Record<string, PileId> = {
  "pdf-margins": "edit", "pdf-page-size": "check", "pdf-size-analyzer": "check",
  "pdf-slideshow": "make", "pdf-image-extractor": "convert", "pdf-link-extractor": "check",
  "pdf-odd-even-pages": "shape", "reverse-pdf": "shape", "duplicate-pdf-pages": "edit",
  "insert-blank-pages": "edit", "bates-numbering": "edit", "image-caption": "edit",
  "image-histogram": "check", "color-blind-image-simulator": "check", "rounded-corners": "edit",
  "gif-loop-count": "check", "gif-speed-changer": "edit", "gif-reverse": "edit",
  "qr-scanner": "check", "hmac-signature-verifier": "check", "markdown-preview": "check",
  "csv-studio": "edit", "json-studio": "edit", "text-favicon": "make", "spreadsheet-editor": "edit",
  "case-converter": "convert", "find-replace": "edit", "text-analyzer": "check",
  "coin-flip": "make", "split-bill": "check", "type-scale-generator": "make", "spacing-scale-generator": "make",
  "change-image-dpi": "shape", "text-to-speech": "convert", "stereo-to-mono": "convert",
  "burn-subtitles": "edit", "video-frame-extractor": "convert", "extract-video-frames": "convert",
};

export function pileOf(slug: string, name: string): PileId {
  if (Object.hasOwn(CURATED, slug)) return CURATED[slug];
  const title = name.toLowerCase();
  const key = slug.replace(/-/g, " ");
  const hay = `${key} ${title}`;
  if (/^(?:add|remove|replace|edit|find replace|flatten transparency)\b/.test(key)) return "edit";
  if (/\b(?:compar(?:e|ison)|analy[sz](?:e|er|is)|inspect(?:or)?|check(?:er)?|calculat(?:e|or)|count(?:er)?|validator|verifier|detect(?:or)?)\b/.test(hay)) return "check";
  if (/\b(?:compress(?:or|ion)?|resiz(?:e|er)|crop(?:per)?|rotat(?:e|or)|flip|shrink|upscal(?:e|er)|trim(?:mer)?|split(?:ter)?|merg(?:e|er)|join(?:er)?|combin(?:e|er)|optimi[sz](?:e|er)|minif(?:y|ier))\b/.test(hay)) return "shape";
  if (/\b(?:make|maker|generat(?:e|or)|creat(?:e|or)|builder|draw|record(?:er)?|random|template|mockup)\b/.test(hay)) return "make";
  if (/\b(?:edit(?:or)?|clean(?:er)?|redact(?:or)?|watermark|filter|adjust|fix|sort|dedupe|blur|sharpen|annotat(?:e|or)|format(?:ter)?|protect|encrypt|decrypt|unlock|sign|stamp|apply|invert|tint|pixelate|posterize|solarize)\b/.test(hay)) return "edit";
  if (/\b(?:convert(?:er)?|export(?:er)?|import|encod(?:e|er)|decod(?:e|er))\b/.test(hay) || /-to-/.test(slug)) return "convert";
  if (/\b(?:view(?:er)?|diff|info|meta(?:data)?|validat(?:e|or)|test(?:er)?|read(?:er)?|preview|stats?|find(?:er)?|search|lookup|parser|visualizer|report)\b/.test(hay)) return "check";
  return "more";
}

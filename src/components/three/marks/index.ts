// Every tool's mark, by tool id, and one per family of the everyday kit ("kit-" + family id).
import type { Kit, Model } from "../kit";
import * as o from "./organize";
import * as op from "./optimize";
import * as c from "./convert";
import * as e from "./edit";
import * as s from "./security";
import * as f from "./families";

export type Builder = (k: Kit) => Model;

export const MARKS: Record<string, Builder> = {
  merge: o.merge, split: o.split, organize: o.organize, extract: o.extract, remove: o.remove, scan: o.scan,
  removeBlank: o.removeBlank, nUp: o.nUp, booklet: o.booklet, mix: o.mix2,
  compress: op.compress, ocr: op.ocr, examKit: op.examKit, grayscale: op.grayscale, repair: op.repair,
  cleanScans: op.cleanScans, linearize: op.linearize, accessible: op.accessible,
  jpgToPdf: c.jpgToPdf, wordToPdf: c.wordToPdf, excelToPdf: c.excelToPdf, pptToPdf: c.pptToPdf, htmlToPdf: c.htmlToPdf,
  pdfToWord: c.pdfToWord, chat: c.chat, pdfToJpg: c.pdfToJpg, summarize: c.summarize, pdfToExcel: c.pdfToExcel,
  translate: c.translate, pdfToPpt: c.pdfToPpt, listen: c.listen, pdfToPdfa: c.pdfToPdfa, pdfToMarkdown: c.pdfToMarkdown,
  edit: e.edit, rotate: e.rotate, watermark: e.watermark, pageNumbers: e.pageNumbers, crop: e.crop, forms: e.forms,
  resize: e.resize, flatten: e.flatten, metadata: e.metadata, headerFooter: e.headerFooter, bookmarks: e.bookmarks,
  attachments: e.attachments, view: e.view,
  sign: s.sign, protect: s.protect, unlock: s.unlock, redact: s.redact, compare: s.compare, sanitize: s.sanitize, verify: s.verify,
  "kit-business": f.business, "kit-utilities": f.utilities, "kit-images": f.images, "kit-pdf": f.pdf,
  "kit-data": f.data, "kit-developer": f.developer, "kit-text": f.text, "kit-design": f.design, "kit-files": f.files,
  "kit-social": f.social, "kit-security": f.security, "kit-media": f.media,
};

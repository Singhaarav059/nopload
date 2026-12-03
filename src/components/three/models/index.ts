// Every tool's own object, by tool id. Each is built from code (src/components/three/kit.ts), so it
// costs no download beyond this file and three.js, and it is drawn in the tool's family colour.
import type { Kit, Model } from "../kit";
import * as o from "./organize";
import * as op from "./optimize";
import * as c from "./convert";
import * as ed from "./edit";
import * as s from "./security";
import * as kf from "./kitfam";

export type Builder = (k: Kit) => Model;

export const MODELS: Record<string, { build: Builder }> = Object.fromEntries(
  Object.entries({
    merge: o.merge, split: o.split, organize: o.organize, extract: o.extract, remove: o.remove, scan: o.scan,
    removeBlank: o.removeBlank, nUp: o.nUp, booklet: o.booklet, mix: o.mix2,
    compress: op.compress, ocr: op.ocr, examKit: op.examKit, grayscale: op.grayscale, repair: op.repair,
    cleanScans: op.cleanScans, linearize: op.linearize, accessible: op.accessible,
    jpgToPdf: c.jpgToPdf, wordToPdf: c.wordToPdf, excelToPdf: c.excelToPdf, pptToPdf: c.pptToPdf, htmlToPdf: c.htmlToPdf,
    pdfToWord: c.pdfToWord, chat: c.chat, pdfToJpg: c.pdfToJpg, summarize: c.summarize, pdfToExcel: c.pdfToExcel,
    translate: c.translate, pdfToPpt: c.pdfToPpt, listen: c.listen, pdfToPdfa: c.pdfToPdfa, pdfToMarkdown: c.pdfToMarkdown,
    edit: ed.edit, rotate: ed.rotate, watermark: ed.watermark, pageNumbers: ed.pageNumbers, crop: ed.crop, forms: ed.forms,
    resize: ed.resize, flatten: ed.flatten, metadata: ed.metadata, headerFooter: ed.headerFooter, bookmarks: ed.bookmarks,
    attachments: ed.attachments, view: ed.view,
    sign: s.sign, protect: s.protect, unlock: s.unlock, redact: s.redact, compare: s.compare, sanitize: s.sanitize, verify: s.verify,
    // the everyday kit, one object per family ("kit-" + family id)
    "kit-business": kf.receiptPrinter, "kit-utilities": kf.calculator, "kit-images": c.pdfToJpg, "kit-pdf": o.organize,
    "kit-data": c.pdfToExcel, "kit-developer": c.htmlToPdf, "kit-text": ed.edit, "kit-design": ed.crop, "kit-files": c.pdfToPdfa,
    "kit-social": c.chat, "kit-security": s.protect, "kit-media": c.listen,
  } satisfies Record<string, Builder>).map(([id, build]) => [id, { build }]),
);

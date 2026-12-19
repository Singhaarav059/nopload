// Edit PDF metadata: a new title and author land in the document info and
// the XMP; clearing leaves neither.
import { PDFDocument } from "pdf-lib";
import { readFileSync } from "node:fs";
import { must } from "./lib.mjs";

const info = async (r) => {
  const b = readFileSync(r.path);
  const d = await PDFDocument.load(b, { updateMetadata: false });
  return { title: d.getTitle(), author: d.getAuthor(), xmp: /<x:xmpmeta/.test(b.toString("latin1")) };
};

const spec = {
  slug: "edit-pdf-metadata",
  files: ["report.pdf"],
  variants: {
    "new title": {
      set: async (h) => {
        await h.fill("metaTitle", "Quarterly review 2026");
        await h.fill("metaAuthor", "Finance team");
      },
      check: async (r) => {
        must(r.type === "pdf" && r.pages === 3, `${r.type} ${r.pages}p`);
        const m = await info(r);
        must(m.title === "Quarterly review 2026" && m.author === "Finance team", `title ${m.title}, author ${m.author}`);
        must(m.xmp, "no XMP written");
      },
    },
    "creator, producer, date, language": {
      set: async (h) => {
        await h.fill("metaCreator", "Writer 7");
        await h.fill("metaProducer", "Press 2");
        await h.fill("metaCreated", "2024-05-31 14:30");
        await h.fill("metaLang", "hi-IN");
      },
      check: async (r) => {
        const d = await PDFDocument.load(readFileSync(r.path), { updateMetadata: false });
        const got = [d.getCreator(), d.getProducer(), d.getCreationDate()?.getTime() === new Date(2024, 4, 31, 14, 30).getTime(), d.catalog.lookup((await import("pdf-lib")).PDFName.of("Lang"))?.decodeText()];
        must(JSON.stringify(got) === JSON.stringify(["Writer 7", "Press 2", true, "hi-IN"]), JSON.stringify(got));
      },
    },
    "four-digit archival year is not mapped onto the twentieth century": {
      set: (h) => h.fill("metaCreated", "0099-04-23 12:00"),
      check: async (r) => {
        must(r.type === "pdf" && r.pages === 3, `${r.type} ${r.pages}p`);
        const b = readFileSync(r.path);
        const doc = await PDFDocument.load(b, { updateMetadata: false });
        must(doc.getCreationDate()?.getUTCFullYear() === 99 && /<xmp:CreateDate>0099-/.test(b.toString("latin1")), "archival year changed in Info or XMP");
      },
    },
    "a date that isn't one": {
      set: (h) => h.fill("metaCreated", "31/05/2024"),
      check: (r) => must(r.kind === "error" && /isn't a date|2024-05-31/.test(r.text), `${r.kind}: ${r.text}`),
    },
    "clear all": {
      set: (h) => h.radio("metaMode", 1),
      check: async (r) => {
        const m = await info(r);
        must(r.type === "pdf" && !m.title && !m.author && !m.xmp, `title ${m.title}, author ${m.author}, xmp ${m.xmp}`);
      },
    },
  },
};
export default spec;

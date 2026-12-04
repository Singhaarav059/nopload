// OCR PDF: the scan gets a text layer that reads "Invoice 4471", with either
// engine, and the result says how many pages and words it read.
import { must } from "./lib.mjs";

const check = async (r, h) => {
  must(r.type === "pdf" && r.pages === 1, `${r.type} ${r.pages}p`);
  must(/invoice\s*4471/i.test(r.text), `text: ${r.text?.slice(0, 80)}`);
  const words = Number(await h.page.locator("[data-ocr-read]").getAttribute("data-ocr-read"));
  must(words >= 2, `result line: ${words} words read`);
  return `${words} words read`;
};
const spec = {
  slug: "ocr-pdf",
  files: ["scanned.pdf"],
  timeout: 240000,
  variants: {
    defaults: { check },
    "accurate engine": { set: (h) => h.radio("ocrEngine", 1), check },
  },
};
export default spec;

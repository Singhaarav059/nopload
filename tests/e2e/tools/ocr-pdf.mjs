// OCR PDF: the scan gets a text layer that reads "Invoice 4471", with either
// engine, and the result says how many pages and words it read.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { createCanvas } from "@napi-rs/canvas";
import { must } from "./lib.mjs";

async function renderedPage(bytes) {
  const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const task = getDocument({ data: new Uint8Array(bytes), verbosity: 0 });
  try {
    const pdf = await task.promise;
    const page = await pdf.getPage(1), viewport = page.getViewport({ scale: 1 });
    const canvas = createCanvas(Math.ceil(viewport.width), Math.ceil(viewport.height));
    const canvasContext = canvas.getContext("2d");
    await page.render({ canvas, canvasContext, viewport }).promise;
    const pixels = canvasContext.getImageData(0, 0, canvas.width, canvas.height).data;
    return {
      pages: pdf.numPages,
      size: [canvas.width, canvas.height].join("x"),
      pixels: createHash("sha256").update(pixels).digest("hex"),
      text: (await page.getTextContent()).items.map((t) => t.str).join(" "),
    };
  } finally { await task.destroy(); }
}

function unchanged(source, output) {
  must(source.pages === output.pages && source.size === output.size && source.pixels === output.pixels, "OCR changed the visible scan or its page geometry");
}

async function proofRoundTrip(h) {
  await h.action().click();
  const proof = h.page.locator("main [data-ocr-proof]");
  await proof.waitFor({ timeout: 180000 });
  const word = proof.locator('g[data-word]:not(:has(polyline[stroke-dasharray]))').first();
  await word.waitFor({ timeout: 30000 });
  const original = await word.getAttribute("data-word");
  const candidate = "CORRECTION435";
  const save = proof.locator("[data-proof-save]");
  const setWord = async (text) => {
    await word.locator("polygon").click();
    const edit = proof.locator("[data-proof-editor] input");
    await edit.fill(text);
    await edit.press("Enter");
  };
  const download = async () => {
    const [file] = await Promise.all([h.page.waitForEvent("download", { timeout: 45000 }), save.click({ timeout: 10000 })]);
    await proof.locator("[data-proof-saved]").waitFor();
    return renderedPage(readFileSync(await file.path()));
  };
  must(await save.isDisabled(), "untouched correction sheet should not be dirty");
  await setWord(candidate);
  const corrected = await download();
  await setWord(original);
  const reverted = await download();
  return { type: "pdf", pages: reverted.pages, text: reverted.text, corrected, reverted, candidate, original };
}

const check = async (r, h) => {
  must(r.type === "pdf" && r.pages === 1, `${r.type} ${r.pages}p`);
  must(/invoice\s*4471/i.test(r.text), `text: ${r.text?.slice(0, 80)}`);
  const words = Number(await h.page.locator("[data-ocr-read]").getAttribute("data-ocr-read"));
  must(words >= 2, `result line: ${words} words read`);
  unchanged(await renderedPage(readFileSync(h.fx("scanned.pdf"))), await renderedPage(readFileSync(r.path)));
  return `${words} words read; identical scan pixels`;
};
const spec = {
  slug: "ocr-pdf",
  files: ["scanned.pdf"],
  timeout: 240000,
  variants: {
    defaults: { check },
    "accurate engine": { set: (h) => h.radio("ocrEngine", 1), check },
    "proofread, save and restore a flagged word without changing the scan": {
      run: proofRoundTrip,
      check: async (r, h) => {
        const source = await renderedPage(readFileSync(h.fx("scanned.pdf")));
        must(source.text.trim() === "", "fixture must be a scan with no existing text");
        unchanged(source, r.corrected);
        unchanged(source, r.reverted);
        must(r.corrected.text.includes(r.candidate) && !r.corrected.text.includes(r.original), "corrected text not in first PDF");
        must(r.reverted.text.includes(r.original) && !r.reverted.text.includes(r.candidate), "reverted text not in second PDF");
        must([r.corrected, r.reverted].every((x) => /invoice/i.test(x.text)), "nearby OCR text was lost");
        return "two corrected downloads preserve every rendered pixel; original word can be restored";
      },
    },
  },
};
export default spec;

// Uses the same synthetic form and appearance oracle verified on hosted 736e1c7 in desktop WebKit.
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PDFDocument } from "pdf-lib";
import { createCanvas } from "@napi-rs/canvas";
import { must } from "./lib.mjs";

const pdf=await PDFDocument.create(),p=pdf.addPage([360,420]),form=pdf.getForm();
form.createTextField("fullName").addToPage(p,{x:45,y:340,width:255,height:30});
form.createCheckBox("agree").addToPage(p,{x:45,y:260,width:30,height:30});
const group=form.createRadioGroup("delivery");group.addOptionToPage("Option A",p,{x:45,y:175,width:30,height:30});group.addOptionToPage("Option B / second",p,{x:135,y:175,width:30,height:30});group.select("Option A");
const fixture=Buffer.from(await pdf.save());

const path = join(mkdtempSync(join(tmpdir(), "e2e-pdf-forms-")), "three-types.pdf");
writeFileSync(path, fixture);

async function checkFlatAppearance(bytes) {
  const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const task = getDocument({ data: new Uint8Array(bytes), verbosity: 0 });
  try {
    const page = await (await task.promise).getPage(1);
    const viewport = page.getViewport({ scale: 2 });
    const canvas = createCanvas(viewport.width, viewport.height), canvasContext = canvas.getContext("2d");
    await page.render({ canvas, canvasContext, viewport }).promise;
    const ink = (x, y, size = 16) => {
      const rgba = canvasContext.getImageData(x * 2, (420 - y) * 2, size, size).data;
      let count = 0;
      for (let i = 0; i < rgba.length; i += 4) if (Math.max(rgba[i], rgba[i + 1], rgba[i + 2]) < 110) count++;
      return count;
    };
    // Samples lie strictly inside each widget's border.
    const counts = [ink(50, 285, 40), ink(56, 194), ink(146, 194)];
    must(counts[0] > 45 && counts[1] < 3 && counts[2] > 30, `wrong checkbox/old radio/new radio appearance: ${counts}`);
    const text = (await page.getTextContent()).items.map((item) => item.str).join(" ");
    must(text.includes("SYNTHETIC NAME"), "flattened answer wasn't searchable");
  } finally {
    await task.destroy();
  }
}

export default {
  slug: "pdf-forms",
  files: [path],
  prepare: async (h) => {
    await h.waitStage();
    const panel = h.page.locator("main aside");
    await panel.getByRole("textbox", { name: "fullName", exact: true }).fill("SYNTHETIC NAME");
    await panel.getByRole("checkbox", { name: "agree", exact: true }).check();
    const radio = panel.getByRole("combobox", { name: "delivery", exact: true });
    must(await radio.inputValue() === "Option A", "initial radio value was not loaded");
    await radio.selectOption("Option B / second");
  },
  variants: {
    defaults: {
      check: async (r) => {
        must(r.type === "pdf" && r.pages === 1, "expected a one-page PDF");
        const form = (await PDFDocument.load(readFileSync(r.path))).getForm();
        must(form.getFields().length === 3, "editable field count changed");
        must(form.getTextField("fullName").getText() === "SYNTHETIC NAME", "text answer changed");
        must(form.getCheckBox("agree").isChecked(), "checkbox answer was not preserved");
        must(form.getRadioGroup("delivery").getSelected() === "Option B / second", "radio answer was not preserved");
      },
    },
    flatten: {
      set: (h) => h.toggle("flatten"),
      check: async (r) => {
        must(r.type === "pdf" && r.pages === 1 && r.fields.length === 0, "flattened PDF retained editable fields");
        await checkFlatAppearance(readFileSync(r.path));
      },
    },
  },
};

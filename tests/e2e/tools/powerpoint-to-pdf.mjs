// PowerPoint to PDF: Automatic (LibreOffice on a desktop) writes a PDF; Standard draws the
// file as a PDF in the browser, with no print dialog and no LibreOffice download.
import { must } from "./lib.mjs";

const TEXT = /Launch plan/;
const spec = {
  slug: "powerpoint-to-pdf",
  files: ["plan.pptx"],
  timeout: 240000,
  variants: {
    defaults: {
      check: (r) => {
        must(r.type === "pdf" && r.pages >= 1, r.kind === "error" ? `error: ${r.text}` : `${r.kind} ${r.type}, expected a PDF`);
        must(TEXT.test(r.text), `text: ${r.text.slice(0, 80)}`);
      },
    },
    // The server build offers this too, under "In your browser" (the static build always converts here).
    standard: {
      set: async (h) => {
        if (await h.page.locator('main label[id$="-officeWhere-label"]').count()) await h.radio("officeWhere", 1);
        await h.radio("fidelity", 1);
      },
      check: (r) => {
        must(r.type === "pdf" && r.pages >= 1, r.kind === "error" ? `error: ${r.text}` : `${r.kind} ${r.type}, expected a PDF`);
        must(TEXT.test(r.text), `text: ${r.text.slice(0, 80)}`);
      },
    },
  },
};
export default spec;

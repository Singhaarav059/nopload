// Word to PDF: Automatic (LibreOffice on a desktop) writes a PDF; Standard draws the
// file as a PDF in the browser, with no print dialog and no LibreOffice download.
import { must } from "./lib.mjs";

const TEXT = /Project brief/;
const spec = {
  slug: "word-to-pdf",
  files: ["brief.docx"],
  timeout: 240000,
  variants: {
    defaults: {
      check: (r) => {
        must(r.type === "pdf" && r.pages >= 1, r.kind === "error" ? `error: ${r.text}` : `${r.kind} ${r.type}, expected a PDF`);
        must(TEXT.test(r.text), `text: ${r.text.slice(0, 80)}`);
      },
    },
    standard: {
      set: (h) => h.radio("fidelity", 1),
      check: (r) => {
        must(r.type === "pdf" && r.pages >= 1, r.kind === "error" ? `error: ${r.text}` : `${r.kind} ${r.type}, expected a PDF`);
        must(TEXT.test(r.text), `text: ${r.text.slice(0, 80)}`);
      },
    },
    // A tool that runs on our server says, on its badge, what is sent, why, and what
    // stays on the device (the static build converts in the browser and shows none).
    "server badge says what is sent": {
      set: async (h) => {
        const box = h.page.locator("[data-egress]");
        if (!(await box.count())) {
          must(!/server/i.test(await h.page.locator(".tp-badge").first().innerText()), "a server badge without its details");
          return;
        }
        await box.locator("summary").click();
        const txt = await box.locator("dl").innerText();
        must(/Word file you add/.test(txt) && /LibreOffice/.test(txt) && /No copy is kept/.test(txt), `badge: ${txt.slice(0, 120)}`);
      },
      check: (r) => must(r.type === "pdf" && r.pages >= 1, r.kind === "error" ? `error: ${r.text}` : `${r.kind} ${r.type}, expected a PDF`),
    },
  },
};
export default spec;

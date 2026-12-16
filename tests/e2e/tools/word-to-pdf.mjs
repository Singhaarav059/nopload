// Word to PDF: Automatic (LibreOffice on a desktop) writes a PDF; Standard draws the
// file as a PDF in the browser, with no print dialog and no LibreOffice download.
import { dict } from "../kit.mjs";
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
    // In the server build, "In your browser" converts here: the result's own count says nothing was sent.
    "in your browser sends nothing": {
      set: async (h) => {
        if (await h.page.locator('main label[id$="-officeWhere-label"]').count()) await h.radio("officeWhere", 1);
        await h.radio("fidelity", 1);
      },
      check: async (r, h) => {
        must(r.type === "pdf" && r.pages >= 1, r.kind === "error" ? `error: ${r.text}` : `${r.kind} ${r.type}, expected a PDF`);
        const line = h.page.locator("[data-run-egress]");
        must((await line.getAttribute("data-sent")) === "0" && (await line.getAttribute("data-offsite")) === "0", `measured: ${await line.innerText().catch(() => "none")}`);
        return line.innerText();
      },
    },
    // A tool that runs on our server says, on its badge, what is sent, why, and what
    // stays on the device (the static build converts in the browser and shows none).
    "server badge says what is sent": {
      set: async (h) => {
        const box = h.page.locator("[data-egress]");
        if (!(await box.count())) {
          const badge = await h.page.locator(".tk-thead .tk-badge").first().textContent({ timeout: 5000 });
          must(badge.trim() === dict(h.lang)["home.privateBadge"], `expected the local-processing badge, got "${badge.trim()}"`);
          return;
        }
        await box.locator("summary").click();
        const txt = await box.locator("dl").innerText();
        must(/Word file you add/.test(txt) && /LibreOffice/.test(txt) && /No copy is kept/.test(txt) && /In your browser/.test(txt), `badge: ${txt.slice(0, 160)}`);
      },
      check: (r) => must(r.type === "pdf" && r.pages >= 1, r.kind === "error" ? `error: ${r.text}` : `${r.kind} ${r.type}, expected a PDF`),
    },
  },
};
export default spec;

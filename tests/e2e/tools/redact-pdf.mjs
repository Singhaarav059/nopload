// Redact PDF: the e-mail preset, every personal-data preset at once, or a searched word at 300 dpi, is gone from
// the text, and a verification report comes with the result; with two files,
// the search redacts both.
import { must } from "./lib.mjs";

const report = async (h) => must(await h.page.locator("main [data-report] li").count() >= 2, "no verification report");

const spec = {
  slug: "redact-pdf",
  files: ["report.pdf"],
  timeout: 120000,
  prepare: (h) => h.waitStage(),
  variants: {
    "e-mail preset": {
      set: async (h) => {
        await h.properties();
        await h.page.locator("main aside .flex-wrap > button").first().click();
        await h.page.waitForFunction(() => document.querySelectorAll("main [data-stage] [data-mark], main [data-stage] div.absolute").length > 0, null, { timeout: 10000 }).catch(() => {});
      },
      check: async (r, h) => {
        must(r.type === "pdf" && r.pages === 3, `${r.type} ${r.pages}p`);
        must(!/jane\.doe@example\.com/.test(r.text) && /Quarterly/.test(r.text), "e-mail still there, or all text gone");
        await report(h);
      },
    },
    // Every personal-data preset at once: the e-mail and the phone number both go.
    "everything personal": {
      set: async (h) => {
        await h.properties();
        await h.page.locator("main aside [data-redact-all]").click();
        await h.page.waitForFunction(() => document.querySelectorAll("main [data-stage] div.absolute").length > 1, null, { timeout: 10000 }).catch(() => {});
      },
      check: (r) => {
        must(r.type === "pdf" && r.pages === 3, `${r.type} ${r.pages}p`);
        must(!/jane\.doe@example\.com/.test(r.text) && !/555 0134/.test(r.text) && /Quarterly/.test(r.text), `text: ${r.text.slice(0, 160)}`);
      },
    },
    // A box drawn by hand: the report counts the characters that were under it, and says none are left.
    "drawn box, proof": {
      set: async (h) => {
        await h.drag(0.05, 0.04, 0.95, 0.16);
        await h.page.waitForTimeout(300);
      },
      check: async (r, h) => {
        must(r.type === "pdf" && r.pages === 3, `${r.type} ${r.pages}p`);
        const line = h.page.locator("main [data-report] li[data-under]");
        const n = Number(await line.getAttribute("data-under"));
        must(n > 0, `characters under the box: ${await line.innerText().catch(() => "no line")}`);
        return await line.innerText();
      },
    },
    // Whole pages: "This page" blacks out page 1, and the range box adds page 3, once each;
    // their text is gone and page 2's stays.
    "whole pages": {
      set: async (h) => {
        await h.properties();
        await h.page.locator("main aside [data-redact-page]").click();
        await h.page.locator("main aside [data-redact-page]").click();
        const marks = await h.page.evaluate(() => document.querySelectorAll("main [data-stage] div.absolute").length);
        must(marks === 1, `page 1 has ${marks} marks after two clicks, expected 1`);
        await h.page.locator("main aside [data-redact-pages]").fill("3");
        await h.page.locator("main aside [data-redact-pages] + button").click();
      },
      check: (r) => {
        must(r.type === "pdf" && r.pages === 3, `${r.type} ${r.pages}p`);
        must(!/part 1/.test(r.text) && !/part 3/.test(r.text) && /part 2/.test(r.text), `text: ${r.text.slice(0, 160)}`);
      },
    },
    "two files, one search": {
      files: ["report.pdf", "report-v2.pdf"],
      set: async (h) => {
        await h.properties();
        await h.page.locator("main aside form input.field").fill("Revenue");
        await h.page.locator("main aside form button").click();
        await h.page.waitForTimeout(500);
      },
      check: (r) => {
        must(r.type === "zip" && r.entries.length === 2, `${r.type} with ${r.entries?.length} files`);
        for (const e of r.entries) must(!/Revenue/.test(e.text) && /Quarterly/.test(e.text), `${e.name}: word still there, or all text gone`);
      },
    },
    // A scan: searching reads it with OCR first; the number is gone from the
    // picture and from the text layer, and the report says OCR read it again.
    "scan, OCR search": {
      files: ["scanned.pdf"],
      set: async (h) => {
        await h.properties();
        await h.page.locator("main aside form input.field").fill("4471");
        await h.page.locator("main aside form button").click();
        await h.page.waitForFunction(() => document.querySelectorAll("main [data-stage] div.absolute").length > 0, null, { timeout: 90000 });
      },
      check: async (r, h) => {
        must(r.type === "pdf" && r.pages === 1, `${r.type} ${r.pages}p`);
        must(!/4471/.test(r.text) && /invoice/i.test(r.text), `text: ${r.text.slice(0, 80)}`);
        must(await h.page.locator("main [data-report] li").count() >= 3, "no OCR line in the report");
      },
    },
    "search, 300 dpi": {
      set: async (h) => {
        await h.properties();
        await h.page.locator("main aside form input.field").fill("Revenue");
        await h.page.locator("main aside form button").click();
        await h.select("redactDpi", "300");
        await h.page.waitForTimeout(500);
      },
      check: (r) => {
        must(r.type === "pdf" && r.pages === 3, `${r.type} ${r.pages}p`);
        must(!/Revenue/.test(r.text) && /Quarterly/.test(r.text), "word still there, or all text gone");
      },
    },
  },
};
export default spec;

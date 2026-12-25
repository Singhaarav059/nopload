// Sign PDF: a drawn signature, or today's date, placed on page 1.
import { must } from "./lib.mjs";

const spec = {
  slug: "sign-pdf",
  files: ["report.pdf"],
  prepare: async (h) => { await h.waitStage(); await h.properties(); },
  variants: {
    "drawn signature": {
      set: async (h) => {
        const { page } = h;
        await h.icon("signature", "main aside").click();
        const c = page.locator("dialog[open] canvas");
        const b = await c.boundingBox();
        await page.mouse.move(b.x + 20, b.y + b.height / 2);
        await page.mouse.down();
        for (let k = 0; k < 20; k++) await page.mouse.move(b.x + 20 + k * 12, b.y + b.height / 2 + Math.sin(k) * 20);
        await page.mouse.up();
        await page.locator("dialog[open] button.btn-primary").click();
        await h.clickStage(0.6, 0.3);
      },
      check: (r) => must(r.type === "pdf" && r.pages === 3 && r.xobjects[0] > 0, `${r.type} ${r.pages}p, page 1 images ${r.xobjects?.[0]}`),
    },
    date: {
      // On a busy machine the first click on the page can come before it takes clicks (Arabic and
      // Japanese runs in full chains left the button off): click again until the date is placed.
      set: async (h) => {
        // A click before the page is drawn is lost; under load that takes a while.
        await h.page.waitForFunction(() => [...document.querySelectorAll("main [data-stage] img")].some((e) => e.complete && e.naturalWidth > 0), null, { timeout: 60000 }).catch(() => {});
        await h.icon("calendar-days", "main aside").click({ timeout: 30000 });
        const go = h.page.locator("main :is(aside.card, [data-sticky-action]) button.btn-primary:visible:not(:disabled)").first();
        for (let i = 0; i < 4; i++) {
          await h.clickStage(0.6, 0.3);
          if (await go.waitFor({ timeout: 8000 }).then(() => true, () => false)) return;
          if (!(await h.icon("calendar-days", "main aside").getAttribute("aria-pressed").then((v) => v === "true", () => false))) await h.icon("calendar-days", "main aside").click({ timeout: 30000 });
        }
      },
      check: (r) => {
        must(r.type === "pdf" && r.pages === 3, `${r.type} ${r.pages}p`);
        // A date such as 18/10/2026, 2026/10/18 or 18.10.2026, in whatever form the language writes it.
        // Arabic-Indic digits (Arabic) are read as theirs; the year must come out in order (not 6202).
        const text = r.pageText[0].replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x660));
        must(/\d{1,4}\s*[./\-年]\s*\d{1,2}\s*[./\-月]\s*\d{1,4}/.test(text), `no date on page 1: …${r.pageText?.[0].slice(-60)}`);
        must(text.includes(String(new Date().getFullYear())), `year not in order: …${r.pageText[0].slice(-60)}`);
      },
    },
  },
};
export default spec;

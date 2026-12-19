// Edit PDF (components/pdfedit): a rectangle drawn on page 1 (the file grows from report.pdf's
// 3,463 bytes), or typed text that ends up in the file.
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { inspect, must } from "./lib.mjs";

const dir = mkdtempSync(join(tmpdir(), "tools-edit-pdf-"));
// the editor open on its first page, its text boxes in place and the page settled under the header
async function ready(h, drawing = false) {
  await h.page.locator(drawing ? ".pe2-page[data-ready]" : ".pe2-page[data-ready] [data-content=text]").first().waitFor({ timeout: 30000 });
  await h.page.waitForFunction(() => { const t = Math.round(document.querySelector(".pe2").getBoundingClientRect().top) + ":" + scrollY; const s = window.__pe2Top === t; window.__pe2Top = t; return s; }, null, { polling: 250, timeout: 10000 });
  const page = await h.page.locator(".pe2-page").first().boundingBox();
  const view = await h.page.locator(".pe2-scroll").boundingBox();
  const top = Math.max(page.y, view.y), bottom = Math.min(page.y + page.height, view.y + view.height);
  return (fx, fy) => [page.x + page.width * fx, top + (bottom - top) * fy];
}
async function save(h, name) {
  await h.page.waitForFunction(() => !document.querySelector(".pe2[data-busy]") && !document.querySelector("[data-text-editing]"), null, { timeout: 30000 });
  const [d] = await Promise.all([h.page.waitForEvent("download", { timeout: 60000 }), h.page.locator("[data-save]").click()]);
  const path = join(dir, `${h.lang}-${name}-${d.suggestedFilename()}`);
  await d.saveAs(path);
  return { ...(await inspect(path)), kind: "single", path };
}

const spec = {
  slug: "edit-pdf",
  files: ["report.pdf"],
  variants: {
    "edit one text match from Find": {
      run: async (h) => {
        await ready(h);
        await h.page.keyboard.press("Control+f");
        const search = h.page.locator('.pe2-find input[type="search"]');
        await search.fill("renewals");
        await h.page.locator(".pe2-find [data-find-edit]").click();
        await h.page.waitForFunction(() => document.activeElement?.matches("[data-pe-input]"));
        await h.page.keyboard.type("contracts");
        await h.page.keyboard.press("Control+Enter");
        return save(h, "find-edit");
      },
      check: (r) => {
        must(r.type === "pdf" && r.pages === 3, "PDF page count changed");
        must(/driven by contracts/.test(r.pageText[0]) && !/renewals/.test(r.pageText[0]), "wrong range replaced");
        must(/by renewals/.test(r.pageText[1]) && /by renewals/.test(r.pageText[2]), "another page was changed");
      },
    },
    rectangle: {
      run: async (h) => {
        const more = h.page.locator(".pe2-more");
        await more.waitFor();
        if (await more.getAttribute("aria-expanded") === "false") await more.click();
        const rect = h.page.locator(".pe2-tool[data-tool=rect]");
        await rect.click();
        await rect.and(h.page.locator('[aria-pressed="true"]')).waitFor();
        const at = await ready(h, true);
        const [x0, y0] = at(0.2, 0.2), [x1, y1] = at(0.6, 0.35);
        await h.page.mouse.move(x0, y0);
        await h.page.mouse.down();
        await h.page.mouse.move(x1, y1, { steps: 8 });
        await h.page.mouse.up();
        return save(h, "rectangle");
      },
      check: (r) => must(r.type === "pdf" && r.pages === 3 && r.bytes > 3463, `${r.type} ${r.pages}p ${r.bytes} bytes`),
    },
    text: {
      run: async (h) => {
        const at = await ready(h);
        await h.page.locator(".pe2-tool[data-tool=text]").click();
        await h.page.mouse.click(...at(0.3, 0.6));
        await h.page.waitForFunction(() => document.activeElement?.matches("[data-pe-input]"), null, { timeout: 5000 });
        await h.page.keyboard.type("Hello edit");
        await h.page.locator(".pe2-tool[data-tool=edit]").click();
        return save(h, "text");
      },
      check: (r) => must(r.type === "pdf" && r.pages === 3 && /Hello edit/.test(r.pageText[0]), `${r.type} ${r.pages}p, page 1: ${r.pageText?.[0].slice(0, 60)}`),
    },
  },
};
export default spec;

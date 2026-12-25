// The shared panels (reviews, file checks, split and merge previews, guided workflows) in the
// page's language: what a visitor sees must be the translation, not the English key.
// (The kit's own tools are served under /en only, see kitLang in KitPages.tsx.)
import { readFileSync } from "node:fs";
import { base, launch, engines, recorder, must } from "./lib/common.mjs";
import { moduleForNode } from "./lib/bundle.mjs";
const { localizePath } = await moduleForNode("src/lib/i18n/slugs.ts", "slugs");
const R = recorder("panels-i18n");
const PDF = "tests/fixtures/report.pdf";
const CASES = [
  ["/merge-pdf", ["Preview merge order"], async (p) => { await p.locator("main input[type=file]").first().setInputFiles([PDF, "tests/fixtures/report-v2.pdf"]); }],
  ["/split-pdf", ["Preview filenames and pages"], async (p) => {
    await p.locator("main input[type=file]").first().setInputFiles(PDF);
    const sheet = p.locator('main button[aria-controls="ws-opts"]');
    await sheet.waitFor(); await sheet.click();
    await p.locator('aside select:has(option[value="bookmarks"])').selectOption("size");
    await sheet.click();
  }],
  ["/merge-pdf", ["Check exported pages"], async (p) => {
    await p.locator("main input[type=file]").first().setInputFiles([PDF, "tests/fixtures/report-v2.pdf"]);
    await p.locator("main :is(aside.card, [data-sticky-action]) button.btn-primary:visible").first().click({ timeout: 30000 });
  }],
  ["/workflows", ["Guided workflows"]],
];
for (const engine of engines()) {
  const browser = await launch(engine);
  try {
    for (const lang of ["de", "hi", "ar", "ja"]) {
      const words = JSON.parse(readFileSync(`src/lib/panels/${lang}.json`, "utf8"));
      for (const [path, want, act] of CASES) await R.test(engine, `${lang} ${path} ${want[0]}`, async () => {
        const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
        const errors = []; page.on("pageerror", (e) => errors.push(e.message));
        try {
          const res = await page.goto(`${base}/${lang}${localizePath(path, lang)}`, { waitUntil: "load" });
          must(res.status() === 200, `HTTP ${res.status()}`);
          if (act) { await page.locator("main input[type=file], [data-kit-tool] textarea").first().waitFor({ state: "attached", timeout: 30000 }); await page.waitForTimeout(600); await act(page); }
          for (const en of want) {
            must(words[en] && words[en] !== en, `no ${lang} translation of "${en}"`);
            await page.locator("main").getByText(words[en], { exact: true }).first().waitFor({ state: "visible", timeout: 20000 });
            must(!(await page.locator("main").getByText(en, { exact: true }).count()), `"${en}" still shown in English`);
          }
          must(!errors.length, errors.join("; "));
          return want.map((en) => words[en]).join(" · ");
        } finally { await page.close(); }
      });
    }
  } finally { await browser.close(); }
}
process.exitCode = R.finish() ? 1 : 0;

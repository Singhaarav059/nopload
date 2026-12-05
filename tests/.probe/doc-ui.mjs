import { chromium } from "playwright-core";
const S = process.env.S;
const b = await chromium.launch({ executablePath: process.env.CHROME_PATH });
for (const [w, h, tag] of [[1280, 900, "desk"], [390, 844, "phone"]]) {
  const page = await b.newPage({ viewport: { width: w, height: h } });
  await page.goto("http://localhost:3000/en/document-editor");
  const doc = page.getByRole("textbox", { name: "Document text" });
  await doc.waitFor();
  await page.getByRole("button", { name: "New" }).click();
  await page.getByRole("button", { name: "Report" }).click();
  await page.waitForTimeout(800);
  const r = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, vw: innerWidth }));
  console.log(tag, r);
  await doc.scrollIntoViewIfNeeded();
  await page.screenshot({ path: `${S}/doc-${tag}.png` });
  await page.close();
}
await b.close();

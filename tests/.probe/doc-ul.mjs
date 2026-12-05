import { chromium, webkit } from "playwright-core";
for (const [n, t] of [["chromium", chromium], ["webkit", webkit]]) {
  const b = await t.launch(n === "chromium" ? { executablePath: process.env.CHROME_PATH } : {});
  const page = await b.newPage();
  await page.goto(process.env.BASE_URL + "/en/document-editor");
  const doc = page.getByRole("textbox", { name: "Document text" });
  await doc.waitFor(); await page.waitForTimeout(800); await doc.click();
  await page.keyboard.type("Quarterly report");
  const sel = () => page.evaluate(() => { const s = getSelection(); return `${s.anchorNode?.nodeName}:${s.anchorNode?.textContent?.slice(0, 20)}@${s.anchorOffset}`; });
  console.log(n, "typed", await sel());
  await page.getByRole("button", { name: "Bullets" }).click();
  console.log(n, "after bullets", await sel(), await doc.innerHTML());
  await page.keyboard.type("X");
  console.log(n, "typed X", await doc.innerHTML());
  await b.close();
}

import { chromium } from "playwright-core";
const b = await chromium.launch({ executablePath: process.env.CHROME_PATH });
const page = await (await b.newContext({ acceptDownloads: true })).newPage();
await page.goto(process.env.BASE_URL + "/en/document-editor");
const doc = page.getByRole("textbox", { name: "Document text" });
await doc.waitFor(); await page.waitForTimeout(1500); await doc.click();
await page.keyboard.type("Remount check");
await page.evaluate(() => { document.querySelector("[aria-label='Document text']").dataset.mark = "1"; });
for (const fmt of ["docx", "pdf"]) {
  await page.getByRole("combobox", { name: "Save as" }).selectOption(fmt);
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await page.locator("section[aria-live]").last().getByRole("button", { name: /download/i }).first().waitFor({ timeout: 90000 });
  console.log(fmt, "mark:", await page.evaluate(() => document.querySelector("[aria-label='Document text']")?.dataset.mark ?? "GONE"), (await doc.innerHTML()).slice(0, 60));
}
await b.close();

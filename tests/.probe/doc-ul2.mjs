import { chromium, webkit } from "playwright-core";
for (const [n, t] of [["chromium", chromium], ["webkit", webkit]]) {
  const b = await t.launch(n === "chromium" ? { executablePath: process.env.CHROME_PATH } : {});
  const page = await b.newPage();
  await page.goto(process.env.BASE_URL + "/en/document-editor");
  const doc = page.getByRole("textbox", { name: "Document text" });
  await doc.waitFor(); await page.waitForTimeout(800); await doc.click();
  await page.keyboard.type("First line"); await page.keyboard.press("Enter"); await page.keyboard.type("Quarterly report");
  const r = await page.evaluate(() => {
    document.execCommand("styleWithCSS", false, "false");
    document.execCommand("formatBlock", false, "<div>");
    document.execCommand("insertUnorderedList");
    const s = getSelection();
    const a = `${s.anchorNode?.nodeName}:${s.anchorNode?.textContent?.slice(0, 20)}@${s.anchorOffset}`;
    const h1 = document.querySelector("[aria-label='Document text']").innerHTML;
    document.execCommand("insertUnorderedList");
    const h2 = document.querySelector("[aria-label='Document text']").innerHTML;
    document.execCommand("undo");
    const h3 = document.querySelector("[aria-label='Document text']").innerHTML;
    return { a, h1, h2, h3 };
  });
  console.log(n, JSON.stringify(r, null, 1));
  await b.close();
}

import { chromium, webkit } from "playwright-core";
for (const [n, t] of [["chromium", chromium], ["webkit", webkit]]) {
  const b = await t.launch(n === "chromium" ? { executablePath: process.env.CHROME_PATH } : {});
  const page = await b.newPage();
  page.on("pageerror", (e) => console.log("pageerror:", e.message));
  await page.goto(process.env.BASE_URL + "/en/document-editor");
  const doc = page.getByRole("textbox", { name: "Document text" });
  await doc.waitFor(); await page.waitForTimeout(1500); await doc.click();
  const h = async (l) => console.log(n, l.padEnd(12), (await doc.innerHTML()).replace(/ style="[^"]*"/g, ""));
  await page.keyboard.type("First"); await page.keyboard.press("Enter"); await page.keyboard.type("Second");
  await page.getByRole("button", { name: "Bullets" }).click(); await page.keyboard.type("X"); await h("bullets+X");
  await page.keyboard.press("Enter"); await page.keyboard.type("Third"); await h("enter");
  await page.getByRole("button", { name: "Numbering" }).click(); await h("numbering");
  await page.getByRole("button", { name: "Numbering" }).click(); await h("off");
  await page.keyboard.press("ControlOrMeta+z"); await h("undo1");
  await page.keyboard.press("ControlOrMeta+z"); await h("undo2");
  await page.keyboard.press("ControlOrMeta+Shift+z"); await h("redo");
  await page.getByRole("button", { name: "Undo" }).click(); await page.getByRole("button", { name: "Undo" }).click(); await page.getByRole("button", { name: "Undo" }).click(); await h("undo x3");
  await b.close();
}

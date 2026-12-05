import { chromium } from "playwright-core";
const b = await chromium.launch({ executablePath: process.env.CHROME_PATH });
const page = await (await b.newContext({ viewport: { width: 1280, height: 900 } })).newPage();
page.on("pageerror", (e) => console.log("pageerror:", e.message));
await page.goto(process.env.BASE_URL + "/en/slides-editor");
await page.getByRole("application").waitFor();
await page.locator("input[aria-label='Open a presentation']").setInputFiles("tests/fixtures/plan.pptx");
await page.waitForFunction(() => document.querySelector("input[aria-label='Presentation name']")?.value === "plan");
for (const i of [1, 2]) {
  await page.getByRole("button", { name: `Slide ${i}`, exact: true }).click();
  await page.getByRole("application").evaluate((e) => e.scrollIntoView({ block: "center", behavior: "instant" }));
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${process.env.S}/plan${i}.png`, clip: { x: 256, y: 120, width: 1024, height: 660 }, scale: "css" });
}
await b.close();

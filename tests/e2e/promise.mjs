// The home page's live privacy proof links its verification steps, fits a phone, and the
// README tells schools and offices how to host their own copy.
//
//   node tests/e2e/promise.mjs [chromium] [firefox] [webkit]   (see kit.mjs)
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { dict, open, root, suite } from "./kit.mjs";

const t = dict("en");
const readme = readFileSync(join(root, "README.md"), "utf8");

await suite(async ({ browser, test }) => {
  await test("the privacy receipt explains unmeasured uploads and links its proof", async () => {
    const ctx = await browser.newContext({ serviceWorkers: "block" });
    const page = await ctx.newPage();
    try {
      await open(page, "/en");
      const proof = page.locator("[data-privacy-proof]");
      await proof.getByText(t["privacy.howPage"], { exact: true }).waitFor();
      await proof.getByText(t["home.proofOffsite"], { exact: true }).waitFor();
      await proof.getByText(t["home.proofBlocked"], { exact: true }).waitFor();
      if (await proof.getAttribute("data-sent") !== null || await proof.getByText(t["home.proofSent"], { exact: true }).count())
        throw new Error("the receipt reports uploads even though none can be measured");
      await proof.getByRole("link", { name: t["privacy.check"], exact: true }).click();
      await page.waitForURL(/\/en\/security#check$/);
      await page.locator("#check").waitFor();
      return "requests shown, unmeasured uploads omitted, verification steps reachable";
    } finally {
      await ctx.close();
    }
  });

  await test("the home page fits a phone without widening the page", async () => {
    const ctx = await browser.newContext({ viewport: { width: 375, height: 812 } });
    const page = await ctx.newPage();
    try {
      await open(page, "/en");
      const over = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
      if (over > 0) throw new Error(`${over}px horizontal overflow`);
      return "no overflow at 375px";
    } finally {
      await ctx.close();
    }
  });

  await test("the README has a deploy-your-own section", async () => {
    const section = readme.split(/^## /m).find((s) => /^Deploy your own on Cloudflare Pages/.test(s));
    if (!section) throw new Error("no '## Deploy your own on Cloudflare Pages'");
    for (const must of ["npm run build:static", "out", "_headers"]) if (!section.includes(must)) throw new Error(`section lacks ${must}`);
    if (!/^## (?:Limitations|Honest limitations)/m.test(readme)) throw new Error("no limitations section");
    return "deploy-your-own and limitations sections";
  });
});

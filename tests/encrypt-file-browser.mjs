// The self-opening page opened the way a recipient does: from disk in a plain
// browser (file://, no server, no AllKit), blocking every network request.
//
//   node tests/encrypt-file-browser.mjs
import { writeFileSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "playwright-core";
import { loadLib, check, eq } from "./lib/load.mjs";

const { selfOpeningPage } = await loadLib("kit/security");
const results = { failed: 0 };
const test = check(results);
const dir = mkdtempSync(join(tmpdir(), "allkit-self-"));
const browser = await chromium.launch();

await test("a plain browser opens the page with the password, offline, and saves the same file", async () => {
  const plain = Buffer.from(Array.from({ length: 1024 * 1024 + 321 }, (_, i) => (i * 7 + 1) & 0xff));
  const html = await (await selfOpeningPage(new Blob([plain], { type: "application/octet-stream" }), "data ü.bin", "pässwort", { hint: "the usual" })).text();
  const file = join(dir, "page.html");
  writeFileSync(file, html);
  const ctx = await browser.newContext({ acceptDownloads: true });
  const outside = [];
  await ctx.route("**/*", (r) => { const u = r.request().url(); if (u.startsWith("file:")) return r.continue(); outside.push(u); r.abort(); });
  const page = await ctx.newPage();
  await page.goto("file://" + file);
  eq(await page.locator("#hint").innerText(), "Hint: the usual", "hint shown");
  await page.fill("#p", "wrong");
  await page.click("#go");
  await page.waitForSelector("#msg.bad");
  eq(/doesn't open it/.test(await page.locator("#msg").innerText()), true, "wrong password message");
  await page.fill("#p", "pässwort");
  const [dl] = await Promise.all([page.waitForEvent("download"), page.click("#go")]);
  eq(dl.suggestedFilename(), "data ü.bin", "name");
  eq(Buffer.compare(readFileSync(await dl.path()), plain), 0, "same bytes");
  eq(outside.length, 0, "no outside request: " + outside.join(","));
  await ctx.close();
});

await test("an image opens with a preview", async () => {
  const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
  const html = await (await selfOpeningPage(new Blob([png], { type: "image/png" }), "dot.png", "pw")).text();
  const file = join(dir, "img.html");
  writeFileSync(file, html);
  const page = await (await browser.newContext({ acceptDownloads: true })).newPage();
  await page.goto("file://" + file);
  await page.fill("#p", "pw");
  const [dl] = await Promise.all([page.waitForEvent("download"), page.click("#go")]);
  eq(Buffer.compare(readFileSync(await dl.path()), png), 0, "same png");
  await page.waitForSelector("#out img");
});

await browser.close();
console.log(results.failed ? `\n${results.failed} failed` : "\nall passed");
process.exit(results.failed ? 1 : 0);

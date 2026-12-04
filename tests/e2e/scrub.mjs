// "Keep personal details on this device" (src/lib/ai/scrub.ts) in real
// browsers, with /api/ai stood in for by ./ai-standin.mjs: Summarize, Chat
// and Translate send placeholders instead of the email, phone, card and name
// in a document, the answer shows the real values, and the result says how
// many stayed here. Turned off, the text goes as it is and nothing is claimed.
//
//   node tests/e2e/scrub.mjs [chromium] [firefox] [webkit]   (see kit.mjs)
import { PDFDocument, StandardFonts } from "pdf-lib";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { aiStandIn } from "./ai-standin.mjs";
import { dict, open, suite } from "./kit.mjs";

const t = dict("en");
const dir = mkdtempSync(join(tmpdir(), "e2e-scrub-"));
const EMAIL = "asha.rao@example.com", PHONE = "+91 98765 43210", CARD = "4111 1111 1111 1111", NAME = "Asha Rao";

// A customer letter with the details the scrubber looks for.
const letter = join(dir, "letter.pdf");
{
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const page = doc.addPage([595, 842]);
  const lines = [
    "Customer statement",
    `Customer Name: ${NAME}`,
    `You can write to us at ${EMAIL} about this statement.`,
    `Our team called you on ${PHONE} about the renewal.`,
    `The card ending ${CARD} was charged for the yearly plan.`,
    "Revenue from the plan grew 12 percent this quarter.",
  ];
  lines.forEach((l, i) => page.drawText(l, { x: 60, y: 780 - i * 24, size: 12, font }));
  writeFileSync(letter, await doc.save());
}

const leaked = (s) => [EMAIL, PHONE, CARD, NAME].filter((v) => s.includes(v));

await suite(async ({ browser, test }) => {
  // The service worker would hide /api/ai from the stand-in.
  const ctx = await browser.newContext({ acceptDownloads: true, locale: "en-US", viewport: { width: 1280, height: 900 }, serviceWorkers: "block" });
  const ai = await aiStandIn(ctx);
  const page = await ctx.newPage();

  const summarize = async (scrub) => {
    await open(page, "/en/summarize-pdf");
    await page.locator("input[type=file]").first().setInputFiles(letter);
    // The panel says what's kept back, beside the switch.
    const notice = await page.locator("[data-ai-notice='server']").innerText({ timeout: 15000 });
    if (!notice.includes(t["ai.server.scrub"])) throw new Error(`panel: ${notice}`);
    const toggle = page.getByRole("checkbox", { name: t["opt.scrub"] });
    if (!(await toggle.isChecked())) throw new Error("not on to start with");
    if (!scrub) await page.getByText(t["opt.scrub"], { exact: true }).click();
    // A different length each time, so no answer kept on this device stands in.
    await page.getByRole("radio", { name: new RegExp(`^${t[`choice.summaryLength.${scrub ? "long" : "short"}`].split(":")[0]}`) }).click();
    const before = ai.posts.length;
    await page.getByRole("button", { name: t["tool.summarize.action"], exact: true }).click();
    await page.waitForFunction(() => document.querySelector("[data-summary]")?.textContent?.trim(), null, { timeout: 60000 });
    const sent = ai.posts.slice(before).find((p) => p.body.task === "summarize")?.body;
    if (!sent) throw new Error("nothing sent");
    const kept = page.locator("[data-kept]");
    return { sent, shown: await page.locator("[data-summary]").innerText(), kept: (await kept.count()) ? await kept.getAttribute("data-kept") : null };
  };

  await test("summarize: placeholders go, the real values come back", async () => {
    const r = await summarize(true);
    if (leaked(r.sent.text).length) throw new Error(`sent ${leaked(r.sent.text)}`);
    for (const p of ["[NAME_1]", "[EMAIL_1]", "[PHONE_1]", "[CARD_1]"]) if (!r.sent.text.includes(p)) throw new Error(`no ${p}: ${r.sent.text.slice(0, 200)}`);
    if (!r.shown.includes(EMAIL) || /\[EMAIL_1\]/.test(r.shown)) throw new Error(`shown: ${r.shown.slice(0, 200)}`);
    if (r.kept !== "4") throw new Error(`kept ${r.kept}`);
    if (!(await page.getByText(t["res.kept"].replace("{n}", "4")).count())) throw new Error("no line saying so");
    return `4 kept; sent "${r.sent.text.split("\n").find((l) => l.includes("[EMAIL_1]"))}"`;
  });

  await test("summarize: turned off, the text goes as it is and nothing is claimed", async () => {
    const r = await summarize(false);
    if (leaked(r.sent.text).length !== 4) throw new Error(`sent: ${r.sent.text.slice(0, 200)}`);
    if (r.kept !== null) throw new Error(`claims ${r.kept} kept`);
    return "sent as it is";
  });

  await test("chat: the question and the passages go scrubbed, the answer reads true", async () => {
    const page = await ctx.newPage();
    await open(page, "/en/chat-with-pdf");
    await page.locator("input[type=file]").first().setInputFiles(letter);
    await page.waitForFunction(() => !document.querySelector("#chat-q")?.disabled, null, { timeout: 30000 });
    ai.mode = { status: 200, provider: "groq", reply: () => "You can reach [NAME_1] at [EMAIL_1] (p. 1)." };
    const before = ai.posts.length;
    await page.getByLabel(t["chat.ask"]).fill(`How do I contact ${NAME}?`);
    await page.getByRole("button", { name: t["chat.send"], exact: true }).click();
    await page.waitForFunction(() => document.querySelector("[data-answer]")?.getAttribute("data-answer") === "done", null, { timeout: 60000 });
    ai.mode = { status: 200, provider: "groq" };
    const { body } = ai.posts.slice(before).find((p) => p.body.task === "chat");
    const sent = `${body.question}\n${body.sources}`;
    if (leaked(sent).length) throw new Error(`sent ${leaked(sent)}`);
    if (body.question !== "How do I contact [NAME_1]?") throw new Error(`question: ${body.question}`);
    const answer = await page.locator("[data-answer]").first().innerText();
    if (!answer.includes(`You can reach ${NAME} at ${EMAIL}`)) throw new Error(`answer: ${answer}`);
    const kept = await page.locator("[data-answer] [data-kept]").getAttribute("data-kept", { timeout: 5000 });
    if (Number(kept) < 2) throw new Error(`kept ${kept}`);
    await page.close();
    return `answer "${answer.split("\n")[0]}", ${kept} kept`;
  });

  await test("translate: blocks go scrubbed, the translation has the real values", async () => {
    await open(page, "/en/translate-pdf");
    await page.locator("input[type=file]").first().setInputFiles(letter);
    await page.locator("[data-ai-notice='server']").waitFor({ timeout: 15000 });
    await page.getByRole("radio", { name: new RegExp(`^${t["choice.translateFormat.md"].split(":")[0]}`) }).click();
    const before = ai.posts.length;
    const [dl] = await Promise.all([
      page.waitForEvent("download", { timeout: 60000 }),
      page.getByRole("button", { name: t["tool.translate.action"], exact: true }).click(),
    ]);
    const md = readFileSync(await dl.path(), "utf8");
    const sent = ai.posts.slice(before).flatMap((p) => p.body.texts).join("\n");
    if (leaked(sent).length) throw new Error(`sent ${leaked(sent)}`);
    if (!md.includes(`ES You can write to us at ${EMAIL}`)) throw new Error(md.slice(0, 300));
    const kept = await page.locator("[data-kept]").getAttribute("data-kept", { timeout: 5000 });
    if (kept !== "4") throw new Error(`kept ${kept}`);
    return `${kept} kept, md has the email`;
  });
  await ctx.close();
});

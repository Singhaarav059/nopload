import { strFromU8, unzipSync } from "fflate";
import { bundleKit } from "./lib/bundle.mjs";
import { engines, launch, must, recorder } from "./lib/common.mjs";

const code = await bundleKit();
const report = recorder("markdown-word");
const large = [
  "# Project Notes",
  "",
  "- [x] Done task",
  "- [ ] Next task",
  "  - Nested note",
  "",
  "| Name | Value |",
  "| --- | --- |",
  "| Tea | 42 |",
  "",
  "Read the [guide](https://example.com/guide).",
  "",
  "**Bold text** and _italics_.",
  "",
].join("\n");
for (const engine of engines()) {
  const browser = await launch(engine);
  try {
    await report.test(engine, "Markdown Word export preserves nested tasks and finishes for long documents", async () => {
      const page = await browser.newPage();
      try {
        await page.setContent("<!doctype html><meta charset=utf-8><title>Word QA</title>");
        await page.addScriptTag({ content: code });
        const text = large.repeat(Math.ceil(300_000 / large.length)) + "\n# Last heading kept";
        const result = await page.evaluate((text) => window.QA.blobs("markdown-to-word", { text, o: { docTitle: "Long notes" } }), text);
        must(result.files?.length === 1, result.error ?? "no Word file");
        const files = unzipSync(Buffer.from(result.files[0].b64, "base64"));
        const xml = strFromU8(files["word/document.xml"]), rels = strFromU8(files["word/_rels/document.xml.rels"]);
        must(xml.includes("☑ Done task") && xml.includes("☐ Next task"), "task state not retained");
        must(xml.includes("Nested note") && xml.includes("Last heading kept"), "content missing");
        must(xml.includes("<w:tbl>") && xml.includes("Heading1") && rels.includes("https://example.com/guide"), "table, heading or link lost");
        return `${text.length} source chars; checked/unchecked tasks, nested list, table and final heading`;
      } finally { await page.close(); }
    });
  } finally { await browser.close(); }
}
process.exitCode = report.finish() ? 1 : 0;

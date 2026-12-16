import { test } from "node:test";
import assert from "node:assert/strict";
import { markdownToHtml, markdownToc, markdownWithToc } from "../../src/lib/kit/lib/markdown.ts";

const document = [
  "# Install",
  "## Install",
  "### Install-1",
  "## [Setup guide](https://example.com/setup)",
  "## Réglages",
  "## 😀",
  "## 😀",
  "> ## Install",
  "````js",
  "~~~",
  "# Not in the contents",
  "```",
  "````",
  "## Done",
].join("\n");
const ids = (html) => [...html.matchAll(/<h[1-6] id="([^"]+)"/g)].map((m) => m[1]);
test("exported headings have unique readable IDs and contents links resolve", () => {
  const keys = ids(markdownToHtml(document));
  assert.deepEqual(keys, ["install", "install-1", "install-1-1", "setup-guide", "réglages", "section", "section-1", "install-2", "done"]);
  const toc = markdownToc(document);
  const urls = [...toc.matchAll(/\]\(#([^)]+)\)/g)].map((m) => m[1]);
  assert.deepEqual(urls, keys);
  assert.match(toc, /\[Setup guide\]\(#setup-guide\)/);
  const page = markdownWithToc(document, "<hr>");
  assert.ok(urls.every((id) => page.includes(`href="#${id}"`) && keys.includes(id)));
});
test("a depth filter keeps the published targets and a missing contents list is omitted", () => {
  const toc = markdownToc(document, 2, 2);
  assert.doesNotMatch(toc, /\(#install\)/);
  assert.match(toc, /\(#install-1\)/);
  assert.equal(markdownWithToc("No sections here", "<hr>"), "<p>No sections here</p>");
});

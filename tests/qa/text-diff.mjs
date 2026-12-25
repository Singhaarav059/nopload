import { test } from "node:test";
import assert from "node:assert/strict";
import { loadLib } from "../lib/load.mjs";

const { diffHtml } = await loadLib("kit/text");
const read = (r) => ({ stats: Object.fromEntries(r.parts[0].stats), html: r.parts[1].html, note: r.note });
test("small inline comparison keeps exact counts and escapes source markup", () => {
  const { stats, html, note } = read(diffHtml("cat", "<b>bat</b>", "chars"));
  assert.equal(stats.Identical, "No");
  assert.ok(stats["Added characters"] > 0);
  assert.match(html, /&lt;/);
  assert.doesNotMatch(html, /<b>bat<\/b>/);
  assert.equal(note, undefined);
});
test("ignore spaces works for a word comparison", () => {
  const { stats } = read(diffHtml("two   words", "two words", "words", { ws: true }));
  assert.equal(stats.Identical, "Yes");
});
test("a large near-identical comparison labels the fallback to lines", () => {
  const head = "same, one line of notes\n".repeat(8000);
  const { stats, note } = read(diffHtml(head + "x", head + "y", "words"));
  assert.equal(stats["Added lines"], 1);
  assert.equal(stats["Removed lines"], 1);
  assert.match(note, /line comparison/);
});
test("big unrelated documents report a block instead of freezing or guessing counts", { timeout: 3000 }, () => {
  const left = "Start\n" + "First draft sample note\n".repeat(14000) + "\nEnd";
  const right = "Start\n" + "Rewritten version notes\n".repeat(14000) + "\nEnd";
  const then = performance.now();
  const { stats, html, note } = read(diffHtml(left, right, "lines", { side: true }));
  assert.ok(performance.now() - then < 2000);
  assert.equal(stats["Compared as"], "Changed block");
  assert.equal(stats["Added lines"], undefined);
  assert.equal(stats.Identical, "No");
  assert.match(note, /not|precisely/);
  assert.match(html, /Start\n<del>/);
  assert.match(html, /<\/ins>\nEnd/);
});

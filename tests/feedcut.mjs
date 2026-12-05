// Social Media Character Counter: the feed preview cuts a post where X,
// Instagram and LinkedIn show "…more", and never loses or invents a letter.
//
//   node tests/feedcut.mjs
import { loadLib, check, eq as strict } from "./lib/load.mjs";
const eq = (a, b, what) => strict(JSON.stringify(a), JSON.stringify(b), what);

const { feedCuts, feedPreviewHtml } = await loadLib("kit/lib/feedcut");
const results = { failed: 0 };
const test = check(results);
const len = (s) => [...s].length;
const by = (cuts, id) => cuts.find((c) => c.id === id);
const words = (n) => Array.from({ length: n }, (_, i) => `word${i}`).join(" ");

await test("a short post shows whole everywhere", () => {
  for (const c of feedCuts("Hello world #hi", len)) eq([c.cut, c.shown, c.hidden], [false, "Hello world #hi", ""], c.id);
});
await test("long posts cut at 280 (X), 125 (Instagram) and 210 (LinkedIn), and shown + hidden is the whole post", () => {
  const text = words(120);
  const cuts = feedCuts(text, len);
  eq([by(cuts, "x").chars, by(cuts, "instagram").chars, by(cuts, "linkedin").chars].map((n) => n <= 280 && n > 270 ? "x" : n <= 125 && n > 120 ? "i" : n <= 210 && n > 205 ? "l" : n), ["x", "i", "l"]);
  for (const c of cuts) {
    eq(c.cut, true, c.id);
    eq(c.shown + text.slice(c.shown.length, text.length - c.hidden.length) + c.hidden, text, `${c.id}: nothing lost`);
    eq(/\s$/.test(c.shown), false, `${c.id}: no trailing space before the "more"`);
  }
});
await test("Instagram and LinkedIn cut by lines too: two lines, three lines", () => {
  const text = "line one\nline two\nline three\nline four";
  const cuts = feedCuts(text, len);
  eq(by(cuts, "instagram").shown, "line one\nline two");
  eq(by(cuts, "linkedin").shown, "line one\nline two\nline three");
  eq(by(cuts, "x").cut, false);
  eq(feedCuts("a\n\n\nb", len).find((c) => c.id === "instagram").shown, "a");
});
await test("X cuts by the counter's own length, so links and emoji weigh what X says they weigh", () => {
  const weigh = (s) => s.replace(/https?:\/\/\S+/g, "x".repeat(23)).length;
  const text = "https://example.com/" + "a".repeat(40) + " " + words(80);
  const c = by(feedCuts(text, weigh), "x");
  eq(weigh(c.shown) <= 280 && weigh(c.shown) > 270, true, `weighs ${weigh(c.shown)}`);
  eq(c.shown.startsWith("https://example.com/" + "a".repeat(40)), true, "the whole link counts as 23, so it stays whole");
});
await test("a cut inside a link, a hashtag or a word says so", () => {
  const link = "x".repeat(110) + " https://example.com/very/long/path/that/goes/on and on " + words(60);
  eq(by(feedCuts(link, len), "instagram").inside, "link");
  const tag = "y".repeat(118) + " #marketingtips and more words after it " + words(60);
  eq(by(feedCuts(tag, len), "instagram").inside, "hashtag");
  eq(by(feedCuts("z".repeat(300), len), "instagram").inside, "word");
});
await test("emoji and combined characters are never split", () => {
  const fam = "👨‍👩‍👧";
  const c = by(feedCuts(fam.repeat(200), len), "instagram");
  eq(c.shown, fam.repeat(125));
  eq(c.chars, 125);
});
await test("the cards escape the post, name each platform's own 'more', and count what is hidden", () => {
  const html = feedPreviewHtml(`<script>alert(1)</script> & ${words(120)}`, len);
  eq(html.includes("<script>alert"), false, "escaped");
  eq(html.includes("&lt;script&gt;alert(1)&lt;/script&gt; &amp;"), true, "shown as text");
  for (const w of ["Show more", "see more", "… more", "hidden until someone taps"]) eq(html.includes(w), true, w);
  eq(feedPreviewHtml("hi", len).includes("All of it shows."), true, "short");
  eq(/<(script|link|img)\b|https?:\/\/(?!example)/i.test(feedPreviewHtml("hi", len)), false, "nothing loads");
});

console.log(results.failed ? `\n${results.failed} failed` : "\nall passed");
process.exit(results.failed ? 1 : 0);

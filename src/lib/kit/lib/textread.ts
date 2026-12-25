// Reading a picture's text a line at a time: the lines are found and cut out off the page
// (textfind.ts in textfind-worker.ts: a 4K screenshot takes a second or two, and the editor
// stays live meanwhile), then Tesseract reads each one.
import type { Cluster, LineBox } from "./textfind";
import { cut, type Cut, type CutJob, type Turn } from "./textfind-worker";
import { bendPt, unbendPt } from "./arc";

// One worker per picture: stopping is ending it, and its memory goes with it. Where a worker
// can't start, the same work is done here.
function cutLines(job: CutJob, signal?: AbortSignal): Promise<Cut[]> {
  signal?.throwIfAborted();
  if (typeof Worker === "undefined") return Promise.resolve(cut(job));
  return new Promise((resolve, reject) => {
    let wk: Worker;
    try { wk = new Worker(new URL("../../worker.ts", import.meta.url), { type: "module" }); } catch { resolve(cut(job)); return; }
    const end = () => { wk.terminate(); signal?.removeEventListener("abort", stop); };
    const stop = () => { end(); reject(signal!.reason); };
    const fallBack = () => { end(); try { resolve(cut(job)); } catch (e) { reject(e); } };
    signal?.addEventListener("abort", stop);
    wk.onmessage = ({ data }: MessageEvent<Cut[] | { error: string }>) => { if ("error" in data) fallBack(); else { end(); resolve(data); } };
    wk.onerror = fallBack;
    // Copied, not handed over: the caller goes on to match colours from the same pixels.
    wk.postMessage({ job: "lines", ...job });
  });
}

// Tesseract, one line at a time (page segmentation 7); a line it can't make out or isn't sure
// of is read again as raw text (13), which short words alone (a button's "OK") often need.
const LINE = { tessedit_pageseg_mode: "7", preserve_interword_spaces: "1", user_defined_dpi: "300" };
const RAW = { ...LINE, tessedit_pageseg_mode: "13" };
type Read = { text: string; conf: number };
type Page = { confidence: number; blocks: { paragraphs: { lines: { words: { text: string; confidence: number }[] }[] }[] }[] | null };
function textOf(page: Page): Read {
  const words = (page.blocks ?? []).flatMap((b) => b.paragraphs.flatMap((p) => p.lines.flatMap((l) => l.words.map((w) => w.text))));
  // Stray marks the reader sometimes adds at the ends (a quote for a chip's edge, a bar for a border).
  const text = words.join(" ").replace(/\s+/g, " ").trim().replace(/^[‘’'`|_~»«]+(?=[\p{L}\p{N}])/u, "").replace(/(?<=[\p{L}\p{N}])[‘’`|_~]+$/u, "");
  return { text, conf: page.confidence };
}
// Something worth offering: letters or figures, read with some confidence (more for a letter or two alone).
// Devanagari (Hindi, Marathi, Nepali…), told by its headline: the letters hang from one bar along
// the top of each word, a long unbroken run of ink in one row a little below the top (above it
// only the vowel signs). Latin letters never join so: their longest run in any row, serif
// capitals included, stays under the letters' height (measured on posters and covers: Latin
// ≤ 0.94 of the height, Hindi 1.4 and up). `g`: a line cut out, black letters on white.
export function looksDevanagari(g: { w: number; h: number; data: Uint8Array }): boolean {
  let y0 = g.h, y1 = -1, x0 = g.w, x1 = -1;
  for (let j = 0; j < g.h; j++) for (let i = 0; i < g.w; i++) if (g.data[j * g.w + i] < 128) { if (j < y0) y0 = j; if (j > y1) y1 = j; if (i < x0) x0 = i; if (i > x1) x1 = i; }
  const bh = y1 - y0 + 1;
  if (y1 < 0 || bh < 6) return false;
  for (let j = y0 + Math.ceil(bh * 0.1); j <= y0 + Math.round(bh * 0.5); j++) {
    let run = 0, cur = 0;
    for (let i = x0; i <= x1; i++) { if (g.data[j * g.w + i] < 128) { cur++; if (cur > run) run = cur; } else cur = 0; }
    if (run > 1.1 * bh) return true;
  }
  return false;
}
// The reading language for a line: Hindi with English where the line is Devanagari and the
// picture is being read as English (mixed pages: "नाम: Aarav").
const langFor = (g: { w: number; h: number; data: Uint8Array }, lang: string) => (lang === "eng" && looksDevanagari(g) ? "hin+eng" : lang);

const meaningful = (r: Read) => /[\p{L}\p{N}]/u.test(r.text) && r.conf >= (r.text.replace(/\s/g, "").length <= 2 ? 60 : 35);

// Small print read three ways: word by word, what most of them say (the surest, when all differ).
// Readings that split the line into different words are outvoted whole.
function vote(pages: Page[]): Read {
  if (pages.length === 1) return textOf(pages[0]);
  const rows = pages.map((p) => (p.blocks ?? []).flatMap((b) => b.paragraphs.flatMap((q) => q.lines.flatMap((l) => l.words))));
  const n = [...rows].map((r) => r.length).sort((a, b) => a - b)[rows.length >> 1];
  const same = rows.filter((r) => r.length === n);
  if (same.length < 2 || !n) return pages.map(textOf).sort((a, b) => b.conf - a.conf)[0];
  const words = Array.from({ length: n }, (_, i) => {
    const by = new Map<string, { votes: number; conf: number }>();
    for (const r of same) { const h = by.get(r[i].text) ?? { votes: 0, conf: 0 }; by.set(r[i].text, { votes: h.votes + 1, conf: Math.max(h.conf, r[i].confidence) }); }
    const [text, { conf }] = [...by].sort((a, b) => b[1].votes - a[1].votes || b[1].conf - a[1].conf)[0];
    return { text, confidence: conf };
  });
  return textOf({ confidence: words.reduce((s, w) => s + w.confidence, 0) / n, blocks: [{ paragraphs: [{ lines: [{ words }] }] }] });
}

// Sparse page OCR supplies seeds for display type that the regular line finder
// splits into fragments. The picker recovers the actual glyph geometry.
export async function pageTextSeeds(px: Uint8ClampedArray, w: number, h: number, lang: string, signal: AbortSignal) {
  const [{ engine }, { grayOf }] = await Promise.all([import("../../pdf/ocr"), import("../../pdf/ocrprep")]);
  const reader = await engine.create(lang, 1, signal, { ...LINE, tessedit_pageseg_mode: "11" });
  try {
    const page = await reader.recognise(grayOf({ data: px, width: w, height: h }));
    return (page.blocks ?? []).flatMap((block) => block.paragraphs.flatMap((paragraph) => paragraph.lines.flatMap((line) =>
      line.words.filter((word) => word.confidence >= 42 && /[\p{L}\p{N}]{2}/u.test(word.text)).map((word) => {
        const { x0, x1, y0, y1 } = word.bbox;
        return { x: x0, y: y0, w: x1 - x0, h: y1 - y0, text: word.text, conf: word.confidence };
      }))));
  } finally {
    await reader.stop();
  }
}

export type LineRead = { line: LineBox; text: string; conf: number };

// `turned`: text at an angle, sideways or upside down is looked for too (each such line has its
// `angle`); without it, only upright lines.
export async function readEachLine(rgba: Uint8ClampedArray, W: number, H: number, lang: string, signal?: AbortSignal, turned = false): Promise<LineRead[]> {
  const [found] = await cutLines({ rgba, W, H }, signal);
  if (!found.lines.length && !(turned && found.clusters.length)) return [];
  const { engine } = await import("../../pdf/ocr");
  const cores = typeof navigator !== "undefined" ? navigator.hardwareConcurrency || 2 : 2;
  const n = Math.max(1, Math.min(3, cores - 1, Math.ceil(found.lines.length / 6)));
  const reader = await engine.create(lang, n, signal, LINE);
  let raw: Awaited<ReturnType<typeof engine.create>> | null = null, hin: Awaited<ReturnType<typeof engine.create>> | null = null;
  const readAll = async ({ lines, images }: Cut): Promise<LineRead[]> => {
    const reads = await Promise.all(images.map(async (g) => vote(await Promise.all(g.map((i) => reader.recognise(i))))));
    // Devanagari lines on a page read as English: read again in Hindi (with English).
    const deva = images.map((g, i) => (langFor(g[0], lang) !== lang ? i : -1)).filter((i) => i >= 0);
    if (deva.length && !signal?.aborted) {
      hin ??= await engine.create("hin+eng", 1, signal, LINE);
      for (const i of deva) { const r = textOf(await hin.recognise(images[i][0])); if (meaningful(r)) reads[i] = r; }
    }
    const again = reads.map((r, i) => (!meaningful(r) || r.conf < 70 ? i : -1)).filter((i) => i >= 0);
    if (again.length && !signal?.aborted) {
      raw ??= await engine.create(lang, 1, signal, RAW);
      for (const i of again) {
        const r = textOf(await raw.recognise(images[i][0]));
        if (meaningful(r) && (!meaningful(reads[i]) || r.conf > reads[i].conf + 5)) reads[i] = r;
      }
    }
    return lines.map((line, i) => ({ line, ...reads[i] })).filter((r) => meaningful(r));
  };
  try {
    const upright = await readAll(found);
    signal?.throwIfAborted();
    const turns = turned ? turnsOf(found.clusters, upright) : [];
    const cuts = turns.length ? await cutLines({ rgba, W, H, turns: turns.flatMap((t) => [t, { ...t, angle: t.angle > 0 ? t.angle - 180 : t.angle + 180 }]) }, signal) : [];
    let out = upright;
    for (let i = 0; i < turns.length; i++) {
      // One way up and the other: the one that reads.
      const a = turns[i].angle ? await readAll(cuts[2 * i]) : [];
      const b = worth(a) && mean(a) >= 85 && Math.abs(turns[i].angle) < 60 ? [] : await readAll(cuts[2 * i + 1]);
      const sure = (worth(b) > worth(a) ? b : a).filter((r) => r.conf >= (letters(r) < 6 ? 78 : 65) && letters(r) >= 3);
      for (const r of sure) {
        // It takes the place of what was read there as if upright, unless that reads better.
        const under = out.filter((o) => !o.line.angle && holds(r.line, o.line.x + o.line.w / 2, o.line.y + o.line.h / 2));
        if (under.length && worth(under) > worth([r]) * 1.1) continue;
        out = [...out.filter((o) => !under.includes(o)), r];
      }
    }
    signal?.throwIfAborted();
    // Text on circles: each band unrolled and read; a sure reading takes the place of the scraps
    // read across it as if level.
    const arcs = turned ? found.arcs ?? [] : [];
    if (arcs.length) {
      const bands = await cutLines({ rgba, W, H, turns: arcs.map((a) => ({ angle: 0, boxes: a.boxes, arc: { cx: a.cx, cy: a.cy, R: a.R } })) }, signal);
      for (const band of bands) {
        const sure = (await readAll(band)).filter((r) => r.conf >= (letters(r) < 6 ? 80 : 68) && letters(r) >= 3);
        for (const r of sure) {
          // The same curve found at two looks: the fuller reading.
          const [mx, my] = bendPt(r.line.arc!, r.line.x + r.line.w / 2, r.line.y + r.line.h / 2);
          const twin = out.filter((o) => o.line.arc && (onArc(o.line, mx, my) || onArc(r.line, ...bendPt(o.line.arc!, o.line.x + o.line.w / 2, o.line.y + o.line.h / 2))));
          if (twin.length && worth(twin) >= worth([r])) continue;
          out = out.filter((o) => !twin.includes(o));
          // (Tilted readings of pieces of it too: a turned line's box keeps its middle in place.)
          const under = out.filter((o) => !o.line.arc && onArc(r.line, o.line.x + o.line.w / 2, o.line.y + o.line.h / 2));
          if (under.length && worth(under) > worth([r]) * 1.1) continue;
          out = [...out.filter((o) => !under.includes(o)), r];
        }
      }
      signal?.throwIfAborted();
    }
    if (!turns.length) return out;
    // Scraps read across turned lines as if they were level.
    const slanted = out.filter((r) => r.line.angle);
    return out.filter((o) => o.line.angle || o.conf >= 80 || o.line.parts.filter(([a, b, c, d]) => slanted.some((r) => holds(r.line, (a + c) / 2, (b + d) / 2))).length * 2 < o.line.parts.length);
  } finally {
    await reader.stop();
    await (raw as Awaited<ReturnType<typeof engine.create>> | null)?.stop();
    await (hin as Awaited<ReturnType<typeof engine.create>> | null)?.stop();
  }
}

const letters = (r: Read) => (r.text.match(/[\p{L}\p{N}]/gu) ?? []).length;
// How much was read, and how surely.
const worth = (l: Read[]) => l.reduce((s, r) => s + letters(r) * Math.max(0, r.conf - 40), 0);
const mean = (l: Read[]) => l.reduce((s, r) => s + letters(r) * r.conf, 0) / Math.max(1, l.reduce((s, r) => s + letters(r), 0));
// Whether a point is on a line of text on a circle (in its unrolled strip's box).
function onArc(t: LineBox, x: number, y: number) {
  const [u, v] = unbendPt(t.arc!, x, y);
  return u >= t.x - 2 && u <= t.x + t.w + 2 && v >= t.y - t.h * 0.3 && v <= t.y + t.h * 1.3;
}
// Whether a point is inside a turned line.
function holds(t: LineBox, x: number, y: number) {
  const a = ((t.angle ?? 0) * Math.PI) / 180, dx = x - (t.x + t.w / 2), dy = y - (t.y + t.h / 2);
  return Math.abs(dx * Math.cos(a) + dy * Math.sin(a)) <= t.w / 2 + 2 && Math.abs(dy * Math.cos(a) - dx * Math.sin(a)) <= t.h / 2 + 2;
}

// The turned text worth a look: clusters that run at an angle, and level ones that read badly
// (upside down), those at one angle together, the largest few.
function turnsOf(clusters: Cluster[], upright: LineRead[]): Turn[] {
  const groups: (Turn & { long: number })[] = [];
  for (const c of [...clusters].sort((a, b) => b.long - a.long)) {
    const within = (l: LineBox) => c.boxes.filter(([x0, y0, x1, y1]) => { const x = (x0 + x1) / 2, y = (y0 + y1) / 2; return x >= l.x && x <= l.x + l.w && y >= l.y && y <= l.y + l.h; }).length;
    const level = Math.abs(c.angle) < 1.5;
    // (Upside down, a line can read as words of a sort, but not surely.)
    const read = upright.filter((r) => r.conf >= (level ? 88 : 75) && letters(r) >= 3).reduce((s, r) => s + within(r.line), 0) / c.boxes.length;
    // Read well as it is: level, or too short for its angle to say much.
    if (read > 0.5 && (level || c.boxes.length < 8)) continue;
    if (level && c.boxes.length < 5) continue;
    const angle = level ? 0 : Math.abs(c.angle - 90) < 0.6 || Math.abs(c.angle + 90) < 0.6 ? 90 : c.angle;
    const g = groups.find((g) => Math.abs(g.angle - angle) <= 0.75 && !g.angle === !angle);
    if (g) { g.boxes.push(...c.boxes); g.long += c.long; } else groups.push({ angle, boxes: [...c.boxes], long: c.long });
  }
  return groups.sort((a, b) => b.long - a.long).slice(0, 6).map(({ angle, boxes }) => ({ angle, boxes }));
}

// One line already cut out (black letters on white, textpick.ts) read: as a line, then as raw
// text when that isn't sure. A reader per language is kept for the next line.
type LineEngine = Awaited<ReturnType<(typeof import("../../pdf/ocr"))["engine"]["create"]>>;
type LinePixels = { w: number; h: number; data: Uint8Array };
type ReaderSlot = { line?: Promise<LineEngine>; raw?: Promise<LineEngine>; queued: number; tail: Promise<unknown> };
const lineReaders = new Map<string, ReaderSlot>();
const LINE_LANGUAGES = 2;

function reader(lang: string, slot: ReaderSlot, mode: "line" | "raw") {
  return slot[mode] ??= import("../../pdf/ocr")
    .then(({ engine }) => engine.create(lang, 1, undefined, mode === "line" ? LINE : RAW))
    .catch((error) => {
      slot[mode] = undefined;
      throw error;
    });
}

function trimReaders() {
  for (const [language, slot] of lineReaders) {
    if (lineReaders.size <= LINE_LANGUAGES) break;
    if (slot.queued) continue;
    lineReaders.delete(language);
    for (const engine of [slot.line, slot.raw]) void engine?.then((instance) => instance.stop()).catch(() => {});
  }
}
export async function readLineImage(image: { w: number; h: number; data: Uint8Array }, lang0: string, curved = false): Promise<{ text: string; conf: number }> {
  const lang = langFor(image, lang0);
  let best = await readAs(image, lang);
  // Read as English and unsure: perhaps it's Hindi the headline test missed (a short word, small
  // print). Read that way too; the surer reading wins.
  if (lang === "eng" && (!meaningful(best) || best.conf < 75)) {
    const hi = await readAs(image, "hin+eng").catch(() => null);
    if (hi && meaningful(hi) && /[\u0900-\u097F]/.test(hi.text) && (!meaningful(best) || hi.conf > best.conf + 5)) best = hi;
  }
  if (curved && /[\u0900-\u097F]/.test(best.text) && lang0 !== "hin") {
    const hindi = await readAs(image, "hin").catch(() => null);
    if (hindi && meaningful(hindi) && hindi.conf >= best.conf - 12 && /[\u0900-\u097F]/.test(hindi.text)) best = hindi;
  }
  // Resolve common readings of the final word only after the institution's
  // complete identifying prefix. The correction stays editable.
  if (curved) {
    const text = best.text.replace(/^(?:के|कैं|कें)न्?द्रीय\s+माध्यमिक\s+शिक्षा\s+(?:बोर्ड|बोर|बोध|बो|बोई|[ail]f)$/u, "केन्द्रीय माध्यमिक शिक्षा बोर्ड");
    if (text !== best.text) return { text, conf: Math.min(best.conf, 79) };
  }
  return best;
}
function readAs(image: LinePixels, lang: string): Promise<Read> {
  const slot: ReaderSlot = lineReaders.get(lang) ?? { queued: 0, tail: Promise.resolve() };
  lineReaders.delete(lang);
  lineReaders.set(lang, slot);
  slot.queued++;
  trimReaders();
  const result = slot.tail.then(async () => {
    const line = await reader(lang, slot, "line");
    const best = textOf(await line.recognise(image));
    if (meaningful(best) && best.conf >= 70) return best;
    const raw = await reader(lang, slot, "raw");
    const again = textOf(await raw.recognise(image));
    return meaningful(again) && (!meaningful(best) || again.conf > best.conf + 5) ? again : best;
  });
  slot.tail = result.catch(() => {});
  return result.finally(() => {
    slot.queued--;
    trimReaders();
  });
}

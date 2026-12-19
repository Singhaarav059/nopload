// The written part of a kit tool's page: how to use it, why it stays private,
// and common questions. Built from the tool's own definition (its input, its
// options, how it runs), so it always describes what the page really does.
// The wording is in KIT_UI (src/lib/kit/i18n.ts), translated with the kit;
// pass the tool already localized (localizeTool) so its labels match.
import type { KitTool, Opt } from "./types";
import { kui, type KitStrings, type KitUiKey } from "./i18n";

export type KitGuide = { howTo: string; steps: string[]; privacy: string; faq: { q: string; a: string }[] };

// A list in the language's words: "A, B and C" ("or" for alternatives).
const listLocale = (lang: string) => (lang === "en" ? "en-GB" : lang.replace(/-(\w+)$/, (_, r: string) => `-${r.toUpperCase()}`));
export function listOf(items: string[], lang = "en", type: "conjunction" | "disjunction" = "conjunction") {
  try { return new Intl.ListFormat(listLocale(lang), { type }).format(items); } catch { return items.join(", "); }
}
// The language's own separator inside a list (", " · "، " · "、"), for open lists that end "and more".
function listSep(lang = "en") {
  try { return new Intl.ListFormat(listLocale(lang), { type: "conjunction" }).formatToParts(["a", "b", "c"])[1].value; } catch { return ", "; }
}

// File types a tool takes, in words: ".csv,.tsv" → "CSV or TSV".
function acceptWords(accept = "", s?: KitStrings, lang = "en") {
  const names = new Set<string>();
  for (const a of accept.split(",").map((x) => x.trim()).filter(Boolean)) {
    if (a === "image/*") names.add(kui(s, "guide.accept.images"));
    else if (a === "audio/*") names.add(kui(s, "guide.accept.audio"));
    else if (a === "video/*") names.add(kui(s, "guide.accept.video"));
    else if (a === "application/pdf" || a === ".pdf") names.add("PDF");
    else if (a.startsWith(".")) names.add(a.slice(1).toUpperCase());
  }
  // Wildcards already cover the extensions listed after them.
  const list = [...names];
  const wide = list.filter((x) => x === kui(s, "guide.accept.images") || x === kui(s, "guide.accept.audio") || x === kui(s, "guide.accept.video"));
  const shown = wide.length ? wide : list;
  return shown.length ? listOf(shown, lang, "disjunction") : "";
}

// Screens built for one job: their own three steps.
const CUSTOM_STEPS = ["docs", "sheet", "slideseditor", "imageeditor", "recorder", "camera", "qrscan", "timer", "stopwatch", "pomodoro", "worldclock", "metronome", "tts", "vframes", "http"];

// What stays on the device, per custom screen (see "stays" in i18n.ts).
const SCREEN: Record<string, string> = { recorder: "recordings", camera: "photos", qrscan: "scans", photo: "photos", redact: "pictures", folder: "folder", csv: "data", playground: "code", color: "picture", slides: "pdf", keyboard: "typing", vframes: "video" };
const upper = (x: string) => x.charAt(0).toUpperCase() + x.slice(1);

export function kitGuide(tool: KitTool, s?: KitStrings, lang = "en"): KitGuide {
  const ui = (k: KitUiKey, v?: Record<string, string | number>) => kui(s, k, v, lang);
  const name = tool.name;
  const quote = (o: Opt | string) => ui("guide.quote", { x: typeof o === "string" ? o : o.label.replace(/\s*[(（].*[)）]$/, "") });
  const opts = (tool.opts ?? []).filter((o) => !o.when);
  const fileIn = tool.input === "file" || tool.input === "files";
  const kinds = acceptWords(tool.accept, s, lang);
  const action = tool.actionLabel ?? ui(tool.input === "none" ? "ws.generate" : fileIn ? (tool.input === "files" ? "ws.processFiles" : "ws.processFile") : "ws.run");
  const network = tool.custom === "http";

  let steps: string[];
  if (tool.custom && CUSTOM_STEPS.includes(tool.custom)) steps = [1, 2, 3].map((i) => ui(`guide.custom.${tool.custom}.${i}` as KitUiKey));
  else {
    steps = [];
    if (tool.input === "text") steps.push(tool.inputLabel ? ui(tool.sample ? "guide.step.textIntoSample" : "guide.step.textInto", { label: quote(tool.inputLabel) }) : ui(tool.sample ? "guide.step.textSample" : "guide.step.text"));
    else if (tool.input === "two") steps.push(ui("guide.step.two", { a: quote(tool.inputLabel ?? "A"), b: quote(tool.input2Label ?? "B") }));
    else if (fileIn) steps.push(ui(tool.input === "files" ? "guide.step.files" : "guide.step.file"));
    if (opts.length > 4) steps.push(ui("guide.step.optsMore", { list: opts.slice(0, 4).map(quote).join(listSep(lang)) }));
    else if (opts.length > 1) steps.push(ui("guide.step.opts", { list: listOf(opts.map(quote), lang) }));
    else if (opts.length) steps.push(ui("guide.step.opt1", { label: quote(opts[0]) }));
    else if (tool.input === "none") steps.push(ui("guide.step.none"));
    // The image converter and its format-pair pages run as soon as files are added.
    const liveImageConversion = fileIn && tool.live !== false && (tool.slug === "image-converter" || tool.under === "image-converter");
    steps.push(liveImageConversion ? ui("ws.download") : tool.live && !fileIn ? ui("guide.step.live") : ui(fileIn ? "guide.step.pressFile" : "guide.step.press", { action }));
  }

  const what = (tool.custom && SCREEN[tool.custom]) || (fileIn ? (tool.input === "files" ? "files" : "file") : tool.input === "none" ? "entered" : "text");
  const privacy = network ? ui("guide.privacy.http", { name }) : tool.custom === "tts" ? ui("guide.privacy.tts", { name }) : ui(`guide.privacy.${what}` as KitUiKey, { name });

  const faq: { q: string; a: string }[] = [
    { q: ui("faq.freeQ", { name }), a: ui("faq.freeA") },
    network ? { q: ui("faq.netQ"), a: ui("faq.netA") } : { q: ui(`faq.upQ.${what}` as KitUiKey), a: ui(`faq.upA.${what}` as KitUiKey, { name }) },
  ];
  if (fileIn && kinds) faq.push({ q: ui("faq.filesQ"), a: ui(tool.input === "files" ? "faq.filesAMany" : "faq.filesA", { kinds: upper(kinds) }) });
  // A custom screen has its own controls, described in its steps.
  if (opts.length > 1 && !tool.custom) faq.push({ q: ui("faq.changeQ"), a: ui("faq.changeA", { n: (tool.opts ?? []).length, list: listOf(opts.slice(0, 6).map(quote), lang) }) });
  if (!tool.custom || ["timer", "stopwatch", "pomodoro", "worldclock", "metronome", "tts", "qrscan", "camera", "vframes"].includes(tool.custom)) faq.push({ q: ui("faq.phoneQ"), a: ui("faq.phoneA") });
  return { howTo: ui("guide.howTo", { name }), steps, privacy, faq };
}

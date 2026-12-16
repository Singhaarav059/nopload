// The kit in the site's languages. The English in each tool's definition stays
// the source of truth: a translation only changes what is shown, never a key,
// a value or what a tool does. Every string has a stable id (kit.<slug>.name,
// kit.<slug>.desc, kit.<slug>.opt.<key>, kit.<slug>.opt.<key>.help,
// kit.<slug>.opt.<key>.=<value> for a choice, family.<id>.name, …); an id
// resolves to its English, and the English to the language's translation.
// The translations live in src/lib/kit/strings/<locale>.<part>.json, keyed by
// the English they translate, so one phrase shared by many tools is translated
// once, and an English phrase that changes falls back to English until it is
// translated again (scripts/kit-i18n.mjs reports it). "#<id>" gives one place
// its own wording; "@<key>" holds the page and guide wording (KIT_UI below).
// Files load lazily, per language and part: "meta" (names, descriptions,
// families, page wording) for lists and headers, "opts" (settings and
// choices) for a tool's own page. The server hands the client only the
// strings a page shows.
import type { Family, KitTool, Opt } from "./types";
import type { Locale } from "../i18n/locales";
import { format } from "../i18n/format";

export type KitPart = "meta" | "opts";
export type KitStrings = Record<string, string>;
type Meta = { slug: string; family: KitTool["family"]; name: string; desc: string; featured?: boolean; keywords?: string };

// Wording a translation must cover: a word, not just format names, codes or numbers ("PNG", "WebP", "1080p", "UTF-8"),
// and not a time zone ID ("America/New York"), which is a name the reader looks for as written.
const ZONE = /^(Africa|America|Antarctica|Arctic|Asia|Atlantic|Australia|Europe|Indian|Pacific|Etc)\//;
export const hasWords = (s: string) => !ZONE.test(s) && /(^|[^\p{L}])\p{Lu}?\p{Ll}{2,}(?![\p{L}])/u.test(s);

// The page and guide wording, in English; translations sit under "@<key>" in each meta file.
export const KIT_UI = {
  "page.title": "{name}: free, no upload",
  "page.desc": "{desc}. Runs in your browser; nothing is uploaded.",
  "page.famTitle": "{family} tools: free, in your browser",
  "page.famDesc": "{blurb} {n} free tools that run in your browser; nothing is uploaded.",
  "page.famH1": "{family} tools",
  "page.famLede": "{blurb} {n} tools, all running in your browser.",
  "page.about": "About {name}",
  "page.whyPrivate": "Why it stays private",
  "page.faqTitle": "{name}: common questions",
  "page.more": "More {family} tools",
  "page.all": "All {n} {family} tools",
  "page.pairs": "Popular conversions",
  "page.families": "Families",
  "page.sideLabel": "{family} tools",
  "index.morePdf": "More PDF tools",
  "search.label": "Search tools",
  "search.placeholder": "Search {n} tools: “json”, “resize”, “invoice”, “qr”…",
  "search.clear": "Clear search",
  "search.all": "All {n}",
  "search.favs": "Your favourites",
  "search.recent": "Recently opened",
  "search.none": "Nothing matches “{q}”.",
  "search.pin": "Pin {name}",
  "search.unpin": "Unpin {name}",
  "ws.batchReport": "Download batch report (.json)",
  "ws.retryIncomplete": "Retry {n|one:# unfinished file|other:# unfinished files}",
  "ws.retrySettings": "Uses the last run’s settings and keeps completed files.",
  "ws.generate": "Generate",
  "ws.run": "Run",
  "ws.processFile": "Process file",
  "ws.processFiles": "Process files",
  "ws.processN": "Process {n} files",
  "ws.input": "Input",
  "ws.original": "Original",
  "ws.changed": "Changed",
  "ws.emptyFile": "Add a file to see the result here.",
  "ws.emptyFiles": "Add files to see the result here.",
  "ws.settings": "Settings",
  "ws.swap": "Swap",
  "ws.reset": "Reset",
  "ws.sample": "Sample",
  "ws.paste": "Paste",
  "ws.clear": "Clear",
  "ws.counts": "{c} chars · {w} words · {l} lines",
  "ws.working": "Working…",
  "ws.processAll": "Process all {n} files",
  "ws.previewFirst": "Preview the first file",
  "ws.stop": "Stop (Esc)",
  "ws.stopping": "Stopping…",
  "ws.result": "Result",
  "ws.copy": "Copy",
  "ws.copied": "Copied",
  "ws.download": "Download",
  "ws.save": "Save",
  "ws.custom": "Custom…",
  "ws.chooseFile": "Choose a file",
  "ws.chooseFiles": "Choose files",
  "ws.chooseAnother": "Choose another",
  "ws.addFiles": "Add files",
  "ws.addFolder": "Add a folder",
  "ws.dropFile": "or drop a file here, or paste. Nothing is uploaded.",
  "ws.dropFiles": "or drop files, a folder or a ZIP here, or paste. Nothing is uploaded.",
  "ws.clearWhat": "Clear {x}", "ws.ownValue": "{x}, custom", "ws.valueOf": "{x} value", "ws.fromFile": "Open {x} from a file",
  "ws.resetTo": "Reset {x} to {v}", "ws.notHere": "{x} (not in this browser)", "ws.resultTable": "Result table",
  "ws.filesInOrder": "Files, in order", "ws.move": "Move {x}", "ws.remove": "Remove {x}",
  "ws.presets": "Presets", "ws.presetsPick": "Presets…", "ws.noPresets": "No presets yet", "ws.deletePreset": "Delete the preset {x}",
  "ws.saveAs": "Save…", "ws.presetName": "Preset name", "ws.presetHint": "Name, e.g. Web 1600 px",
  "ws.undo": "Undo (Ctrl+Z)", "ws.redo": "Redo (Ctrl+Shift+Z)", "ws.keys": "Keyboard shortcuts (?)",
  "ws.kRun": "Run", "ws.kStop": "Stop a run (what's done is kept)", "ws.kUndo": "Undo a setting", "ws.kRedo": "Redo", "ws.kHelp": "Show or hide this list",
  "guide.howTo": "How to use {name}",
  "guide.quote": "“{x}”",
  "guide.step.text": "Type or paste your text into the box.",
  "guide.step.textSample": "Type or paste your text into the box, or press Sample to see an example.",
  "guide.step.textInto": "Type or paste into {label}.",
  "guide.step.textIntoSample": "Type or paste into {label}, or press Sample to see an example.",
  "guide.step.two": "Put the first text in {a} and the second in {b}.",
  "guide.step.file": "Add your file: drop it on the page, or press the button to choose it.",
  "guide.step.files": "Add your files: drop them on the page, or press the button to choose them.",
  "guide.step.opts": "Set the options: {list}. Reset puts them back.",
  "guide.step.optsMore": "Set the options: {list} and more. Reset puts them back.",
  "guide.step.opt1": "Set the options ({label}). Reset puts them back.",
  "guide.step.none": "There's nothing to set: the result is ready straight away.",
  "guide.step.live": "The result updates as you go. Copy it or download it.",
  "guide.step.press": "Press {action}, then copy or download the result.",
  "guide.step.pressFile": "Press {action}, then download the result.",
  "guide.custom.docs.1": "Start from a blank page or a template, or open a Word file (.docx).",
  "guide.custom.docs.2": "Write and format as in Word: styles, fonts, lists, tables and pictures. Your draft is kept in this browser.",
  "guide.custom.docs.3": "Save it as Word, PDF, a web page, Markdown or plain text.",
  "guide.custom.sheet.1": "Start from a blank sheet or a template, or open an Excel or CSV file.",
  "guide.custom.sheet.2": "Type numbers, text and formulas such as =SUM(B2:B9); format, sort, add sheets and charts. Your workbook is kept in this browser.",
  "guide.custom.sheet.3": "Save it as Excel, PDF, CSV or a web page.",
  "guide.custom.slideseditor.1": "Start from a blank deck or a template, or open a PowerPoint file (.pptx).",
  "guide.custom.slideseditor.2": "Add slides, text, shapes, pictures and tables; drag to move and pull the handles to resize. Your deck is kept in this browser.",
  "guide.custom.slideseditor.3": "Press Present to show it full screen, or save it as PowerPoint, PDF or a web page.",
  "guide.custom.imageeditor.1": "Open or paste a screenshot or picture.",
  "guide.custom.imageeditor.2": "Click any text in it to retype it. Select any part to move, copy, delete, recolour or replace it, or add text, pictures, arrows, shapes, highlights and blur.",
  "guide.custom.imageeditor.3": "Save it as PNG, JPG, WebP, AVIF or PDF, or copy it.",
  "guide.custom.recorder.1": "Choose the microphone, camera or quality you want, then press Start recording.",
  "guide.custom.recorder.2": "Allow access when your browser asks. Pause, resume or stop whenever you like.",
  "guide.custom.recorder.3": "Play the recording back on the page and download it. It is saved only where you save it.",
  "guide.custom.camera.1": "Turn the camera on and allow access when your browser asks.",
  "guide.custom.camera.2": "Pick the camera, mirror and format, then take as many photos as you like.",
  "guide.custom.camera.3": "Download the ones you want, one by one or together.",
  "guide.custom.qrscan.1": "Press Scan with camera, or drop, paste or choose a picture of a code.",
  "guide.custom.qrscan.2": "Hold the code inside the frame until it is read.",
  "guide.custom.qrscan.3": "Copy the text, or open the link after checking where it goes.",
  "guide.custom.timer.1": "Choose Timer for a countdown in minutes, or Until a date for a day and time.",
  "guide.custom.timer.2": "Start it, and turn on notifications if you'll be in another tab.",
  "guide.custom.timer.3": "A chime plays when the time is up.",
  "guide.custom.stopwatch.1": "Press Start (or Space).",
  "guide.custom.stopwatch.2": "Press Lap (or L) at each split; the fastest and slowest are marked.",
  "guide.custom.stopwatch.3": "Copy the laps or save them as a CSV file.",
  "guide.custom.pomodoro.1": "Set the focus and break lengths, or keep 25 and 5 minutes.",
  "guide.custom.pomodoro.2": "Press Start and work until the chime.",
  "guide.custom.pomodoro.3": "Breaks follow on their own; every few rounds you get a long one.",
  "guide.custom.worldclock.1": "Add the cities or time zones you need.",
  "guide.custom.worldclock.2": "Slide the time to plan a call across zones.",
  "guide.custom.worldclock.3": "Your list is kept on this device for next time.",
  "guide.custom.metronome.1": "Set the tempo, or tap it in.",
  "guide.custom.metronome.2": "Choose the beats per bar, the subdivision and the accent.",
  "guide.custom.metronome.3": "Press Start; change anything while it plays.",
  "guide.custom.tts.1": "Type or paste your text in any language, or open a .txt file.",
  "guide.custom.tts.2": "Choose the voice's language and the voice. Text in another language is translated into it first; you can read and edit the translation, or turn translation off.",
  "guide.custom.tts.3": "Set the speed and pitch, then press Play to listen, or save it as an audio file.",
  "guide.custom.vframes.1": "Drop or choose a video. Play or scrub it; step frame by frame with the arrows (or , and .) and press Grab this frame (G) for the one on screen.",
  "guide.custom.vframes.2": "To take many at once, set the part of the video, then how to pick them: every few seconds or frames, a number spread evenly, keyframes, scene changes or a list of times. Choose the format, size and file names, and skip blurry or repeated frames if you like.",
  "guide.custom.vframes.3": "Press Extract frames. Tick the ones to keep in the gallery and download them one by one or as a ZIP.",
  "guide.custom.http.1": "Enter the address and method, or paste a cURL command.",
  "guide.custom.http.2": "Add headers, a body or sign-in details if the API needs them.",
  "guide.custom.http.3": "Send it and read the status, headers and body; copy it as code if you like.",
  "guide.privacy.http": "{name} sends the request you build to the address you enter, straight from your browser, and nowhere else. AllKit never sees it, and your history stays on this device.",
  "guide.privacy.tts": "{name} reads aloud with the voices built into your browser and device, and translates with your browser's built-in translator, so your text stays here. The text is sent only if you pick an online or studio voice, or agree to server translation in a browser that can't translate on the device; the page says so first.",
  "guide.accept.images": "images (JPG, PNG, WebP, GIF, AVIF, HEIC and more)",
  "guide.accept.audio": "audio files (MP3, WAV, M4A, OGG, FLAC and more)",
  "guide.accept.video": "videos (MP4, WebM, MOV and more)",
  "faq.freeQ": "Is {name} free?",
  "faq.freeA": "Yes. There's no sign-up, no limit on how often you use it and no watermark.",
  "faq.netQ": "Does AllKit see my requests?",
  "faq.netA": "No. Your browser sends each request directly to the address you typed. Some APIs refuse requests from web pages (CORS); the response tells you when that happens.",
  "faq.filesQ": "Which files does it take?",
  "faq.filesA": "{kinds}. Very large files can be slow on older phones, since your own device does the work.",
  "faq.filesAMany": "{kinds}. You can add several at once. Very large files can be slow on older phones, since your own device does the work.",
  "faq.changeQ": "What can I change?",
  "faq.changeA": "{n} settings, including {list}. Every setting has a sensible default, and Reset puts them all back.",
  "faq.phoneQ": "Does it work on a phone?",
  "faq.phoneA": "Yes, in any current browser on Android, iPhone, iPad and desktop.",
  // What stays on the device, per kind of page: the privacy note, then the upload question and its answer.
  ...stays("recordings", "Your recordings are never uploaded", "Are your recordings uploaded anywhere?", "so your recordings stay private"),
  ...stays("photos", "Your photos are never uploaded", "Are your photos uploaded anywhere?", "so your photos stay private"),
  ...stays("scans", "The camera picture and the codes you scan are never uploaded", "Are the camera picture and the codes you scan uploaded anywhere?", "so the camera picture and the codes you scan stay private"),
  ...stays("pictures", "Your pictures are never uploaded", "Are your pictures uploaded anywhere?", "so your pictures stay private"),
  ...stays("folder", "Your folder is never uploaded", "Is your folder uploaded anywhere?", "so your folder stays private"),
  ...stays("data", "Your data is never uploaded", "Is your data uploaded anywhere?", "so your data stays private"),
  ...stays("code", "Your code is never uploaded", "Is your code uploaded anywhere?", "so your code stays private"),
  ...stays("picture", "Your picture is never uploaded", "Is your picture uploaded anywhere?", "so your picture stays private"),
  ...stays("pdf", "Your PDF is never uploaded", "Is your PDF uploaded anywhere?", "so your PDF stays private"),
  ...stays("typing", "What you type is never uploaded", "Is what you type uploaded anywhere?", "so what you type stays private"),
  ...stays("video", "Your video is never uploaded", "Is your video uploaded anywhere?", "so your video stays private"),
  ...stays("files", "Your files are never uploaded", "Are your files uploaded anywhere?", "so your files stay private"),
  ...stays("file", "Your file is never uploaded", "Is your file uploaded anywhere?", "so your file stays private"),
  ...stays("entered", "What you enter is never uploaded", "Is what you enter uploaded anywhere?", "so what you enter stays private"),
  ...stays("text", "Your text is never uploaded", "Is your text uploaded anywhere?", "so your text stays private"),
} as const;
function stays<K extends string>(k: K, never: string, q: string, so: string) {
  return {
    [`guide.privacy.${k}`]: `{name} runs in your browser. ${never}: the work happens on this device, and it keeps working offline once the page has loaded.`,
    [`faq.upQ.${k}`]: q,
    [`faq.upA.${k}`]: `No. {name} works on this device only, ${so}. You can even turn off the internet once the page is open.`,
  } as Record<`guide.privacy.${K}` | `faq.upQ.${K}` | `faq.upA.${K}`, string>;
}
export type KitUiKey = keyof typeof KIT_UI;

// Ids --------------------------------------------------------------------

export const kitId = {
  name: (slug: string) => `kit.${slug}.name`,
  desc: (slug: string) => `kit.${slug}.desc`,
  field: (slug: string, f: string) => `kit.${slug}.${f}`,
  opt: (slug: string, key: string) => `kit.${slug}.opt.${key}`,
  help: (slug: string, key: string) => `kit.${slug}.opt.${key}.help`,
  group: (slug: string, key: string) => `kit.${slug}.opt.${key}.group`,
  choice: (slug: string, key: string, value: string) => `kit.${slug}.opt.${key}.=${value}`,
  family: (id: string, f: "name" | "blurb") => `family.${id}.${f}`,
};

const FIELDS = ["actionLabel", "inputLabel", "input2Label", "emptyHint"] as const;
const choice = (c: string | [string, string]): [string, string] => (Array.isArray(c) ? c : [c, c]);

// Every translatable string of a tool, by id, with its English.
export function kitEntries(t: Pick<KitTool, "slug" | "name" | "desc" | "opts" | (typeof FIELDS)[number]>, part: KitPart): [string, string][] {
  const out: [string, string][] = [];
  const add = (id: string, en: string | undefined) => { if (en && hasWords(en)) out.push([id, en]); };
  if (part === "meta") {
    add(kitId.name(t.slug), t.name);
    add(kitId.desc(t.slug), t.desc);
    return out;
  }
  for (const f of FIELDS) add(kitId.field(t.slug, f), t[f]);
  for (const o of t.opts ?? []) {
    add(kitId.opt(t.slug, o.key), o.label);
    add(kitId.help(t.slug, o.key), o.help);
    add(kitId.group(t.slug, o.key), o.group);
    if (o.type === "select") for (const c of o.choices) { const [v, l] = choice(c); add(kitId.choice(t.slug, o.key, v), l); }
  }
  return out;
}
export const familyEntries = (f: Family): [string, string][] => [[kitId.family(f.id, "name"), f.name], [kitId.family(f.id, "blurb"), f.blurb]];

// Lookup -----------------------------------------------------------------

// An id's words in the language: its own wording, else the phrase's translation, else the English.
export const kt = (s: KitStrings | undefined, id: string, en: string) => (s && (s[`#${id}`] ?? s[en])) || en;
// Page and guide wording, filled in.
export const kui = (s: KitStrings | undefined, key: KitUiKey, vars?: Record<string, string | number>, lang = "en") =>
  format((s && s[`@${key}`]) || KIT_UI[key], vars, lang);

// A tool as the page shows it in the language: same keys, values, defaults and code.
export function localizeTool<T extends KitTool>(t: T, s: KitStrings | undefined): T {
  if (!s || !Object.keys(s).length) return t;
  const x = { ...t, name: kt(s, kitId.name(t.slug), t.name), desc: kt(s, kitId.desc(t.slug), t.desc) } as T;
  for (const f of FIELDS) if (t[f]) (x as KitTool)[f] = kt(s, kitId.field(t.slug, f), t[f]!);
  if (t.opts) x.opts = t.opts.map((o) => localizeOpt(t.slug, o, s));
  return x;
}
function localizeOpt(slug: string, o: Opt, s: KitStrings): Opt {
  const x = { ...o, label: kt(s, kitId.opt(slug, o.key), o.label) } as Opt;
  if (o.help) x.help = kt(s, kitId.help(slug, o.key), o.help);
  if (o.group) x.group = kt(s, kitId.group(slug, o.key), o.group);
  if (o.type === "select" && x.type === "select") x.choices = o.choices.map((c) => { const [v, l] = choice(c); const w = kt(s, kitId.choice(slug, o.key, v), l); return typeof c === "string" && w === c ? c : [v, w]; });
  return x;
}

// A tool's name and description in a list; search still finds it by its English words.
export function localizeMeta<M extends Meta>(m: M, s: KitStrings | undefined): M {
  if (!s) return m;
  const name = kt(s, kitId.name(m.slug), m.name), desc = kt(s, kitId.desc(m.slug), m.desc);
  if (name === m.name && desc === m.desc) return m;
  return { ...m, name, desc, keywords: [m.keywords, m.name, m.desc].filter(Boolean).join(" ") };
}
export function localizeFamily<F extends Pick<Family, "id" | "name" | "blurb">>(f: F, s: KitStrings | undefined): F {
  if (!s) return f;
  return { ...f, name: kt(s, kitId.family(f.id, "name"), f.name), blurb: kt(s, kitId.family(f.id, "blurb"), f.blurb) };
}

// Just the strings one tool's page needs on the client: its own phrases, the workspace's wording,
// and `extra` English phrases from the opts strings (its screen's words and run-time wording, pagePhrases in ./phrases).
export function toolStrings(t: KitTool, meta: KitStrings, opts: KitStrings, extra: string[] = []): KitStrings {
  const out: KitStrings = {};
  const take = (s: KitStrings, id: string, en: string) => {
    if (s[`#${id}`]) out[`#${id}`] = s[`#${id}`];
    else if (s[en]) out[en] = s[en];
  };
  for (const [id, en] of kitEntries(t, "meta")) take(meta, id, en);
  for (const [id, en] of kitEntries(t, "opts")) take(opts, id, en);
  for (const en of extra) if (opts[en]) out[en] = opts[en];
  return { ...out, ...uiStrings(meta, "ws.") };
}
// The "@" wording whose keys start with these prefixes (for a client component).
export function uiStrings(meta: KitStrings, ...prefixes: string[]): KitStrings {
  return Object.fromEntries(Object.entries(meta).filter(([k]) => prefixes.some((p) => k.startsWith(`@${p}`))));
}

// Loading ----------------------------------------------------------------

type Load = () => Promise<{ default: KitStrings }>;
const FILES: Partial<Record<Locale, Record<KitPart, Load>>> = {
  es: { meta: () => import("./strings/es.meta.json"), opts: () => import("./strings/es.opts.json") },
  fr: { meta: () => import("./strings/fr.meta.json"), opts: () => import("./strings/fr.opts.json") },
  de: { meta: () => import("./strings/de.meta.json"), opts: () => import("./strings/de.opts.json") },
  it: { meta: () => import("./strings/it.meta.json"), opts: () => import("./strings/it.opts.json") },
  pt: { meta: () => import("./strings/pt.meta.json"), opts: () => import("./strings/pt.opts.json") },
  ja: { meta: () => import("./strings/ja.meta.json"), opts: () => import("./strings/ja.opts.json") },
  ru: { meta: () => import("./strings/ru.meta.json"), opts: () => import("./strings/ru.opts.json") },
  ko: { meta: () => import("./strings/ko.meta.json"), opts: () => import("./strings/ko.opts.json") },
  "zh-cn": { meta: () => import("./strings/zh-cn.meta.json"), opts: () => import("./strings/zh-cn.opts.json") },
  "zh-tw": { meta: () => import("./strings/zh-tw.meta.json"), opts: () => import("./strings/zh-tw.opts.json") },
  ar: { meta: () => import("./strings/ar.meta.json"), opts: () => import("./strings/ar.opts.json") },
  bg: { meta: () => import("./strings/bg.meta.json"), opts: () => import("./strings/bg.opts.json") },
  ca: { meta: () => import("./strings/ca.meta.json"), opts: () => import("./strings/ca.opts.json") },
  nl: { meta: () => import("./strings/nl.meta.json"), opts: () => import("./strings/nl.opts.json") },
  el: { meta: () => import("./strings/el.meta.json"), opts: () => import("./strings/el.opts.json") },
  hi: { meta: () => import("./strings/hi.meta.json"), opts: () => import("./strings/hi.opts.json") },
  id: { meta: () => import("./strings/id.meta.json"), opts: () => import("./strings/id.opts.json") },
  ms: { meta: () => import("./strings/ms.meta.json"), opts: () => import("./strings/ms.opts.json") },
  pl: { meta: () => import("./strings/pl.meta.json"), opts: () => import("./strings/pl.opts.json") },
  sv: { meta: () => import("./strings/sv.meta.json"), opts: () => import("./strings/sv.opts.json") },
  th: { meta: () => import("./strings/th.meta.json"), opts: () => import("./strings/th.opts.json") },
  tr: { meta: () => import("./strings/tr.meta.json"), opts: () => import("./strings/tr.opts.json") },
  uk: { meta: () => import("./strings/uk.meta.json"), opts: () => import("./strings/uk.opts.json") },
  vi: { meta: () => import("./strings/vi.meta.json"), opts: () => import("./strings/vi.opts.json") },
  sw: { meta: () => import("./strings/sw.meta.json"), opts: () => import("./strings/sw.opts.json") },
  bn: { meta: () => import("./strings/bn.meta.json"), opts: () => import("./strings/bn.opts.json") },
  ta: { meta: () => import("./strings/ta.meta.json"), opts: () => import("./strings/ta.opts.json") },
  te: { meta: () => import("./strings/te.meta.json"), opts: () => import("./strings/te.opts.json") },
  mr: { meta: () => import("./strings/mr.meta.json"), opts: () => import("./strings/mr.opts.json") },
  ur: { meta: () => import("./strings/ur.meta.json"), opts: () => import("./strings/ur.opts.json") },
  fa: { meta: () => import("./strings/fa.meta.json"), opts: () => import("./strings/fa.opts.json") },
};

// A language's strings for one part; English (and a language without a file yet) is {}.
export async function kitStrings(lang: Locale, part: KitPart): Promise<KitStrings> {
  const load = FILES[lang]?.[part];
  if (!load) return {};
  try { return (await load()).default; } catch { return {}; }
}

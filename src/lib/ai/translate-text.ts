"use client";

// Plain text in one language, put into another: Text to Speech uses it so the
// voice always speaks its own language, whatever the text was written in.
//
// On the device first: the browser's built-in Translator and LanguageDetector
// (Chrome 138 and later; the language packs download once and stay). Where the
// browser has none, the server AI (./cloud.ts) translates, but only after the
// visitor agrees, since the text then leaves the device.

import { cloudAvailable, cloudJson } from "./cloud";

export type Availability = "available" | "downloadable" | "downloading" | "unavailable";
type Monitor = { addEventListener(type: "downloadprogress", f: (e: { loaded: number }) => void): void };
type TranslatorApi = {
  availability(o: { sourceLanguage: string; targetLanguage: string }): Promise<Availability>;
  create(o: { sourceLanguage: string; targetLanguage: string; monitor?: (m: Monitor) => void }): Promise<{ translate(t: string): Promise<string>; destroy?(): void }>;
};
type DetectorApi = {
  availability(): Promise<Availability>;
  create(o?: { monitor?: (m: Monitor) => void }): Promise<{ detect(t: string): Promise<{ detectedLanguage: string; confidence: number }[]> }>;
};
const translatorApi = () => (globalThis as unknown as { Translator?: TranslatorApi }).Translator;
const detectorApi = () => (globalThis as unknown as { LanguageDetector?: DetectorApi }).LanguageDetector;

export const hasDeviceTranslator = () => typeof translatorApi()?.create === "function";

// Some browsers expose the APIs but never answer (embedded Chromium): give up after a while.
const within = <T,>(p: Promise<T>, ms: number, fallback: T) => Promise.race([p.catch(() => fallback), new Promise<T>((ok) => setTimeout(() => ok(fallback), ms))]);

const base = (l: string) => l.replace("_", "-").toLowerCase().split("-")[0];

// The language a text is written in, by its script.
function byScript(t: string): string | null {
  const tests: [RegExp, string][] = [[/[ऀ-ॿ]/g, "hi"], [/[ঀ-৿]/g, "bn"], [/[஀-௿]/g, "ta"], [/[ఀ-౿]/g, "te"], [/[઀-૿]/g, "gu"], [/[਀-੿]/g, "pa"], [/[ಀ-೿]/g, "kn"], [/[ഀ-ൿ]/g, "ml"],
    [/[؀-ۿ]/g, "ar"], [/[֐-׿]/g, "he"], [/[฀-๿]/g, "th"], [/[぀-ヿ]/g, "ja"], [/[가-힯]/g, "ko"], [/[一-鿿]/g, "zh"], [/[Ѐ-ӿ]/g, "ru"], [/[Ͱ-Ͽ]/g, "el"]];
  let best: [string, number] | null = null;
  for (const [re, l] of tests) { const n = (t.match(re) ?? []).length; if (n > 3 && (!best || n > best[1])) best = [l, n]; }
  // Japanese text uses Chinese characters too: any kana makes it Japanese.
  if (best?.[0] === "zh" && /[぀-ヿ]/.test(t)) return "ja";
  return best?.[0] ?? null;
}

// Latin-script languages by their commonest words (used when the browser has no detector).
const WORDS: Record<string, string> = {
  en: "the and is are you to of in that it for with this was have not be on",
  nl: "de het een en van is dat niet ik je zijn op met voor er maar ook",
  de: "der die das und ist nicht ich ein eine zu mit sie es auf für den von",
  fr: "le la les et est un une des pas je vous que il de du pour dans ce",
  es: "el la los las y es un una que de en no por para con se lo",
  it: "il lo la gli le e è un una che di non per con sono mi ma",
  pt: "o a os as e é um uma que de não para com se do da em",
  sv: "och är en ett att det som inte jag på med för av till har",
  da: "og er en et at det som ikke jeg på med for af til har",
  no: "og er en et at det som ikke jeg på med for av til har",
  pl: "i w nie na jest to że się z do co jak ale tak",
  tr: "ve bir bu da de için ile ne çok ama gibi daha",
  id: "dan yang di itu ini dengan untuk tidak dari ke ada saya",
  cs: "a je to na že se v ne jsem s do ale jak",
  ro: "și este un o că de nu în pe cu la mai",
  fi: "ja on ei se että hän minä mutta kuin tämä",
  hu: "a az és nem hogy van egy is de meg",
  vi: "và là của có không một những được cho người",
  sw: "na ya wa ni kwa katika hii hiyo kuwa la",
};
function byWords(t: string): string | null {
  const words = t.toLowerCase().match(/\p{L}+/gu)?.slice(0, 400) ?? [];
  if (words.length < 2) return null;
  let best: [string, number] | null = null;
  for (const [l, list] of Object.entries(WORDS)) {
    const set = new Set(list.split(" "));
    const n = words.filter((w) => set.has(w)).length;
    if (n && (!best || n > best[1])) best = [l, n];
  }
  return best?.[0] ?? null;
}

type Detector = Awaited<ReturnType<DetectorApi["create"]>>;
let detector: Detector | null = null, asked = false;
// The browser's detector once it's ready (null until then); `start` (in a click) lets it
// download in the background, and the guesses below are used meanwhile.
async function deviceDetector(start: boolean) {
  const api = detectorApi();
  if (!api || detector || asked) return detector;
  const a = await within(api.availability(), 4000, "unavailable" as Availability);
  if (a === "unavailable" || (a !== "available" && !start)) return null;
  asked = true;
  const made = api.create().then((d) => (detector = d)).catch(() => null);
  return a === "available" ? within(made, 8000, null) : null;
}

// The language `text` is written in (a base tag such as "en"), or null when it can't tell.
export async function detectLanguage(text: string, start = false): Promise<string | null> {
  const t = text.slice(0, 3000);
  if (!t.trim()) return null;
  const script = byScript(t);
  if (script && script !== "ru" && script !== "ar" && script !== "zh") return script;
  const d = await deviceDetector(start);
  if (d) {
    try {
      const [top] = await d.detect(t);
      if (top && top.detectedLanguage !== "und" && top.confidence > 0.4) return top.detectedLanguage;
    } catch { /* fall back to the guess below */ }
  }
  return script ?? byWords(t);
}

// The tag the built-in translator wants: Traditional Chinese is "zh-Hant".
const tagFor = (l: string) => (/^zh-(tw|hk|mo|hant)/i.test(l) ? "zh-Hant" : base(l));

// Whether this device can translate `from` → `to` itself, directly or through English.
export async function deviceAvailability(from: string, to: string): Promise<Availability> {
  const api = translatorApi();
  if (!api) return "unavailable";
  const a = (s: string, t: string) => within(api.availability({ sourceLanguage: s, targetLanguage: t }), 4000, "unavailable" as Availability);
  const direct = await a(tagFor(from), tagFor(to));
  if (direct !== "unavailable" || base(from) === "en" || base(to) === "en") return direct;
  const [x, y] = await Promise.all([a(tagFor(from), "en"), a("en", tagFor(to))]);
  if (x === "unavailable" || y === "unavailable") return "unavailable";
  return x === "available" && y === "available" ? "available" : "downloadable";
}

// Paragraphs, with the line breaks between them kept as they were.
const pieces = (text: string) => text.split(/(\n+)/);
const isText = (p: string) => /\p{L}/u.test(p);

const kept = new Map<string, string>();

export type Engine = "device" | "server";
export type Result = { text: string; engine: Engine };

// `text` in `to`. `server`: the visitor agreed to the server AI when the device can't.
export async function translateText(text: string, from: string, to: string, o: { server: boolean; progress?: (f: number) => void }): Promise<Result> {
  if (base(from) === base(to)) return { text, engine: "device" };
  const parts = pieces(text);
  const todo = [...new Set(parts.filter(isText))];
  const key = (p: string) => `${tagFor(from)}>${tagFor(to)}:${p}`;
  const fill = (engine: Engine) => ({ text: parts.map((p) => (isText(p) ? kept.get(key(p)) ?? p : p)).join(""), engine });

  if ((await deviceAvailability(from, to)) !== "unavailable") {
    const api = translatorApi()!;
    const monitor = (m: Monitor) => m.addEventListener("downloadprogress", (e) => o.progress?.(e.loaded * 0.5));
    const make = (s: string, t: string) => api.create({ sourceLanguage: s, targetLanguage: t, monitor });
    // Straight there where the device can; otherwise through English.
    const direct = (await within(api.availability({ sourceLanguage: tagFor(from), targetLanguage: tagFor(to) }), 4000, "unavailable" as Availability)) !== "unavailable";
    const steps = direct ? [await make(tagFor(from), tagFor(to))] : [await make(tagFor(from), "en"), await make("en", tagFor(to))];
    try {
      let n = 0;
      for (const p of todo) {
        if (!kept.has(key(p))) {
          let out = p;
          for (const s of steps) out = await s.translate(out);
          kept.set(key(p), out);
        }
        o.progress?.(0.5 + (++n / todo.length) * 0.5);
      }
    } finally {
      steps.forEach((s) => s.destroy?.());
    }
    return fill("device");
  }

  // Offer the server only where this copy of the site has one.
  if (!(await cloudAvailable())) throw new NoTranslator();
  if (!o.server) throw new NeedsServer();
  const left = todo.filter((p) => !kept.has(key(p)));
  // Batches the endpoint takes (functions/api/ai.ts: 80 blocks, 12,000 characters).
  for (let i = 0; i < left.length;) {
    const batch: string[] = [];
    let chars = 0;
    while (i < left.length && batch.length < 60 && (chars + left[i].length <= 8000 || !batch.length)) { chars += left[i].length; batch.push(left[i++]); }
    const { data } = await cloudJson<{ texts: string[] }>({ task: "translate", texts: batch, language: tagFor(to) });
    if (data.texts?.length !== batch.length) throw new NoTranslator();
    batch.forEach((p, j) => kept.set(key(p), data.texts[j]?.trim() || p));
    o.progress?.(i / left.length);
  }
  return fill("server");
}

// The device can't translate this pair and the visitor hasn't agreed to the server.
export class NeedsServer extends Error {}
// Neither the device nor the server can translate it here.
export class NoTranslator extends Error {}

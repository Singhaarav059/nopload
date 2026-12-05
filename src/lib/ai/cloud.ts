// The server AI (functions/api/ai.ts), from the page's side: every AI tool
// uses it. The endpoint asks the first of its providers that answers (Groq,
// then Claude, then Gemini, then Cloudflare Workers AI). Only the text a task
// needs is sent (a question and the passages that answer it, a document's
// text to summarise, blocks to translate), never the file. Any failure is a
// CloudUnavailable (a CloudLimited when the visitor asked too much, too
// fast), which the tools tell the visitor about.
// Answers are kept on this device for a week (./answers.ts): the same
// request again costs no request.
// Unless a tool's "Keep personal details on this device" is off, emails,
// phone and card numbers, IDs and the like are swapped for placeholders
// before the text leaves (./scrub.ts) and put back in the reply; `kept`
// says how many different ones stayed here.

import { AI_CLOUD } from "../mode";
import { answerKey, keepAnswer, keptAnswer } from "./answers";
import { Scrubber } from "./scrub";

// Who answered, as the endpoint's X-AI-Provider header names it.
export type Provider = "groq" | "anthropic" | "gemini" | "openrouter" | "cloudflare";
const PROVIDERS: Provider[] = ["groq", "anthropic", "gemini", "openrouter", "cloudflare"];

export class CloudUnavailable extends Error {}
// The fair-use limit for chat (functions/api/ai.ts): this visitor asked too
// many questions this minute, or today.
export class CloudLimited extends CloudUnavailable {
  limit: "minute" | "day";
  constructor(limit: "minute" | "day") {
    super(`limit: ${limit}`);
    this.limit = limit;
  }
}

const ENDPOINT = "/api/ai";

// Whether this copy of the site has the endpoint with a provider set up
// (static hosts without it, offline, the extension: no).
type Status = Partial<Record<Provider, boolean>> & { speak?: string[]; voices?: string[] };
let status: Promise<Status | null> | null = null;
const statusOf = () => {
  if (!AI_CLOUD) return Promise.resolve(null);
  status ??= fetch(ENDPOINT, { cache: "no-store" })
    .then((r) => (r.ok ? (r.json() as Promise<Status>) : null))
    .catch(() => null);
  return status;
};
export function cloudAvailable(): Promise<boolean> {
  return statusOf().then((s) => PROVIDERS.some((p) => s?.[p]));
}
// The document languages the studio voice (Read aloud) speaks here; none when it's off.
export function studioLanguages(): Promise<string[]> {
  return statusOf().then((s) => (Array.isArray(s?.speak) ? s.speak : []));
}
// The languages the named studio voices speak (src/lib/ai/studio-voices.ts), when the site has them.
export function studioVoiceLanguages(): Promise<string[]> {
  return statusOf().then((s) => (Array.isArray(s?.voices) ? s.voices : []));
}

const providerOf = (r: Response): Provider => {
  const name = r.headers.get("X-AI-Provider") as Provider | null;
  return name && PROVIDERS.includes(name) ? name : "anthropic";
};

async function send(body: object, signal?: AbortSignal): Promise<Response> {
  let r: Response;
  try {
    r = await fetch(ENDPOINT, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), signal });
  } catch (e) {
    if (signal?.aborted) throw e;
    throw new CloudUnavailable(String(e));
  }
  if (!r.ok) {
    const text = await r.text().catch(() => "");
    let info: { limit?: string } = {};
    try {
      info = JSON.parse(text);
    } catch {
      /* not JSON */
    }
    if (r.status === 429 && (info.limit === "minute" || info.limit === "day")) throw new CloudLimited(info.limit);
    throw new CloudUnavailable(`${r.status} ${text}`.trim());
  }
  return r;
}

const known = (p: string): Provider => (PROVIDERS.includes(p as Provider) ? (p as Provider) : "anthropic");

// `scrub`: true (the default) for a scrubber of this request's own, a
// Scrubber to share one across several requests (a document translated in
// batches), false to send the text as it is.
export type Scrub = boolean | Scrubber;

// Every string in the request but its task and language, scrubbed together.
const PLAIN = new Set(["task", "language", "role"]);
function scrubBody(body: Record<string, unknown>, s: Scrubber | null): Record<string, unknown> {
  if (!s) return body;
  const found: string[] = [];
  const walk = (v: unknown, key: string, put: boolean): unknown => {
    if (typeof v === "string") return PLAIN.has(key) ? v : put ? found.shift() : (found.push(v), v);
    if (Array.isArray(v)) return v.map((x) => walk(x, key, put));
    if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walk(x, k, put)]));
    return v;
  };
  walk(body, "", false);
  found.splice(0, found.length, ...s.scrubAll(found));
  return walk(body, "", true) as Record<string, unknown>;
}
const scrubberOf = (scrub: Scrub | undefined) => (scrub instanceof Scrubber ? scrub : scrub === false ? null : new Scrubber());
// The kept copy is looked up by what was asked, and whether it was scrubbed.
const keyOf = (body: Record<string, unknown>, s: Scrubber | null) => answerKey(s ? { ...body, scrub: 1 } : body).catch(() => null);

// A streamed reply; `onText` gets the text so far.
export async function cloudText(
  body: Record<string, unknown>,
  o: { onText?: (text: string) => void; signal?: AbortSignal; scrub?: Scrub } = {},
): Promise<{ text: string; provider: Provider; kept: number }> {
  const s = scrubberOf(o.scrub);
  const sent = scrubBody(body, s);
  const key = await keyOf(body, s);
  const cached = key && (await keptAnswer(key));
  if (cached) {
    o.onText?.(cached.value);
    return { text: cached.value, provider: known(cached.provider), kept: s?.total ?? 0 };
  }
  const { text: raw, provider } = await fetchText(sent, { signal: o.signal, onText: o.onText && ((t) => o.onText!(s ? s.restorePartial(t) : t)) });
  const text = s ? s.restore(raw) : raw;
  if (key) void keepAnswer(key, text, provider);
  return { text, provider, kept: s?.total ?? 0 };
}

async function fetchText(body: object, o: { onText?: (text: string) => void; signal?: AbortSignal }): Promise<{ text: string; provider: Provider }> {
  const r = await send(body, o.signal);
  const provider = providerOf(r);
  if (!r.body) return { text: await r.text(), provider };
  const reader = r.body.pipeThrough(new TextDecoderStream()).getReader();
  let text = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    text += value;
    o.onText?.(text);
  }
  if (!text.trim()) throw new CloudUnavailable("empty reply");
  return { text, provider };
}

// Every string in a reply, with the real values back.
const restoreAll = (v: unknown, s: Scrubber): unknown =>
  typeof v === "string" ? s.restore(v) : Array.isArray(v) ? v.map((x) => restoreAll(x, s)) : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, restoreAll(x, s)])) : v;

export async function cloudJson<T>(body: Record<string, unknown>, o: { signal?: AbortSignal; scrub?: Scrub } = {}): Promise<{ data: T; provider: Provider; kept: number }> {
  const s = scrubberOf(o.scrub);
  const sent = scrubBody(body, s);
  const key = await keyOf(body, s);
  const cached = key && (await keptAnswer(key));
  if (cached) return { data: JSON.parse(cached.value) as T, provider: known(cached.provider), kept: s?.total ?? 0 };
  const r = await send(sent, o.signal);
  const raw = (await r.json()) as T;
  const data = (s ? restoreAll(raw, s) : raw) as T;
  const provider = providerOf(r);
  if (key) void keepAnswer(key, JSON.stringify(data), provider);
  return { data, provider, kept: s?.total ?? 0 };
}

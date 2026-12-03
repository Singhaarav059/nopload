"use client";

import { useEffect, useRef, useState } from "react";
import { Copy, Globe, Loader2, Send, Square } from "lucide-react";
import type { KitTool, Out } from "@/lib/kit/types";
import { bytes } from "@/lib/kit/types";
import { Result } from "../KitWorkspace";

const METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"] as const;
type Method = (typeof METHODS)[number];
type BodyKind = "none" | "json" | "form" | "text";
type Saved = { method: Method; url: string; headers: string; body: string; kind: BodyKind };
const HISTORY = "nopload:http-client";
const CONTENT_TYPE: Record<BodyKind, string> = { none: "", json: "application/json", form: "application/x-www-form-urlencoded", text: "text/plain" };

const parseHeaders = (s: string) => s.split("\n").map((l) => l.trim()).filter((l) => l && !l.startsWith("#")).map((l) => { const i = l.indexOf(":"); return i > 0 ? [l.slice(0, i).trim(), l.slice(i + 1).trim()] as [string, string] : null; }).filter((x): x is [string, string] => !!x);
const SECRET = /^(authorization|proxy-authorization|cookie|x-api-key|api-key|apikey|x-auth-token|x-access-token|x-csrf-token|x-xsrf-token)$|token|secret|password|api[-_]?key/i;
const scrub = (headers: string) => headers.split(/\r?\n/).map((l) => (l.includes(":") && SECRET.test(l.split(":")[0].trim()) ? `${l.split(":")[0]}: ` : l)).join("\n");
// Entries saved before secrets were blanked get blanked when read.
const readHistory = (): Saved[] => { try { return (JSON.parse(localStorage.getItem(HISTORY) ?? "[]") as Saved[]).map((x) => ({ ...x, headers: scrub(String(x.headers ?? "")) })); } catch { return []; } };

// Send an HTTP request from this tab and read the answer. This is the one
// page on the site allowed to contact other sites (security-exceptions.json),
// and only the address typed here, only when Send is pressed.
export default function HttpClient({ tool }: { tool: KitTool }) {
  const [method, setMethod] = useState<Method>("GET");
  const [url, setUrl] = useState("https://httpbin.org/get");
  const [headers, setHeaders] = useState("Accept: application/json");
  const [kind, setKind] = useState<BodyKind>("none");
  const [body, setBody] = useState("");
  const [timeout, setTimeoutS] = useState(30);
  const [busy, setBusy] = useState(false);
  const [out, setOut] = useState<Out | null>(null);
  const [history, setHistory] = useState<Saved[]>([]);
  const [copied, setCopied] = useState(false);
  const abort = useRef<AbortController | null>(null);

  useEffect(() => { Promise.resolve().then(() => setHistory(readHistory())); }, []);
  const hasBody = !["GET", "HEAD"].includes(method) && kind !== "none";

  function curl() {
    const q = (s: string) => `'${s.replace(/'/g, `'\\''`)}'`;
    const h = parseHeaders(headers);
    if (hasBody && CONTENT_TYPE[kind] && !h.some(([k]) => k.toLowerCase() === "content-type")) h.push(["Content-Type", CONTENT_TYPE[kind]]);
    return [`curl -X ${method} ${q(url)}`, ...h.map(([k, v]) => `-H ${q(`${k}: ${v}`)}`), ...(hasBody ? [`--data-raw ${q(body)}`] : [])].join(" \\\n  ");
  }

  async function send() {
    let target: URL;
    try { target = new URL(url.trim()); } catch { setOut({ error: "That isn't a full address. Start it with https://" }); return; }
    if (!/^https?:$/.test(target.protocol)) { setOut({ error: "Only http and https addresses can be requested." }); return; }
    if (target.protocol === "http:" && !/^(localhost|127\.0\.0\.1)$/.test(target.hostname)) { setOut({ error: "Plain http only works for localhost. Use https for other sites." }); return; }
    if (hasBody && kind === "json") { try { JSON.parse(body); } catch (e) { setOut({ error: `The JSON body isn't valid: ${(e as Error).message}` }); return; } }

    const h = new Headers();
    try { for (const [k, v] of parseHeaders(headers)) h.append(k, v); } catch (e) { setOut({ error: `A header isn't valid: ${(e as Error).message}` }); return; }
    if (hasBody && CONTENT_TYPE[kind] && !h.has("content-type")) h.set("Content-Type", CONTENT_TYPE[kind]);

    // History lives in localStorage, so secrets stay out of it: credential
    // headers are kept by name with the value blanked, and so is a user:password
    // in the address. The request itself still sends them.
    const safeUrl = new URL(target.href); safeUrl.username = ""; safeUrl.password = "";
    const saved: Saved = { method, url: safeUrl.href, headers: scrub(headers), body, kind };
    const next = [saved, ...history.filter((x) => !(x.method === saved.method && x.url === saved.url))].slice(0, 12);
    setHistory(next); try { localStorage.setItem(HISTORY, JSON.stringify(next)); } catch { /* private mode */ }

    const ctl = (abort.current = new AbortController()), timer = setTimeout(() => ctl.abort(new DOMException("timeout", "TimeoutError")), timeout * 1000);
    setBusy(true); setOut(null);
    const t0 = performance.now();
    try {
      const res = await fetch(target, { method, headers: h, body: hasBody ? body : undefined, signal: ctl.signal, credentials: "omit", cache: "no-store", redirect: "follow", referrerPolicy: "no-referrer" });
      const blob = await res.blob(), ms = performance.now() - t0;
      const type = res.headers.get("content-type") ?? blob.type ?? "";
      const head: [string, string][] = []; res.headers.forEach((v, k) => head.push([k, v]));
      const parts: Out[] = [
        { stats: [["Status", `${res.status} ${res.statusText}`.trim()], ["Time", `${Math.round(ms)} ms`], ["Size", bytes(blob.size)], ["Type", type.split(";")[0] || "—"], ...(res.redirected ? [["Final address", res.url] as [string, string]] : [])] },
      ];
      const ext = /json/.test(type) ? "json" : /html/.test(type) ? "html" : /xml/.test(type) ? "xml" : /^text\//.test(type) ? "txt" : "bin";
      if (method !== "HEAD" && blob.size) {
        if (/^image\//.test(type)) parts.push({ image: blob, name: `response.${type.split("/")[1].split(/[;+]/)[0]}` });
        else if (/json|text|xml|javascript|html|csv|yaml/.test(type) || !type) {
          let text = await blob.text();
          if (ext === "json") try { text = JSON.stringify(JSON.parse(text), null, 2); } catch { /* not JSON after all */ }
          parts.push({ text: text.length > 2_000_000 ? `${text.slice(0, 2_000_000)}\n… (cut at 2 MB; download for the rest)` : text, lang: ext === "txt" ? undefined : ext, name: `response.${ext}` });
        } else parts.push({ files: [{ name: `response.${ext}`, blob }], note: `${bytes(blob.size)} of ${type}` });
      }
      parts.push({ table: { head: ["Response header", "Value"], rows: head.length ? head : [["(none the server lets a page read)", ""]] } });
      setOut({ parts });
    } catch (e) {
      const err = e as Error, why = ctl.signal.reason as Error | undefined;
      setOut({ error: why?.name === "TimeoutError" ? `No answer within ${timeout} seconds.` : err.name === "AbortError" ? "Stopped." : `The request didn't go through. Usually the server doesn't allow requests from web pages (CORS: it has to send Access-Control-Allow-Origin), or it can't be reached. curl or Postman can still call it; use "Copy as cURL". (${err.message})` });
    } finally { clearTimeout(timer); setBusy(false); abort.current = null; }
  }

  return (
    <div className="grid gap-4">
      <p className="card flex items-start gap-3 p-4 text-[14px] text-muted"><Globe size={18} className="mt-0.5 shrink-0" aria-hidden />This is the only Nopload page that may contact other sites: it sends exactly the request below, to the address below, when you press Send. No cookies are sent. The privacy chip counts it.</p>
      <form className="grid gap-3" onSubmit={(e) => { e.preventDefault(); if (!busy) void send(); }}>
        <div className="flex flex-wrap gap-2">
          <label className="sr-only" htmlFor="http-method">Method</label>
          <select id="http-method" className="field w-28 font-mono" value={method} onChange={(e) => setMethod(e.target.value as Method)}>{METHODS.map((m) => <option key={m}>{m}</option>)}</select>
          <label className="sr-only" htmlFor="http-url">Address</label>
          <input id="http-url" className="field min-w-0 flex-1 font-mono" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://api.example.com/items" spellCheck={false} autoComplete="off" inputMode="url" />
          {busy ? <button type="button" className="btn" onClick={() => abort.current?.abort()}><Square size={16} />Stop</button> : <button type="submit" className="btn btn-primary"><Send size={16} />Send</button>}
        </div>
        <div className="grid gap-3 lg:grid-cols-2">
          <label className="grid gap-1 text-[13px] font-medium text-muted">Headers, one per line<textarea className="field min-h-[120px] font-mono text-[13px]" value={headers} onChange={(e) => setHeaders(e.target.value)} placeholder={"Authorization: Bearer …\nAccept: application/json"} spellCheck={false} /></label>
          <div className="grid gap-1 text-[13px] font-medium text-muted">
            <div className="flex items-center justify-between gap-2"><span>Body</span>
              <select aria-label="Body type" className="field h-8 w-auto py-0 text-[13px]" value={kind} onChange={(e) => setKind(e.target.value as BodyKind)}><option value="none">None</option><option value="json">JSON</option><option value="form">Form (urlencoded)</option><option value="text">Text</option></select>
            </div>
            <textarea aria-label="Body" className="field min-h-[120px] font-mono text-[13px] disabled:opacity-50" value={body} onChange={(e) => setBody(e.target.value)} disabled={kind === "none" || method === "GET" || method === "HEAD"} placeholder={kind === "json" ? '{ "name": "value" }' : kind === "form" ? "name=value&other=1" : ""} spellCheck={false} />
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <label className="flex items-center gap-2 text-[14px] text-muted">Time limit<select className="field h-9 w-auto py-0" value={timeout} onChange={(e) => setTimeoutS(+e.target.value)}>{[10, 30, 60, 120].map((s) => <option key={s} value={s}>{s} s</option>)}</select></label>
          <button type="button" className="btn" onClick={() => { void navigator.clipboard?.writeText(curl()); setCopied(true); setTimeout(() => setCopied(false), 1200); }}><Copy size={16} />{copied ? "Copied" : "Copy as cURL"}</button>
          {history.length > 0 && (
            <label className="flex min-w-0 items-center gap-2 text-[14px] text-muted">Recent<select className="field h-9 min-w-0 max-w-[340px] py-0" value="" onChange={(e) => { const s = history[+e.target.value]; if (s) { setMethod(s.method); setUrl(s.url); setHeaders(s.headers); setBody(s.body); setKind(s.kind); } }}><option value="">Pick a past request…</option>{history.map((s, i) => <option key={i} value={i}>{s.method} {s.url}</option>)}</select></label>
          )}
        </div>
      </form>
      <section aria-live="polite" aria-busy={busy} className="min-w-0">
        {busy && <div className="grid place-items-center p-6"><Loader2 className="animate-spin text-muted" /></div>}
        {out && <Result out={out} tool={tool} />}
      </section>
    </div>
  );
}

"use client";

import { useEffect, useRef, useState } from "react";
import { SecondsField } from "./SecondsField";
import { ClipboardPaste, Copy, Globe, Loader2, Send, Square } from "lucide-react";
import { parseCurl } from "@/lib/kit/developer";
import type { KitTool, Out } from "@/lib/kit/types";
import { bytes } from "@/lib/kit/types";
import { Result } from "../KitWorkspace";
import { useKitT } from "../words";

const METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"] as const;
type Method = (typeof METHODS)[number];
type BodyKind = "none" | "json" | "form" | "text";
type Auth = "none" | "bearer" | "basic" | "key";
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
  const t = useKitT();
  const [method, setMethod] = useState<Method>("GET");
  const [url, setUrl] = useState("https://httpbin.org/get");
  const [headers, setHeaders] = useState("Accept: application/json");
  const [kind, setKind] = useState<BodyKind>("none");
  const [body, setBody] = useState("");
  const [timeout, setTimeoutS] = useState(30);
  // Sign-in details are added to the request when it's sent and never saved.
  const [auth, setAuth] = useState<Auth>("none");
  const [token, setToken] = useState("");
  const [user, setUser] = useState("");
  const [pass, setPass] = useState("");
  const [keyName, setKeyName] = useState("X-API-Key");
  const [keyIn, setKeyIn] = useState<"header" | "query">("header");
  const [follow, setFollow] = useState(true);
  const [importing, setImporting] = useState(false);
  const [curlText, setCurlText] = useState("");
  const [busy, setBusy] = useState(false);
  const [out, setOut] = useState<Out | null>(null);
  const [history, setHistory] = useState<Saved[]>([]);
  const [copied, setCopied] = useState(false);
  const abort = useRef<AbortController | null>(null);

  useEffect(() => { Promise.resolve().then(() => setHistory(readHistory())); }, []);
  const hasBody = !["GET", "HEAD"].includes(method) && kind !== "none";

  const authHeader = (): [string, string] | null =>
    auth === "bearer" && token.trim() ? ["Authorization", `Bearer ${token.trim()}`]
    : auth === "basic" && (user || pass) ? ["Authorization", `Basic ${btoa(unescape(encodeURIComponent(`${user}:${pass}`)))}`]
    : auth === "key" && keyIn === "header" && keyName.trim() && token ? [keyName.trim(), token] : null;
  const withKey = (u: string) => { if (auth !== "key" || keyIn !== "query" || !keyName.trim() || !token) return u; try { const x = new URL(u.trim()); x.searchParams.set(keyName.trim(), token); return x.href; } catch { return u; } };

  function importCurl() {
    try {
      const r = parseCurl(curlText);
      if (!r.url) { setOut({ error: t("That command has no address in it.") }); return; }
      setMethod((METHODS as readonly string[]).includes(r.method) ? (r.method as Method) : "GET");
      setUrl(r.url);
      const auth0 = r.headers.find(([k]) => k.toLowerCase() === "authorization");
      const rest = r.headers.filter((h) => h !== auth0);
      const ct = rest.find(([k]) => k.toLowerCase() === "content-type")?.[1] ?? "";
      setHeaders(rest.map(([k, v]) => `${k}: ${v}`).join("\n"));
      if (auth0 && /^bearer /i.test(auth0[1])) { setAuth("bearer"); setToken(auth0[1].slice(7)); }
      else if (auth0 && /^basic /i.test(auth0[1])) { try { const [u, ...p] = atob(auth0[1].slice(6)).split(":"); setAuth("basic"); setUser(u); setPass(p.join(":")); } catch { setHeaders((h) => `${h}\nAuthorization: ${auth0[1]}`); } }
      else if (auth0) setHeaders((h) => `${h}\nAuthorization: ${auth0[1]}`);
      setBody(r.body ?? "");
      setKind(r.body === undefined ? "none" : /json/.test(ct) || /^\s*[[{]/.test(r.body) ? "json" : /urlencoded/.test(ct) || /^[\w.%-]+=/.test(r.body) ? "form" : "text");
      setImporting(false); setCurlText(""); setOut(null);
    } catch (e) { setOut({ error: t("That command couldn't be read: {why}", { why: (e as Error).message }) }); }
  }

  function curl() {
    const q = (s: string) => `'${s.replace(/'/g, `'\\''`)}'`;
    const h = parseHeaders(headers);
    const a = authHeader(); if (a) h.push(a);
    if (hasBody && CONTENT_TYPE[kind] && !h.some(([k]) => k.toLowerCase() === "content-type")) h.push(["Content-Type", CONTENT_TYPE[kind]]);
    return [`curl${follow ? " -L" : ""} -X ${method} ${q(withKey(url))}`, ...h.map(([k, v]) => `-H ${q(`${k}: ${v}`)}`), ...(hasBody ? [`--data-raw ${q(body)}`] : [])].join(" \\\n  ");
  }

  async function send() {
    let target: URL;
    try { target = new URL(withKey(url)); } catch { setOut({ error: t("That isn't a full address. Start it with https://") }); return; }
    if (!/^https?:$/.test(target.protocol)) { setOut({ error: t("Only http and https addresses can be requested.") }); return; }
    if (target.protocol === "http:" && !/^(localhost|127\.0\.0\.1)$/.test(target.hostname)) { setOut({ error: t("Plain http only works for localhost. Use https for other sites.") }); return; }
    if (hasBody && kind === "json") { try { JSON.parse(body); } catch (e) { setOut({ error: t("The JSON body isn't valid: {why}", { why: (e as Error).message }) }); return; } }

    const h = new Headers();
    try { for (const [k, v] of parseHeaders(headers)) h.append(k, v); } catch (e) { setOut({ error: t("A header isn't valid: {why}", { why: (e as Error).message }) }); return; }
    if (hasBody && CONTENT_TYPE[kind] && !h.has("content-type")) h.set("Content-Type", CONTENT_TYPE[kind]);
    try { const a = authHeader(); if (a) h.set(a[0], a[1]); } catch { setOut({ error: t("The sign-in details have characters a header can't carry.") }); return; }

    // History lives in localStorage, so secrets stay out of it: credential
    // headers are kept by name with the value blanked, and so is a user:password
    // in the address. The request itself still sends them.
    const safeUrl = new URL(url.trim()); safeUrl.username = ""; safeUrl.password = "";
    const saved: Saved = { method, url: safeUrl.href, headers: scrub(headers), body, kind };
    const next = [saved, ...history.filter((x) => !(x.method === saved.method && x.url === saved.url))].slice(0, 12);
    setHistory(next); try { localStorage.setItem(HISTORY, JSON.stringify(next)); } catch { /* private mode */ }

    const ctl = (abort.current = new AbortController()), timer = setTimeout(() => ctl.abort(new DOMException("timeout", "TimeoutError")), timeout * 1000);
    setBusy(true); setOut(null);
    const t0 = performance.now();
    try {
      const res = await fetch(target, { method, headers: h, body: hasBody ? body : undefined, signal: ctl.signal, credentials: "omit", cache: "no-store", redirect: follow ? "follow" : "manual", referrerPolicy: "no-referrer" });
      if (res.type === "opaqueredirect") { setOut({ stats: [[t("Status"), t("Redirect (not followed)")], [t("Time"), `${Math.round(performance.now() - t0)} ms`]] }); return; }
      const blob = await res.blob(), ms = performance.now() - t0;
      const type = res.headers.get("content-type") ?? blob.type ?? "";
      const head: [string, string][] = []; res.headers.forEach((v, k) => head.push([k, v]));
      const parts: Out[] = [
        { stats: [[t("Status"), `${res.status} ${res.statusText}`.trim()], [t("Time"), `${Math.round(ms)} ms`], [t("Size"), bytes(blob.size)], [t("Type"), type.split(";")[0] || "—"], ...(res.redirected ? [[t("Final address"), res.url] as [string, string]] : [])] },
      ];
      const ext = /json/.test(type) ? "json" : /html/.test(type) ? "html" : /xml/.test(type) ? "xml" : /^text\//.test(type) ? "txt" : "bin";
      if (method !== "HEAD" && blob.size) {
        if (/^image\//.test(type)) parts.push({ image: blob, name: `response.${type.split("/")[1].split(/[;+]/)[0]}` });
        else if (/json|text|xml|javascript|html|csv|yaml/.test(type) || !type) {
          let text = await blob.text();
          if (ext === "json") try { text = JSON.stringify(JSON.parse(text), null, 2); } catch { /* not JSON after all */ }
          parts.push({ text: text.length > 2_000_000 ? `${text.slice(0, 2_000_000)}\n${t("… (cut at 2 MB; download for the rest)")}` : text, lang: ext === "txt" ? undefined : ext, name: `response.${ext}` });
        } else parts.push({ files: [{ name: `response.${ext}`, blob }], note: t("{size} of {type}", { size: bytes(blob.size), type }) });
      }
      parts.push({ table: { head: [t("Response header"), t("Value")], rows: head.length ? head : [[t("(none the server lets a page read)"), ""]] } });
      setOut({ parts });
    } catch (e) {
      const err = e as Error, why = ctl.signal.reason as Error | undefined;
      setOut({ error: why?.name === "TimeoutError" ? t("{n|one:No answer within # second.|other:No answer within # seconds.}", { n: timeout }) : err.name === "AbortError" ? t("Stopped.") : t("The request didn't go through. Usually the server doesn't allow requests from web pages (CORS: it has to send Access-Control-Allow-Origin), or it can't be reached. curl or Postman can still call it; use “Copy as cURL”. ({why})", { why: err.message }) });
    } finally { clearTimeout(timer); setBusy(false); abort.current = null; }
  }

  return (
    <div className="grid gap-4">
      <p className="card flex items-start gap-3 p-4 text-[14px] text-muted"><Globe size={18} className="mt-0.5 shrink-0" aria-hidden />{t("This is the only AllKit page that may contact other sites: it sends exactly the request below, to the address below, when you press Send. No cookies are sent. The privacy chip counts it.")}</p>
      <form className="grid gap-3" onSubmit={(e) => { e.preventDefault(); if (!busy) void send(); }}>
        <div className="flex flex-wrap gap-2">
          <label className="sr-only" htmlFor="http-method">{t("Method")}</label>
          <select id="http-method" className="field w-28 flex-1 font-mono sm:flex-none" value={method} onChange={(e) => setMethod(e.target.value as Method)}>{METHODS.map((m) => <option key={m}>{m}</option>)}</select>
          <label className="sr-only" htmlFor="http-url">{t("Address")}</label>
          <input id="http-url" className="field order-first min-w-0 basis-full font-mono sm:order-none sm:basis-0 sm:flex-1" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://api.example.com/items" spellCheck={false} autoComplete="off" inputMode="url" />
          {busy ? <button type="button" className="btn" onClick={() => abort.current?.abort()}><Square size={16} />{t("Stop")}</button> : <button type="submit" className="btn btn-primary"><Send size={16} />{t("Send")}</button>}
        </div>
        <div className="grid gap-3 lg:grid-cols-2">
          <label className="grid gap-1 text-[13px] font-medium text-muted">{t("Headers, one per line")}<textarea className="field min-h-[120px] font-mono text-[13px]" value={headers} onChange={(e) => setHeaders(e.target.value)} placeholder={"Authorization: Bearer …\nAccept: application/json"} spellCheck={false} /></label>
          <div className="grid gap-1 text-[13px] font-medium text-muted">
            <div className="flex items-center justify-between gap-2"><span>{t("Body")}</span>
              <select aria-label={t("Body type")} className="field h-8 w-auto py-0 text-[13px]" value={kind} onChange={(e) => setKind(e.target.value as BodyKind)}><option value="none">{t("None")}</option><option value="json">JSON</option><option value="form">{t("Form (urlencoded)")}</option><option value="text">{t("Text")}</option></select>
            </div>
            <textarea aria-label={t("Body")} className="field min-h-[120px] font-mono text-[13px] disabled:opacity-50" value={body} onChange={(e) => setBody(e.target.value)} disabled={kind === "none" || method === "GET" || method === "HEAD"} placeholder={kind === "json" ? '{ "name": "value" }' : kind === "form" ? "name=value&other=1" : ""} spellCheck={false} />
          </div>
        </div>
        <div className="grid gap-2 rounded-xl border border-line p-3">
          <div className="flex flex-wrap items-center gap-2 text-[13px] font-medium text-muted">
            <label htmlFor="http-auth">{t("Sign-in")}</label>
            <select id="http-auth" className="field h-9 w-auto py-0 text-[14px]" value={auth} onChange={(e) => setAuth(e.target.value as Auth)}><option value="none">{t("None")}</option><option value="bearer">{t("Bearer token")}</option><option value="basic">{t("Basic (user and password)")}</option><option value="key">{t("API key")}</option></select>
            {auth !== "none" && <span className="text-[12px] font-normal">{t("Sent with this request only; never saved in Recent.")}</span>}
          </div>
          {auth === "bearer" && <input aria-label={t("Token")} type="password" className="field font-mono text-[13px]" value={token} onChange={(e) => setToken(e.target.value)} placeholder={t("Token")} autoComplete="off" spellCheck={false} />}
          {auth === "basic" && <div className="grid gap-2 sm:grid-cols-2"><input aria-label={t("User name")} className="field text-[14px]" value={user} onChange={(e) => setUser(e.target.value)} placeholder={t("User name")} autoComplete="off" /><input aria-label={t("Password")} type="password" className="field text-[14px]" value={pass} onChange={(e) => setPass(e.target.value)} placeholder={t("Password")} autoComplete="off" /></div>}
          {auth === "key" && <div className="grid gap-2 sm:grid-cols-[1fr_2fr_auto]"><input aria-label={t("Key name")} className="field font-mono text-[13px]" value={keyName} onChange={(e) => setKeyName(e.target.value)} placeholder="X-API-Key" spellCheck={false} /><input aria-label={t("Key value")} type="password" className="field font-mono text-[13px]" value={token} onChange={(e) => setToken(e.target.value)} placeholder={t("Key")} autoComplete="off" spellCheck={false} /><select aria-label={t("Send the key in")} className="field w-auto text-[14px]" value={keyIn} onChange={(e) => setKeyIn(e.target.value as "header" | "query")}><option value="header">{t("as a header")}</option><option value="query">{t("in the address")}</option></select></div>}
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <SecondsField label={t("Time limit")} value={timeout} set={setTimeoutS} presets={[10, 30, 60, 120]} min={1} max={3600} className="field h-9 w-28 py-0 tabular" />
          <label className="flex items-center gap-2 text-[14px] text-muted"><input type="checkbox" checked={follow} onChange={(e) => setFollow(e.target.checked)} />{t("Follow redirects")}</label>
          <button type="button" className="btn" aria-expanded={importing} onClick={() => setImporting((v) => !v)}><ClipboardPaste size={16} />{t("Paste cURL")}</button>
          <button type="button" className="btn" onClick={() => { void navigator.clipboard?.writeText(curl()); setCopied(true); setTimeout(() => setCopied(false), 1200); }}><Copy size={16} />{copied ? t("Copied") : t("Copy as cURL")}</button>
          {history.length > 0 && (
            <label className="flex min-w-0 items-center gap-2 text-[14px] text-muted">{t("Recent")}<select className="field h-9 min-w-0 max-w-[340px] py-0" value="" onChange={(e) => { const s = history[+e.target.value]; if (s) { setMethod(s.method); setUrl(s.url); setHeaders(s.headers); setBody(s.body); setKind(s.kind); } }}><option value="">{t("Pick a past request…")}</option>{history.map((s, i) => <option key={i} value={i}>{s.method} {s.url}</option>)}</select></label>
          )}
        </div>
        {importing && (
          <div className="grid gap-2">
            <label className="grid gap-1 text-[13px] font-medium text-muted">{t("A curl command (from browser dev tools, docs or Postman)")}<textarea className="field min-h-[96px] font-mono text-[13px]" value={curlText} onChange={(e) => setCurlText(e.target.value)} placeholder={"curl -X POST 'https://api.example.com/items' -H 'Content-Type: application/json' -d '{\"a\":1}'"} spellCheck={false} autoFocus /></label>
            <div className="flex gap-2"><button type="button" className="btn btn-primary" onClick={importCurl} disabled={!curlText.trim()}>{t("Fill in the request")}</button><button type="button" className="btn" onClick={() => setImporting(false)}>{t("Cancel")}</button></div>
          </div>
        )}
      </form>
      <section aria-live="polite" aria-busy={busy} className="min-w-0">
        {busy && <div className="grid place-items-center p-6"><Loader2 className="animate-spin text-muted" /></div>}
        {out && <Result out={out} tool={tool} />}
      </section>
    </div>
  );
}

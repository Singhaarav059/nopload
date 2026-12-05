"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Download, Play, RotateCcw, Trash2 } from "lucide-react";
import type { KitTool } from "@/lib/kit/types";
import { useKitT } from "../words";

// Code runs in an iframe with sandbox="allow-scripts" and no allow-same-origin, so it
// gets an opaque origin: no access to this page, its storage, or cookies. The frame
// inherits this site's CSP, so it can't fetch from other sites either.

type Tab = "html" | "css" | "js";
const START: Record<string, Record<Tab, string>> = {
  "html-playground": {
    html: `<main>\n  <h1>Hello</h1>\n  <p>Edit the HTML, CSS and JavaScript. The preview updates as you type.</p>\n  <button id="go">Click me</button>\n</main>`,
    css: `body { font: 18px/1.5 system-ui, sans-serif; padding: 2rem; color: #1f2937; }\nh1 { color: #7c3aed; }\nbutton { font: inherit; padding: .5rem 1rem; border-radius: 999px; border: 0; background: #7c3aed; color: white; }`,
    js: `let n = 0;\n// "?." keeps the sample quiet once you replace the HTML.\ndocument.getElementById("go")?.addEventListener("click", () => {\n  n++;\n  console.log("clicked", n, "times");\n});`,
  },
  "css-playground": {
    html: `<div class="card">\n  <h2>Card title</h2>\n  <p>Style me.</p>\n</div>`,
    css: `body { display: grid; place-items: center; min-height: 90vh; font-family: system-ui; background: #f5f3ff; }\n.card {\n  padding: 2rem;\n  border-radius: 24px;\n  background: white;\n  box-shadow: 0 20px 40px -20px rgb(124 58 237 / .4);\n  transition: transform .2s;\n}\n.card:hover { transform: translateY(-4px) rotate(-1deg); }`,
    js: "",
  },
  "javascript-playground": {
    html: "",
    css: "",
    js: `// console.log, console.table and errors appear below.\nconst nums = Array.from({ length: 10 }, (_, i) => i * i);\nconsole.log(nums);\nconsole.table(nums.map((n, i) => ({ i, square: n })));\nconsole.log(new Intl.NumberFormat("en-IN").format(12345678.9));`,
  },
};

const BRIDGE = `<script>(()=>{const s=(t,a)=>{try{parent.postMessage({__kit:1,t,a:a.map(x=>{try{return typeof x==="string"?x:x instanceof Error?x.stack||String(x):JSON.stringify(x,(k,v)=>typeof v==="bigint"?v+"n":v===undefined?"undefined":typeof v==="function"?"ƒ "+(v.name||"anonymous"):v,2)??String(x)}catch{return String(x)}})},"*")}catch{}};for(const t of ["log","info","warn","error","debug"]){const o=console[t];console[t]=(...a)=>{s(t,a);o.apply(console,a)}}console.table=(d)=>s("table",[d]);addEventListener("error",e=>s("error",[e.message+(e.lineno?" (line "+e.lineno+")":"")]));addEventListener("unhandledrejection",e=>s("error",["Unhandled promise rejection: "+(e.reason&&e.reason.message||e.reason)]));})()<\/script>`;

const doc = (c: Record<Tab, string>) =>
  `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">${BRIDGE}<style>${c.css}</style></head><body>${c.html}<script>${c.js.replace(/<\/script/gi, "<\\/script")}\n<\/script></body></html>`;

type Line = { t: string; a: string[] };

export default function Playground({ tool }: { tool: KitTool }) {
  const t = useKitT();
  const key = `nopload:kit:play:${tool.slug}`;
  const start = START[tool.slug] ?? START["html-playground"];
  const [code, setCode] = useState<Record<Tab, string>>(() => { try { const s = JSON.parse(localStorage.getItem(key) ?? "null"); if (s?.html !== undefined) return s; } catch { /* none */ } return start; });
  const [tab, setTab] = useState<Tab>(tool.slug === "css-playground" ? "css" : tool.slug === "javascript-playground" ? "js" : "html");
  const [auto, setAuto] = useState(tool.slug !== "javascript-playground");
  const [src, setSrc] = useState(() => doc(code));
  const [lines, setLines] = useState<Line[]>([]);
  const frame = useRef<HTMLIFrameElement>(null);

  useEffect(() => { try { localStorage.setItem(key, JSON.stringify(code)); } catch { /* private mode */ } }, [key, code]);
  useEffect(() => {
    if (!auto) return;
    const h = setTimeout(() => { setLines([]); setSrc(doc(code)); }, 400);
    return () => clearTimeout(h);
  }, [code, auto]);
  useEffect(() => {
    const on = (e: MessageEvent) => {
      if (e.source !== frame.current?.contentWindow || !e.data?.__kit) return;
      setLines((l) => [...l, { t: e.data.t, a: e.data.a }].slice(-300));
    };
    window.addEventListener("message", on);
    return () => window.removeEventListener("message", on);
  }, []);
  const run = () => { setLines([]); setSrc(doc(code) + `<!-- ${Math.random()} -->`); };
  const tabs = useMemo(() => (tool.slug === "javascript-playground" ? (["js", "html", "css"] as Tab[]) : (["html", "css", "js"] as Tab[])), [tool.slug]);
  const names: Record<Tab, string> = { html: "HTML", css: "CSS", js: "JavaScript" };
  const download = () => { const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([doc(code).replace(BRIDGE, "")], { type: "text/html" })); a.download = "playground.html"; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); };
  const color: Record<string, string> = { error: "text-[#b91c1c]", warn: "text-[#a16207]" };

  return (
    <div className="grid gap-4">
      <div className="grid gap-4 lg:grid-cols-2">
        <div className="card flex min-w-0 flex-col p-3">
          <div className="mb-2 flex flex-wrap items-center gap-2" role="tablist">
            {tabs.map((x) => <button key={x} role="tab" aria-selected={tab === x} type="button" onClick={() => setTab(x)} className={`pill h-8 px-3 ${tab === x ? "bg-brand text-brand-ink" : ""}`}>{names[x]}{code[x].trim() ? "" : " ·"}</button>)}
          </div>
          <textarea
            aria-label={t("{x} code", { x: names[tab] })}
            value={code[tab]}
            onChange={(e) => setCode({ ...code, [tab]: e.target.value })}
            onKeyDown={(e) => {
              if (e.key === "Tab" && !e.shiftKey) { e.preventDefault(); const el = e.currentTarget, a = el.selectionStart, b = el.selectionEnd, v = el.value; setCode({ ...code, [tab]: v.slice(0, a) + "  " + v.slice(b) }); requestAnimationFrame(() => { el.selectionStart = el.selectionEnd = a + 2; }); }
              if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) { e.preventDefault(); run(); }
            }}
            spellCheck={false}
            className="field min-h-[420px] flex-1 resize-y font-mono text-[13px] leading-relaxed"
          />
        </div>
        <div className="card flex min-w-0 flex-col overflow-hidden p-0">
          <iframe ref={frame} title={t("Preview")} sandbox="allow-scripts allow-modals" srcDoc={src} className="min-h-[420px] w-full flex-1 bg-white" />
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className="btn btn-primary" onClick={run}><Play size={16} />{t("Run")} <span className="text-[12px] font-normal">Ctrl/⌘ Enter</span></button>
        <label className="flex h-10 items-center gap-2 px-2 text-[15px]"><input type="checkbox" checked={auto} onChange={(e) => setAuto(e.target.checked)} />{t("Update as I type")}</label>
        <button type="button" className="btn" onClick={download}><Download size={16} />{t("Save as .html")}</button>
        <button type="button" className="btn" onClick={() => { setCode(start); setLines([]); setSrc(doc(start)); }}><RotateCcw size={16} />{t("Start over")}</button>
      </div>
      <section aria-live="polite" className="card p-0">
        <div className="flex items-center justify-between border-b border-line px-4 py-2 text-[13px] font-medium text-muted">{t("Console")}<button type="button" className="icon-btn h-7 w-7" aria-label={t("Clear console")} onClick={() => setLines([])}><Trash2 size={14} /></button></div>
        <div className="max-h-[320px] overflow-auto p-2 font-mono text-[13px]">
          {lines.length === 0 ? <div className="p-2 text-muted">{t("Nothing logged yet.")}</div> : lines.map((l, i) => (
            <div key={i} className={`border-b border-line/60 px-2 py-1 whitespace-pre-wrap ${color[l.t] ?? ""}`}>
              {l.t === "table" ? <ConsoleTable json={l.a[0]} /> : l.a.join(" ")}
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}

function ConsoleTable({ json }: { json: string }) {
  let rows: Record<string, unknown>[] = [];
  try { const d = JSON.parse(json); rows = (Array.isArray(d) ? d : Object.values(d)).map((r) => (r && typeof r === "object" ? r : { value: r })); } catch { return <>{json}</>; }
  const cols = [...new Set(rows.flatMap((r) => Object.keys(r)))];
  return <table className="my-1 text-[12px]"><thead><tr><th className="pe-4 text-left text-muted">(index)</th>{cols.map((c) => <th key={c} className="pe-4 text-left text-muted">{c}</th>)}</tr></thead><tbody>{rows.map((r, i) => <tr key={i}><td className="pe-4">{i}</td>{cols.map((c) => <td key={c} className="pe-4">{typeof r[c] === "object" ? JSON.stringify(r[c]) : String(r[c] ?? "")}</td>)}</tr>)}</tbody></table>;
}

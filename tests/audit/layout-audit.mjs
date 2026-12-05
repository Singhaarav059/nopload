// Layout audit over every route: things that move on interaction, panels
// outside the viewport or their container, core controls that need a page
// scroll, phone problems (360x700) and editors that don't fit.
//
//   node scripts/serve-static.mjs out 3202 &      (a static build of the site)
//   node tests/audit/layout-audit.mjs              all routes at d1000 + m360, editors also at d1440 + d1440t
//   node tests/audit/layout-audit.mjs --only merge-pdf,json-formatter --views d1000
//   node tests/audit/layout-audit.mjs --report     regroup tests/audit/out/*.jsonl into summary.json only
//
// Flags: --base URL (default http://localhost:3202), --concurrency N (3),
// --views d1000,m360,d1440,d1440t, --only slug,slug, --limit N, --fresh (ignore
// earlier results), --no-run (skip pressing the tool's button).
//
// Per route and viewport it loads the page, then: (1) adds input — the page's
// "Try a sample", else a fixture through the file input (tests/qa/fixtures.mjs,
// picked like tests/qa/lib/kitplan.mjs), else the text box's Sample / typed
// text; (2) changes the first option; (3) in editors, clicks a toolbar button
// and the stage; (4) presses the tool's main button. Around each step it reads
// the browser's layout-shift entries and the document-space boxes of every
// visible control, so a control that moves is caught even when the shift is
// "expected" (hadRecentInput). After each step it records where the template's
// core controls are (inside the viewport, or how far below the fold — both as
// the page leaves it and with the workspace scrolled to just under the header),
// elements that stick out of the viewport or their card, fixed/sticky bars and
// what they cover. Results: tests/audit/out/<view>.jsonl (one line per route),
// tests/audit/out/summary.json (findings grouped by root cause: template +
// selector), both git-ignored.
import pw from "playwright-core";
import { appendFileSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync, rmSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { requireChrome } from "../lib/chrome.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "../..");
const OUT = join(root, "tests/audit/out");
const arg = (name, fallback) => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? process.argv[i + 1] : fallback; };
const flag = (name) => process.argv.includes(`--${name}`);
const BASE = arg("base", process.env.BASE_URL ?? "http://localhost:3202");
const CONC = +arg("concurrency", 3);
const VIEWS = {
  d1000: { width: 1000, height: 650 },
  m360: { width: 360, height: 700, isMobile: true, hasTouch: true, deviceScaleFactor: 2 },
  d1440: { width: 1440, height: 900 },
  d1440t: { width: 1440, height: 1200 },
};
const EDITOR_ONLY = new Set(["d1440", "d1440t"]);

// ---------- what each route is (from the source, so the audit needs no build step) ----------

function sourceMaps() {
  const tools = readFileSync(join(root, "src/lib/tools.ts"), "utf8");
  const mainMode = {};
  for (const m of tools.matchAll(/id: "([A-Za-z0-9]+)", slug: "([a-z0-9-]+)"[^\n]*?mode: "([a-z]+)"/g)) mainMode[m[2]] = { id: m[1], mode: m[3] };
  const kitCustom = {}, kitInteractive = {};
  const dir = join(root, "src/lib/kit");
  const aliases = [];
  for (const f of readdirSync(dir).filter((x) => x.endsWith(".ts"))) {
    const text = readFileSync(join(dir, f), "utf8");
    // const ie0 = IMAGE_TOOLS.find((t) => t.slug === "image-editor")!; … aliasOf(ie0, "screenshot-editor", …)
    const vars = Object.fromEntries([...text.matchAll(/const (\w+) = \w+\.find\(\(t\) => t\.slug === "([a-z0-9-]+)"\)/g)].map((m) => [m[1], m[2]]));
    for (const m of text.matchAll(/aliasOf\((\w+), "([a-z0-9-]+)"/g)) if (vars[m[1]]) aliases.push([m[2], vars[m[1]]]);
    for (const line of text.split("\n")) {
      const slug = line.match(/slug: "([a-z0-9-]+)"/)?.[1];
      if (!slug) continue;
      const c = line.match(/custom: "([a-z]+)"/)?.[1];
      if (c) kitCustom[slug] = c;
      if (/\bbox: [{x]/.test(line) && !/box: x\.box/.test(line)) kitInteractive[slug] = "cropbox";
      if (/\bwave: [{x]/.test(line) && !/wave: x\.wave/.test(line)) kitInteractive[slug] = "wave";
    }
  }
  for (const [alias, of] of aliases) { if (kitCustom[of]) kitCustom[alias] = kitCustom[of]; if (kitInteractive[of]) kitInteractive[alias] = kitInteractive[of]; }
  return { mainMode, kitCustom, kitInteractive };
}
const SRC = sourceMaps();
const EDITOR_MODES = new Set(["editor", "pages", "view", "scan", "compare", "chat", "listen"]);
const srcOf = (slug) => (SRC.mainMode[slug] ? { kind: "main", ...SRC.mainMode[slug] } : SRC.kitCustom[slug] ? { kind: "kit-custom", custom: SRC.kitCustom[slug] } : SRC.kitInteractive[slug] ? { kind: "kit-generic", interactive: SRC.kitInteractive[slug] } : null);
const isEditorRoute = (slug) => EDITOR_MODES.has(SRC.mainMode[slug]?.mode) || !!SRC.kitCustom[slug] || !!SRC.kitInteractive[slug];

// ---------- fixtures ----------

let FX, defaultFiles;
async function fixtures() {
  const fx = await import("../qa/fixtures.mjs");
  await fx.makeFixtures();
  FX = fx.FX;
  defaultFiles = (await import("../qa/lib/kitplan.mjs")).defaultFiles;
}
const TEXT = (slug) => {
  if (/json/.test(slug)) return '{"b":2,"a":[1,2,{"c":null}],"name":"allkit","items":[{"x":1},{"x":2}]}';
  if (/csv/.test(slug)) return "name,age,city\nAda,36,London\nLin,29,Taipei\n";
  if (/html/.test(slug)) return "<div><h1>Hi</h1><p>Test paragraph</p></div>";
  if (/xml/.test(slug)) return "<root><a>1</a><b>two</b></root>";
  if (/yaml/.test(slug)) return "a: 1\nb:\n  - x\n  - y";
  if (/base64/.test(slug)) return "SGVsbG8gd29ybGQ=";
  if (/url/.test(slug)) return "https://example.com/a b?x=1&y=2";
  if (/sql/.test(slug)) return "select a,b from t where x=1 order by a";
  if (/css|js|javascript/.test(slug)) return "body{margin:0;color:red}";
  return "Hello world. The quick brown fox jumps over the lazy dog. 12345\nSecond line of sample text for the audit.";
};

// ---------- in-page probe (installed before any page script) ----------

function probe() {
  const LS = [];
  try {
    new PerformanceObserver((list) => {
      for (const e of list.getEntries()) LS.push({ t: e.startTime, v: e.value, input: e.hadRecentInput, src: (e.sources || []).map((s) => ({ node: s.node, p: s.previousRect, c: s.currentRect })) });
    }).observe({ type: "layout-shift", buffered: true });
  } catch { /* no layout-shift API */ }
  let lastMut = performance.now();
  const startMO = () => new MutationObserver(() => { lastMut = performance.now(); }).observe(document.documentElement, { subtree: true, childList: true, attributes: true, characterData: true });
  if (document.documentElement) startMO(); else addEventListener("DOMContentLoaded", startMO);

  const cls = (el) => (typeof el.className === "string" ? el.className : el.getAttribute?.("class") || "").trim().split(/\s+/).filter((c) => c && !/^(group|peer|transition|duration|ease|animate|hover:|focus|active:|aria-|data-|motion)/.test(c)).slice(0, 3);
  const one = (el) => {
    if (!el || el.nodeType !== 1) return "?";
    let s = el.tagName.toLowerCase();
    if (el.id && !/^_r_|^:r|\d{3,}/.test(el.id)) s += "#" + el.id;
    const c = cls(el); if (c.length) s += "." + c.join(".");
    for (const a of ["role", "aria-label", "data-view", "data-kit-tool", "data-stage", "data-sticky-action", "data-tray", "data-result", "type"]) {
      if (el.hasAttribute(a)) { const v = el.getAttribute(a); s += v && a !== "data-kit-tool" && a !== "aria-label" ? `[${a}="${v.slice(0, 24)}"]` : `[${a}]`; }
    }
    return s;
  };
  const path = (el, n = 3) => { const parts = []; for (let e = el, i = 0; e && e.nodeType === 1 && i < n && e !== document.body; e = e.parentElement, i++) parts.unshift(one(e)); return parts.join(" > "); };
  const vis = (el) => {
    if (!el || !el.isConnected) return false;
    const r = el.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) return false;
    const st = getComputedStyle(el);
    if (st.visibility === "hidden" || +st.opacity === 0) return false;
    if (st.clip === "rect(0px, 0px, 0px, 0px)" || (st.position === "absolute" && r.width <= 1)) return false;
    return !!el.offsetParent || st.position === "fixed" || st.position === "sticky";
  };
  const box = (el) => { const r = el.getBoundingClientRect(); return { x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height) }; };

  // Fixed/sticky things stuck to the top or bottom edge of the viewport right now.
  const bars = () => {
    const out = [];
    for (const el of document.querySelectorAll("body *")) {
      const p = getComputedStyle(el).position;
      if (p !== "fixed" && p !== "sticky") continue;
      if (!vis(el)) continue;
      const r = el.getBoundingClientRect();
      if (r.bottom <= 0 || r.top >= innerHeight || r.width < innerWidth * 0.4) continue;
      // Only the outermost bar.
      let inner = false; for (let a = el.parentElement; a && a !== document.body; a = a.parentElement) { const q = getComputedStyle(a).position; if ((q === "fixed" || q === "sticky") && vis(a)) { inner = true; break; } }
      if (inner) continue;
      // A full-screen overlay (viewer, dialog) is a mode, not a bar.
      if (r.height > innerHeight * 0.6 || el.matches("[role=dialog], dialog")) continue;
      let edge = null;
      if (p === "fixed") edge = r.top < innerHeight * 0.4 ? "top" : r.bottom > innerHeight * 0.6 ? "bottom" : null; // floating bars too (phone tab bar)
      else {
        // Sticky: only while stuck at its offset.
        const st = getComputedStyle(el), tv = parseFloat(st.top), bv = parseFloat(st.bottom);
        if (!isNaN(tv) && Math.abs(r.top - tv) < 2 && r.top < innerHeight * 0.4) edge = "top";
        else if (!isNaN(bv) && Math.abs(innerHeight - r.bottom - bv) < 2) edge = "bottom";
        else if (!isNaN(bv) && r.bottom > innerHeight * 0.6 && r.bottom <= innerHeight + 1 && document.documentElement.scrollHeight - scrollY - innerHeight > 4) {
          // Stuck above another fixed bar (sticky action over the phone tab bar): stuck if its natural spot is further down.
          edge = "bottom";
        }
      }
      if (!edge) continue;
      out.push({ sel: path(el, 2), pos: p, edge, ...box(el) });
    }
    return out;
  };
  const cover = () => {
    const b = bars();
    const top = Math.max(0, ...b.filter((x) => x.edge === "top").map((x) => x.y + x.h));
    const bottom = Math.max(0, ...b.filter((x) => x.edge === "bottom").map((x) => innerHeight - x.y));
    return { top, bottom, bars: b };
  };

  // The template's core controls.
  const firstVis = (sel, scope = document) => [...scope.querySelectorAll(sel)].find(vis) || null;
  const workspace = () => document.querySelector("[data-kit-tool]") || document.querySelector("[data-view]")?.parentElement || null;
  const template = () => {
    const k = document.querySelector("[data-kit-tool]");
    if (k) return k.classList.contains("kw") ? "kit-generic" : "kit-custom";
    if (document.querySelector("[data-view]")) return "main";
    return "page";
  };
  const core = () => {
    const t = template(), c = {};
    if (t === "main") {
      const v = document.querySelector("[data-view]");
      c.dropzone = firstVis(".dropzone", v);
      c.sample = firstVis("[data-try-sample]", v);
      c.files = firstVis("[data-files-heading]", v)?.closest(".card,section,div") || null;
      c.toolbar = firstVis(".sticky[class*='top-[72px]'], [role=toolbar]", v);
      c.stage = firstVis("[data-stage], canvas", v);
      c.options = firstVis("aside.card, [data-editor-options]", v);
      c.run = [...v.querySelectorAll("button.btn-primary, [data-sticky-action] button")].find((b) => vis(b) && !b.closest("[data-result]")) || null;
      c.download = [...v.querySelectorAll("[data-result] a[download], [data-result] button, [data-result] a, [data-result-gallery] button")].find((b) => vis(b) && /download|save|zip/i.test(b.textContent + (b.getAttribute("aria-label") || ""))) || null;
      c.result = firstVis("[data-result], [data-result-gallery]", v);
    } else if (t === "kit-generic") {
      const k = document.querySelector("[data-kit-tool]");
      c.input = firstVis(".kw-area textarea", k) || firstVis("[data-tray]", k) || firstVis(".kw-empty", k);
      c.convert = firstVis("[data-kit-convert]", k);
      c.options = firstVis(".kw-panel", k);
      c.run = firstVis(".kw-go, [data-kit-run]", k);
      c.cropbox = firstVis("[data-cropbox], [data-crop-box]", k);
      c.wave = firstVis("[data-wave]", k);
      const out = firstVis(".kw-out", k);
      c.result = out && out.children.length && out.getBoundingClientRect().height > 30 ? out : null;
      c.download = c.result ? [...c.result.querySelectorAll("a, button")].find((b) => vis(b) && /download|save|copy/i.test(b.textContent + (b.getAttribute("aria-label") || ""))) || null : null;
    } else if (t === "kit-custom") {
      const k = document.querySelector("[data-kit-tool]");
      c.toolbar = firstVis("[role=toolbar], [role=menubar], .toolbar, [class*='toolbar']", k);
      c.stage = firstVis("canvas, [data-stage], iframe, video, [contenteditable=true], table", k);
      c.primary = [...k.querySelectorAll("button.btn-primary")].find(vis) || null;
      c.lastControl = [...k.querySelectorAll("button, input, select, textarea")].filter(vis).sort((a, b) => b.getBoundingClientRect().bottom - a.getBoundingClientRect().bottom)[0] || null;
    }
    return c;
  };
  const pinned = (el) => { for (let a = el; a && a !== document.body; a = a.parentElement) { const p = getComputedStyle(a).position; if (p === "fixed" || p === "sticky") return true; } return false; };
  const where = (el, cov) => {
    if (!el) return null;
    const r = el.getBoundingClientRect();
    const pin = pinned(el);
    const top = pin ? 0 : cov.top, bottom = pin ? innerHeight : innerHeight - cov.bottom;
    const visH = Math.max(0, Math.min(r.bottom, bottom) - Math.max(r.top, top));
    return {
      sel: path(el, 2), ...box(el),
      inView: r.top >= top - 1 && r.bottom <= bottom + 1,
      partly: visH > 0,
      visFrac: r.height ? +(visH / r.height).toFixed(2) : 0,
      below: Math.round(Math.max(0, r.top - bottom)),
      hidden: Math.round(Math.max(0, r.bottom - bottom) - Math.max(0, r.top - bottom)),
      pinned: pin,
      offX: Math.round(Math.max(0, r.right - innerWidth, -r.left)),
    };
  };
  const coreReport = () => { const cov = cover(); const c = core(); const o = {}; for (const [k, el] of Object.entries(c)) if (el) o[k] = where(el, cov); return o; };

  // Elements sticking out of the viewport (horizontally) or out of their card.
  const clipRect = (el) => {
    let L = -Infinity, R = Infinity, by = null, mode = null;
    for (let a = el.parentElement; a && a !== document.body && a !== document.documentElement; a = a.parentElement) {
      const st = getComputedStyle(a);
      if (st.overflowX !== "visible") {
        const r = a.getBoundingClientRect();
        if (r.left > L) L = r.left; if (r.right < R) { R = r.right; by = a; mode = st.overflowX; }
      }
      if (st.position === "fixed") break;
    }
    return { L, R, by, mode };
  };
  const overflow = () => {
    const vw = document.documentElement.clientWidth;
    const out = [], seen = new Set();
    const scope = document.body;
    for (const el of scope.querySelectorAll("*")) {
      if (seen.size > 4000) break;
      if (!vis(el)) continue;
      const r = el.getBoundingClientRect();
      if (r.right <= vw + 1 && r.left >= -1) continue;
      let dup = false; for (let a = el.parentElement; a; a = a.parentElement) if (seen.has(a)) { dup = true; break; }
      if (dup) continue;
      const cr = clipRect(el);
      const visL = Math.max(r.left, cr.L), visR = Math.min(r.right, cr.R);
      const st = getComputedStyle(el);
      if (st.position === "fixed" || st.position === "absolute") {
        if (visR > vw + 1 || visL < -1) { seen.add(el); out.push({ kind: "popover-offscreen", sel: path(el), ...box(el), by: Math.round(Math.max(visR - vw, -visL)) }); }
        continue;
      }
      if (visR > vw + 1 || visL < -1) { seen.add(el); out.push({ kind: "overflow-viewport", sel: path(el), ...box(el), by: Math.round(Math.max(visR - vw, -visL)) }); }
      else if (cr.by && (cr.mode === "hidden" || cr.mode === "clip") && r.width > cr.R - cr.L + 2 && !/sr-only/.test(el.className)) { seen.add(el); out.push({ kind: "cut-off", sel: path(el), clipper: path(cr.by, 2), ...box(el), by: Math.round(r.right - cr.R) }); }
      else if (cr.by && r.width > vw) { seen.add(el); out.push({ kind: "wide-scroll-box", sel: path(el), clipper: path(cr.by, 2), ...box(el), by: Math.round(r.width - vw) }); }
    }
    // Vertically: fixed panels/popovers/dialogs taller than the viewport or past its bottom.
    for (const el of document.querySelectorAll("[role=dialog], [role=menu], [role=listbox], [popover], dialog[open], .popover, [data-popover]")) {
      if (!vis(el)) continue;
      const r = el.getBoundingClientRect();
      if (r.bottom > innerHeight + 2 || r.top < -2) out.push({ kind: "popover-offscreen-y", sel: path(el), ...box(el), by: Math.round(Math.max(r.bottom - innerHeight, -r.top)) });
    }
    // Out of their card: a direct-ish child wider than its card, the card not clipping or scrolling.
    const ws = workspace();
    if (ws) {
      const cards = ws.querySelectorAll(".card, .kw-panel, .kw-area, aside, [data-tray], [data-result], .dropzone");
      for (const card of cards) {
        if (!vis(card)) continue;
        const st = getComputedStyle(card);
        if (st.overflowX !== "visible") continue;
        const cr = card.getBoundingClientRect();
        for (const el of card.querySelectorAll("*")) {
          if (!vis(el)) continue;
          const p = getComputedStyle(el).position; if (p === "fixed" || p === "absolute") continue;
          const r = el.getBoundingClientRect();
          if (r.right > cr.right + 2 || r.left < cr.left - 2) {
            const c2 = clipRect(el); if (c2.by && card.contains(c2.by)) continue;
            let dup = false; for (let a = el.parentElement; a && a !== card; a = a.parentElement) if (seen.has(a)) { dup = true; break; }
            if (dup) continue;
            seen.add(el);
            out.push({ kind: "outside-container", sel: path(el), card: path(card, 2), ...box(el), by: Math.round(Math.max(r.right - cr.right, cr.left - r.left)) });
          }
        }
      }
    }
    return { docOverflowX: document.documentElement.scrollWidth - vw, items: out.slice(0, 25) };
  };

  // Controls hidden under something else (sticky bar, popover) at their centre.
  const covered = () => {
    const out = [];
    const c = core();
    const ws = workspace();
    const ctrls = new Set(Object.values(c).filter(Boolean));
    if (ws) for (const el of ws.querySelectorAll("button, input:not([type=file]):not([type=hidden]), select, textarea, a[href]")) ctrls.add(el);
    for (const el of ctrls) {
      if (!vis(el) || el.closest("[data-sticky-action]") || el.matches(".sr-only, [data-stage], [data-stage] *, canvas, .card, aside, .kw-panel, [data-tray], [data-result]")) continue;
      const r = el.getBoundingClientRect();
      const x = Math.min(Math.max(r.left + r.width / 2, 1), innerWidth - 1), y = r.top + Math.min(r.height / 2, 20);
      if (y < 0 || y > innerHeight - 1 || r.left + r.width / 2 < 0 || r.left + r.width / 2 > innerWidth) continue;
      const hit = document.elementFromPoint(x, y);
      if (!hit || hit === el || el.contains(hit) || hit.contains(el) || hit.closest("label")?.contains(el)) continue;
      const lab = el.labels?.[0]; if (lab && (lab === hit || lab.contains(hit))) continue;
      const pos = (() => { for (let a = hit; a && a !== document.body; a = a.parentElement) { const p = getComputedStyle(a).position; if (p === "fixed" || p === "sticky") return p; } return "flow"; })();
      // Under the site header / phone tab bar while scrolled: the visitor scrolls it free. Only
      // overlaps in the flow, and anything at the very bottom of the page (can't scroll further).
      const atEnd = scrollY + innerHeight >= document.documentElement.scrollHeight - 2;
      if (pos !== "flow" && !atEnd) continue;
      out.push({ sel: path(el, 2), by: path(hit, 2), byPos: pos, y: Math.round(r.top), atEnd });
      if (out.length >= 12) break;
    }
    return out;
  };

  // Scroll containers inside the workspace (a box that scrolls inside the scrolling page).
  const scrollers = () => {
    const ws = workspace(); if (!ws) return [];
    const out = [];
    for (const el of [ws, ...ws.querySelectorAll("*")]) {
      if (!vis(el)) continue;
      const st = getComputedStyle(el);
      const y = /(auto|scroll)/.test(st.overflowY) && el.scrollHeight > el.clientHeight + 4;
      const x = /(auto|scroll)/.test(st.overflowX) && el.scrollWidth > el.clientWidth + 4;
      if (el.tagName === "TEXTAREA" || el.isContentEditable) continue;
      if (x || y) out.push({ sel: path(el, 2), axis: (x ? "x" : "") + (y ? "y" : ""), ...box(el), sw: el.scrollWidth, sh: el.scrollHeight });
      if (out.length >= 10) break;
    }
    return out;
  };

  // Control boxes in document space, to see what moved across a step.
  let marks = new Map();
  const mark = () => {
    marks = new Map();
    const ws = workspace() || document.querySelector("main") || document.body;
    const els = [...ws.querySelectorAll("button, input:not([type=hidden]), select, textarea, a[href], canvas, img, [role=button], [data-stage], h2, h3, aside, .card, .kw-panel, .dropzone")].filter(vis).slice(0, 400);
    const h1 = document.querySelector("h1"); if (h1 && vis(h1)) els.push(h1);
    for (const el of els) { const r = el.getBoundingClientRect(); const pin = pinned(el); marks.set(el, { x: r.left + (pin ? 0 : scrollX), y: r.top + (pin ? 0 : scrollY), w: r.width, h: r.height, vy: r.top, pin }); }
    return { n: els.length, t: performance.now(), sy: scrollY };
  };
  const moved = () => {
    const out = [];
    for (const [el, b] of marks) {
      if (!el.isConnected || !vis(el)) continue;
      const r = el.getBoundingClientRect();
      const dy = r.top + (b.pin ? 0 : scrollY) - b.y, dx = r.left + (b.pin ? 0 : scrollX) - b.x;
      const dw = r.width - b.w, dh = r.height - b.h;
      if (Math.abs(dy) > 4 || Math.abs(dx) > 4 || Math.abs(dw) > 8) out.push({ pin: b.pin, sel: path(el, 2), dx: Math.round(dx), dy: Math.round(dy), dw: Math.round(dw), dh: Math.round(dh), vyBefore: Math.round(b.vy), vyAfter: Math.round(r.top), onScreen: b.vy < innerHeight && b.vy + b.h > 0 });
    }
    out.sort((a, b) => Math.abs(b.dy) + Math.abs(b.dx) - Math.abs(a.dy) - Math.abs(a.dx));
    return { count: out.length, onScreen: out.filter((m) => m.onScreen).length, maxDy: out.length ? Math.max(...out.map((m) => Math.abs(m.dy))) : 0, maxDx: out.length ? Math.max(...out.map((m) => Math.abs(m.dx))) : 0, top: out.filter((m) => m.onScreen).slice(0, 8) };
  };
  const shifts = (t0) => {
    const ws = workspace();
    const below = (n) => ws && !ws.contains(n) && !n.contains(ws) && (ws.compareDocumentPosition(n) & Node.DOCUMENT_POSITION_FOLLOWING);
    const all = LS.filter((e) => e.t >= t0);
    // Entries where something other than the content after the workspace moved.
    const es = all.filter((e) => !e.src.length || e.src.some((s) => s.node && s.node.nodeType === 1 && !below(s.node)));
    const src = new Map();
    for (const e of es) for (const s of e.src) {
      if (!s.node || s.node.nodeType !== 1 || below(s.node)) continue;
      const k = path(s.node, 2);
      const dy = Math.round((s.c?.top ?? 0) - (s.p?.top ?? 0)), dx = Math.round((s.c?.left ?? 0) - (s.p?.left ?? 0));
      const cur = src.get(k) || { sel: k, dy: 0, dx: 0, n: 0 };
      if (Math.abs(dy) > Math.abs(cur.dy)) cur.dy = dy; if (Math.abs(dx) > Math.abs(cur.dx)) cur.dx = dx; cur.n++;
      src.set(k, cur);
    }
    return {
      total: +es.reduce((a, e) => a + e.v, 0).toFixed(4),
      unexpected: +es.filter((e) => !e.input).reduce((a, e) => a + e.v, 0).toFixed(4),
      n: es.length,
      belowOnly: +all.filter((e) => !es.includes(e)).reduce((a, e) => a + e.v, 0).toFixed(4),
      sources: [...src.values()].sort((a, b) => Math.abs(b.dy) + Math.abs(b.dx) - Math.abs(a.dy) - Math.abs(a.dx)).slice(0, 6),
    };
  };
  const settle = (quiet = 600, max = 6000) => new Promise((res) => {
    const t0 = performance.now();
    const tick = () => {
      const now = performance.now();
      const lastShift = LS.length ? LS[LS.length - 1].t : 0;
      if ((now - lastMut > quiet && now - lastShift > quiet) || now - t0 > max) return res(Math.round(now - t0));
      setTimeout(tick, 100);
    };
    setTimeout(tick, 150);
  });
  // Scrolls so the workspace starts just under the header bar (what a visitor
  // does to get the tool on screen); returns where the workspace now is.
  const alignWorkspace = () => {
    const ws = workspace(); if (!ws) return null;
    const cov = cover();
    const r = ws.getBoundingClientRect();
    window.scrollTo({ top: Math.max(0, r.top + scrollY - cov.top - 8), behavior: "instant" });
    const r2 = ws.getBoundingClientRect();
    return { top: Math.round(r2.top), h: Math.round(r2.height), vh: innerHeight, headerH: cov.top };
  };
  const meta = () => {
    const crumbs = [...document.querySelectorAll("nav.tp-crumbs a")].map((a) => a.getAttribute("href"));
    const ws = workspace();
    const h1 = document.querySelector("h1");
    return {
      template: template(),
      family: crumbs[1]?.split("/").pop() || null,
      wsTop: ws ? Math.round(ws.getBoundingClientRect().top + scrollY) : null,
      wsH: ws ? Math.round(ws.getBoundingClientRect().height) : null,
      h1Top: h1 ? Math.round(h1.getBoundingClientRect().top + scrollY) : null,
      docH: document.documentElement.scrollHeight,
      kitCls: document.querySelector("[data-kit-tool]")?.className || null,
      fileInput: (() => { const i = [...document.querySelectorAll("input[type=file]")].find((x) => !x.webkitdirectory && !x.hasAttribute("data-from-file") && (x.closest("[data-kit-tool],[data-view]"))); return i ? { accept: i.accept, multiple: i.multiple } : null; })(),
      textArea: !!document.querySelector("[data-kit-tool] .kw-area textarea"),
      sampleBtn: !!document.querySelector("[data-try-sample]"),
    };
  };
  window.__la = { mark, moved, shifts, settle, coreReport, overflow, covered, scrollers, cover, alignWorkspace, meta, template };
}

// ---------- one route at one viewport ----------

async function hydrated(page) {
  await page.waitForFunction(() => {
    const h = (el) => Object.keys(el).some((k) => k.startsWith("__reactProps"));
    return [...document.querySelectorAll("button")].some(h);
  }, null, { timeout: 20000 }).catch(() => {});
}

const ev = (page, fn, ...a) => page.evaluate(fn, ...a);

async function step(page, name, act, opts = {}) {
  const before = await ev(page, () => { window.__laM = window.__la.mark(); return window.__laM; });
  let did;
  try { did = await act(); } catch (e) { did = "error: " + String(e.message).split("\n")[0].slice(0, 120); }
  if (did === false || did == null) return { name, skipped: true };
  // Playwright scrolls a control into view before using it; the page's own scrolling is what follows.
  const syAct = await ev(page, () => scrollY);
  const waited = await ev(page, ([q, m]) => window.__la.settle(q, m), [opts.quiet ?? 600, opts.max ?? 6000]);
  const r = await ev(page, (t0) => ({ shift: window.__la.shifts(t0), moved: window.__la.moved(), sy: scrollY }), before.t);
  return { name, did, waited, ...r, autoScroll: r.sy - syAct };
}

async function addInput(page, slug, meta) {
  if (meta.sampleBtn) {
    const b = page.locator("[data-try-sample]").first();
    if (await b.isVisible()) { await b.scrollIntoViewIfNeeded(); await b.click({ timeout: 3000 }); return "try-sample"; }
  }
  if (meta.fileInput) {
    const t = { slug, accept: meta.fileInput.accept, input: meta.fileInput.multiple ? "files" : "file" };
    let files = defaultFiles(t).map((f) => join(FX, f)).filter((f) => existsSync(f));
    if (!files.length) files = [join(FX, "notes.txt")];
    if (!meta.fileInput.multiple) files = files.slice(0, 1);
    const input = page.locator("[data-kit-tool] input[type=file]:not([webkitdirectory]):not([data-from-file]), [data-view] input[type=file]:not([webkitdirectory])").first();
    await input.setInputFiles(files);
    return "files:" + files.map((f) => f.split("/").pop()).join("+");
  }
  if (meta.textArea) {
    const area = page.locator("[data-kit-tool] .kw-area").first();
    const sample = area.getByRole("button", { name: /^sample$/i });
    if (await sample.count() && await sample.first().isVisible()) { await sample.first().click(); return "text-sample"; }
    await area.locator("textarea").first().fill(TEXT(slug));
    return "text-typed";
  }
  return null;
}

async function changeOption(page, tpl) {
  const scope = tpl === "kit-generic" ? "[data-kit-tool] .kw-panel, [data-kit-tool] [data-kit-convert]" : tpl === "main" ? "[data-view] aside, [data-view] [data-editor-options]" : null;
  if (!scope) return null;
  const sel = page.locator(`:is(${scope}) select:visible`).first();
  if (await sel.count()) {
    const vals = await sel.evaluate((s) => [...s.options].filter((o) => !o.disabled).map((o) => o.value));
    const cur = await sel.inputValue();
    const next = vals.find((v) => v !== cur && !/custom/i.test(v));
    if (next != null) { await sel.selectOption(next); return "select:" + next.slice(0, 20); }
  }
  const chk = page.locator(`:is(${scope}) input[type=checkbox]:visible, :is(${scope}) [role=switch]:visible`).first();
  if (await chk.count()) { await chk.click({ timeout: 2000 }); return "toggle"; }
  const radio = page.locator(`:is(${scope}) [role=radio]:visible, :is(${scope}) button[aria-pressed=false]:visible`).first();
  if (await radio.count()) { await radio.click({ timeout: 2000 }); return "choice"; }
  return null;
}

// Editors: pick a tool from the toolbar, then click the middle of the stage (selects an item / places one).
async function editorSelect(page, tpl) {
  const scope = tpl === "main" ? "[data-view]" : "[data-kit-tool]";
  const done = [];
  const tb = page.locator(`${scope} [role=toolbar] button:visible:not([disabled]), ${scope} button[aria-pressed]:visible:not([disabled])`);
  const n = await tb.count();
  if (n > 1) { await tb.nth(1).click({ timeout: 2000 }).catch(() => {}); done.push("toolbar[1]"); }
  const stage = page.locator(`${scope} [data-stage]:visible, ${scope} canvas:visible`).first();
  if (await stage.count()) {
    const b = await stage.boundingBox();
    if (b && b.width > 20) { await stage.scrollIntoViewIfNeeded().catch(() => {}); await stage.click({ position: { x: Math.min(b.width / 2, 200), y: Math.min(b.height / 3, 160) }, timeout: 2000 }).catch(() => {}); done.push("stage"); }
  }
  return done.length ? done.join("+") : null;
}

async function pressRun(page, tpl) {
  const loc = tpl === "kit-generic" ? page.locator("[data-kit-tool] .kw-go:visible, [data-kit-tool] [data-kit-run]:visible")
    : tpl === "main" ? page.locator("[data-view] [data-sticky-action] button.btn-primary:visible, [data-view] aside button.btn-primary:visible, [data-view] button.btn-primary:visible") : null;
  if (!loc || !(await loc.count())) return null;
  const b = loc.first();
  if (await b.isDisabled()) return "disabled";
  await b.click({ timeout: 3000 });
  return "run";
}

async function auditOne(browser, slug, view) {
  const vp = VIEWS[view];
  const ctx = await browser.newContext({ viewport: { width: vp.width, height: vp.height }, isMobile: !!vp.isMobile, hasTouch: !!vp.hasTouch, deviceScaleFactor: vp.deviceScaleFactor ?? 1, acceptDownloads: true, locale: "en-US", permissions: ["camera", "microphone", "clipboard-read", "clipboard-write"] });
  await ctx.addInitScript(() => { try { localStorage.setItem("nopload:welcomed", "1"); } catch { /* blocked */ } });
  await ctx.addInitScript(probe);
  const page = await ctx.newPage();
  page.setDefaultTimeout(8000);
  page.on("dialog", (d) => d.dismiss().catch(() => {}));
  const rec = { slug, view, path: slug ? `/en/${slug}` : "/en", src: srcOf(slug), steps: [], snaps: {} };
  const t0 = Date.now();
  try {
    await page.goto(BASE + rec.path, { waitUntil: "load", timeout: 30000 });
    await hydrated(page);
    await ev(page, () => window.__la.settle(500, 4000));
    rec.meta = await ev(page, () => window.__la.meta());
    const snap = async (name, aligned) => {
      const s = await ev(page, () => ({ core: window.__la.coreReport(), overflow: window.__la.overflow(), cover: window.__la.cover(), covered: window.__la.covered(), scrollers: window.__la.scrollers(), sy: scrollY, docH: document.documentElement.scrollHeight }));
      if (aligned) {
        const sy = await ev(page, () => scrollY);
        s.align = await ev(page, () => window.__la.alignWorkspace());
        if (s.align) s.alignedCore = await ev(page, () => window.__la.coreReport());
        if (s.align) s.alignedCovered = await ev(page, () => window.__la.covered());
        await ev(page, (y) => window.scrollTo({ top: y, behavior: "instant" }), sy);
      }
      rec.snaps[name] = s;
    };
    await snap("load", true);
    // The very end of the page: is the last content under a fixed bottom bar?
    rec.endCovered = await ev(page, () => { const y = scrollY; window.scrollTo({ top: 1e7, behavior: "instant" }); const foot = [...document.querySelectorAll("footer a, footer button, main a, main button")].filter((e) => e.getBoundingClientRect().height > 0).slice(-6); const c = window.__la.cover(); const hidden = foot.filter((e) => { const r = e.getBoundingClientRect(); return r.bottom > innerHeight - c.bottom + 1 && r.top < innerHeight; }).map((e) => e.textContent.trim().slice(0, 30) || e.getAttribute("aria-label")); window.scrollTo({ top: y, behavior: "instant" }); return { bottomBar: c.bottom, hidden }; });
    // The site header's menus (home only: the header is the same on every page).
    if (slug === "") {
      rec.menus = [];
      const btns = page.locator("header button[aria-expanded], header button[aria-haspopup]");
      const nb = await btns.count();
      for (let k = 0; k < nb; k++) {
        const b = btns.nth(k);
        if (!(await b.isVisible())) continue;
        const label = (await b.getAttribute("aria-label")) || (await b.textContent())?.trim().slice(0, 30);
        await b.click({ timeout: 2000 }).catch(() => {});
        await page.waitForTimeout(400);
        const ov = await ev(page, () => window.__la.overflow());
        rec.menus.push({ label, overflow: ov });
        await page.keyboard.press("Escape").catch(() => {});
        await page.waitForTimeout(200);
      }
    }
    // The page's own initial shift (hydration, fonts, lazy panels) since navigation.
    rec.loadShift = await ev(page, () => window.__la.shifts(0));
    const tpl = rec.meta.template;
    if (tpl !== "page") {
      const s1 = await step(page, "input", () => addInput(page, slug, rec.meta), { max: 7000 });
      rec.steps.push(s1);
      if (!s1.skipped) await snap("afterInput", true);
      const s2 = await step(page, "option", () => changeOption(page, tpl), { max: 3000 });
      rec.steps.push(s2);
      if (isEditorRoute(slug) || tpl === "kit-custom") {
        const s3 = await step(page, "select", () => editorSelect(page, tpl), { max: 3000 });
        rec.steps.push(s3);
        if (!s3.skipped) await snap("afterSelect", false);
      }
      if (!flag("no-run")) {
        const s4 = await step(page, "run", () => pressRun(page, tpl), { quiet: 900, max: 9000 });
        rec.steps.push(s4);
        if (!s4.skipped) await snap("afterRun", true);
      }
    }
  } catch (e) {
    rec.error = String(e.message).split("\n")[0].slice(0, 200);
  }
  rec.ms = Date.now() - t0;
  await ctx.close().catch(() => {});
  return rec;
}

// ---------- findings: one per problem, with a signature for grouping ----------

const norm = (s) => String(s || "").replace(/\d+(\.\d+)?/g, "N").replace(/\[aria-label="[^"]*"\]/g, "[aria-label]").replace(/"[^"]{25,}"/g, '"…"');
const isDesk = (v) => v !== "m360";

export function findings(rec) {
  const F = [];
  rec = { ...rec, src: srcOf(rec.slug) };
  const tpl = rec.meta?.template ?? "error";
  const tplKey = tpl === "main" ? `main:${rec.src?.mode ?? "landing"}` : tpl === "kit-custom" ? `kit-custom:${rec.src?.custom ?? "?"}` : tpl === "kit-generic" ? `kit-generic${rec.src?.interactive ? ":" + rec.src.interactive : ""}` : tpl === "page" ? `page:${rec.slug === "" ? "home" : /-tools$/.test(rec.slug) ? "family" : ["features", "faq", "security", "about", "guide", "privacy", "terms", "cookies", "licenses"].includes(rec.slug) ? "info" : "landing"}` : "error";
  const add = (cls, kind, sig, value, detail) => F.push({ cls, kind, sig: norm(sig), value, detail, tpl: tplKey, family: rec.meta?.family ?? null, slug: rec.slug, view: rec.view });
  if (rec.error) { add(0, "error", rec.error.slice(0, 60), 1, rec.error); return F; }

  // 1. movement
  for (const s of rec.steps) {
    if (s.skipped) continue;
    const sh = s.shift || { total: 0 };
    if (sh.total >= 0.01 && sh.sources?.length) add(1, `layout-shift:${s.name}`, sh.sources[0].sel, +sh.total.toFixed(3), { total: sh.total, unexpected: sh.unexpected, belowOnly: sh.belowOnly, sources: sh.sources.slice(0, 3), did: s.did });
    const m = s.moved || { onScreen: 0 };
    // Controls already on screen that jumped (in document space, so auto-scroll doesn't count).
    // Sticky/fixed things move on screen whenever the page scrolls (Playwright scrolls to each control): not counted.
    const big = (m.top || []).filter((x) => !x.pin && !/sticky|data-sticky-action/.test(x.sel) && (Math.abs(x.dy) >= 8 || Math.abs(x.dx) >= 8));
    if (big.length) add(1, `moved:${s.name}`, big[0].sel, Math.max(...big.map((x) => Math.max(Math.abs(x.dy), Math.abs(x.dx)))), { count: m.onScreen, examples: big.slice(0, 4).map((x) => `${x.sel} dy=${x.dy} dx=${x.dx}`), did: s.did });
    if (Math.abs(s.autoScroll || 0) >= 40) add(1, `auto-scroll:${s.name}`, s.name, s.autoScroll, { did: s.did });
  }
  if (rec.loadShift?.total >= 0.05) add(1, "layout-shift:load", rec.loadShift.sources?.[0]?.sel ?? "", +rec.loadShift.total.toFixed(3), { sources: rec.loadShift.sources?.slice(0, 3) });

  // 2/4. overflow, popovers, out of card — first snapshot each item appears in
  const seenOv = new Set();
  for (const [name, s] of Object.entries(rec.snaps)) {
    if (s.overflow?.docOverflowX > 1 && !seenOv.has("doc")) { seenOv.add("doc"); add(isDesk(rec.view) ? 2 : 4, "page-scrolls-sideways", s.overflow.items.find((i) => i.kind === "overflow-viewport")?.sel ?? "document", s.overflow.docOverflowX, { at: name }); }
    for (const it of s.overflow?.items ?? []) {
      const k = it.kind + norm(it.sel);
      if (seenOv.has(k)) continue; seenOv.add(k);
      if (it.kind === "wide-scroll-box" && isDesk(rec.view)) continue;
      add(it.kind === "wide-scroll-box" ? 4 : 2, it.kind, it.sel, it.by, { at: name, box: [it.x, it.y, it.w, it.h], clipper: it.clipper, card: it.card });
    }
  }

  // 3. core controls out of reach (as left by the page, and with the workspace aligned under the header)
  const coreNames = { run: 1, options: 1, download: 1, result: 0, files: 0, input: 1, toolbar: 1, stage: 0, convert: 0, cropbox: 1, wave: 1, primary: 1, lastControl: 1, dropzone: 1, sample: 1 };
  // Which moment each control matters at: the drop area at load; run/options once input is in;
  // the result/download after the run (or at once, for live tools).
  const when = { dropzone: ["load"], sample: ["load"], input: ["load", "afterInput"], run: ["afterInput", "afterSelect"], options: ["afterInput"], toolbar: ["afterInput", "afterSelect"], cropbox: ["afterInput"], wave: ["afterInput"], primary: ["load", "afterInput"], lastControl: ["afterInput", "afterSelect", "load"], download: ["afterRun", "afterInput"], result: ["afterRun"], files: ["afterInput"], stage: ["afterInput"] };
  const check = (snapName, core, aligned) => {
    for (const [k, w] of Object.entries(core || {})) {
      if (!(k in coreNames) || !w) continue;
      if (!when[k]?.includes(snapName)) continue;
      if (k === "lastControl" && rec.snaps.afterInput && snapName === "load") continue;
      if (k === "result" || k === "stage" || k === "files") {
        // A result/stage taller than the viewport is fine; it must at least start on screen.
        if (w.partly || !aligned) continue;
      } else if (w.inView || (w.partly && w.visFrac >= 0.9)) continue;
      if (k === "options" && w.partly && !aligned) continue;
      add(3, `${aligned ? "needs-scroll-even-aligned" : "below-fold"}:${k}`, k, w.offX && !w.below ? w.offX : (w.below || w.hidden || 0), { at: snapName, sel: w.sel, box: [w.x, w.y, w.w, w.h], visFrac: w.visFrac, below: w.below, hidden: w.hidden, offX: w.offX });
    }
  };
  for (const [name, s] of Object.entries(rec.snaps)) {
    check(name, s.core, false);
    if (s.alignedCore) check(name, s.alignedCore, true);
    if (s.align && s.align.h > s.align.vh - s.align.headerH && (name === "afterInput") && (tpl === "kit-custom" || isEditorRoute(rec.slug))) add(3, "editor-taller-than-viewport", tplKey, s.align.h - (s.align.vh - s.align.headerH), { at: name, wsH: s.align.h, vh: s.align.vh });
  }

  // 4. phone: bars, covered controls, inner scroll boxes
  for (const [name, s] of Object.entries(rec.snaps)) {
    const cov = s.cover;
    if (cov && (cov.top + cov.bottom) / VIEWS[rec.view].height > 0.22) add(isDesk(rec.view) ? 3 : 4, "fixed-bars-cover", cov.bars.map((b) => b.sel).join(" + "), cov.top + cov.bottom, { at: name, top: cov.top, bottom: cov.bottom, bars: cov.bars });
    for (const c of [...(s.covered || []), ...(s.alignedCovered || []).map((x) => ({ ...x, aligned: true }))]) add(isDesk(rec.view) ? 2 : 4, "control-covered", `${c.sel} under ${c.by}`, 1, { at: name, byPos: c.byPos, aligned: !!c.aligned });
    for (const sc of s.scrollers || []) if (sc.axis.includes("y") && sc.h > 120 && sc.sh - sc.h > 40 && !isDesk(rec.view)) add(4, "nested-scroll-y", sc.sel, sc.sh - sc.h, { at: name, box: [sc.x, sc.y, sc.w, sc.h] });
    for (const sc of s.scrollers || []) if (sc.axis.includes("x") && (tpl === "kit-custom" || isEditorRoute(rec.slug))) add(isDesk(rec.view) ? 2 : 4, "editor-scrolls-sideways", sc.sel, sc.sw - sc.w, { at: name, box: [sc.x, sc.y, sc.w, sc.h] });
  }
  if (rec.endCovered?.hidden?.length) add(4, "end-of-page-under-bar", "footer under bottom bar", rec.endCovered.bottomBar, { hidden: rec.endCovered.hidden });
  for (const m of rec.menus || []) for (const it of m.overflow?.items ?? []) if (it.kind.startsWith("popover")) add(2, "header-menu-offscreen", `${m.label}: ${it.sel}`, it.by, { box: [it.x, it.y, it.w, it.h] });
  // de-duplicate within the record
  const uniq = new Map();
  for (const f of F) { const k = f.kind + "|" + f.sig; if (!uniq.has(k) || (uniq.get(k).value ?? 0) < (f.value ?? 0)) uniq.set(k, f); }
  return [...uniq.values()];
}

function summarize() {
  const recs = [];
  for (const f of readdirSync(OUT).filter((x) => x.endsWith(".jsonl"))) for (const l of readFileSync(join(OUT, f), "utf8").split("\n")) if (l.trim()) { try { recs.push(JSON.parse(l)); } catch { /* partial line */ } }
  const all = recs.flatMap(findings);
  const groups = new Map();
  for (const f of all) {
    const vclass = f.view === "m360" ? "phone" : "desktop";
    const k = [f.cls, f.kind, f.tpl, f.sig, vclass].join("|");
    const g = groups.get(k) || { cls: f.cls, kind: f.kind, tpl: f.tpl, sig: f.sig, vclass, views: new Set(), routes: new Set(), values: [], examples: [] };
    g.views.add(f.view); g.routes.add(f.slug); g.values.push(f.value);
    if (g.examples.length < 4) g.examples.push({ slug: f.slug, view: f.view, value: f.value, detail: f.detail });
    groups.set(k, g);
  }
  // Same kind + signature across templates = a shared component.
  const shared = new Map();
  for (const f of all) {
    const k = [f.cls, f.kind, f.sig, f.view === "m360" ? "phone" : "desktop"].join("|");
    const g = shared.get(k) || { cls: f.cls, kind: f.kind, sig: f.sig, vclass: f.view === "m360" ? "phone" : "desktop", tpls: new Set(), routes: new Set(), views: new Set(), values: [], examples: [] };
    g.tpls.add(f.tpl); g.routes.add(f.slug); g.views.add(f.view); g.values.push(f.value);
    if (g.examples.length < 4) g.examples.push({ slug: f.slug, view: f.view, value: f.value, tpl: f.tpl, detail: f.detail });
    shared.set(k, g);
  }
  const fmt = (g) => ({ ...g, views: [...g.views], routes: g.routes.size, routeList: [...g.routes].slice(0, 40), tpls: g.tpls ? [...g.tpls] : undefined, median: g.values.sort((a, b) => a - b)[Math.floor(g.values.length / 2)], max: Math.max(...g.values), values: undefined });
  const tplCount = {};
  for (const r0 of recs) {
    const r = { ...r0, src: srcOf(r0.slug) };
    const t = r.meta?.template; const key = t === "main" ? `main:${r.src?.mode ?? "landing"}` : t === "kit-custom" ? `kit-custom:${r.src?.custom ?? "?"}` : t === "kit-generic" ? `kit-generic${r.src?.interactive ? ":" + r.src.interactive : ""}` : t ? "page" : "error";
    (tplCount[r.view] ||= {})[key] = ((tplCount[r.view] ||= {})[key] || 0) + 1;
  }
  const summary = {
    generated: new Date().toISOString(), base: BASE,
    records: recs.length, routes: new Set(recs.map((r) => r.slug)).size,
    perView: Object.fromEntries(Object.keys(VIEWS).map((v) => [v, recs.filter((r) => r.view === v).length])),
    errors: recs.filter((r) => r.error).map((r) => ({ slug: r.slug, view: r.view, error: r.error })),
    templates: tplCount,
    findings: all.length,
    routesWithFindings: Object.fromEntries([1, 2, 3, 4].map((c) => [c, new Set(all.filter((f) => f.cls === c).map((f) => f.slug)).size])),
    shared: [...shared.values()].filter((g) => g.tpls.size > 1).map(fmt).sort((a, b) => b.routes - a.routes),
    groups: [...groups.values()].map(fmt).sort((a, b) => b.routes - a.routes),
  };
  writeFileSync(join(OUT, "summary.json"), JSON.stringify(summary, null, 1));
  console.log(`summary: ${summary.records} records over ${summary.routes} routes, ${summary.findings} findings, ${summary.groups.length} groups -> tests/audit/out/summary.json`);
  return summary;
}

// ---------- main ----------

async function routes() {
  const only = arg("only", "");
  if (only) return only.split(",").map((s) => (s === "home" ? "" : s));
  const xml = await (await fetch(BASE + "/sitemap.xml")).text();
  const list = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => new URL(m[1]).pathname).filter((p) => /^\/en(\/|$)/.test(p)).map((p) => p.replace(/^\/en\/?/, ""));
  return [...new Set(["", ...list])];
}

async function main() {
  mkdirSync(OUT, { recursive: true });
  if (flag("report")) return summarize();
  if (flag("fresh")) for (const f of readdirSync(OUT)) rmSync(join(OUT, f));
  await fixtures();
  const views = arg("views", "d1000,m360,d1440,d1440t").split(",");
  let list = await routes();
  if (arg("limit")) list = list.slice(0, +arg("limit"));
  const done = {};
  for (const v of views) {
    done[v] = new Set();
    const f = join(OUT, `${v}.jsonl`);
    if (existsSync(f)) for (const l of readFileSync(f, "utf8").split("\n")) if (l.trim()) { try { done[v].add(JSON.parse(l).slug); } catch { /* partial */ } }
  }
  const jobs = [];
  for (const slug of list) for (const v of views) {
    if (EDITOR_ONLY.has(v) && !isEditorRoute(slug)) continue;
    if (done[v].has(slug)) continue;
    jobs.push([slug, v]);
  }
  console.log(`${jobs.length} route-views to audit (${list.length} routes, views ${views.join(",")}, concurrency ${CONC})`);
  const chrome = requireChrome();
  const launch = () => pw.chromium.launch({ executablePath: chrome, args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream", "--autoplay-policy=no-user-gesture-required", "--disable-gpu-shader-disk-cache"] });
  let i = 0, n = 0;
  const t0 = Date.now();
  await Promise.all(Array.from({ length: CONC }, async () => {
    let browser = await launch(), uses = 0;
    while (i < jobs.length) {
      const [slug, v] = jobs[i++];
      if (++uses > 60) { await browser.close().catch(() => {}); browser = await launch(); uses = 0; }
      let rec;
      try { rec = await auditOne(browser, slug, v); } catch (e) { rec = { slug, view: v, error: String(e.message).slice(0, 200) }; try { await browser.close(); } catch { /* gone */ } browser = await launch(); uses = 0; }
      appendFileSync(join(OUT, `${v}.jsonl`), JSON.stringify(rec) + "\n");
      n++;
      const fs = findings(rec);
      if (n % 10 === 0 || fs.some((f) => f.cls === 0)) console.log(`${n}/${jobs.length} ${((Date.now() - t0) / 60000).toFixed(1)}m  ${v} /en/${slug}  ${rec.meta?.template ?? "-"}  ${fs.length} findings ${rec.error ? "ERROR " + rec.error : ""}`);
    }
    await browser.close().catch(() => {});
  }));
  summarize();
}

await main();

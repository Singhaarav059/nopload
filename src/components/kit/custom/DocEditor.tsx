"use client";

// The Document Editor: write and format like Word, on this device. Opens Word (.docx),
// HTML, Markdown and text; saves Word, PDF (laid out page by page from the Word file,
// office/topdf.ts), HTML, Markdown and text. The draft is kept in this browser.

import { inWarmFrame } from "@/lib/warmframe";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  AlignCenter, AlignJustify, AlignLeft, AlignRight, Bold, Download, Eraser, FilePlus2, FileUp, Highlighter, ImagePlus, IndentDecrease, IndentIncrease, Italic, Link2,
  List, ListOrdered, Minus, Palette, Redo2, Replace, Scissors, Search, Strikethrough, Subscript, Superscript, Table2, Underline, Undo2, ZoomIn, ZoomOut,
} from "lucide-react";
import type { KitTool, Out } from "@/lib/kit/types";
import { Result } from "../KitWorkspace";
import { clearHandoff, peekHandoff } from "../handoff";
import { fontBase, fontFaces } from "@/lib/office/faces";
import { clean, counts, FONTS, mmPx, pageSize, PAPERS, SIZES, tidy, toDocx, toText, type Paper } from "@/lib/kit/lib/docs";
import { N_, useKitT } from "../words";

const KEY = "allkit:doc";
const STYLES: [string, string][] = [["p", N_("Normal text")], ["title", N_("Title")], ["h1", N_("Heading 1")], ["h2", N_("Heading 2")], ["h3", N_("Heading 3")], ["blockquote", N_("Quote")], ["pre", N_("Code")]];
const SPACING: [string, string][] = [["1", N_("Single")], ["1.15", "1.15"], ["1.5", "1.5"], ["2", N_("Double")]];
// Templates carry today's date, written the way this browser writes dates.
const dated = (html: string) => { const d = new Date(); return html.replace(/\{date\}/g, d.toLocaleDateString(undefined, { day: "numeric", month: "long", year: "numeric" })).replace(/\{month\}/g, d.toLocaleDateString(undefined, { month: "long", year: "numeric" })); };
const TEMPLATES: [string, string, string][] = [
  ["blank", N_("Blank"), "<p><br></p>"],
  ["letter", N_("Letter"), "<p>Your name<br>Street address<br>City, postcode</p><p><br></p><p>{date}</p><p><br></p><p>Dear …,</p><p>Write your letter here.</p><p><br></p><p>Yours sincerely,</p><p><br></p><p>Your name</p>"],
  ["report", N_("Report"), "<h1 class=\"title\">Report title</h1><p>Prepared by … · {month}</p><h1>Summary</h1><p>The main findings in a few lines.</p><h1>Background</h1><p>…</p><h2>Details</h2><ul><li>First point</li><li>Second point</li></ul><table style=\"border-collapse:collapse;width:100%\"><tbody><tr><th>Item</th><th>Value</th></tr><tr><td>…</td><td>…</td></tr></tbody></table><h1>Next steps</h1><ol><li>…</li></ol>"],
  ["resume", N_("Résumé"), "<h1 class=\"title\">Your Name</h1><p>email@example.com · +00 0000 000000 · City</p><h2>Experience</h2><p><b>Job title</b>, Company — 2023 to now</p><ul><li>What you achieved, with numbers</li></ul><h2>Education</h2><p><b>Degree</b>, University — 2022</p><h2>Skills</h2><p>…</p>"],
  ["notes", N_("Meeting notes"), "<h1>Meeting: …</h1><p><b>Date:</b> {date} · <b>Present:</b> …</p><h2>Agenda</h2><ol><li>…</li></ol><h2>Decisions</h2><ul><li>…</li></ul><h2>Actions</h2><table style=\"border-collapse:collapse;width:100%\"><tbody><tr><th>Who</th><th>What</th><th>By when</th></tr><tr><td>…</td><td>…</td><td>…</td></tr></tbody></table>"],
];

const defaultPaper = (): Paper => ({ size: typeof navigator !== "undefined" && /^en-(US|CA)|es-(MX|US)|fil|^en-PH/i.test(navigator.language) ? "letter" : "a4", land: false, margin: 25.4 });

function load(): { html: string; name: string; paper: Paper } | null {
  try { const v = JSON.parse(localStorage.getItem(KEY) ?? "null"); return v && typeof v.html === "string" ? v : null; } catch { return null; }
}

// The block (paragraph, heading, list item, cell) holding a node.
const blockOf = (n: Node | null, root: HTMLElement): HTMLElement | null => {
  for (let el = n instanceof Element ? n : n?.parentElement ?? null; el && el !== root; el = el.parentElement) if (/^(P|H[1-6]|LI|BLOCKQUOTE|PRE|TD|TH|DIV)$/.test(el.tagName)) return el as HTMLElement;
  return null;
};

// Text typed straight onto the page (after select-all + delete, say) goes into a
// paragraph, so styles, lists and Word export always have a block to work on. The
// moved nodes keep their identity, so the caret is put back exactly where it was.
const BLOCK = /^(P|H[1-6]|UL|OL|LI|TABLE|BLOCKQUOTE|PRE|DIV|HR|FIGURE)$/;
function wrapLoose(root: HTMLElement) {
  const loose = (n: Node) => (n.nodeType === 3 && n.textContent !== "") || (n instanceof Element && !BLOCK.test(n.tagName) && n.tagName !== "BR");
  if (![...root.childNodes].some(loose)) return;
  const sel = document.getSelection(), at = sel?.rangeCount ? [sel.anchorNode, sel.anchorOffset] as const : null;
  let p: HTMLParagraphElement | null = null;
  for (const n of [...root.childNodes]) {
    if (loose(n) || (p && n.nodeName === "BR")) { if (!p) { p = document.createElement("p"); root.insertBefore(p, n); } p.appendChild(n); }
    else p = null;
  }
  if (at?.[0] && root.contains(at[0]) && at[0] !== root) sel!.collapse(at[0], at[1]);
}

// Where the selection is, as child-index paths from the page, so it survives the page
// being rebuilt from a snapshot (undo, redo).
type Snap = { html: string; sel: [number[], number, number[], number] | null };
const pathOf = (root: Node, n: Node): number[] | null => { const out: number[] = []; for (let x: Node | null = n; x && x !== root; x = x.parentNode) { if (!x.parentNode) return null; out.unshift([...x.parentNode.childNodes].indexOf(x as ChildNode)); } return out; };
const nodeAt = (root: Node, path: number[]): Node | null => { let x: Node | null = root; for (const i of path) x = x?.childNodes[i] ?? null; return x; };
function snapOf(root: HTMLElement): Snap {
  const s = document.getSelection(), r = s?.rangeCount ? s.getRangeAt(0) : null;
  const a = r && root.contains(r.startContainer) ? pathOf(root, r.startContainer) : null, b = r && root.contains(r.endContainer) ? pathOf(root, r.endContainer) : null;
  return { html: root.innerHTML, sel: r && a && b ? [a, r.startOffset, b, r.endOffset] : null };
}
function applySnap(root: HTMLElement, snap: Snap) {
  root.innerHTML = snap.html;
  const s = document.getSelection(), r = document.createRange();
  const a = snap.sel && nodeAt(root, snap.sel[0]), b = snap.sel && nodeAt(root, snap.sel[2]);
  try { if (a && b) { r.setStart(a, snap.sel![1]); r.setEnd(b, snap.sel![3]); } else { r.selectNodeContents(root); r.collapse(false); } } catch { r.selectNodeContents(root); r.collapse(false); }
  s?.removeAllRanges(); s?.addRange(r);
}

// Snapshots of the page after each change; typing within two seconds is one step.
class History {
  stack: Snap[] = []; i = -1; typing = false; at = 0;
  reset(root: HTMLElement) { this.stack = [snapOf(root)]; this.i = 0; this.typing = false; }
  record(root: HTMLElement, typing: boolean) {
    const snap = snapOf(root), now = Date.now();
    if (this.i >= 0 && this.stack[this.i].html === snap.html) { this.stack[this.i].sel = snap.sel; return; }
    this.stack.length = this.i + 1;
    if (typing && this.typing && now - this.at < 2000 && this.i > 0) this.stack[this.i] = snap;
    else { this.stack.push(snap); if (this.stack.length > 200) this.stack.shift(); this.i = this.stack.length - 1; }
    this.typing = typing; this.at = now;
  }
  step(root: HTMLElement, by: -1 | 1): boolean {
    const j = this.i + by;
    if (j < 0 || j >= this.stack.length) return false;
    this.i = j; this.typing = false;
    applySnap(root, this.stack[j]);
    return true;
  }
}

// Bullets and numbering, done on the page itself: the browsers' own list command nests
// the list inside the paragraph (Chromium also throws the cursor to the line's start,
// WebKit adds stray spans). Blocks become items of one list, joined to a list of the
// same kind just before or after; pressing it again on items of that kind turns them
// back into paragraphs. The cursor stays on the same letter.
function toggleList(root: HTMLElement, blocks: HTMLElement[], kind: "ul" | "ol") {
  const s = document.getSelection(), r = s?.rangeCount ? s.getRangeAt(0) : null;
  let a: [Node, number] | null = r ? [r.startContainer, r.startOffset] : null, b: [Node, number] | null = r ? [r.endContainer, r.endOffset] : null;
  const moved = new Map<Node, Node>();
  const into = (from: HTMLElement, to: HTMLElement) => { while (from.firstChild) to.appendChild(from.firstChild); if (!to.firstChild) to.appendChild(document.createElement("br")); moved.set(from, to); };
  const own = blocks.filter((x) => !/^(TD|TH)$/.test(x.tagName));
  if (!own.length) return;
  if (own.every((x) => x.tagName === "LI" && x.parentElement?.tagName.toLowerCase() === kind)) {
    for (const li of own) {
      const list = li.parentElement!, items = [...list.children], after = items.slice(items.indexOf(li) + 1);
      const p = document.createElement("p");
      into(li, p);
      list.after(p);
      if (after.length) { const rest = document.createElement(list.tagName); rest.append(...after); p.after(rest); }
      li.remove();
      if (!list.children.length) list.remove();
    }
  } else {
    let list: Element | null = null;
    for (const x of own) {
      if (x.tagName === "LI") {
        const l = x.parentElement!;
        if (l.tagName.toLowerCase() !== kind) { const n = document.createElement(kind); n.append(...l.childNodes); l.replaceWith(n); list = n; } else list = l;
        continue;
      }
      const li = document.createElement("li");
      if (x.style.textAlign) li.style.textAlign = x.style.textAlign;
      into(x, li);
      const prev = x.previousElementSibling;
      if (prev && prev.tagName.toLowerCase() === kind) { prev.appendChild(li); x.remove(); list = prev; }
      else { const n = document.createElement(kind); n.appendChild(li); x.replaceWith(n); list = n; }
    }
    const next = list?.nextElementSibling;
    if (list && next && next.tagName.toLowerCase() === kind) { list.append(...next.childNodes); next.remove(); }
  }
  const fix = (pt: [Node, number] | null): [Node, number] | null => (pt && moved.has(pt[0]) ? [moved.get(pt[0])!, pt[1]] : pt);
  a = fix(a); b = fix(b);
  if (s && a && b && root.contains(a[0]) && root.contains(b[0])) { try { s.setBaseAndExtent(a[0], a[1], b[0], b[1]); } catch { /* the cursor stays where the browser put it */ } }
}

export default function DocEditor({ tool }: { tool: KitTool }) {
  const t = useKitT();
  const page = useRef<HTMLDivElement>(null), scroller = useRef<HTMLDivElement>(null);
  const [paper, setPaper] = useState<Paper>(defaultPaper);
  const [name, setName] = useState(() => t("Document"));
  const [zoom, setZoom] = useState<number | "fit">("fit"), [fitZ, setFitZ] = useState(1);
  const [stats, setStats] = useState({ words: 0, chars: 0, pages: 1 });
  const [state, setState] = useState({ bold: false, italic: false, under: false, strike: false, sup: false, sub: false, block: "p", font: "Calibri", size: 11, align: "left", ul: false, ol: false, table: false });
  const [panel, setPanel] = useState<"" | "find" | "link" | "table" | "page" | "new">("");
  const [find, setFind] = useState({ q: "", r: "", match: false, n: 0 });
  const [link, setLink] = useState("");
  const [img, setImg] = useState<HTMLImageElement | null>(null);
  // true: the draft is in this browser; false: it didn't fit (pictures fill the browser's storage).
  const [kept, setKept] = useState<boolean | null>(null);
  const [save, setSave] = useState("docx");
  const [out, setOut] = useState<Out | null>(null), [busy, setBusy] = useState(false), [err, setErr] = useState("");
  const savedRange = useRef<Range | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const opening = useRef(0); // only the file opened last is shown
  // Undo and redo are the editor's own: snapshots of the page after each change, typing
  // grouped into runs. The browsers' history misses changes made on the page directly
  // (lists, tables, pictures) and WebKit's can empty the page.
  const [hist] = useState(() => new History());
  const typed = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Escape, then Tab: the way out of the page for the keyboard (Tab alone indents, as in Word).
  const leaving = useRef(false);
  // On a phone the page is too small to work on at its real width: the words flow to fit the screen instead.
  const reflow = zoom === "fit" && fitZ < 0.6;
  const z = reflow ? 1 : zoom === "fit" ? fitZ : zoom;
  const { w: pw, h: ph } = pageSize(paper);

  // ---------- page contents ----------
  const measure = useCallback(() => {
    const p = page.current;
    if (!p) return;
    const c = counts(toText(p));
    setStats({ words: c.words, chars: c.chars, pages: Math.max(1, Math.ceil(p.scrollHeight / mmPx(pageSize(paper).h))) });
  }, [paper]);
  // The draft goes into this browser 600 ms after the last change, and at once when the
  // page is hidden or closed, or a file is saved.
  // The name and paper as they are now: a save waits 600 ms, and they can change meanwhile.
  const meta = useRef({ name, paper });
  useEffect(() => { meta.current = { name, paper }; }, [name, paper]);
  const persist = useCallback(() => {
    if (timer.current) { clearTimeout(timer.current); timer.current = null; }
    const p = page.current;
    // The copy warming up for offline use (a hidden frame, first visit) would put its empty page
    // over the draft being written in the visitor's own.
    if (!p || inWarmFrame()) return;
    // Only when the cursor isn't inside what would move.
    const at = document.getSelection()?.anchorNode;
    if (!at || !p.contains(at) || ![...p.querySelectorAll("p > ul, p > ol, p > table, h1 > ul, p > p, p > div")].some((x) => x.contains(at))) tidy(p);
    try { localStorage.setItem(KEY, JSON.stringify({ html: p.innerHTML, ...meta.current })); setKept(true); } catch { setKept(false); }
    measure();
  }, [measure]);
  const keep = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(persist, 600);
  }, [persist]);
  useEffect(() => {
    const now = () => { if (timer.current) persist(); };
    const hidden = () => { if (document.visibilityState === "hidden") now(); };
    addEventListener("pagehide", now);
    document.addEventListener("visibilitychange", hidden);
    return () => { removeEventListener("pagehide", now); document.removeEventListener("visibilitychange", hidden); };
  }, [persist]);
  const record = (typing = false) => {
    const p = page.current;
    if (!p) return;
    if (typed.current) { clearTimeout(typed.current); typed.current = null; }
    hist.record(p, typing);
  };
  // A change made: one undo step, and the draft kept.
  const done = () => { record(); keep(); };
  const history = (step: -1 | 1) => {
    const p = page.current;
    if (!p) return;
    if (typed.current) record(true);
    p.focus();
    if (hist.step(p, step)) { keep(); measure(); }
  };
  const setHtml = (html: string) => {
    const p = page.current;
    if (!p) return;
    p.innerHTML = clean(html) || "<p><br></p>";
    hist.reset(p);
    setOut(null); setErr(""); keep(); measure();
  };

  // The last draft, or a dropped file.
  useEffect(() => {
    const f = peekHandoff()?.files[0];
    clearHandoff();
    const d = load();
    void Promise.resolve().then(() => {
      if (f) void openFile(f);
      else if (d) { setName(d.name || t("Document")); if (d.paper) setPaper(d.paper); setHtml(d.html); }
      else setHtml("<p><br></p>");
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => { measure(); }, [paper, measure]);
  // A new name or paper is kept too, typed or not.
  const named = useRef(false);
  useEffect(() => { if (named.current) keep(); named.current = true; }, [name, paper, keep]);

  // Fit the page to the screen's width.
  useEffect(() => {
    const s = scroller.current;
    if (!s) return;
    const ro = new ResizeObserver(() => setFitZ(Math.min(1.25, (s.clientWidth - 24) / mmPx(pw))));
    ro.observe(s);
    return () => ro.disconnect();
  }, [pw]);

  // What the toolbar shows for the text under the cursor.
  useEffect(() => {
    const on = () => {
      const p = page.current, sel = document.getSelection();
      if (!p || !sel?.rangeCount || !p.contains(sel.anchorNode)) return;
      savedRange.current = sel.getRangeAt(0).cloneRange();
      const el = (sel.anchorNode instanceof Element ? sel.anchorNode : sel.anchorNode?.parentElement) as HTMLElement | null;
      if (!el) return;
      const cs = getComputedStyle(el), b = blockOf(el, p);
      const q = (c: string) => { try { return document.queryCommandState(c); } catch { return false; } };
      const tag = b?.tagName.toLowerCase() ?? "p";
      setState({
        bold: q("bold"), italic: q("italic"), under: q("underline"), strike: q("strikeThrough"), sup: q("superscript"), sub: q("subscript"),
        block: b?.classList.contains("title") ? "title" : ["h1", "h2", "h3", "blockquote", "pre"].includes(tag) ? tag : "p",
        font: cs.fontFamily.split(",")[0].replace(/["']/g, "").trim(), size: Math.round(parseFloat(cs.fontSize) * 0.75 * 2) / 2,
        align: getComputedStyle(b ?? el).textAlign.replace("start", "left").replace("end", "right"), ul: el.closest("li")?.parentElement?.tagName === "UL", ol: el.closest("li")?.parentElement?.tagName === "OL", table: !!el.closest("td,th"),
      });
    };
    document.addEventListener("selectionchange", on);
    return () => document.removeEventListener("selectionchange", on);
  }, []);

  // The native beforeinput (React's onBeforeInput is a different, older event): the Edit
  // menu's undo goes to ours, and typing still waiting to go into the history goes in
  // before Enter, paste and the like change the page.
  const onBefore = useRef<(e: InputEvent) => void>(() => {});
  useEffect(() => {
    onBefore.current = (e) => {
      const t = e.inputType ?? "";
      if (t === "historyUndo" || t === "historyRedo") { e.preventDefault(); history(t === "historyUndo" ? -1 : 1); return; }
      if (typed.current && !/^(insertText|insertCompositionText|deleteContent|deleteWord|insertReplacementText)/.test(t)) record(true);
    };
  });
  useEffect(() => {
    const p = page.current;
    if (!p) return;
    const on = (e: InputEvent) => onBefore.current(e);
    p.addEventListener("beforeinput", on);
    return () => p.removeEventListener("beforeinput", on);
  }, []);

  // ---------- commands ----------
  // The live selection wins when it's still on the page: selectionchange fires a task
  // later, so a quick keystroke-then-command would otherwise act on the range before it.
  const restore = () => {
    const p = page.current, s = document.getSelection();
    if (!p) return;
    const live = s?.rangeCount && p.contains(s.getRangeAt(0).startContainer) ? s.getRangeAt(0).cloneRange() : null, r = live ?? savedRange.current;
    p.focus();
    if (r && p.contains(r.startContainer)) { s?.removeAllRanges(); s?.addRange(r); }
    // Typing not yet in the history goes in first, so undoing this command lands on it.
    if (typed.current) record(true);
  };
  const exec = (cmd: string, val?: string, css = true) => { restore(); document.execCommand("styleWithCSS", false, String(css)); document.execCommand(cmd, false, val); done(); };
  const blocksInSelection = () => {
    const p = page.current!, sel = document.getSelection();
    if (!sel?.rangeCount) return [];
    const r = sel.getRangeAt(0), all = [...p.querySelectorAll<HTMLElement>("p,h1,h2,h3,h4,h5,h6,li,blockquote,pre,td,th")];
    const hit = all.filter((b) => r.intersectsNode(b) && ![...b.children].some((c) => all.includes(c as HTMLElement) && r.intersectsNode(c)));
    return hit.length ? hit : [blockOf(r.startContainer, p)].filter(Boolean) as HTMLElement[];
  };
  const style = (v: string) => {
    restore();
    if (v === "title") { document.execCommand("formatBlock", false, "<h1>"); blocksInSelection().forEach((b) => b.classList.add("title")); }
    else { document.execCommand("formatBlock", false, `<${v}>`); blocksInSelection().forEach((b) => b.classList.remove("title")); }
    done();
  };
  const fontSize = (pt: number) => {
    restore();
    document.execCommand("styleWithCSS", false, "false");
    document.execCommand("fontSize", false, "7");
    page.current!.querySelectorAll<HTMLElement>('font[size="7"]').forEach((f) => { const s = document.createElement("span"); s.style.fontSize = `${pt}pt`; s.append(...f.childNodes); f.replaceWith(s); });
    done();
  };
  const spacing = (v: string) => { restore(); blocksInSelection().forEach((b) => { b.style.lineHeight = v === "1" ? "1" : v; }); done(); };
  const list = (kind: "ul" | "ol") => { restore(); toggleList(page.current!, blocksInSelection(), kind); done(); };
  const insertHtml = (html: string) => { restore(); document.execCommand("insertHTML", false, html); done(); };
  const cell = () => { const s = document.getSelection(); return (s?.anchorNode instanceof Element ? s.anchorNode : s?.anchorNode?.parentElement)?.closest("td,th") as HTMLTableCellElement | null; };
  const tableOp = (op: "rowAbove" | "rowBelow" | "colLeft" | "colRight" | "delRow" | "delCol" | "delTable") => {
    const c = cell();
    if (!c) return;
    const tr = c.parentElement as HTMLTableRowElement, table = c.closest("table")!, i = c.cellIndex;
    const blank = (tag = "td") => { const n = document.createElement(tag); n.innerHTML = "<br>"; return n; };
    if (op === "rowAbove" || op === "rowBelow") { const n = document.createElement("tr"); [...tr.cells].forEach(() => n.appendChild(blank())); tr.parentElement!.insertBefore(n, op === "rowAbove" ? tr : tr.nextSibling); }
    else if (op === "colLeft" || op === "colRight") for (const row of table.rows) { const ref = row.cells[i]; const n = blank(ref?.tagName.toLowerCase()); row.insertBefore(n, op === "colLeft" ? ref ?? null : ref?.nextSibling ?? null); }
    else if (op === "delRow") { tr.remove(); if (!table.rows.length) table.remove(); }
    else if (op === "delCol") { for (const row of table.rows) row.cells[i]?.remove(); if (!table.rows[0]?.cells.length) table.remove(); }
    else table.remove();
    done();
  };
  const table = (rows: number, cols: number) => {
    const cells = (tag: string) => Array.from({ length: cols }, () => `<${tag}><br></${tag}>`).join("");
    insertHtml(`<table data-new="1"><tbody><tr>${cells("th")}</tr>${Array.from({ length: rows - 1 }, () => `<tr>${cells("td")}</tr>`).join("")}</tbody></table><p><br></p>`);
    // The cursor goes into the first cell, ready to type.
    const t = page.current?.querySelector("table[data-new]");
    if (t) {
      t.removeAttribute("data-new");
      const first = t.querySelector("th,td")!, r = document.createRange();
      r.selectNodeContents(first); r.collapse(true);
      const s = document.getSelection(); s?.removeAllRanges(); s?.addRange(r);
    }
    tidy(page.current!);
    done();
    setPanel("");
  };
  const picture = async (f?: File | null) => {
    if (!f) return;
    // Large photos are scaled to 1600 px: plenty for a page, and the file stays small.
    const bmp = await createImageBitmap(f), k = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
    const c = document.createElement("canvas"); c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
    c.getContext("2d")!.drawImage(bmp, 0, 0, c.width, c.height);
    const url = c.toDataURL(/png|gif|svg/i.test(f.type) ? "image/png" : "image/jpeg", 0.88);
    const w = Math.min(c.width, Math.round(mmPx(pw - 2 * paper.margin)));
    insertHtml(`<img src="${url}" width="${w}" alt="">`);
  };

  // ---------- find and replace ----------
  const matches = (q: string, caseSens: boolean) => {
    const p = page.current;
    if (!p || !q) return [];
    const out: Range[] = [], walker = document.createTreeWalker(p, NodeFilter.SHOW_TEXT), needle = caseSens ? q : q.toLowerCase();
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const t = caseSens ? n.textContent! : n.textContent!.toLowerCase();
      for (let i = t.indexOf(needle); i >= 0; i = t.indexOf(needle, i + needle.length)) { const r = document.createRange(); r.setStart(n, i); r.setEnd(n, i + needle.length); out.push(r); }
    }
    return out;
  };
  const findNext = () => {
    const all = matches(find.q, find.match);
    setFind((f) => ({ ...f, n: all.length }));
    if (!all.length) return;
    const sel = document.getSelection(), cur = sel?.rangeCount ? sel.getRangeAt(0) : null;
    const next = all.find((r) => !cur || r.compareBoundaryPoints(Range.START_TO_END, cur) > 0 && !(r.startContainer === cur.startContainer && r.startOffset === cur.startOffset)) ?? all[0];
    sel?.removeAllRanges(); sel?.addRange(next);
    next.startContainer.parentElement?.scrollIntoView({ block: "center" });
  };
  const replaceOne = () => {
    const sel = document.getSelection(), t = sel?.toString() ?? "";
    if (t && (find.match ? t === find.q : t.toLowerCase() === find.q.toLowerCase())) { document.execCommand("insertText", false, find.r); done(); }
    findNext();
  };
  const replaceAll = () => {
    const all = matches(find.q, find.match).reverse();
    for (const r of all) { r.deleteContents(); r.insertNode(document.createTextNode(find.r)); }
    page.current?.normalize();
    setFind((f) => ({ ...f, n: 0 }));
    done();
    return all.length;
  };

  // ---------- files ----------
  async function openFile(f?: File | null) {
    if (!f) return;
    setErr(""); setOut(null);
    const ticket = ++opening.current;
    try {
      const ext = f.name.toLowerCase().split(".").pop() ?? "";
      const base = f.name.replace(/\.[^.]+$/, "");
      let html = "";
      if (ext === "docx") {
        const { docxHtml } = await import("@/lib/office/html");
        const full = await docxHtml(new Uint8Array(await f.arrayBuffer()));
        html = full.slice(full.indexOf("<body>") + 6, full.lastIndexOf("</body>"));
        const m = full.match(/@page \{ size: ([\d.]+)pt ([\d.]+)pt; margin: ([\d.]+)pt/);
        if (m) {
          const wmm = (+m[1] / 72) * 25.4, hmm = (+m[2] / 72) * 25.4, land = wmm > hmm, [a, b] = land ? [hmm, wmm] : [wmm, hmm];
          const size = (Object.keys(PAPERS) as Paper["size"][]).find((k) => Math.abs(PAPERS[k][0] - a) < 3 && Math.abs(PAPERS[k][1] - b) < 3) ?? "a4";
          if (ticket === opening.current) setPaper({ size, land, margin: Math.round(((+m[3] / 72) * 25.4) * 10) / 10 });
        }
      } else if (ext === "html" || ext === "htm") {
        const src = await f.text();
        const body = src.match(/<body[^>]*>([\s\S]*)<\/body>/i);
        html = body ? body[1] : src;
      } else if (ext === "md" || ext === "markdown") {
        const { markdownToHtml } = await import("@/lib/kit/lib/markdown");
        html = markdownToHtml(await f.text());
      } else if (ext === "txt" || f.type.startsWith("text/")) {
        html = (await f.text()).split(/\r?\n\r?\n/).map((p) => `<p>${p.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/\r?\n/g, "<br>") || "<br>"}</p>`).join("");
      } else throw new Error(t("Open a Word (.docx), HTML, Markdown or text file. For .doc, .odt or .rtf, save it as .docx first."));
      if (ticket !== opening.current) return;
      setName(base);
      setHtml(html);
    } catch (e) { if (ticket === opening.current) setErr((e as Error).message || t("Couldn't open that file.")); }
  }

  async function saveAs() {
    const p = page.current;
    if (!p) return;
    if (timer.current) persist();
    setBusy(true); setErr(""); setOut(null);
    try {
      const file = name.trim() || t("Document");
      if (save === "docx" || save === "pdf") {
        const docx = await toDocx(p, paper, file);
        if (save === "docx") setOut({ files: [{ name: `${file}.docx`, blob: docx, detail: t("{n|one:# word|other:# words}", { n: stats.words.toLocaleString() }) }] });
        else {
          const { officePdf } = await import("@/lib/office/topdf");
          const pdf = await officePdf(new Uint8Array(await docx.arrayBuffer()), "docx", {}, file);
          setOut({ pdf: new Blob([pdf as BlobPart], { type: "application/pdf" }), name: `${file}.pdf` });
        }
      } else if (save === "html") {
        const html = `<!doctype html><html><head><meta charset="utf-8"><title>${file.replace(/</g, "&lt;")}</title><style>body{font:11pt/1.15 Calibri,Carlito,Arial,sans-serif;max-width:${Math.round(mmPx(pw - 2 * paper.margin))}px;margin:40px auto;padding:0 16px;color:#111}table{border-collapse:collapse}td,th{border:1px solid #999;padding:4px 6px}img{max-width:100%}hr.page-break{break-after:page;border:0}</style></head><body>${p.innerHTML}</body></html>`;
        setOut({ html, name: `${file}.html` });
      } else if (save === "md") {
        const { htmlToMarkdown } = await import("@/lib/kit/lib/markdown");
        setOut({ text: htmlToMarkdown(p.innerHTML), name: `${file}.md` });
      } else setOut({ text: toText(p), name: `${file}.txt` });
    } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  }

  // ---------- keys ----------
  const onKey = (e: React.KeyboardEvent) => {
    const mod = e.metaKey || e.ctrlKey;
    const out = leaving.current;
    leaving.current = e.key === "Escape";
    if (e.key === "Tab" && out) return;
    if (mod && !e.altKey && (e.key.toLowerCase() === "z" || e.key.toLowerCase() === "y")) { e.preventDefault(); history(e.key.toLowerCase() === "y" || e.shiftKey ? 1 : -1); return; }
    if (mod && e.key.toLowerCase() === "s") { e.preventDefault(); void saveAs(); return; }
    if (mod && e.key.toLowerCase() === "f") { e.preventDefault(); setPanel("find"); return; }
    if (mod && e.key.toLowerCase() === "k") { e.preventDefault(); setPanel("link"); return; }
    // Done here so every browser gives the same <b>/<i>/<u>, not only those that map the keys.
    const mark = { b: "bold", i: "italic", u: "underline" }[e.key.toLowerCase()];
    if (mod && !e.shiftKey && !e.altKey && mark) { e.preventDefault(); exec(mark, undefined, false); return; }
    if (e.key === "Tab") {
      const c = cell();
      if (c) { e.preventDefault(); const cells = [...c.closest("table")!.querySelectorAll("td,th")], i = cells.indexOf(c) + (e.shiftKey ? -1 : 1), n = cells[i]; if (n) { const r = document.createRange(); r.selectNodeContents(n); r.collapse(false); const s = document.getSelection(); s?.removeAllRanges(); s?.addRange(r); } else if (!e.shiftKey) { tableOp("rowBelow"); } return; }
      e.preventDefault();
      if (state.ul || state.ol) document.execCommand(e.shiftKey ? "outdent" : "indent");
      else document.execCommand("insertText", false, " ");
    }
  };
  // Pasted HTML is cleaned the same way as opened files; pasted pictures go in as pictures.
  const onPaste = (e: React.ClipboardEvent) => {
    const f = [...e.clipboardData.files].find((x) => x.type.startsWith("image/"));
    if (f) { e.preventDefault(); void picture(f); return; }
    const html = e.clipboardData.getData("text/html");
    if (html) { e.preventDefault(); document.execCommand("insertHTML", false, clean(html.replace(/^[\s\S]*<!--StartFragment-->|<!--EndFragment-->[\s\S]*$/g, ""))); done(); }
  };

  // ---------- toolbar ----------
  const btn = (on: boolean, icon: React.ReactNode, label: string, run: () => void, key?: string) => (
    <button key={label} type="button" aria-pressed={on} aria-label={label} title={key ? `${label} (${key})` : label} onMouseDown={(e) => e.preventDefault()} onClick={run}
      className={`icon-btn h-8 w-8 shrink-0 ${on ? "bg-brand text-brand-ink" : ""}`}>{icon}</button>
  );
  const sep = (k: string) => <span key={k} className="mx-0.5 h-6 w-px shrink-0 bg-line" />;
  const sel = (label: string, value: string, opts: [string, string][], set: (v: string) => void, w = "w-32") => (
    <select aria-label={label} title={label} className={`field h-8 shrink-0 px-2 py-0 text-[13px] ${w}`} value={value} onMouseDown={() => restore()} onChange={(e) => set(e.target.value)}>
      {!opts.some(([v]) => v === value) && <option value={value}>{value}</option>}
      {opts.map(([v, n]) => <option key={v} value={v}>{t(n)}</option>)}
    </select>
  );

  return (
    <div className="doc grid gap-3">
      <style>{fontFaces(fontBase())}</style>
      <div className="flex flex-wrap items-center gap-2">
        <input aria-label={t("Document name")} className="field h-9 w-56 font-semibold" value={name} onChange={(e) => { setName(e.target.value); keep(); }} />
        <span className="text-[13px] text-muted" aria-live="polite">{kept ? t("Kept in this browser") : kept === false ? t("Too big to keep in this browser: save it as a file") : ""}</span>
        <span id="doc-keys" className="sr-only">{t("Tab indents. To leave the page, press Escape, then Tab.")}</span>
        <span className="ms-auto flex flex-wrap gap-2">
          <button type="button" className="btn h-9" onClick={() => setPanel(panel === "new" ? "" : "new")}><FilePlus2 size={16} />{t("New")}</button>
          <label className="btn h-9 cursor-pointer"><FileUp size={16} />{t("Open")}<input type="file" className="sr-only" accept=".docx,.html,.htm,.md,.markdown,.txt,text/plain" onChange={(e) => { void openFile(e.target.files?.[0]); e.target.value = ""; }} /></label>
        </span>
      </div>
      {panel === "new" && (
        <div className="card flex flex-wrap gap-2 p-3" role="group" aria-label={t("Start from")}>
          {TEMPLATES.map(([k, n, html]) => <button key={k} type="button" className="btn h-9" onClick={() => { setName(k === "blank" ? t("Document") : t(n)); setHtml(dated(html)); setPanel(""); page.current?.focus(); }}>{t(n)}</button>)}
          <span className="self-center text-[13px] text-muted">{t("Starting again replaces what's on the page.")}</span>
        </div>
      )}
      <div className="doc-bar card flex items-center gap-1 overflow-x-auto p-1.5 lg:flex-wrap" role="toolbar" aria-label={t("Formatting")}>
        {btn(false, <Undo2 size={15} />, t("Undo"), () => history(-1), "Ctrl+Z")}{btn(false, <Redo2 size={15} />, t("Redo"), () => history(1), "Ctrl+Y")}{sep("s0")}
        {sel(t("Style"), state.block, STYLES, style)}
        {sel(t("Font"), state.font, FONTS, (v) => exec("fontName", v), "w-36")}
        {sel(t("Size"), String(state.size), SIZES.map((s) => [String(s), String(s)]), (v) => fontSize(+v), "w-16")}{sep("s1")}
        {/* Marks as tags (<b>, <i>…), as Ctrl+B writes them, so Markdown and other editors read them. */}
        {btn(state.bold, <Bold size={15} />, t("Bold"), () => exec("bold", undefined, false), "Ctrl+B")}{btn(state.italic, <Italic size={15} />, t("Italic"), () => exec("italic", undefined, false), "Ctrl+I")}
        {btn(state.under, <Underline size={15} />, t("Underline"), () => exec("underline", undefined, false), "Ctrl+U")}{btn(state.strike, <Strikethrough size={15} />, t("Strikethrough"), () => exec("strikeThrough", undefined, false))}
        {btn(state.sup, <Superscript size={15} />, t("Superscript"), () => exec("superscript", undefined, false))}{btn(state.sub, <Subscript size={15} />, t("Subscript"), () => exec("subscript", undefined, false))}
        <label className="icon-btn relative h-8 w-8 shrink-0 cursor-pointer" title={t("Text colour")} onMouseDown={() => restore()}><Palette size={15} /><input type="color" aria-label={t("Text colour")} className="absolute inset-0 cursor-pointer opacity-0" onChange={(e) => exec("foreColor", e.target.value)} /></label>
        <label className="icon-btn relative h-8 w-8 shrink-0 cursor-pointer" title={t("Highlight")} onMouseDown={() => restore()}><Highlighter size={15} /><input type="color" aria-label={t("Highlight colour")} defaultValue="#fff59d" className="absolute inset-0 cursor-pointer opacity-0" onChange={(e) => exec("hiliteColor", e.target.value)} /></label>
        {btn(false, <Eraser size={15} />, t("Clear formatting"), () => { exec("removeFormat"); exec("unlink"); })}{sep("s2")}
        {btn(state.align === "left", <AlignLeft size={15} />, t("Align left"), () => exec("justifyLeft"))}{btn(state.align === "center", <AlignCenter size={15} />, t("Centre"), () => exec("justifyCenter"))}
        {btn(state.align === "right", <AlignRight size={15} />, t("Align right"), () => exec("justifyRight"))}{btn(state.align === "justify", <AlignJustify size={15} />, t("Justify"), () => exec("justifyFull"))}
        {sel(t("Line spacing"), "", [["", N_("Spacing")], ...SPACING], (v) => v && spacing(v), "w-24")}{sep("s3")}
        {btn(state.ul, <List size={15} />, t("Bullets"), () => list("ul"))}{btn(state.ol, <ListOrdered size={15} />, t("Numbering"), () => list("ol"))}
        {btn(false, <IndentDecrease size={15} />, t("Decrease indent"), () => exec("outdent"))}{btn(false, <IndentIncrease size={15} />, t("Increase indent"), () => exec("indent"))}{sep("s4")}
        {btn(panel === "link", <Link2 size={15} />, t("Link"), () => { setLink(""); setPanel(panel === "link" ? "" : "link"); }, "Ctrl+K")}
        <label className="icon-btn h-8 w-8 shrink-0 cursor-pointer" title={t("Picture")} onMouseDown={() => restore()}><ImagePlus size={15} /><input type="file" accept="image/*" aria-label={t("Insert a picture")} className="sr-only" onChange={(e) => { void picture(e.target.files?.[0]); e.target.value = ""; }} /></label>
        {btn(panel === "table", <Table2 size={15} />, t("Table"), () => setPanel(panel === "table" ? "" : "table"))}
        {btn(false, <Minus size={15} />, t("Horizontal line"), () => exec("insertHorizontalRule"))}
        {btn(false, <Scissors size={15} />, t("Page break"), () => insertHtml('<hr class="page-break"><p><br></p>'))}{sep("s5")}
        {btn(panel === "find", <Search size={15} />, t("Find and replace"), () => setPanel(panel === "find" ? "" : "find"), "Ctrl+F")}
        <button type="button" className="pill h-8 shrink-0 px-2 text-[13px]" onClick={() => setPanel(panel === "page" ? "" : "page")} aria-pressed={panel === "page"} aria-label={paper.land ? t("Page setup: {paper}, landscape", { paper: PAPERS[paper.size][2] }) : t("Page setup: {paper}", { paper: PAPERS[paper.size][2] })} title={t("Paper, orientation and margins")}>{PAPERS[paper.size][2]}{paper.land ? " ⟷" : ""}</button>
        {btn(false, <ZoomOut size={15} />, t("Zoom out"), () => setZoom(Math.max(0.3, z - 0.1)))}
        <button type="button" className="pill h-8 shrink-0 px-2 text-[13px] tabular" onClick={() => setZoom(zoom === "fit" ? (reflow ? fitZ : 1) : "fit")} title={reflow ? t("Show the whole page") : t("Fit to width or 100%")}>{reflow ? t("Page") : zoom === "fit" ? t("Fit") : `${Math.round(z * 100)}%`}</button>
        {btn(false, <ZoomIn size={15} />, t("Zoom in"), () => setZoom(Math.min(3, z + 0.1)))}
      </div>
      {panel === "link" && (
        <form className="card flex flex-wrap items-center gap-2 p-3" onSubmit={(e) => { e.preventDefault(); const u = link.trim(); if (u) exec("createLink", /^(https?:|mailto:|tel:|#)/i.test(u) ? u : `https://${u}`); setPanel(""); }}>
          <input className="field h-9 min-w-0 flex-1" aria-label={t("Web address")} placeholder={t("example.com or name@example.com")} value={link} onChange={(e) => setLink(e.target.value)} autoFocus />
          <button className="btn btn-primary h-9" type="submit">{t("Add link")}</button>
          <button className="btn h-9" type="button" onClick={() => { exec("unlink"); setPanel(""); }}>{t("Remove link")}</button>
        </form>
      )}
      {panel === "table" && (
        <div className="card flex flex-wrap items-center gap-3 p-3">
          <span className="text-[13px] text-muted">{t("New table")}</span>
          {[[2, 2], [3, 3], [4, 3], [5, 4], [8, 5]].map(([r, c]) => <button key={`${r}x${c}`} type="button" className="btn h-8" onMouseDown={(e) => e.preventDefault()} onClick={() => table(r, c)}>{c} × {r}</button>)}
          {state.table && <>
            <span className="h-6 w-px bg-line" />
            {([["rowAbove", N_("Row above")], ["rowBelow", N_("Row below")], ["colLeft", N_("Column left")], ["colRight", N_("Column right")], ["delRow", N_("Delete row")], ["delCol", N_("Delete column")], ["delTable", N_("Delete table")]] as const).map(([op, l]) => <button key={op} type="button" className="btn h-8" onMouseDown={(e) => e.preventDefault()} onClick={() => tableOp(op)}>{t(l)}</button>)}
          </>}
        </div>
      )}
      {panel === "find" && (
        <div className="card flex flex-wrap items-center gap-2 p-3">
          <input className="field h-9 w-44" aria-label={t("Find")} placeholder={t("Find")} value={find.q} onChange={(e) => setFind({ ...find, q: e.target.value, n: matches(e.target.value, find.match).length })} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); findNext(); } }} autoFocus />
          <input className="field h-9 w-44" aria-label={t("Replace with")} placeholder={t("Replace with")} value={find.r} onChange={(e) => setFind({ ...find, r: e.target.value })} />
          <label className="flex items-center gap-1.5 text-[13px]"><input type="checkbox" checked={find.match} onChange={(e) => setFind({ ...find, match: e.target.checked, n: matches(find.q, e.target.checked).length })} />{t("Match case")}</label>
          <button type="button" className="btn h-9" onClick={findNext}><Search size={15} />{t("Next")}</button>
          <button type="button" className="btn h-9" onClick={replaceOne}><Replace size={15} />{t("Replace")}</button>
          <button type="button" className="btn h-9" onClick={replaceAll}>{t("Replace all")}</button>
          <span className="text-[13px] text-muted" aria-live="polite">{find.q ? t("{n} found", { n: find.n }) : ""}</span>
        </div>
      )}
      {panel === "page" && (
        <div className="card flex flex-wrap items-end gap-3 p-3">
          <label className="grid gap-1 text-[13px] font-medium text-muted">{t("Paper")}<select className="field h-9" value={paper.size} onChange={(e) => { setPaper({ ...paper, size: e.target.value as Paper["size"] }); keep(); }}>{(Object.keys(PAPERS) as Paper["size"][]).map((k) => <option key={k} value={k}>{PAPERS[k][2]} ({PAPERS[k][0]} × {PAPERS[k][1]} mm)</option>)}</select></label>
          <label className="grid gap-1 text-[13px] font-medium text-muted">{t("Orientation")}<select className="field h-9" value={paper.land ? "l" : "p"} onChange={(e) => { setPaper({ ...paper, land: e.target.value === "l" }); keep(); }}><option value="p">{t("Portrait")}</option><option value="l">{t("Landscape")}</option></select></label>
          <label className="grid gap-1 text-[13px] font-medium text-muted">{t("Margins")}<select className="field h-9" value={String(paper.margin)} onChange={(e) => { setPaper({ ...paper, margin: +e.target.value }); keep(); }}>{([[12.7, N_("Narrow (1.27 cm)")], [19.05, N_("Moderate (1.9 cm)")], [25.4, N_("Normal (2.54 cm)")], [38.1, N_("Wide (3.81 cm)")]] as const).map(([v, l]) => <option key={v} value={String(v)}>{t(l)}</option>)}{![12.7, 19.05, 25.4, 38.1].includes(paper.margin) && <option value={String(paper.margin)}>{paper.margin} mm</option>}</select></label>
        </div>
      )}
      <div ref={scroller} className="doc-desk overflow-auto rounded-[16px] p-3" onClick={(e) => { const t = e.target as HTMLElement; setImg(t.tagName === "IMG" && page.current?.contains(t) ? (t as HTMLImageElement) : null); }}>
        <div className="mx-auto" style={{ width: reflow ? "100%" : mmPx(pw) * z }}>
          <div ref={page} className="doc-page" data-reflow={reflow || undefined} contentEditable suppressContentEditableWarning spellCheck aria-label={t("Document text")} role="textbox" aria-multiline="true" aria-describedby="doc-keys"
            style={reflow ? { width: "100%", minHeight: "60vh", padding: 16 } : { width: mmPx(pw), minHeight: mmPx(ph), padding: mmPx(paper.margin), zoom: z, ["--page-h" as string]: `${mmPx(ph)}px` }}
            onInput={(e) => {
              if (page.current) wrapLoose(page.current);
              const t = (e.nativeEvent as InputEvent).inputType ?? "";
              if (/^(insertText|insertCompositionText|deleteContent|deleteWord|insertReplacementText)/.test(t)) { if (typed.current) clearTimeout(typed.current); typed.current = setTimeout(() => record(true), 400); }
              else record();
              keep();
            }} onKeyDown={onKey} onPaste={onPaste} />
        </div>
      </div>
      {img && (
        <div className="card flex flex-wrap items-center gap-2 p-3" role="group" aria-label={t("Picture")}>
          <span className="text-[13px] text-muted">{t("Picture width")}</span>
          {[25, 50, 75, 100].map((p) => <button key={p} type="button" className="btn h-8" onClick={() => { img.removeAttribute("height"); img.width = Math.round((mmPx(pw - 2 * paper.margin) * p) / 100); done(); }}>{p}%</button>)}
          <span className="h-6 w-px bg-line" />
          {(["left", "center", "right"] as const).map((a) => <button key={a} type="button" className="btn h-8" onClick={() => { img.style.display = "block"; img.style.marginLeft = a === "left" ? "0" : "auto"; img.style.marginRight = a === "right" ? "0" : "auto"; done(); }}>{a === "center" ? t("Centre") : a === "left" ? t("Left") : t("Right")}</button>)}
          <button type="button" className="btn h-8" onClick={() => { img.remove(); setImg(null); done(); }}>{t("Delete picture")}</button>
        </div>
      )}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[13px] text-muted tabular" aria-live="polite">
        <span>{t("{n|one:# word|other:# words}", { n: stats.words.toLocaleString() })}</span><span>{t("{n|one:# character|other:# characters}", { n: stats.chars.toLocaleString() })}</span><span>{t("{n|one:About # page|other:About # pages}", { n: stats.pages })}</span>
      </div>
      <div className="card flex flex-wrap items-end gap-3 p-4">
        <label className="grid gap-1 text-[13px] font-medium text-muted">{t("Save as")}<select className="field h-10 w-48" value={save} onChange={(e) => setSave(e.target.value)}><option value="docx">Word (.docx)</option><option value="pdf">PDF</option><option value="html">{t("Web page (.html)")}</option><option value="md">Markdown (.md)</option><option value="txt">{t("Plain text (.txt)")}</option></select></label>
        <button type="button" className="btn btn-primary h-10" onClick={saveAs} disabled={busy}><Download size={16} />{busy ? t("Saving…") : t("Save")}</button>
      </div>
      <section aria-live="polite" aria-busy={busy} className="min-w-0">
        {err && <Result out={{ error: err }} tool={tool} />}
        {out && <Result out={out} tool={tool} />}
      </section>
    </div>
  );
}

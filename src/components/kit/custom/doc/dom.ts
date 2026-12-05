// The Document Editor's work on the page itself (components/kit/custom/DocEditor.tsx):
// blocks, loose text, undo snapshots, lists and table cells. Plain DOM, no React.

// The block (paragraph, heading, list item, cell) holding a node.
export const blockOf = (n: Node | null, root: HTMLElement): HTMLElement | null => {
  for (let el = n instanceof Element ? n : n?.parentElement ?? null; el && el !== root; el = el.parentElement) if (/^(P|H[1-6]|LI|BLOCKQUOTE|PRE|TD|TH|DIV)$/.test(el.tagName)) return el as HTMLElement;
  return null;
};

// Text typed straight onto the page (after select-all + delete, say) goes into a
// paragraph, so styles, lists and Word export always have a block to work on. The
// moved nodes keep their identity, so the caret is put back exactly where it was.
const BLOCK = /^(P|H[1-6]|UL|OL|LI|TABLE|BLOCKQUOTE|PRE|DIV|HR|FIGURE)$/;
export function wrapLoose(root: HTMLElement) {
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
export class History {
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
export function toggleList(root: HTMLElement, blocks: HTMLElement[], kind: "ul" | "ol") {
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

// ---------- tables ----------
// Each row of a table as grid slots, every slot pointing at the cell covering it (row and
// column spans counted), so merging and splitting work on what's seen.
export function tableGrid(table: HTMLTableElement): HTMLTableCellElement[][] {
  const g: HTMLTableCellElement[][] = [];
  [...table.rows].forEach((tr, r) => {
    g[r] ??= [];
    let c = 0;
    for (const td of [...tr.cells]) {
      while (g[r][c]) c++;
      const cs = Math.max(1, td.colSpan || 1), rs = Math.max(1, td.rowSpan || 1);
      for (let y = 0; y < rs; y++) for (let x = 0; x < cs; x++) (g[r + y] ??= [])[c + x] = td;
      c += cs;
    }
  });
  return g;
}

// The cells the selection touches (one cell when the cursor is just in it).
export function cellsInSelection(root: HTMLElement): HTMLTableCellElement[] {
  const s = document.getSelection();
  if (!s?.rangeCount) return [];
  const r = s.getRangeAt(0);
  const at = (n: Node) => (n instanceof Element ? n : n.parentElement)?.closest("td,th") as HTMLTableCellElement | null;
  const a = at(r.startContainer), table = a?.closest("table");
  if (!a || !table || !root.contains(table)) return [];
  if (r.collapsed) return [a];
  return [...table.querySelectorAll<HTMLTableCellElement>("td,th")].filter((td) => td.closest("table") === table && r.intersectsNode(td));
}

// Cells into one, covering the rectangle around them; their words go into the first.
// False when the rectangle would cut through a cell already merged.
export function mergeCells(cells: HTMLTableCellElement[]): boolean {
  if (cells.length < 2) return false;
  const table = cells[0].closest("table")!, g = tableGrid(table);
  let r1 = Infinity, r2 = -1, c1 = Infinity, c2 = -1;
  g.forEach((row, r) => row.forEach((td, c) => { if (cells.includes(td)) { r1 = Math.min(r1, r); r2 = Math.max(r2, r); c1 = Math.min(c1, c); c2 = Math.max(c2, c); } }));
  if (r2 < 0) return false;
  const inside = new Set<HTMLTableCellElement>();
  for (let r = r1; r <= r2; r++) for (let c = c1; c <= c2; c++) { const td = g[r]?.[c]; if (!td) return false; inside.add(td); }
  // A cell reaching out of the rectangle can't be merged into it.
  let cut = false;
  g.forEach((row, r) => row.forEach((x, c) => { if (inside.has(x) && (r < r1 || r > r2 || c < c1 || c > c2)) cut = true; }));
  if (cut) return false;
  const first = g[r1][c1];
  for (const td of inside) {
    if (td === first) continue;
    if ((td.textContent ?? "").trim() || td.querySelector("img")) { if ((first.textContent ?? "").trim()) first.appendChild(document.createElement("br")); while (td.firstChild) first.appendChild(td.firstChild); }
    td.remove();
  }
  first.colSpan = c2 - c1 + 1; first.rowSpan = r2 - r1 + 1;
  if (first.colSpan === 1) first.removeAttribute("colspan");
  if (first.rowSpan === 1) first.removeAttribute("rowspan");
  return true;
}

// A merged cell back into single cells, the words staying in the first.
export function splitCell(td: HTMLTableCellElement): boolean {
  const cs = td.colSpan || 1, rs = td.rowSpan || 1;
  if (cs < 2 && rs < 2) return false;
  const table = td.closest("table")!, g = tableGrid(table), rows = [...table.rows];
  let r0 = -1, c0 = -1;
  g.forEach((row, r) => row.forEach((x, c) => { if (x === td && r0 < 0) { r0 = r; c0 = c; } }));
  td.removeAttribute("colspan"); td.removeAttribute("rowspan");
  const blank = () => { const n = document.createElement(td.tagName === "TH" ? "th" : "td"); n.innerHTML = "<br>"; return n; };
  for (let k = 1; k < cs; k++) td.after(blank());
  for (let r = r0 + 1; r < r0 + rs && rows[r]; r++) {
    // Before the first cell of this row that starts to the right of the split one.
    const after = [...rows[r].cells].find((x) => (g[r]?.indexOf(x) ?? -1) > c0) ?? null;
    for (let k = 0; k < cs; k++) rows[r].insertBefore(blank(), after);
  }
  return true;
}

// The picture's pane: zoom and pan, the pointer, and the overlay (hover, selection, handles,
// the box being drawn, the crop frame, the caret). None of it goes through React: a pointer move
// changes refs and asks for one overlay redraw on the next frame; a drag shows its document with
// `host.preview` (a redraw of just the part that changed) and hands it to history on release.
import type { Elem } from "@/lib/kit/lib/shot-vision";
import { add, find, newId, put, shift, type BoxO, type Doc, type LineO, type Obj, type PenO, type Pt, type Rect, type TextO } from "./doc";
import { frameOf, handles, hit, inRect, local, norm, rotOf, textHit } from "./geom";
import { draws } from "./render";
import { bend, edges, layout, lineX } from "./text";
import { has, tintURL, type Mask, type MaskOp } from "./masks";
import { bendPt, unbendPt } from "@/lib/kit/lib/arc";
import type { Tool } from "./tools";

// A chosen area: a box (r), an outline (pts), or any shape (m: a mask, from a brush, the wand, or
// shapes added and taken away), r then being the box round it.
export type Sel = { k: "obj"; id: string } | { k: "el"; id: number } | { k: "area"; r: Rect; pts: Pt[] | null; m?: Mask } | null;
export type Style = { color: string; sw: number; fill: string; blur: "blur" | "pixel" | "redact"; emoji: string; marker: string; textColor: string; size: number; brush: number; tol: number; wandAll: boolean };
// A part lifted out: its soft cut-out (at x, y) and the background rebuilt under it (at fx, fy).
export type Lifted = { x: number; y: number; w: number; h: number; cut: string; fx: number; fy: number; fw: number; fh: number; fill: string };

export interface Host {
  doc(): Doc;
  preview(d: Doc): void;
  commit(d: Doc, label: string): void;
  elems(): Elem[];
  tool(): Tool;
  setTool(t: Tool): void;
  sel(): Sel;
  select(s: Sel): void;
  style(): Style;
  lift(s: Sel): Promise<Lifted | null>;
  lifted(s: Sel): void;
  retype(el: Elem, at: Pt): void;
  // Whether a line of the picture can be retyped (read, or still being read).
  readable(el: Elem): boolean;
  scanText(): boolean;
  scanTextAt(x: number, y: number): Elem | null;
  lineState(el: Elem): "read" | "unsure" | "unread";
  // A click on the picture in the select tool: the words under it opened for typing, found from
  // the click itself; else the part under it chosen (Editor.clickText).
  // `force` (a double click): the words even inside a logo or badge, which a click selects whole.
  clickText(x: number, y: number, under: Elem | null, force?: boolean): void;
  // The letter under a point chosen alone (or added to what's chosen), as an area.
  pickLetter(x: number, y: number, add: boolean): void;
  // Something is being dragged: an answer to an earlier click that comes in now is stale.
  dragging(): void;
  // Focus the typing box now, inside the click: a phone opens its keyboard only then.
  prime(): void;
  editText(id: string, at?: Pt, word?: boolean): void;
  editing(): { id: string; s: number; e: number } | null;
  endEdit(): void;
  recolorAt(p: Pt): void;
  crop(): Rect | null;
  setCrop(r: Rect): void;
  onZoom(z: number): void;
  // A shape added to, taken from or put in place of the chosen area; the wand at a point.
  selectShape(shape: { r: Rect; pts: Pt[] | null } | { stroke: Pt[] }, op: MaskOp): void;
  wand(x: number, y: number, op: MaskOp): void;
}

type Drag =
  | { k: "move"; id: string; from: Doc; x: number; y: number; o: Obj; dup: boolean }
  | { k: "handle"; id: string; h: string; from: Doc; o: Obj; x: number; y: number }
  | { k: "make"; id: string; from: Doc; x: number; y: number }
  | { k: "lift"; s: Sel; x: number; y: number; copy: boolean; from: Doc; id: string | null; started: boolean; dx: number; dy: number }
  | { k: "area"; x: number; y: number; pts: Pt[] | null; op?: MaskOp }
  | { k: "brush"; pts: Pt[]; op: MaskOp }
  | { k: "crop"; h: string; x: number; y: number; o: Rect }
  | { k: "pan"; x: number; y: number; px: number; py: number }
  | { k: "tap"; x: number; y: number; el: Elem | null; alt?: boolean; add?: boolean };

const SVGNS = "http://www.w3.org/2000/svg";
const esc = (n: number) => (Math.round(n * 100) / 100).toString();

export class Stage {
  z = 1; px = 0; py = 0;
  private drag: Drag | null = null;
  private hover: { k: "obj"; id: string } | { k: "el"; id: number } | null = null;
  private pointers = new Map<number, Pt>();
  private pinch: { d: number; z: number; mx: number; my: number; px: number; py: number } | null = null;
  private raf = 0;
  private space = false;
  private lastTap = { t: 0, x: 0, y: 0 };
  private fitted = false;
  private ro: ResizeObserver;

  // `typer`: the invisible box that takes the keys, kept over the text being typed (so a phone's
  // keyboard and input methods work there).
  constructor(private pane: HTMLDivElement, private board: HTMLDivElement, private svg: SVGSVGElement, private typer: HTMLTextAreaElement, private host: Host) {
    pane.addEventListener("pointerdown", this.down);
    pane.addEventListener("pointermove", this.move);
    pane.addEventListener("pointerup", this.up);
    pane.addEventListener("pointercancel", this.up);
    pane.addEventListener("pointerleave", this.leave);
    pane.addEventListener("wheel", this.wheel, { passive: false });
    pane.addEventListener("dblclick", this.dbl);
    this.ro = new ResizeObserver(() => { if (!this.fitted || this.autoFit) this.fit(); else this.apply(); });
    this.ro.observe(pane);
  }
  autoFit = true;
  destroy() {
    const p = this.pane;
    p.removeEventListener("pointerdown", this.down); p.removeEventListener("pointermove", this.move); p.removeEventListener("pointerup", this.up);
    p.removeEventListener("pointercancel", this.up); p.removeEventListener("pointerleave", this.leave); p.removeEventListener("wheel", this.wheel); p.removeEventListener("dblclick", this.dbl);
    this.ro.disconnect();
    cancelAnimationFrame(this.raf);
  }
  setSpace(on: boolean) { this.space = on; this.pane.dataset.pan = on ? "1" : ""; }
  // A polygon being drawn (the select-with-straight-sides tool): its corners so far, and where the
  // pointer is (the side to come).
  private poly: { pts: Pt[]; op: MaskOp } | null = null;
  private polyAt: Pt | null = null;
  closePoly() {
    const p = this.poly;
    this.poly = null; this.polyAt = null;
    if (p && p.pts.length > 2) {
      const xs = p.pts.map((q) => q[0]), ys = p.pts.map((q) => q[1]);
      this.host.selectShape({ r: { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) }, pts: p.pts }, p.op);
    }
    this.redraw();
  }
  cancelPoly() { if (this.poly) { this.poly = null; this.polyAt = null; this.redraw(); return true; } return false; }
  // Inside the chosen area (its mask's pixels where it has one).
  private inArea(s: Sel, x: number, y: number) { return s?.k === "area" && inRect(s.r, x, y) && (!s.m || has(s.m, x, y)); }

  // ------------------------------------------------------------ view
  // What the board shows: the crop (when not cropping) inside the frame's padding.
  view() { return viewOf(this.host.doc(), this.host.tool()); }
  // The part of the pane covered at the bottom (a phone's open options sheet): the picture fits
  // and centres in what's left above it.
  private below = 0;
  setBelow(px: number) { if (px !== this.below) { this.below = px; this.fit(); } }
  fit() {
    const r = this.pane.getBoundingClientRect(), v = this.view();
    if (!r.width || !r.height) return;
    const m = r.width < 600 ? 12 : 28, H = Math.max(80, r.height - this.below);
    const z = Math.min((r.width - 2 * m) / v.W, (H - 2 * m) / v.H, v.W < r.width / 3 ? 2 : 1);
    this.z = Math.max(0.02, z);
    this.px = (r.width - v.W * this.z) / 2; this.py = (H - v.H * this.z) / 2;
    this.fitted = true; this.autoFit = true;
    this.apply();
  }
  focusLine(line: Rect) {
    const r = this.pane.getBoundingClientRect(), v = this.view();
    const h = Math.max(80, r.height - this.below);
    this.z = Math.max(.02, Math.min(6, r.width * .86 / line.w, h * .65 / line.h));
    this.px = r.width / 2 - (line.x + line.w / 2 - v.c.x + v.pad) * this.z;
    this.py = h / 2 - (line.y + line.h / 2 - v.c.y + v.pad) * this.z;
    this.autoFit = false;
    this.apply();
  }
  zoomAt(z: number, mx: number, my: number) {
    z = Math.max(0.05, Math.min(16, z));
    this.px = mx - ((mx - this.px) * z) / this.z; this.py = my - ((my - this.py) * z) / this.z; this.z = z;
    this.autoFit = false;
    this.apply();
  }
  zoomBy(k: number) { const r = this.pane.getBoundingClientRect(); this.zoomAt(this.z * k, r.width / 2, r.height / 2); }
  apply() {
    this.board.style.transform = `translate(${this.px}px, ${this.py}px) scale(${this.z})`;
    this.host.onZoom(this.z);
    this.redraw();
  }
  // Screen (relative to the pane) → picture pixels, and back.
  toDoc(sx: number, sy: number): Pt { const v = this.view(); return [(sx - this.px) / this.z - v.pad + v.c.x, (sy - this.py) / this.z - v.pad + v.c.y]; }
  toScr(x: number, y: number): Pt { const v = this.view(); return [this.px + (x - v.c.x + v.pad) * this.z, this.py + (y - v.c.y + v.pad) * this.z]; }
  private at(e: PointerEvent | MouseEvent | WheelEvent): Pt { const r = this.pane.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; }

  // ------------------------------------------------------------ picking
  private topObj(x: number, y: number, tol: number): Obj | null {
    const d = this.host.doc();
    for (let i = d.objects.length - 1; i >= 0; i--) { const o = d.objects[i]; if (o.kind !== "patch" && hit(o, x, y, tol)) return o; }
    return null;
  }
  // The smallest detected part under a point (a line of text before the box it's in).
  elemAt(x: number, y: number): Elem | null {
    // A line on a circle: on its band, not just in the box round it.
    const onArc = (e: Elem) => { if (!e.arc || !e.up) return true; const [u, v] = unbendPt(e.arc, x, y), m = e.up.h * 0.25; return u >= e.up.x - m && u <= e.up.x + e.up.w + m && v >= e.up.y - m && v <= e.up.y + e.up.h + m; };
    const all = this.host.elems().filter((e) => inRect(e, x, y, 1) && onArc(e));
    if (!all.length) return null;
    const rank = (e: Elem) => (e.kind === "text" ? 0 : e.kind === "icon" ? 1 : 2);
    return all.sort((a, b) => rank(a) - rank(b) || a.w * a.h - b.w * b.h)[0];
  }
  private handleAt(sx: number, sy: number): { id: string; h: string } | null {
    const s = this.host.sel();
    if (s?.k !== "obj") return null;
    const o = find(this.host.doc(), s.id);
    if (!o) return null;
    for (const [h, p] of Object.entries(handles(o))) { const [hx, hy] = this.toScr(p[0], p[1]); if (Math.hypot(hx - sx, hy - sy) <= 11) return { id: o.id, h }; }
    return null;
  }
  private cropHandle(sx: number, sy: number): string | null {
    const c = this.host.crop();
    if (!c) return null;
    const [x0, y0] = this.toScr(c.x, c.y), [x1, y1] = this.toScr(c.x + c.w, c.y + c.h);
    const near = (a: number, b: number) => Math.abs(a - b) <= 12;
    const v = near(sy, y0) ? "n" : near(sy, y1) ? "s" : "", h = near(sx, x0) ? "w" : near(sx, x1) ? "e" : "";
    if ((v || h) && sx >= x0 - 12 && sx <= x1 + 12 && sy >= y0 - 12 && sy <= y1 + 12) return v + h;
    return sx > x0 && sx < x1 && sy > y0 && sy < y1 ? "move" : null;
  }

  // ------------------------------------------------------------ pointer
  private down = (e: PointerEvent) => {
    if (e.button !== 0 && e.pointerType === "mouse" && e.button !== 1) return;
    // The picture never takes the focus: the text being typed keeps it (and a click's focus change
    // can't end the typing a moment after the click started it).
    e.preventDefault();
    // (A button or field at the side that had it gives it up, so keys go to the picture again.)
    const had = document.activeElement as HTMLElement | null;
    if (had && had !== this.typer && had !== document.body && had.closest?.(".shot")) had.blur();
    const [sx, sy] = this.at(e);
    this.pointers.set(e.pointerId, [sx, sy]);
    try { this.pane.setPointerCapture(e.pointerId); } catch { /* not capturable */ }
    if (this.pointers.size === 2) {
      // Two fingers: pinch and pan; whatever one finger began is dropped.
      if (this.drag && "from" in this.drag && this.drag.from) this.host.preview(this.drag.from);
      this.drag = null;
      const [a, b] = [...this.pointers.values()];
      this.pinch = { d: Math.hypot(a[0] - b[0], a[1] - b[1]), z: this.z, mx: (a[0] + b[0]) / 2, my: (a[1] + b[1]) / 2, px: this.px, py: this.py };
      return;
    }
    const ed = this.host.editing();
    if (ed) {
      // A click in the text being typed moves the caret; anywhere else ends the typing.
      const [ex, ey] = this.toDoc(sx, sy), o = find(this.shownDoc(), ed.id);
      if (o?.kind === "text" && this.passOver(o, ex, ey) && textHit(o, ex, ey, 4 / this.z)) { this.host.editText(ed.id, [ex, ey]); return; }
      this.host.endEdit();
      if (this.host.tool() === "text") return;
    }
    const tool = this.host.tool();
    if (tool === "hand" || this.space || e.button === 1) { this.drag = { k: "pan", x: sx, y: sy, px: this.px, py: this.py }; this.pane.dataset.dragging = "1"; return; }
    const [x, y] = this.toDoc(sx, sy), d = this.host.doc(), tol = 6 / this.z, st = this.host.style();
    if (tool === "crop") {
      const h = this.cropHandle(sx, sy);
      if (h) this.drag = { k: "crop", h, x, y, o: { ...this.host.crop()! } };
      else this.drag = { k: "crop", h: "new", x, y, o: { x, y, w: 0, h: 0 } };
      return;
    }
    // A handle of what's chosen, with any tool.
    const hd = this.host.scanText() ? null : this.handleAt(sx, sy);
    if (hd) {
      const o = find(d, hd.id)!;
      // At fit-to-screen zoom, a text handle's target can cover the next line.
      // Give that line priority when the pointer is over its own letters.
      if (tool !== "select" || this.passOver(o, x, y)) {
        this.drag = { k: "handle", id: hd.id, h: hd.h, from: d, o, x, y };
        return;
      }
    }
    if (tool === "select" || tool === "area" || tool === "lasso" || tool === "poly" || tool === "brush" || tool === "wand") {
      const s = this.host.sel();
      // With a selecting tool, Shift adds to what's chosen and Alt takes away.
      const op: MaskOp = tool === "select" ? "set" : e.shiftKey ? "add" : e.altKey ? "sub" : "set";
      if (tool === "wand") { this.host.wand(x, y, op); return; }
      if (tool === "poly") {
        if (!this.poly) this.poly = { pts: [[x, y]], op };
        else {
          const [fx, fy] = this.toScr(...this.poly.pts[0]), near = Math.hypot(fx - sx, fy - sy) <= 9;
          if (near && this.poly.pts.length > 2) this.closePoly(); else this.poly.pts.push([x, y]);
        }
        this.redraw();
        return;
      }
      if (tool === "brush") { this.drag = { k: "brush", pts: [[x, y]], op: e.altKey ? "sub" : s?.k === "area" ? "add" : "set" }; this.redraw(); return; }
      // Inside a chosen part of the picture: drag it (Alt with the select tool: a copy).
      const inSel = s?.k === "area" ? this.inArea(s, x, y) : s?.k === "el" ? (() => { const el = this.host.elems().find((q) => q.id === s.id); return !!el && inRect(el, x, y, 1); })() : false;
      if (inSel && s && op === "set") {
        // A click inside a selected card may be a text edit. Only extract pixels
        // after the pointer crosses the drag threshold.
        this.drag = { k: "lift", s, x, y, copy: e.altKey, from: d, id: null, started: false, dx: 0, dy: 0 };
        return;
      }
      if (tool !== "select") { this.drag = { k: "area", x, y, pts: tool === "lasso" ? [[x, y]] : null, op }; return; }
      const o = this.passOver(this.topObj(x, y, tol), x, y);
      if (o) {
        this.host.select({ k: "obj", id: o.id });
        this.drag = { k: "move", id: o.id, from: d, x, y, o, dup: e.altKey };
        return;
      }
      // A click (words, or a part) or, dragged, a part moved or an area chosen.
      this.drag = { k: "tap", x, y, el: this.elemAt(x, y), alt: e.altKey, add: e.shiftKey };
      return;
    }
    if (tool === "text") {
      if (this.host.scanText()) {
        const text = [...d.objects].reverse().find((o) => o.kind === "text" && !o.hidden && textHit(o, x, y, Math.min(3, tol)));
        if (text) { this.host.select({ k: "obj", id: text.id }); this.host.editText(text.id, [x, y]); return; }
        const line = this.host.scanTextAt(x, y);
        if (line) {
          this.host.prime();
          this.host.select({ k: "el", id: line.id });
          this.host.retype(line, [x, y]);
        } else this.host.select(null);
        return;
      }
      const o = this.passOver(this.topObj(x, y, tol), x, y);
      if (o?.kind === "text") { this.host.select({ k: "obj", id: o.id }); this.host.editText(o.id, [x, y]); return; }
      const retyped = d.objects.find((q) => q.kind === "text" && q.orig !== undefined && !draws(q) && textHit(q, x, y, 2));
      if (retyped) { this.host.select({ k: "obj", id: retyped.id }); this.host.editText(retyped.id, [x, y]); return; }
      const el = this.elemAt(x, y);
      if (el?.kind === "text") { this.host.retype(el, [x, y]); return; }
      const t: TextO = {
        kind: "text", id: newId(), x, y: y + st.size * 0.35, w: 0, rot: 0, text: "", font: "sys-ui", family: "system-ui, -apple-system, \"Segoe UI\", Roboto, sans-serif",
        size: st.size, weight: 600, italic: false, under_line: false, color: st.textColor, align: "left", ls: 0, lh: 1.25, bg: "", pad: 0, radius: 8, gamma: 1,
      };
      this.host.preview(add(d, t));
      this.host.select({ k: "obj", id: t.id });
      this.host.editText(t.id);
      return;
    }
    if (tool === "recolor") { this.host.recolorAt([x, y]); return; }
    if (tool === "step") {
      const n = d.objects.reduce((m, o) => (o.kind === "step" ? Math.max(m, o.n) : m), 0) + 1;
      const r = Math.max(12, Math.round(Math.min(d.w, d.h) / 40));
      const o: Obj = { kind: "step", id: newId(), x, y, r, n, color: st.color };
      this.host.commit(add(d, o), "Step"); this.host.select({ k: "obj", id: o.id });
      return;
    }
    if (tool === "sticker") {
      const size = Math.max(28, Math.round(Math.min(d.w, d.h) / 12));
      const o: Obj = { kind: "sticker", id: newId(), x, y, size, ch: st.emoji, rot: 0 };
      this.host.commit(add(d, o), "Emoji"); this.host.select({ k: "obj", id: o.id });
      return;
    }
    if (tool === "lens") {
      const r = Math.max(40, Math.round(Math.min(d.w, d.h) / 7));
      const o: Obj = { kind: "lens", id: newId(), x: Math.min(d.w - r, x + r * 1.2), y: Math.max(r, y - r * 1.2), r, zoom: 2, sx: x, sy: y };
      this.host.commit(add(d, o), "Magnifier"); this.host.select({ k: "obj", id: o.id });
      return;
    }
    // Drawn by dragging.
    const id = newId();
    let o: Obj;
    if (tool === "rect" || tool === "ellipse") o = { kind: tool, id, x, y, w: 0, h: 0, rot: 0, stroke: st.color, fill: st.fill, sw: st.sw, radius: tool === "rect" ? Math.max(4, st.sw * 2) : 0 } satisfies BoxO;
    else if (tool === "arrow" || tool === "line") o = { kind: tool, id, a: [x, y], b: [x, y], c: null, color: st.color, sw: st.sw, head: "end", dash: false } satisfies LineO;
    else if (tool === "pen" || tool === "marker") o = { kind: tool, id, pts: [[x, y]], color: tool === "marker" ? st.marker : st.color, sw: tool === "marker" ? Math.max(14, st.sw * 5) : st.sw } satisfies PenO;
    else if (tool === "blur") o = { kind: "blur", id, x, y, w: 0, h: 0, mode: st.blur, amt: 8, color: "#111111" };
    else o = { kind: "spot", id, x, y, w: 0, h: 0, round: false, dim: 55 };
    this.drag = { k: "make", id, from: d, x, y };
    this.host.preview(add(d, o));
  };

  private move = (e: PointerEvent) => {
    const [sx, sy] = this.at(e);
    if (this.pointers.has(e.pointerId)) this.pointers.set(e.pointerId, [sx, sy]);
    if (this.pinch && this.pointers.size === 2) {
      const [a, b] = [...this.pointers.values()], p = this.pinch;
      const z = Math.max(0.05, Math.min(16, (p.z * Math.hypot(a[0] - b[0], a[1] - b[1])) / Math.max(1, p.d)));
      const mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2;
      this.z = z; this.px = mx - ((p.mx - p.px) * z) / p.z; this.py = my - ((p.my - p.py) * z) / p.z; this.autoFit = false;
      this.apply();
      return;
    }
    const g = this.drag;
    const [x, y] = this.toDoc(sx, sy);
    if (!g) { if (this.poly) { this.polyAt = [x, y]; this.redraw(); } this.hoverAt(sx, sy, x, y); return; }
    if (g.k !== "tap") this.host.dragging();
    const d = this.host.doc();
    switch (g.k) {
      case "pan": this.px = g.px + sx - g.x; this.py = g.py + sy - g.y; this.autoFit = false; this.apply(); return;
      case "tap": {
        if (Math.hypot(x - g.x, y - g.y) * this.z < 4) return;
        // Dragged from where there's no part: an area chosen.
        if (!g.el) { this.drag = { k: "area", x: g.x, y: g.y, pts: null }; this.move(e); return; }
        // Dragging a part that wasn't chosen yet: chosen and lifted at once.
        const s: Sel = { k: "el", id: g.el.id };
        this.host.select(s);
        void this.host.lift(s);
        this.drag = { k: "lift", s, x: g.x, y: g.y, copy: e.altKey, from: d, id: null, started: false, dx: 0, dy: 0 };
        this.move(e);
        return;
      }
      case "move": {
        let dx = x - g.x, dy = y - g.y;
        if (e.shiftKey) { if (Math.abs(dx) > Math.abs(dy)) dy = 0; else dx = 0; }
        if (!dx && !dy) return;
        let next = g.from;
        if (g.dup) {
          const copy = { ...shift(g.o, dx, dy), id: `${g.id}c` } as Obj;
          next = add(g.from, copy);
        } else next = put(g.from, shift(g.o, dx, dy));
        this.host.preview(next);
        break;
      }
      case "handle": this.host.preview(put(g.from, this.reshape(g.o, g.h, x, y, g.x, g.y, e.shiftKey))); break;
      case "make": {
        const o = find(this.host.doc(), g.id) ?? find(g.from, g.id);
        const cur = this.current(g.id);
        if (!cur) return;
        let n: Obj = cur;
        if (cur.kind === "pen" || cur.kind === "marker") {
          const last = cur.pts[cur.pts.length - 1];
          if (Math.hypot(last[0] - x, last[1] - y) * this.z < 2) return;
          n = { ...cur, pts: e.shiftKey && cur.kind === "marker" ? [cur.pts[0], [x, cur.pts[0][1]]] : [...cur.pts, [x, y]] };
        } else if (cur.kind === "line" || cur.kind === "arrow") {
          let bx = x, by = y;
          if (e.shiftKey) { const a = Math.atan2(y - g.y, x - g.x), s = Math.round(a / (Math.PI / 4)) * (Math.PI / 4), l = Math.hypot(x - g.x, y - g.y); bx = g.x + l * Math.cos(s); by = g.y + l * Math.sin(s); }
          n = { ...cur, b: [bx, by] };
        } else if ("w" in cur) {
          let w = x - g.x, h = y - g.y;
          if (e.shiftKey && (cur.kind === "rect" || cur.kind === "ellipse")) { const m = Math.max(Math.abs(w), Math.abs(h)); w = Math.sign(w || 1) * m; h = Math.sign(h || 1) * m; }
          n = { ...cur, ...norm({ x: g.x, y: g.y, w, h }) } as Obj;
        }
        void o;
        this.host.preview(put(this.shownDoc(), n));
        break;
      }
      case "lift": {
        let dx = x - g.x, dy = y - g.y;
        if (e.shiftKey) { if (Math.abs(dx) > Math.abs(dy)) dy = 0; else dx = 0; }
        if (!g.started && Math.hypot(dx, dy) * this.z < 3) return;
        g.started = true; g.dx = dx; g.dy = dy;
        this.pane.dataset.dragging = "1";
        if (!g.id) {
          void this.host.lift(g.s).then((L) => {
            if (!L || this.drag !== g || g.id) return;
            // The lifted part as a picture of its own, and (unless copying) the background
            // rebuilt where it was.
            const id = newId(), objs: Obj[] = [];
            if (!g.copy) objs.push({ kind: "patch", id: newId(), x: L.fx, y: L.fy, w: L.fw, h: L.fh, asset: L.fill, why: "fill" });
            objs.push({ kind: "image", id, x: L.x, y: L.y, w: L.w, h: L.h, asset: L.cut, rot: 0, flip: false, op: 100, from: "lift" });
            g.id = id;
            g.from = add(g.from, ...objs);
            this.host.preview(put(g.from, shift(find(g.from, id)!, Math.round(g.dx), Math.round(g.dy))));
          });
        } else {
          const o = find(g.from, g.id)!;
          this.host.preview(put(g.from, shift(o, Math.round(dx), Math.round(dy))));
        }
        break;
      }
      case "brush": { const l = g.pts[g.pts.length - 1]; if (Math.hypot(l[0] - x, l[1] - y) * this.z >= 2) g.pts.push([x, y]); break; }
      case "area": {
        if (g.pts) { const l = g.pts[g.pts.length - 1]; if (Math.hypot(l[0] - x, l[1] - y) * this.z >= 2) g.pts.push([x, y]); }
        this.areaNow = g.pts ? null : norm({ x: g.x, y: g.y, w: x - g.x, h: y - g.y });
        break;
      }
      case "crop": {
        const c = this.cropFrom(g, x, y, d);
        this.host.setCrop(c);
        break;
      }
    }
    this.redraw();
  };
  areaNow: Rect | null = null;
  private shownDoc(): Doc { return this.shown ?? this.host.doc(); }
  shown: Doc | null = null;
  private current(id: string) { return find(this.shownDoc(), id); }

  private up = (e: PointerEvent) => {
    this.pointers.delete(e.pointerId);
    if (this.pinch) { if (this.pointers.size < 2) this.pinch = null; this.drag = null; return; }
    const g = this.drag;
    this.drag = null;
    delete this.pane.dataset.dragging;
    if (!g) return;
    const [sx, sy] = this.at(e), [x, y] = this.toDoc(sx, sy);
    const shown = this.shownDoc();
    switch (g.k) {
      case "tap": {
        // A click: the part under it chosen at once (clicked again, the box round it), so a key
        // pressed right after acts on it; then the words there, if any, opened for typing as a
        // page's own text would be (Editor.clickText, which finds them from the click).
        // Alt: the one letter there (Shift too: added to the letters chosen).
        if (g.alt && this.host.tool() === "select") { this.host.pickLetter(x, y, !!g.add); break; }
        const s = this.host.sel();
        if (g.el && s?.k === "el" && s.id === g.el.id && g.el.parent) this.host.select({ k: "el", id: g.el.parent });
        else this.host.select(g.el ? { k: "el", id: g.el.id } : null);
        if (this.host.tool() === "select") { this.host.prime(); this.host.clickText(x, y, g.el); }
        break;
      }
      case "move": {
        // A click (no drag) on text: typing in it.
        if (shown === g.from) { if (g.o.kind === "text" && this.host.tool() === "select") { this.host.prime(); this.host.editText(g.o.id, [x, y]); } break; }
        this.host.commit(shown, g.dup ? "Duplicate" : "Move");
        if (g.dup) this.host.select({ k: "obj", id: `${g.id}c` });
        break;
      }
      case "handle": if (shown !== g.from) this.host.commit(shown, "Change"); break;
      case "make": {
        const o = find(shown, g.id);
        const tiny = !o || ("w" in o && "h" in o && (o.w * this.z < 4 || o.h * this.z < 4) && o.kind !== "image")
          || ((o.kind === "line" || o.kind === "arrow") && Math.hypot(o.b[0] - o.a[0], o.b[1] - o.a[1]) * this.z < 6);
        if (tiny && o?.kind !== "pen" && o?.kind !== "marker") { this.host.preview(g.from); break; }
        this.host.commit(shown, "Draw");
        this.host.select({ k: "obj", id: g.id });
        break;
      }
      case "lift": {
        if (!g.started) {
          // A click on the chosen part: the part inside or round it chosen at once; words there
          // then opened for typing.
          if (g.s?.k === "el") this.tapAgain(g.s.id, x, y);
          if (this.host.tool() === "select") { this.host.prime(); this.host.clickText(x, y, this.elemAt(x, y)); }
          break;
        }
        if (g.id) {
          this.host.commit(shown, g.copy ? "Copy" : "Move");
          this.host.lifted(g.s);
          this.host.select({ k: "obj", id: g.id });
        } else {
          // Let go before the part was ready: it lands where it was let go.
          const want = g;
          void this.host.lift(g.s).then((L) => {
            if (!L) return;
            const id = newId(), objs: Obj[] = [];
            if (!want.copy) objs.push({ kind: "patch", id: newId(), x: L.fx, y: L.fy, w: L.fw, h: L.fh, asset: L.fill, why: "fill" });
            objs.push({ kind: "image", id, x: L.x + Math.round(want.dx), y: L.y + Math.round(want.dy), w: L.w, h: L.h, asset: L.cut, rot: 0, flip: false, op: 100, from: "lift" });
            this.host.commit(add(want.from, ...objs), want.copy ? "Copy" : "Move");
            this.host.lifted(want.s);
            this.host.select({ k: "obj", id });
          });
        }
        break;
      }
      case "brush": this.host.selectShape({ stroke: g.pts }, g.op); break;
      case "area": {
        this.areaNow = null;
        const op = g.op ?? "set";
        if (g.pts && g.pts.length > 2) {
          const xs = g.pts.map((p) => p[0]), ys = g.pts.map((p) => p[1]);
          const r = { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) };
          if (r.w * this.z > 4 && r.h * this.z > 4) { if (op === "set") this.host.select({ k: "area", r, pts: g.pts }); else this.host.selectShape({ r, pts: g.pts }, op); }
        } else if (!g.pts) {
          const r = norm({ x: g.x, y: g.y, w: x - g.x, h: y - g.y });
          if (r.w * this.z > 4 && r.h * this.z > 4) { const rr = clampRect(r, this.host.doc()); if (op === "set") this.host.select({ k: "area", r: rr, pts: null }); else this.host.selectShape({ r: rr, pts: null }, op); }
          else if (op === "set") this.host.select(null);
        }
        break;
      }
      case "crop": break;
      case "pan": break;
    }
    this.redraw();
  };
  // A smaller part of the picture inside this one under the point.
  private elemInside(el: Elem, x: number, y: number) { const u = this.elemAt(x, y); return !!u && u.id !== el.id && this.isAncestor(el.id, u); }
  private tapAgain(id: number, x: number, y: number) {
    // A click on the chosen part: its box (if the click is in that box), else the part under it.
    const el = this.host.elems().find((q) => q.id === id);
    // A smaller part inside the chosen one: that part.
    const under = this.elemAt(x, y);
    if (under && under.id !== id && this.isAncestor(id, under)) { this.host.select({ k: "el", id: under.id }); return; }
    if (el?.parent) { const p = this.host.elems().find((q) => q.id === el.parent); if (p && inRect(p, x, y)) { this.host.select({ k: "el", id: p.id }); return; } }
    if (under && under.id !== id) this.host.select({ k: "el", id: under.id });
  }
  // A retyped heading's frame (its line height) reaches well past its letters, over the lines
  // round it: a click there, on another line of the picture, is for that line.
  private passOver(o: Obj | null, x: number, y: number): Obj | null {
    if (o?.kind !== "text" || o.orig === undefined || o.rot) return o;
    if (o.arc) return textHit(o, x, y, 4 / this.z) ? o : null;
    if (y >= o.y - o.size * 0.85 && y <= o.y + o.size * 0.3) return o;
    const el = this.elemAt(x, y);
    return el?.kind === "text" && !(el.y + el.h / 2 >= o.y - o.size * 0.85 && el.y + el.h / 2 <= o.y + o.size * 0.3) ? null : o;
  }
  private parentOf(id: number) { return this.host.elems().find((q) => q.id === id)?.parent || null; }
  private isAncestor(id: number, el: Elem) { let p = el.parent; while (p) { if (p === id) return true; p = this.parentOf(p) ?? 0; } return false; }

  private dbl = (e: MouseEvent) => {
    const [sx, sy] = this.at(e), [x, y] = this.toDoc(sx, sy);
    if (this.poly) { this.closePoly(); return; }
    // While typing: a double click in the text takes the word.
    const ed = this.host.editing();
    if (ed) { const o = find(this.shownDoc(), ed.id); if (o?.kind === "text" && textHit(o, x, y, 4 / this.z)) this.host.editText(ed.id, [x, y], true); return; }
    const t = this.host.tool();
    if (t !== "select" && t !== "area" && t !== "lasso") return;
    const d = this.host.doc();
    const o = this.passOver(this.topObj(x, y, 6 / this.z), x, y);
    if (o?.kind === "text") { this.host.select({ k: "obj", id: o.id }); this.host.editText(o.id, [x, y]); return; }
    const retyped = d.objects.find((q) => q.kind === "text" && q.orig !== undefined && !draws(q) && textHit(q, x, y, 2));
    if (retyped) { this.host.select({ k: "obj", id: retyped.id }); this.host.editText(retyped.id, [x, y]); return; }
    // Its first click has already gone to the words there (Editor.clickText): the same again, which
    // that one being worked out takes as where the caret goes.
    if (t === "select") { this.host.clickText(x, y, this.elemAt(x, y), true); return; }
    const el = this.elemAt(x, y);
    if (el?.kind === "text") this.host.retype(el, [x, y]);
  };

  private leave = () => { if (!this.drag) { this.hover = null; this.redraw(); } };

  private wheel = (e: WheelEvent) => {
    e.preventDefault();
    const [sx, sy] = this.at(e);
    if (e.ctrlKey || e.metaKey) this.zoomAt(this.z * Math.exp(-e.deltaY * (e.deltaMode ? 0.05 : 0.0022)), sx, sy);
    else { this.px -= e.deltaX; this.py -= e.deltaY; this.autoFit = false; this.apply(); }
  };

  private hoverAt(sx: number, sy: number, x: number, y: number) {
    const tool = this.host.tool();
    let h: typeof this.hover = null;
    if (this.host.scanText()) {
      const line = this.host.scanTextAt(x, y);
      if (line) h = { k: "el", id: line.id };
    } else if (tool === "select" || tool === "text") {
      const o = this.topObj(x, y, 6 / this.z);
      if (o) h = { k: "obj", id: o.id };
      else { const el = this.elemAt(x, y); if (el && (tool === "select" || el.kind === "text")) h = { k: "el", id: el.id }; }
    }
    const cursor = this.space || tool === "hand" ? "grab" : this.handleAt(sx, sy) ? "pointer" : tool === "crop" ? (this.cropHandle(sx, sy) ?? "crosshair") : tool === "text" ? "text" : tool === "select" ? (h ? "move" : "default") : "crosshair";
    this.pane.dataset.cursor = cursor;
    if (JSON.stringify(h) !== JSON.stringify(this.hover)) { this.hover = h; this.redraw(); }
  }

  // ------------------------------------------------------------ shapes under the pointer
  private reshape(o: Obj, h: string, x: number, y: number, x0: number, y0: number, shiftKey: boolean): Obj {
    if (o.kind === "line" || o.kind === "arrow") {
      if (h === "a") return { ...o, a: [x, y] };
      if (h === "b") return { ...o, b: [x, y] };
      // Bending: straight again when the middle is dragged back near the straight line.
      const mx = (o.a[0] + o.b[0]) / 2, my = (o.a[1] + o.b[1]) / 2;
      return { ...o, c: Math.hypot(x - mx, y - my) * this.z < 6 ? null : [x, y] };
    }
    if (o.kind === "lens") {
      if (h === "src") return { ...o, sx: x, sy: y };
      return { ...o, r: Math.max(16, Math.hypot(x - o.x, y - o.y)) };
    }
    const f = frameOf(o)!;
    if (h === "rot") {
      const cx = f.x + f.w / 2, cy = f.y + f.h / 2;
      let deg = (Math.atan2(y - cy, x - cx) * 180) / Math.PI + 90;
      deg = shiftKey ? Math.round(deg / 15) * 15 : Math.abs(deg % 90) < 3 || Math.abs(deg % 90) > 87 ? Math.round(deg / 90) * 90 : deg;
      return { ...o, rot: ((deg % 360) + 360) % 360 } as Obj;
    }
    const [u, v] = local(o, x, y), [u0, v0] = local(o, x0, y0), dx = u - u0, dy = v - v0;
    if (o.kind === "text") {
      // The corner scales the text; the side sets a wrapping width.
      if (h === "e") return { ...o, w: Math.max(o.size, layout(o).width + dx) };
      const k = Math.max(0.2, (f.h + dy) / f.h);
      return { ...o, size: Math.max(4, Math.round(o.size * k * 10) / 10) };
    }
    if (o.kind === "sticker") return { ...o, size: Math.max(12, o.size + Math.max(dx, dy)) };
    let { x: fx, y: fy, w, h: hh } = f;
    if (h.includes("w")) { fx += dx; w -= dx; }
    if (h.includes("e")) w += dx;
    if (h.includes("n")) { fy += dy; hh -= dy; }
    if (h.includes("s")) hh += dy;
    if (shiftKey && (o.kind === "image" || o.kind === "rect" || o.kind === "ellipse") && h.length === 2) {
      const k = Math.max(w / f.w, hh / f.h);
      const nw = f.w * k, nh = f.h * k;
      if (h.includes("w")) fx = f.x + f.w - nw; if (h.includes("n")) fy = f.y + f.h - nh;
      w = nw; hh = nh;
    }
    const r = norm({ x: fx, y: fy, w, h: hh });
    return { ...o, x: r.x, y: r.y, w: Math.max(1, r.w), h: Math.max(1, r.h) } as Obj;
  }
  private cropFrom(g: Extract<Drag, { k: "crop" }>, x: number, y: number, d: Doc): Rect {
    const o = g.o, dx = x - g.x, dy = y - g.y;
    let r: Rect;
    if (g.h === "new") r = norm({ x: g.x, y: g.y, w: dx, h: dy });
    else if (g.h === "move") r = { ...o, x: Math.max(0, Math.min(d.w - o.w, o.x + dx)), y: Math.max(0, Math.min(d.h - o.h, o.y + dy)) };
    else {
      let { x: rx, y: ry, w, h } = o;
      if (g.h.includes("w")) { rx += dx; w -= dx; }
      if (g.h.includes("e")) w += dx;
      if (g.h.includes("n")) { ry += dy; h -= dy; }
      if (g.h.includes("s")) h += dy;
      r = norm({ x: rx, y: ry, w, h });
    }
    return clampRect({ x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.w), h: Math.round(r.h) }, d);
  }

  // ------------------------------------------------------------ overlay
  redraw() { if (!this.raf) this.raf = requestAnimationFrame(() => { this.raf = 0; this.paint(); }); }
  private paint() {
    const d = this.shownDoc(), parts: string[] = [], z = this.z;
    const rect = (r: Rect, cls: string, extra = "") => {
      const [x, y] = this.toScr(r.x, r.y);
      return `<rect class="${cls}" x="${esc(x)}" y="${esc(y)}" width="${esc(r.w * z)}" height="${esc(r.h * z)}" ${extra}/>`;
    };
    // A part's outline: its box, or for a line on a circle its curved band.
    const elShape = (el: Elem, cls: string, dx = 0, dy = 0) => {
      if (!el.arc || !el.up) {
        const band = this.host.scanText() && el.kind === "text" && !el.angle && el.top !== undefined && el.base !== undefined;
        return rect({ x: el.x + dx, y: (band ? el.top! : el.y) + dy, w: el.w, h: band ? el.base! - el.top! : el.h }, cls);
      }
      const u = el.up, pts: string[] = [];
      for (let i = 0; i <= 24; i++) pts.push(this.toScr(...(bendPt(el.arc, u.x + (u.w * i) / 24, u.y) as [number, number])).map((v, k) => esc(v + (k ? dy : dx) * z)).join(","));
      for (let i = 24; i >= 0; i--) pts.push(this.toScr(...(bendPt(el.arc, u.x + (u.w * i) / 24, u.y + u.h) as [number, number])).map((v, k) => esc(v + (k ? dy : dx) * z)).join(","));
      return `<polygon class="${cls}" points="${pts.join(" ")}"/>`;
    };
    const objOutline = (o: Obj, cls: string) => {
      const f = frameOf(o);
      if (f) {
        const r = rotOf(o), [cx, cy] = this.toScr(f.x + f.w / 2, f.y + f.h / 2);
        return rect(f, cls, r ? `transform="rotate(${esc(r)} ${esc(cx)} ${esc(cy)})"` : "");
      }
      if (o.kind === "line" || o.kind === "arrow" || o.kind === "pen" || o.kind === "marker") {
        const pts: Pt[] = o.kind === "pen" || o.kind === "marker" ? o.pts : [(o as LineO).a, ...((o as LineO).c ? [(o as LineO).c!] : []), (o as LineO).b];
        return `<polyline class="${cls}" points="${pts.map((p) => this.toScr(p[0], p[1]).map(esc).join(",")).join(" ")}"/>`;
      }
      return "";
    };
    const tool = this.host.tool();
    // The crop frame.
    if (tool === "crop") {
      const c = this.host.crop() ?? { x: 0, y: 0, w: d.w, h: d.h };
      const [ax, ay] = this.toScr(0, 0), [bx, by] = this.toScr(d.w, d.h), [cx, cy] = this.toScr(c.x, c.y), [ex, ey] = this.toScr(c.x + c.w, c.y + c.h);
      parts.push(`<path class="sh-dim" fill-rule="evenodd" d="M${esc(ax)} ${esc(ay)}H${esc(bx)}V${esc(by)}H${esc(ax)}Z M${esc(cx)} ${esc(cy)}H${esc(ex)}V${esc(ey)}H${esc(cx)}Z"/>`);
      parts.push(rect(c, "sh-crop"));
      for (const [hx, hy] of [[cx, cy], [ex, cy], [cx, ey], [ex, ey], [(cx + ex) / 2, cy], [(cx + ex) / 2, ey], [cx, (cy + ey) / 2], [ex, (cy + ey) / 2]]) parts.push(`<rect class="sh-h" x="${esc(hx - 5)}" y="${esc(hy - 5)}" width="10" height="10" rx="2"/>`);
      parts.push(`<text class="sh-size" x="${esc(cx + 6)}" y="${esc(cy - 8)}">${Math.round(c.w)} × ${Math.round(c.h)}</text>`);
    }
    // Every line of the picture that can be retyped, lightly outlined: what clicking will edit, and
    // how surely it was read (solid accent: read; amber: read unsurely, check it; grey dots: text
    // found that nothing could read, to type over).
    const s = this.host.sel();
    if ((tool === "select" || this.host.scanText()) && !this.drag && !this.host.editing()) for (const el of this.host.elems()) {
      const text = el.kind === "text" && (this.host.scanText() || !el.angle) && this.host.readable(el), unread = !this.host.scanText() && el.kind === "icon" && el.suspect;
      if ((!text && !unread) || (s?.k === "el" && s.id === el.id)) continue;
      // Only what's shaped like a line of text: wider than tall, and not a big piece of the picture
      // (a drawing the first look took for lettering would only clutter the picture).
      const lineLike = el.arc || (el.w >= 1.6 * el.h && el.h <= d.h * 0.12 && el.w * el.h <= d.w * d.h * 0.06);
      if (!lineLike) continue;
      const state = unread ? "unread" : this.host.lineState(el);
      if (state !== "read" && el.w < 3 * el.h) continue;
      if (d.objects.some((o) => o.kind === "text" && o.orig !== undefined && textHit(o, el.x + el.w / 2, el.y + el.h / 2, 0))) continue;
      parts.push(elShape(el, state === "read" ? "sh-txt" : `sh-txt sh-txt-${state}`));
    }
    // Hover.
    if (this.hover && !this.drag && !(s && JSON.stringify(s) === JSON.stringify(this.hover))) {
      if (this.hover.k === "obj") { const o = find(d, this.hover.id); if (o) parts.push(objOutline(o, "sh-hover")); }
      else { const el = this.host.elems().find((q) => q.id === (this.hover as { id: number }).id); if (el) parts.push(elShape(el, `sh-hover sh-el-${el.kind}`)); }
    }
    // The selection.
    const editing = this.host.editing();
    if (s?.k === "obj") {
      const o = find(d, s.id);
      if (o) {
        parts.push(objOutline(o, editing ? "sh-edit" : "sh-sel"));
        if (!editing && this.drag?.k !== "move") for (const [h, p] of Object.entries(handles(o))) {
          const [hx, hy] = this.toScr(p[0], p[1]);
          parts.push(h === "rot" || h === "c" || h === "src" ? `<circle class="sh-h sh-h-${h}" cx="${esc(hx)}" cy="${esc(hy)}" r="6"/>` : `<rect class="sh-h" x="${esc(hx - 5)}" y="${esc(hy - 5)}" width="10" height="10" rx="2"/>`);
        }
      }
    } else if (s?.k === "el") {
      const el = this.host.elems().find((q) => q.id === s.id);
      const g = this.drag;
      if (el) {
        const off = g?.k === "lift" && g.started && !g.id ? { x: el.x + g.dx, y: el.y + g.dy, w: el.w, h: el.h } : el;
        if (!(g?.k === "lift" && g.id)) parts.push(elShape(el, `sh-sel sh-el-${el.kind}`, off.x - el.x, off.y - el.y));
      }
    } else if (s?.k === "area" && !(this.drag?.k === "lift" && this.drag.id)) {
      const g = this.drag, dx = g?.k === "lift" ? g.dx : 0, dy = g?.k === "lift" ? g.dy : 0;
      if (s.m) {
        // Any shape: its pixels tinted, and the box round it.
        const url = tintURL(s.m, [37, 99, 235], 90, () => this.redraw()), [mx, my] = this.toScr(s.m.x + dx, s.m.y + dy);
        if (url) parts.push(`<image class="sh-mask" href="${url}" x="${esc(mx)}" y="${esc(my)}" width="${esc(s.m.w * z)}" height="${esc(s.m.h * z)}" preserveAspectRatio="none"/>`);
        parts.push(rect({ ...s.r, x: s.r.x + dx, y: s.r.y + dy }, "sh-ants"));
      } else if (s.pts) parts.push(`<polygon class="sh-ants" points="${s.pts.map((p) => this.toScr(p[0] + dx, p[1] + dy).map(esc).join(",")).join(" ")}"/>`);
      else parts.push(rect({ ...s.r, x: s.r.x + dx, y: s.r.y + dy }, "sh-ants"));
    }
    if (this.drag?.k === "brush") {
      const pts = this.drag.pts.map((p) => this.toScr(p[0], p[1]).map(esc).join(",")).join(" ");
      parts.push(`<polyline class="sh-brush${this.drag.op === "sub" ? " sh-brush-sub" : ""}" points="${pts}" stroke-width="${esc(this.host.style().brush * 2 * z)}"/>`);
    }
    if (this.poly) {
      const pts = [...this.poly.pts, ...(this.polyAt ? [this.polyAt] : [])].map((p) => this.toScr(p[0], p[1]).map(esc).join(",")).join(" ");
      const [fx, fy] = this.toScr(...this.poly.pts[0]);
      parts.push(`<polyline class="sh-ants" points="${pts}"/><circle class="sh-h" cx="${esc(fx)}" cy="${esc(fy)}" r="5"/>`);
    }
    // Protected areas: nothing done to the picture can change them.
    const pr = d.protect;
    if (pr && (tool === "select" || tool === "area" || tool === "lasso" || tool === "poly" || tool === "brush" || tool === "wand")) parts.push(rect(pr, "sh-protect"));
    if (this.drag?.k === "area") {
      if (this.drag.pts) parts.push(`<polyline class="sh-ants" points="${this.drag.pts.map((p) => this.toScr(p[0], p[1]).map(esc).join(",")).join(" ")}"/>`);
      else if (this.areaNow) parts.push(rect(this.areaNow, "sh-ants"));
    }
    // The caret and the chosen letters while typing.
    if (editing) {
      const o = find(d, editing.id);
      if (o?.kind === "text") {
        parts.push(this.caret(o, editing.s, editing.e));
        const f = frameOf(o)!, [x, y] = this.toScr(f.x, f.y), st = this.typer.style;
        st.left = `${x}px`; st.top = `${y}px`; st.width = `${Math.max(10, f.w * z)}px`; st.height = `${Math.max(10, f.h * z)}px`;
      }
    }
    this.svg.innerHTML = parts.join("");
  }
  private caret(o: TextO, s: number, e: number): string {
    const L = layout(o), z = this.z, out: string[] = [];
    // Offsets → (line, column).
    const pos = (k: number): [number, number] => {
      let i = 0, rest = k;
      for (const ln of o.text.split("\n")) { if (rest <= ln.length) return [i, rest]; rest -= ln.length + 1; i++; }
      return [Math.max(0, L.lines.length - 1), (L.lines[L.lines.length - 1] ?? "").length];
    };
    const at = (k: number): Pt => { const [i, c] = pos(k); const ed = edges(o, i); return [o.x + lineX(o, L, i) + (ed[Math.min(c, ed.length - 1)] ?? 0), o.y + i * L.step]; };
    const [a, b] = [Math.min(s, e), Math.max(s, e)];
    const [ia] = pos(a), [ib] = pos(b);
    const r = o.rot, fr = frameOf(o)!, [rcx, rcy] = this.toScr(fr.x + fr.w / 2, fr.y + fr.h / 2), tr = r ? ` transform="rotate(${esc(r)} ${esc(rcx)} ${esc(rcy)})"` : "";
    if (a !== b) for (let i = ia; i <= ib; i++) {
      const ln = L.lines[i] ?? "", start = i === ia ? at(a)[0] : o.x + lineX(o, L, i), end = i === ib ? at(b)[0] : o.x + lineX(o, L, i) + (edges(o, i)[ln.length] ?? 0);
      const [x0, y0] = this.toScr(start, o.y + i * L.step - L.asc), [x1] = this.toScr(end, 0);
      out.push(`<rect class="sh-tsel" x="${esc(x0)}" y="${esc(y0)}" width="${esc(Math.max(1, x1 - x0))}" height="${esc((L.asc + L.desc) * z)}"${tr}/>`);
    }
 if (o.arc) {
      // On a circle: the chosen letters as bent bands, the caret across the line where it is.
      const poly = (x0: number, x1: number, yb: number) => {
        const pts: string[] = [];
        for (let i = 0; i <= 8; i++) pts.push(this.toScr(...bend(o, x0 + ((x1 - x0) * i) / 8, yb - L.asc, L)).map(esc).join(","));
        for (let i = 8; i >= 0; i--) pts.push(this.toScr(...bend(o, x0 + ((x1 - x0) * i) / 8, yb + L.desc, L)).map(esc).join(","));
        return pts.join(" ");
      };
      out.length = 0;
      if (a !== b) for (let i = ia; i <= ib; i++) {
        const ln = L.lines[i] ?? "", start = i === ia ? at(a)[0] : o.x + lineX(o, L, i), end = i === ib ? at(b)[0] : o.x + lineX(o, L, i) + (edges(o, i)[ln.length] ?? 0);
        out.push(`<polygon class="sh-tsel" points="${poly(start, end, o.y + i * L.step)}"/>`);
      }
      const [cx, cy] = at(e), [p0, q0] = this.toScr(...bend(o, cx, cy - L.asc, L)), [p1, q1] = this.toScr(...bend(o, cx, cy + L.desc, L));
      out.push(`<line class="sh-caret-l" x1="${esc(p0)}" y1="${esc(q0)}" x2="${esc(p1)}" y2="${esc(q1)}" stroke="${o.color}" stroke-width="1.5"/>`);
      return out.join("");
    }
    const [cx, cy] = at(e), [x, y] = this.toScr(cx, cy - L.asc);
    out.push(`<rect class="sh-caret" x="${esc(x - 0.75)}" y="${esc(y)}" width="1.5" height="${esc((L.asc + L.desc) * z)}" fill="${o.color}"${tr}/>`);
    return out.join("");
  }
}

// What the board shows: the crop (when not cropping) inside the frame's padding (beautify).
export function viewOf(d: Doc, tool: Tool) {
  const cropping = tool === "crop";
  const c = !cropping && d.crop ? d.crop : { x: 0, y: 0, w: d.w, h: d.h };
  const pad = d.frame.on && !cropping ? d.frame.pad : 0;
  return { c, pad, W: c.w + 2 * pad, H: c.h + 2 * pad };
}

const clampRect = (r: Rect, d: Doc): Rect => {
  const x = Math.max(0, r.x), y = Math.max(0, r.y);
  return { x, y, w: Math.max(1, Math.min(d.w, r.x + r.w) - x), h: Math.max(1, Math.min(d.h, r.y + r.h) - y) };
};
export { SVGNS };

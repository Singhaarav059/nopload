// The editor's document, in the worker: the original file, the list of edits made to it, and the
// state each edit leaves (page contents and the objects they need). Every edit is made against the
// page as the previous edits left it, by rewriting only the operators it touches; undo steps back
// to the state before, exactly. Saving appends the changed objects to the untouched original.

import {
  PDFDocument, PDFDict, PDFName, PDFRef, PDFNumber, PDFString, PDFHexString, PDFStream, PDFRawStream, PDFPage, PDFPageLeaf, StandardFonts,
  type PDFObject,
} from "pdf-lib";
import { interpret, inv, mul, apply, quadOf, VERT_TJ, type Parsed, type Run } from "./interp";
import { analyse, type ParaInt } from "./layout";
import { fmtNum, fmtName, fmtStr, type Tok } from "./lexer";
import { arrOf, dictOf, get, look, nameOf, nums, refKey, text as textOf } from "./pdfobj";
import type { PdfFont } from "./font";
import { glyphKeys, layoutPara, paraChars, type LaidLine, type Measure } from "./reflow";
import { textOfKey } from "./shape";
import { borrowedWidths, companion, extendCff, extendTrueType, familyFor, plainFont, plainWidths, type Extension, type Family } from "./donor";
import { reachable, writeIncremental } from "./incremental";
import { PdfRevisions, type EditResult } from "./revisions";
import { patchStream, type StreamPatch } from "./stream-patch";
import type { Color, FontInfo, FontMetrics, Mat, Op, PageModel, Para, PathCmd, Pt, Quad, RichChar, TextStyle, NewImage, ParaLayout } from "./types";

type PageState = {
  content: Uint8Array | null;
  forms: Map<string, Uint8Array>;
  fonts: [string, PDFRef][];
  xobjects: [string, PDFRef][];
  gstates: [string, PDFRef][];
  annots: PDFRef[];
  wrapped: boolean;
  tagN?: number;
};
type Structure = { order: number[]; rotate: Record<number, number> };
type DocState = { pages: Map<number, PageState>; structure: Structure };
type Model = { model: PageModel; parsed: Parsed; paras: ParaInt[]; runsByOp: Map<string, number[]> };

const enc = new TextEncoder();
const emptyPage = (): PageState => ({ content: null, forms: new Map(), fonts: [], xobjects: [], gstates: [], annots: [], wrapped: false });
const clonePage = (p: PageState): PageState => ({ ...p, forms: new Map(p.forms), fonts: [...p.fonts], xobjects: [...p.xobjects], gstates: [...p.gstates], annots: [...p.annots] });

export type OpenInfo = { pages: { id: number; w: number; h: number; rotate: number }[]; order: number[]; incremental: boolean };
export type Applied = EditResult;

export class EditSession {
  doc!: PDFDocument;
  orig!: Uint8Array;
  pages: PDFPage[] = [];
  pageRefs: PDFRef[] = [];
  firstNew = 0;
  fontCache = new Map<string, import("./font").PdfFont>();
  private revisions!: PdfRevisions<DocState>;
  private draft: DocState | null = null;
  private models = new Map<string, Model>();
  private stateKeys = new WeakMap<object, number>();
  private stateSeq = 0;
  private ext = new Map<string, { ext: Extension; ref: PDFRef; chars: Set<string> }>();
  private plain = new Map<string, { ext: Extension; ref: PDFRef }>();
  private changedObjs = new Set<number>();
  canIncrement = true;
  private fontSerial = 0;

  async open(bytes: Uint8Array): Promise<OpenInfo> {
    this.orig = bytes;
    this.doc = await PDFDocument.load(bytes, { updateMetadata: false, ignoreEncryption: true, throwOnInvalidObject: false });
    this.pages = this.doc.getPages();
    this.pageRefs = this.pages.map((p) => p.ref);
    // object streams' own numbers aren't in pdf-lib's table: new objects start past the file's /Size
    const latin = new TextDecoder("latin1").decode(bytes.subarray(Math.max(0, bytes.length - 4_000_000)));
    let size = 0;
    for (const m of latin.matchAll(/\/Size\s+(\d+)/g)) size = Math.max(size, +m[1]);
    for (const m of latin.matchAll(/(?:^|\s)(\d+)\s+\d+\s+obj\b/g)) size = Math.max(size, +m[1] + 1);
    if (size - 1 > this.doc.context.largestObjectNumber) this.doc.context.largestObjectNumber = size - 1;
    this.firstNew = this.doc.context.largestObjectNumber + 1;
    const { startXref } = await import("./incremental");
    this.canIncrement = startXref(bytes) !== null;
    this.revisions = new PdfRevisions<DocState>({ pages: new Map(), structure: { order: this.pages.map((_, i) => i), rotate: {} } });
    return { pages: this.pages.map((p, id) => this.pageInfo(id, p)), order: this.state.structure.order, incremental: this.canIncrement };
  }

  private pageInfo(id: number, p: PDFPage) {
    const b = this.boxOf(p);
    return { id, w: b[2] - b[0], h: b[3] - b[1], rotate: (((p.getRotation().angle + (this.state?.structure.rotate[id] ?? 0)) % 360) + 360) % 360 };
  }
  private boxOf(p: PDFPage): [number, number, number, number] {
    const m = p.getMediaBox(), c = p.getCropBox();
    const x0 = Math.max(m.x, c.x), y0 = Math.max(m.y, c.y), x1 = Math.min(m.x + m.width, c.x + c.width), y1 = Math.min(m.y + m.height, c.y + c.height);
    return x1 > x0 && y1 > y0 ? [x0, y0, x1, y1] : [m.x, m.y, m.x + m.width, m.y + m.height];
  }
  get state() { return this.draft ?? this.revisions?.current; }
  get ops() { return this.revisions.operations; }
  get ctx() { return this.doc.context; }

  // ---------- reading a page as it now stands ----------
  private resourcesFor(id: number, st: PageState | undefined): PDFDict {
    const page = this.pages[id];
    const res = (page.node.Resources() ?? this.ctx.obj({})) as PDFDict;
    if (!st || (!st.fonts.length && !st.xobjects.length && !st.gstates.length)) return res;
    const out = res.clone(this.ctx);
    const add = (key: string, entries: [string, PDFRef][]) => {
      if (!entries.length) return;
      const cur = dictOf(this.ctx, res, key);
      const d = cur ? cur.clone(this.ctx) : this.ctx.obj({});
      for (const [n, r] of entries) d.set(PDFName.of(n), r);
      out.set(PDFName.of(key), d);
    };
    add("Font", st.fonts); add("XObject", st.xobjects); add("ExtGState", st.gstates);
    return out;
  }

  async model(id: number): Promise<Model> {
    // keyed by the state object itself: two states never share a key
    let sk = this.stateKeys.get(this.state);
    if (!sk) { sk = ++this.stateSeq; this.stateKeys.set(this.state, sk); }
    const key = `${id}:${sk}`;
    const hit = this.models.get(key);
    if (hit) return hit;
    const page = this.pages[id];
    const st = this.state.pages.get(id);
    const res = this.resourcesFor(id, st);
    // a view of the page with the edited content and resources
    const view = {
      node: {
        get: (n: PDFName) => (n === PDFName.of("Contents") && st?.content ? this.ctx.stream(st.content) : page.node.get(n)),
        Resources: () => res,
      },
    } as unknown as PDFPage;
    const parsed = await interpret(this.ctx, view, this.fontCache, st?.forms);
    const box = this.boxOf(page);
    const paras = analyse(parsed.runs, box);
    for (const p of paras) if (p.para.rtl) learnForms(p, parsed);
    const runsByOp = new Map<string, number[]>();
    parsed.runs.forEach((r, i) => { const k = `${r.stream}:${r.op}`; runsByOp.set(k, [...(runsByOp.get(k) ?? []), i]); });
    let n = 0;
    const images = parsed.images.map((im) => ({
      id: `i${n++}`, kind: im.kind, stream: im.stream, quad: quadOf(im.ctm, 0, 0, 1, 1), w: im.w, h: im.h, inline: im.inline,
    }));
    const paths = parsed.shapes.slice(0, 4000).map((s, i) => ({
      id: `s${i}`, stream: s.stream, quad: [[s.bbox[0], s.bbox[1]], [s.bbox[2], s.bbox[1]], [s.bbox[2], s.bbox[3]], [s.bbox[0], s.bbox[3]]] as Quad,
      fill: s.fill, stroke: s.stroke, lineWidth: s.lw * Math.hypot(s.ctm[0], s.ctm[1]), closed: s.closed,
    }));
    const area = (box[2] - box[0]) * (box[3] - box[1]);
    const visibleText = paras.reduce((s, p) => s + p.para.text.replace(/\s/g, "").length, 0);
    const bigImage = parsed.images.some((im) => im.kind === "image" && Math.abs(im.ctm[0] * im.ctm[3] - im.ctm[1] * im.ctm[2]) > area * 0.6);
    const links: { quad: Quad; uri: string }[] = [];
    const annots = arrOf(this.ctx, page.node, "Annots");
    for (const a of [...(annots?.asArray() ?? []), ...(st?.annots ?? [])]) {
      const d = look(this.ctx, a);
      if (!(d instanceof PDFDict) || nameOf(this.ctx, d, "Subtype") !== "Link") continue;
      const r = nums(this.ctx, arrOf(this.ctx, d, "Rect"));
      const act = dictOf(this.ctx, d, "A");
      if (r.length === 4) links.push({ quad: [[r[0], r[1]], [r[2], r[1]], [r[2], r[3]], [r[0], r[3]]], uri: textOf(get(this.ctx, act, "URI")) });
    }
    const model: PageModel = {
      index: id, box, rotate: this.pageInfo(id, page).rotate,
      paras: paras.map((p) => p.para), images, paths,
      fonts: [...parsed.fonts.values()].map(fontInfo),
      scan: bigImage && visibleText < 12, links,
    };
    const m: Model = { model, parsed, paras, runsByOp };
    if (this.models.size > 24) this.models.delete(this.models.keys().next().value!);
    this.models.set(key, m);
    return m;
  }

  // Widths for laying text out on the page, per font of the page.
  async metrics(id: number): Promise<FontMetrics[]> {
    const m = await this.model(id);
    return [...m.parsed.fonts.values()].map((f) => metricsOf(f));
  }
  // Fitted widths of characters a font lacks (as they'll be borrowed).
  async standin(fontId: string, chars: string[]): Promise<Record<string, number>> {
    const f = [...this.fontCache.values()].find((x) => x.id === fontId);
    if (!f) {
      const fam = fontId.startsWith("plain:") ? fontId.split(":") : null;
      if (fam) return Object.fromEntries(await plainWidths(fam[1] as Family, fam[2] === "b", fam[3] === "i", chars));
      return {};
    }
    const got = await borrowedWidths(f, chars.filter((c) => !f.canType(c)));
    // borrowed letters in a vertical font advance by its default vertical advance (DW2)
    if (f.vertical) for (const c of got.keys()) got.set(c, -f.dw2[1]);
    return Object.fromEntries(got);
  }

  // ---------- edits ----------
  async apply(op: Op): Promise<Applied> {
    const { next, result } = await this.prepare(op);
    this.revisions.append(next, op, result);
    return result;
  }

  private async prepare(op: Op) {
    const before = this.state;
    const next: DocState = { pages: new Map(before.pages), structure: before.structure };
    const notes: string[] = [];
    const changed = await this.run(op, next, notes);
    // The shift must interpret the rewritten content. Keep it isolated until
    // both steps succeed, and give that intermediate model its own cache key.
    if (op.k === "text" && op.push) {
      this.draft = { pages: new Map(next.pages), structure: next.structure };
      try {
        changed.push(...await this.run({ k: "shift", page: op.page, ...op.push }, next, notes));
      } finally {
        this.draft = null;
      }
    }
    return { next, result: { changed: [...new Set(changed)], notes } };
  }

  async preview(op: Op): Promise<Uint8Array> {
    const { next } = await this.prepare(op);
    return this.write(next);
  }

  async transaction<T>(edit: () => T | Promise<T>) {
    const restore = this.revisions.checkpoint();
    try {
      const result = await edit();
      return { result, bytes: await this.save() };
    } catch (error) {
      restore();
      throw error;
    }
  }
  undo(): number[] {
    const revision = this.revisions.undo();
    return revision ? pagesOf(revision.operation, this.state.structure.order) : [];
  }
  redo(): Applied | null {
    return this.revisions.redo()?.result ?? null;
  }
  // Undo/redo by count, from the page (whose history is the list of ops).
  async setTo(ops: Op[]): Promise<void> {
    const restore = this.revisions.checkpoint();
    this.revisions.reset();
    try {
      for (const op of ops) await this.apply(op);
    } catch (error) {
      restore();
      throw error;
    }
  }

  private async run(op: Op, st: DocState, notes: string[]): Promise<number[]> {
    const page = (id: number) => { const p = clonePage(st.pages.get(id) ?? emptyPage()); st.pages.set(id, p); return p; };
    switch (op.k) {
      case "text": {
        const m = await this.model(op.page);
        const pi = m.paras.find((p) => p.para.id === op.para);
        if (!pi) throw new Error(`no paragraph ${op.para}`);
        const ps = page(op.page);
        await this.replaceText(op.page, ps, m, pi, op.chars, op.styles, op.layout, op.move ?? [0, 0], notes);
        return [op.page];
      }
      case "addText": {
        const ps = page(op.page);
        await this.addText(op.page, ps, op, notes);
        return [op.page];
      }
      case "delete": {
        const m = await this.model(op.page);
        const ps = page(op.page);
        const edits = new Edits(ps, m.parsed);
        for (const id of op.ids) {
          const para = m.paras.find((p) => p.para.id === id);
          if (para) { this.removeGlyphs(edits, m, para); continue; }
          const im = m.model.images.findIndex((x) => x.id === id);
          if (im >= 0) { const o = m.parsed.images[im]; edits.replace(o.stream, o.op, o.op, ""); continue; }
          const sh = m.model.paths.findIndex((x) => x.id === id);
          if (sh >= 0) { const s = m.parsed.shapes[sh]; edits.replace(s.stream, s.first, s.paint, ""); }
        }
        edits.commit();
        return [op.page];
      }
      case "move": {
        const m = await this.model(op.page);
        const ps = page(op.page);
        const edits = new Edits(ps, m.parsed);
        const im = m.model.images.findIndex((x) => x.id === op.id);
        const sh = m.model.paths.findIndex((x) => x.id === op.id);
        if (im >= 0) {
          const o = m.parsed.images[im];
          const c = o.at;
          const x = mul(mul(c, op.m), inv(c));
          edits.wrap(o.stream, o.op, o.op, `q ${mat(x)} cm`, "Q");
        } else if (sh >= 0) {
          const s = m.parsed.shapes[sh];
          const x = mul(mul(s.ctm, op.m), inv(s.ctm));
          edits.wrap(s.stream, s.first, s.paint, `q ${mat(x)} cm`, "Q");
        } else {
          // a paragraph moved without retyping: its glyphs are rewritten where they were, shifted
          const pi = m.paras.find((p) => p.para.id === op.id);
          if (!pi) throw new Error(`no object ${op.id}`);
          const chars = paraChars(pi.para);
          await this.replaceText(op.page, ps, m, pi, chars, pi.para.styles, layoutOf(pi.para), [op.m[4], op.m[5]], notes);
          return [op.page];
        }
        edits.commit();
        return [op.page];
      }
      case "restyle": {
        const m = await this.model(op.page);
        const ps = page(op.page);
        const edits = new Edits(ps, m.parsed);
        const sh = m.model.paths.findIndex((x) => x.id === op.id);
        if (sh < 0) throw new Error(`no shape ${op.id}`);
        const s = m.parsed.shapes[sh];
        let pre = "q";
        if (op.fill) pre += ` ${colorOp(op.fill, false)}`;
        if (op.stroke) pre += ` ${colorOp(op.stroke, true)}`;
        if (op.lineWidth !== undefined) pre += ` ${fmtNum(op.lineWidth / (Math.hypot(s.ctm[0], s.ctm[1]) || 1))} w`;
        const ops = m.parsed.streams[s.stream].ops;
        const paint = ops[s.paint].op;
        // a fill removed (null) turns f into n, B into S; a stroke removed turns S into n, B into f
        let newPaint = paint;
        if (op.fill === null) newPaint = /^[Bb]/.test(paint) ? (paint === "b" || paint === "b*" ? "s" : "S") : /^[fF]/.test(paint) ? "n" : paint;
        if (op.stroke === null) newPaint = /^[Bb]/.test(paint) ? (paint.endsWith("*") ? "f*" : "f") : /^[Ss]/.test(paint) ? "n" : newPaint;
        if (op.fill && !/^[fFBb]/.test(newPaint)) newPaint = /^[Ss]/.test(newPaint) ? (newPaint === "s" ? "b" : "B") : "f";
        if (op.stroke && !/^[SsBb]/.test(newPaint)) newPaint = /^[fF]/.test(newPaint) ? (newPaint.endsWith("*") ? "B*" : "B") : "S";
        edits.wrap(s.stream, s.first, s.paint, pre, "Q", newPaint !== paint ? newPaint : undefined);
        edits.commit();
        return [op.page];
      }
      case "replaceImage": {
        const m = await this.model(op.page);
        const ps = page(op.page);
        const edits = new Edits(ps, m.parsed);
        const im = m.model.images.findIndex((x) => x.id === op.id);
        if (im < 0) throw new Error(`no image ${op.id}`);
        this.placeIn(edits, m.parsed.images[im], this.addXObject(ps, await this.embedImage(op.image)), op.image);
        edits.commit();
        return [op.page];
      }
      case "editImage": {
        // The picture itself, edited (the image editor) and put back where it was: the page's
        // drawing is left exactly as it is. Drawn once on the page: its name in the page's
        // resources points to the new picture, and the stream isn't touched. Drawn more than
        // once there (or by a form): only this drawing's name changes, to the new picture's.
        // Other pages, and other drawings of the old picture, keep the old one.
        const m = await this.model(op.page);
        const ps = page(op.page);
        const im = m.model.images.findIndex((x) => x.id === op.id);
        if (im < 0) throw new Error(`no image ${op.id}`);
        const o = m.parsed.images[im], ref = await this.embedImage(op.image);
        const same = o.w > 0 && o.h > 0 && Math.abs(op.image.w / op.image.h / (o.w / o.h) - 1) < 0.01;
        const edits = new Edits(ps, m.parsed);
        if (o.inline || o.kind !== "image" || !o.name || o.stream !== 0 || !same) this.placeIn(edits, o, this.addXObject(ps, ref), op.image);
        else if (m.parsed.images.filter((x) => !x.inline && x.name === o.name).length === 1) ps.xobjects.push([o.name, ref]);
        else edits.replace(0, o.op, o.op, `${fmtName(this.addXObject(ps, ref))} Do`);
        edits.commit();
        return [op.page];
      }
      case "addImage": {
        const ps = page(op.page);
        const m = await this.model(op.page);
        const edits = new Edits(ps, m.parsed);
        const name = this.addXObject(ps, await this.embedImage(op.image));
        const [p0, p1, , p3] = op.quad;
        edits.append(`q ${mat([p1[0] - p0[0], p1[1] - p0[1], p3[0] - p0[0], p3[1] - p0[1], p0[0], p0[1]])} cm ${fmtName(name)} Do Q`);
        edits.commit();
        return [op.page];
      }
      case "addPath": {
        const ps = page(op.page);
        const m = await this.model(op.page);
        const edits = new Edits(ps, m.parsed);
        let s = "q";
        if (op.opacity !== undefined && op.opacity < 1) {
          const gs = this.ctx.register(this.ctx.obj({ Type: "ExtGState", ca: op.opacity, CA: op.opacity }));
          const n = `AKgs${ps.gstates.length + 1}`;
          ps.gstates.push([n, gs]);
          s += ` ${fmtName(n)} gs`;
        }
        if (op.fill) s += ` ${colorOp(op.fill, false)}`;
        if (op.stroke) s += ` ${colorOp(op.stroke, true)} ${fmtNum(op.lineWidth)} w 1 J 1 j`;
        s += " " + pathOps(op.d) + " " + (op.fill && op.stroke ? "B" : op.fill ? "f" : "S") + " Q";
        edits.append(s);
        edits.commit();
        return [op.page];
      }
      case "addLink": {
        const ps = page(op.page);
        const r = op.rect;
        const annot = this.ctx.register(this.ctx.obj({
          Type: "Annot", Subtype: "Link", Rect: r, Border: [0, 0, 0], F: 4,
          A: this.ctx.obj({ Type: "Action", S: "URI", URI: PDFString.of(op.uri) }),
        }));
        ps.annots.push(annot);
        return [op.page];
      }
      case "erase": {
        // what lies in the box goes: letters whose middle is inside it, pictures and shapes wholly inside
        const m = await this.model(op.page);
        const ps = page(op.page);
        const edits = new Edits(ps, m.parsed);
        const [x0, y0, x1, y1] = op.rect;
        const inR = (p: Pt) => p[0] >= x0 && p[0] <= x1 && p[1] >= y0 && p[1] <= y1;
        m.parsed.runs.forEach((r, ri) => {
          const gone = r.glyphs.map((g, gi) => ({ gi, p: apply(r.m, g.x + g.adv / 2, (r.font.ascent * 0.4) * r.size) })).filter(({ p }) => inR(p));
          if (gone.length) edits.dropGlyphs(ri, gone.map((g) => g.gi));
        });
        m.model.images.forEach((im, i) => { if (im.quad.every(inR)) { const o = m.parsed.images[i]; edits.replace(o.stream, o.op, o.op, ""); } });
        m.model.paths.forEach((s, i) => { if (s.quad.every(inR)) { const sh = m.parsed.shapes[i]; edits.replace(sh.stream, sh.first, sh.paint, ""); } });
        edits.commit();
        return [op.page];
      }
      case "stamp": {
        const ps = page(op.page);
        const m = await this.model(op.page);
        const edits = new Edits(ps, m.parsed);
        const size = op.size ?? 20;
        const name = this.stdFont(ps, "Helvetica-Bold");
        const word = op.word.toUpperCase();
        const w = (await stdTextWidth("HelveticaBold", word)) * size;
        const padX = size * 0.6, padY = size * 0.45;
        const bw = w + padX * 2, bh = size * 0.72 + padY * 2;
        const x = op.at[0] - bw / 2, y = op.at[1] - bh / 2, r = size * 0.3, k = 0.5523 * r;
        const box = [`${fmtNum(x + r)} ${fmtNum(y)} m`, `${fmtNum(x + bw - r)} ${fmtNum(y)} l`, `${fmtNum(x + bw - r + k)} ${fmtNum(y)} ${fmtNum(x + bw)} ${fmtNum(y + r - k)} ${fmtNum(x + bw)} ${fmtNum(y + r)} c`,
          `${fmtNum(x + bw)} ${fmtNum(y + bh - r)} l`, `${fmtNum(x + bw)} ${fmtNum(y + bh - r + k)} ${fmtNum(x + bw - r + k)} ${fmtNum(y + bh)} ${fmtNum(x + bw - r)} ${fmtNum(y + bh)} c`,
          `${fmtNum(x + r)} ${fmtNum(y + bh)} l`, `${fmtNum(x + r - k)} ${fmtNum(y + bh)} ${fmtNum(x)} ${fmtNum(y + bh - r + k)} ${fmtNum(x)} ${fmtNum(y + bh - r)} c`,
          `${fmtNum(x)} ${fmtNum(y + r)} l`, `${fmtNum(x)} ${fmtNum(y + r - k)} ${fmtNum(x + r - k)} ${fmtNum(y)} ${fmtNum(x + r)} ${fmtNum(y)} c h`].join(" ");
        edits.append(`q ${colorOp(op.color, true)} ${colorOp(op.color, false)} ${fmtNum(size * 0.12)} w ${box} S BT ${fmtName(name)} ${fmtNum(size)} Tf ${fmtNum(x + padX)} ${fmtNum(y + padY + size * 0.02)} Td ${fmtStr(winAnsi(word))} Tj ET Q`);
        edits.commit();
        return [op.page];
      }
      case "note": {
        const ps = page(op.page);
        const [x, y] = op.at;
        const annot = this.ctx.register(this.ctx.obj({
          Type: "Annot", Subtype: "Text", Rect: [x, y - 20, x + 20, y], Contents: PDFHexString.fromText(op.text), Name: "Comment",
          C: [1, 0.82, 0.1], F: 4, Open: false, T: PDFHexString.fromText("AllKit"), M: PDFString.of(pdfDate()),
        }));
        ps.annots.push(annot);
        return [op.page];
      }
      case "shift": {
        // everything under a line of the page, in one column, moved down (paragraphs that grew)
        const m = await this.model(op.page);
        const ps = page(op.page);
        const edits = new Edits(ps, m.parsed);
        const overlaps = (q: Quad) => { const xs = q.map((p) => p[0]); return Math.min(...xs) < op.x1 && Math.max(...xs) > op.x0; };
        const top = (q: Quad) => Math.max(...q.map((p) => p[1]));
        const moving = new Set<number>();
        for (const pi of m.paras) if (top(pi.para.quad) <= op.below && overlaps(pi.para.quad)) for (const r of pi.runs) moving.add(r);
        // whole text objects only (BT…ET), each moved with a cm before it
        const blocks = new Map<string, number[]>();
        m.parsed.runs.forEach((r, ri) => { const k = `${r.stream}:${r.bt}`; blocks.set(k, [...(blocks.get(k) ?? []), ri]); });
        const mixed = new Set<number>();
        for (const [, rs] of blocks) {
          const n = rs.filter((ri) => moving.has(ri)).length;
          if (!n) continue;
          const r = m.parsed.runs[rs[0]];
          if (n !== rs.length || r.bt < 0 || r.et < 0 || r.et >= m.parsed.streams[r.stream].ops.length) { for (const ri of rs) if (moving.has(ri)) mixed.add(ri); continue; }
          const x = mul(mul(r.ctm, [1, 0, 0, 1, 0, -op.dy]), inv(r.ctm));
          edits.wrap(r.stream, r.bt, r.et, `q ${mat(x)} cm`, "Q");
        }
        // paragraphs sharing a text object with others that stay: written again where they go, in their own fonts
        for (const pi of m.paras) {
          if (!pi.runs.some((ri) => mixed.has(ri))) continue;
          await this.replaceText(op.page, ps, m, pi, paraChars(pi.para), pi.para.styles, layoutOf(pi.para), [0, -op.dy], notes, edits);
        }
        m.model.images.forEach((im, i) => {
          if (top(im.quad) > op.below || !overlaps(im.quad)) return;
          const o = m.parsed.images[i];
          edits.wrap(o.stream, o.op, o.op, `q ${mat(mul(mul(o.at, [1, 0, 0, 1, 0, -op.dy]), inv(o.at)))} cm`, "Q");
        });
        m.model.paths.forEach((s, i) => {
          if (top(s.quad) > op.below || !overlaps(s.quad)) return;
          const sh = m.parsed.shapes[i];
          edits.wrap(sh.stream, sh.first, sh.paint, `q ${mat(mul(mul(sh.ctm, [1, 0, 0, 1, 0, -op.dy]), inv(sh.ctm)))} cm`, "Q");
        });
        edits.commit();
        return [op.page];
      }
      case "scanLine": {
        const ps = page(op.page);
        const m = await this.model(op.page);
        const edits = new Edits(ps, m.parsed);
        // old OCR text (invisible) inside the box goes; the new words go in its place, invisible
        const [x0, y0, x1, y1] = op.box;
        m.parsed.runs.forEach((r, ri) => {
          if (r.mode !== 3 && r.mode !== 7) return;
          const gl = r.glyphs.map((g, gi) => ({ p: apply(r.m, g.x + g.adv / 2, 0), gi })).filter(({ p }) => p[0] >= x0 && p[0] <= x1 && p[1] >= y0 - 2 && p[1] <= y1);
          if (gl.length) edits.dropGlyphs(ri, gl.map((g) => g.gi));
        });
        const name = this.addXObject(ps, await this.embedImage(op.patch));
        edits.append(`q ${mat([x1 - x0, 0, 0, y1 - y0, x0, y0])} cm ${fmtName(name)} Do Q`);
        const helv = this.stdFont(ps, "Helvetica");
        const words = winAnsi(op.text);
        const w = this.stdWidth(op.text, op.size);
        const tz = w > 0 ? Math.min(400, Math.max(20, ((x1 - x0) / w) * 100)) : 100;
        edits.append(`q BT 3 Tr ${fmtName(helv)} ${fmtNum(op.size)} Tf ${fmtNum(tz)} Tz 1 0 0 1 ${fmtNum(x0)} ${fmtNum(y0 + (y1 - y0) * 0.22)} Tm ${fmtStr(words)} Tj ET Q`);
        edits.commit();
        return [op.page];
      }
      case "pages": {
        st.structure = { order: op.order, rotate: op.rotate };
        for (const b of op.blank) if (b >= this.pages.length) this.ensureBlank(b, op.order);
        return op.order;
      }
    }
    return [];
  }

  // ---------- text ----------
  private removeGlyphs(edits: Edits, m: Model, pi: ParaInt) {
    const byRun = new Map<number, number[]>();
    for (const [r, g] of pi.glyphs) byRun.set(r, [...(byRun.get(r) ?? []), g]);
    for (const [r, gs] of byRun) edits.dropGlyphs(r, gs);
  }

  private async replaceText(pageId: number, ps: PageState, m: Model, pi: ParaInt, chars: RichChar[], styles: TextStyle[], lay: ParaLayout, move: Pt, notes: string[], shared?: Edits) {
    const edits = shared ?? new Edits(ps, m.parsed);
    this.removeGlyphs(edits, m, pi);
    const para = pi.para;
    const runs = pi.runs.map((r) => m.parsed.runs[r]);
    // where the new text goes: after the text object that held the paragraph's last glyph
    const anchor = runs.reduce((a, r) => (r.stream === a.stream && r.op > a.op ? r : a), runs[0]);
    const left: Pt = [para.lines[0].origin[0] + para.dir[0] * para.left + move[0], para.lines[0].origin[1] + para.dir[1] * para.left + move[1]];
    // text inside a form XObject is rewritten into the page's own stream (its fonts are named there)
    const block = await this.textBlock(pageId, ps, anchor, para, left, chars, styles, lay, notes, anchor.stream === 0 ? 0 : -1);
    if (block.stream === anchor.stream && anchor.et >= 0 && anchor.et < m.parsed.streams[anchor.stream].ops.length) edits.after(anchor.stream, anchor.et, block.text);
    else edits.append(block.text);
    if (!shared) edits.commit();
  }

  private async addText(pageId: number, ps: PageState, op: Extract<Op, { k: "addText" }>, notes: string[]) {
    const m = await this.model(pageId);
    const edits = new Edits(ps, m.parsed);
    const para: Para = {
      id: "new", stream: 0, lines: [], styles: op.styles, text: "", dir: [1, 0], up: [0, 1], em: op.styles[0]?.size ?? 12, lineGap: op.layout.lineGap,
      align: op.layout.align, indent: op.layout.indent, rest: op.layout.rest, width: op.layout.width, left: 0, k: 1,
      quad: [[0, 0], [0, 0], [0, 0], [0, 0]],
    };
    const block = await this.textBlock(pageId, ps, null, para, op.at, op.chars, op.styles, op.layout, notes, 0);
    edits.append(block.text);
    edits.commit();
  }

  // The text object for a paragraph: each line placed with Tm, each glyph placed exactly where the
  // layout put it (TJ adjustments carry justification and any rounding), wrapped in q…Q and
  // tagged with its layout so it opens again as the same paragraph.
  private async textBlock(pageId: number, ps: PageState, anchor: Run | null, para: Para, left: Pt, chars: RichChar[], styles: TextStyle[], lay: ParaLayout, notes: string[], stream: number) {
    const fonts = await Promise.all(styles.map((s) => this.fontFor(s.font)));
    // which characters each style's font lacks
    // (by glyph key: Arabic letters in their joining forms, mirrored brackets)
    // ligatures (fi, fl, ff…) where the font has them: drawn on the page, or by its GSUB
    const ligOk = (key: string, s: number) => {
      const f = fonts[s];
      return !!f && !styles[s].font.startsWith("plain:") && (f.canType(key) || (f.program?.kind === "truetype" && !f.problem && !f.vertical && f.ligatureKeys().includes(key) && f.formGid(key) > 0));
    };
    const need = new Map<number, Set<string>>();
    glyphKeys(chars, para.rtl, ligOk).forEach((c) => {
      const f = fonts[c.s];
      if (c.g === "\n" || f?.gapFor(c.g)) return;
      if (!f || !f.canType(c.g)) need.set(c.s, (need.get(c.s) ?? new Set()).add(c.g));
    });
    // per style: how characters are written (own font, extended copy, companion, plain stand-in)
    type Writer = { encode: (u: string) => { res: string; bytes: number[]; w: number } | null };
    const writers: Writer[] = [];
    const ctmFree = stream !== anchor?.stream || !anchor;
    for (let s = 0; s < styles.length; s++) {
      const f = fonts[s];
      const missing = [...(need.get(s) ?? [])];
      const plain = styles[s].font.startsWith("plain:");
      if (plain) {
        const [, fam, b, it] = styles[s].font.split(":");
        const all = glyphKeys(chars, para.rtl, ligOk).filter((c) => c.s === s).map((c) => c.g);
        const e = await this.plainFor(fam as Family, b === "b", it === "i", all);
        const name = this.addFont(ps, e.ref);
        writers.push({ encode: (u) => { const g = e.ext.gidOf.get(u); return g ? { res: name, bytes: [g >> 8, g & 255], w: e.ext.widths.get(g)! } : null; } });
        continue;
      }
      if (!f) { writers.push({ encode: () => null }); continue; }
      const ownName = anchor && !ctmFree && anchor.font.id === f.id ? anchor.fontRes : this.addFont(ps, f.ref ?? (f.ref = this.ctx.register(f.dict!)));
      const own: Writer["encode"] = (u) => {
        const e = f.encode(u);
        if (e.missing.length || e.codes.length !== 1) return null;
        const c = e.codes[0];
        // the code's bytes (one to four, as the font's CMap says), high byte first
        const bytes: number[] = [];
        for (let k = Math.max(1, c.len) - 1; k >= 0; k--) bytes.push(Math.floor(c.code / 256 ** k) & 255);
        // vertical writing advances down the column by W2
        return { res: ownName, bytes, w: f.vertical ? f.vMetrics(c.code).w1 : c.w };
      };
      // an extended copy's advance: horizontal from its widths, or (vertical) the original's W2 for its own letters
      const extW = (ext: Extension, u: string, g: number) => {
        if (!f.vertical) return ext.widths.get(g)!;
        const e = f.typeable().get(u);
        return e ? f.vMetrics(e.code).w1 : -f.dw2[1];
      };
      if (!missing.length) { writers.push({ encode: own }); continue; }
      if (f.program && f.subtype !== "Type3" && !f.problem) {
        const e = await this.extendedFor(f, missing);
        if (e) {
          const name = this.addFont(ps, e.ref);
          if (e.ext.borrowed.length) notes.push(`borrowed:${f.baseName}:${e.ext.borrowed.filter((c) => missing.includes(c)).join("")}`);
          if (e.ext.made.length) notes.push(`made:${f.baseName}:${e.ext.made.filter((c) => missing.includes(c)).join("")}`);
          writers.push({ encode: (u) => { const g = e.ext.gidOf.get(u); return g ? { res: name, bytes: [g >> 8, g & 255], w: extW(e.ext, u, g) } : null; } });
          continue;
        }
      }
      const comp = await companion(f, missing);
      if (comp) {
        const ref = this.embedExtension(f, comp, true);
        const name = this.addFont(ps, ref);
        notes.push(`standin:${f.baseName}:${comp.borrowed.join("")}`);
        writers.push({ encode: (u) => own(u) ?? (() => { const g = comp.gidOf.get(u); return g ? { res: name, bytes: [g >> 8, g & 255], w: extW(comp, u, g) } : null; })() });
      } else writers.push({ encode: own });
    }

    // a space the font has no glyph for: a gap as wide as the page's own (no glyph written)
    writers.forEach((wr, s) => {
      const f = fonts[s];
      if (f?.gap) writers[s] = { encode: (u) => { const g = f.gapFor(u); return g ? { res: "", bytes: [], w: g } : wr.encode(u); } };
    });

    // the layout (same function the page used for the caret)
    const measure: Measure = (u, st) => {
      const s = styles.indexOf(st);
      const w = writers[s]?.encode(u);
      const f = fonts[s];
      const simpleSpace = u === " " && !!f && !f.cid && f.canType(" ") && !need.get(s)?.has(" ");
      return w ? { w: w.w, standin: false, twApplies: simpleSpace } : null;
    };
    measure.lig = (key, st) => ligOk(key, styles.indexOf(st));
    measure.place = (keys, st, rtl) => { const s = styles.indexOf(st); return styles[s]?.font.startsWith("plain:") ? null : fonts[s]?.place(keys, rtl) ?? null; };
    const k = para.k || 1;
    const lines: LaidLine[] = layoutPara(chars, styles, lay, k, measure, para.rtl);
    // text space of the block: the paragraph's own (its Tm's linear part), placed under the current CTM
    const ctm: Mat = anchor && !ctmFree ? anchor.ctm : [1, 0, 0, 1, 0, 0];
    const lin = anchor ? (ctmFree ? mul(anchor.tm, anchor.ctm) : anchor.tm) : ([1, 0, 0, 1, 0, 0] as Mat);
    const ictm = inv(ctm);
    const unitLin: Mat = [lin[0], lin[1], lin[2], lin[3], 0, 0];
    const tag = this.nextTag(ps);
    let out = `q /Span <</AllKit true /N ${tag} /W ${fmtNum(lay.width)} /G ${fmtNum(lay.lineGap)} /I ${fmtNum(lay.indent)} /R ${fmtNum(lay.rest)} /X ${fmtNum(left[0] * para.dir[0] + left[1] * para.dir[1])} /A /${lay.align}>> BDC BT`;
    let cur = { res: "", size: NaN, color: "", stroke: "", mode: -1, tz: NaN, rise: NaN, tc: NaN };
    const setState = (st: TextStyle, res: string) => {
      const fill = colorOp(st.color, false), stroke = st.stroke ? colorOp(st.stroke, true) : "";
      if (res === cur.res && st.size === cur.size && fill === cur.color && stroke === cur.stroke && st.mode === cur.mode && st.tz === cur.tz && st.rise === cur.rise && st.tc === cur.tc) return false;
      if (res !== cur.res || st.size !== cur.size) out += ` ${fmtName(res)} ${fmtNum(st.size)} Tf`;
      if (fill !== cur.color) out += ` ${fill}`;
      if (stroke && stroke !== cur.stroke) out += ` ${stroke}`;
      const mode = st.bold ? 2 : st.mode;
      if (st.mode !== cur.mode) out += ` ${mode} Tr${st.bold ? ` ${fmtNum(st.size * 0.035)} w` : ""}`;
      if (st.tz !== cur.tz) out += ` ${fmtNum(st.tz * 100)} Tz`;
      if (st.rise !== cur.rise) out += ` ${fmtNum(st.rise)} Ts`;
      if (st.tc !== cur.tc) out += ` ${fmtNum(st.tc)} Tc`;
      cur = { res, size: st.size, color: fill, stroke, mode: st.mode, tz: st.tz, rise: st.rise, tc: st.tc };
      return true;
    };
    for (const line of lines) {
      if (!line.chars.length) continue;
      // baseline start of the line, page space
      const base: Pt = [left[0] - para.up[0] * line.y + para.dir[0] * line.x0, left[1] - para.up[1] * line.y + para.dir[1] * line.x0];
      if (para.vertical) {
        // a column: each glyph placed at its vertical origin with its own Tm, top to bottom
        for (const c of line.chars) {
          if ((c.u === " " && !c.w) || c.g === "") continue;
          const w = writers[c.s]?.encode(c.g ?? c.u);
          if (!w || !w.bytes.length) continue;
          setState(styles[c.s], w.res);
          const [gx, gy] = apply(ictm, base[0] + para.dir[0] * c.x, base[1] + para.dir[1] * c.x);
          out += ` ${mat([unitLin[0], unitLin[1], unitLin[2], unitLin[3], gx, gy])} Tm ${fmtStr(w.bytes)} Tj`;
        }
        continue;
      }
      const [ux, uy] = apply(ictm, base[0], base[1]);
      out += `\n${mat([unitLin[0], unitLin[1], unitLin[2], unitLin[3], ux, uy])} Tm`;
      let pen = 0; // page units from the line start
      let arr: string[] = [];
      let str: number[] = [];
      const flushStr = () => { if (str.length) { arr.push(fmtStr(str)); str = []; } };
      const flushArr = () => { flushStr(); if (arr.length) out += ` [${arr.join("")}] TJ`; arr = []; };
      // glyphs are written left to right (a bidi line's layout put them in visual order)
      const visual = line.chars.some((c) => c.rtl) ? [...line.chars].sort((a, b) => (a.v ?? 0) - (b.v ?? 0) || a.x - b.x) : line.chars;
      for (const c of visual) {
        if ((c.u === " " && !c.w) || c.g === "") continue;
        const st = styles[c.s];
        const w = writers[c.s]?.encode(c.g ?? c.u);
        if (!w || !w.bytes.length) continue; // nothing to draw (a gap): the next glyph is placed from the last
        // a change of font or state ends the TJ array first
        const fill = colorOp(st.color, false), stroke = st.stroke ? colorOp(st.stroke, true) : "";
        if (w.res !== cur.res || st.size !== cur.size || fill !== cur.color || stroke !== cur.stroke || st.mode !== cur.mode || st.tz !== cur.tz || st.rise !== cur.rise || st.tc !== cur.tc) {
          flushArr();
          setState(st, w.res);
        }
        // a glyph the font's positioning moves off its place (a mark on its base, a cursive join
        // raised or lowered): its own Tm, then the line goes on from its start
        if (c.ox || c.oy || c.on !== undefined) {
          const b = c.on !== undefined ? line.chars.find((x) => x.i === c.on) : undefined;
          const gx = b ? b.x + (b.ox ?? 0) + (c.ox ?? 0) : c.x + (c.ox ?? 0);
          const gy = c.oy ?? 0;
          flushArr();
          const [px, py] = apply(ictm, base[0] + para.dir[0] * gx + para.up[0] * gy, base[1] + para.dir[1] * gx + para.up[1] * gy);
          out += ` ${mat([unitLin[0], unitLin[1], unitLin[2], unitLin[3], px, py])} Tm ${fmtStr(w.bytes)} Tj ${mat([unitLin[0], unitLin[1], unitLin[2], unitLin[3], ux, uy])} Tm`;
          pen = 0;
          continue;
        }
        // move to where the layout put this character (relative to the line start)
        const want = c.x;
        const dx = want - pen;
        if (Math.abs(dx) > 1e-4) {
          flushStr();
          const n = -(dx / (k * st.tz)) * (1000 / (st.size || 1));
          arr.push(fmtNum(n));
        }
        str.push(...w.bytes);
        pen = want + (w.w * st.size + st.tc) * st.tz * k;
      }
      flushArr();
    }
    out += "\nET EMC Q";
    return { text: out, stream, ctmFree };
  }

  private nextTag(ps: PageState) {
    if (ps.tagN === undefined) {
      const s = ps.content ? new TextDecoder("latin1").decode(ps.content) : "";
      let n = 0;
      for (const m of s.matchAll(/\/AllKit true \/N (\d+)/g)) n = Math.max(n, +m[1]);
      ps.tagN = n;
    }
    return ++ps.tagN;
  }

  async fontFor(id: string): Promise<PdfFont | null> {
    for (const f of this.fontCache.values()) if (f.id === id) return f;
    return null;
  }

  private addFont(ps: PageState, ref: PDFRef): string {
    const have = ps.fonts.find(([, r]) => r === ref);
    if (have) return have[0];
    const n = `AKf${ps.fonts.length + 1}`;
    ps.fonts.push([n, ref]);
    return n;
  }
  // A picture drawn in place of another: fitted inside the old one's box, keeping its own shape.
  private placeIn(edits: Edits, o: Parsed["images"][number], name: string, image: NewImage) {
    const c = o.ctm;
    const W = Math.hypot(c[0], c[1]), H = Math.hypot(c[2], c[3]);
    const a = image.w / image.h;
    let sx = 1, sy = 1;
    if (a > W / H) sy = W / a / H; else sx = (H * a) / W;
    const x: Mat = [sx, 0, 0, sy, (1 - sx) / 2, (1 - sy) / 2];
    // the new picture goes in the page's own stream (its name is in the page's resources)
    if (o.stream === 0) edits.replace(0, o.op, o.op, `q ${mat(x)} cm ${fmtName(name)} Do Q`);
    else { edits.replace(o.stream, o.op, o.op, ""); edits.append(`q ${mat(mul(x, c))} cm ${fmtName(name)} Do Q`); }
  }
  // One picture of a page alone on a one-page PDF, for the page to decode and edit (null: an
  // inline picture, a form, or a stencil mask, which aren't edited as pictures).
  async imageFile(id: number, imgId: string): Promise<{ bytes: Uint8Array; w: number; h: number; jpeg: boolean } | null> {
    const m = await this.model(id);
    const o = m.parsed.images[m.model.images.findIndex((x) => x.id === imgId)];
    if (!o || o.kind !== "image" || o.inline || !o.ref) return null;
    const obj = this.ctx.lookup(o.ref);
    if (!(obj instanceof PDFRawStream) || obj.dict.get(PDFName.of("ImageMask"))?.toString() === "true") return null;
    const { imagePdf } = await import("../imagepdf");
    return { bytes: await imagePdf(this.ctx, obj, o.w, o.h), w: o.w, h: o.h, jpeg: /DCTDecode/.test(obj.dict.get(PDFName.of("Filter"))?.toString() ?? "") };
  }
  private addXObject(ps: PageState, ref: PDFRef): string {
    const n = `AKim${ps.xobjects.length + 1}`;
    ps.xobjects.push([n, ref]);
    return n;
  }
  private stdFont(ps: PageState, base: string): string {
    const key = `std:${base}`;
    let e = this.plain.get(key);
    if (!e) {
      const ref = this.ctx.register(this.ctx.obj({ Type: "Font", Subtype: "Type1", BaseFont: base, Encoding: "WinAnsiEncoding" }));
      e = { ext: null as unknown as Extension, ref };
      this.plain.set(key, e);
    }
    return this.addFont(ps, e.ref);
  }
  private stdWidth(text: string, size: number) {
    // Helvetica's average advance; the OCR layer is stretched to the box with Tz anyway
    return [...text].length * size * 0.5;
  }

  private async extendedFor(f: PdfFont, missing: string[]) {
    const prev = this.ext.get(f.id);
    if (prev && missing.every((c) => prev.chars.has(c))) return prev;
    const chars = new Set([...(prev?.chars ?? []), ...missing]);
    const ext = f.program?.kind === "truetype" ? await extendTrueType(f, [...chars]) : await extendCff(f, [...chars]);
    if (!ext) return null;
    const ref = this.embedExtension(f, ext, false);
    const e = { ext, ref, chars };
    this.ext.set(f.id, e);
    return e;
  }
  private async plainFor(family: Family, bold: boolean, italic: boolean, chars: string[]) {
    const key = `${family}:${bold}:${italic}`;
    const prev = this.plain.get(key);
    const all = new Set([...(prev?.ext?.toUni.values() ?? []), ...chars]);
    if (prev && chars.every((c) => prev.ext.gidOf.has(c))) return prev;
    const ext = (await plainFont(family, bold, italic, [...all]))!;
    const ref = this.embedType0(`AllKit-${family}${bold ? "-Bold" : ""}${italic ? "-Italic" : ""}`, ext, { flags: family === "tinos" || family === "caladea" ? 34 : family === "cousine" ? 33 : 32, italicAngle: italic ? -12 : 0, ascent: 905, descent: -212, capHeight: 716, stemV: bold ? 140 : 80 });
    const e = { ext, ref };
    this.plain.set(key, e);
    return e;
  }

  // A Type 0 font (Identity-H, glyph numbers as codes) for a new TrueType program.
  private embedExtension(f: PdfFont, ext: Extension, companionFont: boolean): PDFRef {
    const name = `${tagOf(++this.fontSerial, companionFont)}+${f.baseName.replace(/^[A-Z]{6}\+/, "").replace(/[^A-Za-z0-9-]/g, "")}`;
    // vertical writing: the copy is written down too (Identity-V), its own letters keeping their W2
    let vertical: { w2: (number | number[])[]; dw2: [number, number] } | undefined;
    if (f.vertical) {
      const w2: (number | number[])[] = [];
      for (const [t, g] of ext.gidOf) {
        const e = f.typeable().get(t);
        if (!e) continue;
        const v = f.vMetrics(e.code);
        w2.push(g, [Math.round(-v.w1 * 1000), Math.round(v.vx * 1000), Math.round(v.vy * 1000)]);
      }
      vertical = { w2, dw2: [Math.round(f.dw2[0] * 1000), Math.round(f.dw2[1] * 1000)] };
    }
    return this.embedType0(name, ext, {
      flags: (f.style.serif ? 2 : 0) | (f.style.fixed ? 1 : 0) | (f.style.italic ? 64 : 0) | 32 | (f.style.bold ? 0x40000 : 0),
      italicAngle: f.italicAngle, ascent: f.ascent * 1000, descent: f.descent * 1000, capHeight: f.capHeight * 1000, stemV: f.style.bold ? 140 : 80,
    }, vertical);
  }
  private embedType0(baseFont: string, ext: Extension, d: { flags: number; italicAngle: number; ascent: number; descent: number; capHeight: number; stemV: number }, vertical?: { w2: (number | number[])[]; dw2: [number, number] }): PDFRef {
    const ctx = this.ctx;
    // TrueType (FontFile2), or a CID-keyed CFF (FontFile3 /CIDFontType0C)
    const file = ext.cff ? ctx.flateStream(ext.program, { Subtype: "CIDFontType0C" }) : ctx.flateStream(ext.program, { Length1: ext.program.length });
    const desc = ctx.obj({
      Type: "FontDescriptor", FontName: baseFont, Flags: d.flags, FontBBox: [-500, Math.round(d.descent) - 100, 1500, Math.round(d.ascent) + 100],
      ItalicAngle: d.italicAngle, Ascent: Math.round(d.ascent), Descent: Math.round(d.descent), CapHeight: Math.round(d.capHeight), StemV: d.stemV,
      [ext.cff ? "FontFile3" : "FontFile2"]: ctx.register(file),
    });
    const gids = [...ext.widths.keys()].sort((a, b) => a - b);
    const w: (number | number[])[] = [];
    for (const g of gids) w.push(g, [Math.round(ext.widths.get(g)! * 1000)]);
    const cid = ctx.obj({
      Type: "Font", Subtype: ext.cff ? "CIDFontType0" : "CIDFontType2", BaseFont: baseFont, CIDSystemInfo: ctx.obj({ Registry: PDFString.of("Adobe"), Ordering: PDFString.of("Identity"), Supplement: 0 }),
      FontDescriptor: ctx.register(desc), W: w.flat().length ? ctx.obj(w.map((x) => (Array.isArray(x) ? ctx.obj(x) : PDFNumber.of(x)))) : ctx.obj([]), DW: 0,
      ...(ext.cff ? {} : { CIDToGIDMap: "Identity" }),
      ...(vertical ? { DW2: vertical.dw2, W2: ctx.obj(vertical.w2.map((x) => (Array.isArray(x) ? ctx.obj(x) : PDFNumber.of(x)))) } : {}),
    });
    // a joining form reads as its letter(s), a lam-alef as lam and alef
    const tu = ctx.flateStream(toUnicodeCMap(new Map([...ext.toUni].map(([g, t]) => [g, textOfKey(t)]))));
    return ctx.register(ctx.obj({ Type: "Font", Subtype: "Type0", BaseFont: baseFont, Encoding: vertical ? "Identity-V" : "Identity-H", DescendantFonts: [ctx.register(cid)], ToUnicode: ctx.register(tu) }));
  }

  private async embedImage(img: NewImage): Promise<PDFRef> {
    const e = img.kind === "jpeg" ? await this.doc.embedJpg(img.bytes) : await this.doc.embedPng(img.bytes);
    // pdf-lib writes the image object when the document is saved; make it now
    await (e as unknown as { embed(): Promise<void> }).embed();
    return e.ref;
  }

  private ensureBlank(id: number, order: number[]) {
    while (this.pages.length <= id) {
      // the size of its neighbour in the new order
      const at = order.indexOf(this.pages.length);
      const near = order.slice(0, Math.max(0, at)).reverse().find((x) => x < this.pages.length) ?? 0;
      const ref0 = this.pages[near] ?? this.pages[0];
      const b = this.boxOf(ref0);
      const pagesRef = this.doc.catalog.get(PDFName.of("Pages")) as PDFRef;
      const leaf = PDFPageLeaf.withContextAndParent(this.ctx, pagesRef);
      leaf.set(PDFName.of("MediaBox"), this.ctx.obj([b[0], b[1], b[2], b[3]]));
      leaf.set(PDFName.of("Resources"), this.ctx.obj({}));
      leaf.set(PDFName.of("Contents"), this.ctx.register(this.ctx.flateStream("")));
      const ref = this.ctx.register(leaf);
      this.pages.push(PDFPage.of(leaf, ref, this.doc));
      this.pageRefs.push(ref);
    }
  }

  // ---------- saving ----------
  // The changed objects, written into the document's object table (under their own numbers for
  // pages and forms, new numbers for the rest).
  private stage(st: DocState): PDFRef[] {
    const ctx = this.ctx;
    const roots: PDFRef[] = [];
    const inherited = (node: PDFDict, key: string): PDFObject | undefined => {
      let d: PDFDict | undefined = node;
      for (let i = 0; d && i < 32; i++) {
        const v = d.get(PDFName.of(key));
        if (v) return v;
        const p = look(ctx, d.get(PDFName.of("Parent")));
        d = p instanceof PDFDict ? p : undefined;
      }
      return undefined;
    };
    const touched = new Set<number>();
    for (const [id, ps] of st.pages) {
      const page = this.pages[id];
      const ref = this.pageRefs[id];
      const orig = this.originals.get(ref.objectNumber) ?? (page.node as PDFDict);
      this.originals.set(ref.objectNumber, orig); this.gens.set(ref.objectNumber, ref.generationNumber);
      const node = orig.clone(ctx);
      if (ps.content) node.set(PDFName.of("Contents"), ctx.register(ctx.flateStream(ps.content)));
      if (ps.fonts.length || ps.xobjects.length || ps.gstates.length) node.set(PDFName.of("Resources"), this.resourcesFor(id, ps).clone(ctx));
      else { const r = inherited(orig, "Resources"); if (r && !orig.get(PDFName.of("Resources"))) node.set(PDFName.of("Resources"), r); }
      if (ps.annots.length) {
        const old = arrOf(ctx, orig, "Annots");
        node.set(PDFName.of("Annots"), ctx.obj([...(old?.asArray() ?? []), ...ps.annots]));
      }
      for (const [k, data] of ps.forms) {
        const [num, gen] = k.split(" ").map(Number);
        const fref = PDFRef.of(num, gen);
        const old = this.originalsStream.get(num) ?? (ctx.lookup(fref) as PDFStream);
        this.originalsStream.set(num, old); this.gens.set(num, gen);
        const dict = old.dict.clone(ctx);
        dict.delete(PDFName.of("Filter")); dict.delete(PDFName.of("DecodeParms"));
        const s = ctx.flateStream(data, Object.fromEntries([...dict.entries()].map(([kk, v]) => [kk.decodeText(), v])) as Record<string, never>);
        ctx.assign(fref, s);
        roots.push(fref);
      }
      ctx.assign(ref, node);
      roots.push(ref);
      touched.add(id);
    }
    // structure: order, turns, inserted and removed pages
    const s = st.structure;
    const same = s.order.length === this.pagesOriginalCount() && s.order.every((x, i) => x === i);
    for (const [id, deg] of Object.entries(s.rotate)) {
      const n = +id;
      if (!deg) continue;
      const ref = this.pageRefs[n];
      const cur = ctx.lookup(ref) as PDFDict;
      const orig = this.originals.get(ref.objectNumber) ?? cur;
      this.originals.set(ref.objectNumber, orig); this.gens.set(ref.objectNumber, ref.generationNumber);
      const node = touched.has(n) ? cur : orig.clone(ctx);
      const base = (inherited(orig, "Rotate") as PDFNumber | undefined)?.asNumber?.() ?? 0;
      node.set(PDFName.of("Rotate"), PDFNumber.of((((base + deg) % 360) + 360) % 360));
      ctx.assign(ref, node);
      roots.push(ref);
    }
    if (!same) {
      const pagesRef = this.doc.catalog.get(PDFName.of("Pages")) as PDFRef;
      const pagesDict = (this.originals.get(pagesRef.objectNumber) ?? ctx.lookup(pagesRef)) as PDFDict;
      this.originals.set(pagesRef.objectNumber, pagesDict); this.gens.set(pagesRef.objectNumber, pagesRef.generationNumber);
      const root = pagesDict.clone(ctx);
      root.set(PDFName.of("Kids"), ctx.obj(s.order.map((i) => this.pageRefs[i])));
      root.set(PDFName.of("Count"), PDFNumber.of(s.order.length));
      ctx.assign(pagesRef, root);
      roots.push(pagesRef);
      for (const i of s.order) {
        const ref = this.pageRefs[i];
        const cur = ctx.lookup(ref) as PDFDict;
        const parent = cur.get(PDFName.of("Parent"));
        if (parent instanceof PDFRef && parent.objectNumber === pagesRef.objectNumber) continue;
        const orig = this.originals.get(ref.objectNumber) ?? cur;
        this.originals.set(ref.objectNumber, orig); this.gens.set(ref.objectNumber, ref.generationNumber);
        const node = cur === orig ? orig.clone(ctx) : cur;
        // attributes a page took from the levels between it and the root
        for (const key of ["Resources", "MediaBox", "CropBox", "Rotate"]) if (!node.get(PDFName.of(key))) { const v = inherited(orig, key); if (v) node.set(PDFName.of(key), v); }
        node.set(PDFName.of("Parent"), pagesRef);
        ctx.assign(ref, node);
        roots.push(ref);
      }
    }
    return roots;
  }
  private originals = new Map<number, PDFDict>();
  private originalsStream = new Map<number, PDFStream>();
  private pagesOriginalCount() { return this.doc.getPageCount(); }

  // Restores the object table after a save, so staging can run again on the next state.
  private unstage() {
    for (const [num, d] of this.originals) this.ctx.assign(PDFRef.of(num, this.refGen(num)), d);
    for (const [num, s] of this.originalsStream) this.ctx.assign(PDFRef.of(num, this.refGen(num)), s);
  }
  private gens = new Map<number, number>();
  private refGen(num: number) {
    return this.gens.get(num) ?? 0;
  }

  async save(): Promise<Uint8Array> {
    if (!this.revisions.count) return this.orig.slice();
    return this.write(this.state);
  }

  private async write(state: DocState): Promise<Uint8Array> {
    try {
      const roots = this.stage(state);
      if (this.canIncrement) {
        const list = reachable(this.ctx, roots, this.firstNew, new Set(roots.map((r) => r.objectNumber)));
        return writeIncremental(this.orig, this.ctx, list);
      }
      return await this.doc.save({ updateFieldAppearances: false });
    } finally {
      this.unstage();
    }
  }
}

// ---------- content edits on one page ----------
class Edits {
  private splices = new Map<number, StreamPatch[]>();
  private tail: string[] = [];
  constructor(private ps: PageState, private parsed: Parsed) {}

  private add(stream: number, s: number, e: number, t: string) {
    const l = this.splices.get(stream) ?? [];
    l.push({ s, e, t });
    this.splices.set(stream, l);
  }
  // replace operators first..last (inclusive) with text
  replace(stream: number, first: number, last: number, t: string) {
    const ops = this.parsed.streams[stream].ops;
    this.add(stream, ops[first].start, ops[last].end, t);
  }
  // put text around operators first..last; `paint` replaces the last operator's name
  wrap(stream: number, first: number, last: number, pre: string, post: string, paint?: string) {
    const ops = this.parsed.streams[stream].ops;
    this.add(stream, ops[first].start, ops[first].start, `${pre}\n`);
    if (paint) this.add(stream, ops[last].end - ops[last].op.length, ops[last].end, paint);
    this.add(stream, ops[last].end, ops[last].end, `\n${post}`);
  }
  after(stream: number, op: number, t: string) {
    const o = this.parsed.streams[stream].ops[op];
    this.add(stream, o.end, o.end, `\n${t}`);
  }
  append(t: string) {
    this.tail.push(t);
  }

  // Takes glyphs out of a shown string; the space they took is kept as a TJ adjustment, so
  // nothing after them on the line moves.
  dropGlyphs(runIndex: number, glyphIdx: number[]) {
    const r = this.parsed.runs[runIndex];
    const key = `${r.stream}:${r.op}`;
    const drop = this.drops.get(key) ?? new Map<number, Set<number>>();
    const set = drop.get(r.item) ?? new Set<number>();
    for (const g of glyphIdx) set.add(g);
    drop.set(r.item, set);
    this.drops.set(key, drop);
  }
  private drops = new Map<string, Map<number, Set<number>>>();

  private applyDrops() {
    for (const [key, items] of this.drops) {
      const [stream, opi] = key.split(":").map(Number);
      const s = this.parsed.streams[stream];
      const o = s.ops[opi];
      const runs = this.parsed.runs.filter((r) => r.stream === stream && r.op === opi);
      const strOf = (item: number) => runs.find((r) => r.item === item);
      const els: Tok[] = o.op === "TJ" ? (o.args[0]?.t === "arr" ? o.args[0].v : []) : [o.args[o.args.length - 1]];
      const parts: string[] = [];
      let pendingAdj = 0;
      const flushAdj = () => { if (Math.abs(pendingAdj) > 1e-6) parts.push(fmtNum(pendingAdj)); pendingAdj = 0; };
      els.forEach((el, item) => {
        if (el.t === "num") { pendingAdj += el.v; return; }
        if (el.t !== "str") return;
        const run = strOf(o.op === "TJ" ? item : 0);
        const gone = items.get(o.op === "TJ" ? item : 0);
        if (!run || !gone) { flushAdj(); parts.push(fmtStr(el.v)); return; }
        let bytes: number[] = [];
        let at = 0;
        run.glyphs.forEach((g, gi) => {
          const b = Array.from(el.v.subarray(at, at + g.len));
          at += g.len;
          if (gone.has(gi)) {
            if (bytes.length) { flushAdj(); parts.push(fmtStr(bytes)); bytes = []; }
            const tw = g.len === 1 && g.code === 32 ? run.tw : 0;
            // (vertical writing: the same distance down the column)
            if (run.size) pendingAdj += run.font.vertical ? (-VERT_TJ * g.adv * 1000) / run.size : -((g.w0 * run.size + run.tc + tw) * 1000) / run.size;
          } else bytes.push(...b);
        });
        if (bytes.length) { flushAdj(); parts.push(fmtStr(bytes)); }
      });
      flushAdj();
      let t = `[${parts.join(" ")}] TJ`;
      if (o.op === "'") t = `T* ${t}`;
      else if (o.op === "\"") t = `${fmtNum(o.args[0]?.t === "num" ? o.args[0].v : 0)} Tw ${fmtNum(o.args[1]?.t === "num" ? o.args[1].v : 0)} Tc T* ${t}`;
      this.add(stream, o.start, o.end, t);
    }
    this.drops.clear();
  }

  commit() {
    this.applyDrops();
    for (const [sid, list] of this.splices) {
      const s = this.parsed.streams[sid];
      const data = patchStream(s.data, list);
      if (sid === 0) this.ps.content = data;
      else if (s.ref) this.ps.forms.set(refKey(s.ref), data);
    }
    if (this.tail.length) {
      let base = this.splices.has(0) ? this.ps.content! : this.ps.content ?? this.parsed.streams[0].data;
      if (!this.ps.wrapped) { base = concat(enc.encode("q\n"), base, enc.encode("\nQ")); this.ps.wrapped = true; }
      this.ps.content = concat(base, enc.encode("\n" + this.tail.join("\n") + "\n"));
    } else if (!this.splices.has(0) && !this.ps.content) this.ps.content = null;
  }
}

function concat(...a: Uint8Array[]) {
  const out = new Uint8Array(a.reduce((s, x) => s + x.length, 0));
  let k = 0;
  for (const x of a) { out.set(x, k); k += x.length; }
  return out;
}

const mat = (m: Mat) => m.map(fmtNum).join(" ");

export function colorOp(c: Color, stroke: boolean): string {
  const v = c.c.map(fmtNum).join(" ");
  if (c.space === "g") return `${v} ${stroke ? "G" : "g"}`;
  if (c.space === "rg") return `${v} ${stroke ? "RG" : "rg"}`;
  if (c.space === "k") return `${v} ${stroke ? "K" : "k"}`;
  return `${fmtName(c.cs ?? "DeviceGray")} ${stroke ? "CS" : "cs"} ${v}${c.pattern ? ` ${fmtName(c.pattern)}` : ""} ${stroke ? "SCN" : "scn"}`;
}

function pathOps(d: PathCmd[]) {
  return d.map((c) => (c[0] === "h" ? "h" : `${c.slice(1).map((v) => fmtNum(v as number)).join(" ")} ${c[0]}`)).join(" ");
}

function toUnicodeCMap(map: Map<number, string>): string {
  const hex4 = (n: number) => n.toString(16).padStart(4, "0");
  const u16 = (s: string) => [...s].map((ch) => { const cp = ch.codePointAt(0)!; if (cp < 0x10000) return hex4(cp); const v = cp - 0x10000; return hex4(0xd800 + (v >> 10)) + hex4(0xdc00 + (v & 0x3ff)); }).join("");
  const entries = [...map].sort((a, b) => a[0] - b[0]);
  let body = "";
  for (let i = 0; i < entries.length; i += 100) {
    const chunk = entries.slice(i, i + 100);
    body += `${chunk.length} beginbfchar\n${chunk.map(([g, t]) => `<${hex4(g)}> <${u16(t)}>`).join("\n")}\nendbfchar\n`;
  }
  return `/CIDInit /ProcSet findresource begin\n12 dict begin\nbegincmap\n/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def\n/CMapName /Adobe-Identity-UCS def\n/CMapType 2 def\n1 begincodespacerange\n<0000> <FFFF>\nendcodespacerange\n${body}endcmap\nCMapName currentdict /CMap defineresource pop\nend\nend\n`;
}

function winAnsi(s: string): Uint8Array {
  const out: number[] = [];
  for (const ch of s) { const c = ch.charCodeAt(0); out.push(c < 256 ? c : 63); }
  return Uint8Array.from(out);
}

function fontInfo(f: PdfFont): FontInfo {
  const kind = f.subtype === "Type0" ? `CID ${f.program?.kind === "truetype" ? "TrueType" : f.program?.kind === "cff" ? "CFF" : "font"}` : f.program?.kind === "cff" ? "Type 1 (CFF)" : f.subtype === "Type3" ? "Type 3" : f.subtype;
  return {
    id: f.id, name: f.baseName.replace(/^[A-Z]{6}\+/, ""), family: f.family, kind, embedded: f.embedded, subset: /^[A-Z]{6}\+/.test(f.baseName),
    style: { serif: f.style.serif, fixed: f.style.fixed, italic: f.style.italic, bold: f.style.bold },
    ascent: f.ascent, descent: f.descent, capHeight: f.capHeight, xHeight: f.xHeight, problem: f.problem,
  };
}

export function metricsOf(f: PdfFont): FontMetrics {
  const widths: Record<string, number> = {};
  // (vertical writing: advances down the column)
  for (const [t, e] of f.typeable()) widths[t] = f.vertical ? f.vMetrics(e.code).w1 : e.w;
  if (f.gapFor(" ")) widths[" "] = f.gap;
  const sp = f.spaceCode();
  // ligatures only the program's GSUB makes (written through its extended copy)
  const ligs: Record<string, number> = {};
  const s = f.program?.sfnt;
  if (s && f.program?.kind === "truetype" && !f.problem && !f.vertical) for (const l of f.ligatureKeys()) {
    if (widths[l] !== undefined) continue;
    const g = f.formGid(l);
    if (g > 0) ligs[l] = s.advance(g) / s.unitsPerEm;
  }
  return { id: f.id, widths, standin: {}, spaceW: sp ? sp.w : 0.25, synth: "", twSpace: !f.cid && !!sp, name: f.baseName.replace(/^[A-Z]{6}\+/, ""), ligs, gpos: !!f.positioner() };
}

export { paraChars };
// The joining forms a right-to-left paragraph's fonts drew, learned from the page: per font and
// line, its glyphs left to right (a gap that reads as a space breaks the joining).
function learnForms(p: ParaInt, parsed: Parsed) {
  const byKey = new Map<string, { f: PdfFont; x: number; e: number; size: number; code: number; uni: string }[]>();
  for (const [ri, gi] of p.glyphs) {
    const r = parsed.runs[ri], g = r.glyphs[gi];
    const a = apply(r.m, g.x, 0), b = apply(r.m, g.x + g.adv, 0);
    const size = r.size * Math.hypot(r.m[2], r.m[3]);
    const key = `${r.font.id}:${Math.round(a[1] / Math.max(1, size * 0.5))}`;
    const l = byKey.get(key) ?? [];
    l.push({ f: r.font, x: a[0], e: b[0], size, code: g.code, uni: g.u });
    byKey.set(key, l);
  }
  for (const l of byKey.values()) {
    l.sort((a, b) => a.x - b.x);
    const seq: { code: number; uni: string }[] = [];
    const gaps: number[] = [];
    l.forEach((g, i) => {
      if (i && g.x - l[i - 1].e > g.size * 0.17) { seq.push({ code: -1, uni: " " }); gaps.push((g.x - l[i - 1].e) / g.size); }
      seq.push({ code: g.code, uni: g.uni });
    });
    l[0].f.learnForms(seq);
    // a subset with no space glyph (as Chrome writes them): the gap its words were set with
    if (gaps.length && !l[0].f.gap) l[0].f.gap = gaps.sort((a, b) => a - b)[gaps.length >> 1];
  }
}

export const layoutOf = (p: Para): ParaLayout => ({ align: p.align, width: p.width, lineGap: p.lineGap, indent: p.indent, rest: p.rest });

function pagesOf(op: Op, order: number[]): number[] {
  return "page" in op ? [op.page] : order;
}

export { familyFor };

// A subset-style tag for a font this editor writes: six capitals, unique within the session.
function tagOf(n: number, companionFont: boolean) {
  let t = "";
  for (let i = 0; i < 4; i++) { t = String.fromCharCode(65 + (n % 26)) + t; n = Math.floor(n / 26); }
  return (companionFont ? "AS" : "AX") + t;
}

// Width of text in a standard 14 font, per unit size.
const stdFonts = new Map<string, Promise<import("pdf-lib").PDFFont>>();
async function stdTextWidth(name: keyof typeof StandardFonts, text: string) {
  let f = stdFonts.get(name);
  if (!f) { f = PDFDocument.create().then((d) => d.embedFont(StandardFonts[name])); stdFonts.set(name, f); }
  try { return (await f).widthOfTextAtSize(text, 1); } catch { return text.length * 0.65; }
}
function pdfDate(d = new Date()) {
  const p = (n: number) => String(n).padStart(2, "0");
  return `D:${d.getUTCFullYear()}${p(d.getUTCMonth() + 1)}${p(d.getUTCDate())}${p(d.getUTCHours())}${p(d.getUTCMinutes())}${p(d.getUTCSeconds())}Z`;
}

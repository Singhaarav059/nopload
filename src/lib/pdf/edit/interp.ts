// Runs a page's content streams the way a viewer does, keeping track of the graphics and text
// state, and records every piece of text (each shown string, glyph by glyph), every picture
// and every shape, each with the operator that drew it, so edits can be made at the source.

import { PDFDict, PDFName, PDFRef, PDFStream, PDFArray, type PDFContext, type PDFPage } from "pdf-lib";
import { parseOps, type Op as LxOp, type Tok } from "./lexer";
import { arrOf, dictOf, get, look, nameOf, nums, numOf, streamData, refKey } from "./pdfobj";
import { loadFont, type PdfFont } from "./font";
import type { Color, Mat, Quad, Pt } from "./types";

export type Stream = { id: number; data: Uint8Array; ops: LxOp[]; ref: PDFRef | null; res: PDFDict | undefined; parent: number; doOp: number };

export type Glyph = { u: string; code: number; len: number; x: number; adv: number; w0: number; adj: number };
export type Run = {
  stream: number; op: number; item: number; bt: number; et: number;
  font: PdfFont; fontRes: string; size: number; tc: number; tw: number; tz: number; rise: number; mode: number; tl: number;
  fill: Color; stroke: Color; ctm: Mat; tm: Mat; m: Mat;
  glyphs: Glyph[]; tag: Map<string, Tok> | null; clipped: boolean;
};
export type Img = { stream: number; op: number; ctm: Mat; at: Mat; name: string; kind: "image" | "form"; ref: PDFRef | null; w: number; h: number; inline: boolean };
export type Shape = { stream: number; first: number; paint: number; ctm: Mat; fill: Color | null; stroke: Color | null; lw: number; bbox: [number, number, number, number]; closed: boolean; ops: number };

export type Parsed = { streams: Stream[]; runs: Run[]; images: Img[]; shapes: Shape[]; fonts: Map<string, PdfFont> };

export const I: Mat = [1, 0, 0, 1, 0, 0];
// A vertical run's own frame in text space: x down the column, up to the right.
export const VERT: Mat = [0, -1, 1, 0, 0, 0];
// A TJ number in vertical writing moves the next glyph down by n/1000 em (ty = (w1 - n/1000)·size, w1 < 0).
export const VERT_TJ = -1;
export const mul = (a: Mat, b: Mat): Mat => [
  a[0] * b[0] + a[1] * b[2], a[0] * b[1] + a[1] * b[3],
  a[2] * b[0] + a[3] * b[2], a[2] * b[1] + a[3] * b[3],
  a[4] * b[0] + a[5] * b[2] + b[4], a[4] * b[1] + a[5] * b[3] + b[5],
];
export const apply = (m: Mat, x: number, y: number): Pt => [x * m[0] + y * m[2] + m[4], x * m[1] + y * m[3] + m[5]];
export const inv = (m: Mat): Mat => {
  const d = m[0] * m[3] - m[1] * m[2] || 1e-12;
  return [m[3] / d, -m[1] / d, -m[2] / d, m[0] / d, (m[2] * m[5] - m[3] * m[4]) / d, (m[1] * m[4] - m[0] * m[5]) / d];
};
export const quadOf = (m: Mat, x0: number, y0: number, x1: number, y1: number): Quad => [apply(m, x0, y0), apply(m, x1, y0), apply(m, x1, y1), apply(m, x0, y1)];

type GS = {
  ctm: Mat; fill: Color; stroke: Color; lw: number;
  tc: number; tw: number; tz: number; tl: number; font: PdfFont | null; fontRes: string; size: number; mode: number; rise: number;
  clipped: boolean;
};
const BLACK: Color = { space: "g", c: [0] };

const n = (t: Tok | undefined) => (t && t.t === "num" ? t.v : 0);

export async function interpret(ctx: PDFContext, page: PDFPage, fontCache: Map<string, PdfFont>, forms?: Map<string, Uint8Array>): Promise<Parsed> {
  const out: Parsed = { streams: [], runs: [], images: [], shapes: [], fonts: new Map() };
  const node = page.node;
  const contents = look(ctx, node.get(PDFName.of("Contents")));
  const parts: Uint8Array[] = [];
  if (contents instanceof PDFArray) for (const r of contents.asArray()) parts.push(streamData(look(ctx, r)));
  else if (contents instanceof PDFStream) parts.push(streamData(contents));
  // several streams are one content stream, joined with white space
  const total = parts.reduce((s, p) => s + p.length + 1, 0);
  const data = new Uint8Array(total);
  let k = 0;
  for (const p of parts) { data.set(p, k); k += p.length; data[k++] = 10; }
  const res = node.Resources();
  const fontOf = async (resDict: PDFDict | undefined, name: string): Promise<PdfFont | null> => {
    const fonts = dictOf(ctx, resDict, "Font");
    const raw = fonts?.get(PDFName.of(name));
    const d = look(ctx, raw);
    if (!(d instanceof PDFDict)) return null;
    const key = raw instanceof PDFRef ? refKey(raw) : `inline:${name}:${out.streams.length}`;
    let f = fontCache.get(key);
    if (!f) { f = await loadFont(ctx, raw instanceof PDFRef ? raw : null, d, name); fontCache.set(key, f); }
    out.fonts.set(f.id, f);
    return f;
  };

  const run = async (data: Uint8Array, resDict: PDFDict | undefined, base: GS, ref: PDFRef | null, parent: number, doOp: number, depth: number) => {
    const sid = out.streams.length;
    const ops = parseOps(data);
    out.streams.push({ id: sid, data, ops, ref, res: resDict, parent, doOp });
    let gs: GS = { ...base };
    const stack: GS[] = [];
    let tm: Mat = I, tlm: Mat = I;
    let bt = -1;
    const runsInBt: Run[] = [];
    let path: { first: number; pts: Pt[]; closed: boolean; ops: number } | null = null;
    const tags: (Map<string, Tok> | null)[] = [];
    let pendingClip = false;

    const show = (op: number, item: number, str: Uint8Array, adjBefore: number) => {
      const f = gs.font;
      if (!f) return;
      const th = gs.tz;
      const glyphs: Glyph[] = [];
      let x = 0;
      let adj = adjBefore;
      for (const d of f.decode(str)) {
        const wordSpace = d.len === 1 && d.code === 32 ? gs.tw : 0;
        // vertical writing (WMode 1): glyphs go down the column by their W2 advance, no Tz
        const adv = f.vertical ? f.vMetrics(d.code).w1 * gs.size + gs.tc + wordSpace : (d.w * gs.size + gs.tc + wordSpace) * th;
        glyphs.push({ u: d.uni, code: d.code, len: d.len, x, adv, w0: f.vertical ? f.vMetrics(d.code).w1 : d.w, adj });
        x += adv;
        adj = 0;
      }
      // a column is read as a line whose x axis runs down the page (text space -y) and whose up
      // is text space +x: the next column (to the left) is the next line
      const m = f.vertical ? mul(VERT, mul(tm, gs.ctm)) : mul(tm, gs.ctm);
      const r: Run = {
        stream: sid, op, item, bt, et: -1, font: f, fontRes: gs.fontRes, size: gs.size, tc: gs.tc, tw: gs.tw, tz: gs.tz, rise: gs.rise, mode: gs.mode, tl: gs.tl,
        fill: gs.fill, stroke: gs.stroke, ctm: gs.ctm, tm, m, glyphs, tag: tags.findLast((t) => t) ?? null, clipped: gs.clipped,
      };
      out.runs.push(r);
      runsInBt.push(r);
      tm = f.vertical ? mul([1, 0, 0, 1, 0, -x], tm) : mul([1, 0, 0, 1, x, 0], tm);
    };

    for (let i = 0; i < ops.length; i++) {
      const { op, args } = ops[i];
      switch (op) {
        case "q": stack.push(gs); gs = { ...gs }; break;
        case "Q": gs = stack.pop() ?? gs; break;
        case "cm": if (args.length >= 6) gs.ctm = mul(args.slice(0, 6).map(n) as Mat, gs.ctm); break;
        case "w": gs.lw = n(args[0]); break;
        case "gs": {
          const eg = dictOf(ctx, dictOf(ctx, resDict, "ExtGState"), args[0]?.t === "name" ? args[0].v : "");
          if (eg) { const lw = get(ctx, eg, "LW"); if (lw) gs.lw = numOf(ctx, eg, "LW", gs.lw); }
          break;
        }
        case "g": gs.fill = { space: "g", c: [n(args[0])] }; break;
        case "G": gs.stroke = { space: "g", c: [n(args[0])] }; break;
        case "rg": gs.fill = { space: "rg", c: args.slice(0, 3).map(n) }; break;
        case "RG": gs.stroke = { space: "rg", c: args.slice(0, 3).map(n) }; break;
        case "k": gs.fill = { space: "k", c: args.slice(0, 4).map(n) }; break;
        case "K": gs.stroke = { space: "k", c: args.slice(0, 4).map(n) }; break;
        case "cs": case "CS": {
          const name = args[0]?.t === "name" ? args[0].v : "DeviceGray";
          const c: Color = name === "DeviceRGB" ? { space: "rg", c: [0, 0, 0] } : name === "DeviceCMYK" ? { space: "k", c: [0, 0, 0, 1] } : name === "DeviceGray" ? { space: "g", c: [0] } : { space: "cs", cs: name, c: [0] };
          if (op === "cs") gs.fill = c; else gs.stroke = c;
          break;
        }
        case "sc": case "scn": case "SC": case "SCN": {
          const cur = op === "sc" || op === "scn" ? gs.fill : gs.stroke;
          const c: Color = { ...cur, c: args.filter((a) => a.t === "num").map(n) };
          const last = args[args.length - 1];
          if (last?.t === "name") c.pattern = last.v;
          if (op === "sc" || op === "scn") gs.fill = c; else gs.stroke = c;
          break;
        }
        case "BT": bt = i; tm = I; tlm = I; runsInBt.length = 0; break;
        case "ET": for (const r of runsInBt) r.et = i; runsInBt.length = 0; bt = -1; break;
        case "Tc": gs.tc = n(args[0]); break;
        case "Tw": gs.tw = n(args[0]); break;
        case "Tz": gs.tz = n(args[0]) / 100; break;
        case "TL": gs.tl = n(args[0]); break;
        case "Tr": gs.mode = n(args[0]); break;
        case "Ts": gs.rise = n(args[0]); break;
        case "Tf": {
          const name = args[0]?.t === "name" ? args[0].v : "";
          gs.font = await fontOf(resDict, name);
          gs.fontRes = name;
          gs.size = n(args[1]);
          break;
        }
        case "Td": tlm = mul([1, 0, 0, 1, n(args[0]), n(args[1])], tlm); tm = tlm; break;
        case "TD": gs.tl = -n(args[1]); tlm = mul([1, 0, 0, 1, n(args[0]), n(args[1])], tlm); tm = tlm; break;
        case "Tm": tlm = tm = args.slice(0, 6).map(n) as Mat; break;
        case "T*": tlm = mul([1, 0, 0, 1, 0, -gs.tl], tlm); tm = tlm; break;
        case "Tj": if (args[0]?.t === "str") show(i, 0, args[0].v, 0); break;
        case "'": tlm = mul([1, 0, 0, 1, 0, -gs.tl], tlm); tm = tlm; if (args[0]?.t === "str") show(i, 0, args[0].v, 0); break;
        case "\"": gs.tw = n(args[0]); gs.tc = n(args[1]); tlm = mul([1, 0, 0, 1, 0, -gs.tl], tlm); tm = tlm; if (args[2]?.t === "str") show(i, 0, args[2].v, 0); break;
        case "TJ": {
          const arr = args[0]?.t === "arr" ? args[0].v : [];
          let adj = 0, item = 0;
          for (const el of arr) {
            if (el.t === "num") {
              adj += el.v;
              tm = gs.font?.vertical ? mul([1, 0, 0, 1, 0, (VERT_TJ * el.v / 1000) * gs.size], tm) : mul([1, 0, 0, 1, (-el.v / 1000) * gs.size * gs.tz, 0], tm);
            } else if (el.t === "str") { show(i, item, el.v, adj); adj = 0; }
            item++;
          }
          break;
        }
        // paths
        case "m": case "re": {
          if (!path) path = { first: i, pts: [], closed: false, ops: 0 };
          path.ops++;
          if (op === "re") {
            const [x, y, w, h] = args.map(n);
            path.pts.push(apply(gs.ctm, x, y), apply(gs.ctm, x + w, y), apply(gs.ctm, x + w, y + h), apply(gs.ctm, x, y + h));
            path.closed = true;
          } else path.pts.push(apply(gs.ctm, n(args[0]), n(args[1])));
          break;
        }
        case "l": case "c": case "v": case "y": {
          if (!path) path = { first: i, pts: [], closed: false, ops: 0 };
          path.ops++;
          for (let a = 0; a + 1 < args.length; a += 2) path.pts.push(apply(gs.ctm, n(args[a]), n(args[a + 1])));
          break;
        }
        case "h": if (path) path.closed = true; break;
        case "W": case "W*": pendingClip = true; break;
        case "S": case "s": case "f": case "F": case "f*": case "B": case "B*": case "b": case "b*": case "n": {
          if (path && op !== "n" && !pendingClip && path.pts.length) {
            const xs = path.pts.map((p) => p[0]), ys = path.pts.map((p) => p[1]);
            const fills = op !== "S" && op !== "s", strokes = /^[SsBb]/.test(op);
            out.shapes.push({
              stream: sid, first: path.first, paint: i, ctm: gs.ctm, fill: fills ? gs.fill : null, stroke: strokes ? gs.stroke : null, lw: gs.lw,
              bbox: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)], closed: path.closed || op === "s" || op === "b" || op === "b*", ops: path.ops,
            });
          }
          if (pendingClip) gs.clipped = true;
          pendingClip = false;
          path = null;
          break;
        }
        case "Do": {
          const name = args[0]?.t === "name" ? args[0].v : "";
          const xo = dictOf(ctx, resDict, "XObject");
          const raw = xo?.get(PDFName.of(name));
          const s = look(ctx, raw);
          if (!(s instanceof PDFStream)) break;
          const sub = nameOf(ctx, s, "Subtype");
          if (sub === "Image") {
            out.images.push({ stream: sid, op: i, ctm: gs.ctm, at: gs.ctm, name, kind: "image", ref: raw instanceof PDFRef ? raw : null, w: numOf(ctx, s, "Width"), h: numOf(ctx, s, "Height"), inline: false });
          } else if (sub === "Form" && depth < 8) {
            const fm = nums(ctx, arrOf(ctx, s, "Matrix"));
            const ctm2 = mul((fm.length === 6 ? fm : I) as Mat, gs.ctm);
            const bb = nums(ctx, arrOf(ctx, s, "BBox"));
            out.images.push({ stream: sid, op: i, ctm: bb.length === 4 ? mul([bb[2] - bb[0], 0, 0, bb[3] - bb[1], bb[0], bb[1]], ctm2) : ctm2, at: gs.ctm, name, kind: "form", ref: raw instanceof PDFRef ? raw : null, w: 0, h: 0, inline: false });
            const fres = dictOf(ctx, s, "Resources") ?? resDict;
            const own = raw instanceof PDFRef ? forms?.get(refKey(raw)) : undefined;
            await run(own ?? streamData(s), fres, { ...gs, ctm: ctm2 }, raw instanceof PDFRef ? raw : null, sid, i, depth + 1);
          }
          break;
        }
        case "BI": {
          const d = args[0]?.t === "dict" ? args[0].v : new Map();
          const w = d.get("W") ?? d.get("Width"), h = d.get("H") ?? d.get("Height");
          out.images.push({ stream: sid, op: i, ctm: gs.ctm, at: gs.ctm, name: "", kind: "image", ref: null, w: n(w), h: n(h), inline: true });
          break;
        }
        case "BMC": tags.push(null); break;
        case "BDC": tags.push(args[1]?.t === "dict" && args[1].v.has("AllKit") ? args[1].v : null); break;
        case "EMC": tags.pop(); break;
      }
    }
    for (const r of runsInBt) r.et = ops.length; // unterminated BT
  };
  const g0: GS = { ctm: I, fill: BLACK, stroke: BLACK, lw: 1, tc: 0, tw: 0, tz: 1, tl: 0, font: null, fontRes: "", size: 0, mode: 0, rise: 0, clipped: false };
  await run(data, res, g0, null, -1, -1, 0);
  return out;
}

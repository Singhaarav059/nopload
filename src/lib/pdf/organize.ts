import {
  PDFDocument, PDFPage, PDFPageLeaf, rgb, PDFDict, PDFStream, PDFRawStream, PDFRef, PDFNull, degrees, PDFName, PDFArray, PDFHexString, PDFNumber, PDFString,
  decodePDFRawStream, type PDFContext, type PDFObject,
} from "pdf-lib";
import { baseName, bytesOf, parseRanges, pdfBlob, type Output, type Progress } from "./common";
import { PdfError } from "./errors";
import { openForEdit, shownRotation } from "./open";
import { prepareQpdf, runQpdf } from "./qpdf";
import { defaultPartNames, fileNames, namedSplitMode, rangeLabel, readSignatures, qrSmartPlan, reviewPartNames, reviewedSmartPlan, smartPartNames, smartSplit, uniquePartNames } from "./split-plan";
import type { Family } from "./fonts";
import type { FaceSample } from "./stamplayout";

// Opens a file as readers do (see open.ts). Throws a PdfError: encrypted
// only when it needs an open password, damaged, not_pdf or no_pages.
export async function loadPdf(file: Blob, name = "file.pdf") {
  return (await openForEdit(await bytesOf(file), name)).doc;
}

// The same, with a note for the outputs when the file's owner-password
// restrictions were left behind.
async function loadNoting(file: File) {
  const { doc, decrypted } = await openForEdit(await bytesOf(file), file.name);
  return { doc, note: (outputs: Output[]) => noted(outputs, decrypted) };
}
const noted = (outputs: Output[], decrypted: boolean) =>
  decrypted && outputs[0] ? [{ ...outputs[0], unrestricted: true }, ...outputs.slice(1)] : outputs;

// The same as PdfError("encrypted"), for callers that throw it by name.
export class EncryptedError extends PdfError {
  constructor(fileName: string) {
    super("encrypted", fileName);
  }
}

async function save(doc: PDFDocument) {
  return pdfBlob(await doc.save({ useObjectStreams: true, addDefaultPage: false }));
}

const N = (n: string) => PDFName.of(n);

// The pages each annotation sits on (one, unless a file shares them) and the
// form fields, per source document. A field's name is optional, so its keys
// can't tell a bare { Kids } parent from any other dict: a field is whatever
// sits above a widget or in the form's field tree. Sources are only read
// while pages are copied from them.
const sources = new WeakMap<PDFDocument, { annotPage: Map<PDFRef, PDFRef[]>; fields: Set<PDFDict> }>();
function indexSource(src: PDFDocument) {
  let index = sources.get(src);
  if (index) return index;
  const annotPage = new Map<PDFRef, PDFRef[]>();
  const fields = new Set<PDFDict>();
  const dict = (obj: PDFObject | undefined) => {
    const found = obj && src.context.lookup(obj);
    return found instanceof PDFDict ? found : undefined;
  };
  for (const page of src.getPages()) {
    for (const a of page.node.lookupMaybe(N("Annots"), PDFArray)?.asArray() ?? []) {
      if (!(a instanceof PDFRef)) continue;
      annotPage.set(a, [...(annotPage.get(a) ?? []), page.ref]);
      const widget = dict(a);
      if (widget?.get(N("Subtype")) !== N("Widget")) continue;
      const chain = new Set<PDFDict>();
      for (let f = dict(widget.get(N("Parent"))); f && !chain.has(f); f = dict(f.get(N("Parent")))) chain.add(f);
      chain.forEach((f) => fields.add(f));
    }
  }
  const tree = [...(src.catalog.lookupMaybe(N("AcroForm"), PDFDict)?.lookupMaybe(N("Fields"), PDFArray)?.asArray() ?? [])];
  while (tree.length) {
    const f = dict(tree.pop());
    if (!f || fields.has(f)) continue;
    fields.add(f);
    tree.push(...(f.lookupMaybe(N("Kids"), PDFArray)?.asArray() ?? []));
  }
  index = { annotPage, fields };
  sources.set(src, index);
  return index;
}

// Copies pages into another document without following links to other pages.
// pdf-lib's copyPages copies everything a page refers to, and a link refers to
// the page it points at, so a one-page extract of a linked book carried every
// page of the book as hidden content. Here a reference to a page in `keep`
// points at that page's copy; one to any other page is cut, and so are links
// to it, annotations that sit on it and form fields that only live there.
// Shared fonts and images are copied once per copier.
//
// `keep` lists every source page index the caller will take; the returned
// function takes one page (again for a duplicate, which gets annotations of
// its own) for the caller to add.
export function pageCopier(src: PDFDocument, dest: PDFDocument, keep: Iterable<number>) {
  const ctx = dest.context;
  const pages = src.getPages();
  const allPages = new Set(pages.map((p) => p.ref));
  const copies = new Map<PDFRef, PDFRef>();
  for (const i of keep) if (!copies.has(pages[i].ref)) copies.set(pages[i].ref, ctx.nextRef());
  const placed = new Set<PDFRef>();
  const { annotPage, fields } = indexSource(src);
  const done = new Map<PDFRef, PDFObject>();
  // While a duplicate is copied: its page and the annotations on it, which
  // get copies of their own instead of the first copy's.
  let own: { page: PDFRef; refs: Map<PDFRef, PDFObject> } | undefined;

  const isPage = (ref: PDFRef, obj: PDFObject | undefined) => {
    if (allPages.has(ref)) return true;
    const type = obj instanceof PDFDict ? obj.get(N("Type")) : undefined;
    return type === N("Page") || type === N("Pages") || type === N("Catalog");
  };
  const outside = (ref: PDFRef) => !!annotPage.get(ref)?.every((page) => !copies.has(page));
  const isField = (obj: PDFObject | undefined) =>
    obj instanceof PDFDict && (fields.has(obj) || obj.has(N("T")) || obj.has(N("FT")) || obj.has(N("Parent")));
  // A field is kept while one of its widgets sits on a kept page.
  const fieldKept = (obj: PDFObject | undefined, seen = new Set<PDFObject>()): boolean => {
    if (!(obj instanceof PDFRef)) return obj instanceof PDFDict;
    if (seen.has(obj)) return false;
    seen.add(obj);
    if (annotPage.has(obj)) return !outside(obj);
    const kids = src.context.lookupMaybe(obj, PDFDict)?.lookupMaybe(N("Kids"), PDFArray);
    return !!kids?.asArray().some((k) => fieldKept(k, seen));
  };
  // Resolve each file's own named local destinations before copying. A name
  // is private to its source document; two input files can use the same name.
  const destOf = destinations(src);
  const namedLinkDest = (raw: PDFObject | undefined): PDFArray | undefined => {
    try {
      const value = raw && src.context.lookup(raw);
      if (!(value instanceof PDFName || value instanceof PDFString || value instanceof PDFHexString)) return undefined;
      const dest = destOf(value);
      const target = dest?.get(0);
      return target instanceof PDFRef && allPages.has(target) ? dest : undefined;
    } catch {
      // Malformed destination dictionaries or trees are unresolved names,
      // not a reason to lose otherwise readable pages and annotations.
      return undefined;
    }
  };
  // The page a link jumps to, by an explicit array or a local named destination.
  const linkTarget = (annot: PDFDict) => {
    const action = annot.lookupMaybe(N("A"), PDFDict);
    const dest = annot.get(N("Dest")) ?? (action?.get(N("S")) === N("GoTo") ? action.get(N("D")) : undefined);
    const first = dest && src.context.lookup(dest);
    return first instanceof PDFArray ? first.get(0) : namedLinkDest(dest)?.get(0);
  };

  // Direct objects are copied each time they're reached; indirect ones once.
  // A form, tiling pattern or Type 3 font brings only the resources it uses
  // (drawnResources), as a page does.
  const copy = (obj: PDFObject): PDFObject => {
    if (obj instanceof PDFRef) return copyRef(obj);
    if (obj instanceof PDFStream) {
      const out = obj.clone(ctx);
      const used = drawnResources(src, obj);
      for (const [k, v] of obj.dict.entries()) out.dict.set(k, copy(used && k === N("Resources") ? used : v));
      return out;
    }
    if (obj instanceof PDFDict) {
      const out = obj.clone(ctx);
      // A field's kids are cut to those still kept. A parent with no name
      // and no place in the form is known by its kids.
      const kids = src.context.lookup(obj.get(N("Kids")));
      const field = kids instanceof PDFArray && (isField(obj) || kids.asArray().some((k) => isField(src.context.lookup(k))));
      const used = drawnResources(src, obj);
      for (const [k, v] of obj.entries()) {
        out.set(k, field && k === N("Kids") ? ctx.obj(kids.asArray().filter((kid) => fieldKept(kid)).map(copy)) : copy(used && k === N("Resources") ? used : v));
      }
      if (obj.get(N("Subtype")) === N("Link")) {
        // The output has a new document catalogue. Replace a resolved local
        // name with an explicit destination; copy() remaps the source page ref.
        // Unresolved names and non-local actions keep their original form.
        const raw = obj.get(N("Dest"));
        if (raw) {
          const dest = namedLinkDest(raw);
          if (dest && copies.has(dest.get(0) as PDFRef)) out.set(N("Dest"), copy(dest));
        } else {
          const action = obj.lookupMaybe(N("A"), PDFDict);
          if (action?.get(N("S")) === N("GoTo")) {
            const dest = namedLinkDest(action.get(N("D")));
            const copiedAction = ctx.lookup(out.get(N("A")));
            if (dest && copies.has(dest.get(0) as PDFRef) && copiedAction instanceof PDFDict) {
              // A copied indirect action may also be used by earlier links
              // (or by another annotation). Resolve only this link's own copy.
              const ownAction = copiedAction.clone(ctx);
              ownAction.set(N("D"), copy(dest));
              out.set(N("A"), out.get(N("A")) instanceof PDFRef ? ctx.register(ownAction) : ownAction);
            }
          }
        }
      }
      return out;
    }
    if (obj instanceof PDFArray) {
      const out = obj.clone(ctx);
      for (let i = 0; i < obj.size(); i++) out.set(i, copy(obj.get(i)));
      return out;
    }
    return obj.clone(ctx);
  };
  const copyRef = (ref: PDFRef): PDFObject => {
    const cache = own && (ref === own.page || annotPage.get(ref)?.includes(own.page)) ? own.refs : done;
    const seen = cache.get(ref);
    if (seen) return seen;
    const target = src.context.lookup(ref);
    if (isPage(ref, target)) return copies.get(ref) ?? PDFNull;
    if (target === undefined || outside(ref)) return PDFNull;
    const out = ctx.nextRef();
    cache.set(ref, out);
    ctx.assign(out, copy(target));
    return out;
  };

  const take = (index: number): PDFPage => {
    const original = pages[index];
    const leaf = original.node.clone(src.context) as PDFPageLeaf;
    // Inherited size, resources and rotation move onto the page itself.
    for (const key of PDFPageLeaf.InheritableEntries) {
      const value = original.node.getInheritableAttribute(N(key));
      if (!leaf.get(N(key)) && value) leaf.set(N(key), value);
    }
    leaf.delete(N("Parent"));
    const resources = ownResources(src, leaf, original.node);
    if (resources) leaf.set(N("Resources"), resources);
    const annots = leaf.lookupMaybe(N("Annots"), PDFArray);
    if (annots) {
      leaf.set(N("Annots"), src.context.obj(annots.asArray().filter((ref) => {
        const a = src.context.lookup(ref);
        if (!(a instanceof PDFDict) || a.get(N("Subtype")) !== N("Link")) return true;
        const target = linkTarget(a);
        return !(target instanceof PDFRef && isPage(target, src.context.lookup(target)) && !copies.has(target));
      })));
    }
    const first = copies.get(original.ref)!;
    const ref = placed.has(first) ? ctx.nextRef() : first;
    placed.add(first);
    own = ref === first ? undefined : { page: original.ref, refs: new Map([[original.ref, ref]]) };
    const node = copy(leaf) as PDFPageLeaf;
    own = undefined;
    ctx.assign(ref, node);
    return PDFPage.of(node, ref, dest);
  };
  // Any other object, by the same rules (a link to a page left out is cut),
  // and the copy an object already has.
  return Object.assign(take, { object: copy, copied: (ref: PDFRef) => done.get(ref) });
}

// The resources a page draws with. Pages often share one /Resources
// dictionary that names every page's images and fonts; copied as it is, a
// one-page part would carry them all. A page uses a resource only by naming
// it in its content, so the names its content mentions (anywhere: an
// over-count only keeps a little more) are the ones kept, with those of what
// it draws that borrows the page's resources (usedNames). An annotation's
// appearance without resources of its own draws with the page's too (7.8.3):
// what it names is kept as well. Nothing is cut when some content can't be
// decoded.
const NAMED = ["XObject", "Font", "ExtGState", "Pattern", "Shading", "ColorSpace", "Properties"];
function ownResources(src: PDFDocument, leaf: PDFPageLeaf, page: PDFPageLeaf): PDFDict | undefined {
  const ctx = src.context;
  const resources = ctx.lookup(leaf.get(N("Resources")));
  if (!(resources instanceof PDFDict)) return undefined;
  if (!usedOf.has(page)) {
    const contents = ctx.lookup(page.get(N("Contents")));
    const streams: (PDFObject | undefined)[] = contents instanceof PDFArray ? contents.asArray().map((c) => ctx.lookup(c)) : contents ? [contents] : [];
    for (const a of page.lookupMaybe(N("Annots"), PDFArray)?.asArray() ?? []) {
      const annot = ctx.lookup(a);
      const ap = annot instanceof PDFDict ? annot.lookupMaybe(N("AP"), PDFDict) : undefined;
      for (const look of ["N", "R", "D"]) {
        const x = ap && ctx.lookup(ap.get(N(look)));
        // One appearance, or one per state (a checkbox's on and off).
        for (const v of x instanceof PDFDict ? x.values() : x ? [x] : []) {
          const form = ctx.lookup(v);
          if (form instanceof PDFStream && !form.dict.has(N("Resources"))) streams.push(form);
        }
      }
    }
    usedOf.set(page, usedNames(ctx, resources, streams) ?? null);
  }
  const used = usedOf.get(page);
  return used ? keepOnly(ctx, resources, used) : undefined;
}

// Split by size copies each page twice: once to weigh it, once into its part.
const usedOf = new WeakMap<PDFPageLeaf, Set<string> | null>();

// The resources of a form, tiling pattern or Type 3 font that has its own,
// cut to those its content (a Type 3 font's: its glyphs) uses, as a page's
// are. A form's resources are often one dictionary shared by every form in
// the file, naming every image; copied as they are, each part would carry
// them all. Undefined to copy them as they are: the object has none, or some
// of its content can't be decoded. Worked out once per object.
function drawnResources(src: PDFDocument, obj: PDFStream | PDFDict): PDFDict | undefined {
  const dict = obj instanceof PDFStream ? obj.dict : obj;
  if (!dict.has(N("Resources"))) return undefined;
  const known = resourcesOf.get(obj);
  if (known !== undefined) return known ?? undefined;
  const ctx = src.context;
  const resources = ctx.lookup(dict.get(N("Resources")));
  let streams: (PDFObject | undefined)[] | undefined;
  if (obj instanceof PDFStream) {
    if (dict.get(N("Subtype")) === N("Form") || isTiling(ctx, obj)) streams = [obj];
  } else if (dict.get(N("Subtype")) === N("Type3")) {
    const procs = ctx.lookup(dict.get(N("CharProcs")));
    streams = procs instanceof PDFDict ? procs.values().map((p) => ctx.lookup(p)) : undefined;
  }
  const used = resources instanceof PDFDict && streams ? usedNames(ctx, resources, streams) : undefined;
  const out = used && resources instanceof PDFDict ? keepOnly(ctx, resources, used) : undefined;
  resourcesOf.set(obj, out ?? null);
  return out;
}
const resourcesOf = new WeakMap<PDFObject, PDFDict | null>();

const isTiling = (ctx: PDFContext, s: PDFStream) => {
  const type = ctx.lookup(s.dict.get(N("PatternType")));
  return type instanceof PDFNumber && type.asNumber() === 1;
};

// The names `streams` use from `resources`: those they mention, and those
// mentioned by what they draw that has no resources of its own and so
// borrows these: a form, a Type 3 font's glyphs, a tiling pattern or a soft
// mask's group (ISO 32000-1, 8.10.1, 9.6.5, 8.7.3.3, 11.6.5.2), however
// deep. Undefined when one of them can't be decoded.
function usedNames(ctx: PDFContext, resources: PDFDict, streams: (PDFObject | undefined)[]): Set<string> | undefined {
  const lent = borrowers(ctx, resources);
  const used = new Set<string>();
  const read = new Set<PDFObject>();
  const queue = [...streams];
  while (queue.length) {
    const s = queue.pop();
    if (s && read.has(s)) continue;
    const names = s instanceof PDFStream ? streamNames(s) : undefined;
    if (!s || !names) return undefined;
    read.add(s);
    for (const n of names) {
      if (used.has(n)) continue;
      used.add(n);
      queue.push(...(lent.get(n) ?? []));
    }
  }
  return used;
}

// What the entries of `resources` draw with these same resources, by name.
function borrowers(ctx: PDFContext, resources: PDFDict) {
  const lent = new Map<string, (PDFObject | undefined)[]>();
  const lend = (key: PDFName, x: PDFObject | undefined) => lent.set(key.decodeText(), [...(lent.get(key.decodeText()) ?? []), x]);
  const entries = (category: string) => {
    const sub = ctx.lookup(resources.get(N(category)));
    return sub instanceof PDFDict ? sub.entries() : [];
  };
  const borrows = (x: PDFObject | undefined): x is PDFStream => x instanceof PDFStream && !x.dict.has(N("Resources"));
  for (const [key, value] of entries("XObject")) {
    const x = ctx.lookup(value);
    if (borrows(x) && x.dict.get(N("Subtype")) === N("Form")) lend(key, x);
  }
  for (const [key, value] of entries("Pattern")) {
    const x = ctx.lookup(value);
    if (borrows(x) && isTiling(ctx, x)) lend(key, x);
  }
  for (const [key, value] of entries("Font")) {
    const font = ctx.lookup(value);
    if (!(font instanceof PDFDict) || font.get(N("Subtype")) !== N("Type3") || font.has(N("Resources"))) continue;
    const procs = ctx.lookup(font.get(N("CharProcs")));
    for (const p of procs instanceof PDFDict ? procs.values() : []) lend(key, ctx.lookup(p));
  }
  for (const [key, value] of entries("ExtGState")) {
    const gs = ctx.lookup(value);
    const mask = gs instanceof PDFDict ? ctx.lookup(gs.get(N("SMask"))) : undefined;
    const group = mask instanceof PDFDict ? ctx.lookup(mask.get(N("G"))) : undefined;
    if (borrows(group)) lend(key, group);
  }
  return lent;
}

// `resources` naming only the resources in `used`; other entries (/ProcSet) stay.
function keepOnly(ctx: PDFContext, resources: PDFDict, used: Set<string>) {
  const out = resources.clone(ctx);
  for (const category of NAMED) {
    const sub = ctx.lookup(resources.get(N(category)));
    if (!(sub instanceof PDFDict)) continue;
    const kept = ctx.obj({}) as PDFDict;
    for (const [key, value] of sub.entries()) if (used.has(key.decodeText())) kept.set(key, value);
    out.set(N(category), kept);
  }
  return out;
}

// Every name in one content stream; undefined when it can't be decoded.
function streamNames(s: PDFStream): Set<string> | undefined {
  let data: Uint8Array;
  try {
    data = s instanceof PDFRawStream ? decodePDFRawStream(s).decode() : s.getContents();
  } catch {
    return undefined;
  }
  const names = new Set<string>();
  const text = new TextDecoder("latin1").decode(data);
  for (const m of text.matchAll(/\/([^\s/()<>[\]{}%]*)/g)) names.add(m[1].replace(/#([0-9a-fA-F]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16))));
  return names;
}

// ranges: one page list per file, in order ("1-3, 5"; empty or missing = every page);
// separator: a blank page between files, the size of the page before it.
// `turns`: degrees each file is turned clockwise (on top of how its pages already show).
// `contents`: a linked contents page first, from the file names or the files' bookmarks too.
export async function merge(files: File[], opts: { bookmarks?: boolean; duplex?: boolean; ranges?: string[]; firstPages?: boolean; separator?: boolean; turns?: number[]; contents?: "names" | "bookmarks"; contentsTitle?: string }, progress?: Progress): Promise<Output[]> {
  const out = await PDFDocument.create();
  const sources: Source[] = [];
  let decrypted = false;
  for (let i = 0; i < files.length; i++) {
    const opened = await openForEdit(await bytesOf(files[i]), files[i].name);
    const src = opened.doc;
    decrypted ||= opened.decrypted;
    const start = out.getPageCount();
    const typed = opts.firstPages ? "1" : opts.ranges?.[i]?.trim();
    const keep = typed && typed.toLowerCase() !== "all" ? parseRanges(typed, src.getPageCount()).flat() : src.getPageIndices();
    if (!keep.length) throw new PdfError("bad_ranges", `${files[i].name}: ${typed}`);
    const take = pageCopier(src, out, keep);
    const at = new Map<number, number>();
    const turn = ((Math.round((opts.turns?.[i] || 0) / 90) * 90) % 360 + 360) % 360;
    keep.forEach((p, k) => {
      if (!at.has(p)) at.set(p, start + k);
      const page = take(p);
      if (turn) page.setRotation(degrees((shownRotation(page) + turn) % 360));
      out.addPage(page);
    });
    const blank = () => {
      const last = out.getPage(out.getPageCount() - 1);
      const media = last.getMediaBox(), crop = last.getCropBox();
      const filler = out.addPage([media.width, media.height]);
      // Match the sheet and the visible viewport, including a selected turn.
      filler.setMediaBox(media.x, media.y, media.width, media.height);
      filler.setCropBox(crop.x, crop.y, crop.width, crop.height);
      filler.setRotation(degrees(shownRotation(last)));
    };
    // A blank back for an odd-length file, the size of its last page.
    if (opts.duplex && i < files.length - 1 && keep.length % 2) blank();
    if (opts.separator && i < files.length - 1) blank();
    sources.push({ doc: src, take, title: baseName(files[i].name), first: start, pageAt: (p) => at.get(p) });
    progress?.(i + 1, files.length);
  }
  if (opts.contents) await addContents(out, sources, files[0], opts.contents, opts.contentsTitle || "Contents");
  carryOver(out, sources, !!opts.bookmarks);
  return noted([{ name: `${baseName(files[0].name)}-merged.pdf`, blob: await save(out) }], decrypted);
}

// ── A contents page for Merge: one line per file (or per bookmark of each
// file) with its page number, each a link. Set in the first file's own body
// face where it has text (its nearest bundled family), black on white.
export type ContentsEntry = { title: string; page: number; depth: number };

// Lines on each page of the contents: the first has a title above them.
export function contentsRows(count: number, height: number, size: number): { pages: number; perPage: number; first: number } {
  const margin = 56, row = size * 1.9;
  const perPage = Math.max(1, Math.floor((height - margin * 2) / row));
  const first = Math.max(1, perPage - 3);
  return { pages: count <= first ? 1 : 1 + Math.ceil((count - first) / perPage), perPage, first };
}

// The body face of a file's first pages (fonts weighted by the characters set in them), or null with no text.
async function bodyFaceOf(file: File) {
  try {
    const [{ docFor }, { pageText }, { bodyFace }] = await Promise.all([import("./thumbs"), import("./text"), import("./stamplayout")]);
    const doc = await docFor(file);
    const samples: FaceSample[] = [];
    for (let i = 1; i <= Math.min(3, doc.numPages); i++) {
      const page = await doc.getPage(i);
      for (const r of (await pageText(page)).items) if (r.font) samples.push({ font: r.font, size: r.size, chars: r.text.length });
      page.cleanup();
    }
    return bodyFace(samples);
  } catch {
    return null;
  }
}

async function addContents(out: PDFDocument, sources: Source[], first: File, from: "names" | "bookmarks", title: string) {
  const { layoutText } = await import("./fonts");
  const face = await bodyFaceOf(first);
  const size = face?.size ? Math.min(14, Math.max(9, face.size)) : 11;
  const family = (face?.family === "helvetica" ? "arimo" : face?.family ?? "arimo") as Family;
  // Entries first, in the pages they have now: the contents pages go in front after this.
  const entries: ContentsEntry[] = [];
  for (const s of sources) {
    entries.push({ title: s.title, page: s.first, depth: 0 });
    if (from === "bookmarks") for (const b of outlineOf(s)) if (b.page !== undefined && b.title.trim()) entries.push({ title: b.title.trim(), page: b.page, depth: 1 });
  }
  const { width, height } = out.getPage(0).getSize();
  // Generated contents must fit the heading, entries, page numbers and links even when the first source is a label or receipt.
  const W = Math.max(260, width), H = Math.max(260, height);
  const rows = contentsRows(entries.length, H, size);
  const c = rows.pages;
  for (let k = 0; k < c; k++) out.insertPage(k, [W, H]);
  // What the sources carry now sits c pages later.
  for (const s of sources) {
    const at = s.pageAt;
    s.first += c;
    s.pageAt = (p) => { const v = at(p); return v === undefined ? v : v + c; };
  }
  const margin = 56, row = size * 1.9, ink = rgb(0.1, 0.1, 0.1), grey = rgb(0.45, 0.45, 0.45);
  const draw = async (page: PDFPage, text: string, x: number, y: number, sz: number, bold: boolean, maxWidth: number, color = ink) => {
    let laid = await layoutText(out, text, sz, bold, family);
    if (laid && laid.width > maxWidth) {
      const chars = typeof Intl.Segmenter === "function"
        ? Array.from(new Intl.Segmenter().segment(text), ({ segment }) => segment)
        : Array.from(text);
      let lo = 0, hi = chars.length - 1;
      let best = await layoutText(out, "…", sz, bold, family);
      if (!best || best.width > maxWidth) return 0;
      while (lo <= hi) {
        const mid = Math.floor((lo + hi) / 2);
        const candidate = await layoutText(out, chars.slice(0, mid).join("").trimEnd() + "…", sz, bold, family);
        if (candidate && candidate.width <= maxWidth) { best = candidate; lo = mid + 1; }
        else hi = mid - 1;
      }
      laid = best;
    }
    if (!laid) return 0;
    for (const r of laid.runs) page.drawText(r.text, { x: x + r.x, y, size: sz, font: r.font, color });
    return laid.width;
  };
  let at = 0;
  for (let k = 0; k < c; k++) {
    const page = out.getPage(k);
    let y = H - margin;
    if (k === 0) {
      await draw(page, title, margin, y - size * 1.4, size * 1.6, true, W - margin * 2);
      y -= size * 1.6 * 2.2;
    }
    const room = k === 0 ? rows.first : rows.perPage;
    for (const e of entries.slice(at, at + room)) {
      y -= row;
      const x = margin + e.depth * 18;
      const num = String(e.page + c + 1);
      const numLaid = await layoutText(out, num, size, false, family);
      const numW = numLaid?.width ?? 0;
      const w = await draw(page, e.title, x, y, size, e.depth === 0, W - margin - x - numW - 24);
      if (numLaid) for (const r of numLaid.runs) page.drawText(r.text, { x: W - margin - numW + r.x, y, size, font: r.font, color: ink });
      // Dots between the title and its number.
      const dots = Math.floor((W - margin - numW - 10 - (x + w + 8)) / (size * 0.5));
      if (dots > 2) { const f = await layoutText(out, ".".repeat(dots), size, false, family); if (f) for (const r of f.runs) page.drawText(r.text, { x: x + w + 8 + r.x, y, size, font: r.font, color: grey }); }
      const target = out.getPage(e.page + c);
      const annot = out.context.obj({ Type: "Annot", Subtype: "Link", Rect: [x, y - size * 0.4, W - margin, y + size * 1.1], Border: [0, 0, 0], Dest: [target.ref, "Fit"] });
      page.node.addAnnot(out.context.register(annot));
    }
    at += room;
  }
}

// ── What a document carries beyond its pages: form fields, attached files
// and bookmarks. Pages are copied first; each source then brings these
// along, pointing at its pages' copies.
type Source = {
  doc: PDFDocument;
  take: ReturnType<typeof pageCopier>;
  title: string;
  // The output page of a source page (where it first appears), if it was kept.
  pageAt: (index: number) => number | undefined;
  // The output page the file's own bookmark points at.
  first: number;
  // Only some of its pages are kept, as by Extract: it brings no attached
  // files, and a web link only under a bookmark of a kept page.
  part?: boolean;
};

// `fileBookmarks`: one bookmark per source, its own bookmarks under it.
function carryOver(out: PDFDocument, sources: Source[], fileBookmarks: boolean) {
  carryForm(out, sources);
  carryAttachments(out, sources);
  const items = sources.flatMap((s): OutlineItem[] => {
    const own = outlineOf(s);
    return fileBookmarks ? [{ title: s.title, page: s.first, view: [], children: own, open: false }] : own;
  });
  writeOutline(out, items);
}

const textOf = (o: PDFObject | undefined) => (o instanceof PDFString || o instanceof PDFHexString ? o.decodeText() : undefined);

// One form of every source's fields that still have a widget on a kept page.
// A top-level name that's taken already gets a number ("total_2"), so the
// fields of a file merged with itself stay apart instead of sharing values.
// XFA can't be combined; the AcroForm fields every reader fills stay.
function carryForm(out: PDFDocument, sources: Source[]) {
  const ctx = out.context;
  const fields: PDFRef[] = [];
  const names = new Set<string>();
  const fonts = new Map<PDFName, PDFObject>();
  let da: PDFObject | undefined;
  let needAppearances = false;
  for (const s of sources) {
    const form = s.doc.catalog.lookupMaybe(N("AcroForm"), PDFDict);
    if (!form) continue;
    for (const f of form.lookupMaybe(N("Fields"), PDFArray)?.asArray() ?? []) {
      const copy = f instanceof PDFRef ? s.take.copied(f) : undefined;
      const dict = copy instanceof PDFRef ? ctx.lookup(copy) : undefined;
      if (!(copy instanceof PDFRef) || !(dict instanceof PDFDict)) continue;
      const name = textOf(dict.lookup(N("T")));
      if (name !== undefined) {
        let unique = name;
        for (let k = 2; names.has(unique); k++) unique = `${name}_${k}`;
        if (unique !== name) dict.set(N("T"), PDFHexString.fromText(unique));
        names.add(unique);
      }
      fields.push(copy);
    }
    da ??= form.get(N("DA"));
    needAppearances ||= form.get(N("NeedAppearances")) === ctx.obj(true);
    const dr = form.lookupMaybe(N("DR"), PDFDict)?.lookupMaybe(N("Font"), PDFDict);
    for (const [key, value] of dr?.entries() ?? []) if (!fonts.has(key)) fonts.set(key, s.take.object(value));
  }
  if (!fields.length) return;
  const acro = ctx.obj({}) as PDFDict;
  acro.set(N("Fields"), ctx.obj(fields));
  if (da) acro.set(N("DA"), da.clone(ctx));
  if (fonts.size) {
    const font = ctx.obj({}) as PDFDict;
    for (const [key, value] of fonts) font.set(key, value);
    acro.set(N("DR"), ctx.obj({ Font: font }));
  }
  if (needAppearances) acro.set(N("NeedAppearances"), ctx.obj(true));
  out.catalog.set(N("AcroForm"), ctx.register(acro));
}

// The entries of a name tree (attached files, named destinations).
export function nameTree(doc: PDFDocument, root: PDFObject | undefined) {
  const entries: [PDFString | PDFHexString, PDFObject][] = [];
  const seen = new Set<PDFDict>();
  const visit = (o: PDFObject | undefined) => {
    const node = o && doc.context.lookup(o);
    if (!(node instanceof PDFDict) || seen.has(node)) return;
    seen.add(node);
    const names = node.lookupMaybe(N("Names"), PDFArray)?.asArray() ?? [];
    for (let i = 0; i + 1 < names.length; i += 2) {
      const key = doc.context.lookup(names[i]);
      if (key instanceof PDFString || key instanceof PDFHexString) entries.push([key, names[i + 1]]);
    }
    for (const kid of node.lookupMaybe(N("Kids"), PDFArray)?.asArray() ?? []) visit(kid);
  };
  visit(root);
  return entries;
}

// Every source's attached files; a name that's taken gets a number ("data (2).csv").
function carryAttachments(out: PDFDocument, sources: Source[]) {
  const ctx = out.context;
  const files: [string, PDFObject][] = [];
  const names = new Set<string>();
  for (const s of sources) {
    if (s.part) continue;
    const tree = s.doc.catalog.lookupMaybe(N("Names"), PDFDict)?.get(N("EmbeddedFiles"));
    for (const [key, value] of nameTree(s.doc, tree)) {
      const name = key.decodeText();
      const dot = name.lastIndexOf(".");
      const [stem, ext] = dot > 0 ? [name.slice(0, dot), name.slice(dot)] : [name, ""];
      let unique = name;
      for (let k = 2; names.has(unique); k++) unique = `${stem} (${k})${ext}`;
      names.add(unique);
      files.push([unique, s.take.object(value)]);
    }
  }
  if (!files.length) return;
  files.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
  const list = files.flatMap(([name, value]) => [PDFHexString.fromText(name), value]);
  out.catalog.set(N("Names"), ctx.obj({ EmbeddedFiles: ctx.register(ctx.obj({ Names: list })) }));
}

export type OutlineItem = {
  title: string;
  // An output page, and how to show it (the rest of the destination array).
  page?: number;
  view: PDFObject[];
  // Another action (a web link), when there's no page.
  action?: PDFObject;
  children: OutlineItem[];
  open: boolean;
};

// A source's bookmarks, pointing at its pages' copies. One for a page that
// was left out goes, unless bookmarks under it stay. One with another action
// (a web link) stays when its nearest bookmark above with a page has that
// page kept, or, in a whole document, has none. Bookmarks nested deeper
// than MAX_OUTLINE_DEPTH are left out: reading and writing them recurses
// once per level, and no reader's panel shows that many levels anyway.
const MAX_OUTLINE_DEPTH = 256;
function outlineOf(s: Source): OutlineItem[] {
  const { doc } = s;
  const ctx = doc.context;
  const index = new Map(doc.getPages().map((p, i) => [p.ref, i] as const));
  const destOf = destinations(doc);
  const seen = new Set<PDFDict>();
  // `anchor`: whether the nearest bookmark above with a page has it kept.
  const walk = (first: PDFObject | undefined, depth = 0, anchor?: boolean): OutlineItem[] => {
    const items: OutlineItem[] = [];
    if (depth >= MAX_OUTLINE_DEPTH) return items;
    for (let o = first && ctx.lookup(first); o instanceof PDFDict && !seen.has(o); o = ctx.lookup(o.get(N("Next")) ?? PDFNull)) {
      seen.add(o);
      const action = o.lookupMaybe(N("A"), PDFDict);
      const goTo = action?.get(N("S")) === N("GoTo");
      const dest = destOf(o.get(N("Dest")) ?? (goTo ? action?.get(N("D")) : undefined));
      const target = dest?.get(0);
      const onPage = target instanceof PDFRef && index.has(target);
      const page = onPage ? s.pageAt(index.get(target)!) : undefined;
      const children = walk(o.get(N("First")), depth + 1, onPage ? page !== undefined : anchor);
      const linked = anchor ?? !s.part;
      const other = linked && !goTo && action && !o.has(N("Dest")) ? s.take.object(action) : undefined;
      if (page === undefined && !other && !children.length) continue;
      const count = o.lookupMaybe(N("Count"), PDFNumber)?.asNumber() ?? 0;
      items.push({
        title: textOf(o.lookup(N("Title"))) ?? "",
        page,
        view: page === undefined ? [] : (dest?.asArray().slice(1) ?? []).map((v) => s.take.object(v)),
        action: page === undefined ? other : undefined,
        children,
        open: count > 0,
      });
    }
    return items;
  };
  return walk(doc.catalog.lookupMaybe(N("Outlines"), PDFDict)?.get(N("First")));
}

// A destination: an array, or a name to look up (old style in /Dests, new
// style in the Dests name tree), either possibly wrapped in { D }.
function destinations(doc: PDFDocument) {
  const ctx = doc.context;
  let dests: Map<string, PDFObject> | undefined;
  const destOf = (o: PDFObject | undefined, depth = 0): PDFArray | undefined => {
    const d = o && ctx.lookup(o);
    if (depth > 3 || !d) return undefined;
    if (d instanceof PDFArray) return d;
    if (d instanceof PDFDict) return destOf(d.get(N("D")), depth + 1);
    if (d instanceof PDFName) return destOf(doc.catalog.lookupMaybe(N("Dests"), PDFDict)?.get(d), depth + 1);
    const key = textOf(d);
    if (key === undefined) return undefined;
    dests ??= new Map(nameTree(doc, doc.catalog.lookupMaybe(N("Names"), PDFDict)?.get(N("Dests"))).map(([k, v]) => [k.decodeText(), v] as const));
    return destOf(dests.get(key), depth + 1);
  };
  return destOf;
}

// Writes bookmarks as the document's outline. A closed one's count is negative.
export function writeOutline(doc: PDFDocument, items: OutlineItem[]) {
  if (!items.length) return;
  const ctx = doc.context;
  const pages = doc.getPages();
  const root = ctx.nextRef();
  const write = (list: OutlineItem[], parent: PDFRef) => {
    const refs = list.map(() => ctx.nextRef());
    let visible = 0;
    list.forEach((it, i) => {
      const item = ctx.obj({}) as PDFDict;
      item.set(N("Title"), PDFHexString.fromText(it.title));
      item.set(N("Parent"), parent);
      if (it.page !== undefined) {
        const view = it.view.length ? it.view : [N("XYZ"), PDFNull, PDFNull, PDFNull];
        item.set(N("Dest"), ctx.obj([pages[Math.min(it.page, pages.length - 1)].ref, ...view]));
      } else if (it.action) item.set(N("A"), it.action);
      if (i > 0) item.set(N("Prev"), refs[i - 1]);
      if (i < refs.length - 1) item.set(N("Next"), refs[i + 1]);
      visible++;
      if (it.children.length) {
        const sub = write(it.children, refs[i]);
        item.set(N("First"), sub.first);
        item.set(N("Last"), sub.last);
        item.set(N("Count"), PDFNumber.of(it.open ? sub.visible : -sub.visible));
        if (it.open) visible += sub.visible;
      }
      ctx.assign(refs[i], item);
    });
    return { first: refs[0], last: refs[refs.length - 1], visible };
  };
  const top = write(items, root);
  ctx.assign(root, ctx.obj({ Type: "Outlines", First: top.first, Last: top.last, Count: PDFNumber.of(top.visible) } as never));
  doc.catalog.set(N("Outlines"), root);
  doc.catalog.set(N("PageMode"), N("UseOutlines"));
}

async function subset(src: PDFDocument, indices: number[]) {
  const out = await PDFDocument.create();
  const take = pageCopier(src, out, indices);
  for (const i of indices) out.addPage(take(i));
  return out;
}

export type SplitOptions = {
  splitMode: string;
  ranges: string;
  every: number;
  // The size limit, in sizeUnit ("KB" or "MB"). maxMb is the older form.
  maxSize?: number;
  sizeUnit?: string;
  maxMb?: number;
  mergeRanges: boolean;
  // Compress a part that is still over the size limit (one page larger than it).
  allowCompression?: boolean;
  // Split by bookmarks at this level and the ones above it (1 = top level only).
  bookmarkLevel?: number;
  // Several files split in one run: parts named after bookmarks start with the file's name too.
  prefix?: boolean;
  // "parts": this many files of (nearly) equal page counts.
  parts?: number;
  // "counts": files of these page counts in turn ("3, 5, 2"); pages left over make one more file.
  counts?: string;
  // "blank": blank pages (at Remove Blank Pages' normal level) end a file; dropBlank leaves them out.
  dropBlank?: boolean;
  // One explicitly reviewed Smart Split plan, scoped to a single source file.
  smartReview?: unknown;
  // Only supplied for an explicitly scanned, single source PDF.
  qrStarts?: unknown;
  // Optional local filename list, scoped to one source and a previewable mode.
  outputNames?: string;
  // "text": a page with this text on it (any case, spaces loose) starts a file; textNames names it after that line.
  textPattern?: string;
  textNames?: boolean;
};

// A page count list as numbers: "3, 5, 2" → [3, 5, 2]; null if any isn't a whole number from 1 up.
export function countList(s: string): number[] | null {
  const v = s.split(/[,;\s]+/).filter(Boolean);
  if (!v.length || v.some((x) => !/^\d+$/.test(x) || +x < 1)) return null;
  return v.map(Number);
}
// Groups of pages for the modes that only need the page count.
export function countGroups(mode: string, total: number, o: { parts?: number; counts?: string }): number[][] | null {
  const run = (from: number, n: number) => Array.from({ length: n }, (_, k) => from + k);
  if (mode === "parts") {
    const n = Math.max(1, Math.min(total, Math.floor(o.parts ?? 2))), base = Math.floor(total / n), extra = total % n, out: number[][] = [];
    for (let i = 0, at = 0; i < n; i++) { const len = base + (i < extra ? 1 : 0); out.push(run(at, len)); at += len; }
    return out;
  }
  if (mode === "counts") {
    const list = countList(String(o.counts ?? "")); if (!list) return null;
    const out: number[][] = [];
    let at = 0;
    for (const c of list) { if (at >= total) break; const len = Math.min(c, total - at); out.push(run(at, len)); at += len; }
    if (at < total) out.push(run(at, total - at));
    return out;
  }
  if (mode === "oddeven") return total > 1 ? [run(0, total).filter((i) => i % 2 === 0), run(0, total).filter((i) => i % 2 === 1)] : [[0]];
  return null;
}

// Where a split falls and what its parts are called: the preview and the split itself both use it.
async function prepareSplit(file: File, opts: SplitOptions, progress?: Progress) {
  const { doc: src, note } = await loadNoting(file);
  const total = src.getPageCount();
  const stem = baseName(file.name);
  if (opts.splitMode === "size") {
    const unit = opts.maxSize === undefined ? 1024 * 1024 : opts.sizeUnit === "KB" ? 1024 : 1024 * 1024;
    const limit = Math.max(1024, (opts.maxSize ?? opts.maxMb ?? 5) * unit);
    const parts = await sizeParts(src, limit, progress);
    return { src, note, limit, parts: parts.map((part) => ({ ...part, name: `${stem}-${rangeLabel(part.pages)}.pdf` })) };
  }

  let groups: number[][];
  let names: (string | undefined)[] = [];
  if (opts.splitMode === "every") {
    const n = Math.max(1, Math.floor(opts.every));
    groups = [];
    for (let i = 0; i < total; i += n) groups.push(Array.from({ length: Math.min(n, total - i) }, (_, k) => i + k));
  } else if (opts.splitMode === "parts" || opts.splitMode === "counts" || opts.splitMode === "oddeven") {
    const g = countGroups(opts.splitMode, total, opts);
    if (!g) throw new PdfError("bad_counts", file.name);
    groups = g;
    if (opts.splitMode === "oddeven") names = total > 1 ? [`${stem}-odd-pages.pdf`, `${stem}-even-pages.pdf`] : [`${stem}-odd-pages.pdf`];
  } else if (opts.splitMode === "blank") {
    const { blankPages } = await import("./impose");
    const blank = new Set(await blankPages(await bytesOf(file), "normal", progress));
    if (!blank.size) throw new PdfError("no_blank", file.name);
    if (blank.size === total) throw new PdfError("all_blank", file.name);
    groups = [];
    let cur: number[] = [];
    for (let i = 0; i < total; i++) {
      if (blank.has(i)) { if (!opts.dropBlank) cur.push(i); if (cur.some((p) => !blank.has(p))) groups.push(cur); cur = []; continue; }
      cur.push(i);
    }
    if (cur.length) groups.push(cur);
  } else if (opts.splitMode === "text") {
    const want = (opts.textPattern ?? "").toLowerCase().replace(/\s+/g, " ").trim();
    if (!want) throw new PdfError("no_match", file.name);
    const { openPdf, closePdf } = await import("./common");
    const { pageText } = await import("./text");
    const pdf = await openPdf((await bytesOf(file)).slice());
    const starts: { page: number; title?: string }[] = [];
    try {
      for (let i = 1; i <= pdf.numPages; i++) {
        const page = await pdf.getPage(i), lines = (await pageText(page)).lines.map((l) => l.text);
        page.cleanup();
        const flat = (t: string) => t.toLowerCase().replace(/\s+/g, " ");
        // The match may run across a line break: look in the whole page, then name it after the line it starts on.
        if (flat(lines.join(" ")).includes(want)) starts.push({ page: i - 1, title: lines.find((l) => flat(l).includes(want)) ?? lines.find((l) => flat(l).includes(want.split(" ")[0])) });
        progress?.(i, pdf.numPages);
      }
    } finally { await closePdf(pdf); }
    if (!starts.length) throw new PdfError("no_match", file.name);
    const bounds = starts[0].page > 0 ? [{ page: 0, title: undefined }, ...starts] : starts;
    groups = bounds.map((b, i) => Array.from({ length: (bounds[i + 1]?.page ?? total) - b.page }, (_, k) => b.page + k));
    if (opts.textNames) names = fileNames(bounds.map((b) => b.title)).map((n) => (n && opts.prefix ? `${stem}-${n}` : n));
  } else if (opts.splitMode === "smart") {
    // Where the document changes: page numbers starting again, a new invoice number, separator sheets or a new letterhead.
    const proposed = opts.qrStarts !== undefined
      ? qrSmartPlan(opts.qrStarts, total)
      : smartSplit(await readSignatures(file, progress), { keepSeparators: opts.dropBlank === false });
    if (!proposed) throw new PdfError("no_boundary", file.name);
    const plan = opts.smartReview === undefined ? proposed : reviewedSmartPlan(proposed, opts.smartReview, total);
    if (!plan) throw new PdfError("bad_ranges", file.name);
    groups = plan.groups;
    names = smartPartNames(file.name, plan, opts.prefix);
  } else if (opts.splitMode === "bookmarks") {
    const starts = bookmarkStarts(src, Math.max(1, Math.floor(opts.bookmarkLevel ?? 1)));
    if (!starts.length) throw new PdfError("no_bookmarks", file.name);
    const bounds = starts[0].page > 0 ? [{ page: 0, title: undefined }, ...starts] : starts;
    groups = bounds.map((b, i) => Array.from({ length: (bounds[i + 1]?.page ?? total) - b.page }, (_, k) => b.page + k));
    names = fileNames(bounds.map((b) => b.title)).map((n) => (n && opts.prefix ? `${stem}-${n}` : n));
  } else {
    groups = parseRanges(opts.ranges, total);
    if (!groups.length) throw new PdfError("bad_ranges", file.name);
  }

  const merge = opts.splitMode === "ranges" && opts.mergeRanges;
  if (merge) groups = [groups.flat()];
  const defaults = defaultPartNames(file.name, opts.splitMode, groups, merge);
  const proposedNames = uniquePartNames(defaults.map((name, i) => names[i] ?? name));
  const reviewedNames = reviewPartNames(proposedNames, namedSplitMode(opts.splitMode) && !opts.prefix ? opts.outputNames ?? "" : "");
  if (reviewedNames.error) throw new PdfError("bad_split_names", file.name);
  return { src, note, limit: 0, parts: groups.map((pages, g) => ({ pages, name: reviewedNames.names[g], blob: undefined })) };
}

// The parts a split would make, without making them. Splitting by size has to weigh trial parts,
// but the preview drops them and skips the final compression.
export async function previewSplit(file: File, opts: SplitOptions) {
  const { parts } = await prepareSplit(file, opts);
  return parts.map(({ pages, name }) => ({ pages, name }));
}

export async function split(file: File, opts: SplitOptions, progress?: Progress): Promise<Output[]> {
  const { src, note, limit, parts } = await prepareSplit(file, opts, progress);
  const outputs: Output[] = [];
  for (const { pages, name, blob: weighed } of parts) {
    let blob = await sweep(weighed ?? await save(await subset(src, pages)));
    if (limit && blob.size > limit && opts.allowCompression) blob = await squeeze(blob, limit, file.name);
    // Keep the selected limit with the final output, after sweep and optional squeeze.
    outputs.push(limit ? { name, blob, splitLimit: limit } : { name, blob });
    if (!limit) progress?.(outputs.length, parts.length);
  }
  return note(outputs);
}

// A part through qpdf as well, with the options Sanitize uses: it writes
// only the objects the part's pages reach, and drops resources their content
// doesn't name. The copy (pageCopier) has already left out what other pages
// use, so this mostly repacks; the smaller file is kept, and pdf-lib's when
// qpdf can't read it.
async function sweep(blob: Blob): Promise<Blob> {
  try {
    const { output } = await runQpdf(new Uint8Array(await blob.arrayBuffer()), (i, o) => ["--object-streams=generate", "--remove-unreferenced-resources=yes", i, o]);
    return output.length < blob.size ? pdfBlob(output) : blob;
  } catch {
    return blob;
  }
}

// Split by size in one pass. Each page is copied once into a trial part and
// weighed by the objects its copy adds, so what it shares with the part's
// earlier pages (a font, a logo) counts once; the part ends before the page
// that would take it over the limit. Each part is then saved once. Weights
// are what the objects take before compression, so the saved part is
// usually smaller: the ratio of the two so far scales the next part's
// budget. A part that still comes out over the limit gives pages back from
// its end and is saved again. A page larger than the limit on its own is a
// part of its own.
async function sizeParts(src: PDFDocument, limit: number, progress?: Progress) {
  const total = src.getPageCount();
  const parts: { pages: number[]; blob: Blob }[] = [];
  let saved = 0, weighed = 0;
  for (let start = 0; start < total; ) {
    const ratio = weighed ? Math.min(4, Math.max(0.25, saved / weighed)) : 1;
    const weights = await weigh(src, start, limit / ratio);
    let count = weights.length;
    for (;;) {
      const pages = Array.from({ length: count }, (_, k) => start + k);
      const blob = await save(await subset(src, pages));
      if (blob.size <= limit || count === 1) {
        parts.push({ pages, blob });
        saved += blob.size;
        weighed += weights[count - 1];
        break;
      }
      count = Math.max(1, Math.min(count - 1, Math.floor((count * limit * 0.95) / blob.size)));
    }
    start += count;
    progress?.(start, total);
  }
  return parts;
}

// The running weight of the pages from `start` on, copied one by one into a
// trial part, up to the first page that takes it past `budget` (and at least
// one page). A file's own structure (catalog, page tree, cross-references)
// starts it off.
async function weigh(src: PDFDocument, start: number, budget: number) {
  const total = src.getPageCount();
  const trial = await PDFDocument.create();
  const ctx = trial.context;
  const take = pageCopier(src, trial, Array.from({ length: total - start }, (_, k) => start + k));
  const weights: number[] = [];
  let weight = 1024;
  for (let i = start; i < total; i++) {
    const before = ctx.largestObjectNumber;
    const page = take(i);
    let added = sizeOf(page.node) + 40;
    for (let n = before + 1; n <= ctx.largestObjectNumber; n++) {
      const obj = ctx.lookup(PDFRef.of(n));
      if (obj) added += sizeOf(obj) + 40;
    }
    if (weights.length && weight + added > budget) break;
    weight += added;
    weights.push(weight);
  }
  return weights;
}

// An object's size as written, streams by their stored (encoded) bytes.
const sizeOf = (obj: PDFObject) =>
  obj instanceof PDFRawStream ? obj.dict.sizeInBytes() + obj.contents.length : obj.sizeInBytes();

// A part over the size limit, compressed: at the recommended level, then at
// the strongest, until it fits. The smallest result is kept.
async function squeeze(blob: Blob, limit: number, name: string) {
  const { compress } = await import("./optimize");
  let best = blob;
  for (const level of ["recommended", "extreme"]) {
    const [out] = await compress(new File([best], name, { type: "application/pdf" }), { level });
    if (out && out.blob.size < best.size) best = out.blob;
    if (best.size <= limit) break;
  }
  return best;
}

// Where each part starts when a file is split by its bookmarks: the pages
// bookmarks down to `level` point at, in page order. A page several
// bookmarks point at (a part and its first chapter) is named after the
// deepest of them.
function bookmarkStarts(doc: PDFDocument, level: number) {
  const ctx = doc.context;
  const index = new Map(doc.getPages().map((p, i) => [p.ref, i] as const));
  const destOf = destinations(doc);
  const found = new Map<number, { page: number; title: string; depth: number }>();
  const seen = new Set<PDFDict>();
  const walk = (first: PDFObject | undefined, depth: number) => {
    if (depth > Math.min(level, MAX_OUTLINE_DEPTH)) return;
    for (let o = first && ctx.lookup(first); o instanceof PDFDict && !seen.has(o); o = ctx.lookup(o.get(N("Next")) ?? PDFNull)) {
      seen.add(o);
      const action = o.lookupMaybe(N("A"), PDFDict);
      const dest = destOf(o.get(N("Dest")) ?? (action?.get(N("S")) === N("GoTo") ? action.get(N("D")) : undefined));
      const target = dest?.get(0);
      const page = target instanceof PDFRef ? index.get(target) : undefined;
      if (page !== undefined && (found.get(page)?.depth ?? 0) < depth) found.set(page, { page, title: textOf(o.lookup(N("Title"))) ?? "", depth });
      walk(o.get(N("First")), depth + 1);
    }
  };
  walk(doc.catalog.lookupMaybe(N("Outlines"), PDFDict)?.get(N("First")), 1);
  return [...found.values()].sort((a, b) => a.page - b.page);
}

// One entry per output page. `file` indexes the input list; `blank` inserts an empty page.
export type PagePlan = { file: number; page: number; rotate: number; blank?: boolean }[];

// `extract`: the output is a new document of the chosen pages, as split
// makes, not the files with pages moved or removed.
export async function buildFromPlan(files: File[], plan: PagePlan, opts: { extract?: boolean } = {}): Promise<Blob> {
  // One at a time: each opening runs qpdf over a copy of the file.
  const docs: PDFDocument[] = [];
  for (const f of files) docs.push(await loadPdf(f, f.name));
  const out = await PDFDocument.create();
  const takers = docs.map((doc, fi) => pageCopier(doc, out, plan.filter((p) => p.file === fi && !p.blank).map((p) => p.page)));
  // Where each source page first lands, for bookmarks.
  const at = new Map<string, number>();
  plan.forEach((item, i) => !item.blank && !at.has(`${item.file}:${item.page}`) && at.set(`${item.file}:${item.page}`, i));
  for (const item of plan) {
    if (item.blank) {
      const ref = docs[item.file]?.getPage(Math.max(0, item.page));
      const size = ref ? ref.getSize() : { width: 595.28, height: 841.89 };
      out.addPage([size.width, size.height]).setRotation(degrees(item.rotate));
      continue;
    }
    const copied = takers[item.file](item.page);
    const base = shownRotation(copied);
    copied.setRotation(degrees((((base + item.rotate) % 360) + 360) % 360));
    out.addPage(copied);
  }
  // A file none of whose pages were kept brings nothing: what it carries
  // was removed with its pages.
  const kept = docs.flatMap((doc, fi): Source[] =>
    plan.some((p) => p.file === fi && !p.blank)
      ? [{ doc, take: takers[fi], title: baseName(files[fi].name), first: 0, pageAt: (p) => at.get(`${fi}:${p}`), part: !!opts.extract }]
      : []);
  carryOver(out, kept, false);
  return save(out);
}

export async function extractSeparate(file: File, pages: number[]): Promise<Output[]> {
  const { doc: src, note } = await loadNoting(file);
  const stem = baseName(file.name);
  const outputs: Output[] = [];
  for (const p of pages) outputs.push({ name: `${stem}-page-${p + 1}.pdf`, blob: await save(await subset(src, [p])) });
  return note(outputs);
}

export async function rotateAll(file: File, angle: number): Promise<Output[]> {
  const { doc, note } = await loadNoting(file);
  for (const p of doc.getPages()) p.setRotation(degrees((((shownRotation(p) + angle) % 360) + 360) % 360));
  return note([{ name: `${baseName(file.name)}-rotated.pdf`, blob: await save(doc) }]);
}

// Loads the code these tools run on, for src/lib/offline.ts.
export const prepare = () => prepareQpdf();

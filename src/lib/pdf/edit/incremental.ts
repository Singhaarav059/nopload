// Saving: the original file's bytes, untouched, followed by an update section holding only the
// objects that changed (an incremental update, as PDF intends). Bookmarks, forms, links,
// signatures' byte ranges, metadata and every page that wasn't edited stay exactly as they were.
// Files whose cross-reference data is damaged are written out whole instead.

import { PDFRef, PDFContext, PDFDict, PDFName, PDFNumber, PDFArray, PDFHexString, PDFStream, type PDFObject } from "pdf-lib";

const enc = new TextEncoder();

export function startXref(b: Uint8Array): number | null {
  const tail = new TextDecoder("latin1").decode(b.subarray(Math.max(0, b.length - 2048)));
  const m = /startxref\s+(\d+)\s+%%EOF\s*$/.exec(tail) ?? /startxref\s+(\d+)/.exec(tail.slice(tail.lastIndexOf("startxref")));
  if (!m) return null;
  const off = +m[1];
  if (off <= 0 || off >= b.length) return null;
  const head = new TextDecoder("latin1").decode(b.subarray(off, off + 32));
  if (head.startsWith("xref") || /^\d+\s+\d+\s+obj/.test(head)) return off;
  return null;
}

const isXrefStream = (b: Uint8Array, off: number) => !new TextDecoder("latin1").decode(b.subarray(off, off + 4)).startsWith("xref");

function bytesOf(o: PDFObject): Uint8Array {
  const buf = new Uint8Array(o.sizeInBytes());
  o.copyBytesInto(buf, 0);
  return buf;
}

export function writeIncremental(orig: Uint8Array, ctx: PDFContext, changed: PDFRef[]): Uint8Array {
  const prev = startXref(orig);
  if (prev === null) throw new Error("no-xref");
  const chunks: Uint8Array[] = [orig];
  let pos = orig.length;
  const push = (b: Uint8Array) => { chunks.push(b); pos += b.length; };
  if (orig[orig.length - 1] !== 10 && orig[orig.length - 1] !== 13) push(enc.encode("\n"));
  const offsets = new Map<number, [number, number]>();
  const refs = [...new Map(changed.map((r) => [r.objectNumber, r])).values()].sort((a, b) => a.objectNumber - b.objectNumber);
  for (const ref of refs) {
    const obj = ctx.lookup(ref);
    if (!obj) continue;
    offsets.set(ref.objectNumber, [pos, ref.generationNumber]);
    push(enc.encode(`${ref.objectNumber} ${ref.generationNumber} obj\n`));
    push(bytesOf(obj));
    push(enc.encode("\nendobj\n"));
  }
  const size = Math.max(ctx.largestObjectNumber + 1, ...[...offsets.keys()].map((n) => n + 1));
  const t = ctx.trailerInfo;
  const id = t.ID instanceof PDFArray ? t.ID : null;
  const idFirst = id ? id.get(0) : PDFHexString.of(randomHex());
  const newId = `[${(idFirst as PDFObject).toString()} <${randomHex()}>]`;
  const rootInfo = `/Root ${t.Root!.toString()}${t.Info ? ` /Info ${t.Info.toString()}` : ""} /ID ${newId}`;
  const xrefAt = pos;
  const nums = [...offsets.keys()].sort((a, b) => a - b);
  if (isXrefStream(orig, prev)) {
    // an xref stream (the original used one): rows of [type 1, offset 4 bytes, generation 2 bytes]
    const xnum = size;
    const rows: number[] = [];
    const index: number[] = [];
    const all = [...nums, xnum];
    for (const n of all) {
      const [off, gen] = n === xnum ? [xrefAt, 0] : offsets.get(n)!;
      index.push(n, 1);
      rows.push(1, (off >>> 24) & 255, (off >>> 16) & 255, (off >>> 8) & 255, off & 255, (gen >> 8) & 255, gen & 255);
    }
    const head = `${xnum} 0 obj\n<< /Type /XRef /Size ${xnum + 1} /W [1 4 2] /Index [${index.join(" ")}] ${rootInfo} /Prev ${prev} /Length ${rows.length} >>\nstream\n`;
    push(enc.encode(head));
    push(Uint8Array.from(rows));
    push(enc.encode(`\nendstream\nendobj\nstartxref\n${xrefAt}\n%%EOF\n`));
  } else {
    let s = "xref\n";
    // runs of consecutive numbers
    for (let i = 0; i < nums.length;) {
      let j = i;
      while (j + 1 < nums.length && nums[j + 1] === nums[j] + 1) j++;
      s += `${nums[i]} ${j - i + 1}\n`;
      for (let k = i; k <= j; k++) {
        const [off, gen] = offsets.get(nums[k])!;
        s += `${String(off).padStart(10, "0")} ${String(gen).padStart(5, "0")} n\r\n`;
      }
      i = j + 1;
    }
    s += `trailer\n<< /Size ${size} ${rootInfo} /Prev ${prev} >>\nstartxref\n${xrefAt}\n%%EOF\n`;
    push(enc.encode(s));
  }
  const out = new Uint8Array(pos);
  let k = 0;
  for (const c of chunks) { out.set(c, k); k += c.length; }
  return out;
}

function randomHex() {
  const b = new Uint8Array(16);
  crypto.getRandomValues(b);
  return [...b].map((x) => x.toString(16).padStart(2, "0")).join("");
}

// Every new or changed object reachable from `roots` (objects numbered above `firstNew`, or listed as changed).
export function reachable(ctx: PDFContext, roots: PDFRef[], firstNew: number, changed: Set<number>): PDFRef[] {
  const out: PDFRef[] = [];
  const seen = new Set<number>();
  const walk = (o: PDFObject | undefined) => {
    if (!o) return;
    if (o instanceof PDFRef) {
      if (seen.has(o.objectNumber)) return;
      seen.add(o.objectNumber);
      if (o.objectNumber >= firstNew || changed.has(o.objectNumber)) { out.push(o); walk(ctx.lookup(o)); }
      return;
    }
    if (o instanceof PDFDict) for (const [, v] of o.entries()) walk(v);
    else if (o instanceof PDFArray) for (const v of o.asArray()) walk(v);
    else if (o instanceof PDFStream) walk(o.dict);
  };
  for (const r of roots) { seen.delete(r.objectNumber); changed.add(r.objectNumber); walk(r); }
  return out;
}

export { PDFName, PDFNumber };

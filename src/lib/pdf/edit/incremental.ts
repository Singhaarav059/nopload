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

type XrefRow = { number: number; offset: number; generation: number };

function groups(rows: XrefRow[]) {
  const runs: XrefRow[][] = [];
  for (const row of rows) {
    const run = runs.at(-1);
    if (run && run[run.length - 1].number + 1 === row.number) run.push(row);
    else runs.push([row]);
  }
  return runs;
}

function binaryXref(rows: XrefRow[]) {
  const offsetWidth = Math.max(4, Math.ceil(Math.log2(rows.at(-1)!.offset + 1) / 8));
  const rowWidth = 1 + offsetWidth + 2;
  const data = new Uint8Array(rowWidth * rows.length);
  for (const [index, row] of rows.entries()) {
    const start = index * rowWidth;
    data[start] = 1;
    let offset = row.offset;
    for (let byte = offsetWidth; byte > 0; byte--) {
      data[start + byte] = offset % 256;
      offset = Math.floor(offset / 256);
    }
    data[start + offsetWidth + 1] = row.generation >>> 8;
    data[start + offsetWidth + 2] = row.generation & 255;
  }
  return { data, offsetWidth };
}

export function writeIncremental(orig: Uint8Array, ctx: PDFContext, changed: PDFRef[]): Uint8Array {
  if (!changed.length) return orig.slice();
  const prev = startXref(orig);
  if (prev === null || !ctx.trailerInfo.Root) throw new Error("PDF cross-reference information is unavailable");
  const chunks: Uint8Array[] = [orig];
  let position = orig.length;
  function append(value: string | Uint8Array) {
    const bytes = typeof value === "string" ? enc.encode(value) : value;
    chunks.push(bytes);
    position += bytes.length;
  }
  if (orig.at(-1) !== 10 && orig.at(-1) !== 13) append("\n");

  const rows: XrefRow[] = [];
  const refs = [...new Map(changed.map((ref) => [ref.objectNumber, ref])).values()]
    .sort((a, b) => a.objectNumber - b.objectNumber);
  let size = ctx.largestObjectNumber + 1;
  for (const ref of refs) {
    const object = ctx.lookup(ref);
    if (!object) continue;
    size = Math.max(size, ref.objectNumber + 1);
    rows.push({ number: ref.objectNumber, offset: position, generation: ref.generationNumber });
    append(`${ref.objectNumber} ${ref.generationNumber} obj\n`);
    append(bytesOf(object));
    append("\nendobj\n");
  }
  if (!rows.length) return orig.slice();

  const trailer = ctx.trailerInfo;
  const firstId = trailer.ID instanceof PDFArray && trailer.ID.size() ? trailer.ID.get(0) : PDFHexString.of(randomHex());
  const inherited = `/Root ${trailer.Root}${trailer.Info ? ` /Info ${trailer.Info}` : ""} /ID [${firstId} <${randomHex()}>] /Prev ${prev}`;
  const xrefAt = position;
  if (isXrefStream(orig, prev) || xrefAt >= 10_000_000_000) {
    rows.push({ number: size, offset: xrefAt, generation: 0 });
    const { data, offsetWidth } = binaryXref(rows);
    const index = groups(rows).map((run) => `${run[0].number} ${run.length}`).join(" ");
    append(`${size} 0 obj\n<< /Type /XRef /Size ${size + 1} /W [1 ${offsetWidth} 2] /Index [${index}] ${inherited} /Length ${data.length} >>\nstream\n`);
    append(data);
    append("\nendstream\nendobj\n");
  } else {
    append("xref\n");
    for (const run of groups(rows)) {
      const entries = run.map(({ offset, generation }) =>
        `${String(offset).padStart(10, "0")} ${String(generation).padStart(5, "0")} n\r\n`).join("");
      append(`${run[0].number} ${run.length}\n${entries}`);
    }
    append(`trailer\n<< /Size ${size} ${inherited} >>\n`);
  }
  append(`startxref\n${xrefAt}\n%%EOF\n`);
  const output = new Uint8Array(position);
  let offset = 0;
  for (const chunk of chunks) {
    output.set(chunk, offset);
    offset += chunk.length;
  }
  return output;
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

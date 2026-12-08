// Small helpers over pdf-lib's object model: look things up, read numbers and names, decode streams.
import {
  PDFArray, PDFDict, PDFName, PDFNumber, PDFRef, PDFRawStream, PDFStream, PDFString, PDFHexString, PDFBool, decodePDFRawStream,
  type PDFContext, type PDFObject,
} from "pdf-lib";

export const look = (ctx: PDFContext, o: PDFObject | undefined): PDFObject | undefined => (o instanceof PDFRef ? ctx.lookup(o) : o);

export function get(ctx: PDFContext, d: PDFDict | PDFStream | undefined | null, key: string): PDFObject | undefined {
  if (!d) return undefined;
  const dict = d instanceof PDFStream ? d.dict : d;
  return look(ctx, dict.get(PDFName.of(key)));
}
export const dictOf = (ctx: PDFContext, d: PDFDict | PDFStream | undefined | null, key: string) => {
  const v = get(ctx, d, key);
  return v instanceof PDFDict ? v : v instanceof PDFStream ? v.dict : undefined;
};
export const arrOf = (ctx: PDFContext, d: PDFDict | PDFStream | undefined | null, key: string) => {
  const v = get(ctx, d, key);
  return v instanceof PDFArray ? v : undefined;
};
export const numOf = (ctx: PDFContext, d: PDFDict | PDFStream | undefined | null, key: string, dflt = 0) => {
  const v = get(ctx, d, key);
  return v instanceof PDFNumber ? v.asNumber() : dflt;
};
export const nameOf = (ctx: PDFContext, d: PDFDict | PDFStream | undefined | null, key: string) => {
  const v = get(ctx, d, key);
  return v instanceof PDFName ? v.decodeText() : undefined;
};
export const boolOf = (ctx: PDFContext, d: PDFDict | undefined, key: string) => {
  const v = get(ctx, d, key);
  return v instanceof PDFBool ? v.asBoolean() : false;
};
export const nums = (ctx: PDFContext, a: PDFArray | undefined): number[] =>
  a ? a.asArray().map((x) => { const v = look(ctx, x); return v instanceof PDFNumber ? v.asNumber() : 0; }) : [];

export function text(o: PDFObject | undefined): string {
  if (o instanceof PDFString || o instanceof PDFHexString) return o.decodeText();
  return "";
}

// A stream's data with its filters undone (images keep DCT etc.: those come back raw).
export function streamData(s: PDFObject | undefined): Uint8Array {
  if (!(s instanceof PDFStream)) return new Uint8Array(0);
  if (s instanceof PDFRawStream) {
    try {
      return decodePDFRawStream(s).decode();
    } catch {
      return s.getContents();
    }
  }
  try {
    return (s as unknown as { getUnencodedContents(): Uint8Array }).getUnencodedContents();
  } catch {
    return s.getContents();
  }
}

export const refKey = (r: PDFRef | PDFObject | undefined) => (r instanceof PDFRef ? `${r.objectNumber} ${r.generationNumber}` : "");

import { latin1 } from "./lexer";

export type StreamPatch = { s: number; e: number; t: string };

// Plan against original byte offsets. An enclosing replacement takes priority
// over edits inside it. Inserts at the same offset keep their command order.
export function patchStream(source: Uint8Array, patches: readonly StreamPatch[]) {
  const plan = [...patches].sort((a, b) => a.s - b.s || a.e - b.e);
  const accepted: { start: number; end: number; bytes: Uint8Array }[] = [];
  let consumed = 0;
  let length = source.length;
  for (const { s, e, t } of plan) {
    if (!Number.isInteger(s) || !Number.isInteger(e) || s < 0 || e < s || e > source.length) {
      throw new RangeError("PDF patch lies outside its content stream");
    }
    if (s < consumed) continue;
    const bytes = latin1(t);
    accepted.push({ start: s, end: e, bytes });
    consumed = e;
    length += bytes.length - (e - s);
  }
  const output = new Uint8Array(length);
  let inputOffset = 0;
  let outputOffset = 0;
  for (const { start, end, bytes } of accepted) {
    output.set(source.subarray(inputOffset, start), outputOffset);
    outputOffset += start - inputOffset;
    output.set(bytes, outputOffset);
    outputOffset += bytes.length;
    inputOffset = end;
  }
  output.set(source.subarray(inputOffset), outputOffset);
  return output;
}

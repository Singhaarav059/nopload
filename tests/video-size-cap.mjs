import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
const source = readFileSync(new URL("../src/lib/kit/lib/vconv.ts", import.meta.url), "utf8");
const start = source.indexOf("export async function convertToSize(");
const end = source.indexOf("// Everything a file", start);
assert(start >= 0 && end > start);
const fn = source.slice(start, end).replace(/\(file: Blob, o: VOpts, targetBytes: number, progress: \(p: number\) => void = \(\) => \{\}, signal\?: AbortSignal(?:, fit = false)?\)/, "(file,o,targetBytes,progress=()=>{},signal,fit=false)");
async function attempt(sizes, fit = true) {
  const calls = [], ticks = [], signal = new AbortController().signal;
  const compile = new Function("convert", "km", fn.replace("export async", "return async"));
  const run = compile(async (file, opts, progress, gotSignal) => {
    assert.equal(gotSignal, signal);
    assert.equal(opts.mode, "exact");
    const i = calls.push(opts.bitrate) - 1;
    assert(i < sizes.length, "unexpected fourth encode or needless retry");
    progress(1);
    return { blob: new Blob([new Uint8Array(sizes[i])]), note: "attempt-" + (i+1) };
  }, (str, p) => str.replace("{pct}", p?.pct));
  const result = await run(null, { bitrate: 100_000 }, 1000, p => ticks.push(p), signal, fit);
  assert.equal(ticks.at(-1), 1);
  return [result.blob.size, result.note, calls.length];
}
test("fit: exact cap needs one attempt", async () => assert.deepEqual(await attempt([1000]), [1000,"attempt-1",1]));
test("fit: two percent over retries", async () => assert.deepEqual(await attempt([1020,980]), [980,"attempt-2",2]));
test("fit: saved under-cap export survives later oversized result", async () => assert.deepEqual(await attempt([710,1100,705]), [710,"attempt-1",3]));
test("fit: no under-cap attempt returns least oversized and warns even one byte over", async () => {
 const [size,note,count] = await attempt([1010,1001,1008]);
 assert.equal(size,1001); assert.match(note,/attempt-2.*1% over the target/); assert.equal(count,3);
});
test("converter retains target-size tolerance", async () => assert.deepEqual(await attempt([1020],false), [1020,"attempt-1",1]));

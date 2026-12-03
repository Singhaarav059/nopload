// Runs oxipng (jSquash's squoosh build, Apache-2.0) for src/lib/kit/lib/encoders.ts
// off the page's thread: squeezing a big PNG can take many seconds, and the
// page has to keep responding meanwhile. scripts/vendor.mjs copies this next
// to squoosh_oxipng_bg.wasm, which it loads from its own folder. The few lines
// of glue below mirror the package's own wasm-bindgen glue for `optimise`.
//
// In:  { id, bytes, level }   a PNG file and the oxipng level (1-6)
// Out: { id, out }            the smaller PNG, or { id, error }
let wasm = null;
let ready = null;
const imports = {
  wbg: {
    __wbindgen_throw: (ptr, len) => {
      throw new Error(new TextDecoder().decode(new Uint8Array(wasm.memory.buffer, ptr >>> 0, len)));
    },
  },
};
const load = () =>
  (ready ??= WebAssembly.instantiateStreaming(fetch(new URL("../squoosh_oxipng_bg.wasm", self.location.href)), imports).then((r) => {
    wasm = r.instance.exports;
  }));

self.onmessage = async ({ data: { id, bytes, level } }) => {
  try {
    await load();
    const ret = wasm.__wbindgen_add_to_stack_pointer(-16);
    try {
      const ptr = wasm.__wbindgen_malloc(bytes.length, 1) >>> 0;
      new Uint8Array(wasm.memory.buffer).set(bytes, ptr);
      wasm.optimise(ret, ptr, bytes.length, level, false, true);
      const i32 = new Int32Array(wasm.memory.buffer);
      const at = i32[ret / 4] >>> 0;
      const len = i32[ret / 4 + 1];
      const out = new Uint8Array(wasm.memory.buffer, at, len).slice();
      wasm.__wbindgen_free(at, len, 1);
      self.postMessage({ id, out }, [out.buffer]);
    } finally {
      wasm.__wbindgen_add_to_stack_pointer(16);
    }
  } catch (e) {
    // A failed run can leave the module broken: the page starts a new worker next time.
    self.postMessage({ id, error: String((e && e.message) || e), broken: true });
  }
};

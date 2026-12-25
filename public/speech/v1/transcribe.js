// This worker only reads same-origin model assets. No audio leaves the worker.
import { pipeline, env } from "./transformers.min.js";
const root = new URL("./", import.meta.url).href;
env.allowLocalModels = true;
env.allowRemoteModels = false;
env.localModelPath = root;
env.backends.onnx.wasm.wasmPaths = root;
env.backends.onnx.wasm.numThreads = 1;
env.backends.onnx.wasm.proxy = false;
// Keep each static asset under the hosting provider's per-file limit.
const get = self.fetch.bind(self);
self.fetch = async (input, opts) => {
  const url = new URL(input instanceof Request ? input.url : input, root);
  if (url.origin !== location.origin) throw Error("Only local assets are supported");
  if (url.href !== root + "whisper/onnx/decoder_model_merged_quantized.onnx") return get(input, opts);
  const parts = await Promise.all(
    ["aa", "ab"].map(async (key) => {
      const res = await get(root + "whisper/onnx/decoder." + key);
      if (!res.ok) throw Error("Missing decoder part");
      return res.blob();
    }),
  );
  const data = new Blob(parts);
  return new Response(data, { headers: { "Content-Length": String(data.size) } });
};
self.onmessage = async ({ data: { samples, language } }) => {
  try {
    const transcribe = await pipeline("automatic-speech-recognition", "whisper", { device: "wasm", dtype: "q8" });
    self.postMessage({ status: "Transcribing on this device…" });
    const result = await transcribe(samples, {
      return_timestamps: true,
      chunk_length_s: 30,
      stride_length_s: 5,
      task: "transcribe",
      ...(language ? { language } : {}),
      chunk_callback: (chunk) => self.postMessage({ status: "Processing audio…" }),
    });
    const duration = samples.length / 16000;
    const cues = (result.chunks || [])
      .map(({ text, timestamp: [a, b] }, i, list) => ({
        start: Math.max(0, a ?? 0),
        end: Math.min(duration, b ?? list[i + 1]?.timestamp[0] ?? duration),
        label: text.trim(),
      }))
      .filter((c) => c.label && c.end > c.start);
    if (!cues.length && result.text.trim()) cues.push({ start: 0, end: duration, label: result.text.trim() });
    self.postMessage({ cues });
  } catch (err) {
    console.error(err);
    self.postMessage({ error: true });
  }
};

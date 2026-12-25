// A one-job worker, like the image text finder. No execution of JavaScript input.
type Reply = { code: string } | { error: string };
export function minifyLocalJs(text: string, keep: boolean, signal?: AbortSignal): Promise<string> {
  signal?.throwIfAborted();
  return new Promise((resolve, reject) => {
    const wk = new Worker(new URL("../../worker.ts", import.meta.url), { type: "module" });
    let settled = false;
    const end = () => {
      if (settled) return false;
      settled = true;
      wk.terminate();
      signal?.removeEventListener("abort", stop);
      return true;
    };
    const stop = () => { if (end()) reject(signal?.reason ?? new DOMException("Aborted", "AbortError")); };
    signal?.addEventListener("abort", stop, { once: true });
    if (signal?.aborted) { stop(); return; }
    wk.onmessage = ({ data }: MessageEvent<Reply>) => {
      if (!end()) return;
      if ("error" in data) reject(new Error(data.error));
      else resolve(data.code);
    };
    wk.onerror = (event) => { if (end()) reject(new Error(event.message || "JavaScript parser worker failed.")); };
    wk.onmessageerror = () => { if (end()) reject(new Error("JavaScript parser worker returned an unreadable result.")); };
    try { wk.postMessage({ job: "jsmin", text, keep }); }
    catch (e) { if (end()) reject(e); }
  });
}

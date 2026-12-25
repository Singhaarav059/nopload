// One job on the site's shared worker entry. No network or execution of input CSS.
export type CssSettings = { text: string; mode: "format" | "minify"; indent: string; sort: boolean; keep: boolean; short: boolean };
type Reply = { code: string } | { error: string };
export function localCss(options: CssSettings, signal?: AbortSignal): Promise<string> {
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
    wk.onerror = (event) => { if (end()) reject(new Error(event.message || "CSS parser worker failed.")); };
    wk.onmessageerror = () => { if (end()) reject(new Error("CSS parser worker returned an unreadable result.")); };
    try { wk.postMessage({ job: "cssfmt", ...options }); }
    catch (e) { if (end()) reject(e); }
  });
}

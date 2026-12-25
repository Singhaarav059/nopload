import { minify } from "terser";
export async function handle({ text, keep }: { text: string; keep: boolean }) {
  try {
    const result = await minify(text, {
      compress: false,
      mangle: false,
      format: { comments: keep ? /^!/ : false, inline_script: false },
    });
    if (result.code === undefined) throw new Error("JavaScript parser produced no output.");
    self.postMessage({ code: result.code });
  } catch (e) {
    const x = e as { message?: string; line?: number; col?: number };
    const message = x?.message ?? String(e);
    self.postMessage({ error: typeof x?.line === "number" && typeof x?.col === "number" ? message + " (line " + x.line + ", column " + (x.col + 1) + ")" : message });
  }
}

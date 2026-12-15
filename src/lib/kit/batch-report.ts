import type { Failure, OutFile } from "./types";
import { sourcePath } from "./source-path";

// Portable local report. Do not include inputs, settings (which can contain
// secrets), error messages (which might quote data), or absolute paths.
export function batchReport(tool: string, input: readonly File[], output: readonly OutFile[], failures: readonly Failure[]) {
  const done = new Map<Blob, { name: string; bytes: number }[]>();
  for (const item of output) {
    if (!item.original) continue;
    let rows = done.get(item.original);
    if (!rows) { rows = []; done.set(item.original, rows); }
    rows.push({ name: item.name.split(/[\\/]/).at(-1) ?? item.name, bytes: item.blob.size });
  }
  const failed = new Set(failures.map((item) => item.original));
  return {
    schema: 1, tool,
    files: input.map((file) => {
      const outputs = done.get(file) ?? [];
      const status = outputs.length ? failed.has(file) ? "partial" : "completed" : failed.has(file) ? "failed" : "unfinished";
      return { source: sourcePath(file) ?? (file.name.split(/[\\/]/).at(-1) ?? file.name), bytes: file.size, status, outputs };
    }),
  };
}

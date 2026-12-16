// Browsers expose directory picker paths, but not paths for files unpacked
// in memory. Keep those paths next to the File, not in its download name.
const sourcePaths = new WeakMap<Blob, string>();

export function relativeSourcePath(value: string): string | undefined {
  if (!value || value.length > 1024 || value.startsWith("/") || /[\\:\x00-\x1f\x7f]/.test(value)) return;
  const parts = value.split("/");
  if (parts.some((part) => !part.trim() || part.startsWith(".") || part.trim() === ".." || part === "__MACOSX")) return;
  return parts.join("/");
}

export function rememberSourcePath(file: File, value: string): File {
  const path = relativeSourcePath(value);
  if (path && path.split("/").at(-1) === file.name) sourcePaths.set(file, path);
  return file;
}

export function sourcePath(file?: Blob): string | undefined {
  if (!file) return;
  const kept = sourcePaths.get(file);
  if (kept) return kept;
  if (!("webkitRelativePath" in file) || !("name" in file)) return;
  const path = relativeSourcePath(String(file.webkitRelativePath));
  return path?.split("/").at(-1) === file.name ? path : undefined;
}

export function sourceFolder(file?: Blob): string | undefined {
  const path = sourcePath(file);
  return path?.includes("/") ? path.slice(0, path.lastIndexOf("/")) : undefined;
}

export type ArchiveInput = { path: string; bytes: Uint8Array };
export function archiveInputs(entries: Record<string, Uint8Array>): ArchiveInput[] {
  const result: ArchiveInput[] = [];
  for (const [raw, bytes] of Object.entries(entries)) {
    const path = relativeSourcePath(raw);
    if (path && bytes.length) result.push({ path, bytes });
  }
  return result;
}

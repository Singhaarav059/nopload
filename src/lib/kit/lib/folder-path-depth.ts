/** Count the most path separators in the browser's folder listing. */
export function maxFolderPathDepth(entries: Iterable<{ path: string }>): number {
  let depth = 0;
  for (const { path } of entries) depth = Math.max(depth, path.split("/").length - 1);
  return depth;
}

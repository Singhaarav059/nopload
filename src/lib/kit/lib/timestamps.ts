// User-entered edit points: seconds, m:ss or h:mm:ss, optionally with a
// fraction on seconds. Don't let parseFloat silently accept trailing junk.
export function editTimestamp(text: string): number | null {
  const parts = text.trim().split(":");
  if (parts.length > 3 || !/^(?:\d+(?:\.\d+)?|\.\d+)$/.test(parts.at(-1) ?? "")) return null;
  if (parts.slice(0, -1).some((part) => !/^\d+$/.test(part))) return null;
  const [first, ...rest] = parts.map(Number);
  if (rest.some((part) => part >= 60)) return null;
  const seconds = rest.reduce((total, part) => total * 60 + part, first);
  return Number.isFinite(seconds) ? seconds : null;
}

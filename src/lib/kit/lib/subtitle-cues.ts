// SRT or WebVTT cues: start, end (seconds) and text.
export function parseSubs(src: string) {
  const t = (s: string) => {
    const m = s.trim().match(/^(?:(\d+):)?(\d+):([0-5]\d)[.,](\d{1,3})(?=\s|$)/);
    return m && +m[2] < 60 ? +(m[1] ?? 0) * 3600 + +m[2] * 60 + +m[3] + +m[4].padEnd(3, "0") / 1000 : NaN;
  };
  return src.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n").split(/\n[ \t]*\n/).map((blk) => {
    const lines = blk.trim().split("\n");
    if (/^(?:WEBVTT|NOTE|STYLE|REGION)(?:\s|$)/.test(lines[0])) return null;
    // A cue may have one identifier line; numeric body lines are content.
    const i = lines[0]?.includes("-->") ? 0 : lines[1]?.includes("-->") ? 1 : -1;
    if (i < 0) return null;
    const [a, b] = lines[i].split("-->").map(t);
    const text = lines.slice(i + 1).join("\n").replace(/<[^>]+>/g, "").trim();
    return Number.isFinite(a) && Number.isFinite(b) && b > a && text ? { a, b, text } : null;
  }).filter((x): x is { a: number; b: number; text: string } => !!x);
}

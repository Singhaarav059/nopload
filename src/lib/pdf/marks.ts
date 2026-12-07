// Styles on part of a paragraph's text (Edit PDF's Edit content tool): letters [from, to) of it
// in a colour of their own, or bold. Kept sorted and apart; a letter has at most one mark.
export type Mark = { from: number; to: number; color?: string; bold?: boolean };
export type MarkStyle = { color?: string; bold?: boolean };

const same = (a: MarkStyle, b: MarkStyle) => a.color === b.color && !!a.bold === !!b.bold;

// The text cut where the style changes, all of it, in order.
export function pieces(marks: Mark[] | undefined, length: number): Mark[] {
  const out: Mark[] = [];
  let at = 0;
  for (const m of marks ?? []) {
    const from = Math.max(at, m.from), to = Math.min(length, m.to);
    if (to <= from) continue;
    if (from > at) out.push({ from: at, to: from });
    out.push({ ...m, from, to });
    at = to;
  }
  if (at < length) out.push({ from: at, to: length });
  return out;
}

function tidy(list: Mark[]): Mark[] | undefined {
  const out: Mark[] = [];
  for (const m of list) {
    if (m.to <= m.from || (!m.color && !m.bold)) continue;
    const last = out[out.length - 1];
    if (last && last.to === m.from && same(last, m)) last.to = m.to;
    else out.push({ from: m.from, to: m.to, ...(m.color ? { color: m.color } : {}), ...(m.bold ? { bold: true } : {}) });
  }
  return out.length ? out : undefined;
}

// [from, to) styled by `p`: what `p` names is set (undefined or false takes it off), the rest stays.
export function setMark(marks: Mark[] | undefined, length: number, from: number, to: number, p: MarkStyle): Mark[] | undefined {
  return tidy(pieces(marks, length).flatMap((m) => {
    const a = Math.max(m.from, Math.min(from, m.to)), b = Math.min(m.to, Math.max(to, m.from));
    if (b <= a) return [m];
    return [{ ...m, to: a }, { ...m, from: a, to: b, ...p }, { ...m, from: b }];
  }));
}

// Whether all of [from, to) is bold, and its colour when it has one throughout.
export function styleOf(marks: Mark[] | undefined, length: number, from: number, to: number): MarkStyle {
  const inside = pieces(marks, length).filter((m) => m.to > from && m.from < to);
  return { bold: inside.length > 0 && inside.every((m) => m.bold), color: inside.length && inside.every((m) => m.color === inside[0].color) ? inside[0].color : undefined };
}

// The marks after the text changed: they keep to their letters. Letters typed inside a marked
// word, or at its end, join it; what's typed over a whole marked word takes its place.
export function moveMarks(marks: Mark[] | undefined, was: string, now: string): Mark[] | undefined {
  if (!marks?.length || was === now) return marks;
  let a = 0;
  while (a < was.length && a < now.length && was[a] === now[a]) a++;
  let s = 0;
  while (s < was.length - a && s < now.length - a && was[was.length - 1 - s] === now[now.length - 1 - s]) s++;
  // Letters taken out can often be read two ways ("two " or "wo t" out of "one two three"): as whole words, when that fits.
  if (now.length - s === a) {
    let k = a, e = was.length - s;
    const starts = () => k === 0 || /\s/.test(was[k - 1]) || marks.some((m) => m.from === k);
    while (!starts() && was[k - 1] === was[e - 1]) { k--; e--; }
    if (starts()) { s += a - k; a = k; }
  }
  const b = was.length - s, end = now.length - s, by = now.length - was.length;
  return tidy(marks.map((m) => ({
    ...m,
    from: m.from <= a ? m.from : m.from >= b ? m.from + by : end,
    to: m.to < a ? m.to : m.to >= b ? m.to + by : a,
  })));
}

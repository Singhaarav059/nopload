// Shortens an SVG path for the page: relative commands after the first move,
// one decimal, no leading zeros, separators only where a number needs one.
// Each path starts with an absolute M, so paths can be joined end to end.
const NUM = /-?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/gi;
const ARGS: Record<string, number> = { M: 2, L: 2, H: 1, V: 1, C: 6, S: 4, Q: 4, T: 2, A: 7, Z: 0 };

const rd = (n: number) => Math.round(n * 10) / 10;
const r1 = (n: number) => {
  const v = rd(n);
  const s = String(Object.is(v, -0) ? 0 : v);
  return s.replace(/^(-?)0\./, "$1.");
};

export function mini(d: string): string {
  const out: string[] = [];
  let x = 0, y = 0, sx = 0, sy = 0, first = true;
  const re = /([MmLlHhVvCcSsQqTtAaZz])([^MmLlHhVvCcSsQqTtAaZz]*)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(d))) {
    const c = m[1], U = c.toUpperCase(), rel = c !== U;
    const n = (m[2].match(NUM) ?? []).map(Number);
    if (U === "Z") { out.push("z"); x = sx; y = sy; continue; }
    const k = ARGS[U];
    for (let i = 0; i + k <= n.length; i += k) {
      const a = n.slice(i, i + k);
      const cmd = U === "M" && i > 0 ? "L" : U; // extra pairs after M are lines
      const ox = rel ? x : 0, oy = rel ? y : 0;
      let ax: number, ay: number; // absolute end point
      let parts: number[];
      if (cmd === "H") { ax = a[0] + ox; ay = y; parts = [ax - x]; }
      else if (cmd === "V") { ax = x; ay = a[0] + oy; parts = [ay - y]; }
      else if (cmd === "A") { ax = a[5] + ox; ay = a[6] + oy; parts = [a[0], a[1], a[2], a[3], a[4], ax - x, ay - y]; }
      else {
        const abs = a.map((v, j) => v + (j % 2 ? oy : ox));
        ax = abs[abs.length - 2]; ay = abs[abs.length - 1];
        parts = abs.map((v, j) => v - (j % 2 ? y : x));
      }
      if (first && cmd === "M") { ax = rd(ax); ay = rd(ay); out.push("M" + join([ax, ay])); first = false; }
      else {
        parts = parts.map(rd);
        out.push(cmd.toLowerCase() + join(parts));
        // the next point is where the rounded numbers land, so errors don't add up
        if (cmd === "H") ax = x + parts[0];
        else if (cmd === "V") ay = y + parts[0];
        else { ax = x + parts[parts.length - 2]; ay = y + parts[parts.length - 1]; }
      }
      x = ax; y = ay;
      if (cmd === "M") { sx = x; sy = y; }
    }
  }
  return out.join("");
}

function join(ns: number[]) {
  let s = "";
  for (const n of ns) {
    const t = r1(n);
    if (s && !(t.startsWith("-") || (t.startsWith(".") && /\.\d*$/.test(s.slice(s.search(/[-\d.]*$/)))))) s += " ";
    s += t;
  }
  return s;
}

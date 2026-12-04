// A pen that draws simple shapes the way a hand does: lines bow a little,
// corners don't quite meet, circles overshoot where they close. Seeded, so a
// tool's icon is the same on the server and in the browser, and on every visit.
// Shapes are on a 48-unit square; the output is SVG path data.

export type Op =
  | ["r", number, number, number, number, number?] // rect x y w h radius
  | ["l", ...number[]] // open polyline x1 y1 x2 y2 …
  | ["p", ...number[]] // closed polygon
  | ["c", number, number, number] // circle cx cy r
  | ["e", number, number, number, number] // ellipse cx cy rx ry
  | ["a", number, number, number, number, number] // arc cx cy r from° to° (clockwise, 0° = right)
  | ["d", string] // a path drawn by hand already, used as is
  | ["o", number, number, number?] // a dot, filled with ink
  | ["R", number, number, number, number] // a filled ink block
  | ["t", number, number, string, number, string?]; // text x y text size font

export type Place = { x: number; y: number; s: number };
const ID: Place = { x: 0, y: 0, s: 1 };

export function rng(seed: string) {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 16777619);
  return () => {
    h = Math.imul(h ^ (h >>> 15), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    return ((h ^= h >>> 16) >>> 0) / 4294967296;
  };
}

const f = (n: number) => String(Math.round(n * 10) / 10);

export type Drawn = { ink: string; dots: string; text: { x: number; y: number; t: string; s: number; font?: string }[] };

/** draws ops with a hand's wobble (amount 0 = exact) */
export function draw(ops: Op[], rand: () => number, at: Place = ID, wobble = 1): Drawn {
  const j = (a: number) => (rand() - 0.5) * 2 * a * wobble;
  const X = (x: number) => at.x + x * at.s;
  const Y = (y: number) => at.y + y * at.s;
  let ink = "";
  let dots = "";
  const text: Drawn["text"] = [];

  // a stroke from a to b, bowed by a hair and starting a touch off
  const seg = (ax: number, ay: number, bx: number, by: number, move: boolean) => {
    const dx = bx - ax, dy = by - ay;
    const len = Math.hypot(dx, dy) || 1;
    const nx = -dy / len, ny = dx / len;
    const bow = j(Math.min(0.9, 0.18 + len * 0.025));
    const c1x = ax + dx / 3 + nx * bow, c1y = ay + dy / 3 + ny * bow;
    const c2x = ax + (2 * dx) / 3 + nx * bow * 0.6, c2y = ay + (2 * dy) / 3 + ny * bow * 0.6;
    return `${move ? `M${f(ax + j(0.25))} ${f(ay + j(0.25))}` : ""}C${f(c1x)} ${f(c1y)} ${f(c2x)} ${f(c2y)} ${f(bx + j(0.2))} ${f(by + j(0.2))}`;
  };
  const poly = (pts: number[], closed: boolean) => {
    const P: [number, number][] = [];
    for (let i = 0; i < pts.length; i += 2) P.push([X(pts[i]), Y(pts[i + 1])]);
    if (closed) P.push(P[0]);
    let d = "";
    for (let i = 1; i < P.length; i++) d += seg(P[i - 1][0], P[i - 1][1], P[i][0], P[i][1], i === 1);
    return d;
  };
  // a circle or arc in four-ish bezier pieces, radius breathing a little
  const ellipse = (cx: number, cy: number, rx: number, ry: number, from: number, to: number) => {
    const n = Math.max(2, Math.ceil(Math.abs(to - from) / 80));
    const step = (to - from) / n;
    const k = (4 / 3) * Math.tan(((step * Math.PI) / 180) / 4);
    let d = "";
    let prev: [number, number] | null = null;
    for (let i = 0; i <= n; i++) {
      const a = ((from + step * i) * Math.PI) / 180;
      const w = 1 + j(0.035);
      const px = X(cx + Math.cos(a) * rx * w), py = Y(cy + Math.sin(a) * ry * w);
      if (!prev) d += `M${f(px)} ${f(py)}`;
      else {
        const a0 = ((from + step * (i - 1)) * Math.PI) / 180;
        const c1x = prev[0] - Math.sin(a0) * rx * at.s * k, c1y = prev[1] + Math.cos(a0) * ry * at.s * k;
        const c2x = px + Math.sin(a) * rx * at.s * k, c2y = py - Math.cos(a) * ry * at.s * k;
        d += `C${f(c1x)} ${f(c1y)} ${f(c2x)} ${f(c2y)} ${f(px)} ${f(py)}`;
      }
      prev = [px, py];
    }
    return d;
  };
  const rect = (x: number, y: number, w: number, h: number, r = 0) => {
    r = Math.min(r, w / 2, h / 2);
    if (!r) return poly([x, y, x + w, y, x + w, y + h, x, y + h], true);
    const L = (ax: number, ay: number, bx: number, by: number, m = false) => seg(X(ax), Y(ay), X(bx), Y(by), m);
    const Q = (cx: number, cy: number, bx: number, by: number) => `Q${f(X(cx) + j(0.3))} ${f(Y(cy) + j(0.3))} ${f(X(bx))} ${f(Y(by))}`;
    // starts on the top edge and runs a little past where it began
    return (
      L(x + r, y, x + w - r, y, true) + Q(x + w, y, x + w, y + r) +
      L(x + w, y + r, x + w, y + h - r) + Q(x + w, y + h, x + w - r, y + h) +
      L(x + w - r, y + h, x + r, y + h) + Q(x, y + h, x, y + h - r) +
      L(x, y + h - r, x, y + r) + Q(x, y, x + r + 0.8, y + j(0.35))
    );
  };

  for (const op of ops) {
    switch (op[0]) {
      case "r": ink += rect(op[1], op[2], op[3], op[4], op[5]); break;
      case "l": ink += poly(op.slice(1) as number[], false); break;
      case "p": ink += poly(op.slice(1) as number[], true); break;
      case "c": { const s = rand() * 360; ink += ellipse(op[1], op[2], op[3], op[3], s, s + 372); break; }
      case "e": { const s = rand() * 360; ink += ellipse(op[1], op[2], op[3], op[4], s, s + 370); break; }
      case "a": ink += ellipse(op[1], op[2], op[3], op[3], op[4], op[5]); break;
      case "d": ink += at.s === 1 && !at.x && !at.y ? op[1] : moveD(op[1], at); break;
      case "o": { const r = (op[3] ?? 1.35) * Math.sqrt(at.s); dots += `M${f(X(op[1]) - r)} ${f(Y(op[2]))}a${f(r)} ${f(r)} 0 1 0 ${f(2 * r)} 0a${f(r)} ${f(r)} 0 1 0 ${f(-2 * r)} 0z`; break; }
      case "R": dots += `M${f(X(op[1]))} ${f(Y(op[2]))}h${f(op[3] * at.s)}v${f(op[4] * at.s)}h${f(-op[3] * at.s)}z`; break;
      case "t": text.push({ x: X(op[1]), y: Y(op[2]), t: op[3], s: op[4] * at.s, font: op[5] }); break;
    }
  }
  return { ink, dots, text };
}

/** closed outlines for the colour behind the ink (no wobble: it's a print layer) */
export function fill(ops: Op[], at: Place = ID) {
  const flat = () => 0.5;
  let d = "";
  for (const op of ops) {
    if (op[0] === "d") d += at.s === 1 && !at.x && !at.y ? op[1] : moveD(op[1], at);
    else if (op[0] === "o" || op[0] === "t" || op[0] === "R") continue;
    else d += draw([op], flat, at, 0).ink + (op[0] === "l" ? "" : "Z");
  }
  return d;
}

// Moves and scales a hand-written path. Only absolute M L H V C S Q T A Z and
// their relative forms with plain numbers, which is all the glyphs use.
function moveD(d: string, at: Place) {
  const out: string[] = [];
  const re = /([MLHVCSQTAZmlhvcsqtaz])([^MLHVCSQTAZmlhvcsqtaz]*)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(d))) {
    const c = m[1];
    const n = (m[2].match(/-?\d*\.?\d+(?:e-?\d+)?/g) ?? []).map(Number);
    const abs = c === c.toUpperCase();
    const sx = (v: number) => f(abs ? at.x + v * at.s : v * at.s);
    const sy = (v: number) => f(abs ? at.y + v * at.s : v * at.s);
    const U = c.toUpperCase();
    let args: string[] = [];
    if (U === "H") args = n.map(sx);
    else if (U === "V") args = n.map(sy);
    else if (U === "A") for (let i = 0; i < n.length; i += 7) args.push(f(n[i] * at.s), f(n[i + 1] * at.s), String(n[i + 2]), String(n[i + 3]), String(n[i + 4]), sx(n[i + 5]), sy(n[i + 6]));
    else args = n.map((v, i) => (i % 2 ? sy(v) : sx(v)));
    out.push(c + args.join(" "));
  }
  return out.join("");
}

// Text on a circle (a banner's curved name, a badge's ring), between the picture and the strip
// it unrolls to. The strip is the circle's band laid straight: `dx` along the circle (its
// length at radius R), `dy` down across it. dx = 0 is the circle's point at angle `a` (radians,
// clockwise from straight up); dy = 0 is radius R.
//
// R is signed: over 0, the centre is below the text (a frown, letters' tops outward, as on a
// banner); under 0, above it (a smile, tops toward the centre). One formula serves both:
//   X = cx + (R − dy)·sin(a + dx/R),   Y = cy − (R − dy)·cos(a + dx/R)
export type Circle = { cx: number; cy: number; R: number; a?: number };

export function bendPt(c: Circle, dx: number, dy: number): [number, number] {
  const t = (c.a ?? 0) + dx / c.R, r = c.R - dy;
  return [c.cx + r * Math.sin(t), c.cy - r * Math.cos(t)];
}

export function unbendPt(c: Circle, X: number, Y: number): [number, number] {
  const vx = X - c.cx, vy = Y - c.cy, h = Math.hypot(vx, vy);
  // The angle of the point as the formula has it, kept within half a turn of `a`.
  let t = c.R > 0 ? Math.atan2(vx, -vy) : Math.atan2(-vx, vy);
  const a = c.a ?? 0;
  while (t - a > Math.PI) t -= 2 * Math.PI;
  while (t - a < -Math.PI) t += 2 * Math.PI;
  return [(t - a) * c.R, c.R > 0 ? c.R - h : c.R + h];
}

// A circle through points: least squares on x² + y² + Dx + Ey + F = 0 (Kåsa), with the root
// mean square of the points' distances from it.
export function fitCircle(xs: number[], ys: number[]): { cx: number; cy: number; r: number; err: number } | null {
  const n = xs.length;
  if (n < 3) return null;
  const mx = xs.reduce((s, v) => s + v, 0) / n, my = ys.reduce((s, v) => s + v, 0) / n;
  let suu = 0, svv = 0, suv = 0, suuu = 0, svvv = 0, suvv = 0, svuu = 0;
  for (let i = 0; i < n; i++) {
    const u = xs[i] - mx, v = ys[i] - my;
    suu += u * u; svv += v * v; suv += u * v; suuu += u * u * u; svvv += v * v * v; suvv += u * v * v; svuu += v * u * u;
  }
  const det = suu * svv - suv * suv;
  if (Math.abs(det) < 1e-9) return null;
  const b1 = (suuu + suvv) / 2, b2 = (svvv + svuu) / 2;
  const uc = (b1 * svv - b2 * suv) / det, vc = (b2 * suu - b1 * suv) / det;
  const r = Math.sqrt(uc * uc + vc * vc + (suu + svv) / n);
  const cx = uc + mx, cy = vc + my;
  let e = 0;
  for (let i = 0; i < n; i++) { const d = Math.hypot(xs[i] - cx, ys[i] - cy) - r; e += d * d; }
  return { cx, cy, r, err: Math.sqrt(e / n) };
}

// The straight line through points (principal axis), with the RMS distance from it.
export function fitLineErr(xs: number[], ys: number[]): number {
  const n = xs.length;
  const mx = xs.reduce((s, v) => s + v, 0) / n, my = ys.reduce((s, v) => s + v, 0) / n;
  let sxx = 0, syy = 0, sxy = 0;
  for (let i = 0; i < n; i++) { const u = xs[i] - mx, v = ys[i] - my; sxx += u * u; syy += v * v; sxy += u * v; }
  const tr = sxx + syy, dt = sxx * syy - sxy * sxy, small = tr / 2 - Math.sqrt(Math.max(0, tr * tr / 4 - dt));
  return Math.sqrt(Math.max(0, small) / n);
}

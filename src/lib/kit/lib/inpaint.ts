// Filling a hole in a picture from what is around it (inpainting), on plain pixels so it
// runs in a worker (inpaint-worker.ts) or in Node.
//
// Two methods, chosen from the pixels round the hole:
// - smooth: the hole is solved as a membrane stretched over its edge (a harmonic fill, the
//   Laplace equation, Gauss–Seidel on a pyramid so it settles fast). Flat colours come out
//   flat and gradients stay gradients, exactly: what a screenshot's backgrounds need. Grain
//   measured round the hole is added back, so a photo's smooth sky doesn't look painted.
// - patch: texture is copied in from the rest of the region, patch by patch (Wexler,
//   Shechtman & Irani's space-time completion with Barnes et al.'s PatchMatch to find the
//   patches), coarse to fine, so grass, wood, fabric and lines carry on through the hole.
//
// `mask`: one byte a pixel, non-zero where the picture is to be filled.

export type InpaintMethod = "auto" | "smooth" | "patch";

const clamp255 = (v: number) => (v < 0 ? 0 : v > 255 ? 255 : v);

// ---------- choosing ----------

// How busy the picture is just outside the hole: the trimmed mean of the gradient, and
// the grain (the spread of the Laplacian), over known pixels within `r` of the hole.
export function ringStats(px: Uint8ClampedArray, w: number, h: number, mask: Uint8Array, r = 6) {
  const dist = distanceOut(mask, w, h, r + 1);
  const grads: number[] = [], lap: number[] = [];
  const lum = (i: number) => 0.299 * px[i * 4] + 0.587 * px[i * 4 + 1] + 0.114 * px[i * 4 + 2];
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const i = y * w + x, d = dist[i];
    if (mask[i] || d === 0 || d > r) continue;
    if (mask[i + 1] || mask[i - 1] || mask[i + w] || mask[i - w]) continue;
    const c = lum(i), gx = lum(i + 1) - lum(i - 1), gy = lum(i + w) - lum(i - w);
    grads.push(Math.hypot(gx, gy) / 2);
    lap.push(Math.abs(4 * c - lum(i + 1) - lum(i - 1) - lum(i + w) - lum(i - w)));
  }
  if (!grads.length) return { texture: 0, grain: 0, n: 0 };
  grads.sort((a, b) => a - b); lap.sort((a, b) => a - b);
  const keep = grads.slice(0, Math.max(1, Math.floor(grads.length * 0.9)));
  const texture = keep.reduce((s, v) => s + v, 0) / keep.length;
  // The median absolute Laplacian of pure noise of spread σ is about 3σ (4σ·0.6745·√(1+4·(1/4))).
  const grain = lap[lap.length >> 1] / 3;
  return { texture, grain, n: grads.length };
}

// Chessboard distance (in pixels, up to `cap`) from each known pixel to the hole; 0 inside it.
function distanceOut(mask: Uint8Array, w: number, h: number, cap: number) {
  const d = new Uint8Array(w * h).fill(cap);
  for (let i = 0; i < d.length; i++) if (mask[i]) d[i] = 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x;
    if (!d[i]) continue;
    let v = d[i];
    if (x) v = Math.min(v, d[i - 1] + 1);
    if (y) v = Math.min(v, d[i - w] + 1, x ? d[i - w - 1] + 1 : cap, x < w - 1 ? d[i - w + 1] + 1 : cap);
    d[i] = v;
  }
  for (let y = h - 1; y >= 0; y--) for (let x = w - 1; x >= 0; x--) {
    const i = y * w + x;
    if (!d[i]) continue;
    let v = d[i];
    if (x < w - 1) v = Math.min(v, d[i + 1] + 1);
    if (y < h - 1) v = Math.min(v, d[i + w] + 1, x < w - 1 ? d[i + w + 1] + 1 : cap, x ? d[i + w - 1] + 1 : cap);
    d[i] = v;
  }
  return d;
}

export function inpaint(px: Uint8ClampedArray, w: number, h: number, mask: Uint8Array, method: InpaintMethod = "auto", seed = 1): Uint8ClampedArray {
  let any = false;
  for (let i = 0; i < mask.length; i++) if (mask[i]) { any = true; break; }
  if (!any) return new Uint8ClampedArray(px);
  const stats = ringStats(px, w, h, mask);
  const use = method !== "auto" ? method : stats.texture < 3.2 || stats.n < 24 ? "smooth" : "patch";
  if (use === "smooth") {
    const out = harmonic(px, w, h, mask);
    if (stats.grain > 1.1) grain(out, w, h, mask, Math.min(12, stats.grain), seed);
    return out;
  }
  return patchFill(px, w, h, mask, seed);
}

// ---------- smooth: a membrane over the hole ----------

type Level = { w: number; h: number; v: Float32Array; known: Uint8Array };

function harmonicLevels(px: Uint8ClampedArray, w: number, h: number, mask: Uint8Array): Level[] {
  const v = new Float32Array(w * h * 4), known = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) { known[i] = mask[i] ? 0 : 1; for (let c = 0; c < 4; c++) v[i * 4 + c] = px[i * 4 + c]; }
  const levels: Level[] = [{ w, h, v, known }];
  // Halving: a coarse pixel is known when any of its four is, with their average.
  while (true) {
    const a = levels[levels.length - 1];
    let holes = 0;
    for (let i = 0; i < a.known.length; i++) if (!a.known[i]) holes++;
    if (!holes || a.w <= 4 || a.h <= 4) break;
    const W = Math.ceil(a.w / 2), H = Math.ceil(a.h / 2), nv = new Float32Array(W * H * 4), nk = new Uint8Array(W * H);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      let n = 0;
      const s = [0, 0, 0, 0];
      for (let dy = 0; dy < 2; dy++) for (let dx = 0; dx < 2; dx++) {
        const X = 2 * x + dx, Y = 2 * y + dy;
        if (X >= a.w || Y >= a.h) continue;
        const j = Y * a.w + X;
        if (!a.known[j]) continue;
        n++;
        for (let c = 0; c < 4; c++) s[c] += a.v[j * 4 + c];
      }
      const i = y * W + x;
      if (n) { nk[i] = 1; for (let c = 0; c < 4; c++) nv[i * 4 + c] = s[c] / n; }
    }
    levels.push({ w: W, h: H, v: nv, known: nk });
  }
  return levels;
}

// Red-black Gauss–Seidel with over-relaxation on the unknown pixels.
function relax(L: Level, iters: number) {
  const { w, h, v, known } = L, om = 1.8;
  const idx: number[] = [];
  for (let i = 0; i < known.length; i++) if (!known[i]) idx.push(i);
  if (!idx.length) return;
  const red = idx.filter((i) => ((i % w) + Math.floor(i / w)) % 2 === 0), black = idx.filter((i) => ((i % w) + Math.floor(i / w)) % 2 === 1);
  for (let it = 0; it < iters; it++) for (const set of [red, black]) for (const i of set) {
    const x = i % w, y = (i - x) / w;
    const l = x ? i - 1 : i + 1, r = x < w - 1 ? i + 1 : i - 1, u = y ? i - w : i + w, d = y < h - 1 ? i + w : i - w;
    for (let c = 0; c < 4; c++) {
      const avg = (v[l * 4 + c] + v[r * 4 + c] + v[u * 4 + c] + v[d * 4 + c]) / 4;
      v[i * 4 + c] += om * (avg - v[i * 4 + c]);
    }
  }
}

export function harmonic(px: Uint8ClampedArray, w: number, h: number, mask: Uint8Array): Uint8ClampedArray {
  const levels = harmonicLevels(px, w, h, mask);
  const top = levels[levels.length - 1];
  // The coarsest level: unknowns start at the mean of the known.
  {
    const s = [0, 0, 0, 0];
    let n = 0;
    for (let i = 0; i < top.known.length; i++) if (top.known[i]) { n++; for (let c = 0; c < 4; c++) s[c] += top.v[i * 4 + c]; }
    for (let i = 0; i < top.known.length; i++) if (!top.known[i]) for (let c = 0; c < 4; c++) top.v[i * 4 + c] = n ? s[c] / n : 0;
    relax(top, 200);
  }
  for (let li = levels.length - 2; li >= 0; li--) {
    const a = levels[li], b = levels[li + 1];
    // Bilinear from the coarser solution into the unknowns, then a few sweeps.
    for (let y = 0; y < a.h; y++) for (let x = 0; x < a.w; x++) {
      const i = y * a.w + x;
      if (a.known[i]) continue;
      const fx = Math.min(b.w - 1, Math.max(0, (x - 0.5) / 2)), fy = Math.min(b.h - 1, Math.max(0, (y - 0.5) / 2));
      const x0 = Math.floor(fx), y0 = Math.floor(fy), x1 = Math.min(b.w - 1, x0 + 1), y1 = Math.min(b.h - 1, y0 + 1), tx = fx - x0, ty = fy - y0;
      for (let c = 0; c < 4; c++) {
        const p = (X: number, Y: number) => b.v[(Y * b.w + X) * 4 + c];
        a.v[i * 4 + c] = (p(x0, y0) * (1 - tx) + p(x1, y0) * tx) * (1 - ty) + (p(x0, y1) * (1 - tx) + p(x1, y1) * tx) * ty;
      }
    }
    relax(a, li === 0 ? 60 : 40);
  }
  const out = new Uint8ClampedArray(px);
  const v = levels[0].v;
  for (let i = 0; i < w * h; i++) if (mask[i]) for (let c = 0; c < 4; c++) out[i * 4 + c] = clamp255(Math.round(v[i * 4 + c]));
  return out;
}

// Grain like the picture's own, so a filled place isn't smoother than around it.
function grain(out: Uint8ClampedArray, w: number, h: number, mask: Uint8Array, sigma: number, seed: number) {
  let s = seed >>> 0 || 1;
  const rnd = () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return ((s >>> 0) % 1e6) / 1e6; };
  for (let i = 0; i < w * h; i++) {
    if (!mask[i]) continue;
    // Box–Muller; the same noise on all three channels (luminance grain).
    const n = Math.sqrt(-2 * Math.log(rnd() + 1e-9)) * Math.cos(2 * Math.PI * rnd()) * sigma;
    for (let c = 0; c < 3; c++) out[i * 4 + c] = clamp255(out[i * 4 + c] + n);
  }
}

// ---------- patch: texture carried through the hole ----------

const P = 3; // patch radius: 7 × 7 patches

type Img = { w: number; h: number; d: Float32Array; hole: Uint8Array };

function down(a: Img): Img {
  const w = Math.max(1, Math.ceil(a.w / 2)), h = Math.max(1, Math.ceil(a.h / 2)), d = new Float32Array(w * h * 4), hole = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let n = 0, holes = 0;
    const s = [0, 0, 0, 0];
    for (let dy = 0; dy < 2; dy++) for (let dx = 0; dx < 2; dx++) {
      const X = 2 * x + dx, Y = 2 * y + dy;
      if (X >= a.w || Y >= a.h) continue;
      const j = Y * a.w + X;
      if (a.hole[j]) { holes++; continue; }
      n++;
      for (let c = 0; c < 4; c++) s[c] += a.d[j * 4 + c];
    }
    const i = y * w + x;
    // A coarse pixel is a hole if any of its four is (the hole doesn't shrink away).
    hole[i] = holes ? 1 : 0;
    if (n) for (let c = 0; c < 4; c++) d[i * 4 + c] = s[c] / n;
  }
  return { w, h, d, hole };
}

function patchFill(px: Uint8ClampedArray, w: number, h: number, mask: Uint8Array, seed: number): Uint8ClampedArray {
  const base: Img = { w, h, d: new Float32Array(w * h * 4), hole: new Uint8Array(w * h) };
  for (let i = 0; i < w * h; i++) { base.hole[i] = mask[i] ? 1 : 0; for (let c = 0; c < 4; c++) base.d[i * 4 + c] = px[i * 4 + c]; }
  const pyr: Img[] = [base];
  // Down until the hole is a few patches across (or the picture is small).
  while (true) {
    const a = pyr[pyr.length - 1];
    if (Math.min(a.w, a.h) < 4 * (2 * P + 1)) break;
    let hx0 = a.w, hx1 = -1, hy0 = a.h, hy1 = -1;
    for (let y = 0; y < a.h; y++) for (let x = 0; x < a.w; x++) if (a.hole[y * a.w + x]) { if (x < hx0) hx0 = x; if (x > hx1) hx1 = x; if (y < hy0) hy0 = y; if (y > hy1) hy1 = y; }
    if (hx1 < 0 || Math.min(hx1 - hx0, hy1 - hy0) < 2 * P + 1) break;
    pyr.push(down(a));
  }
  let s = seed >>> 0 || 7;
  const rnd = () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return (s >>> 0) / 4294967296; };

  // The coarsest level starts from the smooth fill.
  const top = pyr[pyr.length - 1];
  {
    const tmp = new Uint8ClampedArray(top.w * top.h * 4), m = new Uint8Array(top.w * top.h);
    for (let i = 0; i < top.w * top.h; i++) { m[i] = top.hole[i]; for (let c = 0; c < 4; c++) tmp[i * 4 + c] = top.d[i * 4 + c]; }
    const f = harmonic(tmp, top.w, top.h, m);
    for (let i = 0; i < top.w * top.h; i++) if (top.hole[i]) for (let c = 0; c < 4; c++) top.d[i * 4 + c] = f[i * 4 + c];
  }

  let nnf: Int32Array | null = null;
  for (let li = pyr.length - 1; li >= 0; li--) {
    const L = pyr[li];
    const { w: W, h: H } = L;
    // Where a source patch may come from: wholly inside the picture and wholly known.
    const valid = new Uint8Array(W * H);
    const srcs: number[] = [];
    for (let y = P; y < H - P; y++) for (let x = P; x < W - P; x++) {
      let ok = 1;
      for (let dy = -P; dy <= P && ok; dy++) for (let dx = -P; dx <= P; dx++) if (L.hole[(y + dy) * W + x + dx]) { ok = 0; break; }
      if (ok) { valid[y * W + x] = 1; srcs.push(y * W + x); }
    }
    if (!srcs.length) break; // nothing to copy from: the smooth fill stays
    // The patches to fill: every centre whose patch touches the hole.
    const targets: number[] = [];
    const isT = new Uint8Array(W * H);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      let t = 0;
      for (let dy = -P; dy <= P && !t; dy++) for (let dx = -P; dx <= P; dx++) {
        const X = x + dx, Y = y + dy;
        if (X >= 0 && Y >= 0 && X < W && Y < H && L.hole[Y * W + X]) { t = 1; break; }
      }
      if (t) { targets.push(y * W + x); isT[y * W + x] = 1; }
    }
    // The map from each target to its source, carried up from the coarser level or random.
    const map = new Int32Array(W * H).fill(-1);
    const prev = nnf, PW = li < pyr.length - 1 ? pyr[li + 1].w : 0, PH = li < pyr.length - 1 ? pyr[li + 1].h : 0;
    const snap = (x: number, y: number) => {
      x = Math.max(P, Math.min(W - 1 - P, x)); y = Math.max(P, Math.min(H - 1 - P, y));
      const i = y * W + x;
      return valid[i] ? i : srcs[Math.floor(rnd() * srcs.length)];
    };
    for (const t of targets) {
      const x = t % W, y = (t - x) / W;
      if (prev) {
        const px0 = Math.min(PW - 1, x >> 1), py0 = Math.min(PH - 1, y >> 1), q = prev[py0 * PW + px0];
        if (q >= 0) { const qx = q % PW, qy = (q - qx) / PW; map[t] = snap(qx * 2 + (x & 1), qy * 2 + (y & 1)); continue; }
      }
      map[t] = srcs[Math.floor(rnd() * srcs.length)];
    }
    const cost = new Float32Array(W * H).fill(Infinity);
    const d = L.d;
    const ssd = (t: number, q: number, best: number) => {
      const tx = t % W, ty = (t - tx) / W, qx = q % W, qy = (q - qx) / W;
      let sum = 0;
      for (let dy = -P; dy <= P; dy++) {
        const Y = ty + dy;
        if (Y < 0 || Y >= H) continue;
        for (let dx = -P; dx <= P; dx++) {
          const X = tx + dx;
          if (X < 0 || X >= W) continue;
          const a = (Y * W + X) * 4, b = ((qy + dy) * W + qx + dx) * 4;
          // Known pixels count more: they're certain, the hole's are a guess.
          const k = L.hole[Y * W + X] ? 1 : 2;
          const e0 = d[a] - d[b], e1 = d[a + 1] - d[b + 1], e2 = d[a + 2] - d[b + 2], e3 = d[a + 3] - d[b + 3];
          sum += k * (e0 * e0 + e1 * e1 + e2 * e2 + e3 * e3 * 0.5);
        }
        if (sum > best) return sum;
      }
      return sum;
    };
    const iters = li === 0 ? 3 : Math.min(8, 4 + (pyr.length - 1 - li));
    for (let it = 0; it < iters; it++) {
      for (const t of targets) cost[t] = ssd(t, map[t], Infinity);
      // PatchMatch: propagate good matches from neighbours, then search round the best.
      for (let pass = 0; pass < 2; pass++) {
        const fwd = (it + pass) % 2 === 0, step = fwd ? 1 : -1;
        for (let n = 0; n < targets.length; n++) {
          const t = targets[fwd ? n : targets.length - 1 - n];
          const x = t % W;
          const nbrs = [x - step >= 0 && x - step < W ? t - step : -1, t - step * W];
          for (const nb of nbrs) {
            if (nb < 0 || nb >= W * H || !isT[nb] || map[nb] < 0) continue;
            const c = map[nb] + (t - nb), cx = c % W, cy = (c - cx) / W;
            if (c < 0 || c >= W * H || !valid[c] || Math.abs(cx - (map[nb] % W) - (t % W - nb % W)) > 1 || cy < 0) continue;
            const e = ssd(t, c, cost[t]);
            if (e < cost[t]) { cost[t] = e; map[t] = c; }
          }
          let r = Math.max(W, H);
          const bx = map[t] % W, by = (map[t] - bx) / W;
          while (r >= 1) {
            const cx = Math.round(bx + (rnd() * 2 - 1) * r), cy = Math.round(by + (rnd() * 2 - 1) * r);
            if (cx >= P && cy >= P && cx < W - P && cy < H - P) {
              const c = cy * W + cx;
              if (valid[c]) { const e = ssd(t, c, cost[t]); if (e < cost[t]) { cost[t] = e; map[t] = c; } }
            }
            r = Math.floor(r / 2);
          }
        }
      }
      // Voting: each hole pixel is the weighted mean of what the patches over it bring.
      const acc = new Float32Array(W * H * 4), wsum = new Float32Array(W * H);
      const cs: number[] = [];
      for (const t of targets) cs.push(cost[t]);
      cs.sort((a, b) => a - b);
      const sig2 = Math.max(1, cs[Math.floor(cs.length * 0.75)] || 1);
      for (const t of targets) {
        const q = map[t], tx = t % W, ty = (t - tx) / W, qx = q % W, qy = (q - qx) / W;
        const wt = Math.exp(-cost[t] / (2 * sig2)) + 1e-6;
        for (let dy = -P; dy <= P; dy++) {
          const Y = ty + dy;
          if (Y < 0 || Y >= H) continue;
          for (let dx = -P; dx <= P; dx++) {
            const X = tx + dx;
            if (X < 0 || X >= W) continue;
            const j = Y * W + X;
            if (!L.hole[j]) continue;
            const b = ((qy + dy) * W + qx + dx) * 4;
            wsum[j] += wt;
            acc[j * 4] += wt * d[b]; acc[j * 4 + 1] += wt * d[b + 1]; acc[j * 4 + 2] += wt * d[b + 2]; acc[j * 4 + 3] += wt * d[b + 3];
          }
        }
      }
      for (let j = 0; j < W * H; j++) if (L.hole[j] && wsum[j] > 0) for (let c = 0; c < 4; c++) d[j * 4 + c] = acc[j * 4 + c] / wsum[j];
    }
    nnf = map;
    // The next finer level starts from this one: its hole pixels from the upsampled result.
    if (li > 0) {
      const F = pyr[li - 1];
      for (let y = 0; y < F.h; y++) for (let x = 0; x < F.w; x++) {
        const j = y * F.w + x;
        if (!F.hole[j]) continue;
        const sx = Math.min(W - 1, x >> 1), sy = Math.min(H - 1, y >> 1), i = sy * W + sx;
        for (let c = 0; c < 4; c++) F.d[j * 4 + c] = d[i * 4 + c];
      }
    }
  }
  const out = new Uint8ClampedArray(px);
  for (let i = 0; i < w * h; i++) if (mask[i]) for (let c = 0; c < 4; c++) out[i * 4 + c] = clamp255(Math.round(base.d[i * 4 + c]));
  return out;
}

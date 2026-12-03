// Loudness as streaming services and broadcasters measure it (ITU-R BS.1770-4,
// EBU R128): integrated loudness in LUFS, loudness range (LRA), short-term and
// momentary maximum, and true peak (4× oversampled), plus a look-ahead limiter
// so a loudness target never pushes peaks past a ceiling.

// K-weighting: a high shelf (+4 dB above ~1.5 kHz) then a high pass (~38 Hz),
// with the coefficients derived for any sample rate (as in libebur128).
function kFilters(rate: number) {
  const G = 3.999843853973347;
  let f0 = 1681.974450955533, Q = 0.7071752369554196;
  let K = Math.tan((Math.PI * f0) / rate);
  const Vh = 10 ** (G / 20), Vb = Vh ** 0.4996667741545416, a0 = 1 + K / Q + K * K;
  const shelf = { b: [(Vh + (Vb * K) / Q + K * K) / a0, (2 * (K * K - Vh)) / a0, (Vh - (Vb * K) / Q + K * K) / a0], a: [(2 * (K * K - 1)) / a0, (1 - K / Q + K * K) / a0] };
  f0 = 38.13547087602444; Q = 0.5003270373238773; K = Math.tan((Math.PI * f0) / rate);
  const a1 = 1 + K / Q + K * K;
  const hp = { b: [1, -2, 1], a: [(2 * (K * K - 1)) / a1, (1 - K / Q + K * K) / a1] };
  return [shelf, hp];
}
function biquad(x: Float32Array, f: { b: number[]; a: number[] }) {
  const y = new Float32Array(x.length);
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < x.length; i++) {
    const v = f.b[0] * x[i] + f.b[1] * x1 + f.b[2] * x2 - f.a[0] * y1 - f.a[1] * y2;
    x2 = x1; x1 = x[i]; y2 = y1; y1 = v; y[i] = v;
  }
  return y;
}
// Channel weights: 1 for left, right and centre; 1.41 for surrounds (5.1 order L R C LFE Ls Rs); LFE left out.
const weight = (c: number, n: number) => (n >= 6 ? [1, 1, 1, 0, 1.41, 1.41][c] ?? 1 : 1);

// Mean square of the K-weighted signal over blocks of `ms`, stepped by `step` ms, summed across channels.
function blocks(buf: AudioBuffer, ms: number, step: number) {
  const rate = buf.sampleRate, [s, h] = kFilters(rate), n = buf.numberOfChannels;
  const sq = Array.from({ length: n }, (_, c) => { const y = biquad(biquad(buf.getChannelData(c), s), h); for (let i = 0; i < y.length; i++) y[i] *= y[i]; return y; });
  const len = Math.round((ms / 1000) * rate), hop = Math.round((step / 1000) * rate), out: number[] = [];
  // Running sums make each block O(1).
  const cum = sq.map((y) => { const c = new Float64Array(y.length + 1); for (let i = 0; i < y.length; i++) c[i + 1] = c[i] + y[i]; return c; });
  for (let a = 0; a + len <= buf.length; a += hop) {
    let z = 0;
    for (let c = 0; c < n; c++) z += weight(c, n) * ((cum[c][a + len] - cum[c][a]) / len);
    out.push(z);
  }
  return out;
}
const lufs = (z: number) => -0.691 + 10 * Math.log10(z);

export type Loudness = { integrated: number; range: number; shortMax: number; momentaryMax: number; truePeak: number; samplePeak: number; clipped: number };

export async function measure(buf: AudioBuffer): Promise<Loudness> {
  // Integrated: 400 ms blocks with 75% overlap, gated at −70 LUFS, then 10 LU below the mean of what's left.
  const m = blocks(buf, 400, 100), abs = m.filter((z) => lufs(z) > -70);
  const mean = (a: number[]) => a.reduce((x, y) => x + y, 0) / (a.length || 1);
  const rel = lufs(mean(abs)) - 10, gated = abs.filter((z) => lufs(z) > rel);
  const integrated = gated.length ? lufs(mean(gated)) : -Infinity;
  // Range: 3 s blocks every second, gated at −70 and 20 LU below, the 10th to 95th percentile.
  const st = blocks(buf, 3000, 1000).map(lufs), sa = st.filter((l) => l > -70);
  const sRel = 10 * Math.log10(mean(sa.map((l) => 10 ** ((l + 0.691) / 10)))) - 0.691 - 20;
  const sg = sa.filter((l) => l > sRel).sort((a, b) => a - b);
  const pct = (p: number) => sg[Math.min(sg.length - 1, Math.max(0, Math.round((p / 100) * (sg.length - 1))))];
  const range = sg.length > 1 ? pct(95) - pct(10) : 0;
  let samplePeak = 0, clipped = 0;
  for (let c = 0; c < buf.numberOfChannels; c++) { const d = buf.getChannelData(c); for (let i = 0; i < d.length; i++) { const x = Math.abs(d[i]); if (x > samplePeak) samplePeak = x; if (x >= 0.999) clipped++; } }
  return { integrated, range, shortMax: st.length ? Math.max(...st) : integrated, momentaryMax: m.length ? Math.max(...m.map(lufs)) : integrated, truePeak: await truePeak(buf), samplePeak, clipped };
}

// True peak: the highest level between samples, by 4× oversampling as BS.1770 Annex 2 does:
// three in-between points per sample from a 48-tap windowed-sinc interpolator.
const TAPS = 12; // each side
const PHASES = [0.25, 0.5, 0.75].map((f) => {
  const h = new Float32Array(2 * TAPS);
  for (let k = 0; k < 2 * TAPS; k++) {
    const n = k - TAPS + 1, x = f - n; // distance from sample i+n to the point i+f
    const w = 0.42 + 0.5 * Math.cos((Math.PI * x) / (TAPS + 0.5)) + 0.08 * Math.cos((2 * Math.PI * x) / (TAPS + 0.5)); // Blackman
    h[k] = (x === 0 ? 1 : Math.sin(Math.PI * x) / (Math.PI * x)) * w;
  }
  return h;
});
export function truePeakOf(d: Float32Array) {
  let p = 0;
  for (let i = 0; i < d.length; i++) {
    const x0 = Math.abs(d[i]);
    if (x0 > p) p = x0;
    if (i < TAPS - 1 || i + TAPS >= d.length) continue;
    for (const h of PHASES) {
      let v = 0;
      for (let k = 0; k < 2 * TAPS; k++) v += d[i - TAPS + 1 + k] * h[k];
      if (v > p) p = v; else if (-v > p) p = -v;
    }
  }
  return p;
}
export async function truePeak(buf: AudioBuffer) {
  let p = 0;
  for (let c = 0; c < buf.numberOfChannels; c++) p = Math.max(p, truePeakOf(buf.getChannelData(c)));
  return p;
}

// A look-ahead brickwall limiter, in place: gain falls before a peak arrives (5 ms ahead)
// and recovers over `releaseMs`, so no sample passes `ceiling` (linear).
export function limit(buf: AudioBuffer, ceiling: number, releaseMs = 80) {
  const n = buf.length, rate = buf.sampleRate, look = Math.max(1, Math.round(rate * 0.005)), rel = Math.exp(-1 / ((releaseMs / 1000) * rate));
  const ch = Array.from({ length: buf.numberOfChannels }, (_, c) => buf.getChannelData(c));
  // The gain each sample needs on its own, then the lowest within the look-ahead window.
  const need = new Float32Array(n);
  for (let i = 0; i < n; i++) { let p = 0; for (const d of ch) { const x = Math.abs(d[i]); if (x > p) p = x; } need[i] = p > ceiling ? ceiling / p : 1; }
  const minAhead = new Float32Array(n), q: number[] = [];
  let head = 0;
  for (let i = n - 1; i >= 0; i--) {
    while (q.length > head && need[q[q.length - 1]] >= need[i]) q.pop();
    q.push(i);
    while (q[head] > i + look) head++;
    minAhead[i] = need[q[head]];
  }
  let g = 1, touched = 0;
  for (let i = 0; i < n; i++) {
    const t = minAhead[i];
    g = t < g ? t : t - (t - g) * rel;
    if (g < 0.9999) touched++;
    for (const d of ch) d[i] *= Math.min(g, need[i]);
  }
  return touched / Math.max(1, n);
}

// Bring `buf` to `target` LUFS with true peaks under `ceilingDb`, in place. Limiting lowers the
// loudness, so it measures again and adds make-up gain (up to four rounds). Says where it landed.
export async function toLoudness(buf: AudioBuffer, target: number, ceilingDb: number) {
  const before = await measure(buf);
  if (!Number.isFinite(before.integrated)) return { before, after: before, limited: 0 };
  const ceiling = 10 ** (ceilingDb / 20);
  // The limiter works on samples; peaks between them can still poke over, so its own ceiling
  // starts a little lower and drops by the overshoot each round until true peak is under.
  let now = before, limited = 0, lim = ceiling * 0.97;
  for (let round = 0; round < 6; round++) {
    const k = Math.abs(now.integrated - target) > 0.2 ? 10 ** ((target - now.integrated) / 20) : 1;
    if (k !== 1) for (let c = 0; c < buf.numberOfChannels; c++) { const d = buf.getChannelData(c); for (let i = 0; i < d.length; i++) d[i] *= k; }
    if (now.truePeak * k > ceiling) limited = Math.max(limited, limit(buf, lim));
    now = await measure(buf);
    if (now.truePeak > ceiling) { lim *= (ceiling / now.truePeak) * 0.99; continue; }
    if (Math.abs(now.integrated - target) <= 0.3) break;
  }
  return { before, after: now, limited };
}

export const LOUDNESS_PRESETS: [string, string, number, number][] = [
  // id, label, LUFS, true-peak ceiling (dBTP)
  ["spotify", "Spotify, YouTube, Tidal (−14 LUFS)", -14, -1],
  ["apple", "Apple Music, podcasts (−16 LUFS)", -16, -1],
  ["amazon", "Amazon Music, Deezer (−15 LUFS)", -15, -1],
  ["ebu", "Broadcast, EBU R128 (−23 LUFS)", -23, -1],
  ["atsc", "US broadcast, ATSC A/85 (−24 LUFS)", -24, -2],
  ["loud", "Loud master (−9 LUFS)", -9, -1],
];

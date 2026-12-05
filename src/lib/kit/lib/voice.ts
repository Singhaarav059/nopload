// Voice clean-up on plain sample arrays (so it runs the same in the browser and in tests):
// a mains-hum notch, a noise gate that learns the recording's own noise floor, and the
// small helpers Remove Silence uses around them.

// Notch at `hz` (RBJ biquad), run forward over `d` in place. A narrow Q leaves speech alone.
export function notch(d: Float32Array, rate: number, hz: number, q = 30) {
  const w = (2 * Math.PI * hz) / rate, al = Math.sin(w) / (2 * q), c = Math.cos(w);
  const a0 = 1 + al, b0 = 1 / a0, b1 = (-2 * c) / a0, a1 = (-2 * c) / a0, a2 = (1 - al) / a0;
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < d.length; i++) {
    const x = d[i], y = b0 * x + b1 * x1 + b0 * x2 - a1 * y1 - a2 * y2;
    x2 = x1; x1 = x; y2 = y1; y1 = y; d[i] = y;
  }
}

// Hum is a tone plus its harmonics: notch the first three.
export function removeHum(chs: Float32Array[], rate: number, hz: 50 | 60) {
  for (const d of chs) for (let k = 1; k <= 3; k++) if (hz * k < rate / 2.2) notch(d, rate, hz * k, k === 1 ? 30 : 40);
}

const WIN_S = 0.02;
// Per 20 ms window, the loudest channel's RMS.
export function windowRms(chs: Float32Array[], rate: number): Float32Array {
  const win = Math.max(1, Math.round(rate * WIN_S)), n = Math.ceil(chs[0].length / win), out = new Float32Array(n);
  for (let w = 0; w < n; w++) {
    let best = 0;
    for (const d of chs) { let s = 0; const e = Math.min(d.length, (w + 1) * win); for (let i = w * win; i < e; i++) s += d[i] * d[i]; best = Math.max(best, Math.sqrt(s / Math.max(1, e - w * win))); }
    out[w] = best;
  }
  return out;
}

// The noise floor of a recording: the quiet tenth of its windows (speech has pauses).
export function noiseFloor(rms: Float32Array): number {
  const s = Array.from(rms).sort((a, b) => a - b);
  return s.length ? s[Math.floor(s.length * 0.1)] : 0;
}

export const GATE_LEVELS = { light: 8, medium: 14, strong: 22 } as const; // dB of reduction in the noise

// Turns the noise down by `reduceDb` wherever the sound stays near the learnt floor, and
// leaves speech at full level. Gain moves smoothly (fast up, slow down) so no clicks.
export function gate(chs: Float32Array[], rate: number, reduceDb: number): { floor: number; quietShare: number } {
  const rms = windowRms(chs, rate), floor = noiseFloor(rms), open = Math.max(floor * 3, 1e-4), win = Math.max(1, Math.round(rate * WIN_S));
  const low = 10 ** (-reduceDb / 20), target = new Float32Array(rms.length);
  let quiet = 0;
  for (let w = 0; w < rms.length; w++) { const open_ = rms[w] > open; target[w] = open_ ? 1 : low; if (!open_) quiet++; }
  // Hold the gate open for 100 ms after speech so word endings don't get chopped.
  for (let w = 0, hold = 0; w < target.length; w++) { if (target[w] === 1) hold = 5; else if (hold > 0) { target[w] = 1; hold--; } }
  const up = 1 - Math.exp(-1 / (rate * 0.005)), down = 1 - Math.exp(-1 / (rate * 0.08));
  for (const d of chs) {
    let g = 1;
    for (let i = 0; i < d.length; i++) {
      const t = target[Math.min(target.length - 1, Math.floor(i / win))];
      g += (t - g) * (t > g ? up : down);
      d[i] *= g;
    }
  }
  return { floor, quietShare: rms.length ? quiet / rms.length : 0 };
}

// Scale to a sample peak of `peakDb` (−1 by default).
export function normalisePeak(chs: Float32Array[], peakDb = -1) {
  let p = 0;
  for (const d of chs) for (let i = 0; i < d.length; i++) { const x = Math.abs(d[i]); if (x > p) p = x; }
  if (p < 1e-6) return 0;
  const k = 10 ** (peakDb / 20) / p;
  for (const d of chs) for (let i = 0; i < d.length; i++) d[i] *= k;
  return k;
}

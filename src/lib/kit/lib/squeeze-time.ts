// How long oxipng (the PNG "Squeeze" in ./encoders) takes, worked out before it
// runs: from the pixel count and the level, scaled by how fast this device has
// been on earlier squeezes. oxipng is one WebAssembly call with no progress of
// its own, so the same estimate also drives the progress bar while it works.

// Seconds per megapixel of a full-colour PNG at each level, measured on a laptop:
// a 1920 × 1080 picture takes about 5 s at level 2 and about 30 s at level 6, for
// under 1% more saving. A palette PNG (fewer colours) has a quarter of the bytes.
const PER_MP = [0, 1.2, 2.4, 3.4, 6, 9.5, 14.5];
const PALETTE = 0.35;

export const SQUEEZE_LEVELS = [
  "0: off (fastest, biggest file)",
  "1: fast",
  "2: balanced (the default)",
  "3: a little smaller, slower",
  "4: slow, small gain",
  "5: slower, tiny gain",
  "6: smallest, much slower",
];

// This device's speed against the laptop above (2 = takes twice as long), from earlier runs.
const KEY = "kit:squeeze-speed";
let speed: number | null = null;
const speedNow = () => {
  if (speed === null) {
    speed = 1;
    try { const v = Number(globalThis.localStorage?.getItem(KEY)); if (v > 0.1 && v < 20) speed = v; } catch { /* storage blocked */ }
  }
  return speed;
};

export function squeezeSeconds(pixels: number, level: number, palette = false): number {
  const l = Math.max(0, Math.min(6, Math.round(level)));
  return (pixels / 1e6) * PER_MP[l] * (palette ? PALETTE : 1) * speedNow();
}

// A finished squeeze: what it really took tunes the next estimate.
export function learnSqueeze(pixels: number, level: number, palette: boolean, seconds: number) {
  const guess = squeezeSeconds(pixels, level, palette) / speedNow();
  if (!(guess > 0.5) || !(seconds > 0)) return;
  const ratio = Math.max(0.2, Math.min(15, seconds / guess));
  speed = speedNow() * 0.4 + ratio * 0.6;
  try { globalThis.localStorage?.setItem(KEY, speed.toFixed(3)); } catch { /* storage blocked */ }
}

// Progress against the estimate: steady up to 90% at the expected time, then
// creeping towards 99% for as long as it overruns, so the bar never stalls or lies at 100%.
export function squeezeProgress(elapsed: number, expected: number): number {
  if (!(expected > 0)) return 0;
  const t = elapsed / expected;
  return t < 0.9 ? t : 0.9 + 0.09 * (1 - Math.exp(-(t - 0.9) / 0.5));
}

export const roughTime = (s: number) => (s < 1 ? "under a second" : s < 60 ? `about ${Math.max(1, Math.round(s))} s` : s < 3600 ? `about ${Math.round(s / 60)} min` : `about ${(s / 3600).toFixed(1)} h`);

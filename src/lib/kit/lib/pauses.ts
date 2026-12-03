// The parts of a recording Remove Silence keeps, in seconds: the same answer for the
// tool and for the waveform that previews it. Loudness is read in 20 ms windows.
import { makeBuffer } from "./audio";

export type PauseOpts = { th: number; min: number; keep: number; edgesOnly?: boolean };

export function keptParts(b: AudioBuffer, o: PauseOpts): [number, number][] {
  const rate = b.sampleRate, win = Math.round(rate * 0.02), th = 10 ** (o.th / 20), n = Math.ceil(b.length / win);
  const loud = new Array<boolean>(n).fill(false);
  for (let w = 0; w < n; w++) {
    let s = 0, k = 0;
    for (let c = 0; c < b.numberOfChannels; c++) { const d = b.getChannelData(c); for (let i = w * win; i < Math.min(b.length, (w + 1) * win); i++) { s += d[i] * d[i]; k++; } }
    loud[w] = Math.sqrt(s / Math.max(1, k)) > th;
  }
  const first = loud.indexOf(true), last = loud.lastIndexOf(true);
  if (first < 0) return [];
  const keepW = Math.round((o.keep * rate) / win), minW = Math.round((o.min * rate) / win), segs: [number, number][] = [];
  let w = Math.max(0, first - keepW);
  const end = Math.min(n, last + 1 + keepW);
  if (o.edgesOnly) segs.push([w, end]);
  else {
    let segStart = w;
    while (w < end) {
      if (!loud[w]) {
        let r = w;
        while (r < end && !loud[r]) r++;
        // A pause shorter than the two kept ends stays whole: cutting it would overlap and repeat audio.
        if (r - w > Math.max(minW, 2 * keepW)) { segs.push([segStart, w + keepW]); segStart = r - keepW; }
        w = r;
      } else w++;
    }
    segs.push([segStart, end]);
  }
  return segs.map(([a, z]) => [(a * win) / rate, Math.min(b.length, z * win) / rate]);
}

export function joinParts(b: AudioBuffer, parts: [number, number][]) {
  const rate = b.sampleRate, idx = parts.map(([a, z]) => [Math.round(a * rate), Math.min(b.length, Math.round(z * rate))] as const);
  const out = makeBuffer(b.numberOfChannels, Math.max(1, idx.reduce((n, [a, z]) => n + (z - a), 0)), rate);
  for (let c = 0; c < b.numberOfChannels; c++) { const src = b.getChannelData(c), dst = out.getChannelData(c); let p = 0; for (const [a, z] of idx) { dst.set(src.subarray(a, z), p); p += z - a; } }
  return out;
}

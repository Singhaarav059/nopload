// A small GIF89a encoder: median-cut palette per frame (or one shared),
// optional Floyd–Steinberg dithering, LZW compression, looping animation.

type Frame = { data: Uint8ClampedArray; w: number; h: number; delay: number };

function medianCut(px: Uint8ClampedArray, max = 256, transparent = false): number[][] {
  const pts: number[][] = [];
  const step = Math.max(1, Math.floor(px.length / 4 / 60000));
  for (let i = 0; i < px.length; i += 4 * step) if (px[i + 3] >= 128) pts.push([px[i], px[i + 1], px[i + 2]]);
  if (!pts.length) pts.push([0, 0, 0]);
  const boxes: number[][][] = [pts];
  const limit = max - (transparent ? 1 : 0);
  while (boxes.length < limit) {
    let bi = -1, best = 0, ch = 0;
    boxes.forEach((b, i) => {
      if (b.length < 2) return;
      for (let c = 0; c < 3; c++) { let lo = 255, hi = 0; for (const p of b) { if (p[c] < lo) lo = p[c]; if (p[c] > hi) hi = p[c]; } if (hi - lo > best) { best = hi - lo; bi = i; ch = c; } }
    });
    if (bi < 0) break;
    const b = boxes[bi].sort((x, y) => x[ch] - y[ch]), mid = b.length >> 1;
    boxes.splice(bi, 1, b.slice(0, mid), b.slice(mid));
  }
  return boxes.map((b) => { const s = [0, 0, 0]; for (const p of b) { s[0] += p[0]; s[1] += p[1]; s[2] += p[2]; } return s.map((x) => Math.round(x / b.length)); });
}

function indexer(pal: number[][]) {
  const cache = new Map<number, number>();
  return (r: number, g: number, b: number) => {
    const key = ((r >> 2) << 12) | ((g >> 2) << 6) | (b >> 2);
    let v = cache.get(key);
    if (v === undefined) { let bd = Infinity; v = 0; for (let i = 0; i < pal.length; i++) { const p = pal[i], d = (p[0] - r) ** 2 * 2 + (p[1] - g) ** 2 * 4 + (p[2] - b) ** 2 * 3; if (d < bd) { bd = d; v = i; } } cache.set(key, v); }
    return v;
  };
}

function lzw(indices: Uint8Array, minCode: number, out: number[]) {
  out.push(minCode);
  const clear = 1 << minCode, eoi = clear + 1;
  let size = minCode + 1, next = eoi + 1, cur = 0, bits = 0;
  const block: number[] = [];
  const flush = () => { if (block.length) { out.push(block.length, ...block); block.length = 0; } };
  const write = (code: number) => { cur |= code << bits; bits += size; while (bits >= 8) { block.push(cur & 255); if (block.length === 255) flush(); cur >>= 8; bits -= 8; } };
  let dict = new Map<number, number>();
  write(clear);
  let prefix = indices[0];
  for (let i = 1; i < indices.length; i++) {
    const k = indices[i], key = (prefix << 8) | k, hit = dict.get(key);
    if (hit !== undefined) { prefix = hit; continue; }
    write(prefix);
    if (next < 4096) { dict.set(key, next++); if (next > 1 << size && size < 12) size++; }
    else { write(clear); dict = new Map(); size = minCode + 1; next = eoi + 1; }
    prefix = k;
  }
  write(prefix); write(eoi);
  if (bits > 0) block.push(cur & 255);
  flush(); out.push(0);
}

export function encodeGif(frames: Frame[], o: { loop?: number; dither?: boolean; colors?: number; shared?: boolean } = {}): Blob {
  const { w, h } = frames[0];
  const out: number[] = [];
  const str = (s: string) => { for (const c of s) out.push(c.charCodeAt(0)); };
  const u16 = (n: number) => out.push(n & 255, (n >> 8) & 255);
  const hasAlpha = frames.some((f) => { for (let i = 3; i < f.data.length; i += 16) if (f.data[i] < 128) return true; return false; });
  const colors = Math.min(256, Math.max(2, o.colors ?? 256));
  let shared: number[][] | null = null;
  if (o.shared !== false && frames.length > 1) {
    const frameCount = Math.min(frames.length, 12), pixelsPerFrame = Math.min(w * h, 4000);
    const sample = new Uint8ClampedArray(frameCount * pixelsPerFrame * 4);
    let p = 0;
    // Give each selected frame the same pixel budget. With a floored stride,
    // small frames could fill the entire buffer before late colours were seen.
    for (let f = 0; f < frameCount; f++) {
      const d = frames[Math.round(f * (frames.length - 1) / (frameCount - 1))].data;
      for (let i = 0; i < pixelsPerFrame; i++) {
        const offset = 4 * Math.floor(i * (w * h) / pixelsPerFrame);
        sample[p++] = d[offset]; sample[p++] = d[offset + 1]; sample[p++] = d[offset + 2]; sample[p++] = d[offset + 3];
      }
    }
    shared = medianCut(sample, colors, hasAlpha);
  }
  str("GIF89a"); u16(w); u16(h); out.push(0x70, 0, 0); // no global table
  if (frames.length > 1) { out.push(0x21, 0xff, 11); str("NETSCAPE2.0"); out.push(3, 1); u16(o.loop ?? 0); out.push(0); }
  for (const f of frames) {
    const pal0 = shared ?? medianCut(f.data, colors, hasAlpha);
    const pal = hasAlpha ? [...pal0, [0, 0, 0]] : pal0;
    const tIdx = hasAlpha ? pal.length - 1 : -1;
    let bitsN = 1; while (1 << bitsN < pal.length) bitsN++;
    const near = indexer(pal0);
    const idx = new Uint8Array(f.w * f.h);
    if (o.dither) {
      const err = new Float32Array(f.w * f.h * 3);
      for (let y = 0; y < f.h; y++) for (let x = 0; x < f.w; x++) {
        const i = y * f.w + x, j = i * 4;
        if (hasAlpha && f.data[j + 3] < 128) { idx[i] = tIdx; continue; }
        const r = Math.max(0, Math.min(255, f.data[j] + err[i * 3])), g = Math.max(0, Math.min(255, f.data[j + 1] + err[i * 3 + 1])), b = Math.max(0, Math.min(255, f.data[j + 2] + err[i * 3 + 2]));
        const k = near(r, g, b); idx[i] = k;
        const e = [r - pal0[k][0], g - pal0[k][1], b - pal0[k][2]];
        const spread = (dx: number, dy: number, wgt: number) => { const xx = x + dx, yy = y + dy; if (xx < 0 || xx >= f.w || yy >= f.h) return; const n = (yy * f.w + xx) * 3; err[n] += e[0] * wgt; err[n + 1] += e[1] * wgt; err[n + 2] += e[2] * wgt; };
        spread(1, 0, 7 / 16); spread(-1, 1, 3 / 16); spread(0, 1, 5 / 16); spread(1, 1, 1 / 16);
      }
    } else for (let i = 0, j = 0; i < idx.length; i++, j += 4) idx[i] = hasAlpha && f.data[j + 3] < 128 ? tIdx : near(f.data[j], f.data[j + 1], f.data[j + 2]);
    out.push(0x21, 0xf9, 4, hasAlpha ? 0x09 : 0x04); u16(Math.round(f.delay / 10)); out.push(hasAlpha ? tIdx : 0, 0);
    out.push(0x2c); u16(0); u16(0); u16(f.w); u16(f.h); out.push(0x80 | (bitsN - 1));
    for (let i = 0; i < 1 << bitsN; i++) { const c = pal[i] ?? [0, 0, 0]; out.push(c[0], c[1], c[2]); }
    lzw(idx, Math.max(2, bitsN), out);
  }
  out.push(0x3b);
  return new Blob([new Uint8Array(out)], { type: "image/gif" });
}

// Fewer colours in place (a palette PNG, a poster look): median-cut, optionally dithered.
export function quantize(d: Uint8ClampedArray, colors: number, dither: boolean, w: number) {
  const pal = medianCut(d, colors, false), near = indexer(pal), h = d.length / 4 / w;
  const err = dither ? new Float32Array(w * h * 3) : null;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x, j = i * 4;
    const r = err ? Math.max(0, Math.min(255, d[j] + err[i * 3])) : d[j], g = err ? Math.max(0, Math.min(255, d[j + 1] + err[i * 3 + 1])) : d[j + 1], b = err ? Math.max(0, Math.min(255, d[j + 2] + err[i * 3 + 2])) : d[j + 2];
    const c = pal[near(r, g, b)];
    if (err) {
      const e = [r - c[0], g - c[1], b - c[2]];
      const spread = (dx: number, dy: number, k: number) => { const xx = x + dx, yy = y + dy; if (xx < 0 || xx >= w || yy >= h) return; const n = (yy * w + xx) * 3; err[n] += e[0] * k; err[n + 1] += e[1] * k; err[n + 2] += e[2] * k; };
      spread(1, 0, 7 / 16); spread(-1, 1, 3 / 16); spread(0, 1, 5 / 16); spread(1, 1, 1 / 16);
    }
    d[j] = c[0]; d[j + 1] = c[1]; d[j + 2] = c[2];
    // A palette has no room for half-see-through: snap alpha to on or off.
    d[j + 3] = d[j + 3] < 128 ? 0 : 255;
  }
}

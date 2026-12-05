// How alike two pictures look: structural similarity (SSIM) on brightness, over
// 8×8 windows (Wang et al. 2004), from 0 to 1. Used by Compare Images and by the
// tools that pick a size by how the picture looks (Image Compressor's floor,
// Convert Images' format shoot-out). Pure: RGBA bytes in, a number out.
export function ssim(A: Uint8ClampedArray, B: Uint8ClampedArray, W: number, H: number): number {
  const C1 = (0.01 * 255) ** 2, C2 = (0.03 * 255) ** 2, L = (d: Uint8ClampedArray, i: number) => 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2];
  let total = 0, n = 0;
  // Windows every 4 px as ffmpeg's filter does, spaced out on big pictures to stay quick.
  const step = Math.max(4, Math.floor(Math.sqrt((W * H) / 160000)) * 4);
  for (let y = 0; y + 8 <= H; y += step) for (let x = 0; x + 8 <= W; x += step) {
    let ma = 0, mb = 0, va = 0, vb = 0, cv = 0;
    for (let j = 0; j < 8; j++) for (let i = 0; i < 8; i++) { const k = ((y + j) * W + x + i) * 4; ma += L(A, k); mb += L(B, k); }
    ma /= 64; mb /= 64;
    for (let j = 0; j < 8; j++) for (let i = 0; i < 8; i++) { const k = ((y + j) * W + x + i) * 4, da = L(A, k) - ma, db = L(B, k) - mb; va += da * da; vb += db * db; cv += da * db; }
    va /= 63; vb /= 63; cv /= 63;
    total += ((2 * ma * mb + C1) * (2 * cv + C2)) / ((ma * ma + mb * mb + C1) * (va + vb + C2)); n++;
  }
  return n ? total / n : 1;
}

// A picture under 8 px has no window to compare: it is judged by its mean colour
// difference instead, so a tiny icon isn't "identical" by default.
export function ssimAny(A: Uint8ClampedArray, B: Uint8ClampedArray, W: number, H: number): number {
  if (W >= 8 && H >= 8) return ssim(A, B, W, H);
  let d = 0;
  for (let i = 0; i < W * H * 4; i += 4) d += Math.abs(A[i] - B[i]) + Math.abs(A[i + 1] - B[i + 1]) + Math.abs(A[i + 2] - B[i + 2]);
  return Math.max(0, 1 - (d / (W * H * 3 * 255)) * 8);
}

// Edit PDF's "nothing moved" proof: the page as edited is compared, pixel by
// pixel, with the page as it was, everywhere outside the places changed on
// purpose. What differs anywhere else is gathered into spots to show.
// Both pages are drawn at the same size (RGBA, as a canvas gives them).

export type Spot = { x: number; y: number; w: number; h: number }; // fractions of the page, top-left origin

export function spotsOutside(
  a: Uint8ClampedArray | Uint8Array, b: Uint8ClampedArray | Uint8Array, width: number, height: number,
  changed: Spot[], { cell = 12, tolerance = 60, pixels = 3, pad = 4 } = {},
): { spots: Spot[]; checked: number } {
  if (a.length !== b.length || a.length < width * height * 4) return { spots: [], checked: 0 };
  // The places changed on purpose, in pixels, a little larger (anti-aliased edges).
  const skip = changed.map((r) => [
    Math.floor(r.x * width) - pad, Math.floor(r.y * height) - pad, Math.ceil((r.x + r.w) * width) + pad, Math.ceil((r.y + r.h) * height) + pad,
  ]);
  const cols = Math.ceil(width / cell), rows = Math.ceil(height / cell);
  const hits = new Uint16Array(cols * rows);
  let checked = 0;
  for (let y = 0; y < height; y++) {
    const inRow = skip.filter((s) => y >= s[1] && y < s[3]);
    for (let x = 0; x < width; x++) {
      if (inRow.some((s) => x >= s[0] && x < s[2])) continue;
      checked++;
      const i = (y * width + x) * 4;
      const d = Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]) + Math.abs(a[i + 3] - b[i + 3]);
      if (d > tolerance) hits[Math.floor(y / cell) * cols + Math.floor(x / cell)]++;
    }
  }
  // Cells with a few changed pixels, joined with their neighbours into spots.
  const seen = new Uint8Array(cols * rows);
  const spots: Spot[] = [];
  for (let k = 0; k < hits.length; k++) {
    if (hits[k] < pixels || seen[k]) continue;
    let [x0, y0, x1, y1] = [k % cols, Math.floor(k / cols), k % cols, Math.floor(k / cols)];
    const stack = [k];
    seen[k] = 1;
    while (stack.length) {
      const c = stack.pop()!;
      const cx = c % cols, cy = Math.floor(c / cols);
      [x0, y0, x1, y1] = [Math.min(x0, cx), Math.min(y0, cy), Math.max(x1, cx), Math.max(y1, cy)];
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = cx + dx, ny = cy + dy, n = ny * cols + nx;
        if (nx < 0 || ny < 0 || nx >= cols || ny >= rows || seen[n] || hits[n] < pixels) continue;
        seen[n] = 1;
        stack.push(n);
      }
    }
    spots.push({
      x: (x0 * cell) / width, y: (y0 * cell) / height,
      w: (Math.min(width, (x1 + 1) * cell) - x0 * cell) / width, h: (Math.min(height, (y1 + 1) * cell) - y0 * cell) / height,
    });
  }
  return { spots, checked };
}

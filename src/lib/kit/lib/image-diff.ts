export type ImageExtent = { width: number; height: number };

export function pixelDelta(a: Uint8ClampedArray, b: Uint8ClampedArray, i: number, width: number, first: ImageExtent, second: ImageExtent) {
  const pixel = i / 4, x = pixel % width, y = Math.floor(pixel / width);
  const inA = x < first.width && y < first.height, inB = x < second.width && y < second.height;
  let difference = 0;
  for (let c = 0; c < 4; c++) difference += Math.abs(a[i + c] - b[i + c]);
  return inA === inB ? difference : Math.max(255, difference);
}

export function comparePixels(a: Uint8ClampedArray, b: Uint8ClampedArray, width: number, first: ImageExtent, second: ImageExtent, tolerance: number) {
  let changed = 0, highlighted = 0, rgbSquaredError = 0;
  for (let i = 0; i < a.length; i += 4) {
    const delta = pixelDelta(a, b, i, width, first, second);
    if (delta > 0) changed++;
    if (delta > tolerance) highlighted++;
    for (let c = 0; c < 3; c++) rgbSquaredError += (a[i + c] - b[i + c]) ** 2;
  }
  return { changed, highlighted, rgbSquaredError };
}

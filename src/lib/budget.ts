// How much a task can comfortably hold on this device. Tools that run in the
// browser have no size or file cap (src/lib/tools.ts LIMITS is the server's);
// past this budget the workspace only warns that the device may struggle.
//
// navigator.deviceMemory is the device's RAM in GB, rounded and capped at 8
// (Chromium only). A tab gets a fraction of it, and a task holds its inputs,
// the parsed documents and the outputs at once, so the budget is a quarter of
// the RAM, at least 256 MB. Without the hint: 2 GB on a desktop, 512 MB on a
// phone, where tabs are killed sooner.

const MB = 1024 * 1024;

export type DeviceHints = { deviceMemory?: number; mobile?: boolean };

export function deviceHints(): DeviceHints {
  if (typeof navigator === "undefined") return {};
  const nav = navigator as Navigator & { deviceMemory?: number; userAgentData?: { mobile?: boolean } };
  const mobile = nav.userAgentData?.mobile ?? /Android|iPhone|iPad|iPod|Mobile/i.test(nav.userAgent);
  return { deviceMemory: typeof nav.deviceMemory === "number" ? nav.deviceMemory : undefined, mobile };
}

export function memoryBudget(h: DeviceHints = deviceHints()): number {
  if (h.deviceMemory && h.deviceMemory > 0) return Math.max(256 * MB, (h.deviceMemory * 1024 * MB) / 4);
  return h.mobile ? 512 * MB : 2048 * MB;
}

// The total size of a task's files when it is more than the device's budget, else null.
export function overBudget(files: { size: number }[], h?: DeviceHints): number | null {
  const total = files.reduce((sum, f) => sum + f.size, 0);
  return total > memoryBudget(h) ? total : null;
}

// A job's weight against that budget, estimated before it runs: the files
// themselves (the budget already allows for holding them parsed and written
// out again), plus what tools that draw pages as pictures keep. Tools that draw pages as pictures add, for each page, the picture they keep:
// PDF to images keeps every image until the download; OCR and Clean up scans
// put a picture of every page into the new PDF. Pages are taken as A4.
const A4 = 595 * 842; // points
const KEEP = { jpg: 0.25, webp: 0.15, avif: 0.12, png: 3, tiff: 4, bmp: 3, gif: 1 } as Record<string, number>; // bytes per pixel kept
export const RASTER_TOOLS = ["pdfToJpg", "ocr", "cleanScans"];

export function dpiOf(o: Record<string, unknown>) {
  if (o.dpi === "custom") return Number(o.customDpi) || 200;
  if (o.dpi === "width") return ((Number(o.pxWidth) || 1600) / 595) * 72;
  return Number(o.dpi) || 150;
}

// Bytes kept for each page drawn, or 0 when the tool draws none.
export function perPage(tool: string, o: Record<string, unknown>) {
  if (!RASTER_TOOLS.includes(tool) || (tool === "pdfToJpg" && o.jpgMode === "images")) return 0;
  const px = A4 * (dpiOf(o) / 72) ** 2;
  return px * (tool === "pdfToJpg" ? KEEP[String(o.format)] ?? 0.25 : 0.25);
}

export function estimateJob(tool: string, bytes: number, pages: number, o: Record<string, unknown>) {
  return bytes + pages * perPage(tool, o);
}

// How many pages fit the budget once the files themselves are held; at least 1.
export function pagesThatFit(tool: string, bytes: number, o: Record<string, unknown>, h?: DeviceHints) {
  const each = perPage(tool, o);
  return each ? Math.max(1, Math.floor((memoryBudget(h) - bytes) / each)) : Infinity;
}

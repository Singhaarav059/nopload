import { closePdf, openPdf, renderPage } from "./common";

// Keep the initial opt-in workload bounded. Reject a larger scan instead of
// returning a partial set of cuts that could combine unrelated documents.
const MAX_PAGES = 250;
const PIXELS = 1_200_000;

export class SmartQrPageLimit extends Error {
  constructor(readonly actual: number, readonly limit: number) {
    super("QR page limit");
    this.name = "SmartQrPageLimit";
  }
}

/** One-based page starts, never page 1. Presence only: the contents of a QR
 * code are never used or exposed. A caller must review the cuts and keep all
 * marked pages; this helper does not rewrite the PDF or change Smart Split. */
export async function scanSmartQrStarts(source: ArrayBuffer | Uint8Array, options: {
  signal?: AbortSignal;
  onProgress?: (scanned: number, total: number) => void;
} = {}): Promise<number[]> {
  const { signal, onProgress } = options;
  signal?.throwIfAborted();
  const { default: jsQR } = await import("jsqr");
  signal?.throwIfAborted();
  const doc = await openPdf(source);
  try {
    signal?.throwIfAborted();
    if (doc.numPages > MAX_PAGES) throw new SmartQrPageLimit(doc.numPages, MAX_PAGES);
    const starts: number[] = [];
    const total = Math.max(0, doc.numPages - 1);
    onProgress?.(0, total);
    for (let n = 2; n <= doc.numPages; n++) {
      signal?.throwIfAborted();
      const page = await doc.getPage(n);
      try {
        const canvas = await renderPage(page, 2, "#ffffff", { signal, pixels: PIXELS });
        try {
          signal?.throwIfAborted();
          const ctx = canvas.getContext("2d");
          if (!ctx) throw new Error("QR scan canvas unavailable");
          const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
          if (jsQR(data, canvas.width, canvas.height, { inversionAttempts: "attemptBoth" })) starts.push(n);
        } finally {
          canvas.width = canvas.height = 0;
        }
      } finally {
        page.cleanup();
      }
      onProgress?.(n - 1, total);
      // Allow touch/keyboard cancellation and progress painting between pages.
      await new Promise<void>(resolve => setTimeout(resolve, 0));
    }
    signal?.throwIfAborted();
    return starts;
  } finally {
    await closePdf(doc);
  }
}

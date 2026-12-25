"use client";

import { useEffect, useState, type RefObject } from "react";

const RAW_MIME: Record<string, string> = {
  "image/icns": "icns", "image/x-icns": "icns",
  "image/x-tga": "tga", "image/tga": "tga",
  "image/tiff": "tiff", "image/x-tiff": "tiff",
};
const previews = new WeakMap<Blob, { format: string; png: Promise<Blob | null> }>();
export function rasterPreviewFormat(blob: Blob, name = "") {
  const ext = (name || (blob instanceof File ? blob.name : "")).toLowerCase().split(".").pop() ?? "";
  return RAW_MIME[blob.type] ||
    ((!blob.type || blob.type === "application/octet-stream") && /^(icns|tga|tiff?)$/.test(ext) ? (ext === "tif" ? "tiff" : ext) : "");
}

// Some image containers aren't browser image sources. Make a decoded PNG
// for viewing and copying, never as a replacement for the original download.
function pictureFor(blob: Blob, format: string): Blob | Promise<Blob | null> {
  if (!format) return blob;
  const cached = previews.get(blob);
  if (cached?.format === format) return cached.png;
  const png = (async () => {
    if (format === "tiff") {
      const { loadImage } = await import("@/lib/pdf/images");
      const image = await loadImage(blob, { maxTiffPixels: 16_000_000 });
      try {
        const c = new OffscreenCanvas(image.width, image.height);
        c.getContext("2d")!.drawImage(image, 0, 0);
        return await c.convertToBlob({ type: "image/png" });
      } finally { image.close(); }
    }
    const [raw, input] = await Promise.all([import("@/lib/kit/lib/rawimg"), blob.arrayBuffer()]);
    const b = new Uint8Array(input);
    if (format === "icns") return raw.largestInIcns(b);
    if (b.length < 18) return null;
    const h = new DataView(input);
    // A preview should not reserve unbounded memory for a large TGA.
    if (h.getUint16(12, true) * h.getUint16(14, true) > 16_000_000 || ![8, 16, 24, 32].includes(b[16])) return null;
    const { w, h: height, data } = raw.decodeTga(b);
    const c = new OffscreenCanvas(w, height);
    c.getContext("2d")!.putImageData(new ImageData(new Uint8ClampedArray(data), w, height), 0, 0);
    return c.convertToBlob({ type: "image/png" });
  })().catch(() => null);
  previews.set(blob, { format, png });
  return png;
}
export const displayBlob = (blob: Blob, name?: string) => pictureFor(blob, rasterPreviewFormat(blob, name));

type Display = { blob: Blob; format: string; url: string | null };
export function useDisplayUrl(blob: Blob | null | undefined, name?: string, near?: RefObject<Element | null>) {
  const format = blob ? rasterPreviewFormat(blob, name) : "";
  const [shown, setShown] = useState<Display | null>(null);
  useEffect(() => {
    if (!blob) return;
    let alive = true, url: string | null = null, observer: IntersectionObserver | null = null;
    const show = () => {
      void Promise.resolve(pictureFor(blob, format)).then((picture) => {
        if (!alive) return;
        url = picture ? URL.createObjectURL(picture) : null;
        setShown({ blob, format, url });
      });
    };
    const el = near?.current;
    if (el) {
      observer = new IntersectionObserver((entries) => {
        if (!entries.some((e) => e.isIntersecting)) return;
        observer?.disconnect();
        show();
      }, { rootMargin: "600px" });
      observer.observe(el);
    } else show();
    return () => {
      alive = false;
      observer?.disconnect();
      if (url) URL.revokeObjectURL(url);
    };
  }, [blob, format, near]);
  const ready = !!shown && shown.blob === blob && shown.format === format;
  return { url: ready ? shown.url : null, unavailable: ready && !shown.url };
}

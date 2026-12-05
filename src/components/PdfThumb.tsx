"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { thumbUrl } from "@/lib/pdf/thumbs";

// A lazily rendered page image. Renders only once it scrolls near the viewport.
// `fill`: the box takes its parent's size and the page shrinks to fit inside it
// (`width` is then only the render size), for cards narrower than `width`. Not rotated.
export function PdfThumb({
  file, page, width, rotate = 0, className = "", alt = "", fill = false,
}: { file: Blob; page: number; width: number; rotate?: number; className?: string; alt?: string; fill?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const [img, setImg] = useState<{ url: string; ratio: number } | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ctrl = new AbortController();
    const io = new IntersectionObserver(
      (entries) => {
        if (!entries.some((e) => e.isIntersecting)) return;
        io.disconnect();
        thumbUrl(file, page, width, ctrl.signal).then(setImg).catch((e) => e?.name !== "AbortError" && setFailed(true));
      },
      { rootMargin: "400px" },
    );
    io.observe(el);
    return () => {
      io.disconnect();
      ctrl.abort();
    };
  }, [file, page, width]);

  const ratio = img?.ratio ?? 1.414;
  const sideways = rotate % 180 !== 0;
  // Keep the box at the rotated shape so neighbouring cards don't jump.
  const boxH = sideways ? width / ratio : width * ratio;
  const fit = sideways ? Math.min(1, boxH / width) : 1;

  return (
    <div ref={ref} className={`relative grid place-items-center overflow-hidden ${fill ? "h-full w-full" : ""} ${className}`} style={fill ? undefined : { width, height: boxH }}>
      {img && fill ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={img.url} alt={alt} draggable={false} className="absolute inset-0 m-auto max-h-full max-w-full bg-white shadow-[0_0_0_1px_var(--line)]" />
      ) : img ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={img.url}
          alt={alt}
          draggable={false}
          className="max-w-none bg-white shadow-[0_0_0_1px_var(--line)] transition-transform duration-200"
          style={{ width: width * fit, height: width * ratio * fit, transform: `rotate(${rotate}deg)` }}
        />
      ) : (
        <div className={`h-full w-full rounded bg-surface-2 ${failed ? "" : "animate-pulse"}`} />
      )}
    </div>
  );
}

// The width a page shown large may take: `max`, or the screen less a gutter on
// each side, so a phone sees the whole page width instead of a desktop-sized
// page to pan around (Aarav 12-05). Renders stay sharp: thumbUrl draws at the device's pixel ratio.
const onResize = (fn: () => void) => { window.addEventListener("resize", fn); return () => window.removeEventListener("resize", fn); };
export function useFitWidth(max: number, gutter = 12) {
  const vw = useSyncExternalStore(onResize, () => window.innerWidth, () => max + gutter * 2);
  return Math.max(120, Math.min(max, vw - gutter * 2));
}

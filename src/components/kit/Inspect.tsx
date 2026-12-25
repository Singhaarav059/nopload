"use client";

import { usePanels } from "@/components/panels";
import { Speech, saveTranscript } from "./Speech";
import { useEffect, useRef, useState } from "react";

type Detector = new () => { detect(c: HTMLCanvasElement): Promise<{ rawValue: string }[]> };
export function CodeTest({ svg, expected }: { svg: string; expected: string }) {
  const pm = usePanels();
  const [mm, size] = useState(35),
    [dpi, res] = useState(300);
  const [result, show] = useState("");
  const width = Math.round((mm * dpi) / 25.4);
  async function check() {
    show(pm("Reading rendered code…"));
    const url = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" }));
    try {
      const img = new Image();
      img.src = url;
      await img.decode();
      const c = document.createElement("canvas");
      c.width = width;
      c.height = Math.round((width * img.naturalHeight) / img.naturalWidth);
      if (!c.height || c.width * c.height > 8000000) throw new Error();
      const g = c.getContext("2d")!;
      g.fillStyle = "#fff";
      g.fillRect(0, 0, c.width, c.height);
      g.drawImage(img, 0, 0, c.width, c.height);
      const Detector = (window as unknown as { BarcodeDetector?: Detector }).BarcodeDetector;
      let value: string | undefined;
      if (Detector)
        try {
          value = (await new Detector().detect(c))[0]?.rawValue;
        } catch {}
      if (!value) {
        const pixels = g.getImageData(0, 0, width, c.height).data;
        value =
          (await import("jsqr")).default(pixels, width, c.height)?.data ??
          (await import("@/lib/kit/lib/barcode1d")).decodeBarcode1d(pixels, width, c.height)?.value;
      }
      show(
        value === undefined
          ? pm("Could not decode at this size in this browser.")
          : value === expected || (/^\d{12}$/.test(expected) && value === "0" + expected)
            ? pm("Decoded payload matches.")
            : pm("Decoded payload differs from the input."),
      );
    } catch {
      show(pm("Could not render this size. Try a smaller width."));
    } finally {
      URL.revokeObjectURL(url);
    }
  }
  return (
    <details className="text-[13px]">
      <summary className="cursor-pointer">{pm("Check at print size")}</summary>
      <div className="flex items-end flex-wrap gap-2 mt-2">
        <label>
          {pm("Width (mm)")}
          <input
            className="field w-24"
            type="number"
            value={mm}
            min={1}
            onChange={(e) => {
              size(+e.target.value);
              show("");
            }}
          />
        </label>
        <label>
          {pm("Print DPI")}
          <input
            className="field w-24"
            type="number"
            min={1}
            value={dpi}
            onChange={(e) => {
              res(+e.target.value);
              show("");
            }}
          />
        </label>
        <button
          type="button"
          className="btn btn-sm"
          disabled={mm <= 0 || dpi <= 0 || width < 1 || width > 2800}
          onClick={check}
        >
          {pm("Test {n} px", { n: width })}
        </button>
      </div>
      <p role="status">{result}</p>
    </details>
  );
}

export function ImageCheck({ blob, before }: { blob: Blob; before?: Blob }) {
  const pm = usePanels();
  const [message, set] = useState("");
  async function inspect(b: Blob) {
    const { decode } = await import("@/lib/kit/lib/img");
    const bm = await decode(b);
    try {
      const canvas = document.createElement("canvas");
      canvas.width = Math.min(bm.width, 1024);
      canvas.height = Math.min(bm.height, 256);
      const g = canvas.getContext("2d", { willReadFrequently: true })!;
      let transparent = false;
      for (let y = 0; y < bm.height && !transparent; y += canvas.height) {
        for (let x = 0; x < bm.width && !transparent; x += canvas.width) {
          const w = Math.min(bm.width - x, canvas.width),
            h = Math.min(bm.height - y, canvas.height);
          g.clearRect(0, 0, w, h);
          g.drawImage(bm, x, y, w, h, 0, 0, w, h);
          const px = g.getImageData(0, 0, w, h).data;
          for (let i = 3; i < px.length; i += 4)
            if (px[i] !== 255) {
              transparent = true;
              break;
            }
        }
        if (y % 2048 === 0) await new Promise((r) => setTimeout(r, 0));
      }
      const { exifSummary } = await import("@/lib/kit/lib/exif");
      return [
        bm.width + " × " + bm.height,
        transparent ? pm("contains transparency") : pm("opaque"),
        pm("{n} bytes", { n: b.size.toLocaleString() }),
        exifSummary(await b.arrayBuffer()),
      ].join(" · ");
    } finally {
      bm.close();
    }
  }
  return (
    <details
      className="text-[13px] max-w-full"
      onToggle={(e) => {
        if (e.currentTarget.open && !message) {
          set(pm("Inspecting pixels…"));
          void (async () => {
            const output = await inspect(blob);
            const input = before ? await inspect(before).catch(() => pm("Unavailable")) : "";
            set((input ? pm("Original") + " · " + input + "\n" : "") + pm("Export") + " · " + output);
          })().catch(() => set(pm("This image could not be inspected.")));
        }
      }}
    >
      <summary className="cursor-pointer">{pm("Pixels and metadata")}</summary>
      <p className="whitespace-pre-wrap break-words max-h-24 overflow-auto" role="status">
        {message}
      </p>
    </details>
  );
}

type Cue = { start: number; end: number; label: string };
type Trim = (start: number, end: number) => void;
function subtitles(raw: string) {
  const time = (s: string) =>
    s
      .replace(",", ".")
      .split(":")
      .reduce((sum, part) => sum * 60 + Number(part), 0);
  const result: Cue[] = [];
  for (const block of raw.replace(/\r/g, "").split(/\n[ \t]*\n/)) {
    const lines = block.split("\n");
    const i = lines.findIndex((x) => x.includes("-->"));
    if (i < 0) continue;
    const [a, b] = lines[i].trim().split(/\s*-->\s*/);
    const start = time(a),
      end = time(b.split(/\s/)[0]);
    if (Number.isFinite(start) && Number.isFinite(end) && start >= 0 && end > start)
      result.push({ start, end, label: lines.slice(i + 1).join(" ") });
  }
  return result;
}
export function SamplePlayer({ blob, trim }: { blob: Blob; trim?: Trim }) {
  const pm = usePanels();
  const [cues, load] = useState<Cue[]>([]);
  const [repeat, loop] = useState(false);
  const [max, more] = useState(50);
  const clip = useRef({ start: 0, end: 5 });
  function play(start: number, end: number) {
    const v = ref.current!;
    if (Number.isFinite(v.duration) && start >= v.duration) {
      say(pm("This cue starts beyond the recording."));
      return;
    }
    clip.current = { start, end };
    v.currentTime = start;
    void v.play().catch(() => say(pm("Could not start playback.")));
  }
  const ref = useRef<HTMLVideoElement>(null);
  const [state, say] = useState("");
  useEffect(() => {
    const v = ref.current!;
    const url = URL.createObjectURL(blob);
    v.src = url;
    return () => {
      v.pause();
      v.removeAttribute("src");
      v.load();
      URL.revokeObjectURL(url);
    };
  }, [blob]);
  return (
    <div className="grid gap-1 text-[13px]">
      <video
        muted
        ref={ref}
        playsInline
        preload="metadata"
        className="max-h-48 max-w-full rounded-lg"
        controls
        onLoadedMetadata={(e) => {
          const v = e.currentTarget;
          say(
            (v.videoWidth ? v.videoWidth + " × " + v.videoHeight + " · " : "") +
              (Number.isFinite(v.duration) ? v.duration.toFixed(2) + " s" : pm("Ready")),
          );
        }}
        onTimeUpdate={(e) => {
          const v = e.currentTarget;
          if (v.currentTime >= clip.current.end && !v.paused) {
            if (repeat) v.currentTime = clip.current.start;
            else v.pause();
          }
        }}
        onEnded={() => {
          if (repeat) play(clip.current.start, clip.current.end);
        }}
        onError={() => say(pm("Playback unavailable in this browser."))}
      />
      <button
        type="button"
        className="btn btn-sm"
        onClick={() => {
          play(0, 5);
        }}
      >
        {pm("Play first 5 seconds")}
      </button>
      <label>
        <input type="checkbox" checked={repeat} onChange={(e) => loop(e.target.checked)} /> {pm("Loop preview")}
      </label>
      {trim && (
        <>
          <Speech
            blob={blob}
            done={(lines) => {
              load(lines);
              more(50);
              say(pm("Timed lines: {n}", { n: lines.length }));
            }}
          />
          {cues.length > 0 && (
            <button type="button" className="btn btn-sm" onClick={() => saveTranscript(cues)}>
              {pm("Save transcript (.vtt)")}
            </button>
          )}
          <label>
            {pm("Load local subtitles (SRT or VTT)")}
            <input
              className="block max-w-full"
              type="file"
              accept=".srt,.vtt"
              onChange={async (e) => {
                const f = e.target.files?.[0];
                if (!f) return;
                load([]);
                more(50);
                if (f.size > 2000000) {
                  say(pm("Choose a subtitle file smaller than 2 MB."));
                  return;
                }
                try {
                  const lines = subtitles(await f.text());
                  load(lines);
                  say(pm("Timed lines: {n}", { n: lines.length }));
                } catch {
                  say(pm("Could not read subtitles."));
                }
              }}
            />
          </label>
          <div className="max-h-52 overflow-auto">
            {cues.slice(0, max).map((x, i) => (
              <div key={i} className="flex flex-wrap items-center gap-2 py-1">
                <button
                  type="button"
                  className="text-start underline break-words min-w-0"
                  onClick={() => play(x.start, x.end)}
                >
                  {x.start}s · {x.label}
                </button>
                <details className="min-w-0">
                  <summary className="cursor-pointer">{pm("Correct text")}</summary>
                  <textarea
                    aria-label={pm("Line {n}", { n: i + 1 })}
                    className="field w-full"
                    value={x.label}
                    onChange={(e) => load(cues.map((v, j) => (j === i ? { ...v, label: e.target.value } : v)))}
                  />
                </details>
                <button type="button" className="btn btn-sm" onClick={() => trim(x.start, x.end)}>
                  {pm("Set trim")}
                </button>
              </div>
            ))}
            {cues.length > max && (
              <button type="button" className="btn btn-sm" onClick={() => more(max + 50)}>
                {pm("More lines")}
              </button>
            )}
          </div>
        </>
      )}
      <p role="status">{state}</p>
    </div>
  );
}

export function Playback({ blob, input = false, trim }: { blob: Blob; input?: boolean; trim?: Trim }) {
  const pm = usePanels();
  const [open, setOpen] = useState(false);
  return (
    <details
      className="text-[13px]"
      onToggle={(e) => {
        if (e.currentTarget.open || !trim) setOpen(e.currentTarget.open);
      }}
    >
      <summary className="cursor-pointer">
        {input ? pm("Check input playback") : pm("Preview first 5 seconds of export")}
      </summary>
      {open && <SamplePlayer blob={blob} trim={trim} />}
    </details>
  );
}

// Render a slightly wider view in an isolated image. Never attach imported markup to the page.
export function SvgEdges({ svg }: { svg: string }) {
  const pm = usePanels();
  const [message, set] = useState("");
  async function inspect() {
    set(pm("Checking edges…"));
    let url = "";
    try {
      const doc = new DOMParser().parseFromString(svg, "image/svg+xml");
      const root = doc.documentElement;
      if (root.localName !== "svg") throw Error();
      const [x, y, w, h] = (root.getAttribute("viewBox") || "")
        .trim()
        .split(/[\s,]+/)
        .map(Number);
      if (![x, y, w, h].every(Number.isFinite) || w <= 0 || h <= 0) throw Error();
      const k = 768 / Math.max(w, h),
        pad = 32;
      const width = Math.ceil(w * k) + pad * 2,
        height = Math.ceil(h * k) + pad * 2;
      root.setAttribute("width", String(width));
      root.setAttribute("height", String(height));
      root.setAttribute("viewBox", [x - pad / k, y - pad / k, width / k, height / k].join(" "));
      url = URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(root)], { type: "image/svg+xml" }));
      const image = new Image();
      image.src = url;
      await image.decode();
      const c = document.createElement("canvas");
      c.width = width;
      c.height = height;
      const g = c.getContext("2d")!;
      g.drawImage(image, 0, 0, width, height);
      const pixels = g.getImageData(0, 0, width, height).data;
      const edges = new Set<string>();
      for (let i = 0; i < width * height; i++) {
        if (pixels[i * 4 + 3] < 16) continue;
        const col = i % width,
          row = Math.floor(i / width);
        if (col < pad - 1) edges.add(pm("left edge"));
        if (row < pad - 1) edges.add(pm("top edge"));
        if (col > width - pad) edges.add(pm("right edge"));
        if (row > height - pad) edges.add(pm("bottom edge"));
      }
      set(
        (edges.size ? pm("Possible clipping at: {edges}.", { edges: [...edges].join(", ") }) : pm("No overflow detected near the edges.")) +
          " " + pm("This preview expands the viewBox. Percentage sizes, shadows and intentional bleed can affect the result."),
      );
    } catch {
      set(pm("Could not check the edges. A drawable SVG with a viewBox is required."));
    } finally {
      if (url) URL.revokeObjectURL(url);
    }
  }
  return (
    <div>
      <button type="button" className="btn btn-sm" onClick={inspect}>
        {pm("Check SVG edges")}
      </button>
      <p role="status">{message}</p>
    </div>
  );
}

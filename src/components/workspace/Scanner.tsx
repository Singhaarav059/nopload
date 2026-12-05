"use client";

import { useEffect, useRef, useState } from "react";
import { BookOpen, Camera, CameraOff, Check, Circle, Maximize, RotateCcw, RotateCw, ScanSearch, Spline, Timer } from "lucide-react";
import { useI18n } from "../I18n";
import { SteadyWatch, findSpine, joinPages, splitFlat, splitSpread } from "@/lib/pdf/autoshot";
import { detectQuad, pageSize, rotate, textTurn, warp, type Pt, type Quad, type Raster } from "@/lib/pdf/quad";

// The flattened page's long side: 4000 px (about 340 dpi on A4), 3000 on a
// device that reports under 4 GB.
const WARP_SIDE = typeof navigator !== "undefined" && ((navigator as { deviceMemory?: number }).deviceMemory ?? 8) < 4 ? 3000 : 4000;

// Scan to PDF's camera. While the camera runs, the page's corners are found
// a few times a second and outlined. A capture opens the still with four
// draggable corners (found again on the full frame) and a preview of the
// flattened page; Keep warps the page flat at its true shape, turns it so the
// text is upright, and hands it on as a JPEG. Then the camera is back for the
// next page. The looks (Document, B/W, …) are applied when the PDF is built.
//
// Hands-free: with Auto on, a page that holds still with its four corners found
// for about a second is taken and kept by itself (the next one waits until the
// page is turned over). With Book on, a spread of two pages is cut at its
// fold into two pages, left then right.

// After the first page the workspace swaps its empty view for the file list,
// which remounts this component: the camera stays on across that swap.
let shared: MediaStream | null = null;
let stopTimer: ReturnType<typeof setTimeout> | undefined;
let taken = 0;
const isLive = (s: MediaStream | null): s is MediaStream => !!s && s.getVideoTracks().some((tr) => tr.readyState === "live");
const stopShared = () => {
  shared?.getTracks().forEach((tr) => tr.stop());
  shared = null;
};

type Shot = { img: Raster; url: string; auto: Quad | null; autoTurn: number; preview: Raster };
const CORNERS = ["tl", "tr", "br", "bl"] as const;
const LIVE_SIDE = 360;
const PREVIEW_SIDE = 720;

const scaled = (q: Pt[], k: number) => q.map((p) => ({ x: p.x * k, y: p.y * k })) as Quad;
const inset = (w: number, h: number): Quad => [
  { x: w * 0.1, y: h * 0.1 }, { x: w * 0.9, y: h * 0.1 }, { x: w * 0.9, y: h * 0.9 }, { x: w * 0.1, y: h * 0.9 },
];
const whole = (w: number, h: number): Quad => [{ x: 0, y: 0 }, { x: w, y: 0 }, { x: w, y: h }, { x: 0, y: h }];

function toCanvas(r: Raster) {
  const c = document.createElement("canvas");
  c.width = r.width;
  c.height = r.height;
  c.getContext("2d")!.putImageData(new ImageData(r.data as Uint8ClampedArray<ArrayBuffer>, r.width, r.height), 0, 0);
  return c;
}

// A smaller copy of a raster for the preview (nearest pixel is plenty).
function shrink(r: Raster, side: number): Raster {
  const k = Math.min(1, side / Math.max(r.width, r.height));
  if (k === 1) return r;
  const w = Math.max(1, Math.round(r.width * k)), h = Math.max(1, Math.round(r.height * k));
  const out = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    const sy = Math.min(r.height - 1, Math.floor(y / k));
    for (let x = 0; x < w; x++) {
      const i = (sy * r.width + Math.min(r.width - 1, Math.floor(x / k))) * 4, o = (y * w + x) * 4;
      out[o] = r.data[i]; out[o + 1] = r.data[i + 1]; out[o + 2] = r.data[i + 2]; out[o + 3] = 255;
    }
  }
  return { data: out, width: w, height: h };
}

// The flattened page, `turn` degrees clockwise.
function flatten(img: Raster, q: Quad, turn: number, maxSide: number) {
  const s = pageSize(q, img.width, img.height, maxSide);
  return rotate(warp(img, q, s.width, s.height), turn);
}

// The flattened page as one or two pictures (a spread, with Book on) as JPEG files.
function pagesOf(img: Raster, q: Quad, turn: number, book: boolean, curve: boolean): Raster[] {
  const flat = flatten(img, q, turn, WARP_SIDE);
  return book ? (curve ? splitFlat(flat) : splitSpread(flat)) : [flat];
}
const jpegOf = (r: Raster) =>
  new Promise<File | null>((done) => {
    toCanvas(r).toBlob((b) => {
      if (!b) return done(null);
      taken++;
      done(new File([b], `scan-${taken}.jpg`, { type: "image/jpeg" }));
    }, "image/jpeg", 0.92);
  });

export function Scanner({ onCapture }: { onCapture: (f: File[]) => void }) {
  const { t } = useI18n();
  const video = useRef<HTMLVideoElement>(null);
  const [stream, setStream] = useState<MediaStream | null>(() => (isLive(shared) ? shared : null));
  const [denied, setDenied] = useState(false);
  const [flash, setFlash] = useState(false);
  const [found, setFound] = useState<{ q: Quad; w: number; h: number } | null>(null);
  const [shot, setShot] = useState<Shot | null>(null);
  const [corners, setCorners] = useState<Quad | null>(null);
  const [turn, setTurn] = useState(0);
  const [busy, setBusy] = useState(false);
  const [auto, setAuto] = useState(true);
  const [book, setBook] = useState(false);
  // "Flatten the curve": on by default, used only while Book is on.
  const [curve, setCurve] = useState(true);
  const [steady, setSteady] = useState(0);
  const autoRef = useRef(auto);
  const bookRef = useRef(book);
  const curveRef = useRef(curve);
  const watch = useRef(new SteadyWatch());
  const shoot = useRef<(q: Quad) => void>(() => {});
  useEffect(() => { autoRef.current = auto; bookRef.current = book; curveRef.current = curve; }, [auto, book, curve]);

  useEffect(() => {
    clearTimeout(stopTimer);
    // Unmounting (not stopping): give a remount a moment to take the camera over.
    return () => { stopTimer = setTimeout(stopShared, 1500); };
  }, []);

  useEffect(() => {
    const v = video.current;
    if (!v || !stream) return;
    if (v.srcObject !== stream) v.srcObject = stream;
    // A remounted element doesn't always start on its own with a reused stream.
    v.play().catch(() => {});
  }, [stream, shot]);

  useEffect(() => () => { if (shot) URL.revokeObjectURL(shot.url); }, [shot]);

  // Live outline: find the page on a small copy of the frame, a few times a second.
  useEffect(() => {
    if (!stream || shot) return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    const small = document.createElement("canvas");
    const tick = () => {
      const v = video.current;
      if (v && v.videoWidth) {
        const k = Math.min(1, LIVE_SIDE / Math.max(v.videoWidth, v.videoHeight));
        small.width = Math.round(v.videoWidth * k);
        small.height = Math.round(v.videoHeight * k);
        const ctx = small.getContext("2d", { willReadFrequently: true })!;
        ctx.drawImage(v, 0, 0, small.width, small.height);
        const q = detectQuad(ctx.getImageData(0, 0, small.width, small.height));
        const live = q ? scaled(q, 1 / k) : null;
        setFound(live ? { q: live, w: v.videoWidth, h: v.videoHeight } : null);
        const r = watch.current.read(autoRef.current ? live : null, v.videoWidth, v.videoHeight);
        setSteady(r.progress);
        if (r.fire && live) shoot.current(live);
      }
      if (!stopped) timer = setTimeout(tick, 220);
    };
    timer = setTimeout(tick, 120);
    return () => { stopped = true; clearTimeout(timer); setSteady(0); };
  }, [stream, shot]);

  const start = async () => {
    try {
      const s = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: "environment" }, width: { ideal: 4096 }, height: { ideal: 3072 } },
        audio: false,
      });
      shared = s;
      setStream(s);
      setDenied(false);
    } catch {
      setDenied(true);
    }
  };

  const stop = () => {
    stopShared();
    setStream(null);
    setShot(null);
    setFound(null);
  };

  // Auto: the held page is taken, flattened, upright, and kept without a stop.
  const shootNow = (live: Quad) => {
    const v = video.current;
    if (!v || !v.videoWidth || busy) return;
    const c = document.createElement("canvas");
    c.width = v.videoWidth;
    c.height = v.videoHeight;
    const ctx = c.getContext("2d", { willReadFrequently: true })!;
    ctx.drawImage(v, 0, 0);
    const img = ctx.getImageData(0, 0, c.width, c.height);
    setFlash(true);
    setTimeout(() => setFlash(false), 140);
    setBusy(true);
    setTimeout(async () => {
      try {
        const q = detectQuad(img) ?? live;
        const preview = shrink(img, PREVIEW_SIDE);
        const k = preview.width / img.width;
        const turn = textTurn(flatten(preview, scaled(q, k), 0, PREVIEW_SIDE));
        const files = (await Promise.all(pagesOf(img, q, turn, bookRef.current, curveRef.current).map(jpegOf))).filter((f): f is File => !!f);
        if (files.length) onCapture(files);
      } finally {
        setBusy(false);
      }
    }, 30);
  };
  useEffect(() => { shoot.current = shootNow; });

  const capture = () => {
    const v = video.current;
    if (!v || !v.videoWidth) return;
    watch.current.took(found?.q ?? null);
    const c = document.createElement("canvas");
    c.width = v.videoWidth;
    c.height = v.videoHeight;
    const ctx = c.getContext("2d", { willReadFrequently: true })!;
    ctx.drawImage(v, 0, 0);
    const img = ctx.getImageData(0, 0, c.width, c.height);
    setFlash(true);
    setTimeout(() => setFlash(false), 140);
    // The full frame gives sharper corners than the live outline.
    const auto = detectQuad(img);
    const preview = shrink(img, PREVIEW_SIDE);
    const k = preview.width / img.width;
    const autoTurn = auto ? textTurn(flatten(preview, scaled(auto, k), 0, PREVIEW_SIDE)) : 0;
    c.toBlob((b) => {
      if (!b) return;
      setShot({ img, url: URL.createObjectURL(b), auto, autoTurn, preview });
      setCorners(auto ?? inset(img.width, img.height));
      setTurn(autoTurn);
    }, "image/jpeg", 0.9);
  };

  const keep = () => {
    if (!shot || !corners) return;
    setBusy(true);
    // Let the busy state paint before the warp blocks the thread.
    setTimeout(async () => {
      const files = (await Promise.all(pagesOf(shot.img, corners, turn, book, curve).map(jpegOf))).filter((f): f is File => !!f);
      setBusy(false);
      if (!files.length) return;
      setShot(null);
      setCorners(null);
      onCapture(files);
    }, 30);
  };

  if (!stream) {
    return (
      <div className="flex flex-col items-start gap-2">
        <button className="btn btn-quiet" onClick={start}><Camera size={18} /> {t("ws.camera")}</button>
        {denied && <p className="flex items-center gap-1.5 text-[14px] text-muted"><CameraOff size={15} /> {t("ws.cameraDenied")}</p>}
      </div>
    );
  }

  if (shot && corners) {
    return (
      <Adjust shot={shot} corners={corners} setCorners={setCorners} turn={turn} setTurn={setTurn} busy={busy} book={book} setBook={setBook} curve={curve} setCurve={setCurve}
        onKeep={keep} onRetake={() => { setShot(null); setCorners(null); }} />
    );
  }

  return (
    <div className="w-full basis-full">
      <div className="relative mx-auto w-full max-w-[640px] overflow-hidden rounded-xl bg-black">
        <video ref={video} autoPlay playsInline muted className="block max-h-[56vh] w-full object-contain" />
        {found && (
          <svg className="pointer-events-none absolute inset-0 h-full w-full" viewBox={`0 0 ${found.w} ${found.h}`} preserveAspectRatio="xMidYMid meet" aria-hidden>
            <polygon points={found.q.map((p) => `${p.x},${p.y}`).join(" ")} fill="rgb(59 130 246 / 0.18)" stroke="rgb(96 165 250)" strokeWidth={3} vectorEffect="non-scaling-stroke" strokeLinejoin="round" />
          </svg>
        )}
        <div className={`pointer-events-none absolute inset-0 bg-white transition-opacity duration-150 ${flash ? "opacity-70" : "opacity-0"}`} />
        <p role="status" className="absolute inset-x-0 top-3 mx-auto w-fit max-w-[90%] rounded-full bg-black/60 px-3 py-1 text-center text-[13px] text-white">
          {!found ? t("ws.scanLooking") : auto ? t("ws.scanHold") : t("ws.scanFound")}
        </p>
        {auto && found && (
          <div className="pointer-events-none absolute inset-x-0 top-11 mx-auto h-1 w-24 overflow-hidden rounded-full bg-white/30" aria-hidden>
            <div className="h-full rounded-full bg-white" style={{ width: `${steady * 100}%` }} />
          </div>
        )}
        <div className="absolute inset-x-0 bottom-4 flex items-center justify-center">
          {taken > 0 && (
            <span className="absolute start-4 rounded-full bg-black/60 px-3 py-1 text-[13px] text-white">{t("ws.scanCount", { n: taken })}</span>
          )}
          <button className="grid h-16 w-16 place-items-center rounded-full bg-white text-black shadow-lg active:scale-95" aria-label={t("ws.capture")} onClick={capture}>
            <Circle size={52} strokeWidth={1.5} />
          </button>
          <button className="btn btn-sm absolute end-4 bg-black/60 text-white" onClick={stop}>
            {t("ws.scanDone")}
          </button>
        </div>
      </div>
      <div className="mx-auto mt-2 flex w-full max-w-[640px] flex-wrap items-center justify-center gap-2">
        <button type="button" className="btn btn-quiet btn-sm min-h-11" aria-pressed={auto} title={t("ws.scanAutoHint")} onClick={() => setAuto(!auto)}>
          <Timer size={16} /> {t("ws.scanAutoOn")}: {t(auto ? "ws.scanOn" : "ws.scanOff")}
        </button>
        <button type="button" className="btn btn-quiet btn-sm min-h-11" aria-pressed={book} title={t("ws.scanBookHint")} onClick={() => setBook(!book)}>
          <BookOpen size={16} /> {t("ws.scanBook")}: {t(book ? "ws.scanOn" : "ws.scanOff")}
        </button>
        <button type="button" className="btn btn-quiet btn-sm min-h-11" disabled={!book} aria-pressed={book && curve} title={t("ws.scanCurveHint")} onClick={() => setCurve(!curve)}>
          <Spline size={16} /> {t("ws.scanCurve")}: {t(book && curve ? "ws.scanOn" : "ws.scanOff")}
        </button>
      </div>
    </div>
  );
}

function Adjust({ shot, corners, setCorners, turn, setTurn, busy, book, setBook, curve, setCurve, onKeep, onRetake }: {
  shot: Shot; corners: Quad; setCorners: (q: Quad) => void; turn: number; setTurn: (n: number) => void; busy: boolean;
  book: boolean; setBook: (b: boolean) => void; curve: boolean; setCurve: (b: boolean) => void;
  onKeep: () => void; onRetake: () => void;
}) {
  const { t } = useI18n();
  const { width: W, height: H } = shot.img;
  const box = useRef<HTMLDivElement>(null);
  const preview = useRef<HTMLCanvasElement>(null);
  const drag = useRef<{ i: number; dx: number; dy: number } | null>(null);

  // Redraw the flattened preview when the corners or the turn change.
  useEffect(() => {
    const id = setTimeout(() => {
      const c = preview.current;
      if (!c) return;
      const k = shot.preview.width / W;
      const raw = flatten(shot.preview, scaled(corners, k), turn, 360);
      // Book with the curve flattened: the straightened pages, side by side (the toggle is the before/after).
      const flat = book && curve ? joinPages(splitFlat(raw)) : raw;
      c.width = flat.width;
      c.height = flat.height;
      const ctx = c.getContext("2d")!;
      ctx.putImageData(new ImageData(flat.data as Uint8ClampedArray<ArrayBuffer>, flat.width, flat.height), 0, 0);
      // Book: the fold the spread will be cut at.
      const spine = book ? findSpine(flat) : null;
      if (spine !== null) {
        ctx.strokeStyle = "rgb(59 130 246)";
        ctx.lineWidth = 2;
        ctx.setLineDash([6, 4]);
        ctx.beginPath();
        ctx.moveTo(spine, 0);
        ctx.lineTo(spine, flat.height);
        ctx.stroke();
      }
    }, 60);
    return () => clearTimeout(id);
  }, [shot, corners, turn, W, book, curve]);

  const at = (e: React.PointerEvent): Pt => {
    const r = box.current!.getBoundingClientRect();
    return { x: ((e.clientX - r.left) / r.width) * W, y: ((e.clientY - r.top) / r.height) * H };
  };
  const move = (i: number, p: Pt) => {
    const next = [...corners] as Quad;
    next[i] = { x: Math.min(W, Math.max(0, p.x)), y: Math.min(H, Math.max(0, p.y)) };
    setCorners(next);
  };
  const nudge = (i: number, e: React.KeyboardEvent) => {
    const step = (Math.max(W, H) / 200) * (e.shiftKey ? 10 : 1);
    const d = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key];
    if (!d) return;
    e.preventDefault();
    move(i, { x: corners[i].x + d[0], y: corners[i].y + d[1] });
  };
  const outline = corners.map((p) => `${p.x},${p.y}`).join(" ");

  return (
    <div className="w-full basis-full">
      <p className="mb-2 text-center text-[14px] text-muted sm:mb-3">{shot.auto ? t("ws.scanAdjust") : t("ws.scanNoEdges")}</p>
      <div className="flex flex-col items-center gap-2 sm:gap-4 md:flex-row md:items-start md:justify-center">
        <div ref={box} className="relative touch-none select-none"
          style={{ aspectRatio: `${W} / ${H}`, width: `min(100%, calc(60vh * ${W / H}))` }}>
          {/* eslint-disable-next-line @next/next/no-img-element -- a local blob: URL */}
          <img src={shot.url} alt={t("ws.scanPhoto")} className="absolute inset-0 h-full w-full rounded-lg" draggable={false} />
          <svg className="pointer-events-none absolute inset-0 h-full w-full" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-hidden>
            <path d={`M0 0H${W}V${H}H0Z M${outline.replaceAll(" ", " L")}Z`} fillRule="evenodd" fill="rgb(0 0 0 / 0.45)" />
            <polygon points={outline} fill="none" stroke="rgb(96 165 250)" strokeWidth={2.5} vectorEffect="non-scaling-stroke" strokeLinejoin="round" />
          </svg>
          {corners.map((p, i) => (
            <button key={CORNERS[i]} type="button" aria-label={t(`ws.corner.${CORNERS[i]}`)}
              className="absolute grid h-11 w-11 -translate-x-1/2 -translate-y-1/2 cursor-grab touch-none place-items-center rounded-full focus-visible:outline-2 focus-visible:outline-offset-2 active:cursor-grabbing"
              style={{ left: `${(p.x / W) * 100}%`, top: `${(p.y / H) * 100}%` }}
              onPointerDown={(e) => {
                e.currentTarget.setPointerCapture(e.pointerId);
                const q = at(e);
                drag.current = { i, dx: corners[i].x - q.x, dy: corners[i].y - q.y };
              }}
              onPointerMove={(e) => {
                const d = drag.current;
                if (!d || d.i !== i) return;
                const q = at(e);
                move(i, { x: q.x + d.dx, y: q.y + d.dy });
              }}
              onPointerUp={() => { drag.current = null; }}
              onPointerCancel={() => { drag.current = null; }}
              onKeyDown={(e) => nudge(i, e)}>
              <span className="block h-5 w-5 rounded-full border-2 border-white bg-blue-500 shadow-md" />
            </button>
          ))}
        </div>
        <figure className="flex flex-row items-center gap-2 sm:flex-col">
          {/* A fixed box, so redrawing the preview never shifts the photo. */}
          <div className="grid h-[110px] w-[110px] place-items-center sm:h-[220px] sm:w-[220px]">
            <canvas ref={preview} width={1} height={1} role="img" aria-label={t("ws.scanPreview")} className="max-h-full max-w-full rounded border border-black/10 bg-white shadow-sm" />
          </div>
          <div className="flex flex-col gap-1 sm:flex-row">
            <button type="button" className="btn btn-quiet btn-sm min-h-11 min-w-11" aria-pressed={book} aria-label={t("ws.scanBook")} title={t("ws.scanBookHint")} onClick={() => setBook(!book)}><BookOpen size={16} /></button>
            {/* Always there (disabled without Book), so turning Book on moves nothing. */}
            <button type="button" className="btn btn-quiet btn-sm min-h-11 min-w-11" disabled={!book} aria-pressed={book && curve} aria-label={`${t("ws.scanCurve")}: ${t(book && curve ? "ws.scanOn" : "ws.scanOff")}`} title={t("ws.scanCurveHint")} onClick={() => setCurve(!curve)}><Spline size={16} /></button>
            <button type="button" className="btn btn-quiet btn-sm" aria-label={t("ws.rotateLeft")} onClick={() => setTurn((turn + 270) % 360)}><RotateCcw size={16} /></button>
            <button type="button" className="btn btn-quiet btn-sm" aria-label={t("ws.rotateRight")} onClick={() => setTurn((turn + 90) % 360)}><RotateCw size={16} /></button>
          </div>
        </figure>
      </div>
      <div className="mt-2 flex flex-wrap items-center justify-center gap-2 sm:mt-4">
        <button type="button" className="btn btn-quiet btn-sm" onClick={onRetake}>{t("ws.retake")}</button>
        <button type="button" className="btn btn-quiet btn-sm" onClick={() => setCorners(whole(W, H))}><Maximize size={16} /> {t("ws.scanWhole")}</button>
        {shot.auto && (
          <button type="button" className="btn btn-quiet btn-sm" onClick={() => { setCorners(shot.auto!); setTurn(shot.autoTurn); }}><ScanSearch size={16} /> {t("ws.scanAuto")}</button>
        )}
        <button type="button" className="btn btn-primary" disabled={busy} onClick={onKeep}><Check size={18} /> {t("ws.scanKeep")}</button>
      </div>
    </div>
  );
}

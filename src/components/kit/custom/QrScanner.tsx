"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Camera, Copy, ExternalLink, FileUp, Square } from "lucide-react";
import type { KitTool } from "@/lib/kit/types";
import { Result } from "../KitWorkspace";
import { useKitT, type KitT } from "../words";
import { decode } from "@/lib/kit/lib/img";

// Uses the browser's own BarcodeDetector (Chrome and Edge on Android, macOS and
// ChromeOS; Samsung Internet; Opera), which reads every barcode format. Other
// browsers (Firefox, Safari, Chrome on Windows and Linux) get jsQR, loaded on
// first use, for QR codes, and our own reader for the common 1D barcodes
// (EAN-13, EAN-8, UPC-A, UPC-E, Code 128, Code 93, Code 39, ITF), which also
// gets a turn when BarcodeDetector finds nothing. Nothing is sent anywhere.
type Det = { detect(src: CanvasImageSource | ImageBitmap): Promise<{ rawValue: string; format: string }[]> };
type DetCtor = { new (o?: { formats: string[] }): Det; getSupportedFormats(): Promise<string[]> };
const Ctor = () => (typeof window !== "undefined" ? (window as unknown as { BarcodeDetector?: DetCtor }).BarcodeDetector : undefined);

// jsQR (unless `qr` is false) and the 1D reader behind the same detect() shape. Frames are scaled to at
// most 1000 px on the long side, which keeps a camera frame well under 100 ms.
async function jsDetector(qr = true): Promise<Det> {
  const [jsQR, { decodeBarcode1d }] = await Promise.all([qr ? import("jsqr").then((m) => m.default) : null, import("@/lib/kit/lib/barcode1d")]);
  const c = document.createElement("canvas"), x = c.getContext("2d", { willReadFrequently: true })!;
  return {
    async detect(src) {
      const v = src as HTMLVideoElement & ImageBitmap;
      const w0 = v.videoWidth || v.width, h0 = v.videoHeight || v.height;
      if (!w0 || !h0) return [];
      const k = Math.min(1, 1000 / Math.max(w0, h0));
      c.width = Math.round(w0 * k); c.height = Math.round(h0 * k);
      x.drawImage(src, 0, 0, c.width, c.height);
      const px = x.getImageData(0, 0, c.width, c.height).data;
      const r = jsQR?.(px, c.width, c.height, { inversionAttempts: "attemptBoth" });
      if (r?.data) return [{ rawValue: r.data, format: "qr_code" }];
      const b = decodeBarcode1d(px, c.width, c.height);
      return b ? [{ rawValue: b.value, format: b.format }] : [];
    },
  };
}

type Hit = { value: string; format: string; at: number };
const FORMAT: Record<string, string> = { qr_code: "QR code", ean_13: "EAN-13", ean_8: "EAN-8", upc_a: "UPC-A", upc_e: "UPC-E", code_128: "Code 128", code_39: "Code 39", code_93: "Code 93", itf: "ITF", codabar: "Codabar", data_matrix: "Data Matrix", aztec: "Aztec", pdf417: "PDF417" };

function describe(v: string, t: KitT): { kind: string; rows: [string, string][]; href?: string } {
  if (/^https?:\/\//i.test(v)) return { kind: t("Web link"), rows: [[t("Address"), v]], href: v };
  if (/^WIFI:/i.test(v)) { const g = (k: string) => v.match(new RegExp(`[;:]${k}:((?:\\\\.|[^;])*)`, "i"))?.[1]?.replace(/\\(.)/g, "$1") ?? ""; return { kind: t("Wi-Fi network"), rows: [[t("Network"), g("S")], [t("Password"), g("P")], [t("Security"), g("T") || t("None")], [t("Hidden"), /H:true/i.test(v) ? t("Yes") : t("No")]] }; }
  if (/^mailto:/i.test(v)) return { kind: t("Email"), rows: [[t("To"), decodeURIComponent(v.slice(7).split("?")[0])]], href: v };
  if (/^tel:/i.test(v)) return { kind: t("Phone number"), rows: [[t("Number"), v.slice(4)]], href: v };
  if (/^(smsto|sms):/i.test(v)) { const [, n, ...m] = v.split(":"); return { kind: t("Text message"), rows: [[t("To"), n], [t("Message"), m.join(":")]] }; }
  if (/^BEGIN:VCARD/i.test(v)) { const g = (k: string) => v.match(new RegExp(`^${k}[^:]*:(.*)$`, "im"))?.[1]?.trim() ?? ""; return { kind: t("Contact card"), rows: ([[t("Name"), g("FN") || g("N").replace(/;/g, " ").trim()], [t("Phone"), g("TEL")], [t("Email"), g("EMAIL")], [t("Organisation"), g("ORG")], [t("Website"), g("URL")]] as [string, string][]).filter((r) => r[1]) }; }
  if (/^BEGIN:VEVENT|BEGIN:VCALENDAR/i.test(v)) { const g = (k: string) => v.match(new RegExp(`^${k}[^:]*:(.*)$`, "im"))?.[1]?.trim() ?? ""; return { kind: t("Calendar event"), rows: ([[t("Title"), g("SUMMARY")], [t("Starts"), g("DTSTART")], [t("Ends"), g("DTEND")], [t("Where"), g("LOCATION")]] as [string, string][]).filter((r) => r[1]) }; }
  if (/^geo:/i.test(v)) { const [lat, lon] = v.slice(4).split(/[,?]/); return { kind: t("Location"), rows: [[t("Latitude"), lat], [t("Longitude"), lon]] }; }
  if (/^upi:\/\//i.test(v)) { const p = new URLSearchParams(v.split("?")[1] ?? ""); return { kind: t("UPI payment request"), rows: ([[t("Pay to"), p.get("pn") ?? ""], [t("UPI ID"), p.get("pa") ?? ""], [t("Amount"), p.get("am") ? `${p.get("am")} ${p.get("cu") ?? "INR"}` : t("Not set")], [t("Note"), p.get("tn") ?? ""]] as [string, string][]).filter((r) => r[1]) }; }
  return { kind: /^\d+$/.test(v) ? t("Number") : t("Text"), rows: [] };
}

export default function QrScanner({ tool }: { tool: KitTool }) {
  const t = useKitT();
  // Read after hydration, so the server's HTML (which can't know) still matches.
  const native = useSyncExternalStore(() => () => {}, () => !!Ctor(), () => true);
  const [on, setOn] = useState(false);
  const [hits, setHits] = useState<Hit[]>([]);
  const [err, setErr] = useState("");
  const [copied, setCopied] = useState(false), [copiedAll, setCopiedAll] = useState(false);
  const [cams, setCams] = useState<MediaDeviceInfo[]>([]), [cam, setCam] = useState("");
  const [drag, setDrag] = useState(false);
  const video = useRef<HTMLVideoElement>(null), stream = useRef<MediaStream | null>(null), det = useRef<Det | null>(null);

  const getDet = async () => {
    if (det.current) return det.current;
    const C = Ctor();
    if (!C) return (det.current = await jsDetector()); let f: string[] = ["qr_code"]; try { f = await C.getSupportedFormats(); } catch { /* default */ }
    // When the browser's detector finds nothing (some report few or no formats), our readers try the same frame.
    const native = f.length ? new C({ formats: f }) : null, own = await jsDetector(!f.includes("qr_code"));
    return (det.current = { async detect(src) { const r = native ? await native.detect(src).catch(() => []) : []; return r.length ? r : own.detect(src); } });
  };
  const add = (value: string, format: string) => setHits((h) => (h[0]?.value === value ? h : [{ value, format, at: Date.now() }, ...h.filter((x) => x.value !== value)].slice(0, 20)));
  const stop = () => { stream.current?.getTracks().forEach((k) => k.stop()); stream.current = null; if (video.current) video.current.srcObject = null; setOn(false); };
  useEffect(() => () => stream.current?.getTracks().forEach((k) => k.stop()), []);

  useEffect(() => {
    if (!on) return;
    let live = true;
    // Poll a few times a second; setInterval keeps working when rAF is throttled.
    const h = setInterval(async () => {
      const v = video.current; if (!live || !v || v.readyState < 2) return;
      try { const r = await (await getDet()).detect(v); if (live && r[0]) { add(r[0].rawValue, r[0].format); navigator.vibrate?.(60); } } catch { /* frame not ready */ }
    }, 250);
    return () => { live = false; clearInterval(h); };
  }, [on]);

  async function startCam(deviceId = cam) {
    setErr("");
    try {
      stream.current?.getTracks().forEach((k) => k.stop());
      const s = await navigator.mediaDevices.getUserMedia({ video: deviceId ? { deviceId: { exact: deviceId }, width: { ideal: 1280 } } : { facingMode: { ideal: "environment" }, width: { ideal: 1280 } }, audio: false });
      stream.current = s; setOn(true);
      // Device names are only readable once the camera is allowed.
      try { const all = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === "videoinput"); setCams(all); setCam(s.getVideoTracks()[0]?.getSettings().deviceId ?? deviceId); } catch { /* not listed */ }
      requestAnimationFrame(() => { if (video.current) { video.current.srcObject = s; void video.current.play().catch(() => {}); } });
    } catch (e) {
      const n = (e as DOMException)?.name;
      setErr(n === "NotAllowedError" ? t("Camera permission was denied. Allow it in the address bar, or scan an image instead.") : n === "NotFoundError" ? t("No camera found. You can scan an image instead.") : (e as Error).message);
    }
  }
  async function fromFile(f?: File | null) {
    if (!f) return;
    setErr("");
    try {
      const bmp = await decode(f), r = await (await getDet()).detect(bmp); bmp.close?.();
      if (!r.length) setErr(t("No code found in that image. Try a sharper or closer photo."));
      r.forEach((x) => add(x.rawValue, x.format));
    } catch (e) { setErr((e as Error).message || t("Couldn't read that image.")); }
  }

  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => { const f = [...(e.clipboardData?.files ?? [])].find((x) => x.type.startsWith("image/")); if (f) { e.preventDefault(); void fromFile(f); } };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  });
  const last = hits[0], info = last ? describe(last.value, t) : null;
  return (
    <div className={`grid gap-4 rounded-[18px] ${drag ? "outline-2 outline-offset-4 outline-dashed outline-brand" : ""}`}
      onDragOver={(e) => { if (e.dataTransfer.types.includes("Files")) { e.preventDefault(); setDrag(true); } }} onDragLeave={() => setDrag(false)}
      onDrop={(e) => { e.preventDefault(); setDrag(false); void fromFile([...e.dataTransfer.files].find((x) => x.type.startsWith("image/") || /\.(heic|heif)$/i.test(x.name))); }}>
      <div className="flex flex-wrap items-center gap-2">
        {!on ? <button type="button" className="btn btn-primary" onClick={() => void startCam()}><Camera size={16} />{t("Scan with camera")}</button> : <button type="button" className="btn btn-primary" onClick={stop}><Square size={16} />{t("Stop camera")}</button>}
        <label className="btn cursor-pointer"><FileUp size={16} />{t("Scan an image")}<input type="file" accept="image/*,.heic,.heif" className="sr-only" onChange={(e) => { void fromFile(e.target.files?.[0]); e.target.value = ""; }} /></label>
        {on && cams.length > 1 && <select className="field h-10 w-auto" aria-label={t("Camera")} value={cam} onChange={(e) => { setCam(e.target.value); void startCam(e.target.value); }}>{cams.map((c, i) => <option key={c.deviceId} value={c.deviceId}>{c.label || t("Camera {n}", { n: i + 1 })}</option>)}</select>}
        <span className="text-[13px] text-muted">{t("or drop or paste (Ctrl/⌘+V) a picture of a code")}</span>
      </div>
      {!native && <p className="text-[13px] text-muted">{t("This browser reads QR codes and the common barcodes (EAN, UPC, Code 128, Code 93, Code 39, ITF). For Data Matrix, Aztec or PDF417, use Chrome or Edge on Android, Mac or Chromebook.")}</p>}
      {on && (
        <div className="card relative overflow-hidden p-0">
          <video ref={video} playsInline muted className="aspect-[4/3] max-h-[60vh] w-full bg-black object-cover" />
          <div aria-hidden className="pointer-events-none absolute inset-0 grid place-items-center"><div className="aspect-square w-[55%] max-w-[320px] rounded-[24px] border-4 border-white/90 shadow-[0_0_0_9999px_rgb(0_0_0/.35)]" /></div>
        </div>
      )}
      <section aria-live="polite" className="grid gap-3">
        {err && <Result tool={tool} out={{ error: err }} />}
        {last && info && (
          <div className="card grid gap-3 p-4">
            <div className="text-[13px] font-medium text-muted">{info.kind} · {last.format === "qr_code" ? t("QR code") : FORMAT[last.format] ?? last.format}</div>
            <div className="break-all font-mono text-[15px]">{last.value}</div>
            {info.rows.length > 0 && <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-[14px]">{info.rows.map(([k, v]) => <div key={k} className="contents"><dt className="text-muted">{k}</dt><dd className="break-all font-medium">{v}</dd></div>)}</dl>}
            <div className="flex flex-wrap gap-2">
              <button type="button" className="btn" onClick={() => { void navigator.clipboard?.writeText(last.value); setCopied(true); setTimeout(() => setCopied(false), 1200); }}><Copy size={16} />{copied ? t("Copied") : t("Copy")}</button>
              {info.href && /^https?:/i.test(info.href) && <a className="btn" href={info.href} target="_blank" rel="noopener noreferrer nofollow"><ExternalLink size={16} />{t("Open link")}</a>}
              {info.href && !/^https?:/i.test(info.href) && <a className="btn" href={info.href}><ExternalLink size={16} />{t("Open")}</a>}
            </div>
            {info.href && /^https?:/i.test(info.href) && <p className="text-[13px] text-muted">{t("Check the address before opening: QR codes can point anywhere.")}</p>}
          </div>
        )}
        {hits.length > 1 && (
          <div className="card p-4"><div className="mb-2 flex items-center justify-between gap-2 text-[13px] font-medium text-muted"><span>{t("Earlier scans")}</span><span className="flex gap-2"><button type="button" className="pill h-7 px-3" onClick={() => { void navigator.clipboard?.writeText(hits.map((h) => h.value).join("\n")); setCopiedAll(true); setTimeout(() => setCopiedAll(false), 1200); }}>{copiedAll ? t("Copied") : t("Copy all")}</button><button type="button" className="pill h-7 px-3" onClick={() => setHits([])}>{t("Clear")}</button></span></div><ul className="grid gap-1 text-[14px]">{hits.slice(1).map((h) => <li key={h.at} className="truncate font-mono">{h.value}</li>)}</ul></div>
        )}
      </section>
    </div>
  );
}

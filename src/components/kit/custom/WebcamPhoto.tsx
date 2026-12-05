"use client";

import { useEffect, useRef, useState } from "react";
import { SecondsField } from "./SecondsField";
import { Camera, Download, Power, Trash2, X } from "lucide-react";
import type { KitTool } from "@/lib/kit/types";
import { bytes } from "@/lib/kit/types";
import { Result } from "../KitWorkspace";
import { useKitT } from "../words";

type Shot = { url: string; blob: Blob; name: string; w: number; h: number };

// Take still photos with the camera. They stay in this tab until saved.
export default function WebcamPhoto({ tool }: { tool: KitTool }) {
  const t = useKitT();
  const [cams, setCams] = useState<MediaDeviceInfo[]>([]);
  const [cam, setCam] = useState("");
  const [on, setOn] = useState(false);
  const [mirror, setMirror] = useState(true);
  const [delay, setDelay] = useState(0);
  const [fmt, setFmt] = useState<"image/jpeg" | "image/png" | "image/webp">("image/jpeg");
  const [count, setCount] = useState(0); // countdown seconds left
  const [flash, setFlash] = useState(false);
  const [shots, setShots] = useState<Shot[]>([]);
  const [err, setErr] = useState("");
  const video = useRef<HTMLVideoElement>(null), stream = useRef<MediaStream | null>(null);
  const urls = useRef<string[]>([]), timer = useRef<ReturnType<typeof setInterval> | undefined>(undefined);

  const stop = () => { clearInterval(timer.current); setCount(0); stream.current?.getTracks().forEach((k) => k.stop()); stream.current = null; if (video.current) video.current.srcObject = null; setOn(false); };
  useEffect(() => () => { clearInterval(timer.current); stream.current?.getTracks().forEach((k) => k.stop()); urls.current.forEach((u) => URL.revokeObjectURL(u)); }, []);

  async function start(id = cam) {
    setErr("");
    if (!navigator.mediaDevices?.getUserMedia) { setErr(t("The camera needs a secure (https) page and a modern browser.")); return; }
    stream.current?.getTracks().forEach((k) => k.stop());
    try {
      const s = await navigator.mediaDevices.getUserMedia({ audio: false, video: { deviceId: id ? { exact: id } : undefined, width: { ideal: 1920 }, height: { ideal: 1080 } } });
      stream.current = s;
      if (video.current) { video.current.srcObject = s; await video.current.play().catch(() => {}); }
      setOn(true);
      setCams((await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === "videoinput"));
    } catch (e) {
      const n = (e as DOMException)?.name;
      setErr(n === "NotAllowedError" ? t("Camera access was denied. Allow it in the address bar and try again.") : n === "NotFoundError" || n === "OverconstrainedError" || n === "NotSupportedError" ? t("No camera was found.") : n === "NotReadableError" ? t("Another app is using the camera. Close it and try again.") : (e as Error).message);
      setOn(false);
    }
  }

  function capture() {
    const v = video.current; if (!v || !v.videoWidth) return;
    const c = document.createElement("canvas"); c.width = v.videoWidth; c.height = v.videoHeight;
    const g = c.getContext("2d")!;
    if (mirror) { g.translate(c.width, 0); g.scale(-1, 1); }
    g.drawImage(v, 0, 0);
    setFlash(true); setTimeout(() => setFlash(false), 180);
    c.toBlob((blob) => {
      if (!blob) { setErr(t("This browser couldn't save the photo.")); return; }
      const url = URL.createObjectURL(blob); urls.current.push(url);
      const stamp = new Date().toISOString().slice(0, 19).replace(/[T:]/g, "-"), ext = (blob.type || fmt).split("/")[1].replace("jpeg", "jpg"); // Safari has no WebP encoder and hands back PNG
      setShots((s) => [{ url, blob, name: `photo-${stamp}${s.length ? `-${s.length + 1}` : ""}.${ext}`, w: c.width, h: c.height }, ...s]);
    }, fmt, 0.92);
  }
  function shoot() {
    if (!delay) return capture();
    let left = delay; setCount(left);
    clearInterval(timer.current);
    timer.current = setInterval(() => { left -= 1; setCount(left); if (left <= 0) { clearInterval(timer.current); capture(); } }, 1000);
  }
  const remove = (s: Shot) => { URL.revokeObjectURL(s.url); setShots((all) => all.filter((x) => x !== s)); };

  return (
    <div className="grid gap-4">
      <div className="card relative grid aspect-video place-items-center overflow-hidden bg-black p-0">
        <video ref={video} playsInline muted className={`h-full w-full object-contain ${on ? "" : "hidden"}`} style={mirror ? { transform: "scaleX(-1)" } : undefined} aria-label={t("Camera preview")} />
        {!on && <div className="grid place-items-center gap-3 p-6 text-center text-white/80"><Camera size={32} aria-hidden /><span>{t("Turn the camera on to take photos. They stay on this device.")}</span></div>}
        {count > 0 && <div className="absolute inset-0 grid place-items-center text-[96px] font-semibold text-white [text-shadow:0_2px_12px_rgb(0_0_0/.6)]" aria-live="assertive">{count}</div>}
        {flash && <div className="absolute inset-0 bg-white/80" aria-hidden />}
      </div>
      <div className="card flex flex-wrap items-end gap-4 p-4">
        {cams.length > 1 && <label className="grid gap-1 text-[13px] font-medium text-muted">{t("Camera")}<select className="field min-w-[200px]" value={cam} onChange={(e) => { setCam(e.target.value); if (on) void start(e.target.value); }}><option value="">{t("Default")}</option>{cams.map((d, i) => <option key={d.deviceId || i} value={d.deviceId}>{d.label || t("Camera {n}", { n: i + 1 })}</option>)}</select></label>}
        <SecondsField label={t("Timer")} value={delay} set={setDelay} presets={[3, 5, 10]} max={600} zero={t("No timer")} />
        <label className="grid gap-1 text-[13px] font-medium text-muted">{t("Save as")}<select className="field w-28" value={fmt} onChange={(e) => setFmt(e.target.value as "image/png")}><option value="image/jpeg">JPG</option><option value="image/png">PNG</option><option value="image/webp">WebP</option></select></label>
        <label className="flex h-10 items-center gap-2 text-[15px]"><input type="checkbox" checked={mirror} onChange={(e) => setMirror(e.target.checked)} />{t("Mirror")}</label>
      </div>
      <div className="flex flex-wrap gap-2">
        {!on ? <button type="button" className="btn btn-primary" onClick={() => start()}><Power size={16} />{t("Turn camera on")}</button> : (
          <>
            <button type="button" className="btn btn-primary" onClick={shoot} disabled={count > 0}><Camera size={16} />{t("Take photo")}</button>
            <button type="button" className="btn" onClick={stop}><X size={16} />{t("Turn camera off")}</button>
          </>
        )}
      </div>
      {err && <Result out={{ error: err }} tool={tool} />}
      {shots.length > 0 && (
        <section className="grid gap-3" aria-label={t("Photos")}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-[15px] font-medium">{t("{n|one:# photo|other:# photos}", { n: shots.length })}</h2>
            {shots.length > 1 && <button type="button" className="btn" onClick={() => { shots.forEach((s) => URL.revokeObjectURL(s.url)); setShots([]); }}><Trash2 size={16} />{t("Clear all")}</button>}
          </div>
          <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {shots.map((s) => (
              <li key={s.url} className="card grid gap-2 p-2">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={s.url} alt={s.name} className="aspect-video w-full rounded-[12px] bg-black object-contain" />
                <div className="flex items-center gap-2 px-1 text-[13px] text-muted"><span className="tabular min-w-0 flex-1 truncate">{s.w} × {s.h} · {bytes(s.blob.size)}</span>
                  <a className="icon-btn h-8 w-8" href={s.url} download={s.name} aria-label={t("Save {name}", { name: s.name })}><Download size={15} /></a>
                  <button type="button" className="icon-btn h-8 w-8" aria-label={t("Delete {name}", { name: s.name })} onClick={() => remove(s)}><Trash2 size={15} /></button>
                </div>
              </li>
            ))}
          </ul>
          {shots.length > 1 && <Result out={{ files: shots.map((s) => ({ name: s.name, blob: s.blob })), zip: "photos.zip", note: t("All photos in one ZIP") }} tool={tool} />}
        </section>
      )}
    </div>
  );
}

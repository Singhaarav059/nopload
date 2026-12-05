"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useI18n } from "../I18n";
import { humanSize } from "@/lib/pdf/common";
import type { ImageChoice, ImageInfo } from "@/lib/pdf/optimize";

// Compress PDF: every picture in the file with its thumbnail, size and the
// resolution it is drawn at, each set to Keep, Medium or Strong one by one.
// What isn't touched follows the level chosen beside it. The total under the
// list is predicted with the same encoder a run uses, so it moves as you pick.
// The picks travel in the `imagePlan` option (a JSON object, image → choice).
const CHOICES: ImageChoice[] = ["keep", "medium", "strong"];

function Thumb({ info }: { info: ImageInfo }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    c.width = info.thumb.width;
    c.height = info.thumb.height;
    c.getContext("2d")?.putImageData(new ImageData(new Uint8ClampedArray(info.thumb.data), info.thumb.width, info.thumb.height), 0, 0);
  }, [info]);
  return <canvas ref={ref} aria-hidden className="max-h-14 max-w-14 rounded-[4px] border border-line bg-white object-contain" />;
}

// What an untouched picture becomes under the level beside the list.
function followed(level: string, i: ImageInfo) {
  return level === "extreme" ? i.est.strong : level === "light" ? i.est.keep : i.est.medium;
}

export function ImagePicker({ file, level, plan, setPlan }: { file: File; level: string; plan: Record<string, ImageChoice>; setPlan: (p: Record<string, ImageChoice>) => void }) {
  const { t } = useI18n();
  const [data, setData] = useState<{ images: ImageInfo[]; fileBytes: number } | null>(null);
  const [failed, setFailed] = useState(false);
  // The picker is remounted per file (key), so it starts with no picks: the ids belong to the file they were made for.
  useEffect(() => {
    let live = true;
    setPlan({});
    (async () => {
      const { inspectImages } = await import("@/lib/pdf/optimize");
      const r = await inspectImages(file);
      if (live) setData(r);
    })().catch(() => live && setFailed(true));
    return () => {
      live = false;
    };
    // setPlan is stable per file; only a new file restarts the scan.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [file]);

  const total = useMemo(() => {
    if (!data) return 0;
    let sum = data.fileBytes;
    for (const i of data.images) {
      const c = plan[i.key];
      sum += (c ? i.est[c] : followed(level, i)) - i.bytes;
    }
    return Math.max(0, sum);
  }, [data, plan, level]);

  if (failed || (data && !data.images.length)) return null;
  const pick = (key: string, c: ImageChoice) => {
    const next = { ...plan };
    if (next[key] === c) delete next[key];
    else next[key] = c;
    setPlan(next);
  };
  const touched = Object.keys(plan).length;
  return (
    <section data-image-picker className="mt-5 rounded-2xl border border-line bg-surface p-3.5">
      <div className="mb-2 flex min-h-8 items-center justify-between gap-3 text-[13px]">
        <p className="font-medium">{data ? t("ip.title", { n: data.images.length }) : t("ip.scanning")}</p>
        {touched > 0 && <button type="button" className="btn btn-quiet btn-sm" onClick={() => setPlan({})}>{t("ip.reset")}</button>}
      </div>
      <ul className="h-[min(30vh,230px)] space-y-2 overflow-y-auto pe-1">
        {(data?.images ?? []).map((i, n) => (
          <li key={i.key} data-image-row={n + 1} className="grid grid-cols-[56px_1fr] items-center gap-x-3 gap-y-1.5 rounded-xl border border-line p-2 sm:grid-cols-[56px_1fr_auto]">
            <div className="grid h-14 w-14 place-items-center"><Thumb info={i} /></div>
            <div className="min-w-0 text-[12.5px] tabular">
              <p className="truncate">{i.w}×{i.h} px{i.ppi ? ` · ${i.ppi} ppi` : ""}</p>
              <p className="text-muted">{humanSize(i.bytes)} → {humanSize(plan[i.key] ? i.est[plan[i.key]] : followed(level, i))}</p>
            </div>
            <div role="group" aria-label={`${i.w}×${i.h}`} className="col-span-2 grid grid-cols-3 gap-1 sm:col-span-1">
              {CHOICES.map((c) => (
                <button key={c} type="button" aria-pressed={plan[i.key] === c} onClick={() => pick(i.key, c)}
                  className={`h-11 rounded-lg border px-2.5 text-[12.5px] sm:h-8 ${plan[i.key] === c ? "border-ink bg-ink text-bg" : "border-line text-ink-2 hover:border-ink-2"}`}>
                  {t(`ip.${c}`)}
                </button>
              ))}
            </div>
          </li>
        ))}
      </ul>
      <p className="mt-2 flex min-h-5 items-baseline justify-between gap-3 text-[13px] tabular" aria-live="polite">
        <span className="text-muted">{t("ip.hint")}</span>
        {data && <span className="font-medium">{t("ip.total", { was: humanSize(data.fileBytes), now: humanSize(total) })}</span>}
      </p>
    </section>
  );
}

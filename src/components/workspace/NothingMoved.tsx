"use client";

import { useEffect, useState } from "react";
import { CircleCheck, TriangleAlert } from "lucide-react";
import type { EditorItem } from "@/lib/pdf/edit";
import { spotsOutside, type Spot } from "@/lib/pdf/unmoved";
import { useI18n } from "../I18n";

// Where a change to the page's content may draw, on purpose: where it was and
// where it is now (turned: the circle it turns in), and a paragraph's text,
// once longer, running on below it.
export function changedAreas(items: EditorItem[]): Spot[] {
  const out: Spot[] = [];
  for (const it of items) {
    const s = it.source;
    const boxes: Spot[] = [{ x: it.x, y: it.y, w: it.w, h: it.h }];
    if (s) boxes.push({ x: s.x, y: s.y, w: s.w ?? it.w, h: s.h ?? it.h });
    if (it.kind === "paraEdit" && s && (it.text ?? "") !== s.was) {
      const grow = Math.max(1, (it.text ?? "").length / Math.max(1, s.was.length));
      const line = (s.h ?? it.h) / Math.max(1, s.lines ?? 1);
      boxes.push({ x: Math.min(it.x, s.x), y: it.y, w: Math.max(it.w, s.w ?? it.w), h: it.h * grow * 1.15 + line * 2 });
    }
    for (const b of boxes) {
      if (it.rotate) {
        const r = Math.hypot(b.w, b.h) / 2, cx = b.x + b.w / 2, cy = b.y + b.h / 2;
        out.push({ x: cx - r, y: cy - r, w: 2 * r, h: 2 * r });
      } else out.push(b);
    }
  }
  return out;
}

const pixelsOf = (url: string, w: number, h: number) => new Promise<Uint8ClampedArray>((ok, fail) => {
  const img = new Image();
  img.onload = () => {
    const c = document.createElement("canvas");
    [c.width, c.height] = [w, h];
    const ctx = c.getContext("2d", { willReadFrequently: true });
    if (!ctx) return fail(new Error("no canvas"));
    ctx.drawImage(img, 0, 0, w, h);
    const d = ctx.getImageData(0, 0, w, h).data;
    c.width = c.height = 0;
    ok(d);
  };
  img.onerror = () => fail(new Error("image"));
  img.src = url;
});

// The proof, under the panel's editing controls: the page as edited against
// the page as it was, outside what was changed on purpose. Anything else that
// differs is counted, and can be outlined on the page (onSpots).
export function NothingMoved({ before, after, items, size, onSpots }: {
  before: string | null; // the page as it was
  after: string | null; // the page as edited (the preview, once drawn)
  items: EditorItem[]; // this page's content changes
  size: { w: number; h: number }; // px, both pages drawn at it
  onSpots: (s: Spot[] | null) => void;
}) {
  const { t } = useI18n();
  const [result, setResult] = useState<{ key: string; spots: Spot[]; share: number } | null>(null);
  const [shown, setShown] = useState(false);
  const key = `${before}|${after}`;
  useEffect(() => {
    if (!before || !after || before === after) return;
    let live = true;
    const areas = changedAreas(items);
    // Compared at most 900 px across: enough to see a letter move.
    const k = Math.min(1, 900 / size.w), w = Math.max(1, Math.round(size.w * k)), h = Math.max(1, Math.round(size.h * k));
    Promise.all([pixelsOf(before, w, h), pixelsOf(after, w, h)]).then(([a, b]) => {
      if (!live) return;
      const r = spotsOutside(a, b, w, h, areas);
      setResult({ key, spots: r.spots, share: r.checked / (w * h) });
    }).catch(() => live && setResult(null));
    return () => {
      live = false;
    };
    // items: only their places matter, and a new preview (`after`) follows any change to them.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, size.w, size.h]);
  const now = result?.key === key ? result : null;
  useEffect(() => {
    onSpots(now && shown && now.spots.length ? now.spots : null);
  }, [now, shown, onSpots]);
  useEffect(() => () => onSpots(null), [onSpots]);
  if (!now) return null;
  const pct = Math.round(now.share * 100);
  return now.spots.length ? (
    <div data-nothing-moved="spots" className="flex items-start gap-2 rounded-xl bg-[color-mix(in_oklab,var(--warning,#e2a12b)_14%,transparent)] p-3 text-[13px] text-ink-2">
      <TriangleAlert size={16} className="mt-0.5 shrink-0 text-[var(--warning,#c98a12)]" />
      <span className="min-w-0 flex-1">
        {t("ed.movedSpots", { n: now.spots.length })}{" "}
        <button type="button" className="font-semibold text-ink underline underline-offset-2" aria-pressed={shown} onClick={() => setShown((v) => !v)}>
          {t(shown ? "ed.movedHide" : "ed.movedShow")}
        </button>
      </span>
    </div>
  ) : (
    <p data-nothing-moved="ok" className="flex items-start gap-2 rounded-xl bg-[color-mix(in_oklab,var(--success)_12%,transparent)] p-3 text-[13px] text-ink-2">
      <CircleCheck size={16} className="mt-0.5 shrink-0 text-[var(--success)]" />
      <span>{t("ed.nothingMoved", { pct })}</span>
    </p>
  );
}

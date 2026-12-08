"use client";

// What's on screen while a tool works: a little scene of the job itself,
// drawn with the same pen as the tool icons (src/lib/sketch): pages slide
// together and a paperclip drops on (merge), scissors run down a dashed line
// and the halves part (split), a press squeezes the page (compress), the page
// flips from one format to the other (convert), a padlock drops and clicks
// shut (protect), a beam reads the page line by line (OCR, search), a pen
// writes (sign, edit), crop marks close in, sound bars bounce, and anything
// else goes through a little machine with turning gears. A photo you're
// working on is the photo in the scene. Only transforms, opacity and the pen's
// stroke move (src/app/sketch.css, "work scenes"); reduced motion holds still.

import { useEffect, useId, useMemo, useState } from "react";
import { iconOf } from "@/components/Glyph";
import { compose } from "@/lib/sketch/compose";
import { draw, fill, rng, type Op, type Place } from "@/lib/sketch/pen";
import { MODS, SUBJECTS } from "@/lib/sketch/glyphs";
// A paperclip, one wire (dropped on in the merge scene).
const CLIP_D = "M33.6 35.4V19.4C33.7 12.6 28.4 9.6 22.4 10C15.4 10.4 11.4 15.6 11.8 22.8C12.2 30.2 16.2 34.6 21.6 34.4C25.2 34.2 27.4 31.8 27.6 28.6V19.6";

type Of = Parameters<typeof iconOf>[0];

// Which scene plays for a tool's action mark (src/lib/sketch/pick.ts).
const SCENE: Record<string, Scene> = {
  merge: "merge", link: "merge", plus: "merge",
  scissors: "split", minus: "split", out: "split",
  squeeze: "squeeze", drop: "squeeze",
  rotate: "turn", flip: "turn", reverse: "turn", loop: "turn",
  convert: "convert", arrow: "convert", down: "convert", up: "convert",
  lock: "lock", unlock: "lock", key: "lock", shield: "lock",
  search: "scan", eye: "scan", text: "scan", numbers: "scan", sort: "scan", count: "scan", filter: "scan", equals: "scan", hash: "scan",
  pencil: "write", sign: "write", eraser: "write", sparkle: "write", stamp: "stamp",
  crop: "crop", expand: "crop", frame: "crop",
  sound: "sound", rec: "sound", play: "sound", bar: "sound",
};
type Scene = "merge" | "split" | "squeeze" | "turn" | "convert" | "lock" | "scan" | "write" | "stamp" | "crop" | "sound" | "machine";

// Formats a photo can be shown from directly.
const SHOWABLE = /^image\/(jpeg|png|webp|gif|avif|bmp|svg\+xml)$/;

const W = 240, H = 150;
// A 48-unit glyph shape at the stage's centre, scaled.
const at = (s: number, cx = W / 2, cy = H / 2 + 4): Place => ({ x: cx - 24 * s, y: cy - 24 * s, s });

export function sceneOf(of: Of): Scene {
  const { icon } = iconOf(of);
  return SCENE[icon.m ?? ""] ?? (icon.s === "audio" || icon.s === "music" || icon.s === "mic" ? "sound" : "machine");
}

export function WorkScene({ of, file, className = "" }: { of: Of; file?: File | Blob | null; className?: string }) {
  const { icon, colour, seed } = iconOf(of);
  const scene = sceneOf(of);
  const art = useMemo(() => compose(icon, seed), [icon, seed]);
  const uid = useId().replace(/[^\w-]/g, "");
  const photo = usePhoto(file);
  // The format it starts from: the icon's, or else the file's own extension.
  const ext = file && "name" in file ? (file.name.match(/\.([a-z0-9]{2,4})$/i)?.[1] ?? "").toUpperCase() : "";
  const from = art.from ?? (ext && ext !== art.tag ? ext.replace("JPEG", "JPG") : "");
  const subject = SUBJECTS[icon.s] ?? SUBJECTS.page;
  const isPhoto = !!photo || icon.s === "photo" || icon.s === "photos";
  // Reading draws its own lines, so its page starts blank.
  const base = isPhoto ? SUBJECTS.photo : scene === "scan" ? SUBJECTS.file : subject;

  // Every shape drawn once per tool, with the tool's own wobble. Plain
  // functions, not components, so a progress update keeps the same nodes and
  // the scene plays on instead of starting over.
  const pen = (ops: Op[], p: Place, k: string) => draw(ops, rng(`${seed}:${k}`), p);
  const P = at(1.7);
  const mod = icon.m && MODS[icon.m] ? icon.m : null;
  const showPhoto = !!photo && isPhoto;

  const paper = (k: string, p: Place = P, clip?: string) => {
    const d = pen(showPhoto ? [["r", 7, 10, 34, 28, 4]] : base.ink, p, "paper");
    const r = { x: p.x + 7 * p.s, y: p.y + 10 * p.s, w: 34 * p.s, h: 28 * p.s, rx: 4 * p.s };
    return (
      <g className="sc-paper" clipPath={clip}>
        <path className="sc-fill" d={fill(base.fill, p)} />
        {showPhoto && (
          <>
            <clipPath id={`ph-${uid}${k}`}><rect x={r.x} y={r.y} width={r.w} height={r.h} rx={r.rx} /></clipPath>
            <image href={photo!} x={r.x} y={r.y} width={r.w} height={r.h} preserveAspectRatio="xMidYMid slice" clipPath={`url(#ph-${uid}${k})`} />
          </>
        )}
        <path className="sc-ink" d={d.ink} />
        {!showPhoto && d.dots && <path className="sc-dot" d={d.dots} />}
      </g>
    );
  };
  // An action mark (a 16-unit shape, src/lib/sketch/glyphs.ts MODS) size px wide, centred on cx, cy.
  const mark = (name: string, size: number, cx: number, cy: number, cls: string) => {
    const k = size / 16;
    const m = pen(MODS[name] ?? [], { x: cx - 8 * k, y: cy - 8 * k, s: k }, name);
    return (
      <g className={cls}>
        <path className="sc-knock" d={m.ink + m.dots} />
        <path className="sc-ink" d={m.ink} />
        {m.dots && <path className="sc-dot" d={m.dots} />}
      </g>
    );
  };
  const shadow = (rx = 44, cx = W / 2) => <ellipse className="sc-shadow" cx={cx} cy={P.y + 44 * P.s + 6} rx={rx} ry={5} />;

  return (
    <div aria-hidden className={`sc sc-${scene} ${className}`} style={{ "--gl": colour } as React.CSSProperties} data-scene={scene}>
      <svg viewBox={`0 0 ${W} ${H}`}>
        {scene === "merge" && (
          <>
            {shadow(52)}
            <g className="sc-a">{paper("a")}</g>
            <g className="sc-b">{paper("b")}</g>
            <g className="sc-clip" transform={`translate(${P.x + 26 * P.s} ${P.y - 8}) scale(0.9)`}>
              <path className="sc-knock" d={CLIP_D} transform="translate(-21 -7)" />
              <path className="sc-ink" d={CLIP_D} transform="translate(-21 -7)" />
            </g>
          </>
        )}

        {scene === "split" && (
          <>
            <defs>
              <clipPath id={`l-${uid}`}><rect x={0} y={0} width={W / 2} height={H} /></clipPath>
              <clipPath id={`r-${uid}`}><rect x={W / 2} y={0} width={W / 2} height={H} /></clipPath>
            </defs>
            {shadow(50)}
            <g className="sc-half sc-left">{paper("l", P, `url(#l-${uid})`)}</g>
            <g className="sc-half sc-right">{paper("r", P, `url(#r-${uid})`)}</g>
            <path className="sc-cut" d={`M${W / 2} ${P.y - 6}V${P.y + 48 * P.s + 6}`} pathLength={1} />
            {mark("scissors", 34, W / 2, P.y, "sc-tool sc-scissors")}
          </>
        )}

        {scene === "squeeze" && (
          <>
            {shadow()}
            <g className="sc-squash">{paper("")}</g>
            <path className="sc-plate sc-plate-l" d={`M${P.x - 18} ${P.y + 4}v${48 * P.s - 8}`} />
            <path className="sc-plate sc-plate-r" d={`M${P.x + 48 * P.s + 18} ${P.y + 4}v${48 * P.s - 8}`} />
            <path className="sc-puff" d={`M${P.x - 34} ${H / 2 - 10}h-10M${P.x - 34} ${H / 2 + 4}h-14M${P.x + 48 * P.s + 34} ${H / 2 - 10}h10M${P.x + 48 * P.s + 34} ${H / 2 + 4}h14`} />
          </>
        )}

        {scene === "turn" && (
          <>
            {shadow()}
            <g className="sc-spin">{paper("")}</g>
            {mark(mod === "flip" ? "flip" : "rotate", 32, P.x + 48 * P.s + 10, P.y + 6, "sc-tool sc-pop")}
          </>
        )}

        {scene === "convert" && (
          <>
            {shadow()}
            <g className="sc-front">
              {paper("f")}
              {from && <Tag x={P.x + 4} y={P.y + 6} t={from} />}
            </g>
            <g className="sc-back">
              {paper("b")}
              {art.tag && <Tag x={P.x + 4} y={P.y + 6} t={art.tag} accent />}
            </g>
          </>
        )}

        {scene === "lock" && (
          <>
            {shadow()}
            {paper("")}
            {mark(mod === "unlock" ? "unlock" : "lock", 46, W / 2, H / 2 + 10, "sc-tool sc-drop")}
            <path className="sc-click" d={`M${W / 2 - 34} ${H / 2 - 18}l-8-6M${W / 2 + 34} ${H / 2 - 18}l8-6M${W / 2} ${H / 2 - 30}v-9`} />
          </>
        )}

        {scene === "scan" && (
          <>
            {shadow()}
            {paper("")}
            {[0, 1, 2, 3].map((i) => (
              <path key={i} className="sc-line" style={{ "--i": i } as React.CSSProperties} d={pen([["l", 15, 19 + i * 5.5, i === 3 ? 26 : 33, 19 + i * 5.5]], P, `ln${i}`).ink} pathLength={1} />
            ))}
            <rect className="sc-beam" x={P.x - 6} y={P.y} width={48 * P.s + 12} height={6} rx={3} />
            {mark(mod && MODS[mod] ? mod : "search", 29, P.x + 48 * P.s + 6, P.y + 10, "sc-tool sc-look")}
          </>
        )}

        {scene === "write" && (
          <>
            {shadow()}
            {paper("")}
            <path className="sc-ink sc-scrawl" pathLength={1} d={`M${P.x + 10} ${P.y + 36 * P.s}c8-14 12 6 18-4s8 10 15 0 10 8 16-2 6 6 10 2`} />
            {mark(mod && MODS[mod] ? mod : "pencil", 34, P.x + 14, P.y + 36 * P.s - 14, "sc-tool sc-pen")}
          </>
        )}

        {scene === "stamp" && (
          <>
            {shadow()}
            {paper("")}
            <circle className="sc-inkmark" cx={W / 2} cy={H / 2 + 10} r={17} />
            {mark("stamp", 41, W / 2, H / 2 - 6, "sc-tool sc-press")}
          </>
        )}

        {scene === "crop" && (
          <>
            {shadow()}
            {paper("")}
            {(["tl", "tr", "bl", "br"] as const).map((c) => {
              const x = c.endsWith("l") ? P.x + 4 : P.x + 48 * P.s - 4, y = c.startsWith("t") ? P.y + 14 : P.y + 48 * P.s - 14;
              const sx = c.endsWith("l") ? 1 : -1, sy = c.startsWith("t") ? 1 : -1;
              return <path key={c} className={`sc-corner sc-${c} ${mod === "expand" ? "sc-out" : ""}`} d={`M${x} ${y + 12 * sy}V${y}H${x + 12 * sx}`} />;
            })}
          </>
        )}

        {scene === "sound" && (
          <>
            {Array.from({ length: 11 }, (_, i) => (
              <rect key={i} className="sc-bar" style={{ "--i": i } as React.CSSProperties} x={W / 2 - 66 + i * 12} y={H / 2 - 28} width={6} height={56} rx={3} />
            ))}
            {mark(mod && MODS[mod] ? mod : "sound", 27, W / 2 + 82, H / 2 - 30, "sc-tool sc-pop")}
          </>
        )}

        {scene === "machine" && (
          <>
            <path className="sc-belt" d={`M14 ${H - 26}H${W - 14}`} />
            <g className="sc-ride">{paper("m", at(1, 46, H / 2 + 4))}</g>
            <path className="sc-boxfill" d={fill([["r", 0, 0, 48, 40, 5]], { x: W / 2 - 30, y: H / 2 - 40, s: 1.25 })} />
            <path className="sc-box" d={pen([["r", 0, 0, 48, 40, 5]], { x: W / 2 - 30, y: H / 2 - 40, s: 1.25 }, "box").ink} />
            {mark("gear", 36, W / 2 - 10, H / 2 - 16, "sc-gear")}
            {mark("gear", 24, W / 2 + 15, H / 2 - 2, "sc-gear sc-gear-2")}
            {mark("check", 32, W - 36, H / 2 - 30, "sc-tool sc-done")}
          </>
        )}
      </svg>
    </div>
  );
}

function Tag({ x, y, t, accent }: { x: number; y: number; t: string; accent?: boolean }) {
  const w = Math.max(26, t.length * 9 + 10);
  return (
    <g className={`sc-tag ${accent ? "sc-tag-to" : ""}`} transform={`rotate(-7 ${x + w / 2} ${y})`}>
      <rect x={x} y={y - 11} width={w} height={17} rx={4} />
      <text x={x + w / 2} y={y + 2}>{t}</text>
    </g>
  );
}

// An object URL for the photo being worked on, when the browser can show it.
function usePhoto(file?: File | Blob | null) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!file || !SHOWABLE.test(file.type) || file.size > 40e6) return;
    const u = URL.createObjectURL(file);
    queueMicrotask(() => setUrl(u));
    return () => {
      URL.revokeObjectURL(u);
      setUrl(null);
    };
  }, [file]);
  return url;
}

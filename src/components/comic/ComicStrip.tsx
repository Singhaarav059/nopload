import { useId } from "react";
import { Check, Halftone, StripArt, type Stage, type StripFamily } from "./ink";

// Which of the five strips a family of tools tells: a file in, the tool at work, a clean file out.
export const stripFamily = (family: string): StripFamily =>
  family === "pdf" ? "pdf"
  : family === "images" || family === "design" ? "image"
  : family === "media" ? "video"
  : family === "text" || family === "business" || family === "social" ? "text"
  : "dev";

// The three panels at the head of a tool page: a messy file, the tool going to work, the clean result and a
// speech bubble that says nothing left the device. Small, drawn in ink, and it never pushes the tool down.
export function ComicStrip({ family, bubble }: { family: StripFamily; bubble: string }) {
  const id = useId().replace(/[^a-z0-9]/gi, "");
  return (
    <div className="cstrip" data-web-only data-family={family}>
      <ol className="cstrip-row" aria-hidden>
        {([0, 1, 2] as Stage[]).map((i) => (
          <li key={i} className="cstrip-p" style={{ "--i": i } as React.CSSProperties}>
            <svg viewBox="0 0 480 360">
              <Halftone id={`h${id}${i}`} />
              <rect width={480} height={360} fill={`url(#h${id}${i})`} />
              <StripArt family={family} stage={i} />
              {i === 2 && <Check cx={392} cy={84} />}
            </svg>
            <b>{i + 1}</b>
          </li>
        ))}
      </ol>
      <p className="cstrip-bubble">{bubble}</p>
    </div>
  );
}

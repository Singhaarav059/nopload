import { ImageResponse } from "next/og";
import { BRAND, SITE_URL } from "@/lib/brand";
import en, { type DictKey } from "@/lib/i18n/dict/en";
import { OG_SIZE } from "@/lib/seo";
import { TOOLS, descKey } from "@/lib/tools";
import { KIT_LISTED as KIT } from "@/lib/kit";
import { format } from "@/lib/i18n/dictionary";
import { BRAND_ORANGE, MARK_BOX, MARK_D, MARK_INK, MARK_OFFSET, MARK_PRINT, WORD_A, WORD_BOX, WORD_DOT, WORD_INK, WORD_OFFSET, WORD_PRINT, WORD_RATIO, WORD_REST } from "@/lib/brand-art";

const CREAM = "#f7f1e6";
const line = { fill: "none", strokeLinecap: "round", strokeLinejoin: "round" } as const;

// The logo as on the site (components/Logo.tsx), cream on black.
function Mark({ size }: { size: number }) {
  return (
    <svg width={size} height={size} viewBox={MARK_BOX}>
      <path d={MARK_D} {...line} stroke={BRAND_ORANGE} strokeWidth={MARK_PRINT} transform={`translate(${MARK_OFFSET} ${MARK_OFFSET})`} />
      <path d={MARK_D} {...line} stroke={CREAM} strokeWidth={MARK_INK} />
    </svg>
  );
}

function Word({ height }: { height: number }) {
  return (
    <svg width={Math.round(height * WORD_RATIO)} height={height} viewBox={WORD_BOX} role="img" aria-label={BRAND.name}>
      <path d={WORD_A} {...line} stroke={BRAND_ORANGE} strokeWidth={WORD_PRINT} transform={`translate(${WORD_OFFSET} ${WORD_OFFSET})`} />
      <path d={WORD_A} {...line} stroke={CREAM} strokeWidth={WORD_INK} />
      {WORD_REST.map((d) => <path key={d} d={d} {...line} stroke={CREAM} strokeWidth={WORD_INK} />)}
      <circle cx={WORD_DOT.cx} cy={WORD_DOT.cy} r={WORD_DOT.r} fill={BRAND_ORANGE} />
    </svg>
  );
}

// Social cards (og:image, twitter:image), drawn at build time: one per tool
// and "home" for every other page. Every language shares them, so the text
// is English. Colours are the light theme's (src/app/globals.css).
export function generateStaticParams() {
  return [...TOOLS.map((t) => ({ image: `${t.slug}.png` })), { image: "home.png" }];
}

export async function GET(_req: Request, { params }: RouteContext<"/og/[image]">) {
  const { image } = await params;
  const tool = TOOLS.find((t) => `${t.slug}.png` === image);
  if (!tool && image !== "home.png") return new Response("Not found", { status: 404 });
  const title = tool ? en[`tool.${tool.id}.name` as DictKey] : en["home.allTitle"];
  const body = tool ? en[descKey(tool) as DictKey] : format(en["home.allSubtitle"], { n: TOOLS.length + KIT.length });
  const note = !tool ? BRAND.tagline : tool.ai ? en["home.aiBadge"] : tool.runtime === "browser" ? en["home.privateBadge"] : en["home.serverBadge"];

  return new ImageResponse(
    (
      <div style={{ display: "flex", flexDirection: "column", width: "100%", height: "100%", padding: 72, background: "#000000", color: "#f7f7f7" }}>
        <div style={{ display: "flex", alignItems: "center" }}>
          <Word height={64} />
        </div>
        <div style={{ display: "flex", flex: 1, alignItems: "center", gap: 64 }}>
          <div style={{ display: "flex", flexDirection: "column", flex: 1 }}>
            <div style={{ fontSize: tool ? 96 : 76, lineHeight: 1.04, letterSpacing: "-0.045em" }}>{title}</div>
            <div style={{ marginTop: 28, fontSize: tool ? 34 : 30, lineHeight: 1.4, color: "#c9c9c9" }}>{body}</div>
          </div>
          {/* The mark, large. */}
          <Mark size={260} />
        </div>
        <div style={{ display: "flex", justifyContent: "space-between", borderTop: "2px solid #232323", paddingTop: 28, fontSize: 28, color: "#8e8e8e" }}>
          <span>{note}</span>
          <span>{new URL(SITE_URL).host}</span>
        </div>
      </div>
    ),
    OG_SIZE,
  );
}

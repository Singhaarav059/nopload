import { ImageResponse } from "next/og";
import { BRAND, SITE_URL } from "@/lib/brand";
import en, { type DictKey } from "@/lib/i18n/dict/en";
import { OG_SIZE } from "@/lib/seo";
import { TOOLS, descKey } from "@/lib/tools";
import { KIT_LISTED as KIT } from "@/lib/kit";
import { format } from "@/lib/i18n/dictionary";
import { BRAND_NAVY, BRAND_PAPER, BRAND_TANGERINE, MARK } from "@/lib/brand-art";
const INK = "#1F2B4D";
const INK_2 = "#4A5470";

// The mark as on the site (src/lib/brand-art.ts).
function Mark({ size }: { size: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32">
      <rect width="32" height="32" rx={MARK.radius} fill={BRAND_NAVY} />
      <path d={MARK.handles} fill="none" stroke={BRAND_PAPER} strokeWidth={MARK.handlesWidth} strokeLinecap="round" />
      <circle cx={MARK.rivet.cx} cy={MARK.rivet.cy} r={MARK.rivet.r} fill={BRAND_PAPER} />
      <circle cx={MARK.rivet.cx} cy={MARK.rivet.cy} r={MARK.rivet.pin} fill={BRAND_NAVY} />
      <path d={MARK.blade} fill={BRAND_TANGERINE} />
      <circle cx={MARK.bladePin.cx} cy={MARK.bladePin.cy} r={MARK.bladePin.r} fill={BRAND_NAVY} />
    </svg>
  );
}

function Word({ height }: { height: number }) {
  return (
    <div style={{ display: "flex", alignItems: "center", gap: height * 0.36 }}>
      <Mark size={height * 1.15} />
      <div style={{ display: "flex", fontSize: height, fontWeight: 600, letterSpacing: "-0.03em", color: INK, lineHeight: 1 }}>{BRAND.name}</div>
    </div>
  );
}

// Social cards (og:image, twitter:image), drawn at build time: one per tool
// and "home" for every other page. Every language shares them, so the text
// is English. Colours are the light theme's (src/app/bench.css): a white sheet on the light grey page, no gradients.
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
      <div style={{ display: "flex", width: "100%", height: "100%", padding: 56, background: "#F5F5F7", color: INK }}>
        <div style={{ display: "flex", flexDirection: "column", flex: 1, padding: "48px 56px", borderRadius: 32, background: "#FFFFFF", border: "2px solid #E5E5EA", boxShadow: "0 2px 4px rgba(0,0,0,0.04), 0 24px 48px -28px rgba(0,0,0,0.25)" }}>
          <Word height={44} />
          <div style={{ display: "flex", flex: 1, alignItems: "center", gap: 48 }}>
            <div style={{ display: "flex", flexDirection: "column", flex: 1 }}>
              <div style={{ fontSize: tool ? 84 : 68, fontWeight: 600, lineHeight: 1.04, letterSpacing: "-0.035em" }}>{title}</div>
              <div style={{ marginTop: 24, fontSize: tool ? 32 : 29, lineHeight: 1.4, color: INK_2 }}>{body}</div>
            </div>
            {/* The mark, large, on its own: the one object on the card. */}
            <Mark size={200} />
          </div>
          <div style={{ display: "flex", justifyContent: "space-between", borderTop: "2px solid #ECEDF0", paddingTop: 24, fontSize: 26, color: INK_2 }}>
            <span>{note}</span>
            <span>{new URL(SITE_URL).host}</span>
          </div>
        </div>
      </div>
    ),
    OG_SIZE,
  );
}

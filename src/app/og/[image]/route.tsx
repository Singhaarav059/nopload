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
      <path d={MARK.bar} stroke={BRAND_TANGERINE} strokeWidth={MARK.barWidth} />
      <path d={MARK.legs} fill="none" stroke={BRAND_PAPER} strokeWidth={MARK.legsWidth} strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function Word({ height }: { height: number }) {
  return (
    <div style={{ display: "flex", alignItems: "center", gap: height * 0.36 }}>
      <Mark size={height * 1.15} />
      <div style={{ display: "flex", fontSize: height, fontWeight: 700, letterSpacing: "-0.04em", color: INK, lineHeight: 1 }}>{BRAND.name}</div>
    </div>
  );
}

// Social cards (og:image, twitter:image), drawn at build time: one per tool
// and "home" for every other page. Every language shares them, so the text
// is English. Colours are the light theme's (src/app/tactile.css).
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
      <div style={{ display: "flex", width: "100%", height: "100%", padding: 56, background: "linear-gradient(135deg, #FFFFFF 0%, #F4F4F1 45%, #E9E9E6 100%)", color: INK }}>
        <div style={{ display: "flex", flexDirection: "column", flex: 1, padding: "48px 56px", borderRadius: 32, background: "#FFFFFF", border: "2px solid #E4E5E9", boxShadow: "0 30px 60px -30px rgba(31,43,77,0.35)" }}>
          <Word height={44} />
          <div style={{ display: "flex", flex: 1, alignItems: "center", gap: 48 }}>
            <div style={{ display: "flex", flexDirection: "column", flex: 1 }}>
              <div style={{ fontSize: tool ? 84 : 68, fontWeight: 700, lineHeight: 1.04, letterSpacing: "-0.04em" }}>{title}</div>
              <div style={{ marginTop: 24, fontSize: tool ? 32 : 29, lineHeight: 1.4, color: INK_2 }}>{body}</div>
            </div>
            {/* A fanned stack of paper, the front sheet carrying the mark. */}
            <div style={{ display: "flex", position: "relative", width: 230, height: 270 }}>
              <div style={{ position: "absolute", left: 30, top: 6, width: 190, height: 250, borderRadius: 22, background: BRAND_TANGERINE, transform: "rotate(9deg)" }} />
              <div style={{ position: "absolute", left: 16, top: 10, width: 190, height: 250, borderRadius: 22, background: "#D9DDE6", transform: "rotate(3deg)" }} />
              <div style={{ position: "absolute", left: 0, top: 14, width: 190, height: 250, borderRadius: 22, background: "#FFFFFF", border: "2px solid #E4E5E9", display: "flex", alignItems: "center", justifyContent: "center", boxShadow: "0 24px 40px -24px rgba(31,43,77,0.5)" }}>
                <Mark size={110} />
              </div>
            </div>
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

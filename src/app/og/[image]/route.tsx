import { ImageResponse } from "next/og";
import { BRAND, SITE_URL } from "@/lib/brand";
import en, { type DictKey } from "@/lib/i18n/dict/en";
import { OG_SIZE } from "@/lib/seo";
import { TOOLS, descKey } from "@/lib/tools";
import { KIT_LISTED as KIT } from "@/lib/kit";
import { format } from "@/lib/i18n/dictionary";
const CREAM = "#f5f0e8";

// The mark as on the site (components/Logo.tsx): paper tile, ink sheet, ember fold, on the dark card.
function Mark({ size }: { size: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32">
      <rect width="32" height="32" rx="9" fill={CREAM} />
      <path d="M13 9.75h7.5l3.75 3.75v8.25" fill="none" stroke="#14120F" strokeOpacity=".4" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M10 12.5h8.25l4.25 4.25v6.75a2 2 0 0 1-2 2H12a2 2 0 0 1-2-2z" fill="#14120F" />
      <path d="M18.25 12.5v2.75a1.5 1.5 0 0 0 1.5 1.5h2.75z" fill="#F26B2E" />
    </svg>
  );
}

function Word({ height }: { height: number }) {
  return <div style={{ display: "flex", fontSize: height, fontWeight: 700, letterSpacing: "-0.045em", color: CREAM, lineHeight: 1 }}>{BRAND.name}</div>;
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
      <div style={{ display: "flex", flexDirection: "column", width: "100%", height: "100%", padding: 72, background: "#121110", color: "#F5F0E8" }}>
        <div style={{ display: "flex", alignItems: "center" }}>
          <Word height={64} />
        </div>
        <div style={{ display: "flex", flex: 1, alignItems: "center", gap: 64 }}>
          <div style={{ display: "flex", flexDirection: "column", flex: 1 }}>
            <div style={{ fontSize: tool ? 96 : 76, lineHeight: 1.04, letterSpacing: "-0.045em" }}>{title}</div>
            <div style={{ marginTop: 28, fontSize: tool ? 34 : 30, lineHeight: 1.4, color: "#C9C1B5" }}>{body}</div>
          </div>
          {/* The mark, large. */}
          <Mark size={260} />
        </div>
        <div style={{ display: "flex", justifyContent: "space-between", borderTop: "2px solid #2D2923", paddingTop: 28, fontSize: 28, color: "#9A9186" }}>
          <span>{note}</span>
          <span>{new URL(SITE_URL).host}</span>
        </div>
      </div>
    ),
    OG_SIZE,
  );
}

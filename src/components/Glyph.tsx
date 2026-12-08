// A tool's pictogram (premium pass, 12-08): one crisp line system, 1.5 px on
// the 24 grid with round joins, over a faint tint of the same shape, on a lit
// tile in the family's colour; the action mark sits at the lower right in the
// family's colour, and a format tag is a small pill. Drawn from rules
// (src/lib/sketch), so all 630 tools get one and nothing is downloaded for it.
import { compose } from "@/lib/sketch/compose";
import { kitIcon, CORE, FAMILY_ICON } from "@/lib/sketch/pick";
import type { Icon } from "@/lib/sketch/glyphs";
import { TEXTS, textId } from "@/lib/sketch/texts";
import { CATEGORY_COLOUR, FAMILY_COLOUR, BRAND } from "@/lib/palette";
import { FamilyIcon } from "@/components/icons/FamilyIcon";

type Props = { size?: number; className?: string; live?: boolean; tile?: boolean };

/** the icon for a main PDF tool (by id), a kit tool (by name and family), or a family */
type Own = { icon: Icon; colour: string; seed: string };
export function iconOf(x: { id: string; category?: string } | { name: string; family: string; slug: string } | { family: string } | Own): Own {
  if ("icon" in x) return x;
  if ("id" in x) return { icon: CORE[x.id] ?? { s: "page" }, colour: CATEGORY_COLOUR[x.category as keyof typeof CATEGORY_COLOUR] ?? BRAND, seed: x.id };
  if ("name" in x) return { icon: kitIcon(x.name, x.family), colour: FAMILY_COLOUR[x.family as keyof typeof FAMILY_COLOUR] ?? BRAND, seed: x.slug };
  return { icon: FAMILY_ICON[x.family] ?? { s: "file" }, colour: x.family === "pdf" ? CATEGORY_COLOUR.organize : FAMILY_COLOUR[x.family as keyof typeof FAMILY_COLOUR] ?? BRAND, seed: `family-${x.family}` };
}

export function Glyph({ of, size = 44, className = "", live = false, tile = true }: Props & { of: Parameters<typeof iconOf>[0] }) {
  // a family is drawn with AllKit's family icon set (icons/FamilyIcon.tsx), the same everywhere
  if ("family" in of && !("name" in of) && !("id" in of) && !("icon" in of)) {
    return <span aria-hidden className={`gl gl-fam ${className}`} style={size ? { width: size, height: size } : undefined}><FamilyIcon id={of.family} size={0} /></span>;
  }
  const { icon, colour, seed } = iconOf(of);
  const art = compose(icon, seed);
  const tag = art.tag;
  const tw = tag ? Math.max(13, tag.length * 5.3 + 7) : 0;
  const fw = art.from ? Math.max(13, art.from.length * 4.7 + 6) : 0;
  return (
    <span aria-hidden className={`gl ${tile ? "gl-tile" : ""} ${live ? "gl-live" : ""} ${className}`} style={{ ...(size ? { width: size, height: size } : null), "--gl": colour } as React.CSSProperties}>
      <svg viewBox="0 0 48 48" data-act={art.mod?.name}>
        <path className="gl-fill" d={art.fill} />
        <path className="gl-ink" d={art.ink.ink} pathLength={1} />
        {art.ink.dots && <path className="gl-dot" d={art.ink.dots} />}
        {art.ink.text.map((x, i) => <Label key={i} className="gl-txt" x={x.x} y={x.y} size={x.s} font={x.font} t={x.t} />)}
        {art.mod && (
          <g className="gl-mod">
            <path className="gl-knock" d={art.mod.ink + art.mod.dots} />
            <path className="gl-ink" d={art.mod.ink} pathLength={1} />
            {art.mod.dots && <path className="gl-dot" d={art.mod.dots} />}
            {art.mod.text.map((x, i) => <Label key={i} className="gl-txt" x={x.x} y={x.y} size={x.s} font={x.font} t={x.t} />)}
          </g>
        )}
        {art.from && (
          <g className="gl-tag gl-from">
            <rect x={1} y={36} width={fw} height={10} rx={5} />
            <Label className="gl-l" x={1 + fw / 2} y={43.4} size={art.from.length > 4 ? 6 : 6.5} t={art.from} />
          </g>
        )}
        {tag && (
          <g className="gl-tag">
            <rect x={1} y={2} width={tw} height={10.5} rx={5.25} />
            <Label className="gl-l" x={1 + tw / 2} y={9.75} size={tag.length > 4 ? 6.2 : 7} t={tag} />
          </g>
        )}
      </svg>
    </span>
  );
}

// A word in an icon: a pointer to the page's text sprite (GlyphText), so the
// word isn't part of the link's text; drawn in place only if it's missing.
function Label({ t, x, y, size, font, className }: { t: string; x: number; y: number; size: number; font?: string; className: string }) {
  const id = textId(t);
  const style = { fontSize: size, ...(font ? { fontFamily: font } : null) };
  return id ? <use href={`#${id}`} x={x} y={y} className={className} style={style} /> : <text x={x} y={y} className={className} style={style}>{t}</text>;
}

/** the words icons print, once per page (in the layout) */
export function GlyphText() {
  return (
    <svg aria-hidden width="0" height="0" style={{ position: "absolute" }}>
      <defs>{TEXTS.map((t, i) => <text key={i} id={`gt${i}`}>{t}</text>)}</defs>
    </svg>
  );
}

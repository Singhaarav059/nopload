// A row of the tool's neighbours under its title, for screens without the
// sidebar (below 1100 px, src/app/tools.css): swipe sideways, tap the next
// tool. Ends with a link to the whole family. Server-rendered, no script.

import Link from "next/link";
import { IntentLink } from "@/components/IntentLink";
import { ArrowRight } from "lucide-react";
import { Glyph } from "@/components/Glyph";

type GlyphOf = Parameters<typeof Glyph>[0]["of"];

export type StripItem = { key: string; href: string; name: string; glyph: GlyphOf };

export function ToolStrip({ label, items, all }: { label: string; items: StripItem[]; all: { href: string; label: string } }) {
  if (!items.length) return null;
  return (
    <nav aria-label={label} className="tp-strip" data-web-only>
      <ul>
        {items.map((x) => (
          <li key={x.key}>
            <IntentLink href={x.href} className="tp-strip-tool">
              <Glyph of={x.glyph} size={0} className="tp-strip-still" />
              {x.name}
            </IntentLink>
          </li>
        ))}
        <li>
          <Link href={all.href} className="tp-strip-tool tp-strip-all">
            {all.label} <ArrowRight size={14} aria-hidden className="rtl:rotate-180" />
          </Link>
        </li>
      </ul>
    </nav>
  );
}

// Up to n entries around index i of list (the tool itself left out), nearest first in list order.
export function around<T>(list: T[], i: number, n = 12): T[] {
  const before = Math.min(i, Math.floor(n / 2));
  const start = Math.max(0, Math.min(i - before, list.length - n - 1));
  return list.slice(start, start + n + 1).filter((_, j) => start + j !== i);
}

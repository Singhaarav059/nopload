import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { FolderIcon } from "./FolderIcon";
import { Glyph } from "@/components/Glyph";
import type { GlyphOf } from "@/lib/iconfor";
import { FOLDER_COLOUR } from "./colours";
import { rampOf } from "@/lib/ramps";
import { fillAttrs } from "@/lib/fill";
import { PrivacyProof } from "@/components/workspace/PrivacyChip";

type Item = { key: string; name: string; desc: string; href: string; icon: GlyphOf };
type Props = {
  fam: string;
  famName: string;
  crumbs: { label: string; href?: string }[];
  crumbLabel: string;
  title: React.ReactNode;
  lede: string;
  badges?: React.ReactNode;
  strip?: React.ReactNode;
  // "bare": a full editor (the whole width, no frame); "wide": the whole width, frame kept
  wide?: "bare" | "wide";
  work: React.ReactNode;
  next: { title: string; items: Item[] };
  privacy: { title: string; body: string; icon?: React.ReactNode };
  steps: { title: string; items: string[] };
  faq: { title: string; items: { q: string; a: string }[] };
  extra?: React.ReactNode;
  related: { title: string; items: Item[]; all: { href: string; label: string } };
  jsonLd: string;
  cat?: string;
  appHead?: boolean;
};

// A tool's page (Tactile, 12-07): B's opened note card (b-tool.png) lying on
// A's desk (a-tool.png). The working area is the hero, docked and a screen
// tall, named "tk-zoom" so a card followed from the home page or a family desk
// grows into it (ZoomLinks.tsx). Beside it on wide screens: what to do next
// with the file, and where the file stays. Below: the steps, the privacy note
// and the questions as paper cards, then the family's other tools as objects.
export function ToolFrame(p: Props) {
  const [c, , tc] = FOLDER_COLOUR[p.fam] ?? FOLDER_COLOUR.pdf;
  const side = !p.wide;
  return (
    <div className={`tk-page tk-tool ${p.wide === "bare" ? "tk-bare" : p.wide ? "tk-wide" : ""}`} data-cat={p.cat} data-ramp={rampOf(p.fam)} style={{ "--fam": c } as React.CSSProperties}>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: p.jsonLd }} />
      <header className="tk-thead" data-app-toolhead={p.appHead ? "" : undefined}>
        <span className="tk-thead-folder" aria-hidden style={{ "--c": c, "--tc": tc } as React.CSSProperties}><FolderIcon id={p.fam} size={16} /></span>
        <div className="tk-thead-copy">
          <nav data-web-only aria-label={p.crumbLabel} className="tk-crumbs">
            {p.crumbs.map((x, i) => (
              <span key={i} className="contents">
                {i > 0 && <span aria-hidden>›</span>}
                {x.href ? <Link href={x.href}>{x.label}</Link> : <span>{x.label}</span>}
              </span>
            ))}
          </nav>
          <h1 className="tk-display tk-h1-tool tp-title">{p.title}</h1>
          <p data-web-only className="tk-lede">{p.lede}</p>
        </div>
        {p.badges && <div data-web-only className="tk-badges">{p.badges}</div>}
      </header>

      {p.strip}

      <div className="tk-stage">
        <div className="tk-sheet">
          <div className="tp-work tk-work">{p.work}</div>
        </div>
        {side && (
          <aside data-web-only className="tk-side" aria-label={p.next.title}>
            <p className="tk-side-h">{p.next.title}</p>
            <ul>
              {p.next.items.map((x, i) => (
                <li key={x.key} style={{ "--i": i } as React.CSSProperties}>
                  <a href={x.href} className="tk-sc" data-zoom>
                    <span className="min-w-0"><b>{x.name}</b><span>{x.desc}</span></span>
                    <ArrowRight size={15} aria-hidden className="shrink-0 rtl:rotate-180" />
                  </a>
                </li>
              ))}
            </ul>
            <div className="tk-prv">{p.privacy.icon}<b>{p.privacy.title}</b><span>{p.privacy.body}</span></div>
          </aside>
        )}
      </div>

      <div data-web-only className="tk-below">
        <section className="tk-paper tk-bcard" aria-labelledby="tk-steps">
          <h2 id="tk-steps" className="tk-bcard-h">{p.steps.title}</h2>
          <ol className="tk-steps">{p.steps.items.map((x, i) => <li key={i} className="m-unfold"><span aria-hidden>{i + 1}</span>{x}</li>)}</ol>
        </section>
        <section className="tk-paper tk-bcard tk-bcard-prv" aria-labelledby="tk-private">
          <h2 id="tk-private" className="tk-bcard-h">{p.privacy.icon}{p.privacy.title}</h2>
          <p>{p.privacy.body}</p>
          <PrivacyProof />
        </section>
        {p.faq.items.length > 0 && (
          <section className="tk-paper tk-bcard tk-bcard-faq" aria-labelledby="tp-faq">
            <h2 id="tp-faq" className="tk-bcard-h">{p.faq.title}</h2>
            <div className="tk-faqs">
              {p.faq.items.map(({ q, a }) => (
                <details key={q} className="tk-faq">
                  <summary>{q}</summary>
                  <p>{a}</p>
                </details>
              ))}
            </div>
          </section>
        )}
      </div>

      {p.extra}

      {p.related.items.length > 0 && (
        <section data-web-only className="tk-related" aria-labelledby="tk-related">
          <div className="tk-lbl"><h2 id="tk-related">{p.related.title}</h2><Link href={p.related.all.href}>{p.related.all.label} →</Link></div>
          {/* whole rows only: 10 on five columns, 8 on four, 6 on three or fewer (lib/fill.ts) */}
          <ul className="tk-objs tk-objs-row fill" data-fill>
            {p.related.items.map((x, i) => (
              <li key={x.key} {...fillAttrs(i, p.related.items.length, { rows: 2, narrow: 6 })}>
                <a href={x.href} className="tk-o" data-zoom>
                  <span className="tk-o-art"><Glyph of={x.icon} size={44} /></span>
                  <span className="tk-o-name">{x.name}</span>
                  <span className="tk-o-desc">{x.desc}</span>
                </a>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

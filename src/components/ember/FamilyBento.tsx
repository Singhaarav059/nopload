import { ArrowUpRight } from "lucide-react";
import { Glyph } from "@/components/Glyph";

type Fam = { id: string; name: string; n: number; href: string; blurb?: string };

// The twelve families as a bento of white cards on paper: two large (PDF, Images), ten small. Each shows the
// family's thin line object, a mono count and an ember arrow that moves on hover. Plain links, no script.
export function FamilyBento({ families, title }: { families: Fam[]; title: string }) {
  return (
    <section className="bento-sec" aria-labelledby="bento-title" data-web-only>
      <h2 id="bento-title" className="bento-title">{title}</h2>
      <ul className="bento">
        {families.map((f, i) => (
          <li key={f.id} className={i < 2 ? "bento-big" : undefined}>
            <a href={f.href} className="bento-card">
              <Glyph of={{ family: f.id }} size={0} tile={false} className="bento-obj" />
              <span className="bento-count">{f.name} · <span className="tabular">{f.n}</span></span>
              <span className="bento-name">{f.name}</span>
              {i < 2 && f.blurb && <span className="bento-blurb">{f.blurb}</span>}
              <ArrowUpRight className="bento-go rtl:-scale-x-100" size={18} aria-hidden />
            </a>
          </li>
        ))}
      </ul>
    </section>
  );
}

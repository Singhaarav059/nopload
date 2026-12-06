import { FamilyIcon } from "@/components/ember/FamilyIcon";

type Fam = { id: string; name: string; n: number; href: string };
const COLOURS = ["butter", "ink", "sky", "rose", "paper", "peach"];

// The twelve families as bold posters on a concave arc (after Velto's header): edges toward you, the middle
// flat. The arc turns as the section scrolls past (CSS scroll-driven, no script); with reduced motion or
// without support it rests. Each poster is one link, in reading order.
export function PosterArc({ families, title, toolsWord }: { families: Fam[]; title: string; toolsWord: string }) {
  const n = families.length;
  return (
    <section className="arc-sec" aria-labelledby="arc-title">
      <h2 id="arc-title" className="arc-title">{title}</h2>
      <div className="arc-stage">
        <ul className="arc-ring">
          {families.map((f, i) => (
            <li key={f.id} className="arc-card" data-c={COLOURS[i % COLOURS.length]} style={{ "--a": `${(i - (n - 1) / 2) * 21}deg` } as React.CSSProperties}>
              <a href={f.href}>
                <span className="arc-n mono">{String(i + 1).padStart(2, "0")}</span>
                <FamilyIcon id={f.id} size={0} className="arc-icon" />
                <span className="arc-name">{f.name}</span>
                <span className="arc-count mono">{f.n} {toolsWord}</span>
              </a>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

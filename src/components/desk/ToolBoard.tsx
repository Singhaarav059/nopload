import { FamilyIcon } from "@/components/ember/FamilyIcon";

type Fam = { id: string; name: string; n: number; href: string; tools: { name: string; href: string }[] };
const C = ["butter", "rose", "sky", "peach"];
const TILT = [-1.6, 1.1, -0.6, 1.8, -1.2, 0.7];

// The directory at a glance: one sticky note per family pinned to the desk, its most used tools as links and
// a link to all of them. Notes unfold from their crease as they scroll in (desk.css .fold).
export function ToolBoard({ title, families, allWord, eyebrow, lede }: { title: string; families: Fam[]; allWord: string; eyebrow: string; lede: string }) {
  return (
    <section className="tb sec" aria-labelledby="tb-title">
      <header className="sec-head"><p className="sec-no mono">{eyebrow}</p><h2 id="tb-title" className="tb-title">{title}</h2><p className="sec-lede">{lede}</p></header>
      <ul className="tb-grid">
        {families.map((f, i) => (
          <li key={f.id} className="note paper-fold" data-c={C[i % C.length]} style={{ "--tilt": `${TILT[i % TILT.length]}deg` } as React.CSSProperties}>
            <h3 className="tb-name"><FamilyIcon id={f.id} size={22} /> <a href={f.href}>{f.name}</a></h3>
            <ul className="tb-tools">
              {f.tools.map((t) => <li key={t.href}><a href={t.href}>{t.name}</a></li>)}
            </ul>
            <a className="tb-all mono" href={f.href}>{allWord} {f.n} →</a>
          </li>
        ))}
      </ul>
    </section>
  );
}

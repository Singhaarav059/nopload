import { GlassFolder } from "./GlassFolder";

type Fam = { id: string; name: string; n: number; href: string; sheets: string[] };
const ARTS = ["satin", "ember", "apricot", "ink"];

// The twelve families as glass folders on paper (bench.css .gf-*): the marble back, the three most used tools
// peeking out of the pocket, the count in mono, an ember key. Each folder is one link to its family.
export function FamilyBento({ families, title, toolsWord }: { families: Fam[]; title: string; toolsWord: string }) {
  return (
    <section className="bento-sec" aria-labelledby="bento-title" data-web-only>
      <h2 id="bento-title" className="bento-title">{title}</h2>
      <ul className="gf-grid">
        {families.map((f, i) => (
          <li key={f.id}>
            <GlassFolder fam={f.id} href={f.href} title={f.name} meta={`${f.n} ${toolsWord}`} art={ARTS[i % ARTS.length]} sheets={f.sheets} label={`${f.name}, ${f.n} ${toolsWord}`} />
          </li>
        ))}
      </ul>
    </section>
  );
}

import Link from "next/link";
import { Braces, Briefcase, Clapperboard, FileText, Folder, Image as ImageIcon, Lock, MessageCircle, PenTool, Table2, Type, Wrench, type LucideIcon } from "lucide-react";

const ICON: Record<string, LucideIcon> = {
  pdf: FileText, images: ImageIcon, data: Table2, developer: Braces, text: Type, design: PenTool,
  files: Folder, utilities: Wrench, business: Briefcase, social: MessageCircle, security: Lock, media: Clapperboard,
};

type Fam = { id: string; name: string; n: number; colour: string };

// The tool families as panels of a comic page: heavy ink border, a hard shadow, a slight tilt that straightens
// on hover, the family's own colour as a spot, its name in the display face. Each goes to that family's tools below.
export function FamilyPanels({ families, title, lang }: { families: Fam[]; title: string; lang: string }) {
  return (
    <section id="families" className="famp" aria-labelledby="famp-title" data-web-only>
      <h2 id="famp-title" className="sec-title">{title}</h2>
      <ol className="famp-grid">
        {families.map((f, i) => {
          const Icon = ICON[f.id] ?? FileText;
          return (
            <li key={f.id} style={{ "--fam": f.colour, "--tilt": `${[-0.7, 0.5, -0.3, 0.8, -0.5, 0.4][i % 6]}deg` } as React.CSSProperties}>
              <Link href={`/${lang}#family-${f.id}`} className="famp-panel">
                <span className="famp-spot" aria-hidden><Icon size={30} strokeWidth={2.2} /></span>
                <span className="famp-name">{f.name}</span>
                <span className="famp-n tabular">{f.n}</span>
              </Link>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

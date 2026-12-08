import { rampOf } from "@/lib/ramps";

export type Drawer = { id: string; name: string; n: number; href: string };

// "Tools by family" as a card-catalogue cabinet (Mechanisms, 12-08): one drawer per family in its
// ramp, a label holder with the family's name and an embossed plate with its count from the registry.
// Hover or keyboard focus pulls the drawer out on a spring and shows the index cards standing in it,
// one card for every few tools, so a full family is a packed drawer. Each drawer is a plain link.
// No JS: the motion is CSS transitions (src/app/mech.css, .mc-cab).
export function Cabinet({ title, total, drawers, toolsWord }: { title: string; total: number; drawers: Drawer[]; toolsWord: string }) {
  const max = Math.max(...drawers.map((d) => d.n));
  return (
    <section className="b-tile b-fams mc-cab-tile" data-ramp="steel" aria-labelledby="b-fams-h">
      <div className="b-tile-h"><h3 id="b-fams-h">{title}</h3><span>{total}</span></div>
      <div className="mc-cab">
        <ol className="mc-cab-slots">
          {drawers.map((d) => {
            // 3 to 14 cards: the drawer's fill reads at a glance; the plate gives the exact count.
            const cards = Math.max(3, Math.round((d.n / max) * 14));
            return (
              <li key={d.id} className="mc-slot">
                <a href={d.href} className="mc-dw" data-ramp={rampOf(d.id)}>
                  <span className="mc-dw-tray" aria-hidden>
                    {Array.from({ length: cards }, (_, j) => <i key={j} style={{ "--j": cards - 1 - j, "--tab": `${((cards - 1 - j) * 29) % 64}%` } as React.CSSProperties} />)}
                  </span>
                  <span className="mc-dw-front">
                    <span className="mc-dw-holder"><span className="mc-dw-name" lang={d.id === "pdf" ? undefined : "en"}>{d.name}</span></span>
                    <span className="mc-dw-plate"><b>{d.n}</b><span className="sr-only"> {toolsWord}</span></span>
                    <span className="mc-dw-pull" aria-hidden />
                  </span>
                </a>
              </li>
            );
          })}
        </ol>
      </div>
    </section>
  );
}

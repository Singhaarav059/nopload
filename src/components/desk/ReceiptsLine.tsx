type R = { tool: string; href: string; lines: [string, string][]; total: [string, string]; note: string; c: string };

// Finished jobs as receipts pegged on a line (after Offhand's testimonials). These are examples of what each
// tool does, labelled as such, not reviews. They sway on hover; the line scrolls sideways on narrow screens.
export function ReceiptsLine({ title, caption, items, eyebrow }: { title: string; caption: string; items: R[]; eyebrow: string }) {
  return (
    <section className="rl sec" aria-labelledby="rl-title">
      <header className="sec-head"><p className="sec-no mono">{eyebrow}</p><h2 id="rl-title" className="rl-title">{title}</h2><p className="sec-lede">{caption}</p></header>
      <div className="rl-line">
        <ul className="rl-list">
          {items.map((r, i) => (
            <li key={r.href} className="rl-item" data-c={r.c} style={{ "--d": `${i * 0.35}s` } as React.CSSProperties}>
              <span className="rl-peg" aria-hidden />
              <a href={r.href} className="rl-receipt">
                <span className="rl-brand mono">ALLKIT · {r.tool}</span>
                <span className="rl-rows mono">{r.lines.map(([a, b]) => <span key={a}><span>{a}</span><span>{b}</span></span>)}</span>
                <span className="rl-total mono"><span>{r.total[0]}</span><b>{r.total[1]}</b></span>
                <span className="rl-note">{r.note}</span>
              </a>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

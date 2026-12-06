// The promise as a manifesto (after Mymodz' about block): one paragraph that fills word by word from pale to
// ink as it scrolls through (CSS scroll-driven animation; full ink without support or with reduced motion).
// One phrase sits in a selection box.
export function Manifesto({ label, before, mark, after, cta }: { label: string; before: string; mark: string; after: string; cta: React.ReactNode }) {
  const words = (s: string) => s.split(" ").filter(Boolean);
  let i = 0;
  const w = (x: string) => <span key={`w${i}`} className="mf-w" style={{ "--i": i++ } as React.CSSProperties}>{x} </span>;
  const total = words(before).length + words(mark).length + words(after).length;
  return (
    <section className="mf sec" aria-labelledby="mf-label" style={{ "--n": total } as React.CSSProperties}>
      <p id="mf-label" className="eyebrow">{label}</p>
      <p className="mf-text">
        {words(before).map(w)}
        <span className="sel"><i />{words(mark).map(w)}</span>{" "}
        {words(after).map(w)}
      </p>
      <div className="mf-cta">{cta}</div>
    </section>
  );
}

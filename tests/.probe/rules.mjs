export const matching = () => {
  const e = document.querySelector("[data-show-password]"); const out = [];
  const walk = (rules, ctx) => { for (const r of rules) {
    if (r.cssRules && !r.selectorText) walk(r.cssRules, ctx + (r.name !== undefined ? `@layer ${r.name} ` : r.conditionText ? `@media ${r.conditionText} ` : ""));
    else if (r.selectorText) { try { if (e.matches(r.selectorText) && /background/.test(r.style.cssText)) out.push(ctx + r.selectorText + " {" + r.style.cssText.slice(0, 80) + "}"); } catch {} if (r.cssRules) walk(r.cssRules, ctx + r.selectorText + " & "); }
  } };
  for (const s of document.styleSheets) { try { walk(s.cssRules, (s.href || "inline").split("/").pop() + ": "); } catch {} }
  return out;
};

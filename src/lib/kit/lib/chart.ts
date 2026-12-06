// Plain SVG charts: bar, line, area, scatter, pie and histogram. Colours come
// from a fixed, colour-blind-safe palette so charts read the same everywhere.
import { km } from "../msg";

export const PALETTE = ["#6b4eff", "#ff7a59", "#18a999", "#f2b134", "#e0559a", "#3a86ff", "#8d6e63", "#5c6b73"];
// Characters XML forbids (controls, lone surrogates) dropped, so the SVG always parses.
const esc = (s: string) => String(s).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]|[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g, "").replace(/&/g, "&amp;").replace(/</g, "&lt;");
const nice = (max: number) => { if (max <= 0) return 1; const p = 10 ** Math.floor(Math.log10(max)); return Math.ceil(max / p / (max / p > 5 ? 2 : 1)) * p * (max / p > 5 ? 2 : 1); };
const short = (n: number) => Math.abs(n) >= 1e9 ? `${+(n / 1e9).toFixed(1)}B` : Math.abs(n) >= 1e6 ? `${+(n / 1e6).toFixed(1)}M` : Math.abs(n) >= 1e3 ? `${+(n / 1e3).toFixed(1)}k` : `${+n.toFixed(2)}`;

export type Series = { name: string; values: number[] };

// `size`: the picture in px (240–8,000 wide, 200–8,000 high; 840 × 460 by default).
export function chart(kind: string, labels: string[], series: Series[], title = "", size?: { w: number; h: number }, palette: string[] = PALETTE) {
  const W = Math.round(Math.min(8000, Math.max(240, size?.w || 840))), H = Math.round(Math.min(8000, Math.max(200, size?.h || 460))), L = 64, R = 24, T = title ? 56 : 28, B = 72;
  const head = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" font-family="system-ui,sans-serif"><rect width="100%" height="100%" fill="#fff"/>${title ? `<text x="${W / 2}" y="32" text-anchor="middle" font-size="18" font-weight="600" fill="#1d1d1b">${esc(title)}</text>` : ""}`;
  if (kind === "pie" || kind === "donut") {
    // As many legend rows as fit; the smallest slices past that are one "Other" slice.
    const rows = Math.max(1, Math.floor((H - T - 20) / 26));
    let v = series[0]?.values ?? [];
    if (v.length > rows) {
      const order = v.map((x, i) => i).sort((a, b) => v[b] - v[a]), keep = new Set(order.slice(0, rows - 1));
      const rest = v.reduce((a, x, i) => a + (keep.has(i) ? 0 : Math.max(0, x)), 0);
      labels = [...labels.filter((_, i) => keep.has(i)), km("Other")];
      v = [...v.filter((_, i) => keep.has(i)), rest];
    }
    const total = v.reduce((a, x) => a + Math.max(0, x), 0) || 1;
    const lx = Math.round(W * 0.62), cx = Math.round(lx / 2), cy = (H + T - 20) / 2, r = Math.max(20, Math.min(lx / 2 - 30, (H - T - 40) / 2));
    let a0 = -Math.PI / 2;
    const slices = v.map((x, i) => {
      const a1 = a0 + (Math.max(0, x) / total) * Math.PI * 2;
      const large = a1 - a0 > Math.PI ? 1 : 0;
      const p = (a: number, rr: number) => `${cx + rr * Math.cos(a)} ${cy + rr * Math.sin(a)}`;
      const d = v.length === 1 ? `M ${cx - r} ${cy} a ${r} ${r} 0 1 0 ${2 * r} 0 a ${r} ${r} 0 1 0 ${-2 * r} 0` : `M ${cx} ${cy} L ${p(a0, r)} A ${r} ${r} 0 ${large} 1 ${p(a1, r)} Z`;
      a0 = a1;
      return `<path d="${d}" fill="${palette[i % palette.length]}" stroke="#fff" stroke-width="2"/>`;
    }).join("");
    const hole = kind === "donut" ? `<circle cx="${cx}" cy="${cy}" r="${r * 0.55}" fill="#fff"/>` : "";
    const legend = labels.slice(0, rows).map((l, i) => `<rect x="${lx}" y="${T + 10 + i * 26}" width="14" height="14" rx="3" fill="${palette[i % palette.length]}"/><text x="${lx + 22}" y="${T + 22 + i * 26}" font-size="14" fill="#333">${esc(l)} · ${((Math.max(0, v[i]) / total) * 100).toFixed(1)}%</text>`).join("");
    return `${head}${slices}${hole}${legend}</svg>`;
  }
  const all = series.flatMap((s) => s.values).filter(Number.isFinite);
  const min = kind === "scatter" ? Math.min(0, ...all) : Math.min(0, ...all);
  const max = nice(Math.max(1e-9, ...all));
  const pw = W - L - R, ph = H - T - B;
  const y = (v: number) => T + ph - ((v - min) / (max - min || 1)) * ph;
  const n = labels.length || 1;
  const grid = Array.from({ length: 6 }, (_, i) => { const v = min + ((max - min) * i) / 5; return `<line x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}" stroke="#eee"/><text x="${L - 8}" y="${y(v) + 4}" font-size="12" text-anchor="end" fill="#777">${short(v)}</text>`; }).join("");
  const step = Math.ceil(n / 16);
  const xl = labels.map((l, i) => i % step ? "" : `<text x="${L + (i + 0.5) * (pw / n)}" y="${H - B + 18}" font-size="12" text-anchor="end" transform="rotate(-30 ${L + (i + 0.5) * (pw / n)} ${H - B + 18})" fill="#555">${esc(l.slice(0, 18))}</text>`).join("");
  let body = "";
  if (kind === "bar") {
    const bw = (pw / n) * 0.8 / series.length;
    body = series.map((s, si) => s.values.map((v, i) => `<rect x="${L + i * (pw / n) + (pw / n) * 0.1 + si * bw}" y="${Math.min(y(v), y(0))}" width="${Math.max(1, bw - 2)}" height="${Math.abs(y(0) - y(v))}" rx="3" fill="${palette[si % palette.length]}"/>`).join("")).join("");
  } else if (kind === "scatter") {
    body = series.map((s, si) => s.values.map((v, i) => `<circle cx="${L + (i + 0.5) * (pw / n)}" cy="${y(v)}" r="4.5" fill="${palette[si % palette.length]}" fill-opacity="0.75"/>`).join("")).join("");
  } else {
    body = series.map((s, si) => {
      const pts = s.values.map((v, i) => `${L + (i + 0.5) * (pw / n)},${y(v)}`);
      const c = palette[si % palette.length];
      const area = kind === "area" ? `<polygon points="${L + 0.5 * (pw / n)},${y(0)} ${pts.join(" ")} ${L + (s.values.length - 0.5) * (pw / n)},${y(0)}" fill="${c}" fill-opacity="0.18"/>` : "";
      return `${area}<polyline points="${pts.join(" ")}" fill="none" stroke="${c}" stroke-width="2.5" stroke-linejoin="round"/>${n <= 60 ? s.values.map((v, i) => `<circle cx="${L + (i + 0.5) * (pw / n)}" cy="${y(v)}" r="3" fill="${c}"/>`).join("") : ""}`;
    }).join("");
  }
  // Series names side by side, as many to a row as the width takes; extra rows grow the picture.
  const per = Math.max(1, Math.floor((W - L - R) / 150)), extra = series.length > 1 ? (Math.ceil(series.length / per) - 1) * 18 : 0;
  const legend = series.length > 1 ? series.map((s, i) => { const lx = L + (i % per) * 150, ly = H - 22 + Math.floor(i / per) * 18; return `<rect x="${lx}" y="${ly}" width="12" height="12" rx="3" fill="${palette[i % palette.length]}"/><text x="${lx + 18}" y="${ly + 10}" font-size="13" fill="#333">${esc(s.name.slice(0, 18))}</text>`; }).join("") : "";
  const top = extra ? head.replace(`viewBox="0 0 ${W} ${H}" width="${W}" height="${H}"`, `viewBox="0 0 ${W} ${H + extra}" width="${W}" height="${H + extra}"`) : head;
  return `${top}${grid}<line x1="${L}" x2="${W - R}" y1="${y(0)}" y2="${y(0)}" stroke="#bbb"/>${body}${xl}${legend}</svg>`;
}

export function histogram(values: number[], bins = 10, title = "", size?: { w: number; h: number }) {
  // A loop, not Math.min(...values): spreading 150k+ numbers overflows the stack.
  let lo = Infinity, hi = -Infinity; for (const v of values) { if (v < lo) lo = v; if (v > hi) hi = v; }
  const w = (hi - lo) / bins || 1;
  const counts = Array(bins).fill(0);
  for (const v of values) counts[Math.min(bins - 1, Math.floor((v - lo) / w))]++;
  return chart("bar", counts.map((_, i) => `${short(lo + i * w)}–${short(lo + (i + 1) * w)}`), [{ name: "Count", values: counts }], title, size);
}

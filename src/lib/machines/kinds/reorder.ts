// Reorder: a card sorter. Four numbered documents stand on a rail; pairs swap,
// one lifting over the other, until the job ends and they settle in their new order.
import { P, SH, doc, eo, io, lerp, ph, pop, seg, tf, tx, on, xy, type Def } from "../core";

const W = 56, X0 = 46, PAIRS: [number, number][] = [[0, 1], [2, 3], [1, 2], [0, 3], [1, 3], [0, 2]];
const FINAL = [2, 0, 3, 1]; // the slot each card ends in (the tool's new order)
function slots(step: number) {
  const at = [0, 1, 2, 3];
  for (let s = 0; s < step; s++) {
    const [a, b] = PAIRS[s % PAIRS.length], ia = at.indexOf(a), ib = at.indexOf(b);
    at[ia] = b; at[ib] = a;
  }
  return at.map((_, card) => at.indexOf(card)); // slot of each card
}
const def: Def = {
  cyc: 1.3,
  css: `.mx-reorder .no{left:5px;bottom:4px;font-size:8px;color:var(--ink);opacity:.7}`,
  html: (v) => {
    let s = SH(30, 184, 260, 16) + P("al", 34, 164, 252, 24, "", "border-radius:5px", P("lcd", 186, 5, 54, 14, "ct", "font-size:8px") + P("led", 12, 9.5, 5, 5, "led"));
    s += P("rodh", 38, 158, 244, 6, "", "border-radius:3px");
    for (let i = 0; i < 4; i++) s += `<i data-r="c" style="left:${X0}px;top:84px;width:48px;height:66px">${doc(v, 48, 66)}<i class="no">${i + 1}</i></i>`;
    return s + P("tag", 124, 30, 72, 16, "tag", `--mk:${v.mark};opacity:0`);
  },
  draw: (r, f, v) => {
    const step = Math.floor(f.t / 1.3), c = f.on ? ph(f, 1.3) : 1;
    const a = slots(step), b = slots(step + 1), [p, q] = PAIRS[step % PAIRS.length];
    const m = io(seg(c, 0.15, 0.85)), settle = eo(seg(f.d, 0, 0.7));
    r.c.forEach((e, i) => {
      let x = lerp(a[i], b[i], m), y = 0;
      if (i === p || i === q) y = (i === p ? -26 : 0) * Math.sin(Math.PI * m);
      x = lerp(x, FINAL[i], settle);
      tf(e, xy(x * W + (1 - eo(f.k)) * -200, y * (1 - settle)));
    });
    const order = [0, 1, 2, 3].map((s) => (f.d > 0.5 ? FINAL : b).indexOf(s) + 1).join(" ");
    tx(r.ct[0], order);
    on(r.led[0], "on", f.on);
    tx(r.tag[0], `${order} · ${v.to}`);
    pop(r.tag[0], f.d);
  },
};
export default def;

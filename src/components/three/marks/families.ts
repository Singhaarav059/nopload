// The everyday kit's families: one mark each.
import * as THREE from "three";
import type { Kit } from "../kit";
import { Mark, put, ease, easeInOut, seg, mix, alpha, poly, rr, TAU, type XY } from "./mark";

const G = () => new THREE.Group();

export function business(k: Kit) {
  const M = new Mark(k);
  const inv = M.page(0.42, 0.56, { lines: 4, fold: 0.1, widths: [0.5, 1, 0.8, 1] });
  put(inv, -0.08, 0.06, 0, -0.03);
  inv.add(put(M.bar(0.3, 0.05, 0.012, "enamel", 0.012), 0.0, -0.16, inv.top));
  M.face.add(inv);
  const coins = [0, 1, 2, 3].map(() => {
    const c = G();
    c.add(M.disc(0.085, 0.022, "brushed", 64));
    c.add(put(M.ring(0.068, 0.004, "steel"), 0, 0, 0.018));
    M.face.add(c);
    return c;
  });
  return M.done((p) => {
    coins.forEach((c, i) => {
      const d = ease(seg(p, 0.1 + i * 0.18, 0.3 + i * 0.18));
      put(c, 0.2 + (i % 2) * 0.006, -0.2 + (i % 3) * 0.004, i * 0.023 + 0.25 * (1 - d), i * 0.7);
      alpha(c, seg(p, 0.1 + i * 0.18, 0.14 + i * 0.18));
    });
  });
}

function gear(M: Mark, teeth: number, R: number, depth: number, m: "brushed" | "ink" | "porcelain") {
  const pts: XY[] = [];
  const t = 0.12;
  for (let i = 0; i < teeth; i++) {
    const a = (i / teeth) * TAU;
    const step = TAU / teeth;
    for (const [da, r] of [[0, R - depth], [step * 0.2, R], [step * 0.5, R], [step * 0.7, R - depth]] as [number, number][]) pts.push([Math.cos(a + da) * r, Math.sin(a + da) * r]);
  }
  const s = poly(pts, 0.004);
  s.holes.push(new THREE.Path().absarc(0, 0, R * 0.28, 0, TAU, true));
  const g = G();
  g.add(M.slab(s, 0.05, m, 0.008));
  g.add(put(M.ring(R * 0.5, 0.006, m === "ink" ? "steel" : "ink"), 0, 0, 0.05));
  void t;
  return g;
}

export function utilities(k: Kit) {
  const M = new Mark(k);
  const big = gear(M, 12, 0.24, 0.05, "brushed");
  const small = gear(M, 8, 0.15, 0.045, "porcelain");
  put(big, -0.09, 0.07, 0);
  put(small, 0.2, -0.2, 0);
  M.face.add(big, small);
  return M.done((p, t) => {
    const a = easeInOut(seg(p, 0, 1)) * TAU * 0.5 + t * 0.05;
    big.rotation.z = a;
    small.rotation.z = -a * (12 / 8) + 0.2;
  });
}

export function images(k: Kit) {
  const M = new Mark(k);
  const back = M.photo(0.5, 0.4);
  back.fill(1);
  put(back, -0.06, 0.1, 0, 0.08);
  const front = M.photo(0.5, 0.4);
  M.face.add(back, front);
  return M.done((p) => {
    put(front, 0.04, -0.08, back.top + 0.04, -0.06);
    front.fill(seg(p, 0.05, 0.9));
  });
}

export function pdf(k: Kit) {
  const M = new Mark(k);
  const pages = [0, 1, 2].map((i) => (i === 2 ? M.pdf(0.38, 0.5, 5) : M.doc(0.38, 0.5, 5)));
  M.face.add(...pages);
  return M.done((p) => {
    const f = easeInOut(seg(p, 0.1, 0.8));
    pages.forEach((pg, i) => {
      put(pg, mix(0, (i - 1) * 0.13, f), mix(0, (1 - i) * 0.02, f), i * 0.036, mix(0, (i - 1) * -0.14, f));
      pg.fill(i === 2 ? seg(p, 0.6, 1) : 1);
    });
  });
}

export function data(k: Kit) {
  const M = new Mark(k);
  const base = M.bar(0.62, 0.5, 0.02, "porcelain", 0.03);
  M.face.add(base);
  for (let i = 0; i < 4; i++) base.add(put(M.bar(0.52, 0.004, 0.003, "print", 0.002), 0, -0.15 + i * 0.1, 0.02));
  const bars = [0.35, 0.6, 0.45, 0.85].map((v, i) => {
    const b = M.bar(0.085, 0.085, 0.36 * v, i === 3 ? "deep" : "enamel", 0.012);
    put(b, -0.18 + i * 0.12, -0.03, 0.02);
    base.add(b);
    return b;
  });
  return M.done((p) => {
    bars.forEach((b, i) => (b.scale.z = Math.max(0.01, ease(seg(p, 0.08 + i * 0.15, 0.5 + i * 0.15)))));
  }, { view: { pitch: 0.82 } });
}

export function developer(k: Kit) {
  const M = new Mark(k);
  const term = M.bar(0.66, 0.5, 0.03, "ink", 0.04);
  M.face.add(term);
  for (let i = 0; i < 3; i++) term.add(put(M.disc(0.012, 0.004, i === 0 ? "enamel" : "print"), -0.27 + i * 0.035, 0.2, 0.03));
  const lt = M.tube([[-0.08, 0.1], [-0.2, 0], [-0.08, -0.1]], 0.02, "porcelain", { smooth: false });
  const gt = M.tube([[0.08, 0.1], [0.2, 0], [0.08, -0.1]], 0.02, "porcelain", { smooth: false });
  const sl = M.tube([[0.04, 0.13], [-0.04, -0.13]], 0.02, "steel", { smooth: false });
  term.add(lt, gt, sl);
  return M.done((p) => {
    const o = easeInOut(seg(p, 0.05, 0.5));
    put(lt, mix(0.1, 0, o), -0.02, 0.03);
    put(gt, mix(-0.1, 0, o), -0.02, 0.03);
    const s = ease(seg(p, 0.45, 0.85));
    put(sl, 0, -0.02, 0.03 + 0.12 * (1 - s), mix(-1.2, 0, s));
    alpha(sl, seg(p, 0.45, 0.52));
  });
}

export function text(k: Kit) {
  const M = new Mark(k);
  const page = M.page(0.34, 0.5, { fold: 0, lines: 6, margin: 0.08, gap: 0.068 });
  put(page, 0.16, -0.06, 0);
  // a serif capital T in porcelain, and a caret beside it
  const T = M.slab(poly([[-0.17, 0.25], [0.17, 0.25], [0.17, 0.15], [0.14, 0.15], [0.12, 0.2], [0.035, 0.2], [0.035, -0.19], [0.08, -0.21], [0.08, -0.25], [-0.08, -0.25], [-0.08, -0.21], [-0.035, -0.19], [-0.035, 0.2], [-0.12, 0.2], [-0.14, 0.15], [-0.17, 0.15]], 0.006), 0.07, "porcelain", 0.012);
  put(T, -0.17, 0.01, 0);
  const caret = M.bar(0.016, 0.24, 0.05, "steel", 0.008);
  M.face.add(page, T, caret);
  return M.done((p) => {
    const d = ease(seg(p, 0.05, 0.45));
    T.position.z = 0.25 * (1 - d);
    alpha(T, seg(p, 0.05, 0.12));
    page.lines.forEach((l, i) => (l.scale.x = Math.max(0.001, ease(seg(p, 0.4 + i * 0.09, 0.52 + i * 0.09)))));
    const last = Math.min(page.lines.length - 1, Math.floor(seg(p, 0.4, 0.99) * page.lines.length));
    put(caret, 0.03, mix(0.1, -0.06, ease(seg(p, 0.4, 1))), 0);
    void last;
  });
}

export function design(k: Kit) {
  const M = new Mark(k);
  // a bezier curve with its handles, drawn with the pen tool
  const curve = M.tube([[-0.3, -0.16], [-0.17, 0.12], [0.0, 0.05], [0.14, -0.12], [0.3, 0.16]], 0.016, "porcelain", { segs: 160 });
  const anchor = (x: number, y: number) => put(M.bar(0.05, 0.05, 0.03, "ink", 0.008), x, y, 0);
  const knob = (x: number, y: number) => put(M.ball(0.022, "steel"), x, y, 0);
  const h1 = G();
  h1.add(M.tube([[-0.14, 0.2], [0.14, -0.1]], 0.006, "ink", { smooth: false, caps: false }), knob(-0.14, 0.2), knob(0.14, -0.1));
  h1.position.set(0, 0, 0.0);
  const anchors = [anchor(-0.3, -0.16), anchor(0.0, 0.05), anchor(0.3, 0.16)];
  M.face.add(curve, h1, ...anchors);
  return M.done((p) => {
    M.draw(curve, ease(seg(p, 0.1, 0.8)));
    anchors.forEach((a, i) => (a.scale.setScalar(Math.max(0.001, ease(seg(p, 0.05 + i * 0.3, 0.2 + i * 0.3))))));
    h1.rotation.z = mix(0.5, 0, ease(seg(p, 0.4, 0.9)));
    put(h1, 0, 0.05, 0.03, h1.rotation.z);
    h1.position.x = 0;
    alpha(h1, seg(p, 0.35, 0.45));
  });
}

export function files(k: Kit) {
  const M = new Mark(k);
  // a folder: its back with a tab, papers inside, the front flap lifting
  const back = M.slab(poly([[-0.32, -0.26], [0.32, -0.26], [0.32, 0.18], [-0.02, 0.18], [-0.07, 0.25], [-0.32, 0.25]], [0.03, 0.03, 0.03, 0.02, 0.02, 0.03]), 0.022, "deep", 0.006);
  const sheets = [0, 1].map((i) => M.page(0.5, 0.36, { fold: 0.06, lines: 3, d: 0.012, first: i === 1 ? "enamel" : undefined }));
  const flapHinge = G();
  const flap = M.slab(rr(0.64, 0.34, 0.03), 0.022, "enamel", 0.006);
  flap.position.y = 0.17;
  flapHinge.add(flap);
  flapHinge.add(put(M.bar(0.16, 0.03, 0.006, "deep", 0.012), 0, 0.27, 0.022));
  put(flapHinge, 0, -0.26, 0.05);
  M.face.add(back, ...sheets, flapHinge);
  return M.done((p) => {
    const o = easeInOut(seg(p, 0.05, 0.45));
    flapHinge.rotation.x = 0.7 * o - 0.55 * ease(seg(p, 0.65, 1));
    sheets.forEach((s, i) => put(s, -0.03 + i * 0.04, mix(-0.06, 0.03 + i * 0.03, ease(seg(p, 0.25, 0.65))), 0.024 + i * 0.014, -0.05 + i * 0.06));
  });
}

export function social(k: Kit) {
  const M = new Mark(k);
  const nodes: XY[] = [[-0.2, 0.0], [0.17, 0.2], [0.17, -0.2]];
  const rods = [M.tube([nodes[0], nodes[1]], 0.016, "steel", { smooth: false }), M.tube([nodes[0], nodes[2]], 0.016, "steel", { smooth: false })];
  const discs = nodes.map(([x, y], i) => {
    const d = G();
    d.add(M.disc(0.1, 0.05, i === 0 ? "porcelain" : "deep"));
    d.add(put(M.disc(0.065, 0.006, i === 0 ? "tint" : "enamel"), 0, 0, 0.05));
    put(d, x, y, 0);
    return d;
  });
  M.face.add(...rods, ...discs);
  return M.done((p) => {
    discs.forEach((d, i) => {
      const s = seg(p, 0.05 + i * 0.25, 0.3 + i * 0.25);
      d.scale.setScalar(Math.max(0.001, ease(s) * (1 + 0.2 * Math.sin(Math.PI * s))));
    });
    rods.forEach((r, i) => M.draw(r, ease(seg(p, 0.3 + i * 0.25, 0.55 + i * 0.25))));
  });
}

export function security(k: Kit) {
  const M = new Mark(k);
  const shield = poly([[-0.24, 0.27], [0.24, 0.27], [0.24, 0.02], [0.0, -0.3], [-0.24, 0.02]], [0.05, 0.05, 0.1, 0.05, 0.1]);
  const s = M.slab(shield, 0.06, "porcelain", 0.02);
  const inner = poly([[-0.18, 0.21], [0.18, 0.21], [0.18, 0.03], [0.0, -0.22], [-0.18, 0.03]], [0.035, 0.035, 0.08, 0.04, 0.08]);
  const i = put(M.slab(inner, 0.012, "tint", 0.004), 0, 0, 0.06);
  const hole = G();
  hole.add(put(M.disc(0.05, 0.012, "ink"), 0, 0.04, 0));
  hole.add(put(M.slab(poly([[-0.025, 0.03], [0.025, 0.03], [0.04, -0.1], [-0.04, -0.1]], 0.012), 0.012, "ink", 0.004), 0, 0, 0));
  put(hole, 0, 0, 0.072);
  const g = G();
  g.add(s, i, hole);
  M.face.add(g);
  return M.done((p) => {
    const d = ease(seg(p, 0.05, 0.5));
    put(g, 0, 0.0, 0.25 * (1 - d), mix(0.5, 0, d));
    alpha(g, seg(p, 0.05, 0.1));
    hole.scale.setScalar(Math.max(0.001, ease(seg(p, 0.5, 0.8))));
  });
}

export function media(k: Kit) {
  const M = new Mark(k);
  const btn = G();
  btn.add(M.disc(0.24, 0.05, "porcelain", 72));
  btn.add(put(M.ring(0.2, 0.008, "print"), 0, 0, 0.05));
  btn.add(put(M.slab(poly([[-0.06, 0.1], [0.11, 0], [-0.06, -0.1]], 0.02), 0.02, "deep", 0.006), 0.01, 0, 0.05));
  put(btn, -0.07, 0, 0);
  const waves = [0, 1, 2].map((i) => put(M.ring(0.3 + i * 0.075, 0.012, "steel", 1.0, -0.5), -0.07, 0, 0));
  M.face.add(btn, ...waves);
  return M.done((p, t) => {
    btn.position.z = -0.012 * Math.sin(Math.PI * seg(p, 0.05, 0.3));
    waves.forEach((w, i) => {
      alpha(w, seg(p, 0.3 + i * 0.15, 0.45 + i * 0.15));
      w.position.z = 0.01 * Math.max(0, Math.sin(t * 5 - i));
    });
  });
}

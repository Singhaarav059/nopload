// Convert: a file becomes another. The source lies at the top left; the result
// slides out from under it along a steel arrow and its content builds (a
// photo's hills rise, cells fill in, bars grow, lines are typed). The AI and
// reading tools have their own scenes.
import * as THREE from "three";
import type { Kit } from "../kit";
import { Mark, put, ease, easeInOut, seg, mix, bump, alpha, poly, rr, circle, TAU, type Obj, type XY } from "./mark";

const G = () => new THREE.Group();

type Make = (M: Mark) => Obj;

const pdf: Make = (M) => M.pdf(0.36, 0.46, 4);
const doc: Make = (M) => {
  const d = M.doc(0.36, 0.46, 6);
  d.add(put(M.tag("DOC"), -0.08, -0.16, (d as unknown as { top: number }).top));
  return d;
};
const sheet = (tag: string): Make => (M) => {
  const s = M.sheet(0.36, 0.46, 3, 5);
  s.add(put(M.tag(tag), -0.08, -0.18, s.top));
  return s;
};
const slide: Make = (M) => {
  const s = M.slide(0.44, 0.3);
  s.add(put(M.tag("PPT"), -0.12, -0.09, s.top));
  return s;
};
const web: Make = (M) => {
  const s = M.web(0.44, 0.32);
  s.add(put(M.tag("HTML", "ink", 0.17), -0.11, -0.1, s.top));
  return s;
};
const jpg: Make = (M) => {
  const s = M.photo(0.42, 0.34);
  s.add(put(M.tag("JPG"), -0.12, -0.12, s.top + 0.012));
  return s;
};

/** the shared scene: src at the top left, dst slides out from under it to the bottom right */
function pair(k: Kit, mkSrc: Make, mkDst: Make, extra?: (M: Mark, dst: Obj) => (p: number) => void) {
  const M = new Mark(k);
  const src = mkSrc(M);
  const dst = mkDst(M);
  src.fill(1);
  const arrow = M.arcArrow([0.22, 0.25], 0.095, Math.PI, 0.02, 0.013, "steel");
  M.face.add(dst, src, arrow);
  put(src, -0.15, 0.12, 0, -0.06);
  const more = extra?.(M, dst);
  return M.done((p) => {
    const s = easeInOut(seg(p, 0.05, 0.55));
    // out from under the source, then onto the table beside it
    const up = ease(seg(p, 0.05, 0.2));
    put(dst, mix(-0.13, 0.15, s), mix(0.1, -0.13, s), mix(-0.002, src.top + 0.006, up) * (1 - ease(seg(p, 0.45, 0.58))) + 0.002, mix(-0.06, 0.04, s));
    dst.fill(seg(p, 0.55, 0.98));
    alpha(arrow, seg(p, 0.18, 0.32));
    arrow.position.z = 0.04 * (1 - ease(seg(p, 0.18, 0.4)));
    more?.(p);
  });
}

// the result lies under the source until it slides out; it sits on the tile at rest
export const jpgToPdf = (k: Kit) => pair(k, jpg, pdf);
export const wordToPdf = (k: Kit) => pair(k, doc, pdf);
export const excelToPdf = (k: Kit) => pair(k, sheet("XLS"), pdf);
export const pptToPdf = (k: Kit) => pair(k, slide, pdf);
export const htmlToPdf = (k: Kit) => pair(k, web, pdf);

export const pdfToJpg = (k: Kit) => pair(k, pdf, jpg);
export const pdfToWord = (k: Kit) => pair(k, pdf, doc);
export const pdfToExcel = (k: Kit) => pair(k, pdf, sheet("XLS"));
export const pdfToPpt = (k: Kit) => pair(k, pdf, slide);

export function pdfToPdfa(k: Kit) {
  const M = new Mark(k);
  // a ring binder: the page drops onto its rings and they close
  const board = M.bar(0.56, 0.66, 0.03, "ink", 0.04);
  const spine = put(M.bar(0.1, 0.6, 0.012, "brushed", 0.02), -0.2, 0, 0.03);
  const page = M.page(0.4, 0.52, { lines: 5, first: "enamel" });
  const holes: THREE.Mesh[] = [];
  for (const y of [0.15, 0, -0.15]) {
    const h = put(M.disc(0.018, 0.002, "fold"), -0.19, y, page.top);
    page.add(h);
    holes.push(h);
  }
  const rings = [0.15, 0, -0.15].map((y) => {
    const r = G();
    const arc = M.ring(0.04, 0.009, "steel", Math.PI, 0);
    arc.rotation.x = Math.PI / 2;
    arc.position.z = 0;
    r.add(arc);
    put(r, -0.17, y, 0.042);
    return r;
  });
  const tag = M.tag("PDF/A", "porcelain", 0.2);
  M.face.add(board, spine, page, ...rings, tag);
  return M.done((p) => {
    const d = ease(seg(p, 0.05, 0.55));
    put(page, 0.06, 0, mix(0.32, 0.042, d), mix(0.25, 0, d));
    alpha(page, seg(p, 0.05, 0.12));
    const c = ease(seg(p, 0.55, 0.8));
    rings.forEach((r, i) => {
      r.position.z = 0.042 + 0.12 * (1 - ease(seg(c, i * 0.2, i * 0.2 + 0.6)));
      alpha(r, seg(c, i * 0.2, i * 0.2 + 0.1));
    });
    put(tag, 0.14, -0.29, 0.03 + 0.06 * (1 - ease(seg(p, 0.8, 0.95))));
    alpha(tag, seg(p, 0.8, 0.86));
  });
}

export function pdfToMarkdown(k: Kit) {
  const hash: Make = (M) => {
    const g = G() as Obj;
    const rods = [
      M.tube([[-0.05, -0.15], [-0.02, 0.15]], 0.022, "steel", { smooth: false }),
      M.tube([[0.05, -0.15], [0.08, 0.15]], 0.022, "steel", { smooth: false }),
      M.tube([[-0.11, 0.06], [0.14, 0.06]], 0.022, "steel", { smooth: false }),
      M.tube([[-0.13, -0.06], [0.12, -0.06]], 0.022, "steel", { smooth: false }),
    ];
    const card = M.bar(0.36, 0.42, 0.02, "porcelain", 0.03);
    g.add(card, ...rods);
    rods.forEach((r) => (r.position.z = 0.02));
    g.add(put(M.tag("MD"), -0.09, -0.17, 0.02));
    g.top = 0.02;
    const from: XY[] = [[0, 0.3], [0, -0.3], [-0.3, 0], [0.3, 0]];
    g.fill = (f) => rods.forEach((r, i) => {
      const s = ease(seg(f, i * 0.15, i * 0.15 + 0.4));
      put(r, from[i][0] * (1 - s), from[i][1] * (1 - s), 0.02 + 0.1 * (1 - s));
      alpha(r, seg(f, i * 0.15, i * 0.15 + 0.08));
    });
    return g;
  };
  return pair(k, pdf, hash);
}

export function summarize(k: Kit) {
  const M = new Mark(k);
  const page = M.page(0.4, 0.62, { lines: 9, gap: 0.052 });
  put(page, -0.12, 0.05, 0, -0.04);
  // the summary card: three bold lines with bullets
  const card = G();
  card.add(M.bar(0.36, 0.24, 0.03, "tint", 0.03));
  const pts = [0.06, 0, -0.06].map((y, i) => {
    const row = G();
    row.add(put(M.disc(0.012, 0.008, "deep"), -0.13, 0, 0));
    const l = M.bar(i === 2 ? 0.14 : 0.2, 0.026, 0.008, "enamel", 0.013);
    l.geometry.translate((i === 2 ? 0.14 : 0.2) / 2, 0, 0);
    row.add(put(l, -0.1, 0, 0));
    put(row, 0, y, 0.03);
    card.add(row);
    return { row, l };
  });
  M.face.add(page, card);
  return M.done((p) => {
    const s = ease(seg(p, 0.1, 0.5));
    put(card, mix(-0.1, 0.13, s), mix(0.05, -0.17, s), page.top + 0.004 + 0.18 * Math.sin(Math.PI * s), mix(0.2, 0.06, s));
    alpha(card, seg(p, 0.1, 0.18));
    // the page's lines fade back as the summary fills in
    page.lines.forEach((l, i) => alpha(l, 1 - 0.55 * seg(p, 0.3 + i * 0.03, 0.5 + i * 0.03)));
    pts.forEach(({ l }, i) => (l.scale.x = Math.max(0.001, ease(seg(p, 0.5 + i * 0.13, 0.7 + i * 0.13)))));
  });
}

export function chat(k: Kit) {
  const M = new Mark(k);
  const page = M.page(0.38, 0.5, { lines: 5 });
  put(page, -0.15, 0.1, 0, -0.05);
  const bubble = (w: number, h: number, m: "porcelain" | "enamel" | "deep", tail: number) => {
    const g = G();
    const s = rr(w, h, h / 2);
    g.add(M.slab(s, 0.035, m, 0.01));
    g.add(M.slab(poly([[tail * (w / 2 - 0.06), -h / 2 + 0.02], [tail * (w / 2 - 0.01), -h / 2 - 0.05], [tail * (w / 2 - 0.13), -h / 2 + 0.02]], [0.004, 0.006, 0.004]), 0.035, m, 0.01));
    return g;
  };
  const q = bubble(0.3, 0.12, "porcelain", -1);
  const a = bubble(0.38, 0.15, "deep", 1);
  const dots = [0, 1, 2].map((i) => {
    const d = M.ball(0.018, "porcelain");
    put(d, -0.06 + i * 0.06, 0, 0.035);
    a.add(d);
    return d;
  });
  q.add(put(M.bar(0.18, 0.022, 0.008, "print"), -0.01, 0, 0.035));
  M.face.add(page, q, a);
  return M.done((p, t) => {
    const s1 = ease(seg(p, 0.05, 0.35));
    put(q, 0.1, 0.0, page.top + 0.01 + 0.08 * (1 - s1));
    q.scale.setScalar(Math.max(0.001, s1));
    const s2 = ease(seg(p, 0.35, 0.65));
    put(a, 0.1, -0.21, 0.006 + 0.08 * (1 - s2));
    a.scale.setScalar(Math.max(0.001, s2));
    // the answer is being written: its dots bounce in turn
    dots.forEach((d, i) => (d.position.z = 0.035 + 0.025 * Math.max(0, Math.sin(t * 6 - i * 0.9)) * seg(p, 0.6, 0.7)));
  });
}

export function listen(k: Kit) {
  const M = new Mark(k);
  const page = M.page(0.36, 0.48, { lines: 5 });
  put(page, -0.18, 0.08, 0, -0.05);
  // a speaker: a black cabinet, a steel grille over the cone, a tweeter
  const spk = G();
  spk.add(M.bar(0.24, 0.3, 0.06, "ink", 0.035));
  spk.add(put(M.disc(0.085, 0.006, "brushed"), 0, -0.035, 0.06));
  spk.add(put(M.ball(0.032, "rubber"), 0, -0.035, 0.03));
  spk.add(put(M.disc(0.028, 0.008, "steel"), 0, 0.095, 0.06));
  put(spk, 0.1, -0.17, 0);
  const waves = [0, 1, 2].map((i) => {
    const w = M.ring(0.19 + i * 0.065, 0.011, "steel", 1.1, -0.55);
    put(w, 0.1, -0.17, 0);
    return w;
  });
  M.face.add(page, spk, ...waves);
  return M.done((p, t) => {
    const s = ease(seg(p, 0.05, 0.35));
    spk.position.z = 0.1 * (1 - s);
    alpha(spk, seg(p, 0.05, 0.12));
    waves.forEach((w, i) => {
      const on = seg(p, 0.35 + i * 0.15, 0.5 + i * 0.15);
      alpha(w, on);
      w.position.z = 0.012 * Math.max(0, Math.sin(t * 5 - i * 1.1)) * on;
    });
    spk.children[2].position.z = 0.03 + 0.01 * Math.sin(t * 10) * seg(p, 0.35, 0.5);
  });
}

export function translate(k: Kit) {
  const M = new Mark(k);
  const page = M.page(0.48, 0.6, { lines: 7, gap: 0.058 });
  put(page, -0.03, -0.02, 0);
  // the other language is on the back of every line
  const lines = page.lines;
  for (const l of lines) l.userData.front = l.material;
  // a steel globe
  const globe = G();
  globe.add(M.ball(0.1, "brushed"));
  for (const r of [0, 1]) {
    const ring = M.ring(0.104, 0.007, "steel");
    ring.rotation.x = Math.PI / 2;
    ring.rotation.y = r * 0.9 + 0.3;
    ring.position.z = 0.1;
    globe.add(ring);
  }
  const eq = M.ring(0.104, 0.007, "steel");
  eq.position.z = 0.1 - 0.007;
  globe.add(eq);
  put(globe, 0.25, -0.26, 0);
  M.face.add(page, globe);
  return M.done((p, t) => {
    lines.forEach((l, i) => {
      const f = easeInOut(seg(p, 0.1 + i * 0.09, 0.3 + i * 0.09));
      l.rotation.x = Math.PI * f;
      l.position.z = page.top + 0.004 + 0.035 * Math.sin(Math.PI * f) + (f > 0.5 ? 0.008 : 0);
      l.material = f > 0.5 ? M.m.enamel : l.userData.front;
    });
    globe.rotation.z = t * 0.4;
  });
}

export { rr, circle, TAU, bump };

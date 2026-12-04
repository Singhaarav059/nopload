// Edit: looked at, turned, numbered, stamped, trimmed, written in, filled,
// headed and footed, resized, labelled, marked, pressed flat and clipped to.
import * as THREE from "three";
import type { Kit } from "../kit";
import { Mark, put, ease, easeInOut, seg, mix, bump, alpha, poly, rr, type XY } from "./mark";

const G = () => new THREE.Group();

export function view(k: Kit) {
  const M = new Mark(k);
  const page = M.page(0.42, 0.54, { lines: 6 });
  put(page, -0.08, 0.07, 0, -0.04);
  // an eye: a black almond, white, a coloured iris, a pupil and its glint
  const almond = (w: number, h: number) => {
    const s = new THREE.Shape();
    s.moveTo(-w / 2, 0);
    s.quadraticCurveTo(0, h, w / 2, 0);
    s.quadraticCurveTo(0, -h, -w / 2, 0);
    return s;
  };
  const eye = G();
  const lid = G();
  lid.add(M.slab(almond(0.44, 0.3), 0.03, "ink", 0.008));
  lid.add(put(M.slab(almond(0.38, 0.24), 0.008, "porcelain", 0.003), 0, 0, 0.03));
  const iris = G();
  iris.add(M.disc(0.066, 0.01, "enamel"));
  iris.add(put(M.disc(0.032, 0.006, "ink"), 0, 0, 0.01));
  iris.add(put(M.ball(0.012, "porcelain"), 0.02, 0.02, 0.006));
  put(iris, 0, 0, 0.038);
  lid.add(iris);
  eye.add(lid);
  put(eye, 0.12, -0.17, page.top + 0.004);
  M.face.add(page, eye);
  return M.done((p, t) => {
    lid.scale.y = Math.max(0.04, ease(seg(p, 0.1, 0.45)));
    // it reads: left to right, line by line
    const r = seg(p, 0.45, 1);
    iris.position.x = 0.045 * Math.sin(r * Math.PI * 4 + t * 0.6) * (r < 1 ? 1 : 0.3);
    iris.position.y = mix(0.01, -0.01, r);
  });
}

export function rotate(k: Kit) {
  const M = new Mark(k);
  const page = M.page(0.4, 0.52, { lines: 5, first: "enamel" });
  const spin = G();
  spin.add(M.arcArrow([0, 0], 0.385, Math.PI * 0.62, Math.PI * 0.62 - Math.PI * 1.55, 0.017, "steel"));
  M.face.add(page, spin);
  return M.done((p) => {
    const r = mix(Math.PI / 2, 0, ease(seg(p, 0.1, 0.85)));
    page.rotation.z = r;
    spin.rotation.z = r * 0.6;
  });
}

export function pageNumbers(k: Kit) {
  const M = new Mark(k);
  const pages = [0, 1, 2].map((i) => {
    const pg = M.page(0.32, 0.42, { lines: 4, fold: 0.08, first: i === 2 ? "enamel" : undefined });
    put(pg, -0.12 + i * 0.12, 0.1 - i * 0.1, i * 0.036, 0.06 - i * 0.05);
    return pg;
  });
  const badges = pages.map((pg, i) => {
    const b = G();
    b.add(M.disc(0.045, 0.016, "deep"));
    b.add(put(M.label(String(i + 1), 0.06, 0.06, "#ffffff", 800), 0, 0, 0.016));
    put(b, 0.08, -0.15, pg.top);
    pg.add(b);
    return b;
  });
  M.face.add(...pages);
  return M.done((p) => {
    badges.forEach((b, i) => {
      const s = seg(p, 0.15 + i * 0.25, 0.4 + i * 0.25);
      b.scale.setScalar(Math.max(0.001, ease(s) * (1 + 0.25 * Math.sin(Math.PI * s))));
    });
  });
}

export function watermark(k: Kit) {
  const M = new Mark(k);
  const page = M.page(0.46, 0.6, { lines: 7, gap: 0.058 });
  M.face.add(page);
  // the mark itself, inked across the page
  const mark = G();
  const word = M.label("DRAFT", 0.5, 0.13, "#" + M.accent.clone().multiplyScalar(0.7).getHexString(), 900);
  mark.add(word);
  mark.rotation.z = 0.62;
  put(mark, 0, 0, page.top + 0.012);
  page.add(mark);
  // a rubber stamp
  const stamp = G();
  stamp.add(M.bar(0.2, 0.1, 0.03, "rubber", 0.012));
  stamp.add(put(M.bar(0.21, 0.11, 0.028, "brushed", 0.014), 0, 0, 0.03));
  stamp.add(put(M.disc(0.03, 0.08, "ink"), 0, 0, 0.058));
  stamp.add(put(M.ball(0.055, "ink"), 0, 0, 0.11));
  M.face.add(stamp);
  return M.done((p) => {
    const down = bump(p, 0.15, 0.7);
    const travel = ease(seg(p, 0.6, 0.95));
    put(stamp, mix(0, 0.21, travel), mix(0, -0.27, travel), page.top + mix(0.28, 0.004, down) + 0.004 * travel, 0.62 - travel * 0.5);
    stamp.scale.setScalar(mix(1, 0.8, travel));
    const inked = seg(p, 0.4, 0.45);
    (word.material as THREE.MeshStandardMaterial).opacity = 0.8 * inked;
    word.visible = inked > 0;
  });
}

export function crop(k: Kit) {
  const M = new Mark(k);
  const full = M.page(0.48, 0.6, { lines: 7, gap: 0.058 });
  const cut = M.page(0.3, 0.36, { fold: 0, lines: 4, first: "enamel", gap: 0.06, margin: 0.07, d: 0.012 });
  M.face.add(full, cut);
  // two crop corners
  const L = (sx: number, sy: number) => {
    const g = G();
    g.add(M.slab(poly([[0, 0], [sx * 0.2, 0], [sx * 0.2, sy * 0.045], [sx * 0.045, sy * 0.045], [sx * 0.045, sy * 0.2], [0, sy * 0.2]], 0.006), 0.028, "brushed", 0.006));
    return g;
  };
  const tl = L(1, -1), br = L(-1, 1);
  M.face.add(tl, br);
  return M.done((p) => {
    const s = easeInOut(seg(p, 0.05, 0.6));
    put(tl, mix(-0.29, -0.17, s), mix(0.35, 0.2, s), full.top + 0.004);
    put(br, mix(0.29, 0.17, s), mix(-0.35, -0.2, s), full.top + 0.004);
    const c = seg(p, 0.6, 0.85);
    full.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh && m.parent === full) alpha(m, mix(1, 0.4, c));
    });
    put(cut, 0, 0, full.top + 0.002);
    alpha(cut, c);
  });
}

export function edit(k: Kit) {
  const M = new Mark(k);
  const page = M.page(0.48, 0.6, { lines: 6, gap: 0.064 });
  put(page, -0.02, 0, 0);
  M.face.add(page);
  // a new line is typed; the caret moves with it
  const typed = M.bar(0.28, 0.03, 0.012, "enamel", 0.015);
  typed.geometry.translate(0.14, 0, 0);
  const y = page.lines[3].position.y;
  page.lines[3].visible = false;
  put(typed, page.lines[3].position.x, y, page.top);
  page.add(typed);
  const caret = G();
  caret.add(M.bar(0.016, 0.12, 0.04, "steel", 0.008));
  caret.add(put(M.bar(0.06, 0.016, 0.04, "steel", 0.008), 0, 0.06, 0));
  caret.add(put(M.bar(0.06, 0.016, 0.04, "steel", 0.008), 0, -0.06, 0));
  page.add(caret);
  // and a pencil lies beside the page
  const pencil = G();
  pencil.add(M.tube([[0, 0], [0.28, 0]], 0.019, "enamel", { smooth: false, caps: false }));
  pencil.add(M.tube([[0.28, 0], [0.31, 0]], 0.02, "brushed", { smooth: false, caps: false }));
  pencil.add(M.tube([[0.31, 0], [0.34, 0]], 0.02, "rubber", { smooth: false }));
  pencil.add(put(M.slab(poly([[0, 0.019], [0, -0.019], [-0.06, 0]], [0.002, 0.002, 0.003]), 0.038, "porcelain", 0.004), 0, 0, 0));
  put(pencil, 0.04, -0.37, 0, 0.12);
  M.face.add(pencil);
  return M.done((p, t) => {
    const f = ease(seg(p, 0.1, 0.85));
    typed.scale.x = Math.max(0.001, f);
    caret.position.set(page.lines[3].position.x + 0.28 * f + 0.02, y, page.top);
    caret.visible = p >= 1 || Math.sin(t * 9) > -0.7;
  });
}

export function forms(k: Kit) {
  const M = new Mark(k);
  const page = M.page(0.48, 0.6, { fold: 0.1 });
  M.face.add(page);
  page.add(put(M.bar(0.2, 0.026, 0.008, "enamel"), -0.1, 0.22, page.top));
  const rows = [0.12, 0.02, -0.08].map((y) => {
    page.add(put(M.slab(rr(0.065, 0.065, 0.014), 0.01, "fold", 0.003), -0.15, y, page.top));
    page.add(put(M.bar(0.22, 0.022, 0.008, "print"), 0.05, y, page.top));
    const tick = M.tube([[-0.024, 0.0], [-0.006, -0.02], [0.03, 0.03]], 0.008, "deep", { smooth: false, segs: 60, z: 0.008 });
    put(tick, -0.15, y, page.top + 0.01);
    page.add(tick);
    return tick;
  });
  // a text field with typed text
  page.add(put(M.slab(rr(0.36, 0.08, 0.016), 0.008, "fold", 0.003), 0, -0.19, page.top));
  const field = M.bar(0.2, 0.022, 0.008, "deep");
  field.geometry.translate(0.1, 0, 0);
  put(field, -0.15, -0.19, page.top + 0.008);
  page.add(field);
  return M.done((p) => {
    rows.forEach((r, i) => M.draw(r as never, ease(seg(p, 0.1 + i * 0.2, 0.28 + i * 0.2))));
    field.scale.x = Math.max(0.001, ease(seg(p, 0.7, 0.95)));
  });
}

export function headerFooter(k: Kit) {
  const M = new Mark(k);
  const page = M.page(0.46, 0.6, { fold: 0, lines: 5, margin: 0.14, gap: 0.064 });
  M.face.add(page);
  const head = G(), foot = G();
  head.add(M.bar(0.38, 0.05, 0.014, "enamel", 0.014));
  head.add(put(M.bar(0.12, 0.018, 0.006, "porcelain"), -0.1, 0, 0.014));
  foot.add(M.bar(0.38, 0.05, 0.014, "deep", 0.014));
  foot.add(put(M.disc(0.012, 0.005, "porcelain"), 0, 0, 0.014));
  for (const x of [-0.035, 0.035]) foot.add(put(M.disc(0.012, 0.005, "tint"), x, 0, 0.014));
  page.add(head, foot);
  return M.done((p) => {
    const h = ease(seg(p, 0.1, 0.5)), f = ease(seg(p, 0.45, 0.85));
    put(head, 0, mix(0.4, 0.245, h), page.top + 0.08 * (1 - h));
    put(foot, 0, mix(-0.4, -0.245, f), page.top + 0.08 * (1 - f));
    alpha(head, seg(p, 0.1, 0.2));
    alpha(foot, seg(p, 0.45, 0.55));
  });
}

export function resize(k: Kit) {
  const M = new Mark(k);
  const page = M.page(0.44, 0.56, { lines: 6, first: "enamel" });
  const pivot = G();
  pivot.add(page);
  page.position.set(0.22, 0.28, 0);
  put(pivot, -0.27, -0.3, 0);
  // its old size, dashed on top
  const ghost = G();
  const edge = (a: [number, number], b: [number, number]) => {
    const n = Math.max(2, Math.round(Math.hypot(b[0] - a[0], b[1] - a[1]) / 0.045));
    for (let i = 0; i < n; i++) {
      const t0 = (i + 0.2) / n, t1 = (i + 0.7) / n;
      ghost.add(M.tube([[mix(a[0], b[0], t0), mix(a[1], b[1], t0)], [mix(a[0], b[0], t1), mix(a[1], b[1], t1)]], 0.006, "deep", { smooth: false }));
    }
  };
  const w0 = 0.44 * 0.62, h0 = 0.56 * 0.62;
  edge([0, 0], [w0, 0]); edge([w0, 0], [w0, h0]); edge([w0, h0], [0, h0]); edge([0, h0], [0, 0]);
  put(ghost, -0.27, -0.3, page.top + 0.012);
  // arrows off the edges being pulled
  const right = M.arrow([0, 0], [0.12, 0], 0.014, "ink");
  const up = M.arrow([0, 0], [0, 0.1], 0.014, "ink");
  M.face.add(pivot, ghost, right, up);
  return M.done((p) => {
    const s = mix(0.62, 1, easeInOut(seg(p, 0.15, 0.85)));
    pivot.scale.set(s, s, 1);
    put(right, -0.27 + 0.44 * s + 0.03, -0.3 + 0.28 * s, 0);
    put(up, -0.27 + 0.22 * s, -0.3 + 0.56 * s + 0.03, 0);
    alpha(ghost, seg(p, 0.3, 0.5));
  });
}

export function metadata(k: Kit) {
  const M = new Mark(k);
  const page = M.page(0.42, 0.56, { lines: 6 });
  put(page, -0.1, 0.06, 0, -0.03);
  // a luggage tag tied to the page
  const tag = G();
  const shape = poly([[-0.1, -0.13], [0.1, -0.13], [0.1, 0.09], [0.05, 0.14], [-0.05, 0.14], [-0.1, 0.09]], [0.02, 0.02, 0.01, 0.01, 0.01, 0.01]);
  shape.holes.push(new THREE.Path().absarc(0, 0.09, 0.018, 0, Math.PI * 2, true));
  tag.add(put(M.slab(shape, 0.024, "tint", 0.006), 0, -0.09, 0));
  tag.scale.setScalar(1.35);
  tag.add(put(M.ring(0.02, 0.005, "steel"), 0, 0, 0.02));
  [0.0, -0.05, -0.1].forEach((y, i) => tag.add(put(M.bar(i === 0 ? 0.13 : 0.1, 0.018, 0.006, i === 0 ? "deep" : "print"), i === 0 ? 0 : -0.015, y - 0.06, 0.02)));
  const string = M.tube([[0.06, 0.24], [0.14, 0.17], [0.2, 0.06]], 0.007, "ink", { z: 0.04 });
  M.face.add(page, string, tag);
  return M.done((p) => {
    // it swings and settles
    const s = seg(p, 0.1, 1);
    const sw = 0.5 * Math.exp(-4 * s) * Math.cos(s * 18);
    put(tag, 0.2, 0.06, page.top + 0.004, sw - 0.15);
    alpha(tag, seg(p, 0, 0.08));
  });
}

export function bookmarks(k: Kit) {
  const M = new Mark(k);
  const page = M.page(0.46, 0.6, { fold: 0.1 });
  M.face.add(page);
  // an outline: headings and indented entries
  const rows: [number, number, boolean][] = [[0.18, -0.14, true], [0.12, -0.1, false], [0.06, -0.1, false], [0.0, -0.14, true], [-0.06, -0.1, false], [-0.12, -0.14, true], [-0.18, -0.1, false]];
  const items = rows.map(([y, x, head]) => {
    const r = G();
    r.add(M.disc(0.012, 0.008, head ? "deep" : "print"));
    const l = M.bar(head ? 0.2 : 0.16, 0.022, 0.008, head ? "enamel" : "print");
    l.geometry.translate((head ? 0.2 : 0.16) / 2, 0, 0);
    r.add(put(l, 0.03, 0, 0));
    put(r, x, y, page.top);
    page.add(r);
    return r;
  });
  // a ribbon hanging over the top edge
  const ribbon = G();
  ribbon.add(M.slab(poly([[-0.045, 0], [0.045, 0], [0.045, -0.3], [0, -0.26], [-0.045, -0.3]], [0.004, 0.004, 0.006, 0.004, 0.006]), 0.012, "deep", 0.004));
  put(ribbon, 0.13, 0.33, page.top + 0.003);
  page.add(ribbon);
  return M.done((p) => {
    ribbon.scale.y = Math.max(0.02, ease(seg(p, 0.05, 0.4)));
    items.forEach((r, i) => alpha(r, seg(p, 0.35 + i * 0.08, 0.42 + i * 0.08)));
  });
}

export function flatten(k: Kit) {
  const M = new Mark(k);
  const page = M.page(0.46, 0.6, { fold: 0.1 });
  M.face.add(page);
  page.add(put(M.bar(0.2, 0.026, 0.008, "enamel"), -0.1, 0.22, page.top));
  // form fields standing proud of the page, pressed flush by a roller
  const fields = [0.12, 0.02, -0.08, -0.18].map((y, i) => {
    const f = M.bar(i === 3 ? 0.2 : 0.32, 0.06, 0.05, "tint", 0.012);
    put(f, i === 3 ? -0.06 : 0, y, page.top);
    f.add(put(M.bar(i === 3 ? 0.12 : 0.2, 0.018, 0.006, "deep"), -0.03, 0, 0.05));
    page.add(f);
    return f;
  });
  const roller = G();
  roller.add(M.tube([[-0.26, 0], [0.26, 0]], 0.045, "brushed", { smooth: false }));
  roller.add(M.tube([[-0.31, 0], [-0.265, 0]], 0.03, "ink", { smooth: false, z: 0.045 }));
  roller.add(M.tube([[0.265, 0], [0.31, 0]], 0.03, "ink", { smooth: false, z: 0.045 }));
  M.face.add(roller);
  return M.done((p) => {
    const y = mix(0.3, -0.34, easeInOut(seg(p, 0.1, 0.9)));
    put(roller, 0, y, page.top + 0.006);
    fields.forEach((f) => {
      const under = f.position.y > y ? 1 : 0;
      f.scale.z = mix(1, 0.18, under);
      (f.children[0] as THREE.Object3D).scale.z = 1;
    });
  });
}

export function attachments(k: Kit) {
  const M = new Mark(k);
  const page = M.page(0.44, 0.56, { lines: 6 });
  put(page, 0.04, -0.04, 0, 0.02);
  const photo = M.photo(0.26, 0.2);
  photo.fill(1);
  // a paper clip: one steel wire
  const clip = M.tube([[0.03, -0.1], [0.03, 0.12], [0.0, 0.15], [-0.03, 0.12], [-0.03, -0.14], [0.0, -0.17], [0.05, -0.14], [0.05, 0.08]], 0.008, "steel", { segs: 220 });
  M.face.add(page, photo, clip);
  return M.done((p) => {
    const s = ease(seg(p, 0.05, 0.5));
    put(photo, mix(-0.35, -0.13, s), mix(0.3, 0.16, s), page.top + 0.004 + 0.12 * Math.sin(Math.PI * s), mix(-0.4, -0.12, s));
    const c = ease(seg(p, 0.5, 0.85));
    put(clip, -0.15, mix(0.38, 0.22, c), page.top + photo.top + 0.01 + 0.04 * (1 - c), -0.12);
    alpha(clip, seg(p, 0.5, 0.56));
  });
}

export type { XY };

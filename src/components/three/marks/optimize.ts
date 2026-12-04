// Optimize: squeezed, sized for a form, loaded fast, made readable by touch,
// turned grey, mended, read, and cleaned.
import * as THREE from "three";
import type { Kit } from "../kit";
import { Mark, put, ease, easeInOut, seg, mix, bump, alpha, poly, circle, rr, type XY } from "./mark";

const G = () => new THREE.Group();

export function compress(k: Kit) {
  const M = new Mark(k);
  const page = M.page(0.44, 0.58, { lines: 6, first: "enamel" });
  const jaw = (side: number) => {
    const g = G();
    g.add(M.bar(0.075, 0.64, 0.075, "brushed", 0.02));
    g.add(put(M.bar(0.018, 0.56, 0.02, "rubber", 0.009), -side * 0.04, 0, 0.03));
    // a chevron on the jaw's back, pointing in
    g.add(M.tube([[side * 0.125, 0.08], [side * 0.075, 0], [side * 0.125, -0.08]], 0.015, "ink", { smooth: false }));
    return g;
  };
  const L = jaw(-1), R = jaw(1);
  M.face.add(page, L, R);
  return M.done((p) => {
    const sx = mix(1, 0.72, ease(seg(p, 0.3, 0.85)));
    page.scale.x = sx;
    const hw = 0.22 * sx + 0.0375 + 0.004;
    const x = Math.max(hw, mix(0.4, 0.22 + 0.0415, ease(seg(p, 0, 0.3))));
    put(L, -x, 0, 0);
    put(R, x, 0, 0);
  });
}

export function examKit(k: Kit) {
  const M = new Mark(k);
  const form = M.page(0.5, 0.62, { fold: 0.1 });
  M.face.add(form);
  // the photo box and its fields
  const box = M.tube([[-0.19, 0.2], [-0.05, 0.2], [-0.05, 0.02], [-0.19, 0.02]], 0.006, "print", { smooth: false, closed: true, z: form.top + 0.006 });
  form.add(box);
  [0.17, 0.11, 0.05].forEach((y, i) => form.add(put(M.bar(i === 0 ? 0.13 : 0.15, 0.022, 0.008, i === 0 ? "enamel" : "print"), 0.07, y, form.top)));
  [-0.07, -0.13].forEach((y) => form.add(put(M.bar(0.36, 0.022, 0.008, "print"), 0, y, form.top)));
  form.add(put(M.bar(0.2, 0.012, 0.006, "print"), -0.07, -0.22, form.top));
  form.add(put(M.tube([[-0.16, -0.205], [-0.13, -0.18], [-0.11, -0.21], [-0.08, -0.185], [-0.05, -0.2]], 0.005, "ink", { z: 0.005 }), 0, 0, form.top));
  // a passport photo: head and shoulders
  const photo = G();
  photo.add(M.bar(0.13, 0.17, 0.012, "tint", 0.008));
  photo.add(put(M.disc(0.03, 0.008, "deep"), 0, 0.022, 0.012));
  photo.add(put(M.slab(poly([[-0.05, -0.085], [0.05, -0.085], [0.045, -0.04], [0, -0.022], [-0.045, -0.04]], [0.002, 0.002, 0.02, 0.03, 0.02]), 0.008, "deep", 0.002), 0, 0, 0.012));
  form.add(photo);
  const size = M.tag("50 KB", "ink", 0.18);
  form.add(size);
  return M.done((p) => {
    const s = ease(seg(p, 0.1, 0.75));
    put(photo, mix(0.12, -0.12, s), mix(-0.05, 0.11, s), form.top + mix(0.2, 0.004, s), mix(0.3, 0, s));
    photo.scale.setScalar(mix(2.1, 1, s));
    put(size, 0.13, -0.235, form.top + 0.003 + 0.08 * (1 - ease(seg(p, 0.75, 0.95))));
    alpha(size, seg(p, 0.75, 0.82));
  });
}

export function linearize(k: Kit) {
  const M = new Mark(k);
  const page = M.page(0.44, 0.58, { lines: 7, first: "enamel", gap: 0.058 });
  put(page, 0.04, 0, 0);
  // a rail down the side with a bead: how far the page has loaded
  const rail = M.tube([[-0.27, 0.25], [-0.27, -0.25]], 0.016, "brushed", { smooth: false });
  const bead = M.ball(0.042, "deep");
  M.face.add(page, rail, bead);
  return M.done((p) => {
    const f = easeInOut(seg(p, 0.05, 0.9));
    put(bead, -0.27, mix(0.25, -0.25, f), -0.015);
    page.lines.forEach((l, i) => (l.scale.x = Math.max(0.001, ease(seg(f, i / page.lines.length - 0.05, (i + 1) / page.lines.length)))));
  });
}

export function accessible(k: Kit) {
  const M = new Mark(k);
  const page = M.page(0.48, 0.6, { lines: 2, margin: 0.1 });
  M.face.add(page);
  // three braille cells in raised steel
  const cells = [[1, 0, 1, 1, 0, 0], [1, 1, 0, 1, 1, 0], [0, 1, 1, 0, 1, 1], [1, 0, 0, 1, 1, 1]];
  const dots: THREE.Object3D[] = [];
  cells.forEach((cell, c) => cell.forEach((on, i) => {
    const x = -0.17 + c * 0.11 + (i % 2) * 0.042, y = 0.0 - Math.floor(i / 2) * 0.042;
    if (on) {
      const d = M.ball(0.016, "steel");
      put(d, x, y, page.top - 0.004);
      page.add(d);
      dots.push(d);
    } else page.add(put(M.disc(0.008, 0.002, "print"), x, y, page.top));
  }));
  page.add(put(M.bar(0.34, 0.022, 0.008, "print"), -0.005, -0.2, page.top));
  return M.done((p) => {
    dots.forEach((d, i) => {
      const s = ease(seg(p, 0.1 + (i / dots.length) * 0.7, 0.25 + (i / dots.length) * 0.7));
      d.position.z = page.top - 0.03 + 0.026 * s;
    });
  });
}

export function grayscale(k: Kit) {
  const M = new Mark(k);
  const photo = M.photo(0.5, 0.4);
  put(photo, 0, 0.08, 0);
  M.face.add(photo);
  // the photo's colours drain into grey
  const grey = new THREE.Color(0x8b9096), darkGrey = new THREE.Color(0x5c6168);
  const hills: THREE.Mesh[] = [];
  photo.traverse((o) => {
    const m = o as THREE.Mesh;
    if (m.isMesh && (m.material === M.m.enamel || m.material === M.m.deep || m.material === M.m.tint)) {
      m.material = (m.material as THREE.Material).clone();
      m.userData.from = (m.material as THREE.MeshPhysicalMaterial).color.clone();
      m.userData.to = m.userData.from.getHSL({ h: 0, s: 0, l: 0 }).l > 0.6 ? new THREE.Color(0xd9dcdf) : m.userData.from.equals(M.m.deep.color) ? darkGrey : grey;
      hills.push(m);
    }
  });
  // swatches: colour to grey
  const swatches = [0, 1, 2, 3].map((i) => {
    const s = M.disc(0.05, 0.03, M.k.own(new THREE.MeshPhysicalMaterial({ color: M.accent.clone().lerp(new THREE.Color(0x777b80), i / 3), roughness: 0.3, clearcoat: 0.8 })));
    put(s, -0.18 + i * 0.12, -0.26, 0);
    return s;
  });
  M.face.add(...swatches);
  return M.done((p) => {
    photo.fill(1);
    const g = easeInOut(seg(p, 0.2, 0.9));
    for (const h of hills) (h.material as THREE.MeshPhysicalMaterial).color.copy(h.userData.from).lerp(h.userData.to, g);
    swatches.forEach((s, i) => (s.position.z = 0.03 * bump(p, 0.1 + i * 0.15, 0.35 + i * 0.15)));
  });
}

export function repair(k: Kit) {
  const M = new Mark(k);
  const w = 0.46, h = 0.58;
  // a torn page: the tear runs across in teeth
  const tear: XY[] = [];
  for (let i = 0; i <= 8; i++) tear.push([-w / 2 + (w * i) / 8, i % 2 ? 0.028 : -0.018]);
  const top = M.slab(poly([[-w / 2, h / 2], ...tear.map(([x, y]) => [x, y] as XY), [w / 2, h / 2 - 0.1], [w / 2 - 0.1, h / 2]].reverse() as XY[], 0.006), 0.032, "porcelain", 0.006);
  const bot = M.slab(poly([[-w / 2, -h / 2], [w / 2, -h / 2], ...tear.slice().reverse()], 0.006), 0.032, "porcelain", 0.006);
  const T = G(), B = G();
  T.add(top);
  B.add(bot);
  T.add(put(M.slab(poly([[w / 2 - 0.1, h / 2], [w / 2 - 0.1, h / 2 - 0.1], [w / 2, h / 2 - 0.1]], 0.005), 0.012, "fold", 0.004), 0, 0, 0.032));
  [0.21, 0.15, 0.09].forEach((y, i) => T.add(put(M.bar(i === 0 ? 0.16 : 0.3, 0.022, 0.008, i === 0 ? "enamel" : "print"), i === 0 ? -0.1 : -0.03, y, 0.032)));
  [-0.08, -0.14, -0.2].forEach((y, i) => B.add(put(M.bar(i === 2 ? 0.18 : 0.32, 0.022, 0.008, "print"), i === 2 ? -0.08 : -0.01, y, 0.032)));
  // three staples across the tear
  const staples = [-0.13, 0, 0.13].map((x) => {
    const s = G();
    s.add(M.bar(0.014, 0.1, 0.008, "steel", 0.005));
    for (const y of [0.046, -0.046]) s.add(put(M.bar(0.016, 0.012, 0.012, "steel", 0.004), 0, y, -0.004));
    put(s, x, 0.005, 0.032);
    return s;
  });
  // the mended tear still shows as a fine line
  const crack = M.tube(tear, 0.004, "print", { smooth: false, z: 0.034 });
  M.face.add(T, B, crack, ...staples);
  return M.done((p) => {
    const j = ease(seg(p, 0.05, 0.5));
    put(T, mix(-0.03, 0, j), mix(0.09, 0, j), 0, mix(0.12, 0, j));
    put(B, mix(0.03, 0, j), mix(-0.09, 0, j), 0, mix(-0.08, 0, j));
    alpha(crack, seg(p, 0.45, 0.5));
    staples.forEach((s, i) => {
      const d = ease(seg(p, 0.5 + i * 0.13, 0.66 + i * 0.13));
      s.position.z = 0.032 + 0.18 * (1 - d);
      alpha(s, seg(p, 0.5 + i * 0.13, 0.55 + i * 0.13));
    });
  });
}

export function ocr(k: Kit) {
  const M = new Mark(k);
  const page = M.page(0.46, 0.6, { lines: 7, gap: 0.06 });
  put(page, -0.04, 0.02, 0);
  M.face.add(page);
  // the read text: enamel over each printed line
  const read = page.lines.map((l) => {
    const r = M.bar(1, 0.026, 0.011, "enamel", 0.013);
    r.geometry.translate(0.5, 0, 0);
    r.position.copy(l.position);
    r.userData.w = new THREE.Box3().setFromObject(l).getSize(new THREE.Vector3()).x;
    page.add(r);
    return r;
  });
  // a magnifier: steel rim, glass, black handle
  const lens = G();
  lens.add(M.ring(0.11, 0.018, "steel"));
  lens.add(put(M.disc(0.098, 0.01, "glass"), 0, 0, 0.012));
  lens.add(M.tube([[0.09, -0.09], [0.22, -0.22]], 0.024, "ink", { smooth: false, z: 0.024 }));
  lens.add(M.tube([[0.075, -0.075], [0.1, -0.1]], 0.025, "steel", { smooth: false, z: 0.024, caps: false }));
  M.face.add(lens);
  return M.done((p) => {
    const f = seg(p, 0.05, 0.9);
    const n = read.length;
    const row = Math.min(n - 1, Math.floor(f * n));
    const across = f * n - row;
    read.forEach((r, i) => {
      const x = i < row ? 1 : i === row ? across : 0;
      r.scale.x = Math.max(0.001, r.userData.w * x);
      r.visible = x > 0.01;
    });
    const l = page.lines[row];
    const tx = page.position.x + l.position.x + read[row].userData.w * across;
    const ty = page.position.y + l.position.y;
    const rest = ease(seg(p, 0.9, 1));
    put(lens, mix(tx, 0.08, rest), mix(ty, -0.1, rest), page.top + 0.04);
  });
}

export function cleanScans(k: Kit) {
  const M = new Mark(k);
  const page = M.page(0.42, 0.54, { lines: 6, first: "enamel" });
  M.face.add(page);
  // specks of dust and toner
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const specks = Array.from({ length: 16 }, () => {
    const s = M.ball(0.005 + rnd() * 0.007, "ink");
    put(s, (rnd() - 0.5) * 0.36, (rnd() - 0.5) * 0.46, page.top - 0.004);
    page.add(s);
    return s;
  });
  // a glass set square: the page is squared against it
  const sq = new THREE.Shape();
  sq.moveTo(0, 0); sq.lineTo(0.34, 0); sq.lineTo(0, 0.34); sq.closePath();
  const hole = new THREE.Path();
  hole.moveTo(0.06, 0.06); hole.lineTo(0.2, 0.06); hole.lineTo(0.06, 0.2); hole.closePath();
  sq.holes.push(hole);
  const square = M.slab(sq, 0.016, "brushed", 0.004);
  const edge = M.tube([[0.01, 0.012], [0.3, 0.012]], 0.003, "ink", { smooth: false, caps: false, z: 0.017 });
  const set = G();
  set.add(square, edge);
  for (let i = 1; i < 9; i++) set.add(put(M.bar(0.003, i % 2 ? 0.02 : 0.035, 0.002, "ink", 0.001), i * 0.036, (i % 2 ? 0.02 : 0.035) / 2 + 0.004, 0.016));
  put(set, -0.25, -0.31, 0);
  M.face.add(set);
  return M.done((p) => {
    const s = easeInOut(seg(p, 0.1, 0.65));
    put(page, mix(0.03, 0.02, s), mix(0.02, 0.02, s), 0, mix(-0.2, 0, s));
    specks.forEach((sp, i) => alpha(sp, 1 - seg(p, 0.55 + (i % 6) * 0.06, 0.62 + (i % 6) * 0.06)));
  });
}

export { rr, circle };

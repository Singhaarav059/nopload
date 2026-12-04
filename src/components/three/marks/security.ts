// Security: signed, locked, unlocked, blacked out, compared, cleaned of what
// hides in a file, and checked.
import * as THREE from "three";
import type { Kit } from "../kit";
import { Mark, put, ease, easeInOut, seg, mix, bump, alpha, poly, rr, TAU, type XY } from "./mark";

const G = () => new THREE.Group();

export function sign(k: Kit) {
  const M = new Mark(k);
  const page = M.page(0.5, 0.62, { lines: 4, margin: 0.1 });
  M.face.add(page);
  page.add(put(M.bar(0.32, 0.012, 0.006, "print"), -0.02, -0.19, page.top));
  const pts: XY[] = [[-0.17, -0.13], [-0.13, -0.03], [-0.115, -0.15], [-0.075, -0.07], [-0.05, -0.155], [-0.005, -0.05], [0.015, -0.14], [0.055, -0.085], [0.09, -0.125], [0.15, -0.09]];
  const ink = M.tube(pts, 0.0085, "ink", { segs: 240, z: page.top + 0.0085 });
  page.add(ink);
  // a fountain pen held at a slant, its nib on the stroke
  const pen = G(), tilt = G();
  tilt.add(M.tube([[0.075, 0], [0.42, 0]], 0.024, "ink", { smooth: false, z: 0 }));
  tilt.add(M.tube([[0.06, 0], [0.09, 0]], 0.0262, "steel", { smooth: false, z: 0, caps: false }));
  tilt.add(M.tube([[0.3, 0], [0.31, 0]], 0.0262, "steel", { smooth: false, z: 0, caps: false }));
  const nib = M.slab(poly([[0, 0], [0.07, 0.02], [0.07, -0.02]], [0.002, 0.004, 0.004]), 0.006, "steel", 0.002);
  nib.position.z = -0.003;
  tilt.add(nib);
  tilt.rotation.y = -0.6;
  pen.add(tilt);
  pen.rotation.z = 0.7;
  page.add(pen);
  return M.done((p) => {
    const f = ease(seg(p, 0.05, 0.9));
    M.draw(ink, f);
    const tip = ink.curve.getPointAt(Math.max(0.001, f));
    pen.position.set(tip.x, tip.y, tip.z + 0.01 * bump(p, 0.9, 1));
  });
}

/** a padlock lying on the face; its shackle is a child to move */
function padlock(M: Mark) {
  const lock = G();
  lock.add(M.bar(0.27, 0.21, 0.075, "brushed", 0.045));
  lock.add(put(M.disc(0.026, 0.006, "ink"), 0, 0.012, 0.075));
  lock.add(put(M.bar(0.016, 0.055, 0.006, "ink", 0.008), 0, -0.022, 0.075));
  const hinge = G();
  const shackle = M.tube([[-0.075, -0.06], [-0.075, 0.06], [-0.06, 0.11], [0, 0.135], [0.06, 0.11], [0.075, 0.06], [0.075, -0.06]], 0.019, "steel", { segs: 80, z: 0.038 });
  // it turns about its left leg
  shackle.position.x = 0.075;
  hinge.position.x = -0.075;
  hinge.add(shackle);
  lock.add(hinge);
  return { lock, hinge };
}

export function protect(k: Kit) {
  const M = new Mark(k);
  const page = M.page(0.44, 0.56, { lines: 5 });
  put(page, -0.07, 0.06, 0);
  const { lock, hinge } = padlock(M);
  M.face.add(page, lock);
  return M.done((p) => {
    const land = ease(seg(p, 0, 0.45));
    put(lock, 0.13, -0.14, mix(0.28, page.top + 0.004, land), mix(0.25, 0, land));
    alpha(lock, seg(p, 0, 0.08));
    // the shackle drops shut
    hinge.position.y = 0.06 + mix(0.07, 0, ease(seg(p, 0.55, 0.8)));
  });
}

export function unlock(k: Kit) {
  const M = new Mark(k);
  const page = M.page(0.44, 0.56, { lines: 5 });
  put(page, -0.07, 0.06, 0);
  const { lock, hinge } = padlock(M);
  put(lock, 0.13, -0.14, page.top + 0.004);
  // a key slides in from the side
  const key = G();
  key.add(M.ring(0.045, 0.014, "brushed"));
  key.add(M.tube([[0.055, 0], [0.2, 0]], 0.011, "brushed", { smooth: false }));
  key.add(put(M.bar(0.02, 0.035, 0.02, "brushed", 0.004), 0.17, -0.02, 0.002));
  key.add(put(M.bar(0.02, 0.025, 0.02, "brushed", 0.004), 0.135, -0.017, 0.002));
  M.face.add(page, lock, key);
  return M.done((p) => {
    const k1 = ease(seg(p, 0.05, 0.4));
    put(key, mix(-0.55, -0.24, k1) + 0.13, -0.13, page.top + 0.08, 0);
    alpha(key, seg(p, 0.05, 0.12));
    // it opens: up, then swung out
    const up = ease(seg(p, 0.45, 0.65)), swing = easeInOut(seg(p, 0.6, 0.9));
    hinge.position.y = 0.06 + 0.07 * up;
    hinge.rotation.y = -1.05 * swing;
  });
}

export function redact(k: Kit) {
  const M = new Mark(k);
  const page = M.page(0.48, 0.62, { lines: 8, gap: 0.056 });
  M.face.add(page);
  const hide = [1, 2, 5].map((i) => {
    const l = page.lines[i];
    const w = new THREE.Box3().setFromObject(l).getSize(new THREE.Vector3()).x;
    const b = M.bar(w + 0.03, 0.044, 0.012, "ink", 0.006);
    b.geometry.translate((w + 0.03) / 2, 0, 0);
    put(b, l.position.x - 0.015, l.position.y, page.top);
    page.add(b);
    return b;
  });
  // a marker sweeps each bar across
  const marker = G();
  marker.add(M.tube([[0, 0], [0.3, 0.06]], 0.03, "ink", { smooth: false }));
  marker.add(M.tube([[0.2, 0.04], [0.26, 0.052]], 0.032, "steel", { smooth: false, caps: false }));
  M.face.add(marker);
  return M.done((p) => {
    let at: XY = [0.3, -0.25];
    hide.forEach((b, i) => {
      const f = easeInOut(seg(p, 0.08 + i * 0.28, 0.32 + i * 0.28));
      b.scale.x = Math.max(0.001, f);
      b.visible = f > 0.01;
      if (f > 0 && f < 1) at = [b.position.x + (new THREE.Box3().setFromObject(b).getSize(new THREE.Vector3()).x), b.position.y];
    });
    const rest = seg(p, 0.92, 1);
    put(marker, mix(at[0], 0.18, rest), mix(at[1], -0.3, rest), page.top + 0.015 + 0.03 * rest, 0.5);
  });
}

export function compare(k: Kit) {
  const M = new Mark(k);
  const diffOld = M.k.own(new THREE.MeshPhysicalMaterial({ color: 0xe8492b, roughness: 0.3, clearcoat: 0.8 }));
  const diffNew = M.k.own(new THREE.MeshPhysicalMaterial({ color: 0x18a565, roughness: 0.3, clearcoat: 0.8 }));
  const make = (x: number, m: THREE.Material, rz: number) => {
    const pg = M.page(0.33, 0.48, { lines: 6, fold: 0.08, gap: 0.06 });
    put(pg, x, 0.02, 0, rz);
    const l = pg.lines[3];
    const w = new THREE.Box3().setFromObject(l).getSize(new THREE.Vector3()).x;
    const hl = M.bar(w + 0.02, 0.04, 0.01, m, 0.008);
    hl.geometry.translate((w + 0.02) / 2, 0, 0);
    put(hl, l.position.x - 0.01, l.position.y, pg.top);
    pg.add(hl);
    return { pg, hl };
  };
  const A = make(-0.18, diffOld, 0.03), B = make(0.18, diffNew, -0.03);
  // a steel rule passes down both
  const rule = M.bar(0.82, 0.03, 0.02, "brushed", 0.012);
  M.face.add(A.pg, B.pg, rule);
  return M.done((p) => {
    const y = mix(0.3, -0.33, easeInOut(seg(p, 0.05, 0.85)));
    put(rule, 0, y, A.pg.top + 0.012);
    const lit = y < A.hl.position.y + 0.02 ? 1 : 0;
    for (const s of [A, B]) {
      s.hl.scale.x = Math.max(0.001, ease(seg(p, 0.4, 0.55)) * lit + (1 - lit) * 0.001);
      s.hl.visible = lit > 0;
    }
  });
}

export function sanitize(k: Kit) {
  const M = new Mark(k);
  const page = M.page(0.44, 0.56, { lines: 6 });
  put(page, -0.06, 0.05, 0);
  // what hides in a file: tags, scripts, comments, coordinates
  let seed = 11;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const bits = Array.from({ length: 12 }, (_, i) => {
    const b = i % 3 === 0 ? M.disc(0.02, 0.012, "deep") : i % 3 === 1 ? M.bar(0.05, 0.022, 0.012, "ink", 0.008) : M.slab(poly([[0, 0.022], [0.022, -0.016], [-0.022, -0.016]], 0.004), 0.012, "enamel", 0.003);
    const g = G();
    g.add(b);
    const x = (rnd() - 0.5) * 0.36, y = (rnd() - 0.5) * 0.46;
    g.userData.z0 = rnd() * 0.05;
    put(g, x, y, page.top + 0.004 + g.userData.z0, rnd() * TAU);
    page.add(g);
    return g;
  });
  // a shield with a check
  const shield = G();
  const sh = poly([[-0.13, 0.15], [0.13, 0.15], [0.13, 0.0], [0.0, -0.17], [-0.13, 0.0]], [0.03, 0.03, 0.06, 0.03, 0.06]);
  shield.add(M.slab(sh, 0.05, "porcelain", 0.014));
  const tick = M.tube([[-0.05, 0.0], [-0.012, -0.04], [0.06, 0.06]], 0.016, "deep", { smooth: false, segs: 60, z: 0.066 });
  shield.add(tick);
  M.face.add(page, shield);
  return M.done((p) => {
    bits.forEach((b, i) => {
      const s = ease(seg(p, 0.05 + (i % 6) * 0.06, 0.3 + (i % 6) * 0.06));
      b.position.z = page.top + 0.004 + b.userData.z0 + 0.3 * s;
      alpha(b, 1 - s);
    });
    const d = ease(seg(p, 0.5, 0.75));
    put(shield, 0.17, -0.15, page.top + 0.004 + 0.25 * (1 - d));
    alpha(shield, seg(p, 0.5, 0.56));
    M.draw(tick, ease(seg(p, 0.75, 0.95)));
  });
}

export function verify(k: Kit) {
  const M = new Mark(k);
  const page = M.page(0.44, 0.56, { lines: 6 });
  put(page, -0.06, 0.06, 0);
  // a rosette seal: a scalloped steel disc on two ribbons
  const seal = G();
  const pts: XY[] = [];
  const n = 24;
  for (let i = 0; i < n * 2; i++) {
    const a = (i / (n * 2)) * TAU;
    const r = i % 2 ? 0.118 : 0.132;
    pts.push([Math.cos(a) * r, Math.sin(a) * r]);
  }
  const rib = (sx: number) => M.slab(poly([[sx * 0.02, 0], [sx * 0.08, 0.0], [sx * 0.1, -0.2], [sx * 0.07, -0.17], [sx * 0.04, -0.21]], 0.004), 0.012, "tint", 0.004);
  seal.add(put(rib(-1), -0.02, -0.04, 0), put(rib(1), 0.02, -0.04, 0));
  seal.add(put(M.slab(poly(pts, 0.006), 0.035, "brushed", 0.008), 0, 0, 0.012));
  seal.add(put(M.disc(0.09, 0.01, "steel"), 0, 0, 0.047));
  const tick = M.tube([[-0.04, 0.0], [-0.01, -0.035], [0.05, 0.045]], 0.013, "ink", { smooth: false, segs: 60, z: 0.07 });
  seal.add(tick);
  M.face.add(page, seal);
  return M.done((p) => {
    const d = ease(seg(p, 0.05, 0.5));
    put(seal, 0.16, -0.1, page.top + 0.004 + 0.3 * (1 - d), mix(1.4, 0, d));
    alpha(seal, seg(p, 0.05, 0.12));
    M.draw(tick, ease(seg(p, 0.55, 0.85)));
  });
}

export { rr };

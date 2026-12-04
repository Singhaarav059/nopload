// Organize: pages joined, cut, pulled out, taken away, reordered, gathered,
// folded, cleared, interleaved and scanned.
import * as THREE from "three";
import type { Kit } from "../kit";
import { Mark, put, ease, easeInOut, seg, mix, bump, alpha, poly, rr, type XY } from "./mark";

const G = () => new THREE.Group();

export function merge(k: Kit) {
  const M = new Mark(k);
  const a = M.page(0.42, 0.54, { lines: 5 });
  const b = M.page(0.42, 0.54, { lines: 5, first: "enamel" });
  // a binder clip: black jaw, steel wire handles
  const clip = G();
  clip.add(M.bar(0.17, 0.06, 0.035, "ink", 0.014));
  clip.add(M.tube([[-0.055, 0.02], [-0.055, 0.1], [0.055, 0.1], [0.055, 0.02]], 0.007, "steel", { smooth: false, z: 0.04 }));
  M.face.add(a, b, clip);
  return M.done((p) => {
    const s = ease(seg(p, 0, 0.6));
    put(a, mix(-0.24, -0.05, s), mix(0.05, 0.035, s), 0, mix(-0.16, -0.06, s));
    put(b, mix(0.24, 0.05, s), mix(-0.05, -0.035, s), mix(0, a.top + 0.002, ease(seg(p, 0.35, 0.6))), mix(0.14, 0.03, s));
    put(clip, 0.045, 0.235, mix(0.3, 2 * a.top + 0.004, ease(seg(p, 0.62, 0.86))), 0.03);
    alpha(clip, seg(p, 0.6, 0.66));
  });
}

export function split(k: Kit) {
  const M = new Mark(k);
  const w = 0.46, h = 0.6;
  const top = G(), bot = G();
  top.add(M.slab(poly([[-w / 2, 0], [w / 2, 0], [w / 2, h / 2 - 0.12], [w / 2 - 0.12, h / 2], [-w / 2, h / 2]], [0.004, 0.004, 0.006, 0.006, 0.018]), 0.032, "porcelain", 0.008));
  top.add(put(M.slab(poly([[w / 2 - 0.12, h / 2], [w / 2 - 0.12, h / 2 - 0.12], [w / 2, h / 2 - 0.12]], 0.006), 0.012, "fold", 0.004), 0, 0, 0.032));
  bot.add(M.slab(poly([[-w / 2, -h / 2], [w / 2, -h / 2], [w / 2, 0], [-w / 2, 0]], [0.018, 0.018, 0.004, 0.004]), 0.032, "porcelain", 0.008));
  [0.2, 0.13, 0.06].forEach((y, i) => top.add(put(M.bar(i === 0 ? 0.2 : 0.32, 0.022, 0.008, i === 0 ? "enamel" : "print"), -0.07 - (i === 0 ? 0.06 : 0), y, 0.032)));
  [-0.06, -0.13, -0.2].forEach((y, i) => bot.add(put(M.bar(i === 2 ? 0.2 : 0.32, 0.022, 0.008, "print"), i === 2 ? -0.06 : 0, y, 0.032)));
  // the cut: dashes across, and a craft knife riding it
  const dashes: THREE.Mesh[] = [];
  for (let x = -0.3; x <= 0.3; x += 0.06) {
    const d = put(M.bar(0.032, 0.01, 0.004, "ink"), x, 0, 0.034);
    dashes.push(d);
  }
  const knife = G();
  knife.add(put(M.bar(0.26, 0.046, 0.03, "ink", 0.02), 0.17, 0, 0));
  knife.add(put(M.bar(0.04, 0.05, 0.034, "brushed", 0.008), 0.03, 0, 0));
  knife.add(M.slab(poly([[-0.1, 0], [0.01, 0.022], [0.01, -0.016]], [0.002, 0.006, 0.006]), 0.008, "steel", 0.002));
  knife.rotation.z = 0.35;
  M.face.add(top, bot, ...dashes, knife);
  return M.done((p) => {
    const c = easeInOut(seg(p, 0.05, 0.55));
    const x = mix(-0.32, 0.28, c);
    put(knife, x + 0.1, 0.035, 0.034 + 0.03 * bump(p, 0.55, 0.75), 0.35);
    dashes.forEach((d) => alpha(d, d.position.x < x ? 1 : 0));
    const o = ease(seg(p, 0.55, 0.85));
    put(top, 0, mix(0, 0.035, o), 0, mix(0, 0.05, o));
    put(bot, 0, mix(0, -0.035, o), 0, mix(0, -0.04, o));
  });
}

export function extract(k: Kit) {
  const M = new Mark(k);
  const pages = [0, 1, 2].map((i) => M.page(0.36, 0.46, { lines: i === 2 ? 4 : 0, fold: 0.09 }));
  const out = M.page(0.36, 0.46, { lines: 5, m: "tint", first: "enamel" });
  pages.forEach((pg, i) => put(pg, -0.13 + i * 0.028, -0.08 + i * 0.028, i * 0.034));
  M.face.add(...pages, out);
  const arrow = M.arrow([0.06, 0.02], [0.2, 0.16], 0.012, "steel");
  M.face.add(arrow);
  return M.done((p) => {
    const s = ease(seg(p, 0.1, 0.75));
    put(out, mix(-0.07, 0.15, s), mix(-0.02, 0.12, s), 0.104 + 0.12 * Math.sin(Math.PI * s), mix(0, 0.1, s));
    put(arrow, mix(-0.06, 0, s), mix(-0.06, 0, s), 0.004 + 0.1 * (1 - s));
    alpha(arrow, seg(p, 0.45, 0.6));
  });
}

export function remove(k: Kit) {
  const M = new Mark(k);
  const pw = 0.22, ph = 0.3;
  const L = M.page(pw, ph, { lines: 3, fold: 0.06, gap: 0.05, margin: 0.08 });
  const R = M.page(pw, ph, { lines: 3, fold: 0.06, gap: 0.05, margin: 0.08 });
  const gone = M.page(pw, ph, { lines: 3, fold: 0.06, gap: 0.05, margin: 0.08, first: "enamel" });
  // where it was: a dashed outline, and a minus badge
  const ghost = G();
  const dash = (a: XY, b: XY) => {
    const n = Math.round(Math.hypot(b[0] - a[0], b[1] - a[1]) / 0.05);
    for (let i = 0; i < n; i++) {
      const t0 = (i + 0.2) / n, t1 = (i + 0.75) / n;
      ghost.add(M.tube([[mix(a[0], b[0], t0), mix(a[1], b[1], t0)], [mix(a[0], b[0], t1), mix(a[1], b[1], t1)]], 0.005, "porcelain", { smooth: false }));
    }
  };
  const gw = pw / 2, gh = ph / 2;
  dash([-gw, -gh], [gw, -gh]); dash([gw, -gh], [gw, gh]); dash([gw, gh], [-gw, gh]); dash([-gw, gh], [-gw, -gh]);
  const badge = G();
  badge.add(M.disc(0.06, 0.03, "ink"));
  badge.add(put(M.bar(0.06, 0.016, 0.006, "porcelain"), 0, 0, 0.03));
  M.face.add(L, R, gone, ghost, badge);
  put(L, -0.27, 0, 0, 0.04);
  put(R, 0.27, 0, 0, -0.04);
  return M.done((p) => {
    const up = ease(seg(p, 0.1, 0.65));
    put(gone, mix(0, 0.12, up), mix(0, 0.3, up), mix(0, 0.22, up), mix(0, 0.5, up));
    alpha(gone, 1 - seg(p, 0.4, 0.65));
    alpha(ghost, seg(p, 0.5, 0.7));
    const b = ease(seg(p, 0.65, 0.9));
    put(badge, 0, -0.02, 0.006 + 0.06 * (1 - b));
    badge.scale.setScalar(Math.max(0.001, b * (1 + 0.15 * Math.sin(Math.PI * b))));
  });
}

export function organize(k: Kit) {
  const M = new Mark(k);
  const slots: XY[] = [[-0.13, 0.16], [0.13, 0.16], [-0.13, -0.16], [0.13, -0.16]];
  const thumbs = [1, 2, 3, 4].map((n, i) => {
    const t = M.page(0.21, 0.27, { lines: 2, fold: 0.055, gap: 0.045, margin: 0.07, first: i === 1 ? "enamel" : undefined });
    t.add(put(M.label(String(n), 0.07, 0.07, "#17191e", 800), 0, -0.075, t.top + 0.001));
    return t;
  });
  M.face.add(...thumbs);
  return M.done((p) => {
    // 2 and 3 start swapped and trade places in an arc over the others
    const s = easeInOut(seg(p, 0.15, 0.8));
    thumbs.forEach((t, i) => {
      if (i === 1 || i === 2) {
        const from = slots[i === 1 ? 2 : 1], to = slots[i];
        const side = i === 1 ? 1 : -1;
        const arc = Math.sin(Math.PI * s);
        put(t, mix(from[0], to[0], s) + side * 0.1 * arc, mix(from[1], to[1], s), 0.006 + 0.16 * arc, side * 0.25 * arc);
      } else put(t, slots[i][0], slots[i][1], 0);
    });
  });
}

export function nUp(k: Kit) {
  const M = new Mark(k);
  const sheet = M.page(0.52, 0.64, { fold: 0.1 });
  M.face.add(sheet);
  const cells: XY[] = [[-0.12, 0.11], [0.11, 0.11], [-0.12, -0.17], [0.11, -0.17]];
  const minis = cells.map((c, i) => {
    const m = M.page(0.19, 0.24, { lines: 3, fold: 0, gap: 0.04, margin: 0.06, first: i === 0 ? "enamel" : undefined, d: 0.014 });
    sheet.add(m);
    return m;
  });
  return M.done((p) => {
    minis.forEach((m, i) => {
      const s = ease(seg(p, 0.1 + i * 0.12, 0.5 + i * 0.12));
      const [x, y] = cells[i];
      put(m, mix(x * 2.6, x, s), mix(y * 2.2, y, s), sheet.top + mix(0.25, 0, s), mix(i % 2 ? 0.4 : -0.4, 0, s));
      m.scale.setScalar(mix(1.3, 1, s));
      alpha(m, seg(p, 0.1 + i * 0.12, 0.2 + i * 0.12));
    });
  });
}

export function booklet(k: Kit) {
  const M = new Mark(k);
  const leaf = (side: number) => {
    const hinge = G();
    const pg = M.page(0.3, 0.5, { lines: 5, fold: 0, gap: 0.06, first: side < 0 ? "enamel" : undefined });
    pg.position.x = side * 0.152;
    hinge.add(pg);
    return hinge;
  };
  const L = leaf(-1), R = leaf(1);
  // the spine: two staples
  const staples = G();
  for (const y of [0.13, -0.13]) staples.add(put(M.bar(0.014, 0.07, 0.01, "steel", 0.006), 0, y, 0.03));
  M.face.add(L, R, staples);
  return M.done((p) => {
    // a flat sheet folds up into an open booklet
    const f = easeInOut(seg(p, 0.1, 0.8));
    L.rotation.y = mix(0, 0.42, f);
    R.rotation.y = -mix(0, 0.42, f);
    alpha(staples, seg(p, 0.75, 0.9));
    staples.position.z = 0.04 * (1 - ease(seg(p, 0.75, 0.95)));
  });
}

export function removeBlank(k: Kit) {
  const M = new Mark(k);
  const back = M.page(0.38, 0.5, { lines: 5 });
  const front = M.page(0.38, 0.5, { lines: 5, first: "enamel" });
  const blank = M.page(0.38, 0.5, { lines: 0 });
  put(back, -0.1, 0.02, 0, 0.08);
  put(front, 0.02, -0.05, back.top + 0.002, -0.04);
  M.face.add(back, front, blank);
  return M.done((p) => {
    // the empty page lifts off the pile and clears to nothing but its outline in glass
    const s = ease(seg(p, 0.1, 0.7));
    put(blank, mix(-0.04, 0.13, s), mix(-0.01, 0.02, s), mix(2 * back.top + 0.006, 0.1, s), mix(0.02, -0.16, s));
    alpha(blank, mix(1, 0.32, seg(p, 0.45, 0.7)));
  });
}

export function mix2(k: Kit) {
  const M = new Mark(k);
  const pages = [0, 1, 2, 3].map((i) => M.page(0.34, 0.44, { lines: 4, fold: 0.08, m: i % 2 ? "tint" : "porcelain", first: i % 2 ? "enamel" : undefined }));
  M.face.add(...pages);
  return M.done((p) => {
    // two piles, white and tinted, deal into one alternating fan
    pages.forEach((pg, i) => {
      const s = easeInOut(seg(p, 0.08 + i * 0.16, 0.42 + i * 0.16));
      const from: XY = i % 2 ? [0.24, -0.1 + i * 0.01] : [-0.24, 0.12 - i * 0.01];
      const to: XY = [-0.1 + i * 0.065, 0.1 - i * 0.065];
      put(pg, mix(from[0], to[0], s), mix(from[1], to[1], s), mix(i * 0.018, i * 0.036, s) + 0.12 * Math.sin(Math.PI * s), mix(i % 2 ? 0.12 : -0.12, -0.05 + i * 0.03, s));
    });
  });
}

export function scan(k: Kit) {
  const M = new Mark(k);
  const page = M.page(0.42, 0.54, { lines: 6, first: "enamel" });
  const corners = [[-1, 1], [1, 1], [1, -1], [-1, -1]].map(([sx, sy]) => {
    const c = M.tube([[sx * 0.27, sy * 0.21], [sx * 0.27, sy * 0.33], [sx * 0.15, sy * 0.33]], 0.016, "steel", { smooth: false });
    return Object.assign(c, { sx, sy });
  });
  // the scan head: a steel bar with a lit line under it
  const head = G();
  head.add(M.bar(0.56, 0.05, 0.03, "brushed", 0.016));
  head.add(put(M.bar(0.5, 0.012, 0.004, "glass", 0.006), 0, -0.032, -0.01));
  const lamp = put(M.bar(0.5, 0.01, 0.003, M.k.own(new THREE.MeshBasicMaterial({ color: M.accent.clone().lerp(new THREE.Color(0xffffff), 0.55) })), 0.005), 0, -0.034, 0);
  lamp.userData.noShadow = true;
  head.add(lamp);
  M.face.add(page, ...corners, head);
  return M.done((p) => {
    const c = ease(seg(p, 0, 0.25));
    for (const cr of corners) put(cr, cr.sx * 0.08 * (1 - c), cr.sy * 0.08 * (1 - c), 0);
    const y = mix(0.3, -0.3, easeInOut(seg(p, 0.2, 0.95)));
    put(head, 0, y, page.top + 0.02);
    page.lines.forEach((l) => alpha(l, l.position.y > y ? 1 : 0.0));
  }, { rest: 1 });
}

export { rr };

// Edit: objects that write on, turn, trim, stamp and fill in the page.
import * as THREE from "three";
import { at, bump, ease, easeIn, easeInOut, fade, group, mix, seg, type Kit, type Model } from "../kit";

/** Edit: a typewriter. The carriage moves along and new words appear on the page in it. */
export function edit(k: Kit): Model {
  const root = new THREE.Group();
  root.add(at(k.box(1.3, 0.28, 0.9, 0.12, "accent"), 0, 0, 0));
  root.add(at(k.box(1.2, 0.08, 0.5, 0.04, "graphite"), 0, 0.12, 0.28, -0.25));
  for (let r = 0; r < 3; r++) for (let c = 0; c < 10; c++) root.add(at(k.cyl(0.035, 0.035, 0.04, "black"), -0.45 + c * 0.1 + r * 0.03, 0.22 + r * 0.04, 0.5 - r * 0.1));
  const carriage = new THREE.Group();
  carriage.add(at(k.rod(0.08, 1.5, "rubber"), 0, 0, 0), at(k.rod(0.02, 1.7, "chrome"), 0, 0, 0), at(k.cyl(0.06, 0.06, 0.03, "chrome"), 0.86, 0, 0, 0, 0, Math.PI / 2));
  const paper = at(k.page(0.6, 0.7, "letter"), 0, 0.02, -0.04);
  paper.rotation.x = -0.25;
  carriage.add(paper);
  const words = Array.from({ length: 5 }, (_, i) => { const w = at(k.box(0.06 + (i % 3) * 0.03, 0.012, 0.002, 0.001, "graphite"), -0.2 + i * 0.1, 0.12, 0.004); paper.add(w); return w; });
  root.add(at(carriage, 0, 0.38, -0.2));
  return {
    root,
    update(p) {
      const s = seg(p, 0.05, 0.9);
      carriage.position.x = mix(0.25, -0.25, s);
      words.forEach((w, i) => (w.visible = s > (i + 1) / 6));
    },
    view: { yaw: -0.35, pitch: 0.42 },
  };
}

/** Rotate: a turntable carries the page round a quarter turn. */
export function rotate(k: Kit): Model {
  const root = new THREE.Group();
  root.add(at(k.box(1.3, 0.12, 1.3, 0.1, "graphite"), 0, 0, 0));
  const platter = at(new THREE.Group(), 0, 0.12, 0);
  platter.add(k.cyl(0.58, 0.58, 0.04, "metal"), at(k.cyl(0.56, 0.56, 0.006, "rubber"), 0, 0.04, 0));
  const page = at(group(k.sheet(0.5, 0.7, "letter")), 0, 0.047, 0);
  platter.add(page);
  root.add(platter, at(k.cyl(0.05, 0.05, 0.06, "accent"), 0.52, 0.12, 0.52), at(k.box(0.04, 0.04, 0.5, 0.02, "chrome"), 0.52, 0.18, 0.3, 0, 0.6));
  const arrow = at(k.torus(0.66, 0.012, "ledAccent", Math.PI / 2), 0, 0.17, 0, Math.PI / 2);
  arrow.userData.noShadow = true;
  root.add(arrow);
  return {
    root,
    update(p) {
      platter.rotation.y = -easeInOut(seg(p, 0.1, 0.85)) * Math.PI / 2;
      arrow.rotation.z = -platter.rotation.y;
    },
    view: { yaw: -0.4, pitch: 0.7 },
  };
}

/** Watermark: a rubber stamp comes down on the page and leaves its mark across it. */
export function watermark(k: Kit): Model {
  const root = new THREE.Group();
  root.add(at(k.box(1.2, 0.04, 1.2, 0.02, "graphite"), 0, 0, 0), at(group(k.sheet(0.6, 0.85, "letter")), 0, 0.04, 0));
  const mark = at(k.box(0.44, 0.002, 0.16, 0.001, k.own(new THREE.MeshBasicMaterial({ color: k.accent, transparent: true, opacity: 0.5 }))), 0, 0.045, 0, 0, 0.5);
  root.add(mark);
  const stamp = new THREE.Group();
  stamp.add(at(k.box(0.5, 0.06, 0.22, 0.02, "rubber"), 0, 0, 0), at(k.box(0.52, 0.08, 0.24, 0.03, "accent"), 0, 0.06, 0), at(k.cyl(0.05, 0.07, 0.25, "wood"), 0, 0.14, 0), at(k.sphere(0.11, "graphite"), 0, 0.42, 0));
  stamp.rotation.y = 0.5;
  root.add(stamp);
  return {
    root,
    update(p) {
      const down = easeIn(seg(p, 0.15, 0.45));
      const up = ease(seg(p, 0.55, 0.85));
      stamp.position.set(0, 0.045 + (1 - down) * 0.6 + up * 0.7, 0);
      stamp.position.x = up * 0.55;
      mark.visible = p > 0.45;
      (mark.material as THREE.MeshBasicMaterial).opacity = 0.45 * seg(p, 0.45, 0.6);
    },
    view: { yaw: -0.5, pitch: 0.55 },
  };
}

/** Page numbers: a numbering stamp works down the stack, a new number on each page's corner. */
export function pageNumbers(k: Kit): Model {
  const root = new THREE.Group();
  root.add(at(k.box(1.4, 0.04, 1.0, 0.02, "graphite"), 0, 0, 0));
  const pages = Array.from({ length: 4 }, (_, i) => { const g = at(group(k.sheet(0.4, 0.56, "letter")), -0.5 + i * 0.33, 0.04 + i * 0.002, 0); g.add(at(k.box(0.05, 0.002, 0.03, 0.001, "accent"), 0.14, 0.003, 0.24)); root.add(g); return g; });
  const stamp = new THREE.Group();
  stamp.add(at(k.box(0.16, 0.24, 0.14, 0.03, "graphite"), 0, 0.04, 0), at(k.box(0.13, 0.04, 0.11, 0.01, "accent"), 0, 0, 0), at(k.cyl(0.03, 0.03, 0.2, "chrome"), 0, 0.28, 0));
  root.add(stamp);
  return {
    root,
    update(p) {
      const i = Math.min(3, Math.floor(p * 4));
      const local = p * 4 - i;
      const down = bump(local, 0.2, 0.8);
      stamp.position.set(-0.5 + i * 0.33 + 0.14, 0.04 + (1 - down) * 0.3, 0.24);
      pages.forEach((g, j) => (g.children[1].visible = j < i || (j === i && local > 0.5)));
    },
    view: { yaw: -0.4, pitch: 0.6 },
  };
}

/** Crop: a rotary trimmer runs along the margins and the cut strips fall away. */
export function crop(k: Kit): Model {
  const root = new THREE.Group();
  root.add(at(k.box(1.4, 0.05, 1.3, 0.02, "rubber"), 0, 0, 0));
  const inner = at(group(k.sheet(0.5, 0.72, "photo")), 0, 0.052, 0);
  root.add(inner);
  const strips = [[0, -0.42, 0.6, 0.1], [0, 0.42, 0.6, 0.1], [-0.3, 0, 0.1, 0.94], [0.3, 0, 0.1, 0.94]].map(([x, z, w, d]) => { const s = at(k.box(w, 0.002, d, 0.001, "paper"), x, 0.052, z); root.add(s); return s; });
  const rail = at(k.box(1.3, 0.04, 0.06, 0.02, "metal"), 0, 0.05, -0.37);
  const wheel = at(k.cyl(0.08, 0.08, 0.04, "accent"), 0, 0.08, -0.37, Math.PI / 2);
  root.add(rail, wheel);
  return {
    root,
    update(p) {
      const run = easeInOut(seg(p, 0.05, 0.55));
      wheel.position.x = mix(-0.55, 0.55, run);
      const fall = ease(seg(p, 0.55, 0.95));
      strips.forEach((s, i) => { s.position.y = 0.052 + bump(fall, 0, 1) * 0.12; s.position.x = [0, 0, -0.3, 0.3][i] + [0, 0, -1, 1][i] * fall * 0.35; s.position.z = [-0.42, 0.42, 0, 0][i] + [-1, 1, 0, 0][i] * fall * 0.3; fade(s, 1 - seg(fall, 0.6, 1)); });
    },
    view: { yaw: -0.45, pitch: 0.7 },
  };
}

/** Fill in forms: a clipboard with the form; a pen ticks the boxes and fills the lines. */
export function forms(k: Kit): Model {
  const root = new THREE.Group();
  root.add(at(k.box(0.75, 0.03, 1.0, 0.03, "wood"), 0, 0, 0));
  root.add(at(k.box(0.3, 0.06, 0.1, 0.02, "chrome"), 0, 0.03, -0.46));
  const page = at(group(k.sheet(0.62, 0.86, "form")), 0, 0.032, 0.03);
  root.add(page);
  const fills = Array.from({ length: 5 }, (_, i) => { const f = at(k.box(0.3, 0.002, 0.02, 0.001, "accent"), -0.08, 0.036, -0.27 + i * 0.106); root.add(f); return f; });
  const pen = new THREE.Group();
  pen.add(at(k.cyl(0.018, 0.018, 0.5, "graphite"), 0, 0, 0), at(k.cyl(0.0, 0.018, 0.05, "chrome"), 0, -0.05, 0), at(k.cyl(0.02, 0.02, 0.12, "accent"), 0, 0.38, 0));
  pen.rotation.set(0.5, 0, -0.4);
  root.add(pen);
  return {
    root,
    update(p) {
      const n = p * 5;
      const i = Math.min(4, Math.floor(n));
      const local = n - i;
      fills.forEach((f, j) => { f.scale.x = j < i ? 1 : j === i ? Math.max(0.01, local) : 0.01; f.visible = j <= i; });
      pen.position.set(-0.23 + local * 0.3, 0.09, -0.27 + i * 0.106);
    },
    view: { yaw: -0.3, pitch: 0.75 },
  };
}

/** Resize pages: the page passes between two rollers and comes out to the new paper size. */
export function resize(k: Kit): Model {
  const root = new THREE.Group();
  root.add(at(k.box(1.9, 0.08, 1.0, 0.03, "body"), 0, 0, 0));
  for (const y of [0.16, 0.34]) root.add(at(k.rod(0.08, 0.9, y > 0.2 ? "accent" : "metal"), 0, y, 0, 0, Math.PI / 2));
  for (const z of [-0.47, 0.47]) root.add(at(k.box(0.3, 0.44, 0.04, 0.02, "graphite"), 0, 0.08, z));
  const big = group(k.sheet(0.7, 0.95, "letter"));
  const small = group(k.sheet(0.5, 0.7, "letter"));
  root.add(big, small);
  return {
    root,
    update(p) {
      const x = mix(-0.75, 0.75, easeInOut(seg(p, 0.05, 0.95)));
      big.position.set(Math.min(x, 0), 0.09, 0);
      big.visible = x < 0.1;
      small.position.set(Math.max(x, 0), 0.09, 0);
      small.visible = x > -0.1;
    },
    view: { yaw: -0.35, pitch: 0.55 },
  };
}

/** Flatten: a heat press closes over the page; notes, fields and drawings are pressed into the page itself. */
export function flatten(k: Kit): Model {
  const root = new THREE.Group();
  root.add(at(k.box(1.2, 0.12, 1.0, 0.04, "graphite"), 0, 0, 0), at(k.box(1.0, 0.02, 0.8, 0.01, "rubber"), 0, 0.12, 0));
  root.add(at(group(k.sheet(0.55, 0.75, "form")), 0, 0.14, 0));
  const notes = [[-0.12, -0.15, "accentSoft"], [0.15, 0.1, "white"]].map(([x, z, m]) => { const n = at(k.box(0.18, 0.03, 0.18, 0.01, m as "white"), x as number, 0.142, z as number, 0, 0.2); root.add(n); return n; });
  root.add(at(k.box(0.12, 0.9, 0.12, 0.04, "graphite"), 0, 0.12, -0.52));
  const arm = at(new THREE.Group(), 0, 0.98, -0.5);
  arm.add(at(k.box(0.12, 0.08, 0.5, 0.03, "graphite"), 0, 0, 0.25));
  const platen = at(k.box(1.0, 0.1, 0.8, 0.04, "accent"), 0, -0.1, 0.5);
  arm.add(platen, at(k.cyl(0.03, 0.03, 0.6, "chrome"), 0, 0.04, 0.9, Math.PI / 2));
  root.add(arm);
  return {
    root,
    update(p) {
      const shut = easeInOut(seg(p, 0.1, 0.45)) * (1 - easeInOut(seg(p, 0.65, 0.95)));
      arm.position.y = mix(1.2, 0.97 - 0.65 + 0.1, shut);
      notes.forEach((n) => { n.scale.y = mix(1, 0.05, ease(seg(p, 0.4, 0.55))); });
    },
    view: { yaw: -0.5, pitch: 0.4 },
  };
}

/** Edit metadata: a label maker prints a tag (title, author, keywords) and it is tied to the document. */
export function metadata(k: Kit): Model {
  const root = new THREE.Group();
  root.add(at(group(k.sheet(0.6, 0.85, "contract")), -0.15, 0, 0.05, 0, 0.1));
  const maker = at(new THREE.Group(), 0.55, 0, -0.1, 0, -0.4);
  maker.add(at(k.box(0.36, 0.14, 0.7, 0.07, "accent"), 0, 0, 0), at(k.screenFace(0.2, 0.08, "markdown"), 0, 0.142, -0.12, -Math.PI / 2), ...Array.from({ length: 9 }, (_, i) => at(k.box(0.06, 0.02, 0.05, 0.01, "graphite"), -0.1 + (i % 3) * 0.1, 0.14, 0.05 + Math.floor(i / 3) * 0.08)));
  root.add(maker);
  const tag = new THREE.Group();
  tag.add(at(k.box(0.36, 0.006, 0.18, 0.04, "white"), 0, 0, 0), at(k.box(0.22, 0.007, 0.03, 0.005, "graphite"), 0.03, 0, -0.03), at(k.box(0.16, 0.007, 0.02, 0.004, "accentSoft"), 0.0, 0, 0.03), at(k.torus(0.02, 0.006, "chrome"), -0.14, 0.004, 0, Math.PI / 2));
  root.add(tag);
  return {
    root,
    update(p) {
      const out = ease(seg(p, 0.1, 0.45));
      const fly = easeInOut(seg(p, 0.5, 0.9));
      tag.position.set(mix(0.55 - out * 0.1, 0.0, fly), 0.16 + bump(fly, 0, 1) * 0.2 - fly * 0.15, mix(-0.5 - out * 0.15, -0.3, fly));
      tag.rotation.y = mix(-0.4, 0.3, fly);
      tag.visible = p > 0.1;
    },
    view: { yaw: -0.35, pitch: 0.55 },
  };
}

/** Header and footer: a tape runner travels across the top and bottom edges and lays the bands. */
export function headerFooter(k: Kit): Model {
  const root = new THREE.Group();
  root.add(at(k.box(1.2, 0.04, 1.3, 0.02, "graphite"), 0, 0, 0), at(group(k.sheet(0.62, 0.86, "letter")), 0, 0.04, 0));
  const bands = [-0.39, 0.39].map((z) => { const b = at(k.box(0.56, 0.003, 0.04, 0.002, "accent"), 0, 0.045, z); root.add(b); return b; });
  const runner = new THREE.Group();
  runner.add(at(k.box(0.16, 0.12, 0.12, 0.05, "graphite"), 0, 0, 0), at(k.cyl(0.05, 0.05, 0.1, "accentSoft"), 0, 0.12, 0, Math.PI / 2));
  root.add(runner);
  return {
    root,
    update(p) {
      const a = easeInOut(seg(p, 0.05, 0.45));
      const b = easeInOut(seg(p, 0.55, 0.95));
      const second = p > 0.5;
      const run = second ? b : a;
      runner.position.set(mix(-0.3, 0.3, run), 0.05, second ? 0.39 : -0.39);
      bands[0].scale.x = Math.max(0.01, a);
      bands[0].position.x = -0.28 + a * 0.28;
      bands[1].scale.x = Math.max(0.01, b);
      bands[1].position.x = -0.28 + b * 0.28;
      bands[1].visible = b > 0.01;
    },
    view: { yaw: -0.4, pitch: 0.7 },
  };
}

/** Bookmarks: coloured index tabs slide into the edge of the document, one per chapter. */
export function bookmarks(k: Kit): Model {
  const root = new THREE.Group();
  root.add(at(k.box(1.0, 0.04, 1.1, 0.02, "graphite"), 0, 0, 0));
  root.add(at(k.stack(0.6, 0.85, 20, "letter", 0.005), -0.08, 0.04, 0));
  const mats = ["accent", "graphite", "accentSoft", "white"] as const;
  // each tab slips between the pages and stands well out of the edge, with a printed label line
  const tabs = mats.map((m, i) => {
    const t = new THREE.Group();
    t.add(at(k.box(0.26, 0.008, 0.15, 0.025, m), 0, 0, 0), at(k.box(0.09, 0.002, 0.03, 0.006, m === "graphite" ? "white" : "graphite"), 0.06, 0.008, 0));
    root.add(at(t, 0.4, 0.055 + i * 0.024, -0.3 + i * 0.2));
    return t;
  });
  return {
    root,
    update(p) {
      tabs.forEach((t, i) => { const a = ease(seg(p, 0.1 + i * 0.2, 0.35 + i * 0.2)); t.position.x = mix(0.95, 0.4, a); t.visible = a > 0.01; });
    },
    view: { yaw: 0.55, pitch: 0.5 },
  };
}

/** Attachments: a big paper clip fastens a small file card to the page. */
export function attachments(k: Kit): Model {
  const root = new THREE.Group();
  root.add(at(k.box(1.2, 0.04, 1.2, 0.02, "graphite"), 0, 0, 0), at(group(k.sheet(0.6, 0.85, "letter")), 0, 0.04, 0));
  const card = new THREE.Group();
  card.add(at(k.box(0.3, 0.01, 0.38, 0.02, "accentSoft"), 0, 0, 0), at(k.box(0.18, 0.012, 0.04, 0.01, "graphite"), 0, 0.001, -0.1));
  root.add(card);
  const clip = new THREE.Group();
  const wire = (R: number, z: number) => at(k.torus(R, 0.008, "chrome", Math.PI), 0, 0, z, Math.PI / 2, 0, 0);
  clip.add(wire(0.05, 0), wire(0.035, 0.03), at(k.rod(0.008, 0.22, "chrome"), 0.05, 0, 0.11, 0, Math.PI / 2), at(k.rod(0.008, 0.18, "chrome"), -0.05, 0, 0.09, 0, Math.PI / 2));
  root.add(clip);
  return {
    root,
    update(p) {
      const c = ease(seg(p, 0.05, 0.45));
      card.position.set(mix(0.8, 0.18, c), 0.06 + bump(c, 0, 1) * 0.2, mix(-0.6, -0.25, c));
      const cl = easeInOut(seg(p, 0.5, 0.85));
      clip.position.set(0.18, 0.07, mix(-0.9, -0.42, cl));
      clip.visible = p > 0.48;
    },
    view: { yaw: -0.5, pitch: 0.6 },
  };
}

/** View: a reading stand holds the page; the lamp comes on and the page turns. */
export function view(k: Kit): Model {
  const root = new THREE.Group();
  root.add(at(k.box(0.9, 0.04, 0.5, 0.02, "graphite"), 0, 0, 0));
  const stand = at(new THREE.Group(), 0, 0.04, 0, -0.35);
  stand.add(at(k.box(0.86, 1.0, 0.03, 0.02, "body"), 0, 0, 0), at(k.box(0.86, 0.04, 0.1, 0.02, "graphite"), 0, 0.02, 0.05));
  const left = at(k.page(0.38, 0.54, "letter"), -0.2, 0.08, 0.02);
  const right = at(new THREE.Group(), 0, 0.08, 0.025);
  right.add(at(k.page(0.38, 0.54, "photo"), 0.2, 0, 0));
  stand.add(left, right);
  root.add(stand);
  const lamp = at(new THREE.Group(), 0.55, 0, -0.1);
  lamp.add(at(k.cyl(0.1, 0.12, 0.03, "graphite"), 0, 0, 0), at(k.cyl(0.012, 0.012, 1.0, "chrome"), 0, 0.03, 0), at(k.cyl(0.04, 0.14, 0.14, "accent"), -0.08, 0.95, 0.1, 0.6, 0, 0.5));
  const bulb = at(k.sphere(0.04, k.own(new THREE.MeshBasicMaterial({ color: 0xfff6dd }))), -0.13, 0.9, 0.16);
  bulb.userData.noShadow = true;
  lamp.add(bulb);
  root.add(lamp);
  return {
    root,
    update(p) {
      bulb.visible = p > 0.2;
      right.rotation.y = -easeInOut(seg(p, 0.4, 0.9)) * Math.PI;
    },
    view: { yaw: -0.3, pitch: 0.25 },
  };
}

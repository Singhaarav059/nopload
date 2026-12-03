// Organise: objects that put pages together, apart and in order.
import * as THREE from "three";
import { at, bump, ease, easeIn, easeInOut, fade, group, mix, seg, type Kit, type Model } from "../kit";

const PW = 0.6, PD = 0.85; // a page, lying flat (A4 proportions)

/** Merge: a long-reach stapler. Three documents slide in from three sides into one stack; the arm comes down and staples the corner. */
export function merge(k: Kit): Model {
  const root = new THREE.Group();
  const base = at(k.box(1.5, 0.07, 0.34, 0.03, "graphite"), 0.1, 0, -0.62);
  const bed = at(k.box(1.6, 0.012, 1.15, 0.006, "bodyDark"), 0.05, 0, 0);
  root.add(bed, base);
  const docs = ["letter", "invoice", "contract"] as const;
  const from: [number, number, number][] = [[-1.4, 0.4, 0.2], [1.5, 0.3, -0.1], [0.1, 0.5, 1.3]];
  const sheets = docs.map((d, i) => {
    const s = k.stack(PW, PD, 3, d, 0.004);
    root.add(s);
    return { s, i };
  });
  const hinge = at(new THREE.Group(), 0.8, 0.13, -0.62);
  const arm = at(k.box(1.45, 0.11, 0.2, 0.05, "accent"), -0.72, 0, 0);
  const nose = at(k.box(0.16, 0.08, 0.22, 0.03, "graphite"), -1.38, -0.05, 0);
  const cap = at(k.cyl(0.07, 0.07, 0.24, "metal"), 0, -0.02, -0.12, Math.PI / 2);
  // a chrome strip along the arm's top, a rubber grip pad, and screws at the hinge block
  const strip = at(k.box(1.2, 0.012, 0.1, 0.006, "chrome"), -0.75, 0.11, 0);
  const pad = at(k.box(0.4, 0.02, 0.16, 0.01, "rubber"), -0.95, 0.11, 0);
  hinge.add(arm, nose, cap, strip, pad);
  for (const z of [-0.69, -0.55]) root.add(at(k.screw(0.014), 0.86, 0.14, z));
  root.add(hinge, at(k.box(0.12, 0.14, 0.2, 0.03, "graphite"), 0.8, 0.0, -0.62));
  const staple = at(k.box(0.08, 0.008, 0.012, 0.002, "chrome"), -0.55, 0.05, -0.33);
  root.add(staple);
  // detail: rubber feet under the base, a printed plate on the bed
  root.add(at(k.feet(1.5, 0.34, 0.1, 0.03), 0.1, 0.02, -0.62), at(k.plate(0.3, 0.06, "NOPLOAD", "graphite"), 0.45, 0.071, -0.62));
  return {
    root,
    update(p) {
      for (const { s, i } of sheets) {
        const a = ease(seg(p, 0.05 + i * 0.14, 0.3 + i * 0.14));
        const [fx, fy, fz] = from[i];
        s.position.set(mix(fx, -0.2, a), mix(fy, 0.013 + i * 0.013, a) + bump(a, 0, 1) * 0.12, mix(fz, 0.02, a));
        s.rotation.y = mix(i === 1 ? 0.6 : -0.5, 0, a);
      }
      const down = easeIn(seg(p, 0.62, 0.72)) * (1 - ease(seg(p, 0.76, 0.92)));
      hinge.rotation.z = mix(-0.32, -0.035, down);
      staple.visible = p > 0.71;
    },
    view: { yaw: -0.5, pitch: 0.62 },
  };
}

/** Split: a guillotine trimmer. The arm swings down and the page parts into two documents that slide apart. */
export function split(k: Kit): Model {
  const root = new THREE.Group();
  root.add(at(k.box(1.3, 0.06, 1.1, 0.02, "body"), 0, 0, 0));
  root.add(at(k.box(1.3, 0.02, 0.04, 0.005, "accent"), 0, 0.06, -0.02)); // the cutting line
  root.add(at(k.box(0.04, 0.03, 1.0, 0.01, "metal"), -0.6, 0.06, 0)); // a fence
  const left = k.sheet(PW, PD / 2, "letter");
  const right = k.sheet(PW, PD / 2, "letter");
  const l = at(group(left), 0, 0.065, -PD / 4);
  const r = at(group(right), 0, 0.065, PD / 4);
  left.material = k.paperMat("letter");
  (left.material as THREE.MeshStandardMaterial).map!.repeat.set(1, 0.5);
  root.add(l, r);
  const pivot = at(new THREE.Group(), 0.68, 0.1, -0.02);
  const blade = at(k.box(1.35, 0.025, 0.07, 0.01, "chrome"), -0.68, 0, 0);
  const handle = at(k.cyl(0.035, 0.035, 0.32, "graphite"), -1.32, 0.0, 0, 0, 0, Math.PI / 2.4);
  const knob = at(k.sphere(0.06, "accent"), -1.45, 0.14, 0);
  pivot.add(blade, handle, knob, at(k.cyl(0.07, 0.07, 0.1, "metal"), 0, 0, 0, Math.PI / 2));
  root.add(pivot);
  // detail: a cutting mat's grid and ruler ticks along the fence, a pivot bolt, feet and a plate
  for (let i = 0; i < 11; i++) root.add(at(k.box(0.004, 0.002, i % 5 === 0 ? 0.08 : 0.045, 0.001, "graphite", 1), -0.55 + i * 0.11, 0.061, -0.5));
  for (let j = 0; j < 9; j++) root.add(at(k.box(1.04, 0.002, 0.004, 0.001, "bodyDark", 1), 0, 0.061, -0.4 + j * 0.1));
  root.add(at(k.feet(1.3, 1.1, 0.1, 0.035), 0, 0.02, 0), at(k.plate(0.28, 0.06, "NOPLOAD", "graphite"), 0.35, 0.061, 0.48));
  pivot.add(at(k.screw(0.03), 0, 0, 0.055, Math.PI / 2));
  return {
    root,
    update(p) {
      const cut = easeInOut(seg(p, 0.2, 0.55));
      pivot.rotation.z = mix(-1.05, 0.02, cut);
      const apart = ease(seg(p, 0.6, 0.95));
      l.position.z = -PD / 4 - apart * 0.22;
      r.position.z = PD / 4 + apart * 0.22;
      l.rotation.y = apart * 0.06;
      r.rotation.y = -apart * 0.06;
    },
    view: { yaw: -0.75, pitch: 0.55 },
  };
}

/** Organise: a rack of pages on a sorting board; two pages lift and change places. */
export function organize(k: Kit): Model {
  const root = new THREE.Group();
  root.add(at(k.box(1.9, 0.05, 1.0, 0.02, "graphite"), 0, 0, 0));
  const docs = ["letter", "invoice", "form", "sheet"] as const;
  const slots = [-0.69, -0.23, 0.23, 0.69];
  const pages = docs.map((d) => {
    const g = group(k.sheet(0.4, 0.56, d));
    root.add(g);
    return g;
  });
  for (const x of slots) root.add(at(k.box(0.44, 0.006, 0.6, 0.003, "bodyDark"), x, 0.05, 0));
  // detail: raised dividers between the slots, label tabs, feet and a plate on the front edge
  for (const x of [-0.46, 0, 0.46]) root.add(at(k.box(0.025, 0.035, 0.62, 0.01, "metal"), x, 0.05, 0));
  slots.forEach((x, i) => root.add(at(k.box(0.12, 0.004, 0.04, 0.008, i % 2 ? "white" : "accentSoft"), x, 0.05, 0.43)));
  root.add(at(k.feet(1.9, 1.0, 0.12, 0.035), 0, 0.02, 0), at(k.plate(0.3, 0.06, "NOPLOAD", "graphite"), 0.7, 0.052, 0.45));
  return {
    root,
    update(p) {
      const s = easeInOut(seg(p, 0.15, 0.85));
      pages.forEach((g, i) => {
        let x = slots[i], y = 0.06;
        if (i === 0) { x = mix(slots[0], slots[2], s); y += bump(s, 0, 1) * 0.3; }
        if (i === 2) { x = mix(slots[2], slots[0], s); y += bump(s, 0, 1) * 0.16; }
        g.position.set(x, y, 0);
        g.rotation.z = i === 0 ? -bump(s, 0, 1) * 0.12 : i === 2 ? bump(s, 0, 1) * 0.12 : 0;
      });
    },
    view: { yaw: -0.3, pitch: 0.75 },
  };
}

/** Extract: a gantry gripper lifts one page out of the document and sets it down beside it. */
export function extract(k: Kit): Model {
  const root = new THREE.Group();
  root.add(at(k.box(1.8, 0.05, 1.0, 0.02, "body"), 0, 0, 0));
  for (const x of [-0.85, 0.85]) root.add(at(k.box(0.06, 0.9, 0.06, 0.02, "graphite"), x, 0.05, -0.4));
  root.add(at(k.box(1.76, 0.07, 0.08, 0.02, "graphite"), 0, 0.92, -0.4));
  const stack = at(k.stack(PW * 0.8, PD * 0.8, 9, "letter"), -0.4, 0.05, 0);
  root.add(stack);
  const carriage = new THREE.Group();
  const cart = at(k.box(0.18, 0.12, 0.14, 0.03, "accent"), 0, -0.06, 0);
  const rod = at(k.cyl(0.018, 0.018, 0.5, "chrome"), 0, -0.56, 0);
  const pad = at(k.box(0.3, 0.025, 0.3, 0.01, "rubber"), 0, -0.6, 0);
  const lift = group(rod, pad);
  carriage.add(cart, lift);
  root.add(carriage);
  const page = group(k.sheet(PW * 0.8, PD * 0.8, "invoice"));
  root.add(page);
  // detail: a chrome rail and a cable chain on the beam, a motor block, screws on the posts, feet
  root.add(at(k.rod(0.014, 1.6, "chrome"), 0, 0.955, -0.355), at(k.box(0.16, 0.16, 0.16, 0.03, "black"), 0.82, 0.92, -0.4), at(k.led("ledGreen", 0.016), 0.82, 1.081, -0.36));
  for (let i = 0; i < 16; i++) root.add(at(k.box(0.05, 0.03, 0.05, 0.008, "black", 2), -0.75 + i * 0.1, 1.0, -0.4));
  for (const x of [-0.85, 0.85]) root.add(at(k.screw(0.014), x, 0.99, -0.36, Math.PI / 2), at(k.box(0.14, 0.02, 0.14, 0.01, "graphite"), x, 0.05, -0.4));
  root.add(at(k.feet(1.8, 1.0, 0.12, 0.035), 0, 0.02, 0));
  return {
    root,
    update(p) {
      const down1 = bump(p, 0.08, 0.36);
      const move = easeInOut(seg(p, 0.36, 0.7));
      const down2 = bump(p, 0.7, 0.98);
      const x = mix(-0.4, 0.42, move);
      carriage.position.set(x, 0.92, -0.4 + 0.4);
      const drop = Math.max(down1, down2) * 0.22;
      lift.position.y = -drop + 0.22;
      const carried = p > 0.22 && p < 0.84;
      const py = carried ? 0.05 + 9 * 0.006 + 0.3 - drop + 0.22 - 0.22 + (0.92 - 0.6 - 0.36) : p >= 0.84 ? 0.055 : 0.05 + 9 * 0.006 + 0.002;
      page.position.set(p >= 0.84 ? 0.42 : carried ? x : -0.4, Math.max(0.055, py), 0);
    },
    view: { yaw: -0.55, pitch: 0.42 },
  };
}

/** Delete pages: a shredder. A page feeds into the slot and falls as strips into the clear bin. */
export function remove(k: Kit): Model {
  const root = new THREE.Group();
  const bin = at(k.box(1.0, 0.9, 0.62, 0.05, "glass"), 0, 0, 0);
  bin.userData.noShadow = true;
  const head = at(k.box(1.08, 0.2, 0.7, 0.06, "graphite"), 0, 0.9, 0);
  const slot = at(k.box(0.7, 0.012, 0.03, 0.004, "black"), 0, 1.1, 0);
  const led = at(k.led("ledAccent"), 0.42, 1.1, 0.2);
  root.add(bin, head, slot, led, at(k.box(1.02, 0.04, 0.64, 0.02, "graphite"), 0, 0, 0));
  const page = k.page(0.6, 0.85, "contract");
  root.add(page);
  const strips = new THREE.Group();
  for (let i = 0; i < 14; i++) {
    const s = at(k.box(0.035, 0.32 + (i % 3) * 0.06, 0.004, 0.001, k.paperMat("letter")), -0.3 + i * 0.045, 0.06 + (i % 4) * 0.02, -0.1 + ((i * 7) % 5) * 0.05, 0.3 * ((i % 3) - 1), 0, 0.5 * ((i % 5) - 2) / 2);
    strips.add(s);
  }
  root.add(strips);
  // detail: vents and a rocker switch on the head, a seam, a handle slot in the bin, feet and a plate
  root.add(at(k.vents(8, 0.02, 0.12, 0.04), -0.18, 1.101, -0.22), at(k.box(0.09, 0.04, 0.05, 0.012, "black"), 0.3, 1.1, 0.2), at(k.box(0.04, 0.03, 0.04, 0.008, "accent"), 0.31, 1.12, 0.2, 0, 0, 0.25));
  root.add(at(k.seam(1.08, 0.7, 0.06), 0, 0.98, 0), at(k.box(0.3, 0.05, 0.02, 0.02, "graphite"), 0, 0.72, 0.31), at(k.feet(1.0, 0.62, 0.08, 0.03), 0, 0.02, 0));
  root.add(at(k.plate(0.26, 0.055, "NOPLOAD", "graphite"), -0.3, 1.101, 0.22));
  return {
    root,
    update(p) {
      const feed = easeInOut(seg(p, 0.1, 0.75));
      page.position.set(0, 1.1 - feed * 0.85, 0);
      page.scale.y = 1;
      page.visible = feed < 0.99;
      // the part of the page under the slot is hidden by clipping its height
      page.children[0].scale.set(1, 1, 1);
      const fill = ease(seg(p, 0.25, 0.95));
      strips.scale.y = Math.max(0.01, fill);
      strips.visible = fill > 0.02;
    },
    view: { yaw: -0.55, pitch: 0.3 },
  };
}

/** Scan to PDF: a document camera on a stand. Its light sweeps the paper and the crooked page snaps square. */
export function scan(k: Kit): Model {
  const root = new THREE.Group();
  root.add(at(k.box(1.3, 0.04, 1.1, 0.02, "graphite"), 0, 0, 0));
  root.add(at(k.box(0.12, 1.15, 0.12, 0.04, "body"), -0.55, 0.04, -0.42));
  root.add(at(k.box(0.75, 0.08, 0.12, 0.04, "body"), -0.22, 1.12, -0.42));
  const headG = at(new THREE.Group(), 0.1, 1.1, -0.2);
  headG.add(at(k.box(0.3, 0.1, 0.42, 0.04, "body"), 0, 0, 0), at(k.cyl(0.06, 0.06, 0.02, "black"), 0, -0.01, 0.06));
  root.add(headG);
  const page = group(k.sheet(PW, PD, "scan"));
  root.add(page);
  const beam = new THREE.Mesh(k.own(new THREE.PlaneGeometry(0.7, 0.05)), k.own(new THREE.MeshBasicMaterial({ color: k.accent, transparent: true, opacity: 0.85 })));
  beam.rotation.x = -Math.PI / 2;
  beam.userData.noShadow = true;
  root.add(beam);
  const clean = group(k.sheet(PW, PD, "letter"));
  root.add(clean);
  // detail: a control strip on the base, a joint knob, a lit ring round the lens, a cable and feet
  root.add(at(k.box(0.3, 0.012, 0.08, 0.02, "black"), -0.42, 0.04, 0.44), at(k.button(0.022, "accent"), -0.5, 0.045, 0.44), at(k.button(0.022, "graphite"), -0.42, 0.045, 0.44), at(k.led("ledGreen", 0.012), -0.33, 0.046, 0.44));
  root.add(at(k.cyl(0.07, 0.07, 0.16, "metal", 32), -0.55, 1.12, -0.42 - 0.08, Math.PI / 2), at(k.feet(1.3, 1.1, 0.1, 0.035), 0, 0.02, 0));
  headG.add(at(k.torus(0.075, 0.01, "ledAccent"), 0, -0.012, 0.06, Math.PI / 2));
  const scanCable = new THREE.CatmullRomCurve3([new THREE.Vector3(-0.55, 0.3, -0.49), new THREE.Vector3(-0.6, 0.06, -0.62), new THREE.Vector3(-0.9, 0.02, -0.7)]);
  root.add(new THREE.Mesh(k.own(new THREE.TubeGeometry(scanCable, 24, 0.014, 8)), k.m.rubber));
  return {
    root,
    update(p) {
      const sweep = seg(p, 0.15, 0.7);
      beam.position.set(0.1, 0.06, mix(-0.45, 0.45, sweep));
      beam.visible = sweep > 0 && sweep < 1;
      const snap = ease(seg(p, 0.7, 0.92));
      page.position.set(0.1, 0.045, 0);
      page.rotation.y = mix(0.18, 0, snap);
      fade(page, 1 - snap);
      clean.position.set(0.1, 0.046, 0);
      fade(clean, snap);
    },
    view: { yaw: -0.6, pitch: 0.55 },
  };
}

/** Remove blank pages: a belt carries pages past a pusher that sweeps the blank one off into a tray. */
export function removeBlank(k: Kit): Model {
  const root = new THREE.Group();
  const belt = at(k.box(2.2, 0.12, 0.7, 0.05, "rubber"), 0, 0.2, 0);
  root.add(belt, at(k.box(2.3, 0.2, 0.78, 0.04, "graphite"), 0, 0, 0));
  for (const x of [-1.05, 1.05]) root.add(at(k.rod(0.07, 0.8, "metal"), x, 0.26, 0, 0, Math.PI / 2));
  const tray = at(k.box(0.7, 0.12, 0.6, 0.03, "accentSoft"), 0.15, 0, 0.85);
  root.add(tray);
  const pusher = at(new THREE.Group(), 0.15, 0.36, -0.55);
  pusher.add(at(k.box(0.5, 0.08, 0.05, 0.02, "accent"), 0, 0, 0), at(k.rod(0.02, 0.4, "chrome"), 0, 0.04, -0.2, 0, Math.PI / 2));
  root.add(pusher);
  const docs = ["letter", "blank", "invoice"] as const;
  const pages = docs.map((d) => { const g = group(k.sheet(0.45, 0.55, d)); root.add(g); return g; });
  // detail: side rails with screws, roller caps, a control box with a light, feet
  for (const z of [-0.37, 0.37]) {
    root.add(at(k.box(2.2, 0.06, 0.03, 0.01, "metal"), 0, 0.26, z));
    for (let i = 0; i < 6; i++) root.add(at(k.screw(0.012), -0.9 + i * 0.36, 0.29, z + Math.sign(z) * 0.016, Math.sign(z) * Math.PI / 2));
  }
  for (const x of [-1.05, 1.05]) for (const z of [-0.41, 0.41]) root.add(at(k.cyl(0.05, 0.05, 0.02, "chrome", 24), x, 0.26, z, Math.PI / 2));
  root.add(at(k.box(0.3, 0.22, 0.2, 0.04, "graphite"), -0.9, 0.2, -0.55), at(k.led("ledGreen", 0.016), -0.82, 0.421, -0.55), at(k.button(0.025), -0.95, 0.42, -0.55), at(k.feet(2.3, 0.78, 0.12, 0.04), 0, 0.02, 0));
  return {
    root,
    update(p) {
      const run = seg(p, 0, 0.5);
      pages.forEach((g, i) => {
        const x = mix(-1.6 + i * -0.6, 0.15 + (1 - i) * 0.6, ease(run));
        g.position.set(x, 0.33, 0);
      });
      const push = easeInOut(seg(p, 0.5, 0.75));
      pusher.position.z = mix(-0.55, 0.15, push) - ease(seg(p, 0.75, 0.95)) * 0.7;
      const off = pages[1];
      off.position.z = push * 0.85;
      off.position.y = mix(0.33, 0.13, ease(seg(p, 0.62, 0.8)));
      const after = ease(seg(p, 0.75, 1));
      pages[0].position.x += after * 0.4;
      pages[2].position.x += after * 0.4;
    },
    view: { yaw: -0.35, pitch: 0.55 },
  };
}

/** Pages per sheet: four small pages fly onto one sheet and settle into a grid. */
export function nUp(k: Kit): Model {
  const root = new THREE.Group();
  root.add(at(k.box(1.4, 0.05, 1.5, 0.02, "graphite"), 0, 0, 0));
  root.add(at(k.sheet(0.9, 1.27, "blank"), 0, 0.05, 0));
  const docs = ["letter", "sheet", "slides", "photo"] as const;
  const spots: [number, number][] = [[-0.215, -0.31], [0.215, -0.31], [-0.215, 0.31], [0.215, 0.31]];
  const from: [number, number][] = [[-1.2, -1.0], [1.2, -1.0], [-1.2, 1.1], [1.2, 1.1]];
  const pages = docs.map((d) => { const g = group(k.sheet(0.4, 0.57, d)); root.add(g); return g; });
  // detail: corner registration marks on the sheet, feet and a plate
  for (const [x, z] of [[-0.43, -0.6], [0.43, -0.6], [-0.43, 0.6], [0.43, 0.6]]) root.add(at(k.box(0.04, 0.002, 0.004, 0.001, "accent", 1), x, 0.054, z), at(k.box(0.004, 0.002, 0.04, 0.001, "accent", 1), x, 0.054, z));
  root.add(at(k.feet(1.4, 1.5, 0.1, 0.035), 0, 0.02, 0), at(k.plate(0.3, 0.06, "NOPLOAD", "white"), 0.45, 0.052, 0.7));
  return {
    root,
    update(p) {
      pages.forEach((g, i) => {
        const a = ease(seg(p, 0.1 + i * 0.15, 0.4 + i * 0.15));
        g.position.set(mix(from[i][0], spots[i][0], a), 0.055 + bump(a, 0, 1) * 0.35 + i * 0.0005, mix(from[i][1], spots[i][1], a));
        const s = mix(1.6, 1, a);
        g.scale.set(s, 1, s);
        g.rotation.y = (1 - a) * (i % 2 ? 0.5 : -0.5);
      });
    },
    view: { yaw: -0.4, pitch: 0.85 },
  };
}

/** Booklet: a folding table. The printed spread lifts on its hinge and folds over into a booklet. */
export function booklet(k: Kit): Model {
  const root = new THREE.Group();
  root.add(at(k.box(1.6, 0.05, 1.1, 0.02, "graphite"), 0, 0, 0));
  root.add(at(k.box(0.05, 0.02, 1.0, 0.01, "accent"), 0, 0.05, 0));
  const leftHalf = at(group(k.sheet(PW, PD, "letter")), -PW / 2, 0.056, 0);
  root.add(leftHalf);
  const hinge = at(new THREE.Group(), 0, 0.058, 0);
  hinge.add(at(k.sheet(PW, PD, "slides"), PW / 2, 0, 0));
  root.add(hinge);
  const bone = at(k.box(0.5, 0.025, 0.07, 0.012, "graphite"), 0.35, 0.06, 0.62, 0, 0.3);
  root.add(bone);
  // detail: a ruler along the front edge, hinge screws, feet
  for (let i = 0; i < 15; i++) root.add(at(k.box(0.004, 0.002, i % 5 === 0 ? 0.06 : 0.03, 0.001, "white", 1), -0.7 + i * 0.1, 0.051, 0.5));
  for (const z of [-0.45, 0.45]) root.add(at(k.screw(0.014), 0, 0.07, z));
  root.add(at(k.feet(1.6, 1.1, 0.1, 0.035), 0, 0.02, 0));
  return {
    root,
    update(p) {
      const f = easeInOut(seg(p, 0.15, 0.75));
      hinge.rotation.z = f * (Math.PI - 0.02);
      const press = seg(p, 0.75, 1);
      bone.position.set(mix(0.4, -0.3, press), 0.06 + (p > 0.75 ? 0.012 : 0), mix(0.62, 0, ease(seg(p, 0.7, 0.8))) );
    },
    view: { yaw: -0.25, pitch: 0.6 },
  };
}

/** Alternate & mix: two input trays feed sheets in turn into one output tray, odd and even pages interleaved. */
export function mix2(k: Kit): Model {
  const root = new THREE.Group();
  const body = at(k.box(1.2, 0.5, 0.8, 0.08, "body"), 0, 0, 0);
  root.add(body, at(k.box(1.24, 0.04, 0.84, 0.02, "graphite"), 0, 0, 0));
  const trayA = at(k.box(0.62, 0.03, 0.7, 0.01, "accentSoft"), -0.45, 0.62, 0, 0, 0, 0.28);
  const trayB = at(k.box(0.62, 0.03, 0.7, 0.01, "bodyDark"), 0.45, 0.62, 0, 0, 0, -0.28);
  root.add(trayA, trayB, at(k.box(0.8, 0.03, 0.6, 0.01, "graphite"), 0, 0.2, 0.62));
  const a = at(k.stack(0.48, 0.62, 5, "letter"), -0.48, 0.66, 0);
  a.rotation.z = 0.28;
  const b = at(k.stack(0.48, 0.62, 5, "invoice"), 0.48, 0.66, 0);
  b.rotation.z = -0.28;
  root.add(a, b);
  const out = Array.from({ length: 6 }, (_, i) => { const g = group(k.sheet(0.48, 0.62, i % 2 ? "invoice" : "letter")); root.add(g); return g; });
  // detail: a display and buttons on the front, vents, a seam, feet and a plate
  root.add(at(k.box(0.34, 0.12, 0.02, 0.02, "screen"), 0.25, 0.25, 0.4), at(k.button(0.025), -0.2, 0.3, 0.41), at(k.button(0.025, "graphite"), -0.32, 0.3, 0.41));
  root.children[root.children.length - 2].rotation.x = Math.PI / 2;
  root.children[root.children.length - 1].rotation.x = Math.PI / 2;
  root.add(at(k.seam(1.2, 0.8, 0.08), 0, 0.1, 0), at(k.feet(1.24, 0.84, 0.1, 0.035), 0, 0.02, 0), at(k.plate(0.26, 0.055, "NOPLOAD", "graphite"), -0.3, 0.12, 0.401, Math.PI / 2));
  return {
    root,
    update(p) {
      out.forEach((g, i) => {
        const s = ease(seg(p, 0.05 + i * 0.14, 0.2 + i * 0.14));
        const fromX = i % 2 ? 0.48 : -0.48;
        g.position.set(mix(fromX, 0, s), mix(0.72, 0.23 + i * 0.004, s) + bump(s, 0, 1) * 0.1, mix(0, 0.62, s));
        g.rotation.z = mix(i % 2 ? -0.28 : 0.28, 0, s);
        g.visible = s > 0.01;
      });
      a.scale.y = 1 - seg(p, 0, 1) * 0.6;
      b.scale.y = 1 - seg(p, 0, 1) * 0.6;
    },
    view: { yaw: -0.35, pitch: 0.5 },
  };
}

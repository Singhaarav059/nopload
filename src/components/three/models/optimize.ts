// Optimise: objects that make files smaller, sturdier, cleaner and readable.
import * as THREE from "three";
import { at, ease, easeInOut, fade, group, mix, seg, type Kit, type Model } from "../kit";

/** Compress: a vacuum sealer. The document goes into the bag, the lid closes, the pump draws the air out and the bag shrinks tight. */
export function compress(k: Kit): Model {
  const root = new THREE.Group();
  const base = at(k.box(1.5, 0.18, 0.55, 0.07, "body"), 0, 0, -0.3);
  const lidPivot = at(new THREE.Group(), 0, 0.18, -0.57);
  const lid = at(k.box(1.5, 0.08, 0.5, 0.05, "graphite"), 0, 0, 0.26);
  const strip = at(k.box(1.3, 0.012, 0.05, 0.006, "accent"), 0, -0.006, 0.42);
  lidPivot.add(lid, strip);
  const led = at(k.led("ledGreen"), 0.6, 0.181, -0.12);
  const btn = at(k.button(0.04), 0.48, 0.18, -0.12);
  root.add(base, lidPivot, led, btn);
  // the bag: a soft clear pillow with the document inside
  const bagGeo = k.own(new THREE.SphereGeometry(0.5, 40, 20));
  bagGeo.scale(1, 0.18, 1.2);
  const bag = new THREE.Mesh(bagGeo, k.m.glass);
  bag.userData.noShadow = true;
  const doc = k.sheet(0.6, 0.85, "invoice");
  const pack = at(group(bag, doc), 0, 0.03, 0.55);
  root.add(pack, at(k.box(1.6, 0.01, 1.7, 0.004, "bodyDark"), 0, 0, 0.2));
  // detail: foam seal strips, a control panel with a display, vents, a seam, feet and a plate
  root.add(at(k.box(1.3, 0.012, 0.035, 0.006, "rubber"), 0, 0.18, -0.12), at(k.box(0.2, 0.006, 0.07, 0.01, "screen"), 0.18, 0.181, -0.12));
  lidPivot.add(at(k.box(1.3, 0.012, 0.035, 0.006, "rubber"), 0, -0.01, 0.38), at(k.vents(10, 0.02, 0.14, 0.05), 0, 0.081, 0.2));
  root.add(at(k.seam(1.5, 0.55, 0.07), 0, 0.09, -0.3), at(k.feet(1.5, 0.55, 0.1, 0.03), 0, 0.02, -0.3), at(k.plate(0.24, 0.05, "NOPLOAD", "graphite"), -0.45, 0.181, -0.12));
  return {
    root,
    update(p) {
      const shut = easeInOut(seg(p, 0.1, 0.32)) * (1 - easeInOut(seg(p, 0.88, 1)));
      lidPivot.rotation.x = mix(-1.1, 0, shut);
      const suck = ease(seg(p, 0.35, 0.85));
      bag.scale.set(mix(1, 0.72, suck), mix(1, 0.12, suck), mix(1, 0.78, suck));
      bag.position.y = mix(0.07, 0.012, suck);
      const s = mix(1, 0.86, suck);
      doc.scale.set(s, 1, s);
      led.visible = p > 0.35 && p < 0.88 ? Math.floor(p * 40) % 2 === 0 : true;
    },
    view: { yaw: -0.5, pitch: 0.55 },
  };
}

/** OCR: a flatbed scanner, lid up. The light bar sweeps the page and the words lift off it as type. */
export function ocr(k: Kit): Model {
  const root = new THREE.Group();
  root.add(at(k.box(1.3, 0.16, 0.95, 0.05, "body"), 0, 0, 0));
  const glass = at(k.box(1.08, 0.006, 0.76, 0.002, "glass"), 0, 0.16, 0.03);
  root.add(glass, at(k.sheet(0.55, 0.72, "scan"), 0, 0.163, 0.03));
  const lidP = at(new THREE.Group(), 0, 0.17, -0.47);
  lidP.add(at(k.box(1.3, 0.06, 0.95, 0.05, "body"), 0, 0, 0.475), at(k.box(1.1, 0.004, 0.78, 0.002, "white"), 0, -0.002, 0.475));
  lidP.rotation.x = -1.25;
  root.add(lidP, at(k.box(0.3, 0.02, 0.06, 0.01, "graphite"), 0.4, 0.16, 0.43), at(k.led("ledAccent"), 0.56, 0.162, 0.43));
  const bar = at(k.box(1.04, 0.02, 0.05, 0.01, "accent"), 0, 0.15, 0);
  const glow = new THREE.Mesh(k.own(new THREE.PlaneGeometry(1.02, 0.08)), k.own(new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.9 })));
  glow.rotation.x = -Math.PI / 2;
  glow.userData.noShadow = true;
  root.add(bar, glow);
  const lines = Array.from({ length: 6 }, (_, i) => {
    const l = at(k.box(0.36 + (i % 3) * 0.06, 0.03, 0.035, 0.012, "graphite"), -0.05 + (i % 2) * 0.04, 0.2, -0.25 + i * 0.1);
    root.add(l);
    return l;
  });
  // detail: lid hinges, a glass frame, a seam, a cable, feet and a plate
  for (const x of [-0.45, 0.45]) root.add(at(k.box(0.12, 0.05, 0.05, 0.015, "graphite"), x, 0.15, -0.46));
  root.add(at(k.box(1.12, 0.004, 0.8, 0.004, "black"), 0, 0.158, 0.03), at(k.seam(1.3, 0.95, 0.05), 0, 0.07, 0), at(k.feet(1.3, 0.95, 0.1, 0.035), 0, 0.02, 0));
  root.add(at(k.plate(0.24, 0.05, "NOPLOAD", "graphite"), -0.42, 0.161, 0.43), at(k.button(0.022, "graphite"), 0.3, 0.162, 0.43));
  const ocrCable = new THREE.CatmullRomCurve3([new THREE.Vector3(0.55, 0.05, -0.48), new THREE.Vector3(0.62, 0.02, -0.7), new THREE.Vector3(0.95, 0.02, -0.8)]);
  root.add(new THREE.Mesh(k.own(new THREE.TubeGeometry(ocrCable, 24, 0.014, 8)), k.m.rubber));
  return {
    root,
    update(p) {
      const s = seg(p, 0.05, 0.6);
      const z = mix(-0.33, 0.39, s);
      bar.position.z = z;
      glow.position.set(0, 0.168, z);
      glow.visible = s > 0 && s < 1;
      lines.forEach((l, i) => {
        const a = ease(seg(p, 0.15 + i * 0.07, 0.45 + i * 0.07));
        l.position.y = mix(0.17, 0.34 + i * 0.05, a);
        l.material = a > 0.5 ? k.m.accent : k.m.graphite;
        l.visible = a > 0.02;
      });
    },
    view: { yaw: -0.55, pitch: 0.5 },
  };
}

/** Exam kit: a digital scale weighs the photo and signature cards; the readout falls to the exam's limit and lights green. */
export function examKit(k: Kit): Model {
  const root = new THREE.Group();
  root.add(at(k.box(1.1, 0.12, 1.0, 0.06, "graphite"), 0, 0, 0));
  const plate = at(k.box(0.92, 0.03, 0.72, 0.03, "metal"), 0, 0.12, -0.05);
  root.add(plate);
  const panel = at(k.box(0.7, 0.07, 0.2, 0.03, "black"), 0, 0.06, 0.42);
  root.add(panel);
  const digits = new THREE.Group();
  root.add(at(digits, -0.2, 0.135, 0.46));
  const segs = Array.from({ length: 4 }, (_, i) => { const d = at(k.box(0.07, 0.006, 0.1, 0.004, "ledAccent"), i * 0.12, 0, 0); digits.add(d); return d; });
  const photo = at(group(k.sheet(0.35, 0.45, "photo")), -0.18, 0.15, -0.08, 0, 0.12);
  const sig = at(group(k.sheet(0.4, 0.18, "signed")), 0.22, 0.152, 0.05, 0, -0.08);
  root.add(photo, sig);
  const ok = at(k.led("ledGreen", 0.03), 0.28, 0.135, 0.42);
  root.add(ok);
  // detail: a stainless rim round the weighing plate, tare and unit buttons, feet, a plate
  root.add(at(k.box(0.96, 0.012, 0.76, 0.035, "chrome"), 0, 0.118, -0.05), at(k.button(0.028, "graphite"), 0.18, 0.13, 0.46), at(k.button(0.028, "accent"), 0.08, 0.13, 0.46));
  root.add(at(k.feet(1.1, 1.0, 0.1, 0.035), 0, 0.02, 0), at(k.plate(0.24, 0.05, "NOPLOAD", "graphite"), -0.32, 0.121, -0.46));
  return {
    root,
    update(p) {
      const land = ease(seg(p, 0.05, 0.3));
      photo.position.y = mix(0.7, 0.152, land);
      sig.position.y = mix(0.9, 0.155, ease(seg(p, 0.12, 0.38)));
      const shrink = ease(seg(p, 0.45, 0.85));
      photo.scale.set(mix(1.25, 1, shrink), 1, mix(1.25, 1, shrink));
      plate.position.y = 0.12 - land * 0.008;
      segs.forEach((d, i) => { d.scale.z = 0.5 + 0.5 * Math.abs(Math.sin((1 - shrink) * 6 + i)); });
      ok.visible = p > 0.86;
      segs.forEach((d) => (d.material = p > 0.86 ? k.m.ledGreen : k.m.ledAccent));
    },
    view: { yaw: -0.45, pitch: 0.6 },
  };
}

/** Grayscale: the page rolls under a drum and comes out the other side in shades of grey. */
export function grayscale(k: Kit): Model {
  const root = new THREE.Group();
  root.add(at(k.box(1.9, 0.08, 0.9, 0.03, "body"), 0, 0, 0));
  for (const z of [-0.45, 0.45]) root.add(at(k.box(0.35, 0.42, 0.05, 0.02, "graphite"), 0, 0.08, z));
  const spin = k.rod(0.16, 0.95, "accent");
  const drum = at(group(spin), 0, 0.42, 0, 0, Math.PI / 2);
  root.add(drum);
  const colour = group(k.sheet(0.6, 0.6, "slides"));
  const grey = group(k.sheet(0.6, 0.6, "grey"));
  root.add(colour, grey);
  // detail: bearing caps and screws on the side frames, an ink well, feet and a plate
  for (const z of [-0.48, 0.48]) {
    root.add(at(k.cyl(0.07, 0.07, 0.03, "chrome", 32), 0, 0.42, z + Math.sign(z) * 0.01, Math.PI / 2));
    for (const [x, y] of [[-0.13, 0.14], [0.13, 0.14], [-0.13, 0.44], [0.13, 0.44]]) root.add(at(k.screw(0.012), x, y, z + Math.sign(z) * 0.028, Math.sign(z) * Math.PI / 2));
  }
  root.add(at(k.feet(1.9, 0.9, 0.12, 0.035), 0, 0.02, 0), at(k.plate(0.26, 0.05, "NOPLOAD", "graphite"), 0.65, 0.081, 0.38));
  return {
    root,
    update(p) {
      const x = mix(-0.75, 0.75, easeInOut(seg(p, 0.05, 0.95)));
      colour.position.set(x, 0.085, 0);
      grey.position.set(x, 0.086, 0);
      const g = seg(x, -0.25, 0.25);
      fade(colour, 1 - g);
      fade(grey, g);
      spin.rotation.x = -p * 8;
    },
    view: { yaw: -0.4, pitch: 0.55 },
  };
}

/** Repair: a tape dispenser rolls across a torn page and the two halves join again. */
export function repair(k: Kit): Model {
  const root = new THREE.Group();
  root.add(at(k.box(1.4, 0.05, 1.2, 0.02, "graphite"), 0, 0, 0));
  const top = at(group(k.sheet(0.6, 0.42, "letter")), 0, 0.055, -0.215);
  const bottom = at(group(k.sheet(0.6, 0.42, "letter")), 0, 0.055, 0.215);
  root.add(top, bottom);
  const tape = at(k.box(0.001, 0.003, 0.08, 0.001, "glass"), -0.3, 0.058, 0);
  root.add(tape);
  const disp = new THREE.Group();
  disp.add(at(k.box(0.24, 0.14, 0.16, 0.05, "accent"), 0, 0, 0), at(k.cyl(0.08, 0.08, 0.14, "glass"), 0, 0.08, -0.07, Math.PI / 2), at(k.box(0.06, 0.03, 0.18, 0.01, "graphite"), 0.14, 0.02, 0));
  root.add(disp);
  // detail: a weighted base and a serrated cutter on the dispenser, a cutting-mat grid under the page
  disp.add(at(k.box(0.26, 0.03, 0.18, 0.02, "graphite"), 0, -0.02, 0));
  for (let i = 0; i < 8; i++) disp.add(at(k.box(0.012, 0.012, 0.012, 0.002, "metal", 1), 0.17, 0.035, -0.08 + i * 0.022, 0, 0, Math.PI / 4));
  for (let i = 0; i < 13; i++) root.add(at(k.box(0.004, 0.002, 1.1, 0.001, "bodyDark", 1), -0.6 + i * 0.1, 0.051, 0), at(k.box(1.3, 0.002, 0.004, 0.001, "bodyDark", 1), 0, 0.051, -0.55 + (i % 12) * 0.1));
  return {
    root,
    update(p) {
      const join = ease(seg(p, 0.05, 0.35));
      top.position.z = mix(-0.29, -0.215, join);
      bottom.position.z = mix(0.29, 0.215, join);
      top.rotation.y = mix(0.08, 0, join);
      bottom.rotation.y = mix(-0.06, 0, join);
      const run = easeInOut(seg(p, 0.4, 0.95));
      disp.position.set(mix(-0.42, 0.42, run), 0.06, 0);
      tape.scale.x = Math.max(0.001, run * 600);
      tape.position.x = -0.3 + run * 0.3;
    },
    view: { yaw: -0.45, pitch: 0.75 },
  };
}

/** Clean scans: a lint roller passes over a grubby scan and lifts the specks and shadows away. */
export function cleanScans(k: Kit): Model {
  const root = new THREE.Group();
  root.add(at(k.box(1.4, 0.05, 1.2, 0.02, "graphite"), 0, 0, 0));
  const dirty = group(k.sheet(0.62, 0.86, "scan"));
  const clean = group(k.sheet(0.62, 0.86, "letter"));
  root.add(at(dirty, 0, 0.055, 0), at(clean, 0, 0.056, 0));
  const roller = new THREE.Group();
  roller.add(at(k.rod(0.07, 0.72, "white"), 0, 0.07, 0), at(k.rod(0.012, 0.86, "chrome"), 0, 0.07, 0), at(k.box(0.06, 0.03, 0.36, 0.015, "accent"), 0.42, 0.07, 0.18, 0, Math.PI / 2));
  root.add(roller);
  const mask = at(k.box(0.64, 0.002, 0.88, 0.001, k.paperMat("scan")), 0, 0.057, 0);
  root.add(mask);
  // detail: a grip with a finger ring on the roller handle, a cutting-mat grid, feet
  roller.add(at(k.cyl(0.035, 0.035, 0.3, "rubber", 24), 0.42, 0.07, 0.36, Math.PI / 2), at(k.torus(0.035, 0.01, "accent"), 0.42, 0.07, 0.52));
  for (let i = 0; i < 13; i++) root.add(at(k.box(0.004, 0.002, 1.1, 0.001, "bodyDark", 1), -0.6 + i * 0.1, 0.051, 0));
  root.add(at(k.feet(1.4, 1.2, 0.1, 0.035), 0, 0.02, 0));
  return {
    root,
    update(p) {
      const z = mix(-0.5, 0.5, easeInOut(seg(p, 0.08, 0.9)));
      roller.position.set(0, 0.055, z);
      roller.children[0].rotation.x = z * 10;
      const covered = seg(z, -0.43, 0.43);
      mask.scale.z = Math.max(0.001, 1 - covered);
      mask.position.z = 0.43 - (1 - covered) * 0.43 + (1 - covered) * 0 + covered * 0;
      mask.position.z = mix(0, 0.44, covered) ;
      fade(dirty, 1 - covered);
    },
    view: { yaw: -0.5, pitch: 0.65 },
  };
}

/** Fast web view: a conveyor that runs the pages out in reading order, the first one first. */
export function linearize(k: Kit): Model {
  const root = new THREE.Group();
  root.add(at(k.box(2.4, 0.16, 0.66, 0.05, "graphite"), 0, 0, 0));
  const rollers = Array.from({ length: 12 }, (_, i) => { const r = at(k.rod(0.045, 0.6, "metal"), -1.1 + i * 0.2, 0.2, 0, 0, Math.PI / 2); r.rotation.order = "YZX"; root.add(r); return r; });
  for (const z of [-0.33, 0.33]) root.add(at(k.box(2.4, 0.08, 0.04, 0.02, "accent"), 0, 0.16, z));
  const pages = Array.from({ length: 4 }, (_, i) => { const g = group(k.stack(0.36, 0.5, 1, (["letter", "invoice", "sheet", "slides"] as const)[i])); root.add(g); return g; });
  const flag = at(k.box(0.06, 0.5, 0.06, 0.02, "graphite"), 1.1, 0.16, -0.36);
  root.add(flag, at(k.box(0.3, 0.16, 0.02, 0.01, "ledAccent"), 1.24, 0.6, -0.36));
  // detail: legs with feet, roller end caps, a control box, screws along the rails
  for (const x of [-1.1, 1.1]) for (const z of [-0.28, 0.28]) root.add(at(k.box(0.06, 0.2, 0.06, 0.02, "metal"), x, -0.2, z), at(k.cyl(0.05, 0.05, 0.02, "rubber"), x, -0.21, z));
  for (const z of [-0.36, 0.36]) for (let i = 0; i < 8; i++) root.add(at(k.screw(0.011), -1.05 + i * 0.3, 0.2, z + Math.sign(z) * 0.002, Math.sign(z) * Math.PI / 2));
  root.add(at(k.box(0.26, 0.2, 0.18, 0.04, "body"), -1.0, 0.16, -0.5), at(k.button(0.025), -1.05, 0.36, -0.5), at(k.led("ledGreen", 0.014), -0.94, 0.361, -0.5));
  return {
    root,
    update(p) {
      pages.forEach((g, i) => {
        const x = -1.6 + i * -0.55 + easeInOut(seg(p, 0, 1)) * 2.6;
        g.position.set(Math.min(x, 1.0 - i * 0.48), 0.25, 0);
      });
      rollers.forEach((r) => (r.rotation.x = -p * 20));
    },
    view: { yaw: -0.3, pitch: 0.45 },
  };
}

/** Make accessible: a braille embosser. The head travels the page and raises its dots; the tags appear. */
export function accessible(k: Kit): Model {
  const root = new THREE.Group();
  root.add(at(k.box(1.5, 0.28, 0.6, 0.08, "body"), 0, 0, -0.5));
  root.add(at(k.box(1.3, 0.03, 0.9, 0.01, "bodyDark"), 0, 0, 0.2));
  const page = at(group(k.sheet(0.62, 0.85, "blank")), 0, 0.032, 0.25);
  root.add(page);
  const dots = new THREE.Group();
  page.add(dots);
  for (let r = 0; r < 9; r++) for (let c = 0; c < 9; c++) {
    if ((r * 7 + c * 11) % 3 === 0) continue;
    const d = at(k.sphere(0.012, "white"), -0.24 + c * 0.06, 0.004, -0.34 + r * 0.08);
    d.scale.y = 0.6;
    dots.add(d);
  }
  const head = at(k.box(0.16, 0.1, 0.12, 0.03, "accent"), 0, 0.3, -0.18);
  const rail = at(k.rod(0.015, 1.3, "chrome"), 0, 0.33, -0.2);
  root.add(head, rail, at(k.led("ledGreen"), 0.6, 0.281, -0.3));
  // detail: tractor-feed edges on the paper path, a lid seam, vents, a control strip, feet
  for (const x of [-0.6, 0.6]) for (let i = 0; i < 9; i++) root.add(at(k.cyl(0.012, 0.012, 0.004, "black", 12), x, 0.031, -0.2 + i * 0.1));
  root.add(at(k.seam(1.5, 0.6, 0.08), 0, 0.14, -0.5), at(k.vents(8, 0.02, 0.14, 0.045), -0.35, 0.281, -0.58), at(k.button(0.024), 0.48, 0.282, -0.3), at(k.button(0.024, "graphite"), 0.38, 0.282, -0.3));
  root.add(at(k.feet(1.5, 0.6, 0.1, 0.035), 0, 0.02, -0.5), at(k.plate(0.26, 0.05, "NOPLOAD", "graphite"), 0.4, 0.282, -0.65));
  return {
    root,
    update(p) {
      const rows = 9;
      const r = p * rows;
      head.position.x = Math.sin(r * Math.PI) * 0.3;
      page.position.z = mix(-0.35, 0.25, p);
      dots.children.forEach((d, i) => { const row = Math.floor(i / 6); d.visible = row < r - 0.5; });
    },
    view: { yaw: -0.5, pitch: 0.6 },
  };
}

// Security: objects that sign, lock, open, black out, compare, clean and check.
import * as THREE from "three";
import { at, bump, ease, easeInOut, fade, group, mix, seg, type Kit, type Model } from "../kit";

/** Sign: a fountain pen writes the signature across the line, stroke by stroke. */
export function sign(k: Kit): Model {
  const root = new THREE.Group();
  root.add(at(k.box(1.3, 0.04, 1.2, 0.02, "graphite"), 0, 0, 0), at(group(k.sheet(0.62, 0.86, "letter")), 0, 0.04, 0));
  const curve = new THREE.CatmullRomCurve3([[-0.22, 0.3], [-0.16, 0.22], [-0.1, 0.32], [-0.05, 0.25], [0.0, 0.3], [0.05, 0.22], [0.1, 0.31], [0.18, 0.26], [0.24, 0.28]].map(([x, z]) => new THREE.Vector3(x, 0.046, z)));
  const ink = new THREE.Mesh(k.own(new THREE.TubeGeometry(curve, 160, 0.006, 6)), k.own(new THREE.MeshBasicMaterial({ color: 0x1d3fbf })));
  ink.userData.noShadow = true;
  root.add(ink, at(k.box(0.5, 0.002, 0.006, 0.001, "graphite"), 0, 0.044, 0.34));
  const pen = new THREE.Group();
  pen.add(at(k.cyl(0.03, 0.03, 0.5, "graphite"), 0, 0.05, 0), at(k.cyl(0.006, 0.03, 0.06, "brass"), 0, 0, 0), at(k.cyl(0.032, 0.032, 0.05, "brass"), 0, 0.3, 0), at(k.cyl(0.03, 0.03, 0.18, "accent"), 0, 0.42, 0));
  pen.rotation.set(0.35, 0, -0.45);
  root.add(pen);
  const total = (ink.geometry.index?.count ?? 0);
  // detail: a stitched blotter, a clip on the pen, a cap resting beside the page
  root.add(at(k.blotter(1.3, 1.2), 0, 0.041, 0), at(k.cyl(0.034, 0.034, 0.2, "accent", 32), 0.45, 0.075, -0.3, 0, 0, Math.PI / 2), at(k.box(0.012, 0.006, 0.14, 0.003, "chrome"), 0.47, 0.11, -0.3, 0, Math.PI / 2));
  pen.add(at(k.box(0.01, 0.12, 0.012, 0.004, "chrome"), 0.035, 0.36, 0), at(k.torus(0.031, 0.004, "brass"), 0, 0.29, 0, Math.PI / 2));
  return {
    root,
    update(p) {
      const s = easeInOut(seg(p, 0.1, 0.9));
      ink.geometry.setDrawRange(0, Math.floor(total * s / 6) * 6);
      ink.visible = s > 0.005;
      const pt = curve.getPoint(Math.max(0.0001, s));
      pen.position.set(pt.x, 0.05 + (p < 0.1 || p > 0.9 ? 0.1 : 0), pt.z);
    },
    view: { yaw: -0.3, pitch: 0.7 },
  };
}

/** Protect: a safe. The page goes in, the door swings shut, the dial turns and the lamp goes green. */
export function protect(k: Kit): Model {
  const root = new THREE.Group();
  const W = 0.95, H = 0.9, D = 0.85;
  // the body: a heavy shell on a plinth, a recessed front frame, a seam, feet, a name plate on top
  root.add(
    at(k.box(W, 0.06, D - 0.04, 0.02, "black"), 0, 0.025, 0),
    at(k.box(W, H, D, 0.07, "graphite"), 0, 0.06, 0),
    at(k.box(W - 0.1, H - 0.1, 0.03, 0.03, "black"), 0, 0.11, D / 2 - 0.012),
    at(k.seam(W, D, 0.07), 0, 0.12, 0),
    at(k.feet(W, D, 0.09, 0.045), 0, 0.05, 0),
    at(k.plate(0.3, 0.07, "NOPLOAD", "brass"), -0.18, H + 0.06, 0.18),
  );
  root.add(at(k.page(0.4, 0.5, "contract"), 0, 0.22, 0.05));
  // hinge barrels on the left
  for (const y of [0.28, 0.72]) root.add(at(k.cyl(0.03, 0.03, 0.14, "chrome", 24), -0.43, 0.06 + y - 0.07, D / 2 + 0.03));
  const door = at(new THREE.Group(), -0.42, 0.13, D / 2 + 0.02);
  // a thick door with a raised inner panel and four bolt heads
  door.add(at(k.box(0.8, 0.74, 0.08, 0.035, "accent"), 0.42, 0, 0));
  door.add(at(k.box(0.62, 0.56, 0.02, 0.03, "accent"), 0.42, 0.09, 0.075));
  for (const [x, y] of [[0.09, 0.05], [0.75, 0.05], [0.09, 0.69], [0.75, 0.69]]) door.add(at(k.screw(0.022), x, y, 0.08, Math.PI / 2));
  // the combination dial: a chrome knob with a grip ring, in a ring of ticks
  const dialSeat = at(new THREE.Group(), 0.3, 0.42, 0.095);
  dialSeat.add(at(k.cyl(0.13, 0.13, 0.008, "black", 48), 0, 0, 0, Math.PI / 2));
  for (let a = 0; a < 24; a++) {
    const ang = (a / 24) * Math.PI * 2, L = a % 6 === 0 ? 0.03 : 0.016;
    dialSeat.add(at(k.box(0.006, L, 0.004, 0.001, "white", 1), Math.sin(ang) * 0.115, Math.cos(ang) * 0.115, 0.006, 0, 0, -ang));
  }
  const dial = new THREE.Group();
  dial.add(at(k.cyl(0.085, 0.09, 0.05, "chrome", 48), 0, 0, 0.004, Math.PI / 2), at(k.torus(0.088, 0.008, "metal"), 0, 0, 0.03), at(k.box(0.012, 0.05, 0.012, 0.004, "black"), 0, 0.05, 0.058));
  dialSeat.add(dial);
  door.add(dialSeat);
  // a three-spoke handle wheel
  const wheel = at(new THREE.Group(), 0.62, 0.42, 0.1);
  wheel.add(at(k.cyl(0.035, 0.035, 0.05, "chrome", 24), 0, 0, 0, Math.PI / 2));
  for (let a = 0; a < 3; a++) {
    const sp = new THREE.Group();
    sp.add(at(k.rod(0.011, 0.13, "chrome"), 0.065, 0, 0), at(k.sphere(0.02, "chrome"), 0.13, 0, 0));
    // at() sets the rotation, so the spoke's angle goes in its call
    wheel.add(at(sp, 0, 0, 0.04, 0, 0, (a / 3) * Math.PI * 2 + 0.3));
  }
  wheel.add(at(k.torus(0.13, 0.009, "chrome"), 0, 0, 0.04));
  door.add(wheel);
  root.add(door);
  const lamp = at(k.led("ledRed", 0.022), 0.33, H + 0.065, 0.3);
  const lampOk = at(k.led("ledGreen", 0.022), 0.33, H + 0.065, 0.3);
  root.add(lamp, lampOk);
  return {
    root,
    update(p) {
      door.rotation.y = mix(-1.6, 0, easeInOut(seg(p, 0.1, 0.5)));
      dial.rotation.z = easeInOut(seg(p, 0.5, 0.75)) * Math.PI * 2.5;
      wheel.rotation.z = -easeInOut(seg(p, 0.75, 0.88)) * 1.2;
      lampOk.visible = p > 0.86;
      lamp.visible = !lampOk.visible;
    },
    view: { yaw: -0.5, pitch: 0.28 },
  };
}

/** Unlock: a padlock on the document. The key turns, the shackle springs up and the lock comes away. */
export function unlock(k: Kit): Model {
  const root = new THREE.Group();
  root.add(at(group(k.sheet(0.62, 0.86, "contract")), 0, 0, 0));
  const lock = at(new THREE.Group(), 0, 0.0, 0.05);
  lock.add(at(k.box(0.42, 0.36, 0.16, 0.06, "accent"), 0, 0, 0), at(k.cyl(0.03, 0.03, 0.02, "black"), 0, 0.15, 0.08, Math.PI / 2));
  const shackle = at(k.torus(0.13, 0.03, "chrome", Math.PI), 0, 0.36, 0);
  const legL = at(k.cyl(0.03, 0.03, 0.12, "chrome"), -0.13, 0.26, 0);
  const legR = at(k.cyl(0.03, 0.03, 0.12, "chrome"), 0.13, 0.26, 0);
  const sh = group(shackle, legL, legR);
  lock.add(sh);
  const key = at(new THREE.Group(), 0, 0.15, 0.1);
  key.add(at(k.box(0.025, 0.025, 0.16, 0.005, "brass"), 0, 0, 0.08), at(k.torus(0.05, 0.015, "brass"), 0, 0, 0.2));
  lock.add(key);
  root.add(lock);
  // detail: a hardened shackle collar, a keyway with a brass cylinder, rivets, a blotter under the page
  lock.add(at(k.box(0.44, 0.04, 0.18, 0.02, "metal"), 0, 0.33, 0), at(k.cyl(0.05, 0.05, 0.012, "brass", 32), 0, 0.15, 0.08, Math.PI / 2));
  for (const [x, y] of [[-0.16, 0.05], [0.16, 0.05], [-0.16, 0.28], [0.16, 0.28]]) lock.add(at(k.screw(0.012), x, y, 0.08, Math.PI / 2));
  key.add(at(k.box(0.025, 0.04, 0.02, 0.004, "brass"), 0, -0.02, 0.03), at(k.box(0.025, 0.03, 0.02, 0.004, "brass"), 0, -0.018, 0.07));
  root.add(at(k.box(1.3, 0.04, 1.2, 0.02, "graphite"), 0, -0.045, 0), at(k.blotter(1.3, 1.2), 0, -0.004, 0));
  return {
    root,
    update(p) {
      key.position.z = mix(0.35, 0.1, ease(seg(p, 0.05, 0.3)));
      key.rotation.z = easeInOut(seg(p, 0.3, 0.5)) * Math.PI / 2;
      sh.position.y = ease(seg(p, 0.5, 0.65)) * 0.14;
      sh.rotation.y = ease(seg(p, 0.6, 0.75)) * 1.2;
      const away = easeInOut(seg(p, 0.75, 1));
      lock.position.set(away * 0.7, away * 0.15, 0.05 + away * 0.2);
      lock.rotation.z = -away * 0.4;
    },
    view: { yaw: -0.35, pitch: 0.35 },
  };
}

/** Redact: an ink roller passes over the private lines and leaves solid black bars. */
export function redact(k: Kit): Model {
  const root = new THREE.Group();
  root.add(at(k.box(1.3, 0.04, 1.2, 0.02, "graphite"), 0, 0, 0), at(group(k.sheet(0.62, 0.86, "letter")), 0, 0.04, 0));
  const rows = [[-0.08, -0.2, 0.32], [0.06, -0.05, 0.36], [-0.04, 0.16, 0.42]];
  const bars = rows.map(([x, z, w]) => { const b = at(k.box(w, 0.004, 0.03, 0.002, "black"), x, 0.044, z); root.add(b); return { b, x, w }; });
  const roller = new THREE.Group();
  roller.add(at(k.rod(0.04, 0.16, "rubber"), 0, 0.04, 0, 0, Math.PI / 2), at(k.box(0.03, 0.02, 0.24, 0.01, "chrome"), 0, 0.06, 0.12), at(k.cyl(0.025, 0.025, 0.22, "accent"), 0, 0.08, 0.32, Math.PI / 2.6));
  root.add(roller);
  // detail: a blotter, an ink tray with black ink, a tray of the roller's spare sleeve
  root.add(at(k.blotter(1.3, 1.2), 0, 0.041, 0), at(k.box(0.3, 0.03, 0.2, 0.02, "metal"), 0.45, 0.04, -0.45), at(k.box(0.26, 0.004, 0.16, 0.01, "black"), 0.45, 0.07, -0.45));
  return {
    root,
    update(p) {
      let pos = new THREE.Vector3(0.5, 0.05, -0.5);
      bars.forEach(({ b, x, w }, i) => {
        const a = easeInOut(seg(p, 0.08 + i * 0.3, 0.32 + i * 0.3));
        b.scale.x = Math.max(0.001, a);
        b.position.x = x - w / 2 + (w * a) / 2;
        b.visible = a > 0.001;
        if (p >= 0.08 + i * 0.3) pos = new THREE.Vector3(x - w / 2 + w * a, 0.05, rows[i][1]);
      });
      roller.position.copy(pos);
    },
    view: { yaw: -0.35, pitch: 0.75 },
  };
}

/** Compare: two versions on a light table slide over each other; the changed lines light up. */
export function compare(k: Kit): Model {
  const root = new THREE.Group();
  root.add(at(k.box(1.6, 0.14, 1.1, 0.04, "graphite"), 0, 0, 0));
  const lit = at(k.box(1.48, 0.01, 0.98, 0.004, k.own(new THREE.MeshBasicMaterial({ color: 0xf6f9ff }))), 0, 0.14, 0);
  lit.userData.noShadow = true;
  root.add(lit);
  const a = group(k.sheet(0.55, 0.78, "letter"));
  const b = group(k.sheet(0.55, 0.78, "contract"));
  root.add(a, b);
  const marks = [[-0.05, -0.12], [0.08, 0.15]].map(([x, z]) => { const m = at(k.box(0.3, 0.003, 0.035, 0.002, k.own(new THREE.MeshBasicMaterial({ color: k.accent, transparent: true, opacity: 0.55 }))), x, 0.162, z); root.add(m); return m; });
  // detail: a frosted panel edge, corner clamps, a dimmer knob, feet
  for (const [x, z] of [[-0.74, -0.49], [0.74, -0.49], [-0.74, 0.49], [0.74, 0.49]]) root.add(at(k.box(0.08, 0.02, 0.08, 0.015, "metal"), x, 0.14, z));
  root.add(at(k.cyl(0.04, 0.045, 0.04, "chrome", 32), 0.7, 0.07, 0.56, Math.PI / 2), at(k.feet(1.6, 1.1, 0.1, 0.035), 0, 0.02, 0), at(k.plate(0.26, 0.05, "NOPLOAD", "metal"), -0.5, 0.07, 0.551, Math.PI / 2));
  return {
    root,
    update(p) {
      const s = easeInOut(seg(p, 0.1, 0.6));
      a.position.set(mix(-0.36, 0, s), 0.152, 0);
      b.position.set(mix(0.36, 0, s), 0.157, 0);
      fade(b, mix(1, 0.55, s));
      marks.forEach((m, i) => (m.visible = p > 0.65 + i * 0.12));
    },
    view: { yaw: -0.35, pitch: 0.7 },
  };
}

/** Sanitise: the page passes through a clean-room box under violet light; the hidden-data flecks are gone when it comes out. */
export function sanitize(k: Kit): Model {
  const root = new THREE.Group();
  root.add(at(k.box(2.0, 0.08, 0.8, 0.03, "graphite"), 0, 0, 0));
  const box = at(k.box(0.8, 0.5, 0.78, 0.06, "body"), 0, 0.08, 0);
  const win = at(k.box(0.6, 0.3, 0.01, 0.01, k.own(new THREE.MeshBasicMaterial({ color: 0x8b6cff }))), 0, 0.2, 0.395);
  win.userData.noShadow = true;
  root.add(box, win, at(k.box(0.82, 0.04, 0.8, 0.02, "accent"), 0, 0.56, 0));
  const page = group(k.sheet(0.5, 0.65, "letter"));
  const flecks = new THREE.Group();
  for (let i = 0; i < 9; i++) flecks.add(at(k.box(0.04, 0.012, 0.04, 0.01, "ledRed"), -0.2 + (i % 3) * 0.2, 0.006, -0.25 + Math.floor(i / 3) * 0.25));
  page.add(flecks);
  root.add(page);
  // detail: brush curtains at the openings, a status panel, vents, screws, feet
  for (const x of [-0.41, 0.41]) for (let i = 0; i < 10; i++) root.add(at(k.box(0.01, 0.12, 0.06, 0.003, "black", 1), x, 0.08, -0.27 + i * 0.06));
  root.add(at(k.vents(8, 0.02, 0.12, 0.045), 0, 0.6, -0.15), at(k.led("ledGreen", 0.016), 0.3, 0.601, 0.3), at(k.button(0.022, "graphite"), 0.22, 0.6, 0.3));
  for (const [x, y] of [[-0.35, 0.12], [0.35, 0.12], [-0.35, 0.48], [0.35, 0.48]]) root.add(at(k.screw(0.012), x, y, 0.392, Math.PI / 2));
  root.add(at(k.feet(2.0, 0.8, 0.12, 0.035), 0, 0.02, 0));
  return {
    root,
    update(p) {
      const x = mix(-0.75, 0.75, easeInOut(seg(p, 0.05, 0.95)));
      page.position.set(x, 0.085, 0);
      flecks.visible = x < 0;
    },
    view: { yaw: -0.35, pitch: 0.45 },
  };
}

/** Check signatures: a magnifier passes over the signed page and the seal turns to a green tick. */
export function verify(k: Kit): Model {
  const root = new THREE.Group();
  root.add(at(k.box(1.3, 0.04, 1.2, 0.02, "graphite"), 0, 0, 0), at(group(k.sheet(0.62, 0.86, "signed")), 0, 0.04, 0));
  const seal = at(k.cyl(0.08, 0.08, 0.012, "accent"), 0.18, 0.042, 0.28);
  const tick = at(k.cyl(0.08, 0.08, 0.014, "ledGreen"), 0.18, 0.042, 0.28);
  root.add(seal, tick);
  const loupe = new THREE.Group();
  loupe.add(at(k.torus(0.14, 0.02, "graphite"), 0, 0, 0, Math.PI / 2), at(k.cyl(0.13, 0.13, 0.01, "glass"), 0, -0.005, 0), at(k.cyl(0.025, 0.025, 0.32, "accent"), 0.22, 0, 0.12, Math.PI / 2, 0, -1.0));
  root.add(loupe);
  // detail: a blotter, a ribboned seal edge, a knurled grip on the loupe
  root.add(at(k.blotter(1.3, 1.2), 0, 0.041, 0));
  for (let i = 0; i < 16; i++) { const a = (i / 16) * Math.PI * 2; root.add(at(k.box(0.025, 0.012, 0.012, 0.004, "accent", 1), 0.18 + Math.cos(a) * 0.09, 0.042, 0.28 + Math.sin(a) * 0.09, 0, -a, 0)); }
  loupe.add(at(k.torus(0.03, 0.006, "chrome"), 0.12, 0, 0.05, Math.PI / 2, 0, -1.0));
  return {
    root,
    update(p) {
      const s = easeInOut(seg(p, 0.05, 0.7));
      loupe.position.set(mix(-0.25, 0.18, s), 0.18 + bump(s, 0, 1) * 0.04, mix(-0.25, 0.28, s));
      tick.visible = p > 0.75;
      seal.visible = !tick.visible;
    },
    view: { yaw: -0.4, pitch: 0.65 },
  };
}

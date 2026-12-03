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
  root.add(at(k.box(0.95, 0.9, 0.85, 0.06, "graphite"), 0, 0.04, 0), at(k.box(0.75, 0.7, 0.02, 0.02, "black"), 0, 0.14, 0.42));
  for (const x of [-0.38, 0.38]) root.add(at(k.box(0.12, 0.05, 0.6, 0.02, "rubber"), x, 0, 0));
  root.add(at(k.page(0.4, 0.5, "contract"), 0, 0.2, 0.1));
  const door = at(new THREE.Group(), -0.4, 0.14, 0.44);
  door.add(at(k.box(0.8, 0.72, 0.08, 0.03, "accent"), 0.4, 0, 0));
  const dial = at(new THREE.Group(), 0.45, 0.42, 0.06);
  dial.add(at(k.cyl(0.11, 0.11, 0.04, "chrome"), 0, 0, 0, Math.PI / 2), at(k.box(0.02, 0.06, 0.02, 0.005, "black"), 0, 0.07, 0.03));
  door.add(dial, at(k.box(0.05, 0.2, 0.05, 0.02, "chrome"), 0.68, 0.36, 0.06));
  root.add(door);
  const lamp = at(k.led("ledRed", 0.025), 0.35, 0.94, 0.3);
  const lampOk = at(k.led("ledGreen", 0.025), 0.35, 0.94, 0.3);
  root.add(lamp, lampOk);
  return {
    root,
    update(p) {
      door.rotation.y = mix(-1.6, 0, easeInOut(seg(p, 0.1, 0.5)));
      dial.rotation.z = easeInOut(seg(p, 0.5, 0.85)) * Math.PI * 2.5;
      lampOk.visible = p > 0.86;
      lamp.visible = !lampOk.visible;
    },
    view: { yaw: -0.5, pitch: 0.3 },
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

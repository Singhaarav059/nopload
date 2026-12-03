// Objects for the everyday kit's families, where no PDF tool's object fits:
// a receipt printer for invoices and receipts, a desk calculator for the
// calculators and converters.
import * as THREE from "three";
import { at, ease, seg, type Kit, type Model } from "../kit";

/** Business: a thermal receipt printer feeds out a printed receipt, then the tear bar lifts it. */
export function receiptPrinter(k: Kit): Model {
  const root = new THREE.Group();
  const body = new THREE.Group();
  // a squat body with a darker lid, a paper slot, a chrome tear bar, a status light and feed button
  body.add(
    at(k.box(0.86, 0.34, 0.74, 0.07, "body"), 0, 0, 0),
    at(k.box(0.88, 0.06, 0.5, 0.04, "graphite"), 0, 0.33, -0.1),
    at(k.box(0.6, 0.012, 0.05, 0.006, "black"), 0, 0.38, 0.16),
    at(k.rod(0.012, 0.62, "chrome"), 0, 0.395, 0.19),
    at(k.box(0.86, 0.02, 0.012, 0.006, "graphite"), 0, 0.12, 0.371),
    at(k.led("ledGreen"), 0.3, 0.34, 0.3),
    at(k.button(0.035, "accent"), 0.2, 0.34, 0.3),
    at(k.box(0.86, 0.02, 0.74, 0.01, "rubber"), 0, -0.01, 0),
  );
  // what makes it a manufactured thing: vents, screws, feet, a name plate and its cable
  body.add(at(k.vents(7, 0.02, 0.14, 0.04), -0.22, 0.342, 0.27), at(k.feet(0.86, 0.74, 0.1, 0.035), 0, 0, 0));
  for (const x of [-0.36, 0.36]) body.add(at(k.screw(0.016), x, 0.33, -0.31));
  body.add(at(k.plate(0.22, 0.05, "NOPLOAD", "graphite"), 0.25, 0.341, 0.17));
  const cable = new THREE.CatmullRomCurve3([new THREE.Vector3(0.25, 0.08, -0.37), new THREE.Vector3(0.28, 0.04, -0.55), new THREE.Vector3(0.5, 0.02, -0.75), new THREE.Vector3(0.9, 0.02, -0.8)]);
  body.add(new THREE.Mesh(k.own(new THREE.TubeGeometry(cable, 40, 0.018, 10)), k.m.rubber));
  root.add(body);
  // the receipt rolls out of the slot and curls toward the viewer
  const paper = new THREE.Mesh(k.own(new THREE.PlaneGeometry(0.5, 1)), k.paperMat("receipt"));
  paper.castShadow = true;
  root.add(paper);
  const led = body.children[5];
  return {
    root,
    update(p, t) {
      const f = ease(seg(p, 0.05, 0.8));
      const len = 0.06 + f * 0.86;
      paper.scale.y = Math.max(0.01, len);
      const lean = 0.18 + ease(seg(p, 0.82, 1)) * 0.22;
      paper.rotation.set(-Math.PI / 2 + 1.35 - lean, 0, 0); // tilted back from upright
      // the plane's centre sits half its length out of the slot, along its own tilt
      const a = 1.35 - lean;
      paper.position.set(0, 0.39 + Math.sin(a) * len * 0.5, 0.17 - Math.cos(a) * len * 0.5);
      led.visible = p < 0.8 ? Math.sin(t * 12) > -0.4 : true;
    },
    rest: 1,
    view: { yaw: -0.55, pitch: 0.38 },
  };
}

/** Utilities: a desk calculator; the keys press in turn and the display lights. */
export function calculator(k: Kit): Model {
  const root = new THREE.Group();
  const base = new THREE.Group();
  base.add(at(k.box(0.7, 0.08, 0.98, 0.06, "graphite"), 0, 0, 0), at(k.box(0.58, 0.02, 0.2, 0.02, "black"), 0, 0.08, -0.32));
  base.rotation.x = 0.08;
  root.add(base);
  const screen = at(k.screenFace(0.54, 0.16, "sheet"), 0, 0.105, -0.32, -Math.PI / 2);
  base.add(screen);
  const keys: THREE.Object3D[] = [];
  for (let r = 0; r < 5; r++)
    for (let c = 0; c < 4; c++) {
      const accent = c === 3 || (r === 4 && c === 2);
      const signal = r === 4 && c === 3;
      const key = at(k.box(0.115, 0.04, 0.1, 0.02, signal ? "signal" : accent ? "accent" : r === 0 ? "bodyDark" : "body"), -0.21 + c * 0.14, 0.075, -0.13 + r * 0.12);
      base.add(key);
      keys.push(key);
    }
  const order = [4, 9, 14, 7, 19, 2, 13, 19];
  // detail: a solar strip, a name plate, corner screws and rubber feet
  for (let i = 0; i < 4; i++) base.add(at(k.box(0.06, 0.006, 0.05, 0.004, "screen"), 0.06 + i * 0.065, 0.082, -0.44));
  base.add(at(k.plate(0.2, 0.04, "NOPLOAD", "graphite"), -0.15, 0.082, -0.44), at(k.feet(0.7, 0.98, 0.08, 0.03), 0, -0.02, 0));
  for (const x of [-0.31, 0.31]) for (const z of [-0.45, 0.45]) base.add(at(k.screw(0.012), x, 0.081, z));
  return {
    root,
    update(p) {
      keys.forEach((key) => (key.position.y = 0.075));
      const i = Math.min(order.length - 1, Math.floor(p * order.length));
      const f = p * order.length - i;
      if (p < 1) keys[order[i]].position.y = 0.075 - Math.sin(Math.min(1, f * 2) * Math.PI) * 0.025;
      screen.visible = p > 0.05;
    },
    view: { yaw: -0.35, pitch: 0.75 },
  };
}

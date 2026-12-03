// Convert to and from PDF: a machine for each kind of file the page turns into.
import * as THREE from "three";
import { at, bump, ease, easeIn, easeInOut, fade, group, mix, seg, type Doc, type Kit, type Model } from "../kit";

/** a page coming out of a slot along +z, curling as it leaves */
function outFeed(k: Kit, doc: Doc, w: number, d: number) {
  const s = k.sheet(w, d, doc, 0.04);
  const g = group(s);
  return { g, s };
}

/** an office laser printer: paper tray at the back, page out the front */
function officePrinter(k: Kit, docIn: Doc, docOut: Doc, wide = false): Model {
  const root = new THREE.Group();
  const W = wide ? 1.8 : 1.2;
  root.add(at(k.box(W, 0.55, 0.9, 0.08, "body"), 0, 0, 0));
  root.add(at(k.box(W - 0.1, 0.06, 0.82, 0.04, "graphite"), 0, 0.55, 0));
  root.add(at(k.box(W * 0.6, 0.02, 0.5, 0.01, "bodyDark"), 0, 0.3, 0.6, -0.08));
  root.add(at(k.box(W * 0.7, 0.03, 0.04, 0.01, "black"), 0, 0.36, 0.45));
  const panel = at(k.box(0.36, 0.04, 0.16, 0.02, "graphite"), W / 2 - 0.25, 0.58, 0.33, -0.3);
  const scr = at(k.screenFace(0.18, 0.08, "web"), W / 2 - 0.28, 0.613, 0.335, -Math.PI / 2 - 0.3);
  root.add(panel, scr, at(k.led("ledGreen"), W / 2 - 0.12, 0.6, 0.36));
  const tray = at(k.stack(W * 0.5, 0.6, 6, docIn), 0, 0.62, -0.25, 0.5);
  root.add(at(k.box(W * 0.56, 0.02, 0.66, 0.01, "bodyDark"), 0, 0.6, -0.27, 0.5), tray);
  const out = outFeed(k, docOut, W * 0.5, 0.7);
  root.add(out.g);
  const accentLine = at(k.box(W - 0.02, 0.025, 0.02, 0.01, "accent"), 0, 0.48, 0.451);
  root.add(accentLine);
  // detail: a seam, vents on the side of the lid, a front cassette with a finger slot, feet and a plate
  root.add(at(k.seam(W, 0.9, 0.08), 0, 0.2, 0), at(k.box(W * 0.8, 0.14, 0.02, 0.03, "bodyDark"), 0, 0.05, 0.445), at(k.box(0.22, 0.03, 0.02, 0.015, "graphite"), 0, 0.16, 0.457));
  root.add(at(k.vents(6, 0.02, 0.14, 0.045), -W / 2 + 0.22, 0.611, 0.2), at(k.feet(W, 0.9, 0.1, 0.035), 0, 0.02, 0), at(k.plate(0.24, 0.05, "NOPLOAD", "graphite"), -W / 2 + 0.3, 0.42, 0.451, Math.PI / 2));
  return {
    root,
    update(p) {
      const f = easeInOut(seg(p, 0.15, 0.9));
      out.g.position.set(0, mix(0.38, 0.33, f), mix(0.1, 0.78, f));
      out.g.visible = f > 0.01;
      tray.scale.y = 1 - f * 0.3;
    },
    view: { yaw: -0.55, pitch: 0.42 },
  };
}

export const wordToPdf = (k: Kit) => officePrinter(k, "letter", "letter");
export const excelToPdf = (k: Kit) => {
  // a wide-format plotter for spreadsheets: long sheet, gridded
  const root = new THREE.Group();
  for (const x of [-0.9, 0.9]) root.add(at(k.box(0.08, 0.7, 0.4, 0.03, "graphite"), x, 0, 0), at(k.box(0.36, 0.04, 0.5, 0.02, "graphite"), x, 0, 0));
  root.add(at(k.box(2.0, 0.26, 0.42, 0.08, "body"), 0, 0.7, 0));
  root.add(at(k.box(1.9, 0.03, 0.03, 0.01, "accent"), 0, 0.8, 0.22));
  const head = at(k.box(0.16, 0.1, 0.1, 0.03, "graphite"), 0, 0.74, 0.24);
  root.add(head);
  const sheet = new THREE.Mesh(k.own(new THREE.PlaneGeometry(1.4, 1.0)), k.paperMat("sheet"));
  sheet.rotation.x = -0.25;
  root.add(sheet);
  // detail: casters on the legs, a cross brace, an ink cartridge bay, end caps and a plate
  for (const x of [-0.9, 0.9]) for (const z of [-0.2, 0.2]) root.add(at(k.sphere(0.035, "rubber"), x, 0.0, z));
  root.add(at(k.rod(0.018, 1.8, "metal"), 0, 0.25, -0.12), at(k.box(0.36, 0.06, 0.02, 0.02, "graphite"), 0.65, 0.86, 0.212), at(k.led("ledGreen", 0.014), 0.86, 0.962, 0.15));
  for (const x of [-1.0, 1.0]) root.add(at(k.box(0.06, 0.3, 0.44, 0.04, "graphite"), x, 0.68, 0));
  root.add(at(k.plate(0.26, 0.05, "NOPLOAD", "graphite"), -0.6, 0.85, 0.212, Math.PI / 2));
  return {
    root,
    update(p: number) {
      const f = easeInOut(seg(p, 0.1, 0.95));
      sheet.scale.y = Math.max(0.01, f);
      sheet.position.set(0, 0.72 - f * 0.48, 0.25 + f * 0.12);
      head.position.x = Math.sin(p * 30) * 0.8;
    },
    view: { yaw: -0.35, pitch: 0.3 },
  } as Model;
};

/** PowerPoint to PDF: a slide projector throws the slide onto a screen; the screen's picture becomes a page. */
export function pptToPdf(k: Kit): Model {
  const root = new THREE.Group();
  const proj = at(new THREE.Group(), -0.7, 0, 0.3);
  proj.add(at(k.box(0.5, 0.2, 0.4, 0.06, "graphite"), 0, 0, 0), at(k.cyl(0.07, 0.08, 0.14, "black"), 0.28, 0.08, 0, 0, 0, -Math.PI / 2), at(k.cyl(0.22, 0.22, 0.06, "accent"), 0, 0.2, 0));
  root.add(proj);
  root.add(at(k.cyl(0.02, 0.02, 1.1, "metal"), 0.75, 0, -0.2), at(k.box(0.7, 0.04, 0.04, 0.02, "graphite"), 0.75, 1.1, -0.2));
  const screen = at(k.screenFace(0.66, 0.42, "slides"), 0.75, 0.82, -0.18);
  root.add(at(k.box(0.7, 0.46, 0.01, 0.005, "white"), 0.75, 0.6, -0.2), screen);
  const beamGeo = k.own(new THREE.ConeGeometry(0.4, 1.4, 4, 1, true));
  beamGeo.rotateZ(Math.PI / 2);
  beamGeo.rotateX(Math.PI / 4);
  const beam = new THREE.Mesh(beamGeo, k.own(new THREE.MeshBasicMaterial({ color: k.accent, transparent: true, opacity: 0.08, side: THREE.DoubleSide, depthWrite: false })));
  beam.userData.noShadow = true;
  root.add(at(beam, 0.08, 0.55, 0.05, 0, -0.35, 0.18));
  const page = group(k.sheet(0.6, 0.38, "slides"));
  root.add(page);
  // detail: projector vents, a focus ring, feet; a screen case at the top and a tripod foot for the stand
  proj.add(at(k.vents(5, 0.018, 0.12, 0.04), -0.1, 0.201, 0.08), at(k.torus(0.075, 0.008, "metal"), 0.32, 0.08, 0, 0, Math.PI / 2), at(k.feet(0.5, 0.4, 0.07, 0.025), 0, 0.02, 0));
  for (let a = 0; a < 3; a++) root.add(at(k.box(0.3, 0.02, 0.03, 0.01, "metal"), 0.75 + Math.cos(a * 2.1) * 0.13, 0.01, -0.2 + Math.sin(a * 2.1) * 0.13, 0, -a * 2.1, 0));
  return {
    root,
    update(p) {
      fade(screen, ease(seg(p, 0.05, 0.3)));
      (beam.material as THREE.MeshBasicMaterial).opacity = 0.1 * bump(p, 0.02, 0.7);
      const f = ease(seg(p, 0.55, 0.95));
      page.position.set(mix(0.75, 0.2, f), mix(0.82, 0.01, f), mix(-0.15, 0.55, f));
      page.rotation.x = mix(Math.PI / 2, 0, f);
      page.visible = f > 0.01;
      proj.children[2].rotation.y = p * 3;
    },
    view: { yaw: -0.25, pitch: 0.3 },
  };
}

/** JPG to PDF: a photo printer takes the picture and feeds out a page with it set on. */
export function jpgToPdf(k: Kit): Model {
  const root = new THREE.Group();
  root.add(at(k.box(0.8, 0.32, 0.6, 0.12, "white"), 0, 0, 0));
  root.add(at(k.box(0.5, 0.02, 0.03, 0.01, "black"), 0, 0.2, 0.3));
  root.add(at(k.box(0.8, 0.04, 0.6, 0.02, "accent"), 0, 0, 0));
  const photo = at(group(k.sheet(0.36, 0.26, "photo")), 0, 0.33, -0.1);
  root.add(photo);
  const out = group(k.sheet(0.5, 0.7, "photo"));
  const frame = at(k.box(0.56, 0.002, 0.76, 0.001, "paper"), 0, -0.002, 0);
  out.add(frame);
  root.add(out);
  // detail: a paper cassette, a small screen and buttons on top, a seam, feet
  root.add(at(k.box(0.5, 0.06, 0.04, 0.02, "bodyDark"), 0, 0.04, 0.3), at(k.box(0.18, 0.006, 0.12, 0.01, "screen"), 0.22, 0.32, 0.05), at(k.button(0.02), 0.22, 0.32, 0.17), at(k.button(0.02, "graphite"), 0.3, 0.32, 0.17));
  root.add(at(k.seam(0.8, 0.6, 0.12), 0, 0.16, 0), at(k.feet(0.8, 0.6, 0.08, 0.03), 0, 0.02, 0));
  return {
    root,
    update(p) {
      const inn = ease(seg(p, 0.05, 0.35));
      photo.position.set(0, mix(0.6, 0.33, inn), mix(-0.1, 0.05, ease(seg(p, 0.35, 0.5))));
      photo.visible = p < 0.5;
      const f = easeInOut(seg(p, 0.5, 0.95));
      out.position.set(0, 0.2 - f * 0.19, mix(0.3, 0.75, f));
      out.visible = f > 0.01;
    },
    view: { yaw: -0.5, pitch: 0.5 },
  };
}

/** HTML to PDF: a monitor with the web page; a printed page slides out under it. */
export function htmlToPdf(k: Kit): Model {
  const root = new THREE.Group();
  root.add(at(k.box(0.5, 0.03, 0.34, 0.02, "metal"), 0, 0, -0.2), at(k.box(0.08, 0.4, 0.05, 0.02, "metal"), 0, 0.03, -0.3));
  root.add(at(k.box(1.3, 0.82, 0.05, 0.03, "graphite"), 0, 0.38, -0.25));
  const face = at(k.screenFace(1.22, 0.74, "web"), 0, 0.79, -0.222);
  root.add(face);
  const page = group(k.sheet(0.6, 0.85, "web"));
  root.add(page);
  // detail: thin bezel, a chin with a light, a cable through the stand, a keyboard in front
  root.add(at(k.box(1.3, 0.05, 0.052, 0.025, "black"), 0, 0.38, -0.25), at(k.led("ledGreen", 0.01), 0.55, 0.405, -0.222));
  root.add(at(k.box(0.9, 0.025, 0.28, 0.02, "metal"), 0, 0, 0.35));
  for (let r = 0; r < 4; r++) for (let c = 0; c < 13; c++) root.add(at(k.box(0.055, 0.012, 0.05, 0.01, "white", 2), -0.39 + c * 0.065, 0.025, 0.25 + r * 0.06));
  return {
    root,
    update(p) {
      const f = easeInOut(seg(p, 0.2, 0.95));
      page.position.set(mix(0, 0.15, f), 0.002, mix(-0.2, 0.55, f));
      page.rotation.y = mix(0, -0.12, f);
      page.visible = f > 0.02;
      fade(page, f);
    },
    view: { yaw: -0.45, pitch: 0.3 },
  };
}

/** PDF to Word: the page slides into a laptop and opens there as an editable document with a cursor. */
export function pdfToWord(k: Kit): Model {
  const root = new THREE.Group();
  root.add(at(k.box(1.3, 0.04, 0.9, 0.03, "metal"), 0, 0, 0.1));
  root.add(at(k.box(1.1, 0.004, 0.5, 0.002, "graphite"), 0, 0.04, 0.0));
  const lid = at(new THREE.Group(), 0, 0.04, -0.33);
  lid.add(at(k.box(1.3, 0.85, 0.03, 0.03, "metal"), 0, 0, 0));
  const face = at(k.screenFace(1.18, 0.74, "letter"), 0, 0.43, 0.017);
  const cursor = at(k.box(0.006, 0.05, 0.003, 0.001, "ledAccent"), 0.1, 0.55, 0.02);
  lid.add(face, cursor);
  lid.rotation.x = -0.18;
  root.add(lid);
  const page = group(k.sheet(0.5, 0.7, "letter"));
  root.add(page);
  // detail: a keyboard and trackpad on the deck, rubber feet, a camera dot on the lid
  for (let r = 0; r < 5; r++) for (let c = 0; c < 14; c++) root.add(at(k.box(0.06, 0.008, 0.055, 0.01, "black", 2), -0.5 + c * 0.077, 0.04, -0.17 + r * 0.068));
  root.add(at(k.box(0.36, 0.003, 0.2, 0.02, "bodyDark"), 0, 0.04, 0.38), at(k.feet(1.3, 0.9, 0.08, 0.02), 0, 0.012, 0.1));
  return {
    root,
    update(p, t) {
      const f = easeInOut(seg(p, 0.05, 0.55));
      page.position.set(0, mix(0.05, 0.4, f), mix(0.85, -0.3, f));
      page.rotation.x = mix(0, Math.PI / 2 - 0.18, f);
      page.visible = f < 0.98;
      fade(face, ease(seg(p, 0.5, 0.75)));
      cursor.visible = p > 0.75 && Math.floor(t * 2) % 2 === 0;
      cursor.position.x = 0.1 + seg(p, 0.75, 1) * 0.3;
    },
    view: { yaw: -0.4, pitch: 0.35 },
  };
}

/** PDF to Excel: an adding machine reads the page and prints its table onto a paper roll. */
export function pdfToExcel(k: Kit): Model {
  const root = new THREE.Group();
  root.add(at(k.box(1.0, 0.24, 0.8, 0.08, "body"), 0, 0, 0));
  for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) root.add(at(k.box(0.12, 0.04, 0.1, 0.02, c === 3 ? "accent" : "graphite"), -0.27 + c * 0.16, 0.24, 0.0 + r * 0.12));
  root.add(at(k.rod(0.09, 0.5, "paper"), 0, 0.34, -0.32));
  const tape = new THREE.Mesh(k.own(new THREE.PlaneGeometry(0.44, 1)), k.paperMat("sheet"));
  root.add(tape);
  const page = group(k.sheet(0.5, 0.7, "invoice"));
  root.add(at(page, -0.95, 0.002, 0.2, 0, 0.2));
  // detail: a display window, a crank handle, the paper roll's spindle caps, a seam and feet
  root.add(at(k.box(0.5, 0.08, 0.02, 0.02, "screen"), 0, 0.12, 0.401), at(k.seam(1.0, 0.8, 0.08), 0, 0.08, 0), at(k.feet(1.0, 0.8, 0.08, 0.03), 0, 0.02, 0));
  root.add(at(k.box(0.04, 0.24, 0.04, 0.015, "chrome"), 0.53, 0.14, 0.1), at(k.sphere(0.04, "accent"), 0.56, 0.38, 0.1));
  for (const x of [-0.27, 0.27]) root.add(at(k.cyl(0.05, 0.05, 0.02, "chrome"), x, 0.34, -0.32, 0, 0, Math.PI / 2));
  return {
    root,
    update(p) {
      const f = ease(seg(p, 0.1, 0.95));
      tape.scale.y = Math.max(0.01, f * 0.9);
      tape.position.set(0, 0.42 + f * 0.45, -0.36);
      tape.rotation.x = -0.15;
    },
    view: { yaw: -0.45, pitch: 0.35 },
  };
}

/** PDF to PowerPoint: the page turns into slides that drop into a projector's round carousel. */
export function pdfToPpt(k: Kit): Model {
  const root = new THREE.Group();
  root.add(at(k.box(0.9, 0.2, 0.6, 0.08, "graphite"), 0, 0, 0));
  const carousel = at(new THREE.Group(), 0, 0.2, 0);
  carousel.add(at(k.cyl(0.42, 0.42, 0.1, "accent"), 0, 0, 0), at(k.cyl(0.12, 0.12, 0.12, "black"), 0, 0, 0));
  const slides = Array.from({ length: 10 }, (_, i) => {
    const a = (i / 10) * Math.PI * 2;
    const s = at(k.page(0.12, 0.1, "slides"), Math.cos(a) * 0.3, 0.07, Math.sin(a) * 0.3, 0, -a + Math.PI / 2);
    carousel.add(s);
    return s;
  });
  root.add(carousel, at(k.cyl(0.07, 0.08, 0.16, "black"), 0.48, 0.08, 0, 0, 0, -Math.PI / 2));
  const page = group(k.sheet(0.5, 0.7, "slides"));
  root.add(page);
  // detail: slide frames in the carousel ring, a lens ring, vents and feet on the projector base
  root.add(at(k.vents(6, 0.018, 0.12, 0.04), -0.15, 0.201, 0.2), at(k.torus(0.08, 0.01, "metal"), 0.56, 0.08, 0, 0, Math.PI / 2), at(k.feet(0.9, 0.6, 0.08, 0.03), 0, 0.02, 0));
  return {
    root,
    update(p) {
      const f = ease(seg(p, 0, 0.35));
      page.position.set(-1.0, 0.002, 0.25);
      fade(page, 1 - seg(p, 0.3, 0.5));
      slides.forEach((s, i) => (s.visible = p > 0.3 + i * 0.06));
      carousel.rotation.y = p * Math.PI * 1.5;
      void f;
    },
    view: { yaw: -0.4, pitch: 0.5 },
  };
}

/** Chat with PDF: a smart speaker beside the page; questions and answers rise as bubbles. */
export function chat(k: Kit): Model {
  const root = new THREE.Group();
  const speaker = at(new THREE.Group(), 0.45, 0, -0.05);
  speaker.add(at(k.cyl(0.22, 0.24, 0.55, "graphite"), 0, 0, 0), at(k.cyl(0.22, 0.22, 0.02, "black"), 0, 0.55, 0), at(k.torus(0.18, 0.012, "ledAccent"), 0, 0.565, 0, Math.PI / 2), at(k.torus(0.2205, 0.006, "black"), 0, 0.12, 0, Math.PI / 2), at(k.torus(0.2235, 0.006, "black"), 0, 0.2, 0, Math.PI / 2), at(k.button(0.03, "graphite"), 0.08, 0.565, 0.08), at(k.button(0.03, "graphite"), -0.08, 0.565, 0.08));
  root.add(speaker, at(group(k.sheet(0.55, 0.77, "letter")), -0.35, 0, 0.1, 0, 0.15));
  const bubbles = [0, 1, 2].map((i) => {
    // a speech card: rounded body, a tail toward whoever speaks, two lines of text
    const b = new THREE.Group();
    const w = 0.46 - (i % 2) * 0.1, own = i % 2 === 1, ink = own ? "white" : "graphite";
    b.add(k.box(w, 0.2, 0.05, 0.07, own ? "accent" : "white"));
    b.add(at(k.box(0.07, 0.07, 0.05, 0.015, own ? "accent" : "white"), (own ? 1 : -1) * (w / 2 - 0.08), 0.0, 0, 0, 0, Math.PI / 4));
    b.add(at(k.box(w * 0.68, 0.022, 0.006, 0.01, ink), -w * 0.06, 0.13, 0.027), at(k.box(w * 0.44, 0.022, 0.006, 0.01, ink), -w * 0.18, 0.07, 0.027));
    b.children[1].position.y = -0.02;
    root.add(b);
    return b;
  });
  // detail: a fabric wrap in rows on the speaker, a rubber foot and a mute button
  for (let i = 0; i < 10; i++) speaker.add(at(k.torus(0.2215 + i * 0.0002, 0.003, "black"), 0, 0.06 + i * 0.045, 0, Math.PI / 2));
  speaker.add(at(k.cyl(0.2, 0.2, 0.012, "rubber"), 0, -0.006, 0), at(k.button(0.022, "ledRed"), 0, 0.565, -0.12));
  return {
    root,
    update(p) {
      bubbles.forEach((b, i) => {
        const a = ease(seg(p, 0.1 + i * 0.25, 0.35 + i * 0.25));
        b.position.set(i % 2 ? 0.3 : -0.25, 0.7 + i * 0.24 - (1 - a) * 0.1, -0.1);
        b.scale.setScalar(Math.max(0.01, a));
      });
    },
    view: { yaw: -0.3, pitch: 0.25 },
  };
}

/** PDF to JPG: an instant camera photographs the page and the picture ejects. */
export function pdfToJpg(k: Kit): Model {
  const root = new THREE.Group();
  root.add(at(group(k.sheet(0.6, 0.85, "letter")), -0.5, 0, 0.2, 0, 0.2));
  const cam = at(new THREE.Group(), 0.4, 0, 0);
  cam.add(at(k.box(0.6, 0.48, 0.42, 0.08, "white"), 0, 0, 0), at(k.box(0.6, 0.12, 0.42, 0.06, "accent"), 0, 0.34, 0), at(k.cyl(0.13, 0.15, 0.1, "black"), -0.31, 0.24, 0, 0, 0, Math.PI / 2), at(k.cyl(0.08, 0.08, 0.02, "glass"), -0.37, 0.24, 0, 0, 0, Math.PI / 2), at(k.box(0.1, 0.06, 0.03, 0.01, "graphite"), 0.18, 0.46, 0.0));
  cam.rotation.y = 0.5;
  root.add(cam);
  const pic = group(k.sheet(0.34, 0.38, "letter"));
  pic.add(at(k.box(0.38, 0.003, 0.46, 0.001, "white"), 0, -0.004, 0.03));
  root.add(pic);
  const flash = at(k.sphere(0.4, k.own(new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0 }))), 0.2, 0.4, 0);
  flash.userData.noShadow = true;
  root.add(flash);
  // detail: the shutter button, a viewfinder window, a flash panel and a strap lug
  cam.add(at(k.button(0.035, "ledRed"), 0.15, 0.46, -0.12), at(k.box(0.06, 0.08, 0.1, 0.02, "black"), -0.28, 0.38, 0.12), at(k.box(0.04, 0.12, 0.2, 0.01, "glass"), -0.3, 0.36, -0.12), at(k.torus(0.03, 0.008, "metal"), 0.31, 0.3, 0.15, 0, Math.PI / 2));
  return {
    root,
    update(p) {
      (flash.material as THREE.MeshBasicMaterial).opacity = 0.5 * bump(p, 0.2, 0.3);
      const f = ease(seg(p, 0.35, 0.95));
      pic.position.set(0.4 + f * 0.25, 0.08 + (1 - f) * 0.05, 0.1 + f * 0.45);
      pic.rotation.y = 0.5 - f * 0.4;
      pic.visible = f > 0.01;
    },
    view: { yaw: -0.25, pitch: 0.35 },
  };
}

/** Summarise: pages pour into a funnel press; one short card comes out underneath. */
export function summarize(k: Kit): Model {
  const root = new THREE.Group();
  const funnelGeo = k.own(new THREE.CylinderGeometry(0.5, 0.12, 0.6, 48, 1, true));
  funnelGeo.translate(0, 0.3, 0);
  const funnel = new THREE.Mesh(funnelGeo, k.m.accent);
  (k.m.accent as THREE.MeshPhysicalMaterial).side = THREE.DoubleSide;
  root.add(at(funnel, 0, 0.55, 0), at(k.cyl(0.13, 0.13, 0.2, "graphite"), 0, 0.38, 0));
  root.add(at(k.box(0.12, 0.6, 0.12, 0.03, "metal"), -0.55, 0, 0), at(k.box(0.6, 0.06, 0.1, 0.03, "metal"), -0.27, 0.6, 0));
  root.add(at(k.box(1.0, 0.04, 0.8, 0.02, "body"), 0, 0, 0));
  const pages = Array.from({ length: 5 }, (_, i) => { const g = group(k.sheet(0.34, 0.48, (["letter", "invoice", "contract", "form", "sheet"] as const)[i])); root.add(g); return g; });
  const card = group(k.sheet(0.34, 0.2, "markdown"));
  root.add(card);
  // detail: a rolled rim on the funnel, a clamp ring and screws on the stand, feet
  root.add(at(k.torus(0.5, 0.02, "chrome"), 0, 1.15, 0, Math.PI / 2), at(k.torus(0.14, 0.02, "metal"), 0, 0.5, 0, Math.PI / 2), at(k.screw(0.016), -0.55, 0.3, 0.062, Math.PI / 2), at(k.feet(1.0, 0.8, 0.08, 0.03), 0, 0.02, 0));
  return {
    root,
    update(p) {
      pages.forEach((g, i) => {
        const a = easeIn(seg(p, 0.02 + i * 0.1, 0.35 + i * 0.1));
        g.position.set(mix(-0.2 + i * 0.1, 0, a), mix(1.5 + i * 0.12, 0.7, a), mix(-0.1 + i * 0.05, 0, a));
        g.rotation.set(0.6 + i * 0.3 + a * 2, i, 0.2 * i);
        g.visible = a < 0.98;
      });
      const f = ease(seg(p, 0.65, 0.95));
      card.position.set(0, 0.045, mix(0, 0.35, f));
      card.visible = p > 0.62;
    },
    view: { yaw: -0.4, pitch: 0.3 },
  };
}

/** Translate: a split-flap board; every flap turns over and the line reads in the other language. */
export function translate(k: Kit): Model {
  const root = new THREE.Group();
  root.add(at(k.box(1.6, 0.62, 0.16, 0.05, "graphite"), 0, 0.08, 0), at(k.box(0.1, 0.08, 0.3, 0.03, "graphite"), -0.6, 0, 0), at(k.box(0.1, 0.08, 0.3, 0.03, "graphite"), 0.6, 0, 0));
  const flaps: THREE.Group[] = [];
  for (let r = 0; r < 2; r++) for (let c = 0; c < 8; c++) {
    const f = at(new THREE.Group(), -0.63 + c * 0.18, 0.47 - r * 0.24, 0.085);
    f.add(at(k.box(0.15, 0.09, 0.012, 0.01, "black"), 0, 0, 0), at(k.box(0.15, 0.09, 0.012, 0.01, "black"), 0, -0.095, 0));
    const top = at(k.box(0.15, 0.09, 0.014, 0.01, c % 3 ? "white" : "accent"), 0, 0, 0.01);
    f.add(top);
    root.add(f);
    flaps.push(f);
  }
  // detail: a frame bezel round the flaps, screws in the corners, a clock dot row and legs feet
  root.add(at(k.box(1.62, 0.04, 0.18, 0.02, "metal"), 0, 0.7, 0), at(k.box(1.62, 0.04, 0.18, 0.02, "metal"), 0, 0.08, 0));
  for (const [x, y] of [[-0.75, 0.13], [0.75, 0.13], [-0.75, 0.65], [0.75, 0.65]]) root.add(at(k.screw(0.012), x, y, 0.082, Math.PI / 2));
  for (let i = 0; i < 3; i++) root.add(at(k.led(i === 0 ? "ledGreen" : "ledAccent", 0.01), -0.7 + i * 0.04, 0.62, 0.082, Math.PI / 2));
  return {
    root,
    update(p) {
      flaps.forEach((f, i) => {
        const a = easeInOut(seg(p, 0.05 + (i % 8) * 0.06 + Math.floor(i / 8) * 0.1, 0.25 + (i % 8) * 0.06 + Math.floor(i / 8) * 0.1));
        f.children[2].rotation.x = a * Math.PI;
        f.children[2].position.y = -a * 0.095 + (a > 0.5 ? 0 : 0);
      });
    },
    view: { yaw: -0.3, pitch: 0.2 },
  };
}

/** Read aloud: a table radio with the page on top; the dial sweeps and the speaker cone pulses. */
export function listen(k: Kit): Model {
  const root = new THREE.Group();
  root.add(at(k.box(1.3, 0.62, 0.5, 0.12, "accent"), 0, 0, 0));
  const grille = at(k.cyl(0.22, 0.22, 0.03, "graphite"), -0.3, 0.32, 0.25, Math.PI / 2);
  const cone = at(k.cyl(0.12, 0.17, 0.04, "black"), -0.3, 0.32, 0.27, Math.PI / 2);
  root.add(grille, cone, at(k.box(0.5, 0.18, 0.03, 0.03, "white"), 0.3, 0.38, 0.25));
  const needle = at(k.box(0.008, 0.14, 0.01, 0.002, "ledRed"), 0.1, 0.38, 0.27);
  root.add(needle, at(k.cyl(0.06, 0.06, 0.05, "chrome"), 0.2, 0.14, 0.26, Math.PI / 2), at(k.cyl(0.06, 0.06, 0.05, "chrome"), 0.42, 0.14, 0.26, Math.PI / 2));
  root.add(at(group(k.sheet(0.5, 0.36, "letter")), 0.0, 0.62, -0.02, 0, 0.1));
  const rings = [0, 1, 2].map((i) => { const r = at(k.torus(0.25 + i * 0.12, 0.006, "ledAccent", Math.PI * 0.8), -0.3, 0.32, 0.32, 0, 0, Math.PI * 0.1); r.userData.noShadow = true; root.add(r); return r; });
  // detail: a grille pattern, a carry handle, a dial scale, an antenna and feet
  for (let i = 0; i < 6; i++) root.add(at(k.torus(0.04 + i * 0.03, 0.004, "black"), -0.3, 0.32, 0.268));
  root.add(at(k.box(0.7, 0.04, 0.06, 0.02, "graphite"), 0, 0.75, 0), at(k.box(0.04, 0.14, 0.05, 0.015, "graphite"), -0.33, 0.62, 0), at(k.box(0.04, 0.14, 0.05, 0.015, "graphite"), 0.33, 0.62, 0));
  for (let i = 0; i < 9; i++) root.add(at(k.box(0.004, i % 2 ? 0.03 : 0.05, 0.002, 0.001, "graphite", 1), 0.1 + i * 0.045, 0.44, 0.267));
  root.add(at(k.rod(0.008, 0.7, "chrome"), 0.45, 0.95, -0.15, 0, 0, 1.0), at(k.feet(1.3, 0.5, 0.1, 0.03), 0, 0.02, 0));
  return {
    root,
    update(p, t) {
      needle.position.x = mix(0.1, 0.5, ease(seg(p, 0, 0.4)));
      const on = seg(p, 0.35, 0.5);
      cone.scale.set(1, 1 + 0.25 * on * Math.abs(Math.sin(p * 40 + t * 8)), 1);
      rings.forEach((r, i) => { r.visible = on > 0 && p > 0.4 + i * 0.12; });
    },
    view: { yaw: -0.3, pitch: 0.3 },
  };
}

/** PDF/A: an archive filing cabinet. The drawer slides out, the page drops into a folder, the drawer shuts. */
export function pdfToPdfa(k: Kit): Model {
  const root = new THREE.Group();
  root.add(at(k.box(0.7, 1.3, 0.75, 0.04, "bodyDark"), 0, 0, 0));
  for (let i = 0; i < 3; i++) root.add(at(k.box(0.62, 0.36, 0.02, 0.02, "body"), 0, 0.08 + i * 0.41, 0.375), at(k.box(0.22, 0.03, 0.04, 0.01, "chrome"), 0, 0.3 + i * 0.41, 0.4));
  const drawer = new THREE.Group();
  drawer.add(at(k.box(0.62, 0.36, 0.02, 0.02, "accent"), 0, 0, 0.385), at(k.box(0.22, 0.03, 0.04, 0.01, "chrome"), 0, 0.22, 0.41), at(k.box(0.58, 0.3, 0.7, 0.01, "bodyDark"), 0, 0.02, 0.03));
  for (let i = 0; i < 6; i++) drawer.add(at(k.page(0.52, 0.28, "blank"), 0, 0.04, -0.25 + i * 0.07));
  root.add(at(drawer, 0, 0.9, 0));
  const page = k.page(0.5, 0.3, "letter");
  root.add(page);
  // detail: label holders on each drawer, a lock at the top, a plinth, feet
  for (let i = 0; i < 3; i++) root.add(at(k.box(0.16, 0.08, 0.012, 0.008, "chrome"), 0, 0.17 + i * 0.41, 0.392), at(k.box(0.12, 0.05, 0.004, 0.004, "white"), 0, 0.185 + i * 0.41, 0.396));
  root.add(at(k.cyl(0.025, 0.025, 0.02, "chrome"), 0.24, 1.22, 0.375, Math.PI / 2), at(k.box(0.72, 0.06, 0.74, 0.02, "graphite"), 0, -0.02, 0), at(k.feet(0.7, 0.75, 0.08, 0.03), 0, 0.0, 0));
  return {
    root,
    update(p) {
      const open = easeInOut(seg(p, 0.05, 0.3)) * (1 - easeInOut(seg(p, 0.75, 0.95)));
      drawer.position.z = open * 0.5;
      const d = easeIn(seg(p, 0.35, 0.7));
      page.position.set(0, mix(1.8, 0.94, d), 0.45 * open + 0.1);
      page.visible = p < 0.95 && p > 0.3;
    },
    view: { yaw: -0.55, pitch: 0.3 },
  };
}

/** PDF to Markdown: a dot-matrix printer chatters out plain text on tractor-feed paper, headings marked with #. */
export function pdfToMarkdown(k: Kit): Model {
  const root = new THREE.Group();
  root.add(at(k.box(1.3, 0.34, 0.7, 0.06, "body"), 0, 0, 0));
  root.add(at(k.box(1.1, 0.06, 0.3, 0.03, "graphite"), 0, 0.34, -0.1), at(k.rod(0.06, 1.0, "rubber"), 0, 0.4, 0.1));
  const head = at(k.box(0.12, 0.08, 0.1, 0.02, "accent"), 0, 0.42, 0.18);
  root.add(head);
  const paper = new THREE.Mesh(k.own(new THREE.PlaneGeometry(0.9, 1)), k.paperMat("markdown"));
  root.add(paper);
  // detail: a tractor feed, a front grille, power switch, feet and a plate
  for (const x of [-0.48, 0.48]) for (let i = 0; i < 6; i++) root.add(at(k.cyl(0.012, 0.012, 0.01, "black", 12), x, 0.4, 0.02 - i * 0.03));
  root.add(at(k.vents(12, 0.02, 0.1, 0.06), 0, 0.341, 0.25), at(k.box(0.06, 0.04, 0.04, 0.01, "accent"), 0.55, 0.2, 0.351), at(k.feet(1.3, 0.7, 0.1, 0.035), 0, 0.02, 0), at(k.plate(0.26, 0.05, "NOPLOAD", "graphite"), -0.4, 0.12, 0.351, Math.PI / 2));
  return {
    root,
    update(p) {
      const f = ease(seg(p, 0.05, 0.95));
      paper.scale.y = Math.max(0.01, 0.2 + f * 0.8);
      paper.position.set(0, 0.44 + (0.2 + f * 0.8) / 2 * 0.9, -0.02);
      paper.rotation.x = -0.25;
      head.position.x = Math.sin(p * 50) * 0.38;
    },
    view: { yaw: -0.4, pitch: 0.3 },
  };
}

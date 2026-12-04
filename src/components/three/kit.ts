// The parts every tool's object is built from: a small set of finishes (painted
// body, graphite, brushed and polished metal, rubber, glass, the family's
// accent, paper, lamps), rounded boxes, turned parts and sheets of paper with a
// real page printed on them. One kit per object, disposed with it.
import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";

export type Tone = { accent: string; dark: boolean };

export type Model = {
  root: THREE.Group;
  /** draw the object at progress p (0 to 1: the tool's job from start to finish) and idle time t */
  update(p: number, t: number): void;
  /** the progress shown when the object rests (a tile, reduced motion): default 1 */
  rest?: number;
  /** the poses the camera frames (default: the resting pose) */
  frameAt?: number[];
  view?: { yaw?: number; pitch?: number; zoom?: number; lift?: number };
  /** frame this part instead of the whole object (a mark frames its tile, so every mark sits at the same size) */
  bounds?: THREE.Object3D;
};

export type Doc =
  | "letter" | "invoice" | "form" | "sheet" | "slides" | "photo" | "web" | "scan" | "blank" | "redacted"
  | "signed" | "braille" | "markdown" | "grey" | "receipt" | "contract" | "tape";

// ---------- motion helpers ----------
export const clamp = (v: number, a = 0, b = 1) => Math.min(b, Math.max(a, v));
/** where p is between a and b, as 0 to 1 */
export const seg = (p: number, a: number, b: number) => clamp((p - a) / (b - a));
export const ease = (x: number) => 1 - Math.pow(1 - clamp(x), 3);
export const easeIn = (x: number) => Math.pow(clamp(x), 3);
export const easeInOut = (x: number) => { const v = clamp(x); return v < 0.5 ? 4 * v * v * v : 1 - Math.pow(-2 * v + 2, 3) / 2; };
/** up then back down over [a, b] */
export const bump = (p: number, a: number, b: number) => Math.sin(Math.PI * seg(p, a, b));
export const mix = (a: number, b: number, x: number) => a + (b - a) * x;

type Mat = "body" | "bodyDark" | "graphite" | "metal" | "chrome" | "rubber" | "glass" | "accent" | "accentSoft" | "signal" | "paper" | "black" | "wood" | "screen" | "ledGreen" | "ledAccent" | "ledRed" | "brass" | "white";

export class Kit {
  readonly m: Record<Mat, THREE.MeshPhysicalMaterial | THREE.MeshStandardMaterial | THREE.MeshBasicMaterial>;
  readonly accent: THREE.Color;
  private owned: { dispose(): void }[] = [];
  private docs = new Map<string, THREE.CanvasTexture>();

  constructor(readonly tone: Tone) {
    this.accent = new THREE.Color(tone.accent);
    const brushed = brushTexture();
    this.owned.push(brushed);
    const P = (o: THREE.MeshPhysicalMaterialParameters) => this.own(new THREE.MeshPhysicalMaterial(o));
    const S = (o: THREE.MeshStandardMaterialParameters) => this.own(new THREE.MeshStandardMaterial(o));
    // moulded and painted parts are never mirror-smooth: a faint orange peel breaks up their highlights
    const peel = this.own(surfaceNormal(48, 3, 7));
    peel.repeat.set(6, 6);
    const grain = this.own(surfaceNormal(64, 4, 19));
    grain.repeat.set(8, 8);
    const ns = (v: number) => new THREE.Vector2(v, v);
    this.m = {
      // cool neutrals only (no beige): the painted shell and its darker trim
      body: P({ color: 0xeef1f5, roughness: 0.38, clearcoat: 0.45, clearcoatRoughness: 0.28, normalMap: peel, normalScale: ns(0.063), clearcoatNormalMap: peel, clearcoatNormalScale: ns(0.045) }),
      bodyDark: P({ color: 0xc9d0da, roughness: 0.46, clearcoat: 0.25, normalMap: peel, normalScale: ns(0.063) }),
      graphite: P({ color: 0x262b33, roughness: 0.52, clearcoat: 0.3, clearcoatRoughness: 0.45, normalMap: peel, normalScale: ns(0.09), sheen: 0.15, sheenRoughness: 0.8, sheenColor: new THREE.Color(0xc8d2e0) }),
      metal: P({ color: 0xc6ccd4, metalness: 1, roughness: 0.3, roughnessMap: brushed, anisotropy: 0.6 }),
      chrome: S({ color: 0xe8ecf1, metalness: 1, roughness: 0.12 }),
      rubber: P({ color: 0x1a1d22, roughness: 0.85, normalMap: grain, normalScale: ns(0.108), sheen: 0.3, sheenRoughness: 0.7, sheenColor: new THREE.Color(0x6a7280) }),
      glass: P({ color: 0xdfe9f3, roughness: 0.05, transmission: 0, transparent: true, opacity: 0.28, clearcoat: 1, depthWrite: false }),
      // the main shell: bead-blasted anodised aluminium with only a breath of the
      // family colour; real tools are not painted toy colours
      accent: P({ color: new THREE.Color(0xb4bac2).lerp(this.accent, 0.08), metalness: 0.85, roughness: 0.4, roughnessMap: brushed, anisotropy: 0.35, clearcoat: 0.2, clearcoatRoughness: 0.5 }),
      accentSoft: P({ color: 0xdadee3, roughness: 0.5, clearcoat: 0.2, normalMap: peel, normalScale: ns(0.054) }),
      // the family colour itself, kept for small signal parts: a button, a key, a knob
      signal: P({ color: this.accent, roughness: 0.34, clearcoat: 0.7, clearcoatRoughness: 0.18, normalMap: peel, normalScale: ns(0.054), clearcoatNormalMap: peel, clearcoatNormalScale: ns(0.036) }),
      paper: P({ color: 0xffffff, roughness: 0.9, sheen: 0.2, sheenRoughness: 0.9, sheenColor: new THREE.Color(0xffffff) }),
      black: P({ color: 0x0e1014, roughness: 0.62, normalMap: grain, normalScale: ns(0.054) }),
      wood: S({ color: 0x8a6a4f, roughness: 0.7 }),
      screen: P({ color: 0x0c1118, roughness: 0.15, clearcoat: 1, emissive: 0x0c1118 }),
      ledGreen: this.own(new THREE.MeshBasicMaterial({ color: 0x31d27a })),
      ledAccent: this.own(new THREE.MeshBasicMaterial({ color: this.accent.clone().multiplyScalar(1.15) })),
      ledRed: this.own(new THREE.MeshBasicMaterial({ color: 0xff4a3a })),
      brass: S({ color: 0xc9a66b, metalness: 1, roughness: 0.3 }),
      white: P({ color: 0xf7f9fb, roughness: 0.3, clearcoat: 0.7, clearcoatRoughness: 0.2, normalMap: peel, normalScale: ns(0.045) }),
    };
  }

  own<T extends { dispose(): void }>(x: T): T {
    this.owned.push(x);
    return x;
  }

  dispose() {
    for (const o of this.owned) o.dispose();
    for (const t of this.docs.values()) t.dispose();
  }

  mat(m: Mat | THREE.Material) {
    return typeof m === "string" ? this.m[m] : m;
  }

  // ---------- parts ----------
  /** a rounded box resting on y=0, centred on x and z */
  box(w: number, h: number, d: number, r: number, m: Mat | THREE.Material, seg = 5) {
    const geo = this.own(new RoundedBoxGeometry(w, h, d, seg, Math.min(r, w / 2, h / 2, d / 2) || 0.0001));
    geo.translate(0, h / 2, 0);
    return new THREE.Mesh(geo, this.mat(m));
  }
  /** a turned part standing on y=0 */
  cyl(rTop: number, rBottom: number, h: number, m: Mat | THREE.Material, segs = 40) {
    const geo = this.own(new THREE.CylinderGeometry(rTop, rBottom, h, segs));
    geo.translate(0, h / 2, 0);
    return new THREE.Mesh(geo, this.mat(m));
  }
  /** a rod along x, centred */
  rod(r: number, len: number, m: Mat | THREE.Material, segs = 28) {
    const geo = this.own(new THREE.CylinderGeometry(r, r, len, segs));
    geo.rotateZ(Math.PI / 2);
    return new THREE.Mesh(geo, this.mat(m));
  }
  sphere(r: number, m: Mat | THREE.Material) {
    return new THREE.Mesh(this.own(new THREE.SphereGeometry(r, 32, 16)), this.mat(m));
  }
  torus(R: number, r: number, m: Mat | THREE.Material, arc = Math.PI * 2) {
    return new THREE.Mesh(this.own(new THREE.TorusGeometry(R, r, 16, 64, arc)), this.mat(m));
  }
  /** a flat lamp (always lit) */
  led(m: "ledGreen" | "ledAccent" | "ledRed", r = 0.022) {
    const l = new THREE.Mesh(this.own(new THREE.CylinderGeometry(r, r, 0.012, 20)), this.m[m]);
    l.userData.noShadow = true;
    return l;
  }
  /** a round push button in a ring */
  button(r: number, m: Mat = "signal") {
    const g = new THREE.Group();
    g.add(this.cyl(r * 1.25, r * 1.3, 0.012, "graphite"));
    g.add(at(this.cyl(r, r, 0.03, m), 0, 0.01, 0));
    return g;
  }
  // ---------- details that make a part read as manufactured ----------
  /** a countersunk screw head facing +y, with its slot */
  screw(r = 0.018) {
    const g = new THREE.Group();
    g.add(this.cyl(r, r * 1.08, r * 0.45, "metal", 18), at(this.box(r * 1.5, r * 0.2, r * 0.28, r * 0.08, "black", 2), 0, r * 0.35, 0));
    return g;
  }
  /** four rubber feet under a w by d footprint, inset by `i` */
  feet(w: number, d: number, i = 0.08, r = 0.04) {
    const g = new THREE.Group();
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) g.add(at(this.cyl(r, r * 1.1, 0.025, "rubber", 20), sx * (w / 2 - i), -0.022, sz * (d / 2 - i)));
    return g;
  }
  /** a row of n cooling slots, each w by l, `gap` apart along x, cut into a top face (y up) */
  vents(n: number, w = 0.022, l = 0.16, gap = 0.045) {
    const g = new THREE.Group();
    for (let i = 0; i < n; i++) g.add(at(this.box(w, 0.006, l, w / 2.2, "black", 3), (i - (n - 1) / 2) * gap, -0.002, 0));
    return g;
  }
  /** dress a w by d desk pad lying at y=0: stitching round the edge and leather corner pockets */
  blotter(w: number, d: number) {
    const g = new THREE.Group();
    const inset = 0.035, step = 0.045;
    for (const z of [-d / 2 + inset, d / 2 - inset]) for (let x = -w / 2 + inset; x <= w / 2 - inset; x += step) g.add(at(this.box(0.022, 0.003, 0.004, 0.001, "metal", 1), x, 0, z));
    for (const x of [-w / 2 + inset, w / 2 - inset]) for (let z = -d / 2 + inset + step; z <= d / 2 - inset - step; z += step) g.add(at(this.box(0.004, 0.003, 0.022, 0.001, "metal", 1), x, 0, z));
    const tri = new THREE.Shape();
    tri.moveTo(0, 0); tri.lineTo(0.2, 0); tri.lineTo(0, 0.2); tri.closePath();
    const geo = this.own(new THREE.ExtrudeGeometry(tri, { depth: 0.008, bevelEnabled: true, bevelThickness: 0.002, bevelSize: 0.004, bevelSegments: 2 }));
    geo.rotateX(Math.PI / 2);
    for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
      const m = new THREE.Mesh(geo, this.m.black);
      m.position.set(sx * (w / 2 - 0.005), 0.01, sz * (d / 2 - 0.005));
      m.rotation.y = sx === -1 && sz === -1 ? 0 : sx === 1 && sz === -1 ? -Math.PI / 2 : sx === 1 ? Math.PI : Math.PI / 2;
      m.scale.set(1, 1, 1);
      g.add(m);
    }
    return g;
  }
  /** a parting line: a thin dark band round a w by d body at its height */
  seam(w: number, d: number, r = 0.04) {
    return this.box(w + 0.004, 0.006, d + 0.004, Math.min(r, 0.003 + r), "black", 3);
  }
  /** a small printed name plate (y up), the wordmark on dark or metal */
  plate(w: number, d: number, text = "NOPLOAD", m: Mat = "black") {
    const g = new THREE.Group();
    g.add(this.box(w, 0.006, d, Math.min(w, d) * 0.2, m, 3));
    const c = document.createElement("canvas");
    c.width = 256;
    c.height = Math.max(16, Math.round((256 * d) / w));
    const ctx = c.getContext("2d")!;
    ctx.fillStyle = m === "black" || m === "graphite" ? "#d9dee6" : "#1b2028";
    ctx.font = `600 ${Math.round(c.height * 0.5)}px ui-sans-serif, system-ui, sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.letterSpacing = `${Math.round(c.height * 0.08)}px`;
    ctx.fillText(text, 128, c.height / 2 + 1);
    const tex = this.own(new THREE.CanvasTexture(c));
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    const label = new THREE.Mesh(this.own(new THREE.PlaneGeometry(w * 0.9, d * 0.8)), this.own(new THREE.MeshStandardMaterial({ map: tex, transparent: true, roughness: 0.5, metalness: 0.2 })));
    label.rotation.x = -Math.PI / 2;
    label.position.y = 0.0065;
    label.userData.noShadow = true;
    g.add(label);
    return g;
  }
  /** a sheet of paper lying flat (x by z), its page printed on top; bend > 0 curls it up along z */
  sheet(w: number, d: number, doc: Doc = "letter", bend = 0) {
    const geo = this.own(new THREE.PlaneGeometry(w, d, 1, bend ? 24 : 1));
    geo.rotateX(-Math.PI / 2);
    if (bend) {
      const pos = geo.getAttribute("position");
      for (let i = 0; i < pos.count; i++) {
        const z = pos.getZ(i) / d + 0.5;
        pos.setY(i, Math.pow(z, 2) * bend);
      }
      geo.computeVertexNormals();
    }
    const top = this.own(new THREE.MeshStandardMaterial({ map: this.doc(doc), roughness: 0.85, side: THREE.DoubleSide }));
    const mesh = new THREE.Mesh(geo, top);
    mesh.position.y = 0.002;
    return mesh;
  }
  /** a sheet standing up, facing +z (a page held in a machine or on a screen) */
  page(w: number, h: number, doc: Doc = "letter") {
    const s = this.sheet(w, h, doc);
    s.rotation.x = Math.PI / 2;
    s.position.y = 0;
    const g = new THREE.Group();
    g.add(s);
    s.position.set(0, h / 2, 0);
    return g;
  }
  /** a stack of n sheets, top page printed */
  stack(w: number, d: number, n: number, doc: Doc = "letter", gap = 0.006) {
    const g = new THREE.Group();
    const edges = this.box(w, n * gap, d, 0.002, "paper", 1);
    g.add(edges);
    const top = this.sheet(w, d, doc);
    top.position.y = n * gap + 0.001;
    g.add(top);
    return g;
  }
  /** a screen face with lines of light on it */
  screenFace(w: number, h: number, doc: Doc) {
    const m = this.own(new THREE.MeshBasicMaterial({ map: this.doc(doc) }));
    const mesh = new THREE.Mesh(this.own(new THREE.PlaneGeometry(w, h)), m);
    mesh.userData.noShadow = true;
    return mesh;
  }
  /** a paper material with a page (for parts that are paper but not a plain sheet) */
  paperMat(doc: Doc) {
    return this.own(new THREE.MeshStandardMaterial({ map: this.doc(doc), roughness: 0.85, side: THREE.DoubleSide }));
  }

  /** a page drawn on a canvas: what is printed on the paper */
  doc(kind: Doc) {
    const hit = this.docs.get(kind);
    if (hit) return hit;
    const tall = kind === "receipt" || kind === "tape";
    const W = 512, H = kind === "slides" || kind === "web" ? 320 : tall ? 1024 : 724;
    const c = document.createElement("canvas");
    c.width = W;
    c.height = H;
    const g = c.getContext("2d")!;
    drawDoc(g, kind, W, H, "#" + this.accent.getHexString());
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 8;
    this.docs.set(kind, tex);
    return tex;
  }
}

/** place an object and return it */
export function at<T extends THREE.Object3D>(o: T, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0): T {
  o.position.set(x, y, z);
  o.rotation.set(rx, ry, rz);
  return o;
}
export function group(...children: THREE.Object3D[]) {
  const g = new THREE.Group();
  for (const c of children) g.add(c);
  return g;
}
/** fade every material under an object (materials are cloned once so siblings keep theirs) */
export function fade(o: THREE.Object3D, alpha: number) {
  o.visible = alpha > 0.01;
  o.traverse((n) => {
    const m = n as THREE.Mesh;
    if (!m.isMesh) return;
    if (!m.userData.ownMat) {
      m.material = (m.material as THREE.Material).clone();
      m.userData.ownMat = true;
    }
    const mat = m.material as THREE.Material;
    mat.transparent = alpha < 0.999;
    mat.opacity = alpha;
  });
}

/** a tileable normal map from soft noise: orange peel on paint (fine) or grain on rubber (coarse) */
function surfaceNormal(cells: number, strength: number, seed: number) {
  const N = 128;
  let x = seed | 0;
  const rnd = () => ((x = (x * 1664525 + 1013904223) | 0) >>> 0) / 4294967296;
  const g = Array.from({ length: cells * cells }, rnd);
  const at = (i: number, j: number) => g[(((j % cells) + cells) % cells) * cells + (((i % cells) + cells) % cells)];
  const height = (u: number, v: number) => {
    const fx = u * cells, fy = v * cells, xi = Math.floor(fx), yi = Math.floor(fy);
    const sx = (fx - xi) ** 2 * (3 - 2 * (fx - xi)), sy = (fy - yi) ** 2 * (3 - 2 * (fy - yi));
    const top = at(xi, yi) + (at(xi + 1, yi) - at(xi, yi)) * sx, bot = at(xi, yi + 1) + (at(xi + 1, yi + 1) - at(xi, yi + 1)) * sx;
    return top + (bot - top) * sy;
  };
  const c = document.createElement("canvas");
  c.width = c.height = N;
  const ctx = c.getContext("2d")!;
  const img = ctx.createImageData(N, N);
  for (let y = 0; y < N; y++)
    for (let i = 0; i < N; i++) {
      const u = i / N, v = y / N, e = 1 / N;
      const dx = (height(u + e, v) - height(u - e, v)) * strength, dy = (height(u, v + e) - height(u, v - e)) * strength;
      const l = Math.hypot(dx, dy, 1), k = (y * N + i) * 4;
      img.data[k] = (-dx / l * 0.5 + 0.5) * 255;
      img.data[k + 1] = (dy / l * 0.5 + 0.5) * 255;
      img.data[k + 2] = (1 / l * 0.5 + 0.5) * 255;
      img.data[k + 3] = 255;
    }
  ctx.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

function brushTexture() {
  const c = document.createElement("canvas");
  c.width = 256;
  c.height = 256;
  const g = c.getContext("2d")!;
  g.fillStyle = "#7a7a7a";
  g.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 1400; i++) {
    const v = 90 + Math.floor(Math.random() * 90);
    g.fillStyle = `rgb(${v},${v},${v})`;
    g.fillRect(0, Math.random() * 256, 256, 1);
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

// ---------- printed pages ----------
const INK = "#1f2530";
const GREY = "#c9d0da";
function bars(g: CanvasRenderingContext2D, x: number, y: number, w: number, rows: number, step = 22, h = 9, color = GREY) {
  g.fillStyle = color;
  for (let i = 0; i < rows; i++) {
    const len = i === rows - 1 ? w * 0.55 : w * (0.86 + ((i * 37) % 13) / 100);
    g.fillRect(x, y + i * step, Math.min(w, len), h);
  }
  return y + rows * step;
}

function drawDoc(g: CanvasRenderingContext2D, kind: Doc, W: number, H: number, accent: string) {
  g.fillStyle = kind === "scan" ? "#f1efe9" : kind === "screen" as Doc ? "#0c1118" : "#ffffff";
  g.fillRect(0, 0, W, H);
  const m = 48;
  switch (kind) {
    case "blank":
      return;
    case "letter":
    case "signed":
    case "redacted":
    case "contract":
    case "grey": {
      g.fillStyle = kind === "grey" ? "#6b7280" : accent;
      g.fillRect(m, m, 64, 64);
      g.fillStyle = INK;
      g.fillRect(m + 84, m + 8, 180, 16);
      g.fillStyle = GREY;
      g.fillRect(m + 84, m + 36, 120, 10);
      let y = bars(g, m, m + 120, W - m * 2, 6);
      y = bars(g, m, y + 24, W - m * 2, 7);
      y = bars(g, m, y + 24, W - m * 2, 5);
      if (kind === "redacted") {
        g.fillStyle = "#0b0d10";
        g.fillRect(m, m + 120 + 22, 260, 14);
        g.fillRect(m + 120, m + 120 + 22 * 4, 220, 14);
        g.fillRect(m, y - 22 * 3, 300, 14);
      }
      if (kind === "signed" || kind === "contract") {
        g.strokeStyle = "#1d3fbf";
        g.lineWidth = 4;
        g.lineCap = "round";
        g.beginPath();
        const sy = H - 110;
        g.moveTo(m + 10, sy);
        g.bezierCurveTo(m + 40, sy - 50, m + 70, sy + 30, m + 100, sy - 10);
        g.bezierCurveTo(m + 130, sy - 40, m + 150, sy + 20, m + 200, sy - 18);
        g.stroke();
        g.fillStyle = GREY;
        g.fillRect(m, sy + 22, 220, 3);
      }
      return;
    }
    case "invoice":
    case "receipt": {
      g.fillStyle = INK;
      g.fillRect(m, m, 160, 20);
      g.fillStyle = accent;
      g.fillRect(W - m - 90, m, 90, 20);
      let y = m + 70;
      for (let i = 0; i < (kind === "receipt" ? 16 : 9); i++) {
        g.fillStyle = GREY;
        g.fillRect(m, y, W * 0.45, 9);
        g.fillStyle = INK;
        g.fillRect(W - m - 70, y, 70, 9);
        y += 30;
      }
      g.fillStyle = INK;
      g.fillRect(m, y + 10, W - m * 2, 3);
      g.fillRect(W - m - 120, y + 30, 120, 18);
      if (kind === "receipt") for (let i = 0; i < 40; i++) { g.fillRect(m + i * 10, y + 90, i % 3 ? 4 : 7, 70); }
      return;
    }
    case "form": {
      g.fillStyle = INK;
      g.fillRect(m, m, 200, 18);
      let y = m + 64;
      for (let i = 0; i < 7; i++) {
        g.fillStyle = GREY;
        g.fillRect(m, y, 120, 9);
        g.strokeStyle = "#9aa3b2";
        g.lineWidth = 2;
        g.strokeRect(m, y + 18, W - m * 2, 34);
        y += 76;
      }
      for (let i = 0; i < 3; i++) { g.strokeRect(m, y + i * 34, 22, 22); g.fillStyle = GREY; g.fillRect(m + 36, y + 6 + i * 34, 150, 9); }
      return;
    }
    case "sheet": {
      const cols = 5, rows = 16, cw = (W - m * 2) / cols, rh = (H - m * 2) / rows;
      g.fillStyle = accent;
      g.globalAlpha = 0.25;
      g.fillRect(m, m, W - m * 2, rh);
      g.globalAlpha = 1;
      g.strokeStyle = "#b8c0cc";
      g.lineWidth = 1.5;
      for (let r = 0; r <= rows; r++) { g.beginPath(); g.moveTo(m, m + r * rh); g.lineTo(W - m, m + r * rh); g.stroke(); }
      for (let k = 0; k <= cols; k++) { g.beginPath(); g.moveTo(m + k * cw, m); g.lineTo(m + k * cw, H - m); g.stroke(); }
      g.fillStyle = INK;
      for (let r = 1; r < rows; r++) for (let k = 0; k < cols; k++) g.fillRect(m + k * cw + 8, m + r * rh + rh / 2 - 3, cw * (0.3 + ((r * 7 + k * 3) % 5) / 10), 6);
      return;
    }
    case "slides": {
      g.fillStyle = accent;
      g.fillRect(0, 0, W, H);
      g.fillStyle = "#ffffff";
      g.fillRect(36, 60, 260, 26);
      g.globalAlpha = 0.75;
      g.fillRect(36, 104, 200, 12);
      g.fillRect(36, 128, 230, 12);
      g.globalAlpha = 1;
      g.beginPath();
      g.arc(W - 110, H / 2, 70, 0, Math.PI * 2);
      g.fill();
      return;
    }
    case "photo": {
      const sky = g.createLinearGradient(0, 0, 0, H);
      sky.addColorStop(0, "#9cc3e6");
      sky.addColorStop(0.6, "#dfe9f2");
      sky.addColorStop(0.61, "#5d7f5a");
      sky.addColorStop(1, "#3f5a3e");
      g.fillStyle = sky;
      g.fillRect(12, 12, W - 24, H - 24);
      g.fillStyle = "#f6d27a";
      g.beginPath();
      g.arc(W * 0.7, H * 0.25, 46, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = "#4b6b8a";
      g.beginPath();
      g.moveTo(40, H * 0.6);
      g.lineTo(W * 0.35, H * 0.3);
      g.lineTo(W * 0.62, H * 0.6);
      g.fill();
      return;
    }
    case "web": {
      g.fillStyle = "#e6eaf0";
      g.fillRect(0, 0, W, 34);
      ["#ff5f57", "#febc2e", "#28c840"].forEach((c, i) => { g.fillStyle = c; g.beginPath(); g.arc(20 + i * 18, 17, 6, 0, 7); g.fill(); });
      g.fillStyle = accent;
      g.fillRect(24, 56, W - 48, 90);
      bars(g, 24, 168, W - 48, 5, 24, 9);
      return;
    }
    case "scan": {
      g.save();
      g.translate(W / 2, H / 2);
      g.rotate(-0.04);
      g.translate(-W / 2, -H / 2);
      g.fillStyle = "#fbfaf6";
      g.fillRect(30, 26, W - 60, H - 52);
      bars(g, 70, 90, W - 140, 18, 28, 9, "#9da3ab");
      g.restore();
      for (let i = 0; i < 60; i++) { g.fillStyle = `rgba(60,60,60,${Math.random() * 0.25})`; g.fillRect(Math.random() * W, Math.random() * H, 3, 3); }
      return;
    }
    case "braille": {
      g.fillStyle = "#e4e8ee";
      for (let r = 0; r < 18; r++) for (let k = 0; k < 14; k++) {
        if ((r * 7 + k * 11) % 3 === 0) continue;
        g.beginPath();
        g.arc(m + 10 + k * 30, m + 20 + r * 34, 6, 0, 7);
        g.fill();
        g.strokeStyle = "#b9c1cc";
        g.stroke();
      }
      return;
    }
    case "markdown": {
      g.fillStyle = accent;
      g.font = "bold 44px sans-serif";
      g.fillText("#", m, m + 40);
      g.fillStyle = INK;
      g.fillRect(m + 40, m + 12, 220, 22);
      let y = bars(g, m, m + 80, W - m * 2, 4);
      g.fillStyle = accent;
      g.fillText("##", m, y + 50);
      g.fillStyle = INK;
      g.fillRect(m + 70, y + 24, 160, 18);
      y = bars(g, m, y + 80, W - m * 2, 5);
      for (let i = 0; i < 3; i++) { g.fillStyle = accent; g.fillRect(m, y + 30 + i * 30, 10, 10); g.fillStyle = GREY; g.fillRect(m + 24, y + 30 + i * 30, 200, 9); }
      return;
    }
    case "tape": {
      g.fillStyle = "#f6f8fb";
      g.fillRect(0, 0, W, H);
      bars(g, 40, 40, W - 80, 30, 32, 10, "#6b7380");
      return;
    }
  }
}

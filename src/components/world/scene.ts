// "One file's journey": the home page as one persistent three.js world, conducted by native scroll.
// A lit paper document floats in a dawn sky, is scanned as the sky deepens to teal, opens into a shelf of twelve
// tool-family objects at dusk, is locked inside a vault dial at night, and lands on a peach horizon.
// Everything is procedural (no model or texture downloads). Loaded only on the client, after the poster.
import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";

export type WorldState = { p: number; night: number };
export type WorldHooks = {
  onFrame?: (info: { p: number; labels: { id: string; x: number; y: number; on: boolean; visible: boolean }[] }) => void;
  onPick?: (id: string) => void;
};
export type FamilyItem = { id: string; name: string };

// ---------- the chapter ledger ----------
type V3 = [number, number, number];
type Chapter = { cam: V3; target: V3; fov: number; mCam: V3; mTarget: V3; mFov: number; sky: [string, string, string]; nightSky: [string, string, string]; cloud: string; key: number; keyColor: string; fogNear: number; fogFar: number };
const CH: Chapter[] = [
  // 0 hero: dawn, powder blue into lavender white
  { cam: [0, 0.25, 7.2], target: [0.9, 0.15, 0], fov: 34, mCam: [0, 0.2, 9.6], mTarget: [0, 0.2, 0], mFov: 46, sky: ["#8fbde9", "#dfe3f6", "#f2f0e9"], nightSky: ["#0b2236", "#1d3b57", "#2b4a66"], cloud: "#ffffff", key: 2.6, keyColor: "#fff3e6", fogNear: 12, fogFar: 60 },
  // 1 drop: the sky deepens, the camera comes in to the page
  { cam: [0.9, 0.15, 5.7], target: [1.45, 0.05, 0], fov: 32, mCam: [0, 0.1, 7.6], mTarget: [0, 0.1, 0], mFov: 46, sky: ["#2b6890", "#9fbedb", "#e1e4f2"], nightSky: ["#071c2c", "#163650", "#23415c"], cloud: "#e3ebf5", key: 2.2, keyColor: "#ffe9dc", fogNear: 8, fogFar: 46 },
  // 2 families: teal dusk, the curved shelf
  { cam: [0, 1.75, -30.2], target: [0, 1.55, -40], fov: 40, mCam: [0, 2.2, -29.5], mTarget: [0, 2.4, -40], mFov: 52, sky: ["#083048", "#3a6c8e", "#93acc6"], nightSky: ["#041826", "#0f2f47", "#1c3c57"], cloud: "#a9bed2", key: 2.0, keyColor: "#ffe2d2", fogNear: 10, fogFar: 44 },
  // 3 privacy: night, pearl light on a vault dial
  { cam: [0, 0.1, -64.5], target: [0, 0, -74], fov: 34, mCam: [0, 0.2, -61], mTarget: [0, 0, -74], mFov: 46, sky: ["#031927", "#0b334d", "#123d57"], nightSky: ["#020f18", "#08263a", "#0e3147"], cloud: "#4c6a84", key: 2.4, keyColor: "#f2f0e9", fogNear: 9, fogFar: 40 },
  // 4 finale: warm sunset peach horizon
  { cam: [0, 0.6, -100], target: [0, 0.2, -108], fov: 34, mCam: [0, 0.4, -97.5], mTarget: [0, 0.1, -108], mFov: 46, sky: ["#6f9cc6", "#f5b69e", "#f2f0e9"], nightSky: ["#122c45", "#9a6a63", "#c99a8a"], cloud: "#fbe0d2", key: 2.6, keyColor: "#ffd9c4", fogNear: 10, fogFar: 50 },
];

const clamp = (v: number, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const smooth = (t: number) => t * t * (3 - 2 * t);
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const ease = (t: number) => 1 - Math.pow(1 - clamp(t), 3);

function canvasTex(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void) {
  const c = document.createElement("canvas");
  c.width = w; c.height = h;
  draw(c.getContext("2d")!);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

// A soft cloud puff: several blurred lobes, brighter at the top (lit from above), cooler underneath.
function cloudTexture() {
  return canvasTex(256, 256, (g) => {
    const lobes = [[128, 140, 92], [84, 150, 62], [172, 152, 66], [110, 112, 58], [154, 116, 54], [128, 168, 70]];
    for (const [x, y, r] of lobes) {
      const gr = g.createRadialGradient(x, y - r * 0.25, r * 0.1, x, y, r);
      gr.addColorStop(0, "rgba(255,255,255,0.95)");
      gr.addColorStop(0.55, "rgba(246,248,252,0.55)");
      gr.addColorStop(1, "rgba(235,240,248,0)");
      g.fillStyle = gr;
      g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
    }
  });
}

function shadowTexture() {
  return canvasTex(128, 128, (g) => {
    const gr = g.createRadialGradient(64, 64, 4, 64, 64, 62);
    gr.addColorStop(0, "rgba(8,48,72,0.55)");
    gr.addColorStop(1, "rgba(8,48,72,0)");
    g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
  });
}

// The document's printed face: a title, a figure, a table, even lines, one peach mark.
function docTexture() {
  return canvasTex(768, 1024, (g) => {
    g.fillStyle = "#f6f4ee"; g.fillRect(0, 0, 768, 1024);
    g.fillStyle = "#083048"; g.font = "600 46px Geist, Arial, sans-serif"; g.fillText("Q3 report", 72, 132);
    g.fillStyle = "rgba(8,48,72,0.45)"; g.font = "500 22px 'Geist Mono', monospace"; g.fillText("48 PAGES  ·  18.4 MB", 72, 176);
    g.fillStyle = "#f5b69e"; g.fillRect(72, 206, 64, 6);
    // a figure
    g.fillStyle = "#e3e9f1"; g.fillRect(72, 248, 624, 250);
    g.strokeStyle = "#8fb8d6"; g.lineWidth = 6; g.beginPath();
    [[72, 450], [180, 400], [280, 420], [390, 330], [500, 352], [600, 288], [696, 300]].forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
    g.stroke();
    // lines
    g.fillStyle = "rgba(8,48,72,0.22)";
    for (let i = 0; i < 9; i++) g.fillRect(72, 548 + i * 40, i % 3 === 2 ? 420 : 624, 12);
    // table
    g.strokeStyle = "rgba(8,48,72,0.18)"; g.lineWidth = 2;
    for (let r = 0; r < 4; r++) { g.beginPath(); g.moveTo(72, 920 + r * 28 - 28); g.lineTo(696, 920 + r * 28 - 28); g.stroke(); }
  });
}

type Mats = Record<"paper" | "peach" | "powder" | "teal" | "lav" | "steel" | "dark" | "ink", THREE.Material>;
function materials(): Mats {
  const phys = (o: THREE.MeshPhysicalMaterialParameters) => new THREE.MeshPhysicalMaterial(o);
  return {
    paper: phys({ color: 0xf4f1ea, roughness: 0.82, sheen: 0.5, sheenRoughness: 0.7, sheenColor: new THREE.Color(0xffffff) }),
    peach: phys({ color: 0xf5b69e, roughness: 0.38, clearcoat: 0.6, clearcoatRoughness: 0.25 }),
    powder: phys({ color: 0x8fb8d6, roughness: 0.4, clearcoat: 0.5, clearcoatRoughness: 0.3 }),
    teal: phys({ color: 0x0e3f5c, roughness: 0.42, clearcoat: 0.55, clearcoatRoughness: 0.3 }),
    lav: phys({ color: 0xe1e0f4, roughness: 0.5, clearcoat: 0.3 }),
    steel: new THREE.MeshStandardMaterial({ color: 0xc3ccd5, metalness: 1, roughness: 0.26 }),
    dark: new THREE.MeshStandardMaterial({ color: 0x172633, metalness: 0.55, roughness: 0.38 }),
    ink: new THREE.MeshStandardMaterial({ color: 0x083048, roughness: 0.6 }),
  };
}

const rbox = (w: number, h: number, d: number, r = 0.04) => new RoundedBoxGeometry(w, h, d, 3, Math.min(r, Math.min(w, h, d) / 2.01));

// ---------- the twelve family objects (each about 0.7 tall, base at y = 0) ----------
function familyObject(id: string, m: Mats): THREE.Group {
  const g = new THREE.Group();
  const add = (geo: THREE.BufferGeometry, mat: THREE.Material, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) => {
    const o = new THREE.Mesh(geo, mat); o.position.set(x, y, z); o.rotation.set(rx, ry, rz); o.castShadow = true; g.add(o); return o;
  };
  switch (id) {
    case "pdf":
      add(rbox(0.56, 0.74, 0.03, 0.02), m.paper, 0, 0.37, 0);
      add(rbox(0.56, 0.12, 0.034, 0.02), m.peach, 0, 0.68, 0);
      for (let i = 0; i < 4; i++) add(rbox(i === 3 ? 0.24 : 0.4, 0.025, 0.036, 0.01), m.ink, -0.04 + (i === 3 ? -0.08 : 0), 0.5 - i * 0.08, 0.002);
      break;
    case "images":
      add(rbox(0.6, 0.72, 0.045, 0.03), m.paper, 0, 0.36, 0);
      add(rbox(0.5, 0.48, 0.05, 0.01), m.powder, 0, 0.42, 0.001);
      add(new THREE.CylinderGeometry(0.06, 0.06, 0.02, 32), m.peach, 0.12, 0.54, 0.03, Math.PI / 2);
      { const s = new THREE.Shape(); s.moveTo(-0.24, 0); s.lineTo(-0.06, 0.2); s.lineTo(0.04, 0.1); s.lineTo(0.14, 0.18); s.lineTo(0.24, 0); s.lineTo(-0.24, 0);
        add(new THREE.ExtrudeGeometry(s, { depth: 0.02, bevelEnabled: false }), m.teal, 0, 0.19, 0.02); }
      break;
    case "data":
      for (let i = 0; i < 3; i++) add(new THREE.CylinderGeometry(0.3, 0.3, 0.16, 48), i === 1 ? m.powder : m.lav, 0, 0.1 + i * 0.21, 0);
      add(new THREE.TorusGeometry(0.3, 0.012, 8, 64), m.peach, 0, 0.62, 0, Math.PI / 2);
      break;
    case "developer":
      for (const s of [-1, 1]) {
        add(rbox(0.08, 0.34, 0.08, 0.035), m.teal, s * 0.26, 0.48, 0, 0, 0, s * 0.62);
        add(rbox(0.08, 0.34, 0.08, 0.035), m.teal, s * 0.26, 0.24, 0, 0, 0, -s * 0.62);
      }
      add(rbox(0.07, 0.56, 0.07, 0.03), m.peach, 0, 0.36, 0, 0, 0, -0.32);
      break;
    case "text":
      add(rbox(0.08, 0.62, 0.08, 0.035), m.ink, 0, 0.36, 0);
      add(rbox(0.3, 0.07, 0.08, 0.03), m.ink, 0, 0.68, 0);
      add(rbox(0.3, 0.07, 0.08, 0.03), m.ink, 0, 0.05, 0);
      add(rbox(0.04, 0.4, 0.05, 0.02), m.peach, 0.3, 0.36, 0);
      break;
    case "design":
      [m.teal, m.powder, m.lav, m.peach].forEach((mat, i) => {
        const o = add(rbox(0.2, 0.62, 0.025, 0.02), mat, 0, 0.31, i * 0.03);
        o.geometry.translate(0, 0.31, 0); o.position.y = 0; o.rotation.z = (i - 1.5) * 0.28;
      });
      break;
    case "files":
      add(rbox(0.72, 0.5, 0.05, 0.03), m.powder, 0, 0.25, -0.03);
      add(rbox(0.26, 0.08, 0.05, 0.03), m.powder, -0.2, 0.52, -0.03);
      add(rbox(0.68, 0.42, 0.04, 0.03), m.lav, 0, 0.21, 0.03, -0.18);
      add(rbox(0.5, 0.02, 0.05, 0.01), m.peach, 0, 0.32, 0.06, -0.18);
      break;
    case "utilities":
      add(rbox(0.72, 0.52, 0.06, 0.04), m.dark, 0, 0.26, -0.02);
      [0.18, 0.36, 0.1].forEach((v, i) => {
        add(rbox(0.04, 0.38, 0.03, 0.015), m.steel, -0.2 + i * 0.2, 0.26, 0.02);
        add(new THREE.CylinderGeometry(0.06, 0.06, 0.08, 32), i === 1 ? m.peach : m.lav, -0.2 + i * 0.2, 0.08 + v, 0.04, Math.PI / 2);
      });
      break;
    case "business":
      add(rbox(0.72, 0.46, 0.24, 0.06), m.teal, 0, 0.23, 0);
      add(new THREE.TorusGeometry(0.11, 0.025, 12, 32, Math.PI), m.dark, 0, 0.46, 0);
      add(rbox(0.12, 0.06, 0.03, 0.01), m.steel, 0, 0.36, 0.125);
      add(rbox(0.74, 0.02, 0.245, 0.01), m.peach, 0, 0.28, 0);
      break;
    case "social":
      add(rbox(0.7, 0.44, 0.12, 0.12), m.paper, 0, 0.36, 0);
      add(new THREE.ConeGeometry(0.08, 0.16, 24), m.paper, -0.18, 0.1, 0, 0, 0, Math.PI * 0.85);
      [-0.16, 0, 0.16].forEach((x, i) => add(new THREE.SphereGeometry(0.045, 24, 16), i === 1 ? m.peach : m.powder, x, 0.36, 0.06));
      break;
    case "security": {
      const s = new THREE.Shape();
      s.moveTo(0, 0.74); s.bezierCurveTo(0.12, 0.66, 0.24, 0.64, 0.32, 0.64); s.lineTo(0.32, 0.36); s.bezierCurveTo(0.32, 0.16, 0.16, 0.04, 0, 0); s.bezierCurveTo(-0.16, 0.04, -0.32, 0.16, -0.32, 0.36); s.lineTo(-0.32, 0.64); s.bezierCurveTo(-0.24, 0.64, -0.12, 0.66, 0, 0.74);
      const geo = new THREE.ExtrudeGeometry(s, { depth: 0.08, bevelEnabled: true, bevelSize: 0.02, bevelThickness: 0.02, bevelSegments: 3, curveSegments: 24 });
      geo.translate(0, 0, -0.04);
      add(geo, m.powder, 0, 0, 0);
      add(rbox(0.06, 0.16, 0.05, 0.02), m.peach, -0.06, 0.32, 0.07, 0, 0, 0.7);
      add(rbox(0.06, 0.3, 0.05, 0.02), m.peach, 0.06, 0.38, 0.07, 0, 0, -0.62);
      break;
    }
    case "media": {
      add(rbox(0.72, 0.5, 0.12, 0.08), m.dark, 0, 0.25, 0);
      const t = new THREE.Shape(); t.moveTo(-0.08, -0.11); t.lineTo(0.13, 0); t.lineTo(-0.08, 0.11); t.lineTo(-0.08, -0.11);
      add(new THREE.ExtrudeGeometry(t, { depth: 0.03, bevelEnabled: true, bevelSize: 0.012, bevelThickness: 0.01, bevelSegments: 2 }), m.peach, 0.01, 0.25, 0.06);
      break;
    }
    default:
      add(rbox(0.6, 0.6, 0.1), m.lav, 0, 0.3, 0);
  }
  return g;
}

export function mountWorld(canvas: HTMLCanvasElement, families: FamilyItem[], getState: () => WorldState, hooks: WorldHooks = {}) {
  const mobile = matchMedia("(max-width: 760px)").matches;
  const coarse = matchMedia("(pointer: coarse)").matches;
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;

  const renderer = new THREE.WebGLRenderer({ canvas, antialias: !mobile, powerPreference: "high-performance" });
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, mobile ? 1.25 : 1.75));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.98;
  renderer.shadowMap.enabled = !mobile;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;

  const scene = new THREE.Scene();
  const pmrem = new THREE.PMREMGenerator(renderer);
  const env = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environment = env;
  scene.environmentIntensity = 0.55;
  const fog = new THREE.Fog(0xdfe3f6, 12, 60);
  scene.fog = fog;

  const camera = new THREE.PerspectiveCamera(34, 1, 0.1, 400);

  // Sky: a big inverted sphere with a three-stop vertical gradient and a soft horizon glow.
  const skyU = { top: { value: new THREE.Color() }, mid: { value: new THREE.Color() }, bot: { value: new THREE.Color() } };
  const sky = new THREE.Mesh(
    new THREE.SphereGeometry(300, 32, 16),
    new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, fog: false, uniforms: skyU,
      vertexShader: "varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }",
      fragmentShader: "uniform vec3 top; uniform vec3 mid; uniform vec3 bot; varying vec3 vP; void main(){ float h = vP.y; vec3 c = h > 0.0 ? mix(mid, top, smoothstep(0.0, 0.55, h)) : mix(mid, bot, smoothstep(0.0, 0.35, -h)); float glow = exp(-abs(h) * 9.0) * 0.12; gl_FragColor = vec4(c + glow, 1.0); }",
    }),
  );
  scene.add(sky);

  // Lights: one warm key from top left, a cool rim from behind, soft sky/ground fill.
  const hemi = new THREE.HemisphereLight(0xeaf2ff, 0xf2e6dc, 0.9);
  scene.add(hemi);
  const key = new THREE.DirectionalLight(0xfff3e6, 2.6);
  key.position.set(-5, 7, 6);
  key.castShadow = !mobile;
  key.shadow.mapSize.set(1024, 1024);
  key.shadow.camera.near = 1; key.shadow.camera.far = 30;
  (key.shadow.camera as THREE.OrthographicCamera).left = -4; (key.shadow.camera as THREE.OrthographicCamera).right = 4;
  (key.shadow.camera as THREE.OrthographicCamera).top = 4; (key.shadow.camera as THREE.OrthographicCamera).bottom = -4;
  key.shadow.bias = -0.0004; key.shadow.radius = 6;
  scene.add(key, key.target);
  const rim = new THREE.DirectionalLight(0xbcd8f0, 1.2);
  rim.position.set(4, 2, -6);
  scene.add(rim);

  const m = materials();
  const disposables: { dispose: () => void }[] = [env, pmrem, ...Object.values(m)];

  // ---------- clouds: clusters of soft puffs along the whole journey ----------
  const ctex = cloudTexture(); disposables.push(ctex);
  const cloudMats: THREE.SpriteMaterial[] = [];
  const clouds = new THREE.Group();
  scene.add(clouds);
  const clusterCount = mobile ? 26 : 46;
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < clusterCount; i++) {
    const z = 8 - (i / clusterCount) * 128 + (rnd() - 0.5) * 4;
    const side = rnd() < 0.5 ? -1 : 1;
    const cx = side * (3.5 + rnd() * 9), cy = -2.6 + rnd() * 5.4 - (rnd() < 0.4 ? 2.2 : 0);
    const puffs = mobile ? 3 : 5;
    for (let k = 0; k < puffs; k++) {
      const mat = new THREE.SpriteMaterial({ map: ctex, transparent: true, depthWrite: false, opacity: 0.55 + rnd() * 0.4, fog: true });
      cloudMats.push(mat); disposables.push(mat);
      const s = new THREE.Sprite(mat);
      const sc = 2.4 + rnd() * 3.6;
      s.scale.set(sc * 1.6, sc, 1);
      s.position.set(cx + (rnd() - 0.5) * 3.2, cy + (rnd() - 0.5) * 0.9, z + (rnd() - 0.5) * 2.2);
      s.userData.drift = (rnd() - 0.5) * 0.15;
      clouds.add(s);
    }
  }
  // a soft cloud floor under the hero and the finale
  for (const z0 of [-1.5, -108]) {
    for (let i = 0; i < (mobile ? 6 : 10); i++) {
      const mat = new THREE.SpriteMaterial({ map: ctex, transparent: true, depthWrite: false, opacity: 0.85, fog: true });
      cloudMats.push(mat); disposables.push(mat);
      const s = new THREE.Sprite(mat);
      s.scale.set(7, 3.2, 1);
      s.position.set(-9 + i * (18 / (mobile ? 5 : 9)), -2.6 - rnd() * 0.6, z0 - 1 - rnd() * 3);
      clouds.add(s);
    }
  }

  // ---------- the document ----------
  const dtex = docTexture(); disposables.push(dtex);
  const docGeo = new THREE.PlaneGeometry(2.1, 2.8, 20, 28);
  { const pos = docGeo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) { const x = pos.getX(i), y = pos.getY(i); pos.setZ(i, 0.06 * Math.sin((x + 1.05) * 1.4) + 0.05 * Math.pow((y + 1.4) / 2.8, 2)); }
    docGeo.computeVertexNormals(); }
  const docMat = new THREE.MeshPhysicalMaterial({ map: dtex, color: 0xe8e5dd, roughness: 0.8, sheen: 0.45, sheenRoughness: 0.7, sheenColor: new THREE.Color(0xffffff), side: THREE.DoubleSide });
  disposables.push(docGeo, docMat);
  const doc = new THREE.Group();
  const face = new THREE.Mesh(docGeo, docMat); face.castShadow = true; face.receiveShadow = true;
  doc.add(face);
  // pages behind it, which fan out when it is scanned
  const pages: THREE.Mesh[] = [];
  for (let i = 0; i < 3; i++) {
    const pg = new THREE.Mesh(new THREE.PlaneGeometry(2.1, 2.8), m.paper);
    (pg.material as THREE.Material).side = THREE.DoubleSide;
    pg.geometry.translate(1.05, 0, 0);
    pg.position.set(-1.05, 0, -0.02 - i * 0.02);
    pg.castShadow = true;
    doc.add(pg); pages.push(pg);
  }
  scene.add(doc);
  // contact shadow on the clouds below
  const stex = shadowTexture(); disposables.push(stex);
  const shadow = new THREE.Mesh(new THREE.PlaneGeometry(3.4, 1.6), new THREE.MeshBasicMaterial({ map: stex, transparent: true, depthWrite: false, opacity: 0.32 }));
  shadow.rotation.x = -Math.PI / 2;
  scene.add(shadow);

  // the scan beam: a thin peach line with a soft glow, the only thing that blooms
  const beamTex = canvasTex(8, 128, (g) => { const gr = g.createLinearGradient(0, 0, 0, 128); gr.addColorStop(0, "rgba(245,182,158,0)"); gr.addColorStop(0.5, "rgba(255,214,196,1)"); gr.addColorStop(1, "rgba(245,182,158,0)"); g.fillStyle = gr; g.fillRect(0, 0, 8, 128); });
  disposables.push(beamTex);
  const beam = new THREE.Mesh(new THREE.PlaneGeometry(2.5, 0.16), new THREE.MeshBasicMaterial({ map: beamTex, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0 }));
  scene.add(beam);

  // ---------- chapter 3: the shelf of twelve family objects ----------
  const shelf = new THREE.Group();
  shelf.position.set(0, -0.2, -40);
  scene.add(shelf);
  const R = 6.2, arc = mobile ? 1.9 : 1.32;
  const shelfGeo = new THREE.CylinderGeometry(R + 0.4, R + 0.4, 0.06, 96, 1, false, -arc / 2 - 0.12 + Math.PI, arc + 0.24);
  const shelfMesh = new THREE.Mesh(shelfGeo, new THREE.MeshPhysicalMaterial({ color: 0x1d4763, roughness: 0.6, clearcoat: 0.35 }));
  shelfMesh.position.z = R; shelfMesh.receiveShadow = true;
  shelf.add(shelfMesh);
  if (mobile) { shelfMesh.visible = false; for (let r = 0; r < 3; r++) { const b = new THREE.Mesh(rbox(4.5, 0.06, 0.8, 0.03), shelfMesh.material); b.position.set(0, (2 - r) * 1.25 + 0.02, -r * 0.25); b.receiveShadow = true; shelf.add(b); } }
  disposables.push(shelfGeo, shelfMesh.material as THREE.Material);
  const objs: { id: string; g: THREE.Group; base: THREE.Vector3; hover: number }[] = [];
  families.forEach((f, i) => {
    const o = familyObject(f.id, m);
    const a = -arc / 2 + (i / Math.max(1, families.length - 1)) * arc;
    const x = Math.sin(a) * R, z = R - Math.cos(a) * R;
    if (mobile) { const col = i % 4, row = Math.floor(i / 4); o.position.set((col - 1.5) * 1.05, 0.06 + (2 - row) * 1.25, -row * 0.25); o.rotation.y = 0; }
    else { o.position.set(x, 0.06, z); o.rotation.y = -a * 0.8; }
    o.scale.setScalar(mobile ? 0.82 : 1.15);
    o.userData.id = f.id;
    shelf.add(o);
    objs.push({ id: f.id, g: o, base: o.position.clone(), hover: 0 });
  });
  shelf.traverse((o) => { if ((o as THREE.Mesh).isMesh) disposables.push((o as THREE.Mesh).geometry); });

  // ---------- chapter 4: the vault dial ----------
  const vault = new THREE.Group();
  const VX = mobile ? 0 : 2.5, VS = mobile ? 0.9 : 0.74;
  vault.position.set(VX, mobile ? -1.35 : 0.1, -74);
  scene.add(vault);
  const ring = new THREE.Mesh(new THREE.TorusGeometry(2.25, 0.13, 32, 128), m.steel); vault.add(ring);
  const faceV = new THREE.Mesh(new THREE.CylinderGeometry(2.15, 2.15, 0.22, 128), m.dark); faceV.rotation.x = Math.PI / 2; faceV.position.z = -0.12; vault.add(faceV);
  const dial = new THREE.Group(); vault.add(dial);
  const plate = new THREE.Mesh(new THREE.CylinderGeometry(1.45, 1.45, 0.1, 128), m.steel); plate.rotation.x = Math.PI / 2; plate.position.z = 0.05; dial.add(plate);
  const tickGeo = new THREE.BoxGeometry(0.03, 0.14, 0.03);
  const ticks = new THREE.InstancedMesh(tickGeo, m.ink, 60);
  const tm = new THREE.Matrix4();
  for (let i = 0; i < 60; i++) {
    const a = (i / 60) * Math.PI * 2, r = 1.25, long = i % 5 === 0 ? 1.6 : 1;
    tm.compose(new THREE.Vector3(Math.sin(a) * r, Math.cos(a) * r, 0.12), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0, -a)), new THREE.Vector3(1, long, 1));
    ticks.setMatrixAt(i, tm);
  }
  dial.add(ticks);
  const knob = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.46, 0.34, 64), m.steel); knob.rotation.x = Math.PI / 2; knob.position.z = 0.28; dial.add(knob);
  for (let i = 0; i < 3; i++) { const s = new THREE.Mesh(rbox(0.12, 1.1, 0.12, 0.05), m.steel); s.position.z = 0.42; s.geometry.translate(0, 0.55, 0); s.rotation.z = (i / 3) * Math.PI * 2; dial.add(s); }
  const marker = new THREE.Mesh(rbox(0.06, 0.22, 0.04, 0.02), m.peach); marker.position.set(0, 2.08, 0.14); vault.add(marker);
  const lockGlow = new THREE.PointLight(0xf5b69e, 0, 6); lockGlow.position.set(0, 0, 1.6); vault.add(lockGlow);
  vault.traverse((o) => { if ((o as THREE.Mesh).isMesh) disposables.push((o as THREE.Mesh).geometry); });
  disposables.push(tickGeo);

  // ---------- size, pointer, picking ----------
  let W = 1, H = 1;
  const resize = () => {
    W = canvas.clientWidth || innerWidth; H = canvas.clientHeight || innerHeight;
    renderer.setSize(W, H, false);
    camera.aspect = W / H; camera.updateProjectionMatrix();
  };
  resize();
  addEventListener("resize", resize);
  const pointer = new THREE.Vector2(0, 0), pTarget = new THREE.Vector2(0, 0);
  let pickable = false;
  const ray = new THREE.Raycaster();
  let hovered: string | null = null;
  const onMove = (e: PointerEvent) => {
    pTarget.set((e.clientX / W) * 2 - 1, -(e.clientY / H) * 2 + 1);
  };
  const pickAt = () => {
    if (!pickable) return null;
    ray.setFromCamera(pTarget, camera);
    const hit = ray.intersectObjects(objs.map((o) => o.g), true)[0];
    let o: THREE.Object3D | null = hit?.object ?? null;
    while (o && !o.userData.id) o = o.parent;
    return (o?.userData.id as string) ?? null;
  };
  const onClick = () => { const id = pickAt(); if (id) hooks.onPick?.(id); };
  if (!coarse) addEventListener("pointermove", onMove, { passive: true });
  canvas.addEventListener("click", onClick);

  // ---------- the conductor: one scroll value drives everything ----------
  const cA = new THREE.Vector3(), cB = new THREE.Vector3(), tA = new THREE.Vector3(), tB = new THREE.Vector3();
  const colA = new THREE.Color(), colB = new THREE.Color(), tmpC = new THREE.Color();
  const proj = new THREE.Vector3();
  const t0 = performance.now();
  let raf = 0, last = t0, alive = true, smoothP = getState().p;

  const frame = (now: number) => {
    if (!alive) return;
    raf = requestAnimationFrame(frame);
    if (document.hidden) return;
    const dt = Math.min(0.033, (now - last) / 1000); last = now;
    const time = reduce ? 0 : (now - t0) / 1000;
    const st = getState();
    smoothP = reduce ? st.p : smoothP + (st.p - smoothP) * (1 - Math.exp(-5.2 * dt));
    const P = clamp(smoothP, 0, CH.length - 1);
    const i = Math.min(CH.length - 2, Math.floor(P)), t = smooth(P - i);
    const a = CH[i], b = CH[i + 1];
    pointer.lerp(pTarget, 1 - Math.exp(-3 * dt));

    // camera
    cA.fromArray(mobile ? a.mCam : a.cam); cB.fromArray(mobile ? b.mCam : b.cam);
    tA.fromArray(mobile ? a.mTarget : a.target); tB.fromArray(mobile ? b.mTarget : b.target);
    camera.position.lerpVectors(cA, cB, t);
    camera.position.x += pointer.x * 0.18; camera.position.y += pointer.y * 0.1;
    const look = tA.lerp(tB, t);
    camera.lookAt(look);
    camera.fov = lerp(mobile ? a.mFov : a.fov, mobile ? b.mFov : b.fov, t); camera.updateProjectionMatrix();

    // sky, fog, light, clouds
    const n = st.night;
    const mixSky = (k: 0 | 1 | 2, u: THREE.Color) => {
      colA.set(a.sky[k]).lerp(tmpC.set(a.nightSky[k]), n);
      colB.set(b.sky[k]).lerp(tmpC.set(b.nightSky[k]), n);
      u.copy(colA).lerp(colB, t);
    };
    mixSky(0, skyU.top.value); mixSky(1, skyU.mid.value); mixSky(2, skyU.bot.value);
    fog.color.copy(skyU.mid.value);
    fog.near = lerp(a.fogNear, b.fogNear, t); fog.far = lerp(a.fogFar, b.fogFar, t);
    key.intensity = lerp(a.key, b.key, t) * (1 - n * 0.35);
    key.color.set(a.keyColor).lerp(tmpC.set(b.keyColor), t);
    key.position.set(camera.position.x - 5, camera.position.y + 7, camera.position.z + 6);
    key.target.position.copy(look);
    rim.position.set(camera.position.x + 4, camera.position.y + 2, camera.position.z - 12);
    hemi.color.copy(skyU.top.value).lerp(tmpC.set(0xffffff), 0.6);
    const cloudCol = colA.set(a.cloud).lerp(colB.set(b.cloud), t).lerp(tmpC.set(0x6d86a0), n * 0.5);
    for (const cm of cloudMats) cm.color.copy(cloudCol);
    if (!reduce) clouds.children.forEach((c, k) => { c.position.x += (c.userData.drift ?? 0) * dt; if (k % 7 === 0) c.position.y += Math.sin(time * 0.3 + k) * 0.0008; });

    // the document's journey
    const hx = mobile ? 0 : 1.9, hy = mobile ? -1.05 : 0.0;
    let dpos = new THREE.Vector3(hx, hy + Math.sin(time * 0.8) * 0.06, 0), dscale = mobile ? 0.58 : 0.95, dvis = 1;
    let drot = new THREE.Euler(-0.12 + Math.sin(time * 0.6) * 0.03, -0.38 + Math.sin(time * 0.4) * 0.05, 0.06);
    const fan = P < 1 ? 0 : P < 2 ? smooth(clamp((P - 1) / 0.6)) : 0;
    if (P >= 1 && P < 2) { // runs ahead of the camera toward the shelf and dissolves into the objects
      const k = smooth(clamp((P - 1.25) / 0.45));
      dpos = new THREE.Vector3(lerp(hx * 0.8, 0, k), lerp(hy, 0.55, k), Math.min(0, lerp(0, camera.position.z - 7, k)));
      dscale = lerp(dscale, 0.4, k); dvis = 1 - smooth(clamp((P - 1.4) / 0.3));
      drot = new THREE.Euler(lerp(-0.1, 0, k), lerp(-0.3, 0, k), 0);
    } else if (P >= 2 && P < 3) { // reappears into the vault
      const k = smooth(clamp((P - 2.5) / 0.5));
      dvis = k; dpos = new THREE.Vector3(VX, mobile ? -1.35 : 0.1, lerp(-60, -73.2, k)); dscale = 0.3 * VS; drot = new THREE.Euler(0, 0, 0);
    } else if (P >= 3) { // lands on the peach horizon
      const k = smooth(clamp((P - 3.3) / 0.7));
      dpos = new THREE.Vector3(lerp(VX, mobile ? 0 : 2.1, k), lerp(1.4, (mobile ? -1.2 : -0.35) + Math.sin(time * 0.8) * 0.03, k), lerp(-73.2, -107.5, k));
      dscale = lerp(0.3, mobile ? 0.6 : 0.7, k); dvis = smooth(clamp((P - 3.25) / 0.2));
      drot = new THREE.Euler(lerp(0, -0.18, k), lerp(0, -0.25, k), lerp(0, 0.05, k));
    }
    doc.position.copy(dpos); doc.scale.setScalar(dscale); doc.rotation.copy(drot); doc.visible = dvis > 0.01;
    docMat.opacity = dvis; docMat.transparent = dvis < 1;
    const folded = 1 - smooth(clamp((P - 1.15) / 0.25));
    pages.forEach((pg, k) => { pg.rotation.y = -fan * folded * (0.32 + k * 0.28); pg.visible = P < 1.45; });
    shadow.position.set(dpos.x, dpos.y - 2.0 * dscale - 0.6, dpos.z); shadow.scale.setScalar(dscale * 1.3);
    (shadow.material as THREE.MeshBasicMaterial).opacity = 0.3 * dvis * (P < 1.5 || P > 3.6 ? 1 : 0);
    // scan beam sweeps the page in chapter 1
    const scan = P > 0.5 && P < 1.6 ? (P - 0.5) / 1.1 : -1;
    (beam.material as THREE.MeshBasicMaterial).opacity = scan >= 0 ? Math.sin(scan * Math.PI) * 0.8 : 0;
    beam.position.set(dpos.x, dpos.y + lerp(1.3, -1.3, clamp(scan)) * dscale, dpos.z + 0.08);
    beam.rotation.copy(drot); beam.scale.setScalar(dscale);

    // shelf objects appear, idle, hover
    pickable = P > 1.75 && P < 2.45;
    hovered = coarse ? null : pickAt();
    canvas.style.cursor = hovered ? "pointer" : "";
    const appear = smooth(clamp((P - 1.6) / 0.5));
    objs.forEach((o, k) => {
      const target = hovered === o.id ? 1 : 0;
      o.hover += (target - o.hover) * (1 - Math.exp(-10 * dt));
      const pop = clamp(appear * 1.6 - k * 0.05);
      o.g.scale.setScalar((mobile ? 0.82 : 1.15) * ease(pop) * (1 + o.hover * 0.06));
      o.g.position.set(o.base.x, o.base.y + o.hover * 0.12 + Math.sin(time * 0.9 + k) * 0.015, o.base.z);
      o.g.rotation.x = -o.hover * 0.12;
    });

    // vault: turns with scroll, clicks shut near the end of the chapter
    const vk = clamp((P - 2.55) / 0.75);
    dial.rotation.z = (1 - ease(vk)) * Math.PI * 2.2;
    const shut = smooth(clamp((vk - 0.88) / 0.12));
    lockGlow.intensity = shut * 6 * (1 - smooth(clamp((P - 3.4) / 0.3)));
    vault.scale.setScalar(VS * (1 + shut * 0.02 - smooth(clamp((vk - 0.95) / 0.05)) * 0.02));

    renderer.render(scene, camera);

    // labels for the shelf (positions in CSS pixels)
    const labels = objs.map((o) => {
      proj.set(0, -0.08, 0.3); o.g.localToWorld(proj); proj.project(camera);
      return { id: o.id, x: (proj.x * 0.5 + 0.5) * W, y: (-proj.y * 0.5 + 0.5) * H, on: hovered === o.id, visible: appear > 0.6 && P < 2.6 && proj.z < 1 };
    });
    hooks.onFrame?.({ p: P, labels });
  };
  raf = requestAnimationFrame(frame);

  // if the context is lost, stop and let the poster show
  const onLost = (e: Event) => { e.preventDefault(); alive = false; cancelAnimationFrame(raf); canvas.dataset.lost = "1"; };
  canvas.addEventListener("webglcontextlost", onLost);

  return () => {
    alive = false; cancelAnimationFrame(raf);
    removeEventListener("resize", resize); removeEventListener("pointermove", onMove);
    canvas.removeEventListener("click", onClick); canvas.removeEventListener("webglcontextlost", onLost);
    scene.traverse((o) => { const mm = o as THREE.Mesh; if (mm.isMesh) { mm.geometry?.dispose(); } });
    for (const d of disposables) { try { d.dispose(); } catch { /* already gone */ } }
    renderer.dispose();
  };
}

// One family object alone on a transparent canvas, lit like the shelf: rendered once to make the tool pages' icons.
export function renderObject(canvas: HTMLCanvasElement, id: string) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, preserveDrawingBuffer: true });
  renderer.setPixelRatio(1);
  renderer.setSize(canvas.clientWidth, canvas.clientHeight, false);
  renderer.setClearColor(0x000000, 0);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  const scene = new THREE.Scene();
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.6;
  scene.add(new THREE.HemisphereLight(0xeaf2ff, 0xf2e6dc, 1.0));
  const key = new THREE.DirectionalLight(0xfff3e6, 2.6); key.position.set(-3, 4, 5); scene.add(key);
  const rim = new THREE.DirectionalLight(0xbcd8f0, 1.3); rim.position.set(3, 1.5, -4); scene.add(rim);
  const o = familyObject(id, materials());
  o.rotation.y = -0.42; o.rotation.x = 0.08;
  const box = new THREE.Box3().setFromObject(o), c = box.getCenter(new THREE.Vector3()), sz = box.getSize(new THREE.Vector3());
  o.position.sub(c);
  scene.add(o);
  const camera = new THREE.PerspectiveCamera(26, 1, 0.1, 50);
  camera.position.set(0, 0.25, Math.max(sz.x, sz.y) * 2.55 + 0.4);
  camera.lookAt(0, 0, 0);
  renderer.render(scene, camera);
}

// A rendered backdrop from the same world: sky + soft cloud banks, and optionally one family object resting on a
// cloud. Rendered once into small WebP files (tool header strips, page skies, the footer dusk, the peach wash).
export function renderBackdrop(canvas: HTMLCanvasElement, o: { mood: "day" | "night" | "peach" | "dusk"; object?: string; seedN?: number; objX?: number }) {
  const W = canvas.clientWidth, H = canvas.clientHeight;
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
  renderer.setPixelRatio(1); renderer.setSize(W, H, false);
  renderer.outputColorSpace = THREE.SRGBColorSpace; renderer.toneMapping = THREE.NeutralToneMapping; renderer.toneMappingExposure = 1.0;
  const scene = new THREE.Scene();
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture; scene.environmentIntensity = 0.55;
  const n = o.seedN ?? 0, k = (n % 12) / 11;
  const SK: Record<string, [string, string, string]> = {
    day: [["#0f4a6b", "#124e70", "#0d4565"][n % 3], ["#7fb2dc", "#86b6de", "#79aed9"][n % 3], "#f1d6c6"],
    night: ["#04141d", ["#0e3b56", "#103f5c", "#0d3a52"][n % 3], "#0a2b3f"],
    peach: ["#7fa6cc", "#f5b69e", "#f2f0e9"],
    dusk: ["#04141d", "#123f5a", "#2f5470"],
  };
  const [top, mid, bot] = SK[o.mood];
  const sky = new THREE.Mesh(new THREE.SphereGeometry(300, 32, 16), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, uniforms: { top: { value: new THREE.Color(top) }, mid: { value: new THREE.Color(mid) }, bot: { value: new THREE.Color(bot) } },
    vertexShader: "varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }",
    fragmentShader: "uniform vec3 top; uniform vec3 mid; uniform vec3 bot; varying vec3 vP; void main(){ float h = vP.y; vec3 c = h > 0.0 ? mix(mid, top, smoothstep(0.0, 0.5, h)) : mix(mid, bot, smoothstep(0.0, 0.3, -h)); gl_FragColor = vec4(c + exp(-abs(h) * 9.0) * 0.04, 1.0); }",
  }));
  scene.add(sky);
  const night = o.mood === "night" || o.mood === "dusk";
  // faint stars at night
  if (night) {
    const pts: number[] = []; let s = 11 + n;
    const r = () => ((s = (s * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < 260; i++) { const a = r() * Math.PI - Math.PI / 2, b = r() * Math.PI * 0.42 + 0.08; pts.push(Math.sin(a) * 200 * Math.cos(b), Math.sin(b) * 200, -Math.cos(a) * 200 * Math.cos(b)); }
    const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute(pts, 3));
    scene.add(new THREE.Points(g, new THREE.PointsMaterial({ color: 0xdde6ee, size: 1.1, sizeAttenuation: false, transparent: true, opacity: 0.55, fog: false })));
  }
  scene.add(new THREE.HemisphereLight(night ? 0x9fb8cc : 0xeaf2ff, night ? 0x0b2233 : 0xf2e6dc, night ? 0.55 : 0.9));
  const key = new THREE.DirectionalLight(night ? 0xf2f0e9 : o.mood === "peach" ? 0xffd2bc : 0xfff1e2, night ? 1.8 : 2.5);
  key.position.set(-6 + k * 4, 5 - k * 2, 5); scene.add(key);
  const rim = new THREE.DirectionalLight(night ? 0x80b9f0 : 0xbcd8f0, night ? 1.4 : 1.1); rim.position.set(5, 2, -5); scene.add(rim);
  scene.fog = new THREE.Fog(new THREE.Color(mid), 14, 60);
  const ctex = cloudTexture();
  const tint = new THREE.Color(night ? (o.mood === "dusk" ? 0x3f5f78 : 0x2c4a60) : o.mood === "peach" ? 0xfbe0d2 : 0xffffff);
  let s2 = 3 + n * 7;
  const r2 = () => ((s2 = (s2 * 16807) % 2147483647) / 2147483647);
  const aspect = W / H;
  const span = 3.2 * aspect;
  for (let i = 0; i < 22; i++) { // a cloud bank along the bottom and a few puffs higher up
    const low = i < 15;
    const m = new THREE.SpriteMaterial({ map: ctex, transparent: true, depthWrite: false, opacity: (low ? 0.85 : 0.55) * (night ? 0.7 : 1), color: tint });
    const sp = new THREE.Sprite(m);
    const sc = low ? 2.2 + r2() * 2.2 : 1.4 + r2() * 1.8;
    sp.scale.set(sc * 1.7, sc, 1);
    sp.position.set((r2() - 0.5) * span * 1.3, low ? -1.55 - r2() * 0.5 : 0.4 + r2() * 1.3, -2 - r2() * 9);
    scene.add(sp);
  }
  const camera = new THREE.PerspectiveCamera(30, aspect, 0.1, 400);
  camera.position.set(0, 0, 6.5); camera.lookAt(0, 0, 0);
  if (o.object) {
    const obj = familyObject(o.object, materials());
    obj.scale.setScalar(aspect > 3 ? 2.35 : 1.75);
    obj.position.set(o.objX ?? span * 0.36, -0.9, 0.6);
    obj.rotation.set(0.05, -0.5 + k * 0.4, 0);
    scene.add(obj);
    const st = new THREE.Mesh(new THREE.PlaneGeometry(2.2, 0.9), new THREE.MeshBasicMaterial({ map: shadowTexture(), transparent: true, depthWrite: false, opacity: night ? 0.5 : 0.35 }));
    st.rotation.x = -Math.PI / 2; st.position.set(obj.position.x, -0.92, 0.6); st.scale.setScalar(1.6); scene.add(st);
    // a soft cloud in front of the base so the object rests in it
    const m = new THREE.SpriteMaterial({ map: ctex, transparent: true, depthWrite: false, opacity: night ? 0.6 : 0.9, color: tint });
    const sp = new THREE.Sprite(m); sp.scale.set(3.4, 1.3, 1); sp.position.set(obj.position.x + 0.1, -1.25, 1.1); scene.add(sp);
  }
  renderer.render(scene, camera);
}

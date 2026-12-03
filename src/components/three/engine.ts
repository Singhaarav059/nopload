// The 3D stage behind every tool's object: one WebGL renderer, a small studio
// (a soft sky, one key light with soft shadows, a cool rim, reflections from a
// room environment) and a transparent background, so the page's own colour is
// the room. Nothing renders unless the object moved: callers ask for a frame.
// Built the way Decignal's plant is (vanilla three.js, procedural parts), at a
// size a tool page can afford.
import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { Kit, type Model, type Tone } from "./kit";

export type Built = { model: Model; kit: Kit };

const FOV = 24;

/** frame a model: aim at the middle of what it fills over its whole run, from its own angle */
function framing(model: Model, aspect: number) {
  const box = new THREE.Box3();
  for (const p of model.frameAt ?? [model.rest ?? 1]) {
    model.update(p, 0);
    model.root.updateMatrixWorld(true);
    box.expandByObject(model.root);
  }
  model.update(model.rest ?? 1, 0);
  const sphere = box.getBoundingSphere(new THREE.Sphere());
  const v = model.view ?? {};
  const yaw = v.yaw ?? -0.62;
  const pitch = v.pitch ?? 0.5;
  const half = THREE.MathUtils.degToRad(FOV / 2);
  const fit = Math.min(1, aspect) * Math.tan(half);
  const dist = (sphere.radius / Math.sin(Math.atan(fit))) * (v.zoom ?? 1.02);
  const target = sphere.center.clone();
  target.y += v.lift ?? 0;
  const pos = new THREE.Vector3(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch)).multiplyScalar(dist).add(target);
  return { pos, target, radius: sphere.radius, floor: box.min.y };
}

export class Stage {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(FOV, 1, 0.05, 100);
  private key: THREE.DirectionalLight;
  private ground: THREE.Mesh;
  private contact: THREE.Mesh;
  private env: THREE.Texture;
  private current: Built | null = null;
  private w = 1;
  private h = 1;

  constructor(canvas: HTMLCanvasElement | OffscreenCanvas, opts: { dark?: boolean; shadows?: boolean } = {}) {
    this.renderer = new THREE.WebGLRenderer({ canvas: canvas as HTMLCanvasElement, antialias: true, alpha: true, powerPreference: "high-performance", preserveDrawingBuffer: true });
    this.renderer.setClearColor(0x000000, 0);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.NeutralToneMapping;
    this.renderer.toneMappingExposure = opts.dark ? 0.95 : 1.05;
    this.renderer.shadowMap.enabled = opts.shadows !== false;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;

    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.env = pmrem.fromScene(new RoomEnvironment(), 0.035).texture;
    pmrem.dispose();
    this.scene.environment = this.env;
    this.scene.environmentIntensity = opts.dark ? 0.55 : 0.75;

    // A cool sky above, the floor's bounce below.
    this.scene.add(new THREE.HemisphereLight(0xf2f6ff, 0xb9c0cc, opts.dark ? 0.5 : 0.85));
    this.key = new THREE.DirectionalLight(0xffffff, opts.dark ? 1.9 : 2.3);
    this.key.castShadow = true;
    this.key.shadow.mapSize.set(2048, 2048);
    this.key.shadow.radius = 6;
    this.key.shadow.bias = -0.0004;
    this.key.shadow.normalBias = 0.02;
    this.scene.add(this.key, this.key.target);
    const rim = new THREE.DirectionalLight(0xdfe8ff, opts.dark ? 1.1 : 0.7);
    rim.position.set(3, 2.5, -4);
    this.scene.add(rim);

    // The floor only shows the shadows the object casts, plus one soft contact shade.
    this.ground = new THREE.Mesh(new THREE.PlaneGeometry(40, 40), new THREE.ShadowMaterial({ opacity: opts.dark ? 0.45 : 0.16, color: 0x0b1220 }));
    this.ground.rotation.x = -Math.PI / 2;
    this.ground.receiveShadow = true;
    this.scene.add(this.ground);
    this.contact = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: contactTexture(), transparent: true, depthWrite: false, opacity: opts.dark ? 0.6 : 0.3, color: 0x0b1220 }));
    this.contact.rotation.x = -Math.PI / 2;
    this.scene.add(this.contact);
  }

  /** put a built model on the stage and frame it */
  show(built: Built) {
    if (this.current) {
      this.scene.remove(this.current.model.root);
      this.current.kit.dispose();
    }
    this.current = built;
    this.scene.add(built.model.root);
    built.model.root.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) {
        const m = o as THREE.Mesh;
        if (m.userData.noShadow !== true) m.castShadow = true;
        m.receiveShadow = true;
      }
    });
    this.reframe();
  }

  private reframe() {
    if (!this.current) return;
    const f = framing(this.current.model, this.w / this.h);
    this.camera.position.copy(f.pos);
    this.camera.lookAt(f.target);
    this.camera.aspect = this.w / this.h;
    this.camera.updateProjectionMatrix();
    const r = f.radius;
    this.ground.position.y = f.floor;
    this.contact.position.set(f.target.x, f.floor + 0.001, f.target.z);
    this.contact.scale.set(r * 1.5, r * 1.1, 1);
    this.key.position.set(f.target.x - r * 2.2, f.target.y + r * 4, f.target.z + r * 2.6);
    this.key.target.position.copy(f.target);
    const sc = this.key.shadow.camera;
    sc.left = sc.bottom = -r * 1.6;
    sc.right = sc.top = r * 1.6;
    sc.near = 0.1;
    sc.far = r * 10;
    sc.updateProjectionMatrix();
  }

  size(w: number, h: number, dpr = 1) {
    this.w = Math.max(1, w);
    this.h = Math.max(1, h);
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(this.w, this.h, false);
    this.reframe();
  }

  /** draw the object at progress p (0 to 1) and time t (seconds, for idle life) */
  frame(p: number, t = 0) {
    if (!this.current) return;
    this.current.model.update(Math.min(1, Math.max(0, p)), t);
    this.renderer.render(this.scene, this.camera);
  }

  dispose() {
    if (this.current) this.current.kit.dispose();
    this.env.dispose();
    this.renderer.dispose();
  }
}

let contactTex: THREE.Texture | null = null;
function contactTexture() {
  if (contactTex) return contactTex;
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  const g = c.getContext("2d")!;
  const grad = g.createRadialGradient(64, 64, 4, 64, 64, 64);
  grad.addColorStop(0, "rgba(255,255,255,0.9)");
  grad.addColorStop(0.5, "rgba(255,255,255,0.35)");
  grad.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = grad;
  g.fillRect(0, 0, 128, 128);
  contactTex = new THREE.CanvasTexture(c);
  return contactTex;
}

export type { Tone };

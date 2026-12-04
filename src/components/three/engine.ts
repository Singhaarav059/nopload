// The 3D stage behind every tool's object, lit and rendered like a product
// photograph. A small studio (a big soft overhead, a window softbox, a dim strip
// for edge highlights, a pale floor) gives the reflections; a key light gives
// the shadows. While an object moves, each frame is one quick render. Once it
// rests, the stage keeps adding renders with the key light moved across its
// area, a fill light sampled over the sky and the lens shifted by under a pixel,
// and shows their average: soft shadows, soft contact shading and clean edges,
// the way Decignal's code-rendered scenes are made. The background stays
// transparent, so the page's own colour is the room.
import * as THREE from "three";
import { Kit, type Model, type Tone } from "./kit";

export type Built = { model: Model; kit: Kit };

const FOV = 24;
const TAU = Math.PI * 2;

/** low-discrepancy sequence: samples spread evenly without a pattern */
const halton = (i: number, b: number) => {
  let f = 1, r = 0;
  while (i > 0) { f /= b; r += f * (i % b); i = Math.floor(i / b); }
  return r;
};

/** frame a model: aim at the middle of what it fills over its whole run, from its own angle */
function framing(model: Model, aspect: number) {
  const box = new THREE.Box3();
  for (const p of model.frameAt ?? [model.rest ?? 1]) {
    model.update(p, 0);
    model.root.updateMatrixWorld(true);
    box.expandByObject(model.bounds ?? model.root);
  }
  model.update(model.rest ?? 1, 0);
  const sphere = box.getBoundingSphere(new THREE.Sphere());
  const v = model.view ?? {};
  const yaw = v.yaw ?? -0.62;
  const pitch = v.pitch ?? 0.5;
  const half = THREE.MathUtils.degToRad(FOV / 2);
  const fit = Math.min(1, aspect) * Math.tan(half);
  const dist = (sphere.radius / Math.sin(Math.atan(fit))) * (v.zoom ?? 0.94);
  const target = sphere.center.clone();
  target.y += v.lift ?? 0;
  const pos = new THREE.Vector3(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch)).multiplyScalar(dist).add(target);
  return { pos, target, radius: sphere.radius, floor: box.min.y };
}

/** the studio the object reflects: dark room, bright overhead, a window to the left, a strip to the right, pale floor */
function studio(renderer: THREE.WebGLRenderer, dark: boolean) {
  const s = new THREE.Scene();
  const room = dark ? 0.06 : 0.16;
  s.add(new THREE.Mesh(new THREE.SphereGeometry(10, 32, 16), new THREE.MeshBasicMaterial({ color: new THREE.Color(room, room, room * 1.06), side: THREE.BackSide })));
  const panel = (w: number, h: number, c: [number, number, number], p: [number, number, number]) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(...c), side: THREE.DoubleSide }));
    m.position.set(...p);
    m.lookAt(0, 0, 0);
    s.add(m);
  };
  panel(9, 9, [2.2, 2.2, 2.25], [0, 8, 0]); // overhead softbox
  panel(5, 3.5, [3.2, 3.15, 3.1], [-6, 3.5, 4]); // window, upper left front
  panel(1.4, 6, [1.6, 1.65, 1.75], [6.5, 1.5, -1.5]); // edge strip, right
  panel(1.2, 5, [0.9, 0.95, 1.05], [-5, 1, -5]); // faint kicker behind
  panel(20, 20, dark ? [0.12, 0.12, 0.13] : [0.6, 0.62, 0.65], [0, -5, 0]); // floor bounce
  const pmrem = new THREE.PMREMGenerator(renderer);
  const tex = pmrem.fromScene(s, 0.025).texture;
  pmrem.dispose();
  s.traverse((o) => {
    const m = o as THREE.Mesh;
    if (m.isMesh) { m.geometry.dispose(); (m.material as THREE.Material).dispose(); }
  });
  return tex;
}

const quadVert = "varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }";

export class Stage {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(FOV, 1, 0.05, 100);
  private key: THREE.DirectionalLight;
  private fill: THREE.DirectionalLight;
  private ground: THREE.Mesh;
  private env: THREE.Texture;
  private current: Built | null = null;
  private w = 1;
  private h = 1;
  private bw = 1;
  private bh = 1;
  // light geometry, set when framing
  private keyBase = new THREE.Vector3();
  private keyU = new THREE.Vector3();
  private keyV = new THREE.Vector3();
  private keySpread = 0.3;
  private target = new THREE.Vector3();
  private radius = 1;
  // accumulation
  private sampleRT: THREE.WebGLRenderTarget;
  private accumRT: THREE.WebGLRenderTarget;
  private addScene = new THREE.Scene();
  private outScene = new THREE.Scene();
  private addMat: THREE.ShaderMaterial;
  private outMat: THREE.ShaderMaterial;
  private quadCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private n = 0;
  private sky = new THREE.Vector3();

  constructor(canvas: HTMLCanvasElement | OffscreenCanvas, opts: { dark?: boolean; shadows?: boolean } = {}) {
    const dark = !!opts.dark;
    this.renderer = new THREE.WebGLRenderer({ canvas: canvas as HTMLCanvasElement, antialias: false, alpha: true, powerPreference: "high-performance", preserveDrawingBuffer: true });
    this.renderer.setClearColor(0x000000, 0);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.NeutralToneMapping;
    this.renderer.toneMappingExposure = dark ? 0.92 : 1.0;
    this.renderer.shadowMap.enabled = opts.shadows !== false;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.autoClear = false;

    this.env = studio(this.renderer, dark);
    this.scene.environment = this.env;
    this.scene.environmentIntensity = dark ? 0.75 : 0.9;

    this.scene.add(new THREE.HemisphereLight(0xf4f7ff, 0xaab2bf, dark ? 0.25 : 0.4));
    this.key = new THREE.DirectionalLight(0xfffcf8, dark ? 2.1 : 2.4);
    this.key.castShadow = true;
    this.key.shadow.mapSize.set(2048, 2048);
    this.key.shadow.radius = 1.5;
    this.key.shadow.bias = -0.0003;
    this.key.shadow.normalBias = 0.015;
    this.scene.add(this.key, this.key.target);
    // the sky's light, sampled from many directions: soft shading where parts meet and where they touch the floor
    this.fill = new THREE.DirectionalLight(0xe9f0ff, dark ? 0.9 : 1.1);
    this.fill.castShadow = true;
    this.fill.shadow.mapSize.set(1024, 1024);
    this.fill.shadow.radius = 2;
    this.fill.shadow.bias = -0.0005;
    this.fill.shadow.normalBias = 0.02;
    this.scene.add(this.fill, this.fill.target);

    // The floor shows only the shadows: the page is the floor.
    this.ground = new THREE.Mesh(new THREE.PlaneGeometry(40, 40), new THREE.ShadowMaterial({ opacity: dark ? 0.55 : 0.24, color: 0x0a101c }));
    this.ground.rotation.x = -Math.PI / 2;
    this.ground.receiveShadow = true;
    this.scene.add(this.ground);

    const rt = { type: THREE.HalfFloatType, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter };
    this.sampleRT = new THREE.WebGLRenderTarget(1, 1, { ...rt, depthBuffer: true, samples: 0 });
    this.accumRT = new THREE.WebGLRenderTarget(1, 1, { ...rt, depthBuffer: false });
    this.addMat = new THREE.ShaderMaterial({
      uniforms: { tex: { value: null } },
      vertexShader: quadVert,
      fragmentShader: "uniform sampler2D tex; varying vec2 vUv; void main() { gl_FragColor = texture2D(tex, vUv); }",
      blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor,
      blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneFactor,
      depthTest: false, depthWrite: false, toneMapped: false,
    });
    // average, then tone map the colour (not the coverage) and hand the canvas premultiplied pixels
    this.outMat = new THREE.ShaderMaterial({
      uniforms: { tex: { value: this.accumRT.texture }, n: { value: 1 } },
      vertexShader: quadVert,
      fragmentShader: `uniform sampler2D tex; uniform float n; varying vec2 vUv;
        float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
        void main() {
          vec4 c = texture2D(tex, vUv) / n;
          float a = clamp(c.a, 0.0, 1.0);
          gl_FragColor = vec4(a > 0.0005 ? c.rgb / a : vec3(0.0), 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
          gl_FragColor.rgb += (hash(gl_FragCoord.xy) - 0.5) / 255.0;
          gl_FragColor = vec4(gl_FragColor.rgb * a, a);
        }`,
      blending: THREE.NoBlending, depthTest: false, depthWrite: false,
    });
    this.addScene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.addMat));
    this.outScene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.outMat));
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
    this.radius = r;
    this.target.copy(f.target);
    this.ground.position.y = f.floor;
    // key: high, front left, like the window in the studio; it is an area light of a fifth of the object's size
    this.keyBase.set(f.target.x - r * 2.4, f.target.y + r * 4.2, f.target.z + r * 2.2);
    const dir = this.keyBase.clone().sub(f.target).normalize();
    this.keyU.crossVectors(dir, new THREE.Vector3(0, 1, 0)).normalize();
    this.keyV.crossVectors(this.keyU, dir).normalize();
    this.keySpread = r * 0.55;
    this.key.target.position.copy(f.target);
    this.fill.target.position.copy(f.target);
    for (const l of [this.key, this.fill]) {
      const sc = l.shadow.camera;
      sc.left = sc.bottom = -r * 2.6;
      sc.right = sc.top = r * 2.6;
      sc.near = 0.05;
      sc.far = r * 12;
      sc.updateProjectionMatrix();
    }
  }

  size(w: number, h: number, dpr = 1) {
    this.w = Math.max(1, w);
    this.h = Math.max(1, h);
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(this.w, this.h, false);
    this.bw = Math.max(1, Math.round(this.w * dpr));
    this.bh = Math.max(1, Math.round(this.h * dpr));
    this.sampleRT.setSize(this.bw, this.bh);
    this.accumRT.setSize(this.bw, this.bh);
    this.reframe();
  }

  /** draw the object at progress p (0 to 1) and time t: one quick render, and start a fresh average */
  frame(p: number, t = 0) {
    if (!this.current) return;
    this.current.model.update(Math.min(1, Math.max(0, p)), t);
    this.n = 0;
    this.renderer.setRenderTarget(this.accumRT);
    this.renderer.setClearColor(0x000000, 0);
    this.renderer.clear();
    this.sample();
    this.present();
  }

  /** add up to `count` renders to the average; true while it is worth calling again */
  refine(count = 2, target = 32) {
    if (!this.current || this.n === 0) return false;
    for (let i = 0; i < count && this.n < target; i++) this.sample();
    this.present();
    return this.n < target;
  }

  /** a finished still: the pose, averaged over `spp` renders */
  still(p: number, t = 0, spp = 24) {
    this.frame(p, t);
    while (this.refine(8, spp));
  }

  private sample() {
    const i = ++this.n;
    const r = this.radius;
    if (i === 1) {
      // the quick render: key from the middle of its area, fill from straight above
      this.key.position.copy(this.keyBase);
      this.fill.position.copy(this.target).addScaledVector(new THREE.Vector3(0.15, 1, 0.25).normalize(), r * 6);
      this.camera.clearViewOffset();
    } else {
      const kr = Math.sqrt(halton(i, 2)) * this.keySpread, ka = TAU * halton(i, 3);
      this.key.position.copy(this.keyBase).addScaledVector(this.keyU, kr * Math.cos(ka)).addScaledVector(this.keyV, kr * Math.sin(ka));
      // cosine-weighted sky direction, folded to the camera's side so the fill never comes from below
      const fu = halton(i, 5) * 0.45, fa = TAU * halton(i, 7), fr = Math.sqrt(fu); // within ~42° of overhead: no long streaks
      this.sky.set(fr * Math.cos(fa), Math.sqrt(1 - fu), Math.abs(fr * Math.sin(fa)));
      this.fill.position.copy(this.target).addScaledVector(this.sky, r * 6);
      // shift the lens by under a pixel: the average is anti-aliased
      this.camera.setViewOffset(this.bw, this.bh, halton(i, 11) - 0.5, halton(i, 13) - 0.5, this.bw, this.bh);
    }
    this.renderer.setRenderTarget(this.sampleRT);
    this.renderer.setClearColor(0x000000, 0);
    this.renderer.clear();
    this.renderer.render(this.scene, this.camera);
    this.renderer.setRenderTarget(this.accumRT);
    this.addMat.uniforms.tex.value = this.sampleRT.texture;
    this.renderer.render(this.addScene, this.quadCam);
    this.camera.clearViewOffset();
  }

  private present() {
    this.outMat.uniforms.n.value = this.n;
    this.renderer.setRenderTarget(null);
    this.renderer.setClearColor(0x000000, 0);
    this.renderer.clear();
    this.renderer.render(this.outScene, this.quadCam);
  }

  dispose() {
    if (this.current) this.current.kit.dispose();
    this.env.dispose();
    this.sampleRT.dispose();
    this.accumRT.dispose();
    this.addMat.dispose();
    this.outMat.dispose();
    this.renderer.dispose();
  }
}

export type { Tone };

// Every tool's mark: its own logo, sculpted. A thick glazed tile in the tool's
// colour lies on the table; on it the logo is built in relief from a few real
// finishes (white porcelain sheets with printed lines, polished steel, black
// enamel, the colour as an inlay). The parts are separate pieces, so each mark
// can do its tool's job: pages slide together, jaws squeeze, a pen signs. The
// finished job is the logo at rest.
//
// Shapes are drawn on the tile's face in logo units (the tile is 1 wide, x to
// the right, y up, z out of the face) and the whole mark is laid flat.
import * as THREE from "three";
import { Kit, type Model, ease, seg, mix } from "../kit";

export { clamp, seg, ease, easeIn, easeInOut, bump, mix, at, group } from "../kit";
export type { Model };
export type XY = [number, number];
export const TAU = Math.PI * 2;

type MatName = "glaze" | "porcelain" | "fold" | "print" | "steel" | "brushed" | "ink" | "enamel" | "deep" | "tint" | "glass" | "rubber";

/** a rounded polygon through the points (corners rounded by r, or per corner) */
export function poly(pts: XY[], r: number | number[] = 0): THREE.Shape {
  const s = new THREE.Shape();
  const n = pts.length;
  for (let i = 0; i < n; i++) {
    const [x, y] = pts[i];
    const rr = Array.isArray(r) ? r[i] ?? 0 : r;
    const [px, py] = pts[(i - 1 + n) % n];
    const [nx, ny] = pts[(i + 1) % n];
    const lp = Math.hypot(px - x, py - y), ln = Math.hypot(nx - x, ny - y);
    const c = Math.min(rr, lp / 2, ln / 2);
    const ax = x + ((px - x) / lp) * c, ay = y + ((py - y) / lp) * c;
    const bx = x + ((nx - x) / ln) * c, by = y + ((ny - y) / ln) * c;
    if (i === 0) s.moveTo(ax, ay);
    else s.lineTo(ax, ay);
    if (c > 0) s.quadraticCurveTo(x, y, bx, by);
    else s.lineTo(bx, by);
  }
  s.closePath();
  return s;
}

/** a rounded rectangle centred on 0 */
export const rr = (w: number, h: number, r: number) => {
  const c = Math.min(r, w / 2, h / 2);
  const s = new THREE.Shape();
  s.moveTo(-w / 2 + c, -h / 2);
  s.lineTo(w / 2 - c, -h / 2);
  s.absarc(w / 2 - c, -h / 2 + c, c, -Math.PI / 2, 0, false);
  s.lineTo(w / 2, h / 2 - c);
  s.absarc(w / 2 - c, h / 2 - c, c, 0, Math.PI / 2, false);
  s.lineTo(-w / 2 + c, h / 2);
  s.absarc(-w / 2 + c, h / 2 - c, c, Math.PI / 2, Math.PI, false);
  s.lineTo(-w / 2, -h / 2 + c);
  s.absarc(-w / 2 + c, -h / 2 + c, c, Math.PI, Math.PI * 1.5, false);
  return s;
};

export const circle = (r: number) => {
  const s = new THREE.Shape();
  s.absarc(0, 0, r, 0, TAU, false);
  return s;
};

/** place on the face: x, y, height above the face, turn about z */
export function put<T extends THREE.Object3D>(o: T, x = 0, y = 0, z = 0, rz = 0): T {
  o.position.set(x, y, z);
  o.rotation.z = rz;
  return o;
}

/** fade every mesh under o (materials cloned once, so siblings keep theirs) */
export function alpha(o: THREE.Object3D, a: number) {
  o.visible = a > 0.01;
  o.traverse((n) => {
    const m = n as THREE.Mesh;
    if (!m.isMesh) return;
    if (!m.userData.own) {
      m.material = (m.material as THREE.Material).clone();
      m.userData.own = true;
    }
    const mat = m.material as THREE.Material;
    mat.transparent = a < 0.999;
    mat.opacity = a;
    mat.depthWrite = a > 0.6;
    m.castShadow = a > 0.35 && m.userData.noShadow !== true;
  });
}

export type Page = THREE.Group & { lines: THREE.Mesh[]; top: number };
export type Obj = THREE.Group & { top: number; fill(f: number): void };

export class Mark {
  readonly root = new THREE.Group();
  /** the tile's face: the logo's parts go here */
  readonly face = new THREE.Group();
  readonly tile: THREE.Mesh;
  readonly m: Record<MatName, THREE.MeshPhysicalMaterial>;
  readonly accent: THREE.Color;

  constructor(readonly k: Kit) {
    this.accent = k.accent.clone();
    const peel = (k.m.body as THREE.MeshPhysicalMaterial).normalMap;
    const brushed = (k.m.metal as THREE.MeshPhysicalMaterial).roughnessMap;
    const P = (o: THREE.MeshPhysicalMaterialParameters) => k.own(new THREE.MeshPhysicalMaterial(o));
    const ns = (v: number) => new THREE.Vector2(v, v);
    const glaze = this.accent.clone();
    this.m = {
      // the tile: a deep glaze, a little orange peel under a clear coat
      glaze: P({ color: glaze, roughness: 0.36, clearcoat: 1, clearcoatRoughness: 0.14, normalMap: peel, normalScale: ns(0.012) }),
      porcelain: P({ color: 0xf5f6f8, roughness: 0.4, clearcoat: 0.55, clearcoatRoughness: 0.22, sheen: 0.25, sheenRoughness: 0.8, sheenColor: new THREE.Color(0xffffff) }),
      fold: P({ color: 0xdfe3e8, roughness: 0.45, clearcoat: 0.4, clearcoatRoughness: 0.3 }),
      print: P({ color: 0xaab3bf, roughness: 0.55, clearcoat: 0.2 }),
      steel: P({ color: 0xdfe3e8, metalness: 1, roughness: 0.16 }),
      brushed: P({ color: 0xcdd3da, metalness: 1, roughness: 0.3, roughnessMap: brushed, anisotropy: 0.25 }),
      ink: P({ color: 0x17191e, roughness: 0.32, clearcoat: 0.8, clearcoatRoughness: 0.15 }),
      enamel: P({ color: glaze.clone().multiplyScalar(0.92), roughness: 0.28, clearcoat: 0.9, clearcoatRoughness: 0.1 }),
      deep: P({ color: glaze.clone().multiplyScalar(0.58), roughness: 0.3, clearcoat: 0.8, clearcoatRoughness: 0.12 }),
      tint: P({ color: new THREE.Color(0xffffff).lerp(glaze, 0.28), roughness: 0.4, clearcoat: 0.5, clearcoatRoughness: 0.2 }),
      glass: P({ color: 0xffffff, roughness: 0.08, transmission: 1, thickness: 0.05, ior: 1.45, clearcoat: 1, transparent: true, opacity: 0.55, depthWrite: false }),
      rubber: P({ color: 0x23262c, roughness: 0.8, sheen: 0.3, sheenRoughness: 0.7, sheenColor: new THREE.Color(0x6a7280) }),
    };
    this.tile = this.slab(rr(1, 1, 0.235), 0.11, "glaze", 0.03);
    this.root.add(this.tile);
    this.face.position.z = 0.11;
    this.root.add(this.face);
    // lay the tile on the table, the logo's top away from the camera
    this.root.rotation.x = -Math.PI / 2;
  }

  mat(m: MatName | THREE.Material) {
    return typeof m === "string" ? this.m[m] : m;
  }

  // ---------- parts (all stand on z = 0 of their parent) ----------
  /** a shape extruded h high, its edges rounded by b (the outline stays the shape's) */
  slab(shape: THREE.Shape, h: number, m: MatName | THREE.Material, b = 0.006) {
    const bv = Math.min(b, h / 2.2);
    const geo = this.k.own(new THREE.ExtrudeGeometry(shape, { depth: Math.max(0.0005, h - 2 * bv), bevelEnabled: bv > 0, bevelThickness: bv, bevelSize: bv, bevelOffset: -bv, bevelSegments: 3, curveSegments: 28 }));
    geo.translate(0, 0, bv);
    return new THREE.Mesh(geo, this.mat(m));
  }
  /** a rounded bar, centred */
  bar(w: number, h: number, d: number, m: MatName | THREE.Material, r = Math.min(w, h) / 2) {
    return this.slab(rr(w, h, r), d, m, Math.min(0.006, d / 3));
  }
  disc(r: number, h: number, m: MatName | THREE.Material, segs = 48) {
    const geo = this.k.own(new THREE.CylinderGeometry(r, r, h, segs));
    geo.rotateX(Math.PI / 2);
    geo.translate(0, 0, h / 2);
    return new THREE.Mesh(geo, this.mat(m));
  }
  ball(r: number, m: MatName | THREE.Material) {
    const s = new THREE.Mesh(this.k.own(new THREE.SphereGeometry(r, 32, 16)), this.mat(m));
    s.position.z = r;
    const g = new THREE.Group();
    g.add(s);
    return g;
  }
  /** a ring lying on the face (radius R, tube r), optionally only an arc from a0 */
  ring(R: number, r: number, m: MatName | THREE.Material, arc = TAU, a0 = 0) {
    const geo = this.k.own(new THREE.TorusGeometry(R, r, 18, 96, arc));
    geo.rotateZ(a0);
    geo.translate(0, 0, r);
    return new THREE.Mesh(geo, this.mat(m));
  }
  /** a round rod along a path on the face; smooth bends through the points, or sharp corners */
  tube(pts: XY[], r: number, m: MatName | THREE.Material, o: { smooth?: boolean; closed?: boolean; segs?: number; caps?: boolean; z?: number } = {}) {
    const z = o.z ?? r;
    const v = pts.map(([x, y]) => new THREE.Vector3(x, y, z));
    let curve: THREE.Curve<THREE.Vector3>;
    if (o.smooth === false) {
      const path = new THREE.CurvePath<THREE.Vector3>();
      for (let i = 0; i < v.length - 1; i++) path.add(new THREE.LineCurve3(v[i], v[i + 1]));
      if (o.closed) path.add(new THREE.LineCurve3(v[v.length - 1], v[0]));
      curve = path;
    } else curve = new THREE.CatmullRomCurve3(v, !!o.closed, "centripetal");
    const geo = this.k.own(new THREE.TubeGeometry(curve, o.segs ?? Math.max(24, pts.length * 24), r, 20, !!o.closed));
    const g = new THREE.Group() as THREE.Group & { curve: THREE.Curve<THREE.Vector3>; body: THREE.Mesh; caps: THREE.Object3D[] };
    const body = new THREE.Mesh(geo, this.mat(m));
    g.add(body);
    g.curve = curve;
    g.body = body;
    g.caps = [];
    if (o.caps !== false && !o.closed) {
      for (const p of [v[0], v[v.length - 1]]) {
        const c = new THREE.Mesh(this.k.own(new THREE.SphereGeometry(r, 20, 12)), this.mat(m));
        c.position.copy(p);
        g.add(c);
        g.caps.push(c);
      }
    }
    return g;
  }
  /** show a tube from its start to fraction f of its length (its end cap follows) */
  draw(t: ReturnType<Mark["tube"]>, f: number) {
    const idx = t.body.geometry.index!;
    const per = 20 * 6;
    const segs = idx.count / per;
    t.body.geometry.setDrawRange(0, Math.round(segs * Math.max(0, Math.min(1, f))) * per);
    t.visible = f > 0.002;
    if (t.caps[1]) t.caps[1].position.copy(t.curve.getPointAt(Math.max(0.0001, Math.min(1, f))));
  }
  /** an arrow head (a rounded triangle) pointing along +x from its tip at 0 */
  head(len: number, w: number, d: number, m: MatName | THREE.Material) {
    return this.slab(poly([[0, 0], [-len, w / 2], [-len, -w / 2]], [0.014, 0.012, 0.012]), d, m, 0.008);
  }
  /** a rod with a head: from a to b on the face */
  arrow(a: XY, b: XY, r: number, m: MatName | THREE.Material, headLen = r * 5.5) {
    const g = new THREE.Group();
    const ang = Math.atan2(b[1] - a[1], b[0] - a[0]);
    const end: XY = [b[0] - Math.cos(ang) * headLen * 0.8, b[1] - Math.sin(ang) * headLen * 0.8];
    g.add(this.tube([a, end], r, m, { smooth: false }));
    g.add(put(this.head(headLen, headLen * 1.05, r * 2, m), b[0], b[1], 0, ang));
    return g;
  }
  /** a bent arrow along an arc (centre c, radius R, from angle a0 to a1) */
  arcArrow(c: XY, R: number, a0: number, a1: number, r: number, m: MatName | THREE.Material, headLen = r * 5.5) {
    const g = new THREE.Group();
    const dir = Math.sign(a1 - a0);
    const stop = a1 - (dir * headLen * 0.75) / R;
    const n = 32;
    const pts: XY[] = [];
    for (let i = 0; i <= n; i++) {
      const a = a0 + ((stop - a0) * i) / n;
      pts.push([c[0] + Math.cos(a) * R, c[1] + Math.sin(a) * R]);
    }
    g.add(this.tube(pts, r, m));
    const tip: XY = [c[0] + Math.cos(a1) * R, c[1] + Math.sin(a1) * R];
    g.add(put(this.head(headLen, headLen * 1.05, r * 2, m), tip[0], tip[1], 0, a1 + (dir * Math.PI) / 2 - dir * 0.18));
    return g;
  }

  /** a sheet: porcelain with a folded corner and printed lines */
  page(w: number, h: number, o: { fold?: number; lines?: number; d?: number; m?: MatName; line?: MatName; first?: MatName; margin?: number; gap?: number; widths?: number[] } = {}): Page {
    const f = o.fold ?? Math.min(w, h) * 0.26;
    const d = o.d ?? 0.032;
    const g = new THREE.Group() as Page;
    const r = 0.018;
    const outline: XY[] = f > 0
      ? [[-w / 2, -h / 2], [w / 2, -h / 2], [w / 2, h / 2 - f], [w / 2 - f, h / 2], [-w / 2, h / 2]]
      : [[-w / 2, -h / 2], [w / 2, -h / 2], [w / 2, h / 2], [-w / 2, h / 2]];
    g.add(this.slab(poly(outline, f > 0 ? [r, r, 0.006, 0.006, r] : r), d, o.m ?? "porcelain", 0.008));
    if (f > 0) {
      const fold = this.slab(poly([[w / 2 - f, h / 2], [w / 2 - f, h / 2 - f], [w / 2, h / 2 - f]], [0.004, 0.014, 0.004]), 0.012, "fold", 0.004);
      fold.position.z = d;
      g.add(fold);
    }
    g.lines = [];
    const n = o.lines ?? 0;
    const mx = Math.max(0.05, w * 0.15);
    const gap = o.gap ?? Math.min(0.07, (h - 0.12) / Math.max(1, n));
    const top = h / 2 - (o.margin ?? Math.max(f * 0.55, 0.08));
    for (let i = 0; i < n; i++) {
      const y = top - i * gap;
      // lines beside the fold stop short of it
      const room = y > h / 2 - f ? w - 2 * mx - f * 0.85 : w - 2 * mx;
      const lw = room * (o.widths?.[i % o.widths.length] ?? (i === n - 1 ? 0.6 : i % 3 === 1 ? 0.86 : 1));
      const line = this.bar(lw, 0.022, 0.008, i === 0 && o.first ? o.first : o.line ?? "print");
      line.geometry.translate(lw / 2, 0, 0);
      put(line, -w / 2 + mx, y, d);
      g.add(line);
      g.lines.push(line);
    }
    g.top = d;
    return g;
  }

  /** a number or short word printed on a small part (a canvas, in the system font) */
  label(text: string, w: number, h: number, colour = "#17191e", weight = 700) {
    const c = document.createElement("canvas");
    c.width = 256;
    c.height = Math.max(32, Math.round((256 * h) / w));
    const g = c.getContext("2d")!;
    g.fillStyle = colour;
    g.font = `${weight} ${Math.round(c.height * 0.78)}px ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif`;
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillText(text, c.width / 2, c.height / 2 + c.height * 0.04);
    const tex = this.k.own(new THREE.CanvasTexture(c));
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 8;
    const mesh = new THREE.Mesh(this.k.own(new THREE.PlaneGeometry(w, h)), this.k.own(new THREE.MeshStandardMaterial({ map: tex, transparent: true, roughness: 0.4, depthWrite: false })));
    mesh.userData.noShadow = true;
    mesh.position.z = 0.0015;
    return mesh;
  }


  /** a small pill with a word on it (a file type) */
  tag(text: string, m: MatName = "ink", w = 0.15) {
    const g = new THREE.Group();
    g.add(this.bar(w, 0.066, 0.014, m, 0.018));
    g.add(put(this.label(text, w * 0.82, 0.05, m === "porcelain" || m === "tint" ? "#17191e" : "#f5f6f8", 800), 0, 0, 0.014));
    return g;
  }

  // ---------- the file types: each a part with a fill(f) that builds its content ----------
  /** a photo: porcelain mount, sky, two hills and a sun */
  photo(w: number, h: number): Obj {
    const g = new THREE.Group() as Obj;
    g.add(this.slab(rr(w, h, 0.022), 0.03, "porcelain", 0.008));
    const pw = w - 0.05, ph = h - 0.05;
    g.add(put(this.bar(pw, ph, 0.004, "tint", 0.012), 0, 0, 0.03));
    const hills = new THREE.Group();
    const a = this.slab(poly([[-pw / 2, -ph / 2], [-pw * 0.1, ph * 0.2], [pw * 0.3, -ph / 2]], [0.008, 0.03, 0.008]), 0.01, "enamel", 0.003);
    const b = this.slab(poly([[-pw * 0.02, -ph / 2], [pw * 0.26, ph * 0.04], [pw / 2, -ph / 2]], [0.008, 0.03, 0.008]), 0.014, "deep", 0.003);
    hills.add(a, b);
    hills.position.set(0, -ph / 2, 0.034);
    a.position.y = b.position.y = ph / 2;
    const sun = put(this.disc(ph * 0.12, 0.012, "steel"), pw * 0.25, ph * 0.22, 0.034);
    g.add(hills, sun);
    g.top = 0.03;
    g.fill = (f) => {
      hills.scale.y = Math.max(0.001, ease(seg(f, 0, 0.7)));
      sun.position.y = mix(-ph * 0.1, ph * 0.22, ease(seg(f, 0.3, 1)));
      alpha(sun, seg(f, 0.3, 0.45));
    };
    return g;
  }
  /** a document: lines of text */
  doc(w: number, h: number, n = 6): Obj {
    const g = this.page(w, h, { lines: n, widths: [0.62, 1, 1, 0.92, 1, 0.55], first: "enamel" }) as unknown as Obj;
    const lines = (g as unknown as Page).lines;
    g.fill = (f) => lines.forEach((l, i) => (l.scale.x = Math.max(0.001, ease(seg(f, i / lines.length, (i + 1.6) / lines.length)))));
    return g;
  }
  /** a spreadsheet: a header row and cells */
  sheet(w: number, h: number, cols = 3, rows = 5): Obj {
    const pg = this.page(w, h, { fold: 0.07 });
    const g = pg as unknown as Obj;
    const cw = (w - 0.09) / cols, ch = Math.min(0.062, (h - 0.14) / rows);
    const cells: THREE.Mesh[] = [];
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
      const cell = this.bar(cw - 0.012, ch - 0.016, 0.008, r === 0 ? "enamel" : c === 0 ? "deep" : "print", 0.006);
      put(cell, -w / 2 + 0.045 + cw * (c + 0.5), h / 2 - 0.1 - ch * r, pg.top);
      if (r === 0 && c === cols - 1) cell.scale.x = 0.7;
      g.add(cell);
      cells.push(cell);
    }
    g.fill = (f) => cells.forEach((c, i) => c.scale.setScalar(Math.max(0.001, ease(seg(f, i / cells.length * 0.8, i / cells.length * 0.8 + 0.25)))));
    return g;
  }
  /** a slide: a title and a bar chart */
  slide(w: number, h: number): Obj {
    const g = new THREE.Group() as Obj;
    g.add(this.slab(rr(w, h, 0.02), 0.03, "porcelain", 0.008));
    g.add(put(this.bar(w * 0.45, 0.026, 0.008, "print"), -w * 0.2, h / 2 - 0.055, 0.03));
    g.add(put(this.bar(w * 0.3, 0.018, 0.008, "print"), -w * 0.275, h / 2 - 0.095, 0.03));
    const bars: THREE.Mesh[] = [];
    [0.32, 0.55, 0.42, 0.78].forEach((v, i) => {
      const bh = (h - 0.16) * v;
      const b = this.bar(0.042, bh, 0.012, i === 3 ? "deep" : "enamel", 0.008);
      b.geometry.translate(0, bh / 2, 0);
      put(b, w * 0.02 + i * 0.058, -h / 2 + 0.04, 0.03);
      g.add(b);
      bars.push(b);
    });
    g.top = 0.03;
    g.fill = (f) => bars.forEach((b, i) => (b.scale.y = Math.max(0.001, ease(seg(f, i * 0.15, i * 0.15 + 0.5)))));
    return g;
  }
  /** a web page in its window */
  web(w: number, h: number): Obj {
    const g = new THREE.Group() as Obj;
    g.add(this.slab(rr(w, h, 0.02), 0.03, "porcelain", 0.008));
    g.add(put(this.bar(w - 0.02, 0.05, 0.008, "ink", 0.014), 0, h / 2 - 0.035, 0.03));
    for (let i = 0; i < 3; i++) g.add(put(this.disc(0.009, 0.004, i === 0 ? "enamel" : "print"), -w / 2 + 0.04 + i * 0.028, h / 2 - 0.035, 0.038));
    const parts = [
      put(this.bar(w * 0.62, 0.075, 0.01, "enamel", 0.012), -w * 0.12, h / 2 - 0.13, 0.03),
      put(this.bar(w * 0.24, 0.075, 0.01, "tint", 0.012), w * 0.34, h / 2 - 0.13, 0.03),
      put(this.bar(w * 0.8, 0.02, 0.008, "print"), -w * 0.03, h / 2 - 0.205, 0.03),
      put(this.bar(w * 0.6, 0.02, 0.008, "print"), -w * 0.13, h / 2 - 0.245, 0.03),
    ];
    g.add(...parts);
    g.top = 0.03;
    g.fill = (f) => parts.forEach((p, i) => alpha(p, seg(f, i * 0.2, i * 0.2 + 0.3)));
    return g;
  }
  /** a PDF: a page of text with its tag */
  pdf(w: number, h: number, n = 5): Obj {
    const g = this.doc(w, h, n);
    g.add(put(this.tag("PDF"), -w / 2 + 0.1, -h / 2 + 0.07, (g as unknown as Page).top));
    return g;
  }

  /** finish: the model the stage shows */
  done(update: (p: number, t: number) => void, o: { rest?: number; view?: Model["view"] } = {}): Model {
    return { root: this.root, update, rest: o.rest ?? 1, bounds: this.tile, view: { yaw: -0.3, pitch: 0.98, zoom: 0.84, ...o.view } };
  }
}

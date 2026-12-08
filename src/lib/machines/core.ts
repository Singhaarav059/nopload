// The working machines' core: one frame loop for every machine on the page, the
// job's progress, a completion beat, a still for reduced motion, and a pause while
// the machine is off-screen or the tab is hidden. Each kind (./kinds/*.ts) is
// a little object of HTML and CSS: `draw` places its parts for a frame using
// transform and opacity only, and writes text only when it changes.
// Materials (aluminium, steel, rubber, paper, navy paint) are colour tokens on
// .mx; dark mode re-lights the same objects (a dimmer key light), it doesn't invert them.
import type { Doc, Variant } from "./rules";

// t: seconds of work (a kind's cycle repeats on it; phase 0 is its rest pose);
// p: the job's progress, 0–1, smoothed; k: the file arriving, 0–1;
// d: the completion beat, 0–1; on: the motor is running.
export type Frame = { t: number; p: number; k: number; d: number; on: boolean };
export type Parts = Record<string, HTMLElement[]>;
export type Def = {
  css: string; // rules for .mx-<kind>
  html: (v: Variant) => string; // parts are named with data-r="name"
  cyc?: number; // seconds per work cycle
  draw: (r: Parts, f: Frame, v: Variant) => void;
};
export type State = "idle" | "working" | "done" | "error";
export type Ctl = { set: (progress: number | undefined, state: State) => void; destroy: () => void };

// ---- small helpers the kinds share
export const cl = (x: number, a = 0, b = 1) => (x < a ? a : x > b ? b : x);
export const seg = (x: number, a: number, b: number) => cl((x - a) / (b - a));
export const eo = (x: number) => 1 - (1 - x) ** 3; // ease out
export const io = (x: number) => (x < 0.5 ? 4 * x * x * x : 1 - (-2 * x + 2) ** 3 / 2); // ease in-out
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const ph = (f: Frame, cyc: number) => (f.t / cyc) % 1; // the cycle's phase
const cache = new WeakMap<HTMLElement, Record<string, string>>();
const put = (e: HTMLElement | undefined, k: string, v: string, w: (e: HTMLElement, v: string) => void) => {
  if (!e) return;
  let c = cache.get(e);
  if (!c) cache.set(e, (c = {}));
  if (c[k] !== v) { c[k] = v; w(e, v); }
};
export const tf = (e: HTMLElement | undefined, s: string) => put(e, "t", s, (e, v) => { e.style.transform = v; });
export const op = (e: HTMLElement | undefined, o: number) => put(e, "o", o >= 0.999 ? "1" : o.toFixed(3), (e, v) => { e.style.opacity = v; });
export const tx = (e: HTMLElement | undefined, s: string) => put(e, "x", s, (e, v) => { e.textContent = v; });
export const clip = (e: HTMLElement | undefined, s: string) => put(e, "p", s, (e, v) => { e.style.clipPath = v; });
export const on = (e: HTMLElement | undefined, cls: string, yes: boolean) => put(e, "c" + cls, yes ? "1" : "", (e) => { e.classList.toggle(cls, yes); });
export const xy = (x: number, y: number, r = 0, s = 1) =>
  `translate(${x.toFixed(2)}px,${y.toFixed(2)}px)` + (r ? ` rotate(${r.toFixed(2)}deg)` : "") + (s !== 1 ? ` scale(${s.toFixed(3)})` : "");

// A part: <i class=c> at x,y, w×h, named r (for draw), with more style s and children.
export const P = (c: string, x: number, y: number, w: number, h: number, r = "", s = "", inner = "") =>
  `<i class="${c}"${r ? ` data-r="${r}"` : ""} style="left:${x}px;top:${y}px;width:${w}px;height:${h}px;${s}">${inner}</i>`;
// A soft contact shadow under a part standing on the desk.
export const SH = (x: number, y: number, w: number, h = 14) => P("sh", x, y, w, h);
// The result tag rising into place during the completion beat.
export function pop(e: HTMLElement | undefined, d: number, a = 0.35) {
  const k = eo(seg(d, a, 1));
  op(e, k);
  tf(e, xy(0, (1 - k) * 6));
}

// The edge of a document seen side-on (a stack's slabs), per medium.
export const EDGE: Record<Doc, string> = {
  paper: "var(--pp)", text: "var(--pp)", code: "var(--pp)", sheet: "var(--pp)", tape: "var(--pp)",
  photo: "linear-gradient(90deg,var(--pp) 0 6%,#8F98A3 6% 94%,var(--pp) 94%)", film: "var(--r1)", parcel: "#CDBFA5", token: "var(--s1)",
};

// A document of the tool's medium, w×h, at x,y (its own parts are fixed; the kind moves it).
export function doc(v: Variant, w: number, h: number, x = 0, y = 0, r = "", extra = ""): string {
  const at = `left:${x}px;top:${y}px;width:${w}px;height:${h}px;--mk:${v.mark}`;
  const n = r ? ` data-r="${r}"` : "";
  return `<i class="dc dc-${v.doc} ${extra}"${n} style="${at}">${INNER[v.doc](v)}</i>`;
}
const lines = (v: Variant, k: number) => {
  let s = "";
  for (let i = 0; i < k; i++) s += `<b style="width:${54 + Math.round(((v.seed * 97 + i * 37) % 1) * 36)}%"></b>`;
  return s;
};
const INNER: Record<Doc, (v: Variant) => string> = {
  paper: (v) => `<em></em><span class="tl">${lines(v, 5)}</span>`,
  photo: (v) => `<span class="im"><u style="left:${18 + v.seed * 30}%"></u><s></s></span>`,
  film: () => `<span class="fr"></span><span class="fr" style="left:52%"></span>`,
  tape: (v) => `<em></em><svg viewBox="0 0 40 20" preserveAspectRatio="none"><path d="${wave(v)}"/></svg>`,
  sheet: () => `<em></em><span class="gd"></span>`,
  text: (v) => `<span class="tl">${lines(v, 6)}</span>`,
  code: (v) => `<span class="tl cd">${lines(v, 5)}</span><em></em>`,
  parcel: () => `<span class="zp"></span>`,
  token: () => `<span class="ho"></span><span class="em"></span>`,
};
function wave(v: Variant) {
  let d = "";
  for (let i = 0; i < 20; i++) {
    const a = 2 + Math.abs(Math.sin(i * 1.7 + v.seed * 9)) * 7 * (0.5 + 0.5 * Math.sin(i / 3));
    d += `M${i * 2 + 1} ${10 - a}V${10 + a}`;
  }
  return d;
}

// ---- styles: injected once, each kind's own rules added the first time it mounts
const BASE = `.mx{position:relative;width:320px;height:220px;contain:strict;font:600 8px/1 var(--font-geist-mono),ui-monospace,Menlo,monospace;letter-spacing:.04em;color:var(--ink);-webkit-user-select:none;user-select:none;pointer-events:none;
--ink:#1F2B4D;--mut:#7A808A;--a1:#F4F5F6;--a2:#D6D9DD;--s1:#C3C8CE;--s2:#9CA2AA;--r1:#2E3034;--r2:#1D1F22;--n1:#29365C;--n2:#1F2B4D;--pp:#FBFAF6;--pe:#E9E7E1;--ln:#CDD1D7;
--hi:rgba(255,255,255,.95);--lo:rgba(16,20,28,.16);--sh:rgba(16,20,28,.24);--cs:rgba(16,20,28,.14);--c1:#80868E;--c2:#EEF0F2;--c3:#AEB3BA;--c4:#737981;--lcd:#191B1F;--lt:#ECE8DE;--ac:#F7941D;--bed:#E6E8EB}
:root[data-theme=dark] .mx{--a1:#9EA3AA;--a2:#6F757D;--s1:#858B93;--s2:#5D636B;--r1:#26282C;--r2:#141518;--n1:#26335A;--n2:#18213D;--pp:#DEDBD3;--pe:#C3C0B8;--ln:#AEB2B8;--hi:rgba(255,255,255,.38);--lo:rgba(0,0,0,.4);--sh:rgba(0,0,0,.62);--cs:rgba(0,0,0,.4);--c1:#555B63;--c2:#B9BDC3;--c3:#7D838B;--c4:#4C5259;--lcd:#0E0F12;--lt:#D9D5CB;--bed:#3A3E45;--mut:#8D939C}
@media (prefers-color-scheme:dark){:root:not([data-theme=light]) .mx{--a1:#9EA3AA;--a2:#6F757D;--s1:#858B93;--s2:#5D636B;--r1:#26282C;--r2:#141518;--n1:#26335A;--n2:#18213D;--pp:#DEDBD3;--pe:#C3C0B8;--ln:#AEB2B8;--hi:rgba(255,255,255,.38);--lo:rgba(0,0,0,.4);--sh:rgba(0,0,0,.62);--cs:rgba(0,0,0,.4);--c1:#555B63;--c2:#B9BDC3;--c3:#7D838B;--c4:#4C5259;--lcd:#0E0F12;--lt:#D9D5CB;--bed:#3A3E45;--mut:#8D939C}}
.mx.mx-err{opacity:.72}
.mx *{position:absolute;box-sizing:border-box;display:block;font-style:normal;text-decoration:none}
.mx .al{background:linear-gradient(var(--a1),var(--a2));box-shadow:inset 0 1px 0 var(--hi),inset 0 -1px 0 var(--lo),0 1px 1px var(--lo),0 8px 16px -10px var(--sh)}
.mx .st{background:linear-gradient(var(--s1),var(--s2));box-shadow:inset 0 1px 0 var(--hi),inset 0 -1px 0 var(--lo),0 1px 1px var(--lo)}
.mx .rb{background:linear-gradient(var(--r1),var(--r2));box-shadow:inset 0 1px 0 rgba(255,255,255,.1),0 1px 1px var(--lo),0 8px 16px -10px var(--sh)}
.mx .nv{background:linear-gradient(var(--n1),var(--n2));box-shadow:inset 0 1px 0 rgba(255,255,255,.16),inset 0 -1px 0 rgba(0,0,0,.3),0 1px 1px var(--lo),0 8px 16px -10px var(--sh)}
.mx .rod{background:linear-gradient(90deg,var(--c1),var(--c2) 38%,var(--c3) 64%,var(--c4))}
.mx .rodh{background:linear-gradient(var(--c2),var(--c3) 55%,var(--c4))}
.mx .sh{border-radius:50%;background:radial-gradient(closest-side,var(--sh),transparent)}
.mx .bed{background:var(--bed);box-shadow:inset 0 1px 2px var(--lo)}
.mx .lcd{background:var(--lcd);color:var(--lt);border-radius:3px;box-shadow:inset 0 1px 2px rgba(0,0,0,.7),0 1px 0 var(--hi);display:flex;align-items:center;justify-content:center;white-space:nowrap;font-variant-numeric:tabular-nums;letter-spacing:.08em}
.mx .led{width:5px;height:5px;border-radius:50%;background:#4A4E55;box-shadow:inset 0 1px 1px rgba(0,0,0,.6),0 1px 0 var(--hi)}
.mx .led.on{background:var(--ac);box-shadow:inset 0 -1px 1px rgba(120,50,0,.45),0 1px 0 var(--hi)}
.mx .sc{width:4px;height:4px;border-radius:50%;background:linear-gradient(var(--c2),var(--c4));box-shadow:0 0 0 .5px var(--lo)}
.mx .kb{border-radius:50%;background:radial-gradient(circle at 50% 35%,var(--a1),var(--a2) 70%);box-shadow:inset 0 0 0 1px var(--lo),0 1px 1px var(--lo),0 4px 8px -4px var(--sh)}
.mx .tag{padding:4px 6px 3px;border-radius:2px;background:var(--pp);color:var(--ink);white-space:nowrap;box-shadow:0 0 0 .5px var(--lo),0 2px 4px -1px var(--cs);font-variant-numeric:tabular-nums}
.mx .tag:before{content:"";position:absolute;left:-3px;top:50%;width:3px;height:6px;margin-top:-3px;border-radius:3px 0 0 3px;background:var(--mk,var(--ink))}
.mx .lb{color:var(--mut);font-size:7px;letter-spacing:.12em}
.mx .dc{border-radius:2px;background:var(--pp);overflow:hidden;box-shadow:0 0 0 .5px var(--lo),0 1px 1.5px var(--lo),0 3px 6px -3px var(--cs)}
.mx .dc em{left:12%;top:10%;width:34%;height:6%;min-height:2px;border-radius:1px;background:var(--mk)}
.mx .dc .tl{left:12%;right:12%;top:24%;bottom:10%;display:flex;flex-direction:column;justify-content:space-between;position:absolute}
.mx .dc .tl b{position:static;height:1.5px;border-radius:1px;background:var(--ln)}
.mx .dc-text .tl{top:12%}
.mx .dc-code{background:var(--pp)}.mx .dc-code .tl{top:12%;bottom:22%}.mx .dc-code .tl b:nth-child(2n){margin-left:14%}.mx .dc-code .tl b:nth-child(3){background:var(--n1);opacity:.55}.mx .dc-code em{top:auto;bottom:9%;width:20%}
.mx .dc-photo{padding:0;border:3px solid var(--pp);border-bottom-width:9px}
.mx .dc-photo .im{inset:0;background:linear-gradient(#C3CCD4,#DCE1E5 62%,#8F98A3 62%)}
.mx .dc-photo .im u{top:22%;width:16%;aspect-ratio:1;border-radius:50%;background:#F2EEE6}
.mx .dc-photo .im s{left:0;right:0;bottom:0;height:56%;background:#6F7A88;clip-path:polygon(0 100%,0 55%,22% 30%,40% 52%,62% 12%,100% 62%,100% 100%)}
.mx .dc-film{background:var(--r1);border-radius:1px}
.mx .dc-film:before,.mx .dc-film:after{content:"";position:absolute;left:2px;right:2px;height:2px;background:repeating-linear-gradient(90deg,#D9D5CB 0 2px,transparent 2px 5px)}
.mx .dc-film:before{top:2px}.mx .dc-film:after{bottom:2px}
.mx .dc-film .fr{left:6%;top:18%;width:42%;bottom:18%;border-radius:1px;background:linear-gradient(#B9C2CB 55%,#77818D 55%)}
.mx .dc-tape svg{left:10%;right:10%;top:30%;height:56%;width:80%;overflow:visible}
.mx .dc-tape path{stroke:var(--n2);stroke-width:1.1;stroke-linecap:round;opacity:.7;vector-effect:non-scaling-stroke}
.mx .dc-sheet .gd{left:8%;right:8%;top:24%;bottom:10%;background:linear-gradient(90deg,var(--ln) 1px,transparent 1px) 0 0/25% 100%,linear-gradient(var(--ln) 1px,transparent 1px) 0 0/100% 20%;box-shadow:inset -1px -1px 0 var(--ln)}
.mx .dc-parcel{background:linear-gradient(#D9CDB6,#C7B99E);border-radius:3px}
.mx .dc-parcel .zp{left:46%;width:8%;top:0;bottom:0;background:repeating-linear-gradient(#8B7E66 0 1px,transparent 1px 3px)}
.mx .dc-token{background:linear-gradient(var(--s1),var(--s2));border-radius:4px;box-shadow:inset 0 1px 0 var(--hi),0 1px 1.5px var(--lo)}
.mx .dc-token .ho{left:10%;top:50%;width:14%;aspect-ratio:1;border-radius:50%;transform:translateY(-50%);background:var(--bed);box-shadow:inset 0 1px 1px var(--lo)}
.mx .dc-token .em{left:34%;right:12%;top:38%;height:24%;background:repeating-linear-gradient(90deg,var(--c4) 0 2px,transparent 2px 4px);opacity:.55;border-radius:1px}
`;
let sheet: HTMLStyleElement | null = null;
const added = new Set<string>();
function style(kind: string, css: string) {
  if (!sheet) {
    sheet = document.createElement("style");
    sheet.dataset.machines = "";
    sheet.textContent = BASE;
    document.head.append(sheet);
  }
  if (!added.has(kind)) { added.add(kind); sheet.textContent += css; }
}

// ---- the loop: one requestAnimationFrame for every visible, running machine
type Live = {
  def: Def; v: Variant; parts: Parts; host: HTMLElement;
  t: number; p: number; target: number | undefined; k: number; d: number; state: State; seen: boolean; since: number; rest: number;
};
const live = new Set<Live>();
let raf = 0, last = 0;
const reduce = () => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
const draw = (m: Live) => m.def.draw(m.parts, { t: m.t, p: m.p, k: m.k, d: m.d, on: m.state === "working" }, m.v);
function frame(now: number) {
  raf = 0;
  const dt = Math.min(0.05, last ? (now - last) / 1000 : 0.016);
  last = now;
  let busy = false;
  for (const m of live) {
    if (!m.seen || document.hidden) continue;
    m.k = Math.min(1, m.k + dt / 0.5);
    if (m.state === "working") {
      m.t += dt;
      const goal = m.target ?? 0.92 * (1 - Math.exp(-(now - m.since) / 7000)); // no number yet: creep, never arrive
      m.p += (goal - m.p) * (1 - Math.exp(-dt / 0.25));
      busy = true;
    } else if (m.state === "done") {
      // finish the stroke quickly (to the cycle's rest pose), then play the beat
      if (m.t < m.rest) { m.t = Math.min(m.rest, m.t + dt * 3); busy = true; }
      else if (m.d < 1) { m.d = Math.min(1, m.d + dt / 0.9); busy = true; }
      m.p += (1 - m.p) * (1 - Math.exp(-dt / 0.15));
      if (1 - m.p > 0.001) busy = true;
    } else if (m.state === "idle") { m.t += dt; busy = true; }
    draw(m);
  }
  if (busy) { raf = requestAnimationFrame(frame); } else last = 0;
}
const wake = () => { if (!raf && live.size && !reduce()) { last = 0; raf = requestAnimationFrame(frame); } };
if (typeof document !== "undefined") document.addEventListener("visibilitychange", () => { if (!document.hidden) wake(); });

export function mount(host: HTMLElement, def: Def, v: Variant): Ctl {
  style(v.kind, def.css);
  host.classList.add("mx", "mx-" + v.kind);
  host.innerHTML = def.html(v);
  const parts: Parts = {};
  host.querySelectorAll<HTMLElement>("[data-r]").forEach((e) => (parts[e.dataset.r!] ??= []).push(e));
  const m: Live = { def, v, parts, host, t: 0, p: 0, target: undefined, k: 0, d: 0, state: "working", seen: true, since: performance.now(), rest: 0 };
  const io = typeof IntersectionObserver === "function"
    ? new IntersectionObserver(([e]) => { m.seen = e.isIntersecting; if (m.seen) wake(); })
    : null;
  io?.observe(host);
  live.add(m);
  const still = () => { // reduced motion: one considered pose per change, no loop
    m.k = 1;
    m.t = (def.cyc ?? 2) * 0.35;
    m.p = m.state === "done" ? 1 : m.target ?? 0.5;
    m.d = m.state === "done" ? 1 : 0;
    draw(m);
  };
  const ctl: Ctl = {
    set(progress, state) {
      m.target = progress == null || !(progress >= 0) ? undefined : cl(progress);
      if (state === "done" && m.state !== "done") { const c = def.cyc ?? 2; m.rest = Math.ceil(m.t / c - 0.02) * c; m.d = 0; }
      if (state === "working" && m.state !== "working") { m.d = 0; m.since = performance.now(); }
      m.state = state;
      host.classList.toggle("mx-err", state === "error");
      if (reduce()) still(); else { draw(m); wake(); }
    },
    destroy() { live.delete(m); io?.disconnect(); host.innerHTML = ""; host.classList.remove("mx", "mx-" + v.kind, "mx-err"); },
  };
  if (reduce()) still(); else { draw(m); wake(); }
  return ctl;
}

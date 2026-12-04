// Puts an icon together: the subject, the action mark on its lower right (a
// small subject when there's no mark of that name), and the tag, each drawn
// by the pen with the tool's own seed.
import { draw, fill, rng, type Drawn } from "./pen";
import { SUBJECTS, MODS, type Icon } from "./glyphs";
import { mini } from "./mini";

const tight = (d: Drawn): Drawn => ({ ...d, ink: mini(d.ink), dots: d.dots && mini(d.dots) });

export type Art = {
  fill: string;
  ink: Drawn;
  mod?: Drawn & { name: string };
  tag?: string;
  from?: string;
};

const cache = new Map<string, Art>();

export function compose(icon: Icon, seed: string): Art {
  const key = `${seed}|${icon.s}|${icon.m ?? ""}|${icon.t ?? ""}|${icon.f ?? ""}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const rand = rng(seed);
  const sub = SUBJECTS[icon.s] ?? SUBJECTS.file;
  // With a mark, the subject steps up and left to make room for it.
  const at = icon.m ? { x: 1, y: 1, s: 0.84 } : { x: 0, y: 0, s: 1 };
  const art: Art = { fill: mini(fill(sub.fill, at)), ink: tight(draw(sub.ink, rand, at)) };
  if (icon.m) {
    const mod = MODS[icon.m];
    const small = SUBJECTS[icon.m];
    const d = mod ? draw(mod, rand, { x: 30, y: 30, s: 1 }, 0.6) : small ? draw(small.ink, rand, { x: 28.5, y: 28.5, s: 0.4 }, 0.5) : null;
    if (d) art.mod = { ...tight(d), name: icon.m };
  }
  if (icon.t) art.tag = icon.t;
  if (icon.f) art.from = icon.f;
  if (cache.size > 2000) cache.clear();
  cache.set(key, art);
  return art;
}

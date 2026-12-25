import type { Doc, Obj, Rect } from "./doc";
import { bounds, meets, reads, union } from "./geom";

export function draws(object: Obj) {
  return !object.hidden && !(object.kind === "text" && object.orig === object.text);
}

// Compile background repairs separately so a text edit can never cover another
// foreground layer with its repair tile.
export function layers(document: Doc, region: Rect | null, skip?: string) {
  const background: (Rect & { asset: string })[] = [];
  const foreground: Obj[] = [];
  for (const object of document.objects) {
    if (object.id === skip || !draws(object)) continue;
    if (region && !meets(bounds(object, document), region)) continue;
    if (object.kind === "patch") {
      background.push(object);
    } else {
      foreground.push(object);
      if (object.kind === "text" && object.under) background.push(object.under);
    }
  }
  return { background, foreground };
}

export function damage(before: Doc, after: Doc): Rect | null {
  if (before.base !== after.base || before.w !== after.w || before.h !== after.h) {
    return { x: 0, y: 0, w: after.w, h: after.h };
  }
  let region = before.protect === after.protect ? null : union(before.protect ?? null, after.protect ?? null);
  const previous = new Map(before.objects.map((object, index) => [object.id, { object, index }]));
  after.objects.forEach((object, index) => {
    const old = previous.get(object.id);
    previous.delete(object.id);
    if (old?.object === object && old.index === index) return;
    region = union(region, bounds(object, after));
    if (old) region = union(region, bounds(old.object, before));
  });
  for (const { object } of previous.values()) region = union(region, bounds(object, before));
  if (!region) return null;

  // Pixel readers consume the previous layers. Follow dependencies until the
  // repaint includes every connected source and destination, in any stack order.
  const pending = after.objects.flatMap((object) => {
    if (!draws(object)) return [];
    const source = reads(object);
    return source ? [{ source, target: bounds(object, after) }] : [];
  });
  for (let grew = true; grew && pending.length;) {
    grew = false;
    for (let i = pending.length - 1; i >= 0; i--) {
      const { source, target } = pending[i];
      if (!meets(source, region) && !meets(target, region)) continue;
      region = union(union(region, source), target)!;
      pending.splice(i, 1);
      grew = true;
    }
  }
  const x = Math.max(0, Math.floor(region.x));
  const y = Math.max(0, Math.floor(region.y));
  const w = Math.min(after.w, Math.ceil(region.x + region.w)) - x;
  const h = Math.min(after.h, Math.ceil(region.y + region.h)) - y;
  return w > 0 && h > 0 ? { x, y, w, h } : null;
}

import assert from "node:assert/strict";
import test from "node:test";
import { FULL_QUAD, perspectivePlan, warpPerspective } from "../src/lib/kit/lib/photo-perspective.ts";

const gradient = (w, h) => Uint8ClampedArray.from({ length: w*h*4 }, (_, i) => {
  const p = Math.floor(i/4);
  return [p%w, Math.floor(p/w), 170, 255][i%4];
});

test("identity preserves every channel and pixel", () => {
  const w = 37, h = 19, src = gradient(w,h), p = perspectivePlan(FULL_QUAD,w,h);
  assert.equal(p.width,w); assert.equal(p.height,h);
  assert.deepEqual(warpPerspective(src,w,h,p), src);
});

test("asymmetric trapezoid uses projective, not bilinear, sampling", () => {
  const w = 101, h = 101, src = gradient(w,h);
  const p = perspectivePlan([[.2,.1],[.8,.1],[1,.9],[0,.9]], w,h);
  assert.deepEqual([p.width,p.height], [101,83]);
  const result = warpPerspective(src,w,h,p);
  assert.deepEqual([...result.slice(4*(41*101+50), 4*(41*101+50)+4)], [50,40,170,255]);
});

test("transparent neighbours do not bleed hidden colors", () => {
  const px = new Uint8ClampedArray([255,0,0,0, 0,0,255,255, 255,0,0,0, 0,0,255,255]);
  const result = warpPerspective(px,2,2,{width:2,height:2,map:[0,0,.5,0,0,.5,0,0]});
  assert.deepEqual([...result.slice(0,4)], [0,0,255,128]);
});

test("rejects crossed, collapsed and non-finite corners, caps a large output", () => {
  for (const x of [
    [[0,0],[1,1],[1,0],[0,1]],
    [[0,0],[1,0],[1,0],[0,1]],
    [[0,0],[1,0],[.2,.2],[0,1]],
    [[NaN,0],[1,0],[1,1],[0,1]],
  ]) assert.equal(perspectivePlan(x,100,100), null);
  const p = perspectivePlan(FULL_QUAD, 12000, 9000);
  assert(p.width*p.height <= 8_000_000);
  assert(Math.abs(p.width/p.height - 4/3) < .002);
});

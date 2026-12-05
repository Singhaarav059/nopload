// Voice clean-up: hum notch, noise gate, peak normalise on plain sample arrays.
//
//   node tests/voice.mjs
import { loadLib, check } from "./lib/load.mjs";
const { removeHum, gate, normalisePeak, windowRms } = await loadLib("kit/lib/voice");
const results = { failed: 0 }; const test = check(results);
const rate = 16000, n = rate * 4;
const rnd = (() => { let s = 7; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296) - 0.5; })();
// Seconds 1-2: a "voice" (400 Hz + 1 kHz, loud). Everywhere: hum at 50 Hz and hiss.
const make = () => { const d = new Float32Array(n); for (let i = 0; i < n; i++) { const t = i / rate; d[i] = 0.05 * Math.sin(2 * Math.PI * 50 * t) + 0.01 * rnd() + (t >= 1 && t < 2 ? 0.3 * Math.sin(2 * Math.PI * 400 * t) + 0.1 * Math.sin(2 * Math.PI * 1000 * t) : 0); } return d; };
const rmsOf = (d, a, b) => { let s = 0; for (let i = a * rate; i < b * rate; i++) s += d[i] * d[i]; return Math.sqrt(s / ((b - a) * rate)); };
await test("hum notch removes 50 Hz, keeps the voice", () => {
  const d = make(), before = rmsOf(d, 2.5, 3.5), voice = rmsOf(d, 1.2, 1.8);
  removeHum([d], rate, 50);
  const after = rmsOf(d, 2.5, 3.5), v2 = rmsOf(d, 1.2, 1.8);
  if (!(after < before * 0.2)) throw new Error(`hum ${before} -> ${after}`);
  if (!(v2 > voice * 0.9)) throw new Error(`voice ${voice} -> ${v2}`);
});
await test("gate turns pauses down, leaves speech", () => {
  const d = make(); removeHum([d], rate, 50);
  const q0 = rmsOf(d, 2.5, 3.5), v0 = rmsOf(d, 1.2, 1.8);
  const r = gate([d], rate, 22);
  if (!(rmsOf(d, 2.5, 3.5) < q0 * 0.3)) throw new Error("pause not reduced");
  if (!(rmsOf(d, 1.2, 1.8) > v0 * 0.95)) throw new Error("speech reduced");
  if (!(r.quietShare > 0.5 && r.quietShare < 0.9)) throw new Error("quiet share " + r.quietShare);
});
await test("peak normalise", () => {
  const d = new Float32Array([0.1, -0.25, 0.2]); normalisePeak([d], -1);
  if (Math.abs(Math.max(...d.map(Math.abs)) - 10 ** (-1 / 20)) > 1e-4) throw new Error("peak");
});
await test("windowRms length", () => { if (windowRms([new Float32Array(1000)], 1000).length !== 50) throw new Error("len"); });
console.log(results.failed ? "FAILED" : "all ok"); process.exit(results.failed ? 1 : 0);

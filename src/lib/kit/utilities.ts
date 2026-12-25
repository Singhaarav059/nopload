import { type KitTool, type Opt, type Out, type Vals, pairOf, fmt, sel, tog, nm, tx, col, num, own } from "./types";
import { km } from "./msg";
import { qrSvg, qrArtSvg, type Ecc } from "./lib/qr";
import { eanCheck, barcodeSvg } from "./lib/barcode";
import { dmSvg, DM_SIZES } from "./lib/datamatrix";
import { addCalendar, addBusinessCalendar, calendarAge, calendarDate, civilDays, isoWeekOf, isWorkingDay, workingDays } from "./lib/add-calendar";
import { chart } from "./lib/chart";
import { resolveWallTime } from "./lib/wall-time";

const u = (x: Omit<KitTool, "family" | "input" | "live"> & Partial<Pick<KitTool, "input" | "live">>): KitTool =>
  ({ family: "utilities", input: "none", live: true, ...x });

// ---- unit conversion -------------------------------------------------------
type Units = Record<string, [string, number]>; // key: [label, factor to base]
const LENGTH: Units = { mm: ["Millimetre", 0.001], cm: ["Centimetre", 0.01], m: ["Metre", 1], km: ["Kilometre", 1000], in: ["Inch", 0.0254], ft: ["Foot", 0.3048], yd: ["Yard", 0.9144], mi: ["Mile", 1609.344], nmi: ["Nautical mile", 1852], um: ["Micrometre", 1e-6] };
const WEIGHT: Units = { mg: ["Milligram", 1e-6], g: ["Gram", 0.001], kg: ["Kilogram", 1], t: ["Tonne", 1000], oz: ["Ounce", 0.028349523125], lb: ["Pound", 0.45359237], st: ["Stone", 6.35029318], ct: ["Carat", 0.0002], tola: ["Tola", 0.0116638] };
const SPEED: Units = { "m/s": ["Metres per second", 1], "km/h": ["Kilometres per hour", 1 / 3.6], mph: ["Miles per hour", 0.44704], kn: ["Knots", 0.514444], "ft/s": ["Feet per second", 0.3048], mach: ["Mach (sea level)", 340.29] };
const AREA: Units = { mm2: ["Square millimetre", 1e-6], cm2: ["Square centimetre", 1e-4], m2: ["Square metre", 1], km2: ["Square kilometre", 1e6], ha: ["Hectare", 1e4], acre: ["Acre", 4046.8564224], ft2: ["Square foot", 0.09290304], in2: ["Square inch", 0.00064516], yd2: ["Square yard", 0.83612736], mi2: ["Square mile", 2589988.110336], sqgaj: ["Square gaj (yard)", 0.83612736], bigha: ["Bigha (Rajasthan, approx.)", 2529.29] };
const VOLUME: Units = { ml: ["Millilitre", 0.001], l: ["Litre", 1], m3: ["Cubic metre", 1000], tsp: ["Teaspoon (US)", 0.00492892], tbsp: ["Tablespoon (US)", 0.0147868], floz: ["Fluid ounce (US)", 0.0295735], cup: ["Cup (US)", 0.236588], pt: ["Pint (US)", 0.473176], qt: ["Quart (US)", 0.946353], gal: ["Gallon (US)", 3.78541], ukgal: ["Gallon (UK)", 4.54609], ft3: ["Cubic foot", 28.3168], in3: ["Cubic inch", 0.0163871] };
const DATA: Units = { b: ["Bit", 1 / 8], B: ["Byte", 1], KB: ["Kilobyte (1000)", 1e3], MB: ["Megabyte (1000²)", 1e6], GB: ["Gigabyte (1000³)", 1e9], TB: ["Terabyte (1000⁴)", 1e12], KiB: ["Kibibyte (1024)", 1024], MiB: ["Mebibyte (1024²)", 1024 ** 2], GiB: ["Gibibyte (1024³)", 1024 ** 3], TiB: ["Tebibyte (1024⁴)", 1024 ** 4], Mb: ["Megabit", 125000], Gb: ["Gigabit", 1.25e8] };
const TIME: Units = { ms: ["Millisecond", 0.001], s: ["Second", 1], min: ["Minute", 60], h: ["Hour", 3600], d: ["Day", 86400], wk: ["Week", 604800], mo: ["Month (avg)", 2629746], yr: ["Year (365.2425 d)", 31556952] };
const PRESSURE: Units = { pa: ["Pascal", 1], kpa: ["Kilopascal", 1000], bar: ["Bar", 1e5], atm: ["Atmosphere", 101325], psi: ["PSI", 6894.757], mmhg: ["mmHg", 133.322] };
const ENERGY: Units = { j: ["Joule", 1], kj: ["Kilojoule", 1000], cal: ["Calorie", 4.184], kcal: ["Kilocalorie", 4184], wh: ["Watt-hour", 3600], kwh: ["Kilowatt-hour", 3.6e6], btu: ["BTU", 1055.06] };
const POWER: Units = { w: ["Watt", 1], kw: ["Kilowatt", 1000], hp: ["Horsepower (mech.)", 745.7], ps: ["Metric horsepower", 735.499] };
const FUEL: Units = { kml: ["km per litre", 1], mpg: ["Miles per gallon (US)", 0.425144], mpgu: ["Miles per gallon (UK)", 0.354006] };
const ANGLE: Units = { deg: ["Degree", Math.PI / 180], rad: ["Radian", 1], grad: ["Gradian", Math.PI / 200], turn: ["Turn", 2 * Math.PI], arcmin: ["Arcminute", Math.PI / 10800] };


const TEMP = { c: "Celsius", f: "Fahrenheit", k: "Kelvin", r: "Rankine" };
const toK = (v: number, f: string) => (f === "c" ? v + 273.15 : f === "f" ? (v - 32) * (5 / 9) + 273.15 : f === "r" ? v * (5 / 9) : v);
const fromK = (k: number, t: string) => (t === "c" ? k - 273.15 : t === "f" ? (k - 273.15) * (9 / 5) + 32 : t === "r" ? k * (9 / 5) : k);

// ---- money --------------------------------------------------------------
const cur = own(sel("cur", "Currency", [["₹", "₹ INR"], ["$", "$ USD"], ["€", "€ EUR"], ["£", "£ GBP"], ["¥", "¥ JPY"], ["", "None"]]), { kind: "text", placeholder: "Any symbol or code", default: "CHF" });
const m = (n: number, c: unknown) => `${c ?? ""}${fmt(n, 2)}`;
// A share or change against 0 has no value; say so instead of "—%".
const pct = (x: number, d = 4, sign = "") => (Number.isFinite(x) ? `${sign}${fmt(x, d)}%` : km("Undefined (÷ 0)"));
function emi(p: number, annual: number, months: number) {
  const r = annual / 1200;
  return r ? (p * r * (1 + r) ** months) / ((1 + r) ** months - 1) : p / months;
}
// Month by month up to 60 months, or always when `monthly`; by year otherwise.
function schedule(p: number, annual: number, months: number, monthly = false) {
  const r = annual / 1200, e = emi(p, annual, months);
  let bal = p, paid = 0, sumInt = 0, sumPr = 0;
  const rows: (string | number)[][] = [];
  for (let i = 1; i <= months; i++) {
    const int = bal * r, pr = e - int;
    bal = Math.max(0, bal - pr);
    // Yearly rows add up the year's payments, interest and principal.
    paid += e; sumInt += int; sumPr += pr;
    const each = monthly || months <= 60;
    if (each || i % 12 === 0 || i === months) {
      rows.push([each ? km("Month {n}", { n: i }) : km("Year {n}", { n: Math.ceil(i / 12) }), fmt(paid), fmt(sumInt), fmt(sumPr), fmt(bal)]);
      paid = sumInt = sumPr = 0;
    }
  }
  return rows;
}

// ---- dates ----------------------------------------------------------------
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
const dt = (key: string, label: string, def = today()): Opt => ({ key, label, type: "date", default: def });
const INDIA_ZONE = "Asia/Kolkata";
const ZONES = ["UTC", INDIA_ZONE, "America/New_York", "America/Chicago", "America/Denver", "America/Los_Angeles", "America/Sao_Paulo", "Europe/London", "Europe/Paris", "Europe/Berlin", "Europe/Moscow", "Africa/Lagos", "Africa/Cairo", "Asia/Dubai", "Asia/Karachi", "Asia/Dhaka", "Asia/Bangkok", "Asia/Singapore", "Asia/Shanghai", "Asia/Tokyo", "Asia/Seoul", "Australia/Sydney", "Pacific/Auckland"];
// "Now" as a datetime-local value on the wall clock of `tz` (this device's zone if none), not UTC.
const wallNow = (tz?: string) => new Date().toLocaleString("sv-SE", { timeZone: tz, hour12: false }).replace(" ", "T").slice(0, 16);
// Every IANA zone the browser knows, for the zone to convert from (the list above where it can't say).
const ALL_ZONES: string[] = (() => {
  try {
    const zones = (Intl as { supportedValuesOf?: (k: string) => string[] }).supportedValuesOf!("timeZone");
    // Older ICU lists the same zone as Asia/Calcutta. Keep the default in
    // the actual select and avoid displaying two entries for one time zone.
    return [...new Set(["UTC", INDIA_ZONE, ...zones.map((z) => z === "Asia/Calcutta" ? INDIA_ZONE : z)])];
  } catch { return ZONES; }
})();
const zoneTime = (d: Date, tz: string) => d.toLocaleString("en-GB", { timeZone: tz, weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

// ---- numbers ----------------------------------------------------------------
const ONES = "zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen".split(" ");
const TENS = "  twenty thirty forty fifty sixty seventy eighty ninety".split(" ");
const below1000 = (n: number): string => n < 20 ? ONES[n] : n < 100 ? TENS[Math.floor(n / 10)] + (n % 10 ? `-${ONES[n % 10]}` : "") : `${ONES[Math.floor(n / 100)]} hundred${n % 100 ? ` and ${below1000(n % 100)}` : ""}`;
export function words(n: number, indian = false): string {
  if (!Number.isFinite(n)) return "";
  if (n < 0) return `minus ${words(-n, indian)}`;
  n = Math.floor(n);
  if (n < 1000) return below1000(n);
  const scales: [number, string][] = indian ? [[1e7, "crore"], [1e5, "lakh"], [1e3, "thousand"]] : [[1e12, "trillion"], [1e9, "billion"], [1e6, "million"], [1e3, "thousand"]];
  for (const [v, w] of scales) if (n >= v) { const rest = n % v; return `${words(Math.floor(n / v), indian)} ${w}${rest ? (rest < 100 ? " and " : " ") + words(rest, indian) : ""}`; }
  return below1000(n);
}
const roman = (n: number) => { if (n < 1 || n > 3999) throw new Error(km("Roman numerals cover 1 to 3999.")); const t: [number, string][] = [[1000, "M"], [900, "CM"], [500, "D"], [400, "CD"], [100, "C"], [90, "XC"], [50, "L"], [40, "XL"], [10, "X"], [9, "IX"], [5, "V"], [4, "IV"], [1, "I"]]; let s = ""; for (const [v, r] of t) while (n >= v) { s += r; n -= v; } return s; };
const unroman = (s: string) => { const v: Record<string, number> = { I: 1, V: 5, X: 10, L: 50, C: 100, D: 500, M: 1000 }; const u0 = s.toUpperCase().trim(); if (!/^[IVXLCDM]+$/.test(u0)) throw new Error(km("Use I, V, X, L, C, D and M.")); let n = 0; for (let i = 0; i < u0.length; i++) n += v[u0[i]] < (v[u0[i + 1]] ?? 0) ? -v[u0[i]] : v[u0[i]]; return n; };
// 2nd, 3rd, 11th, 21st…; non-integers keep "th".
const ord = (n: number) => { const v = Math.abs(n) % 100, s = ["th", "st", "nd", "rd"]; return `${n}${Number.isInteger(n) ? s[(v - 20) % 10] ?? s[v] ?? s[0] : "th"}`; };
const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : Math.abs(a));
// Decimal places as typed, so 1.1 mod 0.4 is worked in tenths (0.3, not 0.30000000000000004).
const dp = (x: number) => { const [mn, ex] = String(x).split("e"); return Math.min(15, Math.max(0, (mn.split(".")[1] ?? "").length - +(ex ?? 0))); };
const isPrime = (n: number) => { if (n < 2 || !Number.isInteger(n)) return false; if (n < 4) return true; if (n % 2 === 0 || n % 3 === 0) return false; for (let i = 5; i * i <= n; i += 6) if (n % i === 0 || n % (i + 2) === 0) return false; return true; };
const factors = (n: number) => { const f: number[] = []; let x = n; for (let p = 2; p * p <= x; p++) while (x % p === 0) { f.push(p); x /= p; } if (x > 1) f.push(x); return f; };
const bigFactorial = (n: number) => { let r = BigInt(1); for (let i = BigInt(2); i <= BigInt(n); i++) r *= i; return r; };

// A safe arithmetic evaluator for the scientific calculator (no eval).
export function calc(expr: string, deg = true): number {
  const s = expr.replace(/\s+/g, "").replace(/×/g, "*").replace(/÷/g, "/").replace(/π/g, "pi").replace(/√/g, "sqrt").replace(/−/g, "-");
  let i = 0;
  const peek = () => s[i];
  const num0 = (): number => {
    if (peek() === "(") { i++; const v = add(); if (s[i++] !== ")") throw new Error(km("Missing )")); return v; }
    const fn = s.slice(i).match(/^(sin|cos|tan|asin|acos|atan|sqrt|cbrt|ln|log|abs|exp|floor|ceil|round)\(/);
    if (fn) { i += fn[1].length; const a = num0(); const r = deg ? Math.PI / 180 : 1; return ({ sin: Math.sin(a * r), cos: Math.cos(a * r), tan: Math.tan(a * r), asin: Math.asin(a) / r, acos: Math.acos(a) / r, atan: Math.atan(a) / r, sqrt: Math.sqrt(a), cbrt: Math.cbrt(a), ln: Math.log(a), log: Math.log10(a), abs: Math.abs(a), exp: Math.exp(a), floor: Math.floor(a), ceil: Math.ceil(a), round: Math.round(a) } as Record<string, number>)[fn[1]]; }
    if (s.startsWith("pi", i)) { i += 2; return Math.PI; }
    if (s[i] === "e" && !/\d/.test(s[i + 1] ?? "")) { i++; return Math.E; }
    const mm = s.slice(i).match(/^\d*\.?\d+(e[-+]?\d+)?/i);
    if (!mm) throw new Error(s[i] === undefined ? km("Unexpected end") : km("Unexpected \"{ch}\"", { ch: s[i] }));
    i += mm[0].length;
    return parseFloat(mm[0]);
  };
  const post = (): number => { let v = num0(); while (peek() === "!" || peek() === "%") { if (s[i++] === "!") { let r = 1; for (let k = 2; k <= v; k++) r *= k; v = r; } else v /= 100; } return v; };
  // ^ binds tighter than a leading minus, as in maths: -2^2 = -4, 2^-1 = 0.5.
  const pow = (): number => { const b = post(); if (peek() === "^") { i++; return b ** unary(); } return b; };
  const unary = (): number => (peek() === "-" ? (i++, -unary()) : peek() === "+" ? (i++, unary()) : pow());
  const mul0 = (): number => { let v = unary(); while (peek() === "*" || peek() === "/" || peek() === "(" || /[a-z]/.test(peek() ?? "")) { if (peek() === "(" || /[a-z]/.test(peek()!)) { v *= pow(); continue; } const op = s[i++]; const r = unary(); v = op === "*" ? v * r : v / r; } return v; };
  const add = (): number => { let v = mul0(); while (peek() === "+" || peek() === "-") { const op = s[i++]; const r = mul0(); v = op === "+" ? v + r : v - r; } return v; };
  const v = add();
  if (i < s.length) throw new Error(km("Unexpected \"{ch}\"", { ch: s[i] }));
  return v;
}

const qrOpts: Opt[] = [
  sel("ecc", "Error correction", [["auto", "Automatic (Medium; High with a logo)"], ["L", "Low (7%)"], ["M", "Medium (15%)"], ["Q", "Quartile (25%)"], ["H", "High (30%)"]]),
  col("fg", "Colour", "#111111"), col("bg", "Background", "#ffffff"), tog("clear", "Transparent background"),
  tog("round", "Round dots"), sel("eyes", "Corner squares", [["square", "Square"], ["rounded", "Rounded"], ["dot", "Round"]]),
  { key: "logo", label: "Logo in the middle (PNG or JPG)", type: "image", default: "", maxBytes: 2 * 1024 * 1024 },
  { key: "logoSize", label: "Logo size", type: "range", default: 20, min: 10, max: 30, unit: "% of the width", hard: true },
  nm("scale", "Pixels per module", 10, 2, 40), nm("margin", "Quiet zone (modules; 4 is the standard)", 4, 0, 40),
];
const qr = (text: string, o: Record<string, unknown>): Out => {
  if (!text) return { error: km("Nothing to encode yet.") };
  const logo = typeof o.logo === "string" && o.logo.startsWith("data:image/") ? o.logo : "";
  const ecc = (o.ecc === "auto" || !o.ecc ? (logo ? "H" : "M") : o.ecc) as Ecc;
  return { payload:text, svg: qrSvg(text, { ecc, fg: String(o.fg), bg: o.clear ? "none" : String(o.bg), round: !!o.round, eyes: (o.eyes as "square") || "square", logo, logoSize: num(o.logoSize, 20) / 100, scale: Number(o.scale) || 10, margin: Number.isFinite(Number(o.margin)) && o.margin !== "" ? Math.max(0, Number(o.margin)) : 4 }), name: "qr-code.svg" };
};

// The QR Code Generator's extras: art QR (a photo showing through the code) and a scan test.
const qrExtraOpts: Opt[] = [
  { key: "art", label: "Photo to show through the code (art QR)", type: "image", default: "", maxBytes: 8 * 1024 * 1024 },
  { ...tog("scanTest", "Test that it scans before I download", true) },
];
// The photo as a brightness lookup over the code (square, centred crop), transparent parts counting as white.
async function photoLum(dataUrl: string) {
  const bmp = await createImageBitmap(await (await fetch(dataUrl)).blob());
  const R = 300, side = Math.min(bmp.width, bmp.height), cv = new OffscreenCanvas(R, R), g = cv.getContext("2d")!;
  g.fillStyle = "#fff"; g.fillRect(0, 0, R, R);
  g.drawImage(bmp, (bmp.width - side) / 2, (bmp.height - side) / 2, side, side, 0, 0, R, R);
  bmp.close();
  const d = g.getImageData(0, 0, R, R).data;
  return (u: number, v: number) => { const i = (Math.min(R - 1, Math.floor(v * R)) * R + Math.min(R - 1, Math.floor(u * R))) * 4; return 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]; };
}
// Draws the code at a width the way a phone camera might see it, and asks jsQR to read it.
async function scansAt(svg: string, text: string, width: number, blurPx: number) {
  const url = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" }));
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const cv = new OffscreenCanvas(width, width), g = cv.getContext("2d", { willReadFrequently: true })!;
    g.fillStyle = "#fff"; g.fillRect(0, 0, width, width);
    g.drawImage(img, 0, 0, width, width);
    const im = g.getImageData(0, 0, width, width);
    if (blurPx > 0) boxBlur(im, blurPx);
    const jsQR = (await import("jsqr")).default;
    const hit = jsQR(im.data, width, width, { inversionAttempts: "dontInvert" });
    return hit ? (hit.data === text ? "reads" : "wrong") : "none";
  } finally { URL.revokeObjectURL(url); }
}
function boxBlur(im: ImageData, r: number) {
  const { data, width: w, height: h } = im, tmp = new Uint8ClampedArray(data.length);
  const pass = (src: Uint8ClampedArray, dst: Uint8ClampedArray, horizontal: boolean) => {
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const s = [0, 0, 0]; let c = 0;
      for (let k = -r; k <= r; k++) { const xx = horizontal ? x + k : x, yy = horizontal ? y : y + k; if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue; const i = (yy * w + xx) * 4; s[0] += src[i]; s[1] += src[i + 1]; s[2] += src[i + 2]; c++; }
      const o = (y * w + x) * 4; dst[o] = s[0] / c; dst[o + 1] = s[1] / c; dst[o + 2] = s[2] / c; dst[o + 3] = 255;
    }
  };
  pass(data, tmp, true); pass(tmp, data, false);
}
async function scanReport(svg: string, text: string): Promise<Out> {
  if (typeof Image === "undefined" || typeof OffscreenCanvas === "undefined") return { stats: [[km("Scan test"), km("This browser can't run it")]] };
  const say = { reads: km("Reads"), wrong: km("Reads the wrong text"), none: km("Doesn't read") };
  const tests: [string, number, number][] = [[km("Small (about 3 cm on paper, 120 px)"), 120, 0], [km("Medium (240 px)"), 240, 0], [km("Large (600 px)"), 600, 0], [km("Blurred, like a shaky or far-away camera"), 240, 1]];
  const rows: [string, string][] = [];
  let bad = 0;
  for (const [label, w, blurPx] of tests) {
    let r: "reads" | "wrong" | "none";
    try { r = await scansAt(svg, text, w, blurPx); } catch { r = "none"; }
    if (r !== "reads") bad++;
    rows.push([label, say[r]]);
  }
  return { stats: rows, note: bad ? km("{n} of 4 checks failed. Make the colours more different (dark on light), use higher error correction, shorten the text, or print it bigger.", { n: bad }) : km("Passed all four checks. Still scan a printed copy with your phone before you print a lot.") };
}
const qrChecked = async (text: string, o: Record<string, unknown>): Promise<Out> => {
  const art = typeof o.art === "string" && o.art.startsWith("data:image/") ? o.art : "";
  let out: Out;
  if (art && text) {
    // Art QR: halftone modules from the photo, high error correction, no logo.
    try {
      const lum = await photoLum(art);
      const ecc = (o.ecc === "auto" || !o.ecc ? "H" : o.ecc) as Ecc;
      out = { payload:text, svg: qrArtSvg(text, { ecc, fg: String(o.fg), bg: o.clear ? "none" : String(o.bg), lum, scale: Number(o.scale) || 10, margin: Number.isFinite(Number(o.margin)) && o.margin !== "" ? Math.max(0, Number(o.margin)) : 4 }), name: "qr-art.svg" };
    } catch (e) { return { error: (e as Error).message || km("That picture couldn't be read.") }; }
  } else out = qr(text, o);
  if (!o.scanTest || typeof out !== "object" || !("svg" in out)) return out;
  return { parts: [out, await scanReport(out.svg, text)] };
};
const barOpts: Opt[] = [col("fg", "Bar colour", "#000000"), col("bg", "Background", "#ffffff"), tog("clear", "Transparent background")];
const bar = (kind: string, v: string, o: Record<string, unknown>, name: string): Out => {
  try {
    const length = ({ean13:12,ean8:7,upca:11,itf14:13} as Record<string,number>)[kind];
    const payload = v.length===length ? v+eanCheck(v) : v;
    return { payload, svg: barcodeSvg(kind, v, { height: num(o.h, 80), scale: num(o.scale, 2), text: !!o.text, fg: String(o.fg || "#000000"), bg: o.clear ? "none" : String(o.bg || "#ffffff"), bearer: (o.bearer as "frame") || "frame" }), name };
  } catch (e) { return { error: (e as Error).message }; }
};
const vEsc = (s: unknown) => String(s ?? "").replace(/([\\;,:"])/g, "\\$1");

// The Unit Converter: a measure, then any of its units to any other, and the value in every unit.
const MEASURES: [string, string, Units | null, string, string][] = [
  ["length", "Length", LENGTH, "cm", "in"], ["weight", "Weight", WEIGHT, "kg", "lb"], ["temp", "Temperature", null, "c", "f"], ["speed", "Speed", SPEED, "km/h", "mph"],
  ["area", "Area", AREA, "m2", "ft2"], ["volume", "Volume", VOLUME, "l", "gal"], ["data", "Digital storage", DATA, "GB", "GiB"], ["time", "Time", TIME, "h", "min"],
  ["pressure", "Pressure", PRESSURE, "psi", "bar"], ["energy", "Energy", ENERGY, "kcal", "kj"], ["power", "Power", POWER, "hp", "kw"], ["fuel", "Fuel economy", FUEL, "mpg", "kml"], ["angle", "Angle", ANGLE, "deg", "rad"],
];
const unitList = (units: Units | null): [string, string][] => (units ? Object.entries(units).map(([k, [l]]) => [k, l]) : Object.entries(TEMP));
const UNIT_OPTS: Opt[] = [
  sel("kind", "Measure", MEASURES.map(([k, l]) => [k, l] as [string, string]), "length"), nm("v", "Value", 1),
  ...MEASURES.flatMap(([k, , units, f, t]) => [{ ...sel(`f_${k}`, "From", unitList(units), f), when: { key: "kind", is: [k] } } as Opt, { ...sel(`t_${k}`, "To", unitList(units), t), when: { key: "kind", is: [k] } } as Opt]),
];
function unitRun(o: Vals): Out {
  const k = String(o.kind), m = MEASURES.find((x) => x[0] === k) ?? MEASURES[0], from = String(o[`f_${m[0]}`] ?? m[3]), to = String(o[`t_${m[0]}`] ?? m[4]), v = num(o.v);
  if (!m[2]) {
    const kel = toK(v, from), sym = (t: string) => (t === "k" ? " K" : `°${t.toUpperCase()}`); // kelvins have no degree sign
    return { parts: [{ stats: [[`${fmt(v, 8)}${sym(from)} =`, `${fmt(fromK(kel, to), 6)}${sym(to)}`]] }, { stats: Object.entries(TEMP).map(([t, l]) => [l, `${fmt(fromK(kel, t), 4)}${sym(t)}`]) }] };
  }
  const units = m[2], base = v * units[from][1];
  return { parts: [{ stats: [[`${fmt(v, 8)} ${from} =`, `${fmt(base / units[to][1], 8)} ${to}`]] }, { table: { head: [km("Unit"), km("Value")], rows: Object.entries(units).map(([key, [l, f]]) => [`${l} (${key})`, fmt(base / f, 10)]) } }] };
}

export const UTILITY_TOOLS: KitTool[] = [
  u({ slug: "unit-converter", name: "Unit Converter", desc: "Length, weight, temperature, speed, area, volume, data, time, pressure, energy, power, fuel economy and angles: any unit to any other", featured: true, keywords: "convert units cm to inches kg to lbs celsius to fahrenheit km to miles", opts: UNIT_OPTS, run: ({ o }) => unitRun(o) }),
  u({ slug: "percentage-calculator", name: "Percentage Calculator", desc: "X% of Y, X is what % of Y, and percentage increase", opts: [nm("a", "Value A", 20), nm("b", "Value B", 150)], run: ({ o }) => { const a = num(o.a), b = num(o.b); return { stats: [[km("{a}% of {b}", { a, b }), fmt((a / 100) * b, 6)], [km("{a} is what % of {b}", { a, b }), pct((a / b) * 100)], [km("{a} is what % of {b}", { a: b, b: a }), pct((b / a) * 100)], [km("{b} plus {a}%", { a, b }), fmt(b * (1 + a / 100), 4)], [km("{b} minus {a}%", { a, b }), fmt(b * (1 - a / 100), 4)], [km("Change from {a} to {b}", { a, b }), pct(((b - a) / Math.abs(a)) * 100)]] }; } }),
  u({ slug: "percentage-change", name: "Percentage Change", desc: "Increase or decrease between two values", opts: [nm("a", "From", 80), nm("b", "To", 100)], run: ({ o }) => { const a = num(o.a), b = num(o.b); const c = ((b - a) / Math.abs(a)) * 100; return { stats: [[km("Change"), pct(c, 4, c >= 0 ? "+" : "")], [km("Difference"), fmt(b - a, 6)], [km("Percentage difference"), pct((Math.abs(a - b) / ((a + b) / 2)) * 100)], [km("Ratio"), Number.isFinite(b / a) ? `${fmt(b / a, 6)}×` : km("Undefined (÷ 0)")]] }; } }),
  u({ slug: "ratio-calculator", name: "Ratio Calculator", desc: "Simplify a ratio and scale it to a new value", opts: [nm("a", "A", 1920), nm("b", "B", 1080), nm("c", "New A (to scale)", 1280)], run: ({ o }) => { const a = num(o.a), b = num(o.b), g = gcd(Math.round(a), Math.round(b)) || 1; return { stats: [[km("Simplified"), `${Math.round(a) / g} : ${Math.round(b) / g}`], [km("As decimal"), fmt(a / b, 6)], [km("B when A = {c}", { c: String(o.c) }), fmt((num(o.c) * b) / a, 4)], [km("A as % of total"), `${fmt((a / (a + b)) * 100, 2)}%`]] }; } }),
  u({ slug: "proportion-calculator", name: "Proportion Calculator", desc: "Solve A/B = C/x (the rule of three)", opts: [nm("a", "A", 3), nm("b", "B", 5), nm("c", "C", 12)], run: ({ o }) => ({ stats: [["x", fmt((num(o.b) * num(o.c)) / num(o.a), 8)], [km("Equation"), `${o.a}/${o.b} = ${o.c}/x`]] }) }),
  u({ slug: "compound-interest", name: "Compound Interest", desc: "Growth with regular contributions, year by year", featured: true, opts: [nm("p", "Starting amount", 100000), nm("pmt", "Monthly contribution", 5000), nm("r", "Annual rate", 8, 0, 100, 0.1, "%"), nm("y", "Years", 10, 1, 100), own(sel("n", "Compounded", [["12", "Monthly"], ["4", "Quarterly"], ["1", "Yearly"], ["365", "Daily"]]), { kind: "number", min: 1, max: 100000, default: "2" }), cur], run: ({ o }) => {
    const p = num(o.p), pmt = num(o.pmt), r = num(o.r) / 100, n = +o.n, Y = num(o.y);
    let bal = p, put = p;
    const rows: (string | number)[][] = [];
    for (let y = 1; y <= Y; y++) {
      for (let mth = 0; mth < 12; mth++) { bal *= (1 + r / n) ** (n / 12); bal += pmt; put += pmt; }
      rows.push([y, m(put, o.cur), m(bal - put, o.cur), m(bal, o.cur)]);
    }
    return { parts: [{ stats: [[km("Final balance"), m(bal, o.cur)], [km("Total contributed"), m(put, o.cur)], [km("Interest earned"), m(bal - put, o.cur)]] }, { table: { head: [km("Year"), km("Contributed"), km("Interest"), km("Balance")], rows } }] };
  } }),
  u({ slug: "simple-interest", name: "Simple Interest", desc: "Interest on principal at a flat rate", opts: [nm("p", "Principal", 50000), nm("r", "Annual rate", 7, 0, 100, 0.1, "%"), nm("t", "Years", 3, 0, 100, 0.5), cur], run: ({ o }) => { const i = (num(o.p) * num(o.r) * num(o.t)) / 100; return { stats: [[km("Interest"), m(i, o.cur)], [km("Total"), m(num(o.p) + i, o.cur)], [km("Per year"), m(i / Math.max(1e-9, num(o.t)), o.cur)]] }; } }),
  u({ slug: "cagr-calculator", name: "CAGR Calculator", desc: "Compound annual growth rate between two values", opts: [nm("a", "Start value", 10000), nm("b", "End value", 25000), nm("y", "Years", 5, 0.1, 100, 0.5)], run: ({ o }) => { const c = ((num(o.b) / num(o.a)) ** (1 / num(o.y)) - 1) * 100; return { stats: [["CAGR", `${fmt(c, 3)}%`], [km("Total growth"), `${fmt((num(o.b) / num(o.a) - 1) * 100, 2)}%`], [km("Multiple"), `${fmt(num(o.b) / num(o.a), 3)}×`]] }; } }),
  u({ slug: "loan-calculator", name: "Loan Calculator", desc: "Monthly payment, total interest and the payoff schedule", opts: [nm("p", "Loan amount", 500000), nm("r", "Annual rate", 9.5, 0, 100, 0.05, "%"), nm("y", "Term (years)", 5, 0.5, 40, 0.5), cur], run: ({ o }) => { const n = Math.round(num(o.y) * 12), e = emi(num(o.p), num(o.r), n); return { parts: [{ stats: [[km("Monthly payment"), m(e, o.cur)], [km("Total interest"), m(e * n - num(o.p), o.cur)], [km("Total paid"), m(e * n, o.cur)], [km("Payments"), n]] }, { table: { head: [km("Period"), km("Paid"), km("Interest"), km("Principal"), km("Balance")], rows: schedule(num(o.p), num(o.r), n) } }] }; } }),
  u({ slug: "emi-calculator", name: "EMI Calculator", desc: "Equated monthly instalment for home, car or personal loans", opts: [nm("p", "Loan amount", 2500000), nm("r", "Interest rate", 8.5, 0, 50, 0.05, "%"), nm("m", "Tenure (months)", 240, 1, 600), cur, tog("monthly", "Every month in the schedule")], run: ({ o }) => { const e = emi(num(o.p), num(o.r), num(o.m)); return { parts: [{ stats: [["EMI", m(e, o.cur)], [km("Total interest"), m(e * num(o.m) - num(o.p), o.cur)], [km("Total payment"), m(e * num(o.m), o.cur)], [km("Interest share"), `${fmt(((e * num(o.m) - num(o.p)) / (e * num(o.m))) * 100, 1)}%`]] }, { table: { head: [km("Period"), km("Paid"), km("Interest"), km("Principal"), km("Balance")], rows: schedule(num(o.p), num(o.r), num(o.m), !!o.monthly) } }] }; } }),
  u({ slug: "mortgage-calculator", name: "Mortgage Calculator", desc: "Monthly payment with tax, insurance and down payment", opts: [nm("price", "Home price", 400000), nm("down", km("Down payment"), 80000), nm("r", "Rate", 6.5, 0, 30, 0.05, "%"), nm("y", "Years", 30, 1, 40), nm("tax", "Property tax per year", 4000), nm("ins", "Insurance per year", 1200), cur], run: ({ o }) => { const loan = num(o.price) - num(o.down), n = num(o.y) * 12, e = emi(loan, num(o.r), n), extra = (num(o.tax) + num(o.ins)) / 12; return { stats: [[km("Monthly total"), m(e + extra, o.cur)], [km("Principal & interest"), m(e, o.cur)], [km("Tax & insurance"), m(extra, o.cur)], [km("Loan amount"), m(loan, o.cur)], [km("Total interest"), m(e * n - loan, o.cur)], [km("Down payment"), `${fmt((num(o.down) / num(o.price)) * 100, 1)}%`]] }; } }),
  u({ slug: "sip-calculator", name: "SIP Calculator", desc: "What a monthly investment grows to at an expected return", opts: [nm("pmt", "Monthly investment", 10000), nm("r", "Expected return", 12, 0, 50, 0.1, "%"), nm("y", "Years", 15, 1, 50), nm("step", "Yearly step-up", 0, 0, 50, 1, "%"), cur], run: ({ o }) => { const r = num(o.r) / 1200; let bal = 0, put = 0, pmt = num(o.pmt); const rows: (string | number)[][] = []; for (let y = 1; y <= num(o.y); y++) { for (let k = 0; k < 12; k++) { bal = (bal + pmt) * (1 + r); put += pmt; } rows.push([y, m(put, o.cur), m(bal, o.cur)]); pmt *= 1 + num(o.step) / 100; } return { parts: [{ stats: [[km("Future value"), m(bal, o.cur)], [km("Invested"), m(put, o.cur)], [km("Gains"), m(bal - put, o.cur)]] }, { table: { head: [km("Year"), km("Invested"), km("Value")], rows } }] }; } }),
  u({ slug: "lumpsum-calculator", name: "Lump Sum Investment Calculator", desc: "One-time investment growth over the years", opts: [nm("p", "Amount", 100000), nm("r", "Return", 10, 0, 50, 0.1, "%"), nm("y", "Years", 10, 1, 60), cur], run: ({ o }) => { const fv = num(o.p) * (1 + num(o.r) / 100) ** num(o.y); return { stats: [[km("Future value"), m(fv, o.cur)], [km("Gain"), m(fv - num(o.p), o.cur)], [km("Multiple"), `${fmt(fv / num(o.p), 2)}×`]] }; } }),
  u({ slug: "inflation-calculator", name: "Inflation Calculator", desc: "What money is worth after years of inflation", opts: [nm("p", "Amount today", 100000), nm("r", "Inflation rate", 6, 0, 100, 0.1, "%"), nm("y", "Years", 10, 1, 100), cur], run: ({ o }) => { const f = (1 + num(o.r) / 100) ** num(o.y); return { stats: [[km("Same goods will cost"), m(num(o.p) * f, o.cur)], [km("Today's money will buy"), m(num(o.p) / f, o.cur)], [km("Purchasing power lost"), `${fmt((1 - 1 / f) * 100, 1)}%`]] }; } }),
  u({ slug: "savings-goal", name: "Savings Goal Calculator", desc: "How much to save each month to reach a goal", opts: [nm("goal", "Goal", 1000000), nm("have", "Already saved", 100000), nm("r", "Annual return", 7, undefined, 50, 0.1, "%"), nm("y", "Years", 5, undefined, 60, 0.5), cur], run: ({ o }) => {
    const r = num(o.r) / 1200, n = num(o.y) * 12, have = num(o.have), goal = num(o.goal);
    if (n < 0 || (n === 0 && have < goal)) return { error: km("Enter a positive number of years.") };
    if (r <= -1) return { error: km("Annual rate must be greater than −1200%.") };
    const growth = n * Math.log1p(r), grown = Math.expm1(growth), fvHave = have * Math.exp(growth), factor = r ? grown / r : n, need = goal - fvHave;
    const pmt = need <= 0 ? 0 : need / factor, value = fvHave + pmt * factor, contributed = pmt * n + have;
    if (![fvHave, pmt, value, contributed].every(Number.isFinite)) return { error: km("The numbers got too big to keep exact.") };
    return { stats: [[km("Save each month"), m(pmt, o.cur)], [km("Your savings will grow to"), m(value, o.cur)], [km("Total you put in"), m(contributed, o.cur)]] };
  } }),
  u({ slug: "rule-of-72", name: "Rule of 72 and Doubling Time", desc: "How long money takes to double, triple or grow 10× at a given rate, rule of thumb and exact", opts: [nm("r", "Annual rate", 8, 0.1, 100, 0.1, "%"), sel("comp", "Compounded", [["1", "Yearly"], ["4", "Quarterly"], ["12", "Monthly"], ["365", "Daily"], ["0", "Continuously"]]), own(sel("x", "Grow to", [["2", "2× (double)"], ["3", "3×"], ["4", "4×"], ["10", "10×"]]), { kind: "number", min: 1.01, max: 1000, step: 0.1, default: "5" }), nm("amt", "Starting amount (optional)", 0, 0), cur], run: ({ o }) => {
    const r = num(o.r) / 100, k = +o.comp, x = Math.max(1.0001, num(o.x, 2)), amt = num(o.amt);
    const g = k ? Math.log(1 + r / k) * k : r; // the same growth as a continuous yearly rate
    const yrs = (mult: number) => Math.log(mult) / g;
    const years = (y: number) => km("{n|one:# year|other:# years}", { n: fmt(y, 2) }); return { parts: [{ stats: [[km("Exact time to {x}×", { x: fmt(x, 2) }), years(yrs(x))], [km("Rule of 72 (doubling)"), years(72 / num(o.r))], [km("Rule of 69.3 (doubling, continuous)"), years(69.3 / num(o.r))], [km("Effective yearly rate"), pct((Math.exp(g) - 1) * 100, 3)]] }, { table: { head: [km("Grows to"), km("Takes"), ...(amt ? [km("Amount")] : [])], rows: [...new Set([2, 3, 4, 5, 10, x])].sort((a, b) => a - b).map((mult) => [`${fmt(mult, 2)}×`, years(yrs(mult)), ...(amt ? [m(amt * mult, o.cur)] : [])]) } }] };
  } }),
  u({ slug: "discount-calculator", name: "Discount Calculator", desc: "Sale price, savings, and stacked discounts", opts: [nm("p", "Original price", 2499), nm("d", "Discount", 20, 0, 100, 1, "%"), nm("d2", "Extra discount", 0, 0, 100, 1, "%"), nm("tax", "Tax", 0, 0, 100, 0.1, "%"), cur], run: ({ o }) => { const after = num(o.p) * (1 - num(o.d) / 100) * (1 - num(o.d2) / 100); const total = after * (1 + num(o.tax) / 100); return { stats: [[km("You pay"), m(total, o.cur)], [km("You save"), m(num(o.p) - after, o.cur)], [km("Effective discount"), `${fmt((1 - after / num(o.p)) * 100, 2)}%`]] }; } }),
  u({ slug: "tip-calculator", name: "Tip Calculator", desc: "Tip and split the bill between people", opts: [nm("bill", "Bill", 1800), nm("tip", km("Tip"), 10, 0, 100, 1, "%"), nm("people", "People", 3, 1, 100), tog("round", "Round each share up"), cur], run: ({ o }) => { const tip = (num(o.bill) * num(o.tip)) / 100, total = num(o.bill) + tip; let each = total / Math.max(1, num(o.people)); if (o.round) each = Math.ceil(each); return { stats: [[km("Tip"), m(tip, o.cur)], [km("Total"), m(total, o.cur)], [km("Each person"), m(each, o.cur)]] }; } }),
  u({ slug: "split-bill", name: "Split the Bill", desc: "Who owes whom after a group spend: equal or weighted shares, tip and tax, fewest payments", input: "text", inputLabel: "Who paid what (one person per line)", sample: "Aarav 1200\nMeera 300\nRavi 0\nPriya 600", opts: [sel("how", "Split", [["equal", "Equally"], ["weight", "By shares (add a third number: Ravi 0 2)"]]), nm("tip", "Add tip", 0, 0, 100, 0.5, "%"), nm("tax", "Add tax", 0, 0, 100, 0.5, "%"), own(sel("cur", "Currency", [["₹", "₹"], ["$", "$"], ["€", "€"], ["£", "£"], ["", "None"]]), { kind: "text", placeholder: "Any symbol", default: "AED " }), sel("round", "Round payments to", [["0.01", "0.01"], ["1", "Whole units"], ["10", "Nearest 10"]])], run: ({ text, o }) => {
    const people = text.split(/\r?\n/).map((l) => l.trim().match(/^(.+?)\s+(-?[\d.,]+)(?:\s+([\d.]+))?$/)).filter(Boolean).map((x) => ({ name: x![1], paid: +x![2].replace(/,/g, ""), w: o.how === "weight" && x![3] ? +x![3] : 1 }));
    if (people.length < 2) return { error: km("Two or more people, one per line: name and amount paid (e.g. Meera 300).") };
    const base = people.reduce((a, p) => a + p.paid, 0), extra = 1 + (num(o.tip) + num(o.tax)) / 100, total = base * extra, wsum = people.reduce((a, p) => a + p.w, 0);
    if (!wsum) return { error: km("The shares add up to 0.") };
    const c = String(o.cur ?? ""), r = +o.round || 0.01, money = (v: number) => `${c}${fmt(Math.round(v / r) * r, r < 1 ? 2 : 0)}`;
    // Tip and tax are paid by whoever paid the bill, in proportion to what they paid.
    const bal = people.map((p) => ({ ...p, owe: (total * p.w) / wsum, b: p.paid * extra - (total * p.w) / wsum }));
    const debt = bal.filter((p) => p.b < -0.005).map((p) => ({ ...p })).sort((a, b2) => a.b - b2.b), cred = bal.filter((p) => p.b > 0.005).map((p) => ({ ...p })).sort((a, b2) => b2.b - a.b);
    const moves: string[][] = [];
    for (const d0 of debt) for (const c0 of cred) { if (d0.b >= -0.005) break; const x = Math.min(-d0.b, c0.b); if (x > 0.005) { moves.push([d0.name, c0.name, money(x)]); d0.b += x; c0.b -= x; } }
    return { parts: [{ stats: [[km("Bill"), money(base)], ...(extra > 1 ? [[km("With tip and tax"), money(total)] as [string, string]] : []), [km("People"), people.length], ...(o.how === "equal" ? [[km("Each share"), money(total / people.length)] as [string, string]] : [])] }, { table: { head: [km("Person"), km("Paid"), km("Share"), km("Balance")], rows: bal.map((p) => [p.name, money(p.paid * extra), money(p.owe), p.b > 0.005 ? km("gets {amount}", { amount: money(p.b) }) : p.b < -0.005 ? km("owes {amount}", { amount: money(-p.b) }) : km("settled")]) } }, moves.length ? { table: { head: [km("Pays"), km("To"), km("Amount")], rows: moves } } : km("Everyone is already settled.")] };
  } }),
  u({ slug: "unit-price", name: "Unit Price Comparison", desc: "Which pack is the better buy, per gram, kilo, litre or item", input: "text", inputLabel: "One pack per line: name, quantity, unit, price", sample: "Small 500 g 120\nLarge 1.2 kg 260\nFamily 2 kg 410", opts: [sel("per", "Show the price per", [["auto", "Most readable (100 g, 100 ml or 1 item)"], ["1", "1 g, 1 ml or 1 item"], ["100", "100 g, 100 ml or 100 items"], ["1000", "1 kg, 1 litre or 1,000 items"]]), cur, tog("bars", "Show a bar chart")], run: ({ text, o }) => {
    const U: Record<string, [number, string]> = { g: [1, "g"], gm: [1, "g"], kg: [1000, "g"], mg: [0.001, "g"], ml: [1, "ml"], l: [1000, "ml"], ltr: [1000, "ml"], cl: [10, "ml"], oz: [28.3495, "g"], lb: [453.592, "g"], floz: [29.5735, "ml"], pc: [1, "item"], pcs: [1, "item"], item: [1, "item"], items: [1, "item"], x: [1, "item"], pack: [1, "item"], sheets: [1, "item"], rolls: [1, "item"], tabs: [1, "item"] };
    const bad: string[] = [];
    const rows = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean).map((l) => {
      const x = l.match(/^(.*?)\s*([\d.,]+)\s*([a-z.]+)\s+([\d.,]+)$/i); const u0 = x && U[x[3].toLowerCase().replace(/\./g, "")];
      if (!x || !u0) { bad.push(x ? km("{line} (unknown unit “{unit}”)", { line: l, unit: x[3] }) : l); return null; }
      const q = +x[2].replace(/,/g, "") * u0[0], price = +x[4].replace(/,/g, "");
      return q > 0 ? { name: x[1] || "—", base: u0[1], q, price, per: price / q } : null;
    }).filter((r): r is { name: string; base: string; q: number; price: number; per: number } => !!r);
    if (!rows.length) return { error: km("One pack per line: name, quantity, unit, price (e.g. Large 1.2 kg 260).") };
    const kinds = [...new Set(rows.map((r) => r.base))]; if (kinds.length > 1) return { error: km("These can't be compared: some are sold by {kinds}.", { kinds: kinds.join(km(" and some by ")) }) };
    const base = kinds[0], mult = o.per === "auto" ? (base === "item" ? 1 : 100) : +o.per;
    const label = base === "item" ? (mult === 1 ? km("per item") : km("per {n} items", { n: fmt(mult) })) : mult === 1000 ? (base === "g" ? km("per kg") : km("per litre")) : km("per {n} {unit}", { n: mult, unit: base });
    rows.sort((a, b) => a.per - b.per); const best = rows[0].per, worst = rows[rows.length - 1].per;
    const out: Out[] = [{ stats: [[km("Best buy"), rows[0].name], [km("Its price {per}", { per: label }), m(best * mult, o.cur)], ...(rows.length > 1 ? [[km("Cheaper than the dearest by"), pct((1 - best / worst) * 100, 1)] as [string, string]] : [])] }, { table: { head: [km("Pack"), km("Size"), km("Price"), km("Price {per}", { per: label }), km("vs best")], rows: rows.map((r, i) => [`${i === 0 ? "★ " : ""}${r.name}`, `${fmt(r.q, 2)} ${r.base}`, m(r.price, o.cur), m(r.per * mult, o.cur), i ? `+${fmt((r.per / best - 1) * 100, 1)}%` : km("best")]) } }];
    if (o.bars) out.push({ svg: chart("bar", rows.map((r) => r.name), [{ name: km("Price {per}", { per: label }), values: rows.map((r) => +(r.per * mult).toFixed(4)) }]), name: "unit-prices.svg" });
    if (bad.length) out.push(km("Skipped lines I couldn't read:\n{lines}", { lines: bad.join("\n") }));
    return { parts: out };
  } }),
  u({ slug: "vat-calculator", name: "VAT / GST Calculator", desc: "Add or remove VAT or GST from a price", opts: [nm("p", "Amount", 1180), nm("r", "Rate", 18, 0, 100, 0.5, "%"), sel("mode", "Amount is", [["incl", "Including tax"], ["excl", "Excluding tax"]]), tog("split", "Show CGST + SGST halves"), cur], run: ({ o }) => { const r = num(o.r) / 100; const net = o.mode === "incl" ? num(o.p) / (1 + r) : num(o.p); const tax = net * r; return { stats: [[km("Net"), m(net, o.cur)], [km("Tax"), m(tax, o.cur)], [km("Gross"), m(net + tax, o.cur)], ...((o.split ? [["CGST", m(tax / 2, o.cur)], ["SGST", m(tax / 2, o.cur)]] : []) as [string, string][])] }; } }),
  u({ slug: "average-calculator", name: "Average Calculator", desc: "Mean, median, mode, spread, quartiles and other averages of a list of numbers", input: "text", sample: "4, 8, 15, 16, 23, 42", opts: [{ ...sel("numFormat", "Number format", [["plain-dot", "1234.56"], ["us", "1,234.56"], ["plain-comma", "1234,56"], ["eu", "1.234,56"]]), help: "Separate numbers with spaces, semicolons or new lines. The 1234.56 format also accepts commas." }, sel("sd", "Standard deviation of", [["sample", "A sample (n − 1)"], ["pop", "The whole population (n)"]]), nm("trim", "Trimmed mean: drop from each end", 10, 0, 45, 1, "%"), nm("dp", "Decimals", 4, 0, 12)], run: ({ text, o }) => {
    const format = String(o.numFormat ?? "plain-dot"), comma = format === "eu" || format === "plain-comma", grouped = format === "us" || format === "eu";
    const parts = text.trim().replace(/−/g, "-").split(format === "plain-dot" ? /[\s,;]+/ : /[\s;]+/).filter(Boolean);
    const decimal = comma ? "," : "\\.", group = comma ? "\\." : ",";
    const integer = grouped ? "(?:\\d+|\\d{1,3}(?:" + group + "\\d{3})+)" : "\\d+";
    const pattern = new RegExp("^[+-]?(?:" + integer + "(?:" + decimal + "\\d*)?|" + decimal + "\\d+)(?:[eE][+-]?\\d+)?$");
    const n = parts.map((raw) => pattern.test(raw) ? Number((grouped ? raw.split(comma ? "." : ",").join("") : raw).replace(comma ? "," : ".", ".")) : NaN);
    if (!n.length || n.some((x) => !Number.isFinite(x))) return { error: format === "plain-dot" ? km("Enter some numbers, separated by commas, spaces or new lines.") : km("Separate numbers with spaces, semicolons or new lines. The 1234.56 format also accepts commas.") };
    const d = +o.dp, s = [...n].sort((a, b) => a - b), N = n.length, sum = n.reduce((a, x) => a + x, 0), mean = sum / N;
    const q = (p: number) => { const i = (N - 1) * p, lo = Math.floor(i); return s[lo] + (s[Math.min(lo + 1, N - 1)] - s[lo]) * (i - lo); };
    const f = new Map<number, number>(); for (const x of n) f.set(x, (f.get(x) ?? 0) + 1); const top = Math.max(...f.values()); const modes = top > 1 ? [...f].filter(([, c]) => c === top).map(([v]) => v) : [];
    const vr = n.reduce((a, x) => a + (x - mean) ** 2, 0) / (o.sd === "pop" ? N : Math.max(1, N - 1)), cut = Math.floor((N * num(o.trim)) / 100), tr = s.slice(cut, N - cut), pos = n.every((x) => x > 0);
    return { stats: [[km("Mean"), fmt(mean, d)], [km("Median"), fmt(q(0.5), d)], [km("Mode"), modes.length ? `${modes.slice(0, 5).map((x) => fmt(x, d)).join(", ")}${modes.length > 5 ? "…" : ""} (×${top})` : km("None (nothing repeats)")], [km("Count"), N], [km("Sum"), fmt(sum, d)], [km("Min"), fmt(s[0], d)], [km("Max"), fmt(s[N - 1], d)], [km("Range"), fmt(s[N - 1] - s[0], d)], [km("Standard deviation"), fmt(Math.sqrt(vr), d)], [km("Variance"), fmt(vr, d)], ["Q1 / Q3", `${fmt(q(0.25), d)} / ${fmt(q(0.75), d)}`], [km("Trimmed mean ({pct}%)", { pct: fmt(num(o.trim)) }), tr.length ? fmt(tr.reduce((a, x) => a + x, 0) / tr.length, d) : "—"], [km("Geometric mean"), pos ? fmt(Math.exp(n.reduce((a, x) => a + Math.log(x), 0) / N), d) : km("Needs every value above 0")], [km("Harmonic mean"), pos ? fmt(N / n.reduce((a, x) => a + 1 / x, 0), d) : km("Needs every value above 0")]] };
  } }),
  u({ slug: "weighted-average", name: "Weighted Average", desc: "Average where each value has a weight: grades, portfolios, scores", input: "text", inputLabel: "One value and its weight per line (a name first is optional)", sample: "Midterm 85 30\nProject 92 30\nFinal 78 40", opts: [tog("norm", "Weights are percentages (check they add to 100)"), nm("dp", "Decimals", 2, 0, 10)], run: ({ text, o }) => {
    const p = text.split(/\r?\n/).map((l) => l.trim().match(/^(.*?)\s*(-?\d*\.?\d+)[\s,;]+(-?\d*\.?\d+)\s*%?$/)).filter(Boolean).map((x) => ({ name: x![1].replace(/[\s,;:]+$/, ""), v: +x![2], w: +x![3] }));
    const W = p.reduce((a, x) => a + x.w, 0); if (!p.length || !W) return { error: km("One value and its weight per line, e.g. 85 30 (the weights can't add up to 0).") };
    const d = +o.dp, avg = p.reduce((a, x) => a + x.v * x.w, 0) / W;
    return { parts: [{ stats: [[km("Weighted average"), fmt(avg, d)], [km("Total weight"), fmt(W, d)], [km("Plain average"), fmt(p.reduce((a, x) => a + x.v, 0) / p.length, d)]], ...(o.norm && Math.abs(W - 100) > 1e-9 ? { note: km("The weights add up to {pct}%, not 100%; the average is still scaled correctly.", { pct: fmt(W, 2) }) } : {}) }, { table: { head: [km("Item"), km("Value"), km("Weight"), km("Share of weight"), km("Adds to average")], rows: p.map((x, i) => [x.name || `#${i + 1}`, fmt(x.v, d), fmt(x.w, d), pct((x.w / W) * 100, 1), fmt((x.v * x.w) / W, d)]) } }] };
  } }),
  u({ slug: "gpa-calculator", name: "GPA Calculator", desc: "Grade point average from grades and credits", input: "text", sample: "A 4\nB+ 3\nA- 3\nC 2", opts: [own(sel("scale", "Scale", [["4", "4.0 (US)"], ["5", "5.0"], ["10", "10-point (India)"]]), { kind: "number", min: 1, max: 100, step: 0.5, default: "20" })], run: ({ text, o }) => { const G: Record<string, number> = o.scale === "10" ? { O: 10, "A+": 9, A: 8, "B+": 7, B: 6, C: 5, P: 4, F: 0, AB: 0 } /* UGC 10-point letter grades */ : { "A+": 4, A: 4, "A-": 3.7, "B+": 3.3, B: 3, "B-": 2.7, "C+": 2.3, C: 2, "C-": 1.7, "D+": 1.3, D: 1, F: 0 }; const rows = text.split(/\r?\n/).map((l) => l.trim().split(/\s+/)).filter((x) => x.length >= 2); let pts = 0, cr = 0; for (const [g, c] of rows) { const v = /^[\d.]+$/.test(g) ? +g : G[g.toUpperCase()] ?? NaN; if (Number.isFinite(v)) { pts += v * +c; cr += +c; } } return cr ? { stats: [["GPA", km("{n} out of {scale}", { n: fmt(pts / cr, 2), scale: fmt(num(o.scale) || 4, 1) })], [km("Credits"), cr], [km("Percentage (approx.)"), o.scale === "10" ? `${fmt((pts / cr) * 9.5, 1)}%` : "—"]] } : { error: km("One grade and credit count per line.") }; } }),
  u({ slug: "prime-checker", name: "Prime Checker", desc: "Is it prime? Its factors and divisors, the nearest primes, or a list of primes", opts: [sel("mode", "Do", [["check", "Check one number"], ["upto", "List the primes up to it"], ["first", "List the first N primes"]]), nm("n", "Number", 97, 1, 1e12)], run: ({ o }) => {
    const n = Math.floor(num(o.n));
    if (o.mode === "upto") { if (n > 2e6) return { error: km("Listing works up to 2,000,000.") }; const sv = new Uint8Array(n + 1), out: number[] = []; for (let i = 2; i <= n; i++) if (!sv[i]) { out.push(i); for (let j = i * i; j <= n; j += i) sv[j] = 1; } return { parts: [{ stats: [[km("Primes up to {n}", { n: fmt(n) }), fmt(out.length)], [km("Largest"), out.length ? out[out.length - 1] : "—"]] }, { text: out.join(", ") || km("There are no primes below 2."), name: `primes-to-${n}.txt` }] }; }
    if (o.mode === "first") { if (n > 100000) return { error: km("Listing works for up to 100,000 primes.") }; const out: number[] = []; for (let i = 2; out.length < n; i++) if (isPrime(i)) out.push(i); return { parts: [{ stats: [[km("Primes"), fmt(out.length)], [km("The last one"), out[out.length - 1]]] }, { text: out.join(", "), name: `first-${n}-primes.txt` }] }; }
    const pe = new Map<number, number>(); if (n > 1) for (const f0 of factors(n)) pe.set(f0, (pe.get(f0) ?? 0) + 1);
    let divs = [1]; for (const [f0, e] of pe) { const next: number[] = []; for (const d0 of divs) for (let k = 0, v = 1; k <= e; k++, v *= f0) next.push(d0 * v); divs = next; } divs.sort((a, b) => a - b);
    let lo = n - 1, hi = n + 1; while (lo > 1 && !isPrime(lo)) lo--; while (!isPrime(hi)) hi++;
    const aliquot = divs.reduce((a, x) => a + x, 0) - n;
    return { parts: [{ stats: [[km("Prime"), isPrime(n) ? km("Yes") : n < 2 ? km("No (primes start at 2)") : km("No")], [km("Prime factors"), n > 1 ? [...pe].map(([f0, e]) => (e > 1 ? `${f0}^${e}` : String(f0))).join(" × ") : "—"], [km("Number of divisors"), fmt(divs.length)], [km("Previous prime"), lo > 1 ? lo : "—"], [km("Next prime"), hi], [km("Kind"), n < 2 ? "—" : aliquot === n ? km("Perfect (its divisors add up to it)") : aliquot > n ? km("Abundant") : km("Deficient")]] }, divs.length <= 2000 ? km("Divisors: {list}", { list: divs.join(", ") }) : km("{n} divisors: too many to list.", { n: fmt(divs.length) })] };
  } }),
  u({ slug: "gcd-lcm", name: "GCD and LCM Calculator", desc: "Greatest common divisor and least common multiple of any whole numbers, with the working", input: "text", sample: "12, 18, 30", opts: [tog("steps", "Show the working (Euclid's steps)", true)], run: ({ text, o }) => {
    const n = (text.match(/\d+/g) ?? []).map((x) => BigInt(x)); if (n.length < 2) return { error: km("Enter two or more whole numbers.") };
    const Z = BigInt(0), ONE = BigInt(1); if (n.every((x) => x === Z)) return { error: km("Every number is 0, so there's no greatest common divisor.") };
    const g2 = (a: bigint, b: bigint): bigint => { while (b !== Z) [a, b] = [b, a % b]; return a; };
    const steps: string[] = []; let g = n[0];
    for (const x of n.slice(1)) { let a = g, b = x; steps.push(`gcd(${a}, ${b})`); while (b !== Z) { steps.push(`  ${a} = ${b} × ${a / b} + ${a % b}`); [a, b] = [b, a % b]; } steps.push(`  = ${a}`); g = a; }
    const l = n.some((x) => x === Z) ? Z : n.reduce((a, b) => (a / g2(a, b)) * b);
    return { parts: [{ stats: [["GCD", g.toString()], ["LCM", l.toString()], [km("Coprime"), g === ONE ? km("Yes (the GCD is 1)") : km("No")], ...(n.length === 2 && n[1] !== Z ? [[km("As a ratio"), `${n[0] / g} : ${n[1] / g}`] as [string, string]] : [])] }, ...(o.steps ? [steps.slice(0, 2000).join("\n")] : [])] };
  } }),
  u({ slug: "factorial-calculator", name: "Factorial, Permutation and Combination Calculator", desc: "n! exactly, however many digits, plus nPr, nCr and double factorial", opts: [sel("what", "Work out", [["fact", "n! (factorial)"], ["npr", "nPr (ordered picks)"], ["ncr", "nCr (unordered picks)"], ["dbl", "n!! (double factorial)"]]), nm("n", "n", 25, 0, 5000), { ...nm("r", "r", 3, 0, 5000), when: { key: "what", is: ["npr", "ncr"] } }, sel("show", "Show the number as", [["full", "Every digit"], ["sci", "Scientific notation"]])], run: ({ o }) => {
    const n = Math.floor(num(o.n)), r = Math.floor(num(o.r)), one = BigInt(1);
    if ((o.what === "npr" || o.what === "ncr") && r > n) return { error: km("r can't be bigger than n.") };
    const prod = (from: number, to: number, step = 1) => { let x = one; for (let i = Math.max(1, from); i <= to; i += step) x *= BigInt(i); return x; };
    const k = Math.min(r, n - r);
    const v = o.what === "npr" ? prod(n - r + 1, n) : o.what === "ncr" ? prod(n - k + 1, n) / prod(1, k) : o.what === "dbl" ? prod(n % 2 ? 1 : 2, n, 2) : bigFactorial(n);
    const f = v.toString(), sci = f.length > 1 ? `${f[0]}.${f.slice(1, 10).replace(/0+$/, "") || "0"} × 10^${f.length - 1}` : f;
    const label = o.what === "npr" ? `${n}P${r}` : o.what === "ncr" ? `${n}C${r}` : o.what === "dbl" ? `${n}!!` : `${n}!`;
    return { parts: [{ stats: [[label, f.length > 24 ? sci : f], [km("Digits"), fmt(f.length)], [km("Trailing zeros"), f.length - f.replace(/0+$/, "").length]] }, { text: o.show === "sci" ? sci : f, name: `${label.replace(/!/g, "f")}.txt` }] };
  } }),
  u({
    slug: "exponent-calculator", name: "Exponent Calculator", desc: "Powers and roots, exactly where possible",
    opts: [nm("b", "Base", 2), nm("e", "Exponent", 10)],
    run: ({ o }) => {
      const b = num(o.b), e = num(o.e), abs = Math.abs(b);
      const odd = (n: number) => Number.isInteger(n) && Math.abs(n % 2) === 1;
      const nonreal = km("Not a real number"), div0 = km("Undefined (÷ 0)");
      const notation = (x: number) => x !== 0 && (Math.abs(x) < 1e-10 || Math.abs(x) >= 1e21) ? x.toExponential(6) : fmt(x, 10);
      const signedScale = (magnitude: number, neg: boolean) => {
        if (!Number.isFinite(magnitude)) return km("Outside the range of scientific notation on this device.");
        const exponent = Math.floor(magnitude);
        const label = Math.abs(exponent) >= 1e12 ? `10^(${exponent})` :
          `${Number((10 ** (magnitude - exponent)).toPrecision(7))} × 10^${exponent}`;
        return `≈ ${neg ? "−" : ""}${label}`;
      };
      const rootPower = e === 0 ? NaN : abs ** (1 / e);
      const root = !e || (!b && e < 0) ? div0 : b < 0 && !odd(e) ? nonreal :
        (!Number.isFinite(rootPower) || (rootPower === 0 && b !== 0)) ? signedScale(Math.log10(abs) / e, b < 0) :
        notation(b < 0 ? -rootPower : rootPower);
      let exact: string | undefined;
      if (e === 0) exact = "1";
      else if (b === 0 && e > 0) exact = "0";
      else if (abs === 1 && (b > 0 || Number.isInteger(e))) exact = b < 0 && odd(e) ? "-1" : "1";
      else if (Number.isSafeInteger(b) && Number.isSafeInteger(e) && e > 0 && e * Math.log10(abs) < 1e6 && abs > 1) exact = (BigInt(b) ** BigInt(e)).toString();
      const value = b ** e;
      const approx = b === 0 && e < 0 ? div0 : b < 0 && !Number.isInteger(e) ? nonreal :
        !Number.isFinite(value) || (value === 0 && b !== 0) ? signedScale(e * Math.log10(abs), b < 0 && odd(e)) : notation(value);
      const scientific = Number.isFinite(value) && (value !== 0 || b === 0) ? value.toExponential(6) : approx;
      const digits = exact?.replace(/^-/, "").length ?? 0;
      const stats: Out = { stats: [
        [km("Result"), exact !== undefined ? digits > 40 ? km("{start}… ({n} digits)", { start: exact.slice(0, 40 + (b < 0 && odd(e) ? 1 : 0)), n: digits.toLocaleString() }) : exact : approx],
        [km("{nth} root of {b}", { nth: ord(e), b }), root], [km("Scientific"), scientific],
      ] };
      return exact !== undefined && digits > 40 ? { parts: [stats, { text: exact, name: "power.txt" }] } : stats;
    },
  }),
  u({ slug: "logarithm-calculator", name: "Logarithm Calculator", desc: "log base 10, natural log, log base 2 and any base", opts: [nm("x", "x", 1000), nm("b", "Base", 10)], run: ({ o }) => ({ stats: [[`log${o.b}(x)`, fmt(Math.log(num(o.x)) / Math.log(num(o.b)), 10)], ["log10", fmt(Math.log10(num(o.x)), 10)], ["ln", fmt(Math.log(num(o.x)), 10)], ["log2", fmt(Math.log2(num(o.x)), 10)]] }) }),
  u({ slug: "modulo-calculator", name: "Modulo Calculator", desc: "Remainder and quotient (with true mathematical modulo)", opts: [nm("a", "Dividend", 17), nm("b", "Divisor", 5)], run: ({ o }) => { const a = num(o.a), b = num(o.b); if (!b) return { error: km("The divisor can't be 0.") }; const p = 10 ** Math.max(dp(a), dp(b)), A = Math.round(a * p), B = Math.round(b * p); if (!B || !Number.isSafeInteger(A)) return { stats: [["a mod b", ((a % b) + b) % b], [km("Remainder (JS %)"), a % b], [km("Quotient"), Math.trunc(a / b)], [km("Floor division"), Math.floor(a / b)]] }; return { stats: [["a mod b", (((A % B) + B) % B) / p], [km("Remainder (JS %)"), (A % B) / p], [km("Quotient"), Math.trunc(A / B)], [km("Floor division"), Math.floor(A / B)]] }; } }),
  u({ slug: "quadratic-solver", name: "Quadratic Equation Solver", desc: "Roots of ax² + bx + c = 0, real or complex", opts: [nm("a", "a", 1), nm("b", "b", -3), nm("c", "c", 2)], run: ({ o }) => { const a = num(o.a), b = num(o.b), c = num(o.c); if (!a) return { error: km("a can't be 0.") }; const d = b * b - 4 * a * c; const re = -b / (2 * a), im = Math.sqrt(Math.abs(d)) / (2 * a); return { stats: [[km("Discriminant"), fmt(d, 8)], ["x₁", d >= 0 ? fmt(re + im, 8) : `${fmt(re, 6)} + ${fmt(Math.abs(im), 6)}i`], ["x₂", d >= 0 ? fmt(re - im, 8) : `${fmt(re, 6)} − ${fmt(Math.abs(im), 6)}i`], [km("Vertex"), `(${fmt(re, 6)}, ${fmt(c - (b * b) / (4 * a), 6)})`]] }; } }),
  u({ slug: "fraction-calculator", name: "Fraction Calculator", desc: "Work out fraction sums with mixed numbers, decimals, brackets and powers, in lowest terms", input: "text", inputLabel: "A sum per line", sample: "3/4 + 5/6\n1 1/2 × 2/3\n(1/3 + 0.25) ÷ 2", opts: [sel("as", "Answer as", [["all", "Fraction, mixed number and decimal"], ["frac", "Fraction only"], ["mixed", "Mixed number only"], ["dec", "Decimal only"]]), nm("dp", "Decimals", 6, 0, 15)], run: ({ text, o }) => {
    type Q = [number, number];
    const red = ([a, b]: Q): Q => { if (!b) throw new Error(km("You can't divide by 0.")); const g = gcd(a, b) || 1; let n = a / g, d0 = b / g; if (d0 < 0) { n = -n; d0 = -d0; } if (!Number.isSafeInteger(n) || !Number.isSafeInteger(d0)) throw new Error(km("The numbers got too big to keep exact.")); return [n, d0]; };
    const evalLine = (src: string): Q => {
      const s = src.replace(/×/g, "*").replace(/÷/g, "/").replace(/[−–]/g, "-").replace(/(?<![\d./])(\d+)\s+(\d+)\s*\/\s*(\d+)/g, "($1+$2/$3)");
      const t = s.match(/\d*\.?\d+|[-+*/^()]/g) ?? []; if (!t.length || t.join("") !== s.replace(/\s+/g, "")) throw new Error(km("Use numbers, fractions like 3/4, + − × ÷ ^ and brackets."));
      let i = 0;
      const prim = (): Q => { const x = t[i++]; if (x === "(") { const v = add(); if (t[i++] !== ")") throw new Error(km("A bracket isn't closed.")); return v; } if (x === "-") { const v = pow(); return [-v[0], v[1]]; } if (x === "+") return pow(); if (x && /\d/.test(x)) { const [w, f0 = ""] = x.split("."); return red([+(w + f0) || 0, 10 ** f0.length]); } throw new Error(x ? km("Unexpected “{ch}”.", { ch: x }) : km("The sum ends too soon.")); };
      const pow = (): Q => { const b = prim(); if (t[i] !== "^") return b; i++; const e = pow(); if (e[1] !== 1 || Math.abs(e[0]) > 64) throw new Error(km("Powers must be whole numbers up to 64.")); const r: Q = red([b[0] ** Math.abs(e[0]), b[1] ** Math.abs(e[0])]); return e[0] < 0 ? red([r[1], r[0]]) : r; };
      const mul = (): Q => { let a = pow(); while (t[i] === "*" || t[i] === "/") { const op = t[i++], b = pow(); a = op === "*" ? red([a[0] * b[0], a[1] * b[1]]) : red([a[0] * b[1], a[1] * b[0]]); } return a; };
      const add = (): Q => { let a = mul(); while (t[i] === "+" || t[i] === "-") { const op = t[i++], b = mul(); a = red([a[0] * b[1] + (op === "+" ? 1 : -1) * b[0] * a[1], a[1] * b[1]]); } return a; };
      const v = add(); if (i < t.length) throw new Error(km("Unexpected “{ch}”.", { ch: t[i] })); return v;
    };
    const cols = o.as === "all" ? ["Fraction", "Mixed number", "Decimal"] : [o.as === "frac" ? "Fraction" : o.as === "mixed" ? "Mixed number" : "Decimal"];
    const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean); if (!lines.length) return { error: km("Type a sum like 3/4 + 5/6.") };
    const errs: string[] = [];
    const rows = lines.map((l) => { try { const [n, d0] = evalLine(l); const w = Math.trunc(n / d0), rem = Math.abs(n % d0); const frac = d0 === 1 ? String(n) : `${n}/${d0}`, mixed = d0 === 1 || !w ? frac : `${w} ${rem}/${d0}`, dec = fmt(n / d0, +o.dp); const all: Record<string, string> = { Fraction: frac, "Mixed number": mixed, Decimal: dec }; return [l, ...cols.map((c) => all[c])]; } catch (e) { errs.push((e as Error).message); return [l, (e as Error).message, ...cols.slice(1).map(() => "")]; } });
    if (lines.length === 1 && errs.length) return { error: errs[0] };
    return { table: { head: [km("Sum"), ...cols.map((c) => ({ Fraction: km("Fraction"), "Mixed number": km("Mixed number"), Decimal: km("Decimal") } as Record<string, string>)[c])], rows } };
  } }),
  u({ slug: "scientific-calculator", name: "Scientific Calculator", desc: "Type an expression: sin(30), 2^10, sqrt(2), 5!, ln(e), one per line", input: "text", sample: "sqrt(2) * 2^10 + sin(30) - ln(e)", opts: [sel("ang", "Angles", [["deg", "Degrees"], ["rad", "Radians"]]), nm("dp", "Decimals", 10, 0, 15), sel("not", "Show results as", [["plain", "Plain (1234.5)"], ["sci", "Scientific (1.2345e+3)"], ["eng", "Engineering (1.2345e+3, powers of 1,000)"]])], run: ({ text, o }) => {
    const d = +o.dp;
    const show = (x: number) => { if (!Number.isFinite(x)) return Number.isNaN(x) ? km("Not a number") : x > 0 ? "∞" : "−∞"; if (o.not === "sci") return x.toExponential(Math.min(d, 20)); if (o.not === "eng") {
      if (!x) return "0";
      const [coefficient, exponent] = x.toExponential(16).split("e"), power = Number(exponent);
      let engineering = Math.floor(power / 3) * 3;
      // Dividing by 10**engineering can lose precision or underflow to zero.
      const scaled = engineering < -306 ? Number(coefficient) * 10 ** (power - engineering) : x / 10 ** engineering;
      let rounded = +scaled.toFixed(Math.min(d, 15));
      if (Math.abs(rounded) >= 1000) { rounded /= 1000; engineering += 3; }
      return `${rounded}e${engineering >= 0 ? "+" : ""}${engineering}`;
    } return fmt(x, d); };
    const lines = text.split(/\r?\n/).filter((l) => l.trim()); if (!lines.length) return { error: km("Type an expression, like 2^10 or sqrt(2).") };
    return { table: { head: [km("Expression"), km("Result")], rows: lines.map((l) => { try { return [l, show(calc(l, o.ang === "deg"))]; } catch (e) { return [l, (e as Error).message]; } }) } };
  } }),
  u({ slug: "number-base-converter", name: "Number Base Converter", desc: "Binary, octal, decimal, hex and any base from 2 to 36", opts: [tx("v", "Number", "255"), nm("from", "From base", 10, 2, 36)], run: ({ o }) => { const digits = String(o.v).trim().toLowerCase(); const base = BigInt(Math.floor(num(o.from, 10))); let n = BigInt(0); for (const ch of digits.replace(/^-/, "")) { const d = parseInt(ch, 36); if (isNaN(d) || BigInt(d) >= base) return { error: ch === "." || ch === "," ? km("Only whole numbers can be converted.") : km("\"{ch}\" isn't a digit in base {base}.", { ch, base: String(base) }) }; n = n * base + BigInt(d); } if (digits.startsWith("-")) n = -n; return { stats: [[km("Binary"), n.toString(2)], [km("Octal"), n.toString(8)], [km("Decimal"), n.toString(10)], ["Hex", n.toString(16).toUpperCase()], [km("Base 32"), n.toString(32)], [km("Base 36"), n.toString(36)]] }; } }),
  u({ slug: "roman-numerals", name: "Roman Numeral Converter", desc: "Numbers to Roman numerals and back, with the breakdown and a check for badly written numerals", input: "text", sample: "2026\nMCMLXXXIV\nIIII", opts: [tog("lower", "Lower-case numerals (xiv)"), tog("parts", "Show the breakdown", true)], run: ({ text, o }) => {
    const T: [number, string][] = [[1000, "M"], [900, "CM"], [500, "D"], [400, "CD"], [100, "C"], [90, "XC"], [50, "L"], [40, "XL"], [10, "X"], [9, "IX"], [5, "V"], [4, "IV"], [1, "I"]];
    const split = (n: number) => { const p: string[] = []; for (const [v, r] of T) while (n >= v) { p.push(`${o.lower ? r.toLowerCase() : r} ${v}`); n -= v; } return p.join(" + "); };
    const cs = (x: string) => (o.lower ? x.toLowerCase() : x);
    const rows = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean).map((l) => { try { if (/^\d[\d,]*$/.test(l)) { const n = +l.replace(/,/g, ""); return [l, cs(roman(n)), ...(o.parts ? [split(n)] : [])]; } const n = unroman(l), std = n >= 1 && n <= 3999 ? roman(n) : ""; return [l, std === l.toUpperCase() ? String(n) : std ? km("{n} (usually written {std})", { n, std: cs(std) }) : km("{n} (usually written differently)", { n }), ...(o.parts ? [std ? split(n) : ""] : [])]; } catch (e) { return [l, (e as Error).message, ...(o.parts ? [""] : [])]; } });
    if (!rows.length) return { error: km("Type a number from 1 to 3999 or a Roman numeral, one per line.") };
    return { table: { head: [km("Input"), km("Converted"), ...(o.parts ? [km("Breakdown")] : [])], rows } };
  } }),
  u({ slug: "number-to-words", name: "Number to Words", desc: "Spell out numbers in international or Indian (lakh, crore) style", opts: [nm("n", "Number", 1250075), sel("sys", "System", [["intl", "International (million)"], ["in", "Indian (lakh, crore)"]])], run: ({ o }) => { const n = num(o.n); const w = words(n, o.sys === "in"); const dec = String(n).split(".")[1]; return dec ? `${w} point ${[...dec].map((x) => ONES[+x]).join(" ")}` : w; } }),
  u({ slug: "amount-in-words", name: "Amount in Words", desc: "Rupees, dollars or euros in words for cheques and invoices", opts: [nm("n", "Amount", 45250.5), sel("cur", "Currency", [["inr", "Indian rupees"], ["usd", "US dollars"], ["eur", "Euros"], ["gbp", "Pounds"]])], run: ({ o }) => { const n = num(o.n); const total = Math.round(Math.abs(n) * 100), whole = Math.floor(total / 100), cents = total % 100; const [a, b] = { inr: ["Rupees", "Paise"], usd: ["Dollars", "Cents"], eur: ["Euros", "Cents"], gbp: ["Pounds", "Pence"] }[String(o.cur) as "inr"]; const w = (x: number) => words(x, o.cur === "inr").replace(/\b\w/g, (c) => c.toUpperCase()); return `${a} ${n < 0 && total ? "Minus " : ""}${w(whole)}${cents ? ` and ${w(cents)} ${b}` : ""} Only`; } }),
  u({ slug: "time-calculator", name: "Time Calculator", desc: "Add and subtract durations (2:45:30, 1h 20m, 90), then multiply if you like", input: "text", sample: "2:45:30 + 1h 20m 45s - 0:30", opts: [sel("bare", "A plain number like 90 means", [["m", "Minutes"], ["h", "Hours"], ["s", "Seconds"]]), sel("as", "Show the result as", [["hms", "h:mm:ss"], ["dhms", "Days, hours, minutes, seconds"], ["clock", "Clock time (wraps at 24 h)"]]), nm("x", "Then multiply by", 1, 0, 10000, 0.5)], run: ({ text, o }) => {
    if (!text.trim()) return { error: km("Type a sum of times, like 2:45 + 1:20.") };
    // Terms keep the user's own spelling for the message; spaces and case go only for reading them.
    const normalized = text.trim().replace(/[−–]/g, "-");
    const terms = normalized.match(/[-+]?[^-+]+/g) ?? [];
    if (!terms.length || terms.join("") !== normalized || terms.some((term) => !term.replace(/^[-+]/, "").trim())) {
      return { error: km("Type a sum of times, like 2:45 + 1:20.") };
    }
    let total = 0;
    for (const term of terms) {
      const sign = term.startsWith("-") ? -1 : 1, b = term.replace(/^[-+]/, "").replace(/\s+/g, "").toLowerCase();
      if (!b) continue;
      let sec: number;
      if (/^\d*\.?\d+(:\d*\.?\d+){1,2}$/.test(b)) { const g = b.split(":").map(Number); sec = g.length === 3 ? g[0] * 3600 + g[1] * 60 + g[2] : g[0] * 3600 + g[1] * 60; }
      else if (/^(\d*\.?\d+(d|h|hr|hrs|m|min|mins|s|sec|secs))+$/.test(b)) { sec = 0; for (const [, v, un] of b.matchAll(/(\d*\.?\d+)([a-z]+)/g)) sec += +v * (un[0] === "d" ? 86400 : un[0] === "h" ? 3600 : un[0] === "m" ? 60 : 1); }
      else if (/^\d*\.?\d+$/.test(b)) sec = +b * (o.bare === "h" ? 3600 : o.bare === "s" ? 1 : 60);
      else {
        const shown = term.replace(/^[-+]/, "").trim(), short = shown.length > 24 ? `${shown.slice(0, 24)}…` : shown;
        return { error: /\d/.test(text) ? km("“{term}” isn't a time. Write each time like 1:30, 1:30:15, 1h 30m or 90, and join them with + or −.", { term: short }) : km("That doesn't look like a time. Type times joined by + or −, like 2:45 + 1h 20m − 30.") };
      }
      total += sign * sec;
    }
    total = Math.round(total * num(o.x, 1));
    if (!Number.isSafeInteger(total)) return { error: km("Type a sum of times, like 2:45 + 1:20.") };
    const a = Math.abs(total), sg = total < 0 ? "−" : "", hms = (v: number) => `${Math.floor(v / 3600)}:${String(Math.floor((v % 3600) / 60)).padStart(2, "0")}:${String(v % 60).padStart(2, "0")}`;
    const dhms = [[Math.floor(a / 86400), "d"], [Math.floor((a % 86400) / 3600), "h"], [Math.floor((a % 3600) / 60), "m"], [a % 60, "s"]].filter(([v]) => v).map(([v, un]) => `${v}${un}`).join(" ") || "0s";
    const wrap = ((total % 86400) + 86400) % 86400, dayShift = Math.floor(total / 86400);
    const result = o.as === "dhms" ? `${sg}${dhms}` : o.as === "clock" ? `${hms(wrap).padStart(8, "0")}${dayShift ? ` (${dayShift > 0 ? km("{n|one:+# day|other:+# days}", { n: dayShift }) : km("{n|one:−# day|other:−# days}", { n: -dayShift })})` : ""}` : `${sg}${hms(a)}`;
    return { stats: [[km("Result"), result], [km("In hours"), fmt(total / 3600, 4)], [km("In minutes"), fmt(total / 60, 2)], [km("In seconds"), fmt(total)]] };
  } }),
  u({ slug: "date-difference", name: "Date Difference", desc: "Days, weeks, months and years between two dates", opts: [dt("a", "From", "2026-01-01"), dt("b", "To"), tog("incl", "Include the end day")], run: ({ o }) => {
    const a = calendarDate(String(o.a)), b = calendarDate(String(o.b));
    if (!a || !b) return { error: km("Enter two valid dates.") };
    const reverse = b < a, direction = reverse ? -1 : 1;
    const dt = Math.abs(civilDays(a, b)) + (o.incl ? 1 : 0);
    const [lo, hi] = reverse ? [b, a] : [a, b];
    let mo = (hi.getUTCFullYear() - lo.getUTCFullYear()) * 12 + hi.getUTCMonth() - lo.getUTCMonth();
    if (hi.getUTCDate() < lo.getUTCDate()) mo--;
    const sign = reverse ? "−" : "";
    const weekdays = workingDays(a, b).work - (!o.incl && isWorkingDay(b.getUTCDay()) ? 1 : 0);
    return { stats: [[km("Days"), fmt(direction * dt)], [km("Weeks"), `${sign}${km("{w|one:# week|other:# weeks} {d|one:# day|other:# days}", { w: Math.floor(dt / 7), d: dt % 7 })}`], [km("Months"), `${sign}${Math.floor(mo / 12) ? `${Math.floor(mo / 12)} y ` : ""}${mo % 12} m`], [km("Hours"), fmt(direction * dt * 24)], [km("Weekdays"), fmt(direction * weekdays || 0)]] };
  } }),
  u({ slug: "age-calculator", name: "Age Calculator", desc: "Exact age in years, months and days, and the next birthday", opts: [
    dt("dob", "Date of birth", "2000-06-15"), dt("on", "Age on"),
    sel("leapBirthday", "29 February in non-leap years", [["mar", "1 March"], ["feb", "28 February"]], "mar"),
  ], run: ({ o }) => {
    const a = calendarDate(String(o.dob)), b = calendarDate(String(o.on));
    if (!a || !b) return { error: km("Enter two valid dates.") };
    const age = calendarAge(a, b, o.leapBirthday === "feb" ? "feb" : "mar");
    if (!age) return { error: km("The age date must not be before the date of birth.") };
    const next = age.next ? km("{n|one:# day|other:# days} ({date})", {
      n: civilDays(b, age.next), date: age.next.toLocaleDateString("en-GB", { timeZone: "UTC", weekday: "short", month: "short", day: "numeric", year: "numeric" }),
    }) : km("Outside the supported calendar range");
    return { stats: [[km("Age"), km("{y|one:# year|other:# years}, {m|one:# month|other:# months}, {d|one:# day|other:# days}", { y: age.years, m: age.months, d: age.days })], [km("Total days"), fmt(age.totalDays)], [km("Total weeks"), fmt(Math.floor(age.totalDays / 7))], [km("Next birthday"), next], [km("Born on a"), a.toLocaleDateString("en", { weekday: "long", timeZone: "UTC" })]] };
  } }),
  u({ slug: "add-days", name: "Add Days to a Date", desc: "A date plus or minus days, weeks, months or business days", opts: [dt("d", "Start date"), nm("n", "Amount", 30), sel("unit", "Unit", [["d", "Days"], ["bd", "Business days"], ["w", "Weeks"], ["m", "Months"], ["y", "Years"]]),
    { key: "hol", label: "Holidays (YYYY-MM-DD, one per line)", type: "textarea", default: "", rows: 3, when: { key: "unit", is: ["bd"] } },
    { ...tog("sat", "Saturday is a working day"), when: { key: "unit", is: ["bd"] } },
  ], run: ({ o }) => {
    const start = String(o.d ?? ""), raw = String(o.n ?? "").trim(), amount = Number(raw);
    if (!calendarDate(start)) return { error: km("Enter a valid start date.") };
    if (!raw || !Number.isFinite(amount)) return { error: km("Enter an amount to add or subtract.") };
    let result: Date | null;
    if (o.unit === "bd") {
      const holidays = String(o.hol ?? "").split(/[\s,]+/).filter(Boolean);
      const invalid = holidays.find((value) => !calendarDate(value));
      if (invalid) return { error: km("The holiday {date} is not a valid YYYY-MM-DD date.", { date: invalid }) };
      result = holidays.length || o.sat
        ? addBusinessCalendar(start, Math.trunc(amount), !!o.sat, holidays)
        : addCalendar(start, Math.trunc(amount), "bd");
    } else {
      result = addCalendar(start, Math.trunc(amount), String(o.unit));
    }
    if (!result) return { error: km("That lands outside the dates a calendar can show. Try a smaller amount.") };
    return { stats: [[km("Result"), result.toLocaleDateString("en-GB", { timeZone: "UTC", weekday: "short", day: "numeric", month: "short", year: "numeric" })], ["ISO", result.toISOString().slice(0, 10)], [km("Weekday"), result.toLocaleDateString("en", { timeZone: "UTC", weekday: "long" })]] };
  } }),
  u({ slug: "working-days", name: "Working Days Calculator", desc: "Business days between dates, minus holidays you list", opts: [dt("a", "From", `${new Date().getFullYear()}-01-01`), dt("b", "To"), { key: "hol", label: "Holidays (YYYY-MM-DD, one per line)", type: "textarea", default: "", rows: 3 }, tog("sat", "Saturday is a working day")], run: ({ o }) => {
    const a = calendarDate(String(o.a)), b = calendarDate(String(o.b));
    if (!a || !b) return { error: km("Enter two valid dates.") };
    const holidays = String(o.hol ?? "").split(/[\s,]+/).filter(Boolean);
    const invalid = holidays.find((value) => !calendarDate(value));
    if (invalid) return { error: km("The holiday {date} is not a valid YYYY-MM-DD date.", { date: invalid }) };
    const { work, days, skipped } = workingDays(a, b, !!o.sat, holidays);
    return { stats: [[km("Working days"), work], [km("Calendar days"), days], [km("Holidays skipped"), skipped]] };
  } }),
  u({ slug: "week-number", name: "Week Number", desc: "Week number of any date, ISO or US style, with that week's dates", opts: [dt("d", "Date"), sel("sys", "Numbering", [["iso", "ISO 8601 (weeks start Monday)"], ["us", "US (weeks start Sunday; week 1 holds 1 January)"]])], run: ({ o }) => {
    const d0 = calendarDate(String(o.d));
    if (!d0) return { error: km("Enter a valid date.") };
    const year = d0.getUTCFullYear(), jan1 = new Date(d0), dec31 = new Date(d0);
    jan1.setUTCMonth(0, 1); dec31.setUTCMonth(11, 31);
    const doy = civilDays(jan1, d0) + 1, iso = isoWeekOf(d0), us = o.sys === "us";
    const wk = us ? Math.floor((doy - 1 + jan1.getUTCDay()) / 7) + 1 : iso.week;
    const start = new Date(d0); start.setUTCDate(d0.getUTCDate() - (us ? d0.getUTCDay() : iso.weekday - 1));
    const end = new Date(start); end.setUTCDate(start.getUTCDate() + 6);
    const isoDec = new Date(dec31); isoDec.setUTCFullYear(iso.year, 11, 28);
    const weeks = us ? Math.floor((civilDays(jan1, dec31) + jan1.getUTCDay()) / 7) + 1 : isoWeekOf(isoDec).week;
    const f = (x: Date) => x.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
    const label = `W${String(wk).padStart(2, "0")}`;
    return { stats: [[us ? km("US week") : km("ISO week"), label], ...(us ? [] : [[km("ISO year"), iso.year] as [string, number]]), [km("The week runs"), `${f(start)} – ${f(end)}`], [km("Weeks in {year}", { year: us ? year : iso.year }), weeks], [km("Day of year"), doy], [km("Quarter"), `Q${Math.floor(d0.getUTCMonth() / 3) + 1}`], ...(us ? [] : [[km("ISO week date"), `${String(iso.year).padStart(4, "0")}-${label}-${iso.weekday}`] as [string, string]])] };
  } }),
  u({ slug: "iso-8601-formatter", name: "Date Formatter", desc: "One date in ISO 8601, RFC 2822, Unix, SQL and local formats, in any time zone", opts: [{ key: "at", label: "Date and time", type: "datetime", get default() { return wallNow(); } }, sel("sourceZone", "Read the date and time as", [["local", "My time zone"], ["UTC", "UTC"]], "local"), sel("tz", "Show it in", [["local", "My time zone"], ["UTC", "UTC"], ["Asia/Kolkata", "India (IST)"], ["Europe/London", "London"], ["Europe/Berlin", "Berlin, Paris"], ["America/New_York", "New York"], ["America/Chicago", "Chicago"], ["America/Los_Angeles", "Los Angeles"], ["Asia/Dubai", "Dubai"], ["Asia/Singapore", "Singapore"], ["Asia/Tokyo", "Tokyo"], ["Australia/Sydney", "Sydney"]]), sel("loc", "Local style", [["en-GB", "Day first (31/12/2026)"], ["en-US", "Month first (12/31/2026)"], ["de-DE", "Dotted (31.12.2026)"], ["ja-JP", "Year first (2026/12/31)"]])], run: ({ o }) => {
    const source = o.sourceZone === "UTC" ? "UTC" : Intl.DateTimeFormat().resolvedOptions().timeZone;
    const instants = resolveWallTime(String(o.at), source);
    if (!instants) return { error: km("Pick a date and time.") };
    if (!instants.length) return { error: km("That time was skipped in this zone when the clocks changed. Choose a different time.") };
    const tz = o.tz === "local" ? undefined : String(o.tz), loc = String(o.loc);
    const rowsFor = (d0: Date): [string, string | number][] => {
      const P = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: tz, hourCycle: "h23", weekday: "short", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" }).formatToParts(d0).map((x) => [x.type, x.value]));
      const mon = new Intl.DateTimeFormat("en-US", { timeZone: tz, month: "short" }).format(d0);
      const date = `${P.year.padStart(4, "0")}-${P.month}-${P.day}`, time = `${P.hour}:${P.minute}:${P.second}`;
      const off = Math.round((Date.parse(`${date}T${time}Z`) - Math.floor(+d0 / 1000) * 1000) / 60000);
      const hhmm = (sep: string) => `${off < 0 ? "-" : "+"}${String(Math.floor(Math.abs(off) / 60)).padStart(2, "0")}${sep}${String(Math.abs(off) % 60).padStart(2, "0")}`;
      const iso = isoWeekOf(calendarDate(date)!);
      return [["ISO 8601", `${date}T${time}${off ? hhmm(":") : "Z"}`], [km("ISO 8601 in UTC"), d0.toISOString()], [km("ISO date"), date], [km("ISO week"), `${String(iso.year).padStart(4, "0")}-W${String(iso.week).padStart(2, "0")}`], [km("RFC 2822 (email)"), `${P.weekday}, ${P.day} ${mon} ${P.year} ${time} ${hhmm("")}`], [km("Unix seconds"), Math.floor(+d0 / 1000)], [km("Unix milliseconds"), +d0], [km("Local short"), d0.toLocaleString(loc, { timeZone: tz, dateStyle: "short", timeStyle: "medium" })], [km("Long"), d0.toLocaleString(loc, { timeZone: tz, dateStyle: "full", timeStyle: "short" })], ["SQL", `${date} ${time}`], [km("Time zone offset"), off ? `UTC${hhmm(":")}` : "UTC"]];
    };
    try {
      const [first, second] = instants.map(rowsFor);
      return second ? { note: km("That time occurred twice in this zone when the clocks changed. Both results are shown."), table: {
        head: [km("Format"), km("First occurrence"), km("Second occurrence")], rows: first.map(([name, value], i) => [name, value, second[i][1]]),
      } } : { table: { head: [km("Format"), km("Value")], rows: first } };
    } catch { return { error: km("Pick a date and time.") }; }
  } }),
  u({ slug: "relative-time", name: "Relative Time", desc: "\"3 days ago\" or \"in 2 months\" for any date, in many languages", opts: [{ key: "at", label: "Date and time", type: "datetime", default: "2026-01-01T09:00" }, tog("now", "Compare with right now", true), { key: "from", label: "Compare with", type: "datetime", get default() { return wallNow(); }, when: { key: "now", is: [false] } }, sel("loc", "Language", [["en", "English"], ["hi", "Hindi"], ["es", "Spanish"], ["fr", "French"], ["de", "German"], ["pt", "Portuguese"], ["ar", "Arabic"], ["ja", "Japanese"], ["zh", "Chinese"]]), sel("style", "Length", [["long", "Long (3 months ago)"], ["short", "Short (3 mo. ago)"], ["narrow", "Narrow"]]), tog("auto", "Use words like “yesterday” and “next week”", true)], run: ({ o }) => {
    const at = new Date(String(o.at)), from = o.now ? new Date() : new Date(String(o.from)); if (isNaN(+at) || isNaN(+from)) return { error: km("Pick a date and time.") };
    const diff = (+at - +from) / 1000, rtf = new Intl.RelativeTimeFormat(String(o.loc), { numeric: o.auto ? "auto" : "always", style: o.style as Intl.RelativeTimeFormatStyle });
    const units: [number, Intl.RelativeTimeFormatUnit][] = [[31536000, "year"], [2592000, "month"], [604800, "week"], [86400, "day"], [3600, "hour"], [60, "minute"], [1, "second"]];
    const [sz, un] = units.find(([sec]) => Math.abs(diff) >= sec) ?? [1, "second"];
    const a = Math.round(Math.abs(diff)), d = Math.floor(a / 86400), h = Math.floor((a % 86400) / 3600), m = Math.floor((a % 3600) / 60), sec = a % 60;
    const exact = [d ? km("{n|one:# day|other:# days}", { n: fmt(d) }) : "", h ? km("{n|one:# hour|other:# hours}", { n: fmt(h) }) : "", m ? km("{n|one:# minute|other:# minutes}", { n: fmt(m) }) : "", sec || !a ? km("{n|one:# second|other:# seconds}", { n: fmt(sec) }) : ""].filter(Boolean).join(", ");
    return { stats: [[km("Relative"), rtf.format(Math.sign(diff) * Math.round(Math.abs(diff) / sz), un)], [km("Exactly"), diff < 0 ? km("{time} before", { time: exact }) : km("{time} after", { time: exact })], [km("Days"), fmt(diff / 86400, 2)], [km("Seconds"), fmt(diff, 0)]] };
  } }),
  u({ slug: "timezone-converter", name: "Time Zone Converter", desc: "A time in one zone shown across the world", opts: [{ key: "at", label: "Date and time", type: "datetime", get default() { return wallNow(INDIA_ZONE); } }, sel("tz", "In time zone", ALL_ZONES.map((z) => [z, z.replace(/_/g, " ")]), INDIA_ZONE), tx("also", "Also show (zones, comma-separated)", "")], run: ({ o }) => {
    let instants: Date[] | null;
    try { instants = resolveWallTime(String(o.at), String(o.tz)); }
    catch { return { error: km("Not a time zone this browser knows") }; }
    if (!instants) return { error: km("Enter a valid date and time.") };
    if (!instants.length) return { error: km("That time was skipped in this zone when the clocks changed. Choose a different time.") };
    const extra = String(o.also ?? "").split(",").map((z) => z.trim().replace(/ /g, "_")).filter(Boolean);
    const shown = [...new Set([String(o.tz), ...extra, ...ZONES])];
    const head = instants.length === 1 ? [km("Zone"), km("Time")] : [km("Zone"), km("First occurrence"), km("Second occurrence")];
    return {
      ...(instants.length > 1 ? { note: km("That time occurred twice in this zone when the clocks changed. Both results are shown.") } : {}),
      table: { head, rows: shown.map((z) => [z.replace(/_/g, " "), ...instants.map((at) => {
        try { return zoneTime(at, z) + (instants.length > 1 ? " (" + new Intl.DateTimeFormat("en-GB", { timeZone: z, timeZoneName: "shortOffset" }).formatToParts(at).find((part) => part.type === "timeZoneName")?.value + ")" : ""); }
        catch { return km("Not a time zone this browser knows"); }
      })]) },
    };
  } }),
  u({ slug: "world-clock", name: "World Clock", desc: "Live time in cities you choose", custom: "worldclock" }),
  u({ slug: "countdown-timer", name: "Countdown Timer", desc: "Count down to a date, or run a kitchen timer", custom: "timer" }),
  u({ slug: "stopwatch", name: "Stopwatch", desc: "A stopwatch with laps", custom: "stopwatch" }),
  u({ slug: "timer", name: "Timer", desc: "A simple timer with an alarm sound", custom: "timer" }),
  u({ slug: "pomodoro-timer", name: "Pomodoro Timer", desc: "Focus and break cycles with gentle chimes", custom: "pomodoro" }),
  u({ slug: "duration-calculator", name: "Duration Calculator", desc: "Time between two date-times, to the second", opts: [{ key: "a", label: "Start", type: "datetime", default: "2026-12-03T09:00" }, { key: "b", label: "End", type: "datetime", default: "2026-12-04T17:30" }], run: ({ o }) => {
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    const from = resolveWallTime(String(o.a ?? ""), zone), to = resolveWallTime(String(o.b ?? ""), zone);
    if (!from || !to) return { error: km("Enter a valid date and time.") };
    if (!from.length || !to.length) return { error: km("That time was skipped in this zone when the clocks changed. Choose a different time.") };
    const values = (s: number) => {
      const a = Math.abs(s);
      return [`${s < 0 ? "-" : ""}${Math.floor(a / 86400)}d ${Math.floor((a % 86400) / 3600)}h ${Math.floor((a % 3600) / 60)}m ${a % 60}s`, fmt(s / 3600, 3), fmt(s / 60, 1), fmt(s)];
    };
    const labels = [km("Duration"), km("Hours"), km("Minutes"), km("Seconds")];
    if (from.length > 1 || to.length > 1) return {
      note: from.length > 1 && to.length > 1
        ? [km("Start"), km("End")].map(label => label + ": " + km("First occurrence") + " / " + km("Second occurrence")).join(" · ")
        : km("That time occurred twice in this zone when the clocks changed. Both results are shown."),
      table: {
        head: [km("Start") + " (UTC)", km("End") + " (UTC)", ...labels],
        rows: from.flatMap(a => to.map(b => [a.toISOString(), b.toISOString(), ...values((+b - +a) / 1000)])),
      },
    };
    const v = values((+to[0] - +from[0]) / 1000);
    return { stats: labels.map((label, i): [string, string] => [label, v[i]]) };
  } }),
  u({ slug: "qr-generator", name: "QR Code Generator", desc: "Links, text, Wi-Fi, contacts and more, with your colours and logo, PNG or SVG", featured: true, input: "text", sample: "https://allkit.site", opts: [...qrOpts, ...qrExtraOpts], run: ({ text, o }) => qrChecked(text.trim(), o) }),
  u({ slug: "wifi-qr", name: "Wi-Fi QR Code", desc: "Guests scan to join your Wi-Fi without typing the password", opts: [tx("ssid", "Network name", "MyHomeWiFi"), {...tx("pass", "Password", ""),secret:true} as Opt, sel("sec", "Security", [["WPA", "WPA/WPA2/WPA3"], ["WEP", "WEP"], ["nopass", "None"]]), tog("hidden", "Hidden network"), ...qrOpts], run: ({ o }) => qr(`WIFI:T:${o.sec};S:${vEsc(o.ssid)};${o.sec !== "nopass" ? `P:${vEsc(o.pass)};` : ""}${o.hidden ? "H:true;" : ""};`, o) }),
  u({ slug: "vcard-qr", name: "Contact (vCard) QR Code", desc: "A QR code that adds you to someone's contacts", opts: [tx("fn", "First name", "Ada"), tx("ln", "Last name", "Lovelace"), tx("tel", "Phone", "+91 98765 43210"), tx("email", "Email", "ada@example.com"), tx("org", "Company", ""), tx("title", "Job title", ""), tx("url", "Website", ""), ...qrOpts], run: ({ o }) => qr(["BEGIN:VCARD", "VERSION:3.0", `N:${vEsc(o.ln)};${vEsc(o.fn)};;;`, `FN:${vEsc(`${o.fn} ${o.ln}`.trim())}`, o.org && `ORG:${vEsc(o.org)}`, o.title && `TITLE:${vEsc(o.title)}`, o.tel && `TEL;TYPE=CELL:${o.tel}`, o.email && `EMAIL:${o.email}`, o.url && `URL:${o.url}`, "END:VCARD"].filter(Boolean).join("\n"), o) }),
  u({ slug: "upi-qr", name: "UPI Payment QR Code", desc: "A QR code people scan to pay you with any UPI app", opts: [tx("pa", "UPI ID", "name@bank"), tx("pn", "Payee name", "Your Name"), nm("am", "Amount (0 = payer chooses)", 0, 0), tx("tn", "Note", ""), ...qrOpts], run: ({ o }) => { const p = new URLSearchParams({ pa: String(o.pa), pn: String(o.pn), cu: "INR" }); if (num(o.am) > 0) p.set("am", num(o.am).toFixed(2)); if (o.tn) p.set("tn", String(o.tn)); return qr(`upi://pay?${p.toString()}`, o); } }),
  u({ slug: "sms-email-qr", name: "SMS, Email and Phone QR Code", desc: "A QR code that opens a message, email or call", opts: [sel("kind", "Opens", [["sms", "Text message"], ["mail", "Email"], ["tel", "Phone call"], ["geo", "Map location"]]), tx("to", "Number / address / lat,lng", "+919876543210"), tx("sub", "Subject (email)", ""), tx("body", "Message", "Hello!"), ...qrOpts], run: ({ o }) => qr(o.kind === "sms" ? `SMSTO:${o.to}:${o.body}` : o.kind === "mail" ? `mailto:${o.to}?subject=${encodeURIComponent(String(o.sub))}&body=${encodeURIComponent(String(o.body))}` : o.kind === "geo" ? `geo:${o.to}` : `tel:${o.to}`, o) }),
  u({ slug: "qr-scanner", name: "QR Code Scanner", desc: "Read QR codes and barcodes with your camera or from an image", custom: "qrscan" }),
  u({ slug: "barcode-generator", name: "Barcode Generator", desc: "Code 128, Code 39, Code 93, EAN-13, EAN-8, UPC-A, UPC-E, ITF and ITF-14 as SVG or PNG", featured: true, input: "text", sample: "ALLKIT-2026", opts: [sel("kind", "Type", [["code128", "Code 128"], ["code39", "Code 39"], ["code93", "Code 93"], ["ean13", "EAN-13"], ["ean8", "EAN-8"], ["upca", "UPC-A"], ["upce", "UPC-E"], ["itf", "ITF (Interleaved 2 of 5)"], ["itf14", "ITF-14 (shipping cartons)"]]), sel("bearer", "Bearer bars", [["frame", "Frame"], ["bars", "Above and below"], ["none", "None"]]), nm("h", "Height", 80, 20, 300), nm("scale", "Bar width", 2, 1, 6), tog("text", "Show the text", true), ...barOpts].map((x) => (x.key === "bearer" ? { ...x, when: { key: "kind", is: ["itf14"] } } : x)), run: ({ text, o }) => bar(String(o.kind), text.trim(), o, `${o.kind}.svg`) }),
  u({ slug: "ean-barcode", name: "EAN-13 Barcode", desc: "Retail EAN-13 barcodes with the check digit added", input: "text", sample: "890123456789", opts: [nm("scale", "Bar width", 2, 1, 6), nm("h", "Height", 80, 20, 300), tog("text", "Show the numbers under the bars", true), ...barOpts], run: ({ text, o }) => { const v = text.replace(/[\s-]/g, ""); if (!/^\d+$/.test(v)) return { error: km("Only digits, please.") }; return bar("ean13", v, o, "ean13.svg"); } }),
  u({ slug: "upc-barcode", name: "UPC-A Barcode", desc: "UPC-A barcodes for US retail, check digit included", input: "text", sample: "03600029145", opts: [sel("form", "Form", [["upca", "UPC-A (12 digits)"], ["upce", "UPC-E (short, 8 digits) when the number allows it"]]), nm("scale", "Bar width", 2, 1, 6), nm("h", "Height", 80, 20, 300), tog("text", "Show the numbers under the bars", true), ...barOpts], run: ({ text, o }) => { const v = text.replace(/[\s-]/g, ""); if (!/^\d+$/.test(v)) return { error: km("Only digits, please.") }; return bar(String(o.form || "upca"), v, o, `${o.form || "upca"}.svg`); } }),
  u({ slug: "data-matrix-generator", name: "Data Matrix Generator", desc: "Square Data Matrix (ECC 200) codes for parts, labels and medicine packs, as SVG or PNG", input: "text", sample: "(01)09506000134352(17)261231(10)AB-123", opts: [tog("gs1", "GS1 (fields typed as (AI)value)", true), sel("size", "Size", [["0", "Smallest that fits"], ...DM_SIZES.map((n): [string, string] => [String(n), `${n} × ${n}`])]), nm("scale", "Pixels per module", 8, 2, 40), nm("margin", "Quiet zone (modules; 1 is the minimum)", 2, 0, 20), col("fg", "Colour", "#000000"), col("bg", "Background", "#ffffff"), tog("clear", "Transparent background")], run: ({ text, o }) => { const v = text.trim(); if (!v) return { error: km("Nothing to encode yet.") }; try { return { payload:v, svg: dmSvg(v, { gs1: !!o.gs1, size: num(o.size, 0), scale: num(o.scale, 8), margin: Math.max(0, num(o.margin, 2)), fg: String(o.fg || "#000000"), bg: o.clear ? "none" : String(o.bg || "#ffffff") }), name: "data-matrix.svg" }; } catch (e) { return { error: (e as Error).message }; } } }),
  u({ slug: "random-number", name: "Random Number Generator", desc: "Random numbers in a range, with or without repeats", live: false, opts: [nm("min", "Min", 1), nm("max", "Max", 100), nm("n", "How many", 1, 1, 10000), tog("uniq", "No repeats"), tog("sort", "Sort")], run: ({ o }) => { const [mn, mx] = [num(o.min), num(o.max)].sort((a, b) => a - b); const lo = Math.ceil(mn), hi = Math.floor(mx), n = Math.floor(num(o.n, 1)); if (hi < lo) return { error: km("There's no whole number in that range.") }; if (o.uniq && n > hi - lo + 1) return { error: km("Not enough numbers in that range without repeats.") }; const r = () => lo + (crypto.getRandomValues(new Uint32Array(1))[0] % (hi - lo + 1)); const out: number[] = []; const seen = new Set<number>(); while (out.length < n) { const x = r(); if (o.uniq && seen.has(x)) continue; seen.add(x); out.push(x); } if (o.sort) out.sort((a, b) => a - b); return out.join(n > 20 ? "\n" : ", "); } }),
  u({ slug: "random-color", name: "Random Colour Generator", desc: "Random colours as HEX, RGB and HSL", live: false, opts: [nm("n", "How many", 8, 1, 60), sel("mood", "Mood", [["any", "Any"], ["pastel", "Pastel"], ["vivid", "Vivid"], ["dark", "Dark"]])], run: ({ o }) => { const out: string[] = []; for (let i = 0; i < +o.n; i++) { const h = Math.random() * 360; const [s, l] = o.mood === "pastel" ? [60 + Math.random() * 25, 78 + Math.random() * 10] : o.mood === "vivid" ? [80 + Math.random() * 20, 45 + Math.random() * 10] : o.mood === "dark" ? [40 + Math.random() * 40, 15 + Math.random() * 15] : [Math.random() * 100, 20 + Math.random() * 65]; out.push(hslHex(h, s, l)); } return { swatches: out }; } }),
  u({ slug: "random-name", name: "Random Name Generator", desc: "Random first names, last names or full names from many cultures", live: false, actionLabel: "Generate", opts: [nm("n", "How many", 10, 1, 500), sel("part", "Give", [["full", "Full names"], ["first", "First names only"], ["last", "Last names only"]]), tog("uniq", "No repeats", true), tog("sort", "Sort A to Z"), sel("fmt", "As", [["lines", "One per line"], ["csv", "CSV (first, last)"], ["json", "JSON"]])], run: ({ o }) => {
    const F = "Aarav Ananya Liam Olivia Noah Emma Mateo Sofia Yuki Hana Arjun Priya Lucas Mia Omar Layla Kenji Aisha Leo Zara Ethan Chloe Ravi Meera Diego Lucia Ivan Elena Tariq Nora Kwame Amara Sven Ingrid Mei Wei Kabir Isha Felix Clara Hugo Alma Tomás Inés Jonas Freya Malik Samira Kofi Zainab Haruto Sakura Min-jun Ji-woo Rohan Diya Ali Fatima Mateus Beatriz".split(" "), L = "Singh Sharma Smith Garcia Kim Tanaka Müller Rossi Silva Khan Patel Nguyen Brown Lopez Ivanova Haddad Okafor Chen Wang Mehta Dubois Novak Jensen Costa Mensah Andersen Iyer Reddy Kowalski Moreau Fischer Santos Yilmaz Sato Park Ahmed Bianchi Larsen O'Brien Murphy Hernández Kapoor".split(" ");
    const pick = (arr: string[]) => arr[crypto.getRandomValues(new Uint32Array(1))[0] % arr.length];
    const max = o.part === "first" ? F.length : o.part === "last" ? L.length : F.length * L.length, n = Math.min(+o.n, o.uniq ? max : +o.n), seen = new Set<string>(), out: [string, string][] = [];
    while (out.length < n) { const f = o.part === "last" ? "" : pick(F), l = o.part === "first" ? "" : pick(L), k = `${f} ${l}`; if (o.uniq && seen.has(k)) continue; seen.add(k); out.push([f, l]); }
    if (o.sort) out.sort((a, b) => (a[0] + a[1]).localeCompare(b[0] + b[1]));
    return o.fmt === "csv" ? { text: ["first,last", ...out.map(([f, l]) => `${f},${l}`)].join("\n"), name: "names.csv" } : o.fmt === "json" ? { text: JSON.stringify(out.map(([f, l]) => ({ ...(f ? { first: f } : {}), ...(l ? { last: l } : {}) })), null, 2), lang: "json", name: "names.json" } : out.map(([f, l]) => `${f} ${l}`.trim()).join("\n");
  } }),
  u({ slug: "random-picker", name: "Random Picker and Team Maker", desc: "Pick winners from a list fairly, or shuffle people into teams", input: "text", live: false, actionLabel: "Pick", inputLabel: "Names or items, one per line", sample: "Ada\nLin\nMo\nPriya\nDiego\nYuki", opts: [sel("mode", "Do", [["pick", "Pick winners"], ["teams", "Make teams"], ["order", "Shuffle the whole list"]]), { ...nm("n", "Winners", 1, 1, 1000), when: { key: "mode", is: ["pick"] } }, { ...nm("teams", "Number of teams", 2, 2, 500), when: { key: "mode", is: ["teams"] } }, tog("dedupe", "Count repeated names once", true)], run: ({ text, o }) => {
    let a = text.split(/\r?\n/).map((x) => x.trim()).filter(Boolean); if (o.dedupe) a = [...new Set(a)];
    if (!a.length) return { error: km("Add some names, one per line.") };
    for (let i = a.length - 1; i > 0; i--) { const j = crypto.getRandomValues(new Uint32Array(1))[0] % (i + 1); [a[i], a[j]] = [a[j], a[i]]; }
    if (o.mode === "teams") { const k = Math.min(a.length, Math.max(2, +o.teams)); const t: string[][] = Array.from({ length: k }, () => []); a.forEach((x, i) => t[i % k].push(x)); return { parts: [{ stats: [[km("People"), a.length], [km("Teams"), k], [km("Team size"), k ? `${Math.floor(a.length / k)}${a.length % k ? `–${Math.ceil(a.length / k)}` : ""}` : "—"]] }, t.map((m, i) => `${km("Team {n}", { n: i + 1 })}\n${m.map((x) => `  ${x}`).join("\n")}`).join("\n\n")] }; }
    const n = o.mode === "order" ? a.length : Math.min(a.length, +o.n);
    return { parts: [{ stats: [[km("From"), km("{n|one:# entry|other:# entries}", { n: a.length })], [km("Picked"), n]] }, a.slice(0, n).map((x, i) => `${i + 1}. ${x}`).join("\n")] };
  } }),
  u({ slug: "dice-roller", name: "Dice Roller", desc: "Roll any dice: 2d6, 1d20+3, 4d6", live: false, opts: [tx("expr", km("Dice"), "2d6+1"), nm("times", "Rolls", 1, 1, 100)], run: ({ o }) => { const mt = String(o.expr).replace(/\s/g, "").match(/^(\d*)d(\d+)([-+]\d+)?$/i); if (!mt) return { error: km("Write dice like 2d6 or 1d20+3.") }; const n = +(mt[1] || 1), s = +mt[2], mod = +(mt[3] ?? 0); return { table: { head: [km("Roll"), km("Dice"), km("Total")], rows: Array.from({ length: +o.times }, (_, i) => { const r = Array.from({ length: n }, () => 1 + (crypto.getRandomValues(new Uint32Array(1))[0] % s)); return [i + 1, r.join(" + ") + (mod ? ` ${mod > 0 ? "+" : "−"} ${Math.abs(mod)}` : ""), r.reduce((a, x) => a + x, 0) + mod]; }) } }; } }),
  u({ slug: "coin-flip", name: "Coin Flip", desc: "Flip one coin or thousands, fairly, with streaks and percentages", live: false, actionLabel: "Flip", opts: [nm("n", "Coins", 1, 1, 10000), tx("faces", "Names of the two sides", "Heads, Tails"), tog("seq", "List every flip")], run: ({ o }) => {
    const f = String(o.faces).split(/[,|/]/).map((x) => x.trim()).filter(Boolean); if (f.length !== 2) return { error: km("Give exactly two side names, separated by a comma.") };
    const bits = crypto.getRandomValues(new Uint8Array(+o.n)), r = Array.from(bits, (b) => f[b & 1]), h = r.filter((x) => x === f[0]).length;
    let best = 1, run = 1; for (let i = 1; i < r.length; i++) { run = r[i] === r[i - 1] ? run + 1 : 1; best = Math.max(best, run); }
    return { parts: [{ stats: r.length === 1 ? [[km("Result"), r[0]]] : [[f[0], `${fmt(h)} (${fmt((h / r.length) * 100, 1)}%)`], [f[1], `${fmt(r.length - h)} (${fmt(((r.length - h) / r.length) * 100, 1)}%)`], [km("Longest streak"), best]] }, ...(o.seq && r.length > 1 ? [r.join(", ")] : [])] };
  } }),
  u({ slug: "px-to-rem", name: "PX to REM Converter", desc: "Pixels to rem and em, and back", opts: [nm("px", "Pixels", 24), nm("base", "Root font size", 16)], run: ({ o }) => ({ parts: [{ stats: [["rem", `${fmt(num(o.px) / num(o.base), 4)}rem`], [km("px from 1.5rem"), `${num(o.base) * 1.5}px`]] }, { table: { head: ["px", "rem"], rows: [10, 12, 14, 16, 18, 20, 24, 28, 32, 40, 48, 64].map((p) => [`${p}px`, `${fmt(p / num(o.base), 4)}rem`]) } }] }) }),
  u({ slug: "viewport-calculator", name: "Viewport Unit Calculator", desc: "vw and vh to pixels for any screen", opts: [nm("v", "Value", 50), sel("unit", "Unit", ["vw", "vh", "vmin", "vmax"]), nm("w", "Screen width", 1440), nm("h", "Screen height", 900)], run: ({ o }) => { const base = { vw: num(o.w), vh: num(o.h), vmin: Math.min(num(o.w), num(o.h)), vmax: Math.max(num(o.w), num(o.h)) }[String(o.unit) as "vw"]; return { stats: [[km("Pixels"), `${fmt((num(o.v) * base) / 100, 2)}px`]] }; } }),
  u({ slug: "dpi-calculator", name: "DPI / PPI Calculator", desc: "Pixel density of a screen, or print size at a DPI", opts: [nm("w", "Width (px)", 3840), nm("h", "Height (px)", 2160), nm("d", "Diagonal (inches)", 27, 0.1), nm("dpi", "Print DPI", 300, 1)], run: ({ o }) => { const ppi = Math.hypot(num(o.w), num(o.h)) / num(o.d); return { stats: [[km("Screen PPI"), fmt(ppi, 1)], [km("Dot pitch"), `${fmt(25.4 / ppi, 4)} mm`], [km("Print size at {dpi} DPI", { dpi: String(o.dpi) }), `${fmt(num(o.w) / num(o.dpi), 2)} × ${fmt(num(o.h) / num(o.dpi), 2)} in (${fmt((num(o.w) / num(o.dpi)) * 2.54, 1)} × ${fmt((num(o.h) / num(o.dpi)) * 2.54, 1)} cm)`], [km("Megapixels"), fmt((num(o.w) * num(o.h)) / 1e6, 2)]] }; } }),
  u({ slug: "resolution-calculator", name: "Resolution and Aspect Ratio Calculator", desc: "Keep the aspect ratio when resizing", opts: [nm("w", "Width", 1920), nm("h", "Height", 1080), nm("nw", "New width", 1280)], run: ({ o }) => { const g = gcd(num(o.w), num(o.h)) || 1; return { stats: [[km("Aspect ratio"), `${num(o.w) / g}:${num(o.h) / g}`], [km("New height"), fmt((num(o.nw) * num(o.h)) / num(o.w), 2)], [km("Megapixels"), fmt((num(o.w) * num(o.h)) / 1e6, 2)]] }; } }),
  u({ slug: "grid-calculator", name: "Grid Calculator", desc: "Column width from container, columns and gutters", opts: [nm("w", "Container width", 1200), nm("cols", "Columns", 12, 1, 48), nm("gut", "Gutter", 24), nm("margin", "Outer margin", 0)], run: ({ o }) => { const inner = num(o.w) - 2 * num(o.margin); const c = (inner - num(o.gut) * (num(o.cols) - 1)) / num(o.cols); return { parts: [{ stats: [[km("Column width"), `${fmt(c, 3)}px`], [km("Column %"), `${fmt((c / num(o.w)) * 100, 4)}%`]] }, { table: { head: [km("Span"), km("Width")], rows: Array.from({ length: num(o.cols) }, (_, i) => [i + 1, `${fmt(c * (i + 1) + num(o.gut) * i, 2)}px`]) } }] }; } }),
  u({ slug: "golden-ratio", name: "Golden Ratio Calculator", desc: "Split a length by φ ≈ 1.618, find the missing part, or build a golden type scale", opts: [nm("v", "Length", 960), sel("is", "That length is", [["whole", "The whole (split it)"], ["long", "The longer part"], ["short", "The shorter part"]]), nm("dp", "Decimals", 2, 0, 10), tog("scale", "Also show a φ scale (5 steps each way)")], run: ({ o }) => {
    const p = (1 + Math.sqrt(5)) / 2, v = num(o.v), d = +o.dp;
    const [whole, long, short] = o.is === "long" ? [v * p, v, v / p] : o.is === "short" ? [v * p * p, v * p, v] : [v, v / p, v - v / p];
    return { parts: [{ stats: [[km("Whole"), fmt(whole, d)], [km("Longer part"), fmt(long, d)], [km("Shorter part"), fmt(short, d)], [km("Longer as a share of the whole"), "61.8%"]] }, ...(o.scale ? [{ table: { head: [km("Step"), km("Size")], rows: Array.from({ length: 11 }, (_, i) => i - 5).reverse().map((k) => [k > 0 ? `+${k}` : String(k), fmt(v * p ** k, d)]) } }] : [])] };
  } }),
  u({ slug: "bmi-calculator", name: "BMI Calculator", desc: "Body mass index with the healthy weight range", opts: [sel("sys", "Units", [["metric", "Metric"], ["us", "US"]]), nm("h", "Height (cm or inches)", 172), nm("w", "Weight (kg or lb)", 68)], run: ({ o }) => { const hm = o.sys === "us" ? num(o.h) * 0.0254 : num(o.h) / 100, kg = o.sys === "us" ? num(o.w) * 0.45359237 : num(o.w); const b = kg / hm ** 2; const cat = b < 18.5 ? km("Underweight") : b < 25 ? km("Healthy") : b < 30 ? km("Overweight") : km("Obese"); const k = o.sys === "us" ? 2.20462 : 1; return { stats: [["BMI", fmt(b, 1)], [km("Category"), cat], [km("Healthy range"), `${fmt(18.5 * hm * hm * k, 1)}–${fmt(24.9 * hm * hm * k, 1)} ${o.sys === "us" ? "lb" : "kg"}`]], note: km("BMI is a rough screen, not a diagnosis.") }; } }),
  u({ slug: "calorie-calculator", name: "Calorie Calculator", desc: "Daily calories to maintain, lose or gain weight (Mifflin–St Jeor)", opts: [sel("sex", "Sex", [["m", "Male"], ["f", "Female"]]), nm("age", "Age", 30, 10, 100), nm("h", "Height (cm)", 172), nm("w", "Weight (kg)", 68), sel("act", "Activity", [["1.2", "Sedentary"], ["1.375", "Light (1–3 days/week)"], ["1.55", "Moderate (3–5 days)"], ["1.725", "Active (6–7 days)"], ["1.9", "Very active"]])], run: ({ o }) => { const bmr = 10 * num(o.w) + 6.25 * num(o.h) - 5 * num(o.age) + (o.sex === "m" ? 5 : -161); const t = bmr * +o.act; return { stats: [[km("Maintain"), `${fmt(t, 0)} kcal`], [km("Lose 0.5 kg/week"), `${fmt(t - 550, 0)} kcal`], [km("Gain 0.5 kg/week"), `${fmt(t + 550, 0)} kcal`], ["BMR", `${fmt(bmr, 0)} kcal`]] }; } }),
  u({ slug: "water-intake-calculator", name: "Water Intake Calculator", desc: "Roughly how much water to drink a day", opts: [nm("w", "Weight (kg)", 68), nm("ex", "Exercise (minutes a day)", 30), tog("hot", "Hot climate")], run: ({ o }) => { const l = num(o.w) * 0.033 + (num(o.ex) / 30) * 0.35 + (o.hot ? 0.5 : 0); return { stats: [[km("Per day"), `${fmt(l, 1)} L`], [km("Glasses (250 ml)"), fmt(l / 0.25, 0)]] }; } }),
  u({ slug: "pace-calculator", name: "Pace Calculator", desc: "Running, walking or cycling: find the pace, the time or the distance from the other two", opts: [sel("find", "Work out", [["pace", "Pace (from distance and time)"], ["time", "Time (from distance and pace)"], ["dist", "Distance (from time and pace)"]]), sel("unit", "Distance in", [["km", "Kilometres"], ["mi", "Miles"]]), own(sel("d", "Distance", [["5k", "5 (5K)"], ["10k", "10 (10K)"], ["21.0975", "Half marathon"], ["42.195", "Marathon"]]), { kind: "number", min: 0.01, max: 100000, step: 0.01, default: "10" }), tx("t", "Time (h:mm:ss or mm:ss)", "0:52:30"), tx("p", "Pace per unit (mm:ss)", "5:15")], run: ({ o }) => {
    const secs = (v: unknown) => { const g = String(v).trim().split(":"); if (!g.every((x) => /^\d*\.?\d+$/.test(x)) || g.length > 3) return NaN; const n = g.map(Number); return n.length === 3 ? n[0] * 3600 + n[1] * 60 + n[2] : n.length === 2 ? n[0] * 60 + n[1] : n[0] * 60; };
    const mi = o.unit === "mi", toKm = mi ? 1.609344 : 1, U = mi ? "mi" : "km";
    // Preserve the existing half/full presets and saved numeric distances.
    // New short-race IDs distinguish a real 5K or 10K from a custom 5 or 10 miles.
    const race = o.d === "5k" ? 5 : o.d === "10k" ? 10 : o.d === "21.0975" || o.d === "42.195" ? num(o.d) : undefined;
    let d = race === undefined ? num(o.d) : race / toKm, t = secs(o.t), p = secs(o.p);
    if (o.find === "pace") { if (!(t > 0)) return { error: km("Write the time like 0:52:30 or 25:00.") }; if (!(d > 0)) return { error: km("The distance has to be more than 0.") }; p = t / d; }
    else if (o.find === "time") { if (!(p > 0)) return { error: km("Write the pace like 5:15.") }; if (!(d > 0)) return { error: km("The distance has to be more than 0.") }; t = p * d; }
    else { if (!(t > 0) || !(p > 0)) return { error: km("Write the time like 0:52:30 and the pace like 5:15.") }; d = t / p; }
    const clock = (x: number) => { const r = Math.round(x), h = Math.floor(r / 3600); return `${h ? `${h}:` : ""}${String(Math.floor((r % 3600) / 60)).padStart(h ? 2 : 1, "0")}:${String(r % 60).padStart(2, "0")}`; };
    const pkm = p / toKm, other = mi ? pkm : p * 1.609344;
    return { parts: [{ stats: [[km("Pace"), `${clock(p)} /${U}`], [mi ? km("Pace per km") : km("Pace per mile"), `${clock(other)} /${mi ? "km" : "mi"}`], [km("Time"), clock(t)], [km("Distance"), `${fmt(d, 2)} ${U}`], [km("Speed"), `${fmt((d / t) * 3600, 2)} ${mi ? "mph" : "km/h"}`]] }, { table: { head: [km("Race"), km("Finish time at this pace")], rows: [["5K", 5], ["10K", 10], [km("Half marathon"), 21.0975], [km("Marathon"), 42.195]].map(([n, km]) => [String(n), clock(pkm * +km)]) } }] };
  } }),
  u({ slug: "fuel-cost-calculator", name: "Fuel Cost Calculator", desc: "Trip fuel cost from distance, mileage and price", opts: [nm("d", "Distance (km)", 350), nm("eff", "Mileage (km per litre)", 15, 0.1), nm("price", "Fuel price per litre", 105), nm("people", "Split between", 1, 1, 50), cur], run: ({ o }) => { const l = num(o.d) / num(o.eff), c = l * num(o.price); return { stats: [[km("Fuel needed"), `${fmt(l, 2)} L`], [km("Cost"), m(c, o.cur)], [km("Per person"), m(c / num(o.people), o.cur)], [km("Per km"), m(c / num(o.d), o.cur)]] }; } }),
  u({ slug: "electricity-cost-calculator", name: "Electricity Cost Calculator", desc: "Running cost of an appliance by watts and hours", opts: [nm("w", "Power (watts)", 1500), nm("h", "Hours per day", 4, 0, 24, 0.5), nm("rate", "Price per kWh", 8), cur], run: ({ o }) => { const kwh = (num(o.w) / 1000) * num(o.h); return { stats: [[km("Per day"), m(kwh * num(o.rate), o.cur)], [km("Per month"), m(kwh * 30 * num(o.rate), o.cur)], [km("Per year"), m(kwh * 365 * num(o.rate), o.cur)], [km("Energy per day"), `${fmt(kwh, 2)} kWh`]] }; } }),
  u({ slug: "percentage-of-total", name: "Percent of Total", desc: "Each value's share of the total, sorted, with a running total and a chart", input: "text", sample: "Rent 18000\nFood 9000\nTravel 4000\nFun 3000", opts: [sel("sort", "Order", [["none", "As typed"], ["desc", "Largest first"], ["asc", "Smallest first"]]), nm("dp", "Decimals", 1, 0, 6), tog("run", "Show a running total"), sel("chart", "Chart", [["none", "None"], ["pie", "Pie"], ["donut", "Donut"], ["bar", "Bars"]])], run: ({ text, o }) => {
    let rows = text.split(/\r?\n/).map((l) => l.trim().match(/^(.*?)\s*(-?[\d.,]+)$/)).filter(Boolean).map((x) => [x![1].replace(/[:=\s-]+$/, "") || "—", parseFloat(x![2].replace(/,/g, ""))] as [string, number]).filter(([, v]) => Number.isFinite(v));
    if (!rows.length) return { error: km("One item per line with its value, e.g. Rent 18000.") };
    if (o.sort !== "none") rows = [...rows].sort((a, b) => (o.sort === "desc" ? b[1] - a[1] : a[1] - b[1]));
    const t = rows.reduce((a, r) => a + r[1], 0), d = +o.dp; if (!t) return { error: km("The values add up to 0, so there are no shares.") };
    let acc = 0;
    const table: Out = { table: { head: [km("Item"), km("Value"), km("Share"), ...(o.run ? [km("Running total"), km("Running share")] : [])], rows: [...rows.map(([n, v]) => { acc += v; return [n, fmt(v), pct((v / t) * 100, d), ...(o.run ? [fmt(acc), pct((acc / t) * 100, d)] : [])]; }), [km("Total"), fmt(t), "100%", ...(o.run ? ["", ""] : [])]] } };
    return o.chart === "none" ? table : { parts: [table, { svg: chart(String(o.chart), rows.map((r) => r[0]), [{ name: "Share", values: rows.map((r) => r[1]) }]), name: "shares.svg" }] };
  } }),
];

export function hslHex(h: number, s: number, l: number) {
  s /= 100; l /= 100;
  const k = (n: number) => (n + h / 30) % 12, a = s * Math.min(l, 1 - l);
  const f = (n: number) => Math.round(255 * (l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)))));
  return `#${[f(0), f(8), f(4)].map((x) => x.toString(16).padStart(2, "0")).join("")}`;
}
export { qr, qrOpts };
export type { Out };

// Each measure's own page ("Length Converter"): the Unit Converter set to it.
const uc = UTILITY_TOOLS.find((x) => x.slug === "unit-converter")!;
const unitPage = (slug: string, name: string, units: Units, kind: string, f: string, t: string, v: number, desc?: string) =>
  pairOf(uc, slug, name, desc ?? `Convert between ${Object.values(units).slice(0, 4).map((x) => x[0].toLowerCase()).join(", ")} and more`, { kind, [`f_${kind}`]: f, [`t_${kind}`]: t, v }, `${name.toLowerCase()} units convert`);
UTILITY_TOOLS.push(
  unitPage("length-converter", "Length Converter", LENGTH, "length", "cm", "in", 100),
  unitPage("weight-converter", "Weight Converter", WEIGHT, "weight", "kg", "lb", 70),
  unitPage("speed-converter", "Speed Converter", SPEED, "speed", "km/h", "mph", 100),
  unitPage("area-converter", "Area Converter", AREA, "area", "m2", "ft2", 100),
  unitPage("volume-converter", "Volume Converter", VOLUME, "volume", "l", "gal", 1),
  unitPage("bytes-converter", "Data Size Converter", DATA, "data", "GB", "GiB", 1, "Bytes, KB, MB, GB, TB and their 1024-based cousins"),
  unitPage("time-converter", "Time Unit Converter", TIME, "time", "h", "min", 1),
  unitPage("pressure-converter", "Pressure Converter", PRESSURE, "pressure", "psi", "bar", 32),
  unitPage("energy-converter", "Energy Converter", ENERGY, "energy", "kcal", "kj", 500),
  unitPage("power-converter", "Power Converter", POWER, "power", "hp", "kw", 100),
  unitPage("fuel-economy-converter", "Fuel Economy Converter", FUEL, "fuel", "mpg", "kml", 30),
  unitPage("angle-converter", "Angle Converter", ANGLE, "angle", "deg", "rad", 90),
  pairOf(uc, "temperature-converter", "Temperature Converter", "Celsius, Fahrenheit, Kelvin and Rankine", { kind: "temp", f_temp: "c", t_temp: "f", v: 37 }, "temperature converter units convert"),
);

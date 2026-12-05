// 1D barcodes as SVG: Code 128 (auto B/C), EAN-13, EAN-8, UPC-A, UPC-E,
// Code 39, Code 93, ITF and ITF-14.
import { km } from "../msg";

const C128 = ["212222", "222122", "222221", "121223", "121322", "131222", "122213", "122312", "132212", "221213", "221312", "231212", "112232", "122132", "122231", "113222", "123122", "123221", "223211", "221132", "221231", "213212", "223112", "312131", "311222", "321122", "321221", "312212", "322112", "322211", "212123", "212321", "232121", "111323", "131123", "131321", "112313", "132113", "132311", "211313", "231113", "231311", "112133", "112331", "132131", "113123", "113321", "133121", "313121", "211331", "231131", "213113", "213311", "213131", "311123", "311321", "331121", "312113", "312311", "332111", "314111", "221411", "431111", "111224", "111422", "121124", "121421", "141122", "141221", "112214", "112412", "122114", "122411", "142112", "142211", "241211", "221114", "413111", "241112", "134111", "111242", "121142", "121241", "114212", "124112", "124211", "411212", "421112", "421211", "212141", "214121", "412121", "111143", "111341", "131141", "114113", "114311", "411113", "411311", "113141", "114131", "311141", "411131", "211412", "211214", "211232", "2331112"];

function code128(text: string): string {
  // Code C for runs of 4+ digits, otherwise B.
  const codes: number[] = [];
  let set: "B" | "C" = /^\d{4,}/.test(text) ? "C" : "B";
  codes.push(set === "C" ? 105 : 104);
  let i = 0;
  while (i < text.length) {
    const digits = text.slice(i).match(/^\d+/)?.[0] ?? "";
    if (set === "B" && digits.length >= 4) { codes.push(99); set = "C"; }
    if (set === "C") {
      if (digits.length >= 2) { codes.push(+text.slice(i, i + 2)); i += 2; continue; }
      codes.push(100); set = "B";
    }
    const c = text.charCodeAt(i);
    if (c < 32 || c > 126) throw new Error(km("Code 128 here supports printable ASCII only."));
    codes.push(c - 32);
    i++;
  }
  codes.push(codes.reduce((a, c, k) => a + c * (k || 1), 0) % 103);
  codes.push(106);
  return codes.map((c) => C128[c]).join("");
}

const L_ = ["0001101", "0011001", "0010011", "0111101", "0100011", "0110001", "0101111", "0111011", "0110111", "0001011"];
const G_ = L_.map((p) => [...p].map((b) => (b === "0" ? "1" : "0")).reverse().join(""));
const R_ = L_.map((p) => [...p].map((b) => (b === "0" ? "1" : "0")).join(""));
const PARITY = ["LLLLLL", "LLGLGG", "LLGGLG", "LLGGGL", "LGLLGG", "LGGLLG", "LGGGLL", "LGLGLG", "LGLGGL", "LGGLGL"];
export const eanCheck = (d: string) => { const s = [...d].reverse().reduce((a, c, i) => a + +c * (i % 2 ? 1 : 3), 0); return String((10 - (s % 10)) % 10); };

function ean13(d: string) {
  if (!/^\d{12,13}$/.test(d)) throw new Error(km("EAN-13 needs 12 digits (the 13th is the check digit)."));
  const full = d.length === 12 ? d + eanCheck(d) : d;
  if (eanCheck(full.slice(0, 12)) !== full[12]) throw new Error(km("Wrong check digit: should be {digit}.", { digit: eanCheck(full.slice(0, 12)) }));
  const par = PARITY[+full[0]];
  return { bits: "101" + [...full.slice(1, 7)].map((c, i) => (par[i] === "L" ? L_ : G_)[+c]).join("") + "01010" + [...full.slice(7)].map((c) => R_[+c]).join("") + "101", label: full };
}
function ean8(d: string) {
  if (!/^\d{7,8}$/.test(d)) throw new Error(km("EAN-8 needs 7 digits."));
  const full = d.length === 7 ? d + eanCheck(d) : d;
  return { bits: "101" + [...full.slice(0, 4)].map((c) => L_[+c]).join("") + "01010" + [...full.slice(4)].map((c) => R_[+c]).join("") + "101", label: full };
}
function upca(d: string) {
  if (!/^\d{11,12}$/.test(d)) throw new Error(km("UPC-A needs 11 digits (the 12th is the check digit)."));
  const r = ean13("0" + d.slice(0, 11) + (d.length === 12 ? d[11] : ""));
  return { bits: r.bits, label: r.label.slice(1) };
}
// UPC-E: number system 0 or 1, six digits and the check digit of the UPC-A it
// stands for. Takes 6–8 digits, or an 11–12 digit UPC-A that can be zero-suppressed.
const UPCE_PARITY = ["EEEOOO", "EEOEOO", "EEOOEO", "EEOOOE", "EOEEOO", "EOOEEO", "EOOOEE", "EOEOEO", "EOEOOE", "EOOEOE"];
export function upceToUpca(e: string) {
  const [ns, d] = [e[0], e.slice(1, 7)];
  const last = +d[5];
  const body = last <= 2 ? d.slice(0, 2) + d[5] + "0000" + d.slice(2, 5) : last === 3 ? d.slice(0, 3) + "00000" + d.slice(3, 5) : last === 4 ? d.slice(0, 4) + "00000" + d[4] : d.slice(0, 5) + "0000" + d[5];
  return ns + body;
}
function upcaToUpce(a: string) {
  // a: 11 digits (number system + 10). Returns the 7 digits (ns + 6) or null.
  const ns = a[0], m = a.slice(1, 6), p = a.slice(6, 11);
  if (ns !== "0" && ns !== "1") return null;
  if (/^\d\d[012]00$/.test(m) && /^00\d\d\d$/.test(p)) return ns + m.slice(0, 2) + p.slice(2) + m[2];
  if (/^\d\d[3-9]00$/.test(m) && /^000\d\d$/.test(p)) return ns + m.slice(0, 3) + p.slice(3) + "3";
  if (/^\d\d\d\d0$/.test(m) && /^0000\d$/.test(p)) return ns + m.slice(0, 4) + p[4] + "4";
  if (/^\d{4}[1-9]$/.test(m) && /^0000[5-9]$/.test(p)) return ns + m + p[4];
  return null;
}
function upce(input: string) {
  let e: string;
  if (/^\d{11,12}$/.test(input)) {
    const c = upcaToUpce(input.slice(0, 11));
    if (!c) throw new Error(km("That UPC-A number can't be zero-suppressed into UPC-E."));
    if (input.length === 12 && eanCheck(input.slice(0, 11)) !== input[11]) throw new Error(km("Wrong check digit: should be {digit}.", { digit: eanCheck(input.slice(0, 11)) }));
    e = c;
  } else if (/^\d{6,8}$/.test(input)) e = input.length === 6 ? "0" + input : input.slice(0, 7);
  else throw new Error(km("UPC-E needs 6 digits (or 7 with the number system, 8 with the check digit), or a UPC-A that can be shortened."));
  if (e[0] !== "0" && e[0] !== "1") throw new Error(km("UPC-E's number system is 0 or 1."));
  const check = eanCheck(upceToUpca(e));
  if (input.length === 8 && input[7] !== check) throw new Error(km("Wrong check digit: should be {digit}.", { digit: check }));
  const par = UPCE_PARITY[+check];
  const bits = "101" + [...e.slice(1)].map((c, i) => ((par[i] === "E") !== (e[0] === "1") ? G_ : L_)[+c]).join("") + "010101";
  return { bits, label: e + check };
}

// Code 93: 47 symbols of 9 modules, two check characters (C, K), full ASCII
// lower case through the (+) shift.
const C93 = "100010100 101001000 101000100 101000010 100101000 100100100 100100010 101010000 100010010 100001010 110101000 110100100 110100010 110010100 110010010 110001010 101101000 101100100 101100010 100110100 100011010 101011000 101001100 101000110 100101100 100010110 110110100 110110010 110101100 110100110 110010110 110011010 101101100 101100110 100110110 100111010 100101110 111010100 111010010 111001010 101101110 101110110 110101110 100100110 111011010 111010110 100110010".split(" ");
const C93_CHARS = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ-. $/+%";
function code93(t: string) {
  const vals: number[] = [];
  for (const ch of t) {
    const i = C93_CHARS.indexOf(ch);
    if (i >= 0) vals.push(i);
    else if (ch >= "a" && ch <= "z") vals.push(46, C93_CHARS.indexOf(ch.toUpperCase()));
    else throw new Error(km("Code 93 here takes letters, digits, space and - . $ / + %; not \"{ch}\".", { ch }));
  }
  const check = (v: number[], max: number) => v.reduceRight((a, x, i) => a + x * (((v.length - 1 - i) % max) + 1), 0) % 47;
  vals.push(check(vals, 20));
  vals.push(check(vals, 15));
  return "101011110" + vals.map((v) => C93[v]).join("") + "101011110" + "1";
}

const C39: Record<string, string> = { "0": "nnnwwnwnn", "1": "wnnwnnnnw", "2": "nnwwnnnnw", "3": "wnwwnnnnn", "4": "nnnwwnnnw", "5": "wnnwwnnnn", "6": "nnwwwnnnn", "7": "nnnwnnwnw", "8": "wnnwnnwnn", "9": "nnwwnnwnn", A: "wnnnnwnnw", B: "nnwnnwnnw", C: "wnwnnwnnn", D: "nnnnwwnnw", E: "wnnnwwnnn", F: "nnwnwwnnn", G: "nnnnnwwnw", H: "wnnnnwwnn", I: "nnwnnwwnn", J: "nnnnwwwnn", K: "wnnnnnnww", L: "nnwnnnnww", M: "wnwnnnnwn", N: "nnnnwnnww", O: "wnnnwnnwn", P: "nnwnwnnwn", Q: "nnnnnnwww", R: "wnnnnnwwn", S: "nnwnnnwwn", T: "nnnnwnwwn", U: "wwnnnnnnw", V: "nwwnnnnnw", W: "wwwnnnnnn", X: "nwnnwnnnw", Y: "wwnnwnnnn", Z: "nwwnwnnnn", "-": "nwnnnnwnw", ".": "wwnnnnwnn", " ": "nwwnnnwnn", $: "nwnwnwnnn", "/": "nwnwnnnwn", "+": "nwnnnwnwn", "%": "nnnwnwnwn", "*": "nwnnwnwnn" };
function code39(t: string) {
  const s = `*${t.toUpperCase()}*`;
  let bits = "";
  for (const ch of s) {
    const p = C39[ch];
    if (!p) throw new Error(km("Code 39 can't encode \"{ch}\".", { ch }));
    [...p].forEach((w, i) => { bits += (i % 2 ? "0" : "1").repeat(w === "w" ? 3 : 1); });
    bits += "0";
  }
  return bits;
}
function itf(d: string) {
  if (!/^\d+$/.test(d)) throw new Error(km("ITF encodes digits only."));
  const s = d.length % 2 ? "0" + d : d;
  const P = ["nnwwn", "wnnnw", "nwnnw", "wwnnn", "nnwnw", "wnwnn", "nwwnn", "nnnww", "wnnwn", "nwnwn"];
  let bits = "1010";
  for (let i = 0; i < s.length; i += 2) for (let k = 0; k < 5; k++) bits += "1".repeat(P[+s[i]][k] === "w" ? 3 : 1) + "0".repeat(P[+s[i + 1]][k] === "w" ? 3 : 1);
  return bits + "11101";
}

function itf14(d: string) {
  if (!/^\d{13,14}$/.test(d)) throw new Error(km("ITF-14 needs 13 digits (the 14th is the check digit)."));
  const full = d.length === 13 ? d + eanCheck(d) : d;
  if (eanCheck(full.slice(0, 13)) !== full[13]) throw new Error(km("Wrong check digit: should be {digit}.", { digit: eanCheck(full.slice(0, 13)) }));
  return { bits: itf(full), label: full };
}

// `bg` "none": no background. `bearer`: ITF-14's frame (or bars above and below).
export function barcodeSvg(kind: string, value: string, o: { height?: number; scale?: number; text?: boolean; fg?: string; bg?: string; bearer?: "none" | "bars" | "frame" } = {}) {
  let bits: string, label = value;
  if (kind === "ean13") ({ bits, label } = ean13(value));
  else if (kind === "upce") ({ bits, label } = upce(value));
  else if (kind === "itf14") ({ bits, label } = itf14(value));
  else if (kind === "code93") bits = code93(value);
  else if (kind === "ean8") ({ bits, label } = ean8(value));
  else if (kind === "upca") ({ bits, label } = upca(value));
  else if (kind === "code39") bits = code39(value);
  else if (kind === "itf") bits = itf(value);
  else bits = code128(value).split("").map((w, i) => (i % 2 ? "0" : "1").repeat(+w)).join("");
  // Quiet zones in modules: EAN-13 needs 11 left and 7 right, EAN-8 7 each,
  // UPC-A 9 each (GS1); 10 suits Code 128, Code 39 and ITF.
  // UPC-A 9 each (GS1), UPC-E 9 and 7, ITF-14 10 (inside its bearer frame);
  // 10 suits Code 128, Code 39, Code 93 and ITF.
  const [ql, qr] = kind === "ean13" ? [11, 7] : kind === "ean8" ? [7, 7] : kind === "upca" ? [9, 9] : kind === "upce" ? [9, 7] : [10, 10];
  const bearer = kind === "itf14" ? o.bearer ?? "frame" : "none";
  const s = o.scale ?? 2, h = o.height ?? 80, q = ql * s, txt = o.text !== false ? 22 : 0;
  // ITF-14's bearer bars are 2 to 5 times a narrow bar thick; 4 here.
  const bw = bearer === "none" ? 0 : 4 * s, top = 10 + bw;
  const w = bits.length * s + q + qr * s + (bearer === "frame" ? 2 * bw : 0), x0 = bearer === "frame" ? bw + q : q;
  let rects = "";
  for (let i = 0; i < bits.length; ) {
    if (bits[i] === "1") { let j = i; while (bits[j] === "1") j++; rects += `<rect x="${x0 + i * s}" y="${top}" width="${(j - i) * s}" height="${h}"/>`; i = j; } else i++;
  }
  if (bearer !== "none") {
    rects += `<rect x="0" y="10" width="${w}" height="${bw}"/><rect x="0" y="${top + h}" width="${w}" height="${bw}"/>`;
    if (bearer === "frame") rects += `<rect x="0" y="10" width="${bw}" height="${h + 2 * bw}"/><rect x="${w - bw}" y="10" width="${bw}" height="${h + 2 * bw}"/>`;
  }
  const H = top + h + bw + 10 + txt;
  const esc = label.replace(/&/g, "&amp;").replace(/</g, "&lt;");
  const bg = o.bg === "none" ? "" : `<rect width="100%" height="100%" fill="${o.bg ?? "#fff"}"/>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${H}" viewBox="0 0 ${w} ${H}">${bg}<g fill="${o.fg ?? "#000"}">${rects}</g>${txt ? `<text x="${w / 2}" y="${top + h + bw + 20}" font-family="ui-monospace,monospace" font-size="${14 + s * 2}" text-anchor="middle" fill="${o.fg ?? "#000"}">${esc}</text>` : ""}</svg>`;
}

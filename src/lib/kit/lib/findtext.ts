"use client";

// Finds emails, phone numbers, card and ID numbers (and any words asked for) in a picture,
// by reading it on this device with the same Tesseract engine as the PDF OCR tool.
// Returns boxes in the picture's own pixels, padded a little so nothing peeks out.
import { engine, readPage } from "@/lib/pdf/ocr";
import { grayOf } from "@/lib/pdf/ocrprep";

export type FindKind = "email" | "phone" | "card" | "ids" | "ip" | "url" | "all";
export const FIND_KINDS: [FindKind, string][] = [
  ["email", "Emails"], ["phone", "Phone numbers"], ["card", "Card numbers"], ["ids", "ID numbers (PAN, Aadhaar, SSN, IBAN)"],
  ["ip", "IP addresses"], ["url", "Web addresses"], ["all", "All text"],
];
export type Found = { x: number; y: number; w: number; h: number; what: string };

const luhn = (s0: string) => { let sum = 0; [...s0.replace(/\D/g, "")].reverse().forEach((c, i) => { let x = +c; if (i % 2) { x *= 2; if (x > 9) x -= 9; } sum += x; }); return sum % 10 === 0; };
// The same rules as the Text Redactor.
const RULES: [FindKind, string, RegExp, ((m: string) => boolean)?][] = [
  ["email", "email", /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g],
  ["url", "web address", /\b(?:https?:\/\/|www\.)\S+/gi],
  ["card", "card number", /\b(?:\d[ -]?){13,19}\b/g, (m) => luhn(m)],
  ["ids", "ID number", /\b[A-Z]{5}\d{4}[A-Z]\b|\b[2-9]\d{3}\s?\d{4}\s?\d{4}\b|\b\d{3}-\d{2}-\d{4}\b|\b[A-Z]{2}\d{2}(?:\s?[A-Z0-9]{4}){2,7}(?:\s?[A-Z0-9]{1,4})?\b/g],
  ["ip", "IP address", /\b(?:\d{1,3}\.){3}\d{1,3}\b/g],
  // A bare run of digits is a phone number only at 10–12 digits; dates and amounts stay.
  ["phone", "phone number", /(?<![\d.])(?:\+\d{1,3}[\s.-]?)?(?:\(\d{1,4}\)[\s.-]?)?\d{2,5}[\s.-]?\d{3,4}[\s.-]?\d{3,4}\b/g, (m) => !(/^\d+$/.test(m) && (m.length < 10 || m.length > 12))],
];

export async function findText(bmp: ImageBitmap, kinds: Set<FindKind>, list: string[], signal?: AbortSignal): Promise<{ found: Found[]; words: number }> {
  // Small screenshots read better enlarged (Tesseract likes letters 20–30 px tall); huge ones are capped.
  const px = bmp.width * bmp.height, k = px < 4e6 ? 2 : Math.min(1, Math.sqrt(25e6 / px));
  const c = new OffscreenCanvas(Math.max(1, Math.round(bmp.width * k)), Math.max(1, Math.round(bmp.height * k))), g = c.getContext("2d")!;
  g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height); g.drawImage(bmp, 0, 0, c.width, c.height);
  const gray = grayOf(g.getImageData(0, 0, c.width, c.height));
  const eng = await engine.create("eng", 1, signal);
  try {
    const { words } = await readPage(eng.recognise, gray);
    // Each word's box: from its top to a little under its baseline (descenders), padded.
    const box = (w: (typeof words)[number]) => {
      const xs = w.corners.map((p) => p[0]), ys = w.corners.map((p) => p[1]), x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys), h = Math.max(1, y1 - y0), pad = h * 0.15;
      return { x0: x0 - pad, y0: y0 - pad, x1: x1 + pad, y1: y1 + h * 0.3 + pad };
    };
    const lines = new Map<number, typeof words>();
    for (const w of words) lines.set(w.line, [...(lines.get(w.line) ?? []), w]);
    const found: Found[] = [];
    const add = (ws: typeof words, what: string) => {
      const bs = ws.map(box), x0 = Math.min(...bs.map((b) => b.x0)), y0 = Math.min(...bs.map((b) => b.y0)), x1 = Math.max(...bs.map((b) => b.x1)), y1 = Math.max(...bs.map((b) => b.y1));
      const r = { x: Math.max(0, x0 / k), y: Math.max(0, y0 / k), w: 0, h: 0, what };
      r.w = Math.min(bmp.width, x1 / k) - r.x; r.h = Math.min(bmp.height, y1 / k) - r.y;
      // Already covered by an earlier box (two rules matching the same number): skip.
      if (!found.some((f) => f.x <= r.x + 1 && f.y <= r.y + 1 && f.x + f.w >= r.x + r.w - 1 && f.y + f.h >= r.y + r.h - 1)) found.push(r);
    };
    const wanted = list.map((s) => s.trim().toLowerCase()).filter(Boolean);
    for (const ws of lines.values()) {
      if (kinds.has("all")) { add(ws, "text"); continue; }
      // The line as text, and where each word starts in it.
      let text = "";
      const at: number[] = [];
      ws.forEach((w, i) => { if (i) text += " "; at.push(text.length); text += w.text; });
      const cover = (s: number, e: number, what: string) => { const hit = ws.filter((w, i) => at[i] < e && at[i] + w.text.length > s); if (hit.length) add(hit, what); };
      for (const [kind, what, re, keep] of RULES) {
        if (!kinds.has(kind)) continue;
        for (const m of text.matchAll(re)) if (!keep || keep(m[0])) cover(m.index!, m.index! + m[0].length, what);
      }
      const low = text.toLowerCase();
      for (const s of wanted) for (let i = low.indexOf(s); i >= 0; i = low.indexOf(s, i + 1)) cover(i, i + s.length, `"${s}"`);
    }
    return { found, words: words.length };
  } finally { await eng.stop(); }
}

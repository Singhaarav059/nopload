// The sample files behind "Try it with a sample file" on empty tool pages:
// public/samples/sample.pdf (three pages: headings, text, a table, a chart)
// and public/samples/sample.png (a small drawn landscape). Made here, so they
// are ours; run again only to change them.
//
//   node scripts/make-samples.mjs
import { mkdirSync, writeFileSync } from "node:fs";
import { deflateSync } from "node:zlib";
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";

const dir = new URL("../public/samples/", import.meta.url);
mkdirSync(dir, { recursive: true });

// ---- PDF ----
const doc = await PDFDocument.create();
doc.setTitle("AllKit sample report");
doc.setAuthor("AllKit");
doc.setSubject("A sample file to try the tools with");
const font = await doc.embedFont(StandardFonts.Helvetica), bold = await doc.embedFont(StandardFonts.HelveticaBold);
const ink = rgb(0.11, 0.11, 0.1), soft = rgb(0.38, 0.38, 0.36), brand = rgb(1, 0.36, 0.13);
const para = (page, text, x, y, size = 11, width = 470) => {
  const words = text.split(" ");
  let line = "";
  for (const w of words) {
    const next = line ? `${line} ${w}` : w;
    if (font.widthOfTextAtSize(next, size) > width) { page.drawText(line, { x, y, size, font, color: ink }); y -= size * 1.5; line = w; } else line = next;
  }
  if (line) page.drawText(line, { x, y, size, font, color: ink });
  return y - size * 2;
};
const head = (page, n, title) => {
  page.drawRectangle({ x: 0, y: 812, width: 595, height: 30, color: brand });
  page.drawText("AllKit sample report", { x: 56, y: 822, size: 10, font: bold, color: rgb(1, 1, 1) });
  page.drawText(title, { x: 56, y: 760, size: 24, font: bold, color: ink });
  page.drawText(`Page ${n} of 3`, { x: 56, y: 40, size: 9, font, color: soft });
};
const LOREM = "This is a sample document for trying the tools on this site. Nothing in it is real: the names, numbers and places are made up. Merge it, split it, compress it, rotate its pages, add a watermark or page numbers, turn it into pictures or text, and see what each tool does before using your own files.";

let p = doc.addPage([595, 842]);
head(p, 1, "Quarterly summary");
let y = para(p, LOREM, 56, 725);
y = para(p, "The garden café opened a second room in spring. Visitors stayed longer, and the new bakery counter sold out most mornings. The numbers below are invented for this sample.", 56, y);
const rows = [["Month", "Visitors", "Orders", "Rating"], ["April", "1,240", "860", "4.6"], ["May", "1,515", "1,042", "4.7"], ["June", "1,880", "1,310", "4.8"]];
rows.forEach((r, i) => {
  const ry = y - i * 26;
  if (i === 0) p.drawRectangle({ x: 56, y: ry - 8, width: 483, height: 26, color: rgb(0.94, 0.93, 0.9) });
  p.drawLine({ start: { x: 56, y: ry - 8 }, end: { x: 539, y: ry - 8 }, thickness: 0.6, color: rgb(0.8, 0.79, 0.76) });
  r.forEach((c, j) => p.drawText(c, { x: 66 + j * 120, y: ry, size: 11, font: i === 0 ? bold : font, color: ink }));
});
y -= rows.length * 26 + 30;
para(p, "Opening hours stay the same through the summer: 8 in the morning to 6 in the evening, every day but Monday.", 56, y);

p = doc.addPage([595, 842]);
head(p, 2, "Visitors by month");
const bars = [["Jan", 620], ["Feb", 700], ["Mar", 980], ["Apr", 1240], ["May", 1515], ["Jun", 1880]];
bars.forEach(([m, v], i) => {
  const h = (v / 2000) * 300, x = 80 + i * 75;
  p.drawRectangle({ x, y: 380, width: 44, height: h, color: i === bars.length - 1 ? brand : rgb(0.55, 0.6, 0.85) });
  p.drawText(m, { x: x + 10, y: 362, size: 10, font, color: soft });
  p.drawText(String(v), { x: x + 4, y: 386 + h, size: 9, font, color: ink });
});
p.drawLine({ start: { x: 70, y: 380 }, end: { x: 540, y: 380 }, thickness: 1, color: ink });
para(p, "Each bar is one month. June was the busiest, after the second room opened. A chart like this stays sharp at any zoom because it is drawn, not a picture.", 56, 320);

p = doc.addPage([595, 842]);
head(p, 3, "Notes and next steps");
y = para(p, "1. Repaint the front door before autumn.", 56, 725, 12);
y = para(p, "2. Try a weekend brunch menu for two months and count the orders.", 56, y, 12);
y = para(p, "3. Ask regular visitors which cakes to keep and which to retire.", 56, y, 12);
y = para(p, LOREM, 56, y - 10);
p.drawText("Signed: ____________________", { x: 56, y: 160, size: 12, font, color: ink });
writeFileSync(new URL("sample.pdf", dir), await doc.save());

// ---- PNG: hills, a sun and a house, drawn pixel by pixel ----
const W = 960, H = 640, px = Buffer.alloc((W * 3 + 1) * H);
for (let yy = 0; yy < H; yy++) {
  px[yy * (W * 3 + 1)] = 0;
  for (let xx = 0; xx < W; xx++) {
    const t = yy / H;
    let r = 120 + 100 * t, g = 180 + 50 * t, b = 245 - 30 * t; // sky
    if ((xx - 740) ** 2 + (yy - 150) ** 2 < 70 ** 2) { r = 255; g = 196; b = 70; } // sun
    const hill1 = 430 + 60 * Math.sin(xx / 150), hill2 = 500 + 40 * Math.sin(xx / 90 + 1);
    if (yy > hill1) { r = 96; g = 160; b = 90; }
    if (yy > hill2) { r = 70; g = 132; b = 70; }
    if (xx > 250 && xx < 400 && yy > 360 && yy < 480) { r = 235; g = 225; b = 205; } // house
    if (yy > 280 && yy <= 360 && Math.abs(xx - 325) < (yy - 280) * 1.0) { r = 190; g = 70; b = 50; } // roof
    if (xx > 305 && xx < 345 && yy > 420 && yy < 480) { r = 120; g = 80; b = 50; } // door
    const o = yy * (W * 3 + 1) + 1 + xx * 3;
    px[o] = r; px[o + 1] = g; px[o + 2] = b;
  }
}
const crcT = new Uint32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc = (b) => { let c = 0xffffffff; for (const x of b) c = crcT[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
const chunk = (type, data) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([len, td, c]); };
const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(W, 0); ihdr.writeUInt32BE(H, 4); ihdr[8] = 8; ihdr[9] = 2;
writeFileSync(new URL("sample.png", dir), Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk("IHDR", ihdr), chunk("IDAT", deflateSync(px, { level: 9 })), chunk("IEND", Buffer.alloc(0))]));
console.log("wrote public/samples/sample.pdf and sample.png");

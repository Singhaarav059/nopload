// Free-margin page numbers, the document's own font, and per-recipient
// watermark copies (src/lib/pdf/edit.ts, stamplayout.ts).
//
//   node tests/stamps-free.mjs
import { load, fileOf } from "./robustness/env.mjs";

const { PDFDocument, StandardFonts } = await import("pdf-lib");
const edit = await load("edit");
const lay = await load("stamplayout");
let failed = 0;
async function test(name, fn) {
  try { await fn(); console.log(`ok    ${name}`); } catch (e) { failed++; console.log(`FAIL  ${name}: ${e.message}`); }
}
function eq(a, b, what) {
  if (a !== b) throw new Error(`${what}: expected ${JSON.stringify(b)}, got ${JSON.stringify(a)}`);
}
const bytesOf = async (o) => new Uint8Array(await o.blob.arrayBuffer());

// Page 1: text in the bottom-centre margin (a footer). Page 2: nothing there.
async function footerDoc(face = StandardFonts.Helvetica) {
  const d = await PDFDocument.create();
  const font = await d.embedFont(face);
  const a = d.addPage([612, 792]);
  a.drawText("A footer that sits right where a number goes, wide enough to cover the centre", { x: 150, y: 18, size: 10, font });
  a.drawText("Body text of the first page, set in the document's face.", { x: 72, y: 700, size: 12, font });
  const b = d.addPage([612, 792]);
  b.drawText("Body text of the second page, set in the document's face.", { x: 72, y: 700, size: 12, font });
  return fileOf(await d.save(), "doc.pdf");
}
const base = { position: "bottom-center", numberFormat: "n", startAt: 1, pageRange: "", skipFirst: 0, fontSize: 11, color: "#000000", facing: false };
const numberBox = async (out, page) => {
  const f = fileOf(await bytesOf(out[0]), "n.pdf");
  const boxes = await edit.listText(f, page);
  return boxes.find((t) => t.text.trim() === String(page + 1));
};

await test("without the option the number stays where it was asked, over the footer", async () => {
  const out = await edit.pageNumbers(await footerDoc(), base);
  const b = await numberBox(out, 0);
  if (!b || b.box.y < 0.95) throw new Error("number not at the bottom");
});

await test("a number that would hit the footer moves to a free margin place; a free page keeps its place", async () => {
  const out = await edit.pageNumbers(await footerDoc(), { ...base, freeMargin: true });
  const b1 = await numberBox(out, 0), b2 = await numberBox(out, 1);
  const centreX = (b) => b.box.x + b.box.w / 2;
  if (Math.abs(centreX(b2) - 0.5) > 0.02) throw new Error("free page moved its number");
  const footer = { x0: 150 / 612, x1: (150 + 330) / 612 };
  const hit = b1.box.y > 0.95 && b1.box.x + b1.box.w > footer.x0 && b1.box.x < footer.x1;
  if (hit) throw new Error(`number still over the footer at x=${b1.box.x}, y=${b1.box.y}`);
});

await test("freeSpot keeps the wanted place when nothing is under it, and avoids ink", () => {
  const want = { vert: "bottom", horiz: "center", margin: 18 };
  eq(JSON.stringify(lay.freeSpot([], want, 10, 11, 612, 792)), JSON.stringify(want), "empty page");
  const ink = [{ x0: 100, x1: 500, y0: 10, y1: 30 }];
  const s = lay.freeSpot(ink, want, 10, 11, 612, 792);
  const r = lay.labelRect(s, 10, 11, 612, 792);
  if (r.x1 > 100 && r.x0 < 500 && r.y1 > 10 && r.y0 < 30) throw new Error("still on the ink");
});

await test("a fully inked page keeps the wanted place", () => {
  const want = { vert: "bottom", horiz: "right", margin: 18 };
  const ink = [{ x0: 0, x1: 612, y0: 0, y1: 792 }];
  eq(JSON.stringify(lay.freeSpot(ink, want, 10, 11, 612, 792)), JSON.stringify(want), "all ink");
});

await test("bodyFace maps the commonest font to a bundled family and size", () => {
  const f = lay.bodyFace([{ font: "ABCDEF+TimesNewRomanPSMT", size: 11, chars: 900 }, { font: "Arial-BoldMT", size: 20, chars: 40 }]);
  eq(f.family, "tinos", "family"); eq(f.size, 11, "size");
  eq(lay.bodyFace([{ font: "Consolas", size: 9, chars: 5 }]).family, "cousine", "mono");
  eq(lay.bodyFace([{ font: "Calibri", size: 10.5, chars: 5 }]).family, "arimo", "sans");
  eq(lay.bodyFace([]), null, "empty");
});

await test("font 'document' sets the number in the document's size and face", async () => {
  const out = await edit.pageNumbers(await footerDoc(StandardFonts.TimesRoman), { ...base, font: "document", fontSize: 30 });
  const b = await numberBox(out, 1);
  const px = b.size;
  if (Math.abs(px - 12) > 0.6) throw new Error(`size ${px}, wanted the body's 12`);
  if (!/times|tinos/i.test(b.font)) throw new Error(`font ${b.font}`);
});

await test("recipients make one watermarked copy each, with a readable id", async () => {
  const f = await footerDoc();
  const mark = { markType: "text", markText: "Copy for {name}", fontSize: 40, color: "#d33f6a", imageScale: 40, position: "middle-center", mosaic: false, opacity: 30, rotation: 45, layer: "over", pageRange: "" };
  const out = await edit.watermark(f, { ...mark, recipients: "Priya\n\n Sam \nPriya" });
  eq(out.length, 2, "copies");
  eq(new Set(out.map((o) => o.name)).size, 2, "distinct names");
  const got = await edit.readCopyId(fileOf(await bytesOf(out[0]), "a.pdf"));
  eq(got.name, "Priya", "recipient"); eq(got.id, edit.copyIdOf("Priya", "doc.pdf"), "id");
  const t = (await edit.listText(fileOf(await bytesOf(out[1]), "b.pdf"), 0)).map((x) => x.text).join("|");
  if (!t.includes("Copy for Sam")) throw new Error(`mark text: ${t}`);
  eq((await edit.watermark(f, mark)).length, 1, "no recipients, one copy");
  const plain = await edit.watermark(f, { ...mark, markText: "SECRET", recipients: "Ann" });
  const t2 = (await edit.listText(fileOf(await bytesOf(plain[0]), "c.pdf"), 0)).map((x) => x.text).join("|");
  if (!t2.includes("SECRET - Ann")) throw new Error(`appended name: ${t2}`);
});

console.log(failed ? `${failed} FAILED` : "all passed");
process.exit(failed ? 1 : 0);

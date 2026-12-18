// In an ordinary indexed-color PDF, an image and vector object can share a palette.
import { PDFDocument, PDFHexString, PDFName, PDFNull, StandardFonts, degrees, rgb } from "pdf-lib";

export async function indexedColorFixture() {
  const doc = await PDFDocument.create(), ctx = doc.context;
  const page = doc.addPage([160, 100]);
  const palette = ctx.register(ctx.obj(["Indexed", "DeviceRGB", 1, PDFHexString.of("ff000000ff00")]));
  const picture = ctx.register(ctx.flateStream(new Uint8Array(64).fill(1), {
    Type: "XObject", Subtype: "Image", Width: 8, Height: 8, ColorSpace: palette, BitsPerComponent: 8,
  }));
  page.node.set(PDFName.of("Group"), ctx.obj({ S: "Transparency", CS: "DeviceRGB", I: true }));
  page.node.Resources().set(PDFName.of("ColorSpace"), ctx.obj({ Pal: palette }));
  page.node.Resources().set(PDFName.of("XObject"), ctx.obj({ Picture: picture }));
  page.node.addContentStream(ctx.register(ctx.stream(
    "q 50 0 0 50 15 15 cm /Picture Do Q q /Pal cs 1 sc 90 15 50 50 re f Q",
  )));
  return doc.save();
}

export async function resizeNavigationFixture() {
  const doc = await PDFDocument.create(), ctx = doc.context;
  const source = doc.addPage([200, 400]), target = doc.addPage([200, 400]);
  target.setRotation(degrees(90));
  const font = await doc.embedFont(StandardFonts.Helvetica);
  source.drawText("Jump to target", { x: 20, y: 40, size: 12, font });
  target.drawText("Real destination", { x: 40, y: 60, size: 12, font });
  const n = (value) => PDFName.of(value);
  const xyz = ctx.register(ctx.obj([target.ref, n("XYZ"), 40, 60, PDFNull]));
  const link = (rect, choice) => source.node.addAnnot(ctx.register(ctx.obj({
    Type: "Annot", Subtype: "Link", Rect: rect, Border: [0, 0, 0], ...choice,
  })));
  link([20, 40, 60, 52], { Dest: xyz });
  link([20, 70, 60, 82], { A: { S: "GoTo", D: [target.ref, n("FitR"), 40, 60, 100, 140] } });
  link([20, 100, 60, 112], { Dest: PDFHexString.fromText("Target") });
  doc.catalog.set(n("OpenAction"), xyz);
  doc.catalog.set(n("Names"), ctx.obj({ Dests: { Names: [
    PDFHexString.fromText("Target"), ctx.register(ctx.obj({ D: [target.ref, n("FitV"), 40] })),
  ] } }));
  const root = ctx.nextRef(), entry = ctx.nextRef();
  ctx.assign(root, ctx.obj({ Type: "Outlines", First: entry, Last: entry, Count: 1 }));
  ctx.assign(entry, ctx.obj({ Parent: root, Title: PDFHexString.fromText("Target view"), Dest: [target.ref, n("FitH"), 60] }));
  doc.catalog.set(n("Outlines"), root);
  return doc.save();
}

export async function cropMixedFixture() {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.HelveticaBold);
  doc.addPage([400, 600]).drawText("TOP RECORD", { x: 24, y: 540, font, size: 18, color: rgb(0.75, 0, 0) });
  doc.addPage([520, 690]).drawText("BOTTOM RECORD", { x: 246, y: 72, font, size: 18, color: rgb(0, 0, 0.85) });
  doc.addPage([300, 460]);
  return doc.save();
}

export async function cropSecondFixture() {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.HelveticaBold);
  doc.addPage([620, 420]).drawText("SECOND FILE", { x: 455, y: 28, font, size: 18, color: rgb(0.65, 0, 0) });
  return doc.save();
}

// In an ordinary indexed-color PDF, an image and vector object can share a palette.
import { PDFDocument, PDFHexString, PDFName } from "pdf-lib";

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

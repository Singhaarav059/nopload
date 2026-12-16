// Exam Photo Resizer: a photo comes back as a JPEG at the preset's exact
// pixels and inside its KB range; the signature preset gives its own size;
// a name and date printed under the photo keep the frame the same.
import { readFileSync } from "node:fs";
import { must } from "./lib.mjs";

// Width and height from the JPEG's frame header.
const frame = (b) => {
  for (let i = 2; i + 9 < b.length; i += 2 + b.readUInt16BE(i + 2)) {
    const m = b[i + 1];
    if (m >= 0xc0 && m <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(m)) return `${b.readUInt16BE(i + 7)}x${b.readUInt16BE(i + 5)}`;
  }
  return "none";
};
// JFIF can follow padding comments inserted to meet the minimum upload size.
const density = (b) => {
  for (let i = 2; i + 14 < b.length && b[i] === 0xff; i += 2 + b.readUInt16BE(i + 2)) {
    if (b[i + 1] === 0xda || b.readUInt16BE(i + 2) < 2) break;
    if (b[i + 1] === 0xe0 && b.toString("latin1", i + 4, i + 9) === "JFIF\0") {
      return [b[i + 11], b.readUInt16BE(i + 12), b.readUInt16BE(i + 14)];
    }
  }
};
const fits = (size, minKb, maxKb, dpi) => (r) => {
  must(r.type === "jpg", `${r.type}, expected jpg`);
  const bytes = readFileSync(r.path);
  const got = frame(bytes);
  must(got === size, `${got}, expected ${size}`);
  must(r.bytes >= minKb * 1024 && r.bytes <= maxKb * 1024, `${r.bytes} bytes, expected ${minKb} to ${maxKb} KB`);
  if (dpi) {
    const jfif = density(bytes);
    must(jfif?.join() === `1,${dpi},${dpi}`, `JFIF unit and density ${jfif}, expected ${dpi} dpi in both axes`);
  }
};
const spec = {
  slug: "exam-photo-resizer",
  files: ["photo.jpg"],
  variants: {
    defaults: { check: fits("200x230", 20, 50) },
    signature: { set: (h) => h.select("examPreset", "signature"), check: fits("140x60", 10, 20) },
    thumb: { set: (h) => h.select("examPreset", "thumb"), check: fits("240x240", 20, 50) },
    declaration: {
      set: async (h) => { await h.select("examPreset", "declaration"); await h.select("examDpi", "200"); },
      check: fits("800x400", 50, 100, 200),
    },
    passport: {
      set: async (h) => { await h.select("examPreset", "passport"); await h.select("examDpi", "300"); },
      check: fits("413x531", 20, 100, 300),
    },
    "custom padded grayscale": {
      set: async (h) => {
        await h.select("examPreset", "custom");
        await h.fill("examWidth", "420");
        await h.fill("examHeight", "210");
        await h.fill("examMinKb", "12");
        await h.fill("examMaxKb", "40");
        await h.select("examFit", "pad");
        await h.toggle("examGray");
      },
      check: async (r) => {
        fits("420x210", 12, 40)(r);
        const sharp = (await import("sharp")).default;
        const { data, info } = await sharp(r.path).toColourspace("srgb").raw().toBuffer({ resolveWithObject: true });
        must(data[0] > 249 && data[1] > 249 && data[2] > 249, "padding was not white");
        let darkest = 255;
        for (let i = 0; i < data.length; i += 31 * info.channels) {
          darkest = Math.min(darkest, data[i]);
          must(data[i] === data[i + 1] && data[i] === data[i + 2], "color remains in grayscale JPEG");
        }
        must(darkest < 220, "the actual photo was lost in the padding");
      },
    },
    // Name and date go in a strip inside the same frame, not under it.
    nameAndDate: {
      set: async (h) => {
        await h.fill("examName", "ASHA RAO");
        await h.fill("examDate", "04.12.2026");
      },
      check: fits("200x230", 20, 50),
    },
  },
};
export default spec;

"use client";
import { usePanels } from "@/components/panels";
import { pm } from "@/lib/panels/words";
import { useState } from "react";
import { trayId } from "./Tray";

async function check(file: File, to: string) {
  const facts: string[] = [];
  if (/^(audio|video)\//.test(file.type)) {
    const m = await import("mediabunny");
    const input = new m.Input({ source: new m.BlobSource(file), formats: m.ALL_FORMATS });
    try {
      const audio = await input.getAudioTracks(),
        video = await input.getVideoTracks();
      facts.push(pm("{a} audio tracks · {v} video tracks", { a: audio.length, v: video.length }));
      if (video.length && /^(mp3|wav|flac|m4a|aac|opus|ogg)$/.test(to)) facts.push(pm("Video will be removed"));
      if (audio.length && /^(gif|webp|png|jpg|jpeg|avif)$/.test(to)) facts.push(pm("Audio will be removed"));
      if (audio.length > 1 || video.length > 1) facts.push(pm("Additional tracks may be discarded"));
      for (const track of [...audio, ...video])
        facts.push(
          [
            (await track.getCodec()) || pm("Unknown codec"),
            (await track.canDecode()) ? pm("decoder available") : pm("no native decoder"),
          ].join(" · "),
        );
    } finally {
      input.dispose();
    }
  } else if (file.type.startsWith("image/")) {
    const { exifSummary } = await import("@/lib/kit/lib/exif");
    const data = await file.slice(0, 4 * 1024 * 1024).arrayBuffer();
    const header = new TextDecoder("latin1").decode(data);
    if (/ICC_PROFILE|iCCP|ICCP/.test(header)) facts.push(pm("Embedded color profile may be lost"));
    if (/acTL|ANIM|NETSCAPE2.0/.test(header)) facts.push(pm("Animation detected. Still formats can drop frames"));
    facts.push(exifSummary(data));
    if (file.size > data.byteLength) facts.push(pm("Metadata scan limited to the first 4 MiB"));
    const bitmap = await createImageBitmap(file);
    try {
      facts.unshift(bitmap.width + " × " + bitmap.height);
      const c = document.createElement("canvas");
      c.width = c.height = 256;
      const ctx = c.getContext("2d", { willReadFrequently: true })!;
      let alpha = false;
      for (let y = 0; y < bitmap.height && !alpha; y += 256)
        for (let x = 0; x < bitmap.width && !alpha; x += 256) {
          const w = Math.min(256, bitmap.width - x),
            h = Math.min(256, bitmap.height - y);
          ctx.clearRect(0, 0, 256, 256);
          ctx.drawImage(bitmap, x, y, w, h, 0, 0, w, h);
          const pixels = ctx.getImageData(0, 0, w, h).data;
          for (let i = 3; i < pixels.length; i += 4)
            if (pixels[i] !== 255) {
              alpha = true;
              break;
            }
        }
      facts.push(
        alpha
          ? /^(jpg|jpeg|bmp)$/.test(to)
            ? pm("Transparent pixels will be flattened")
            : pm("Contains transparency")
          : pm("Opaque frame"),
      );
    } finally {
      bitmap.close();
    }
  } else if (file.type === "application/pdf" || /\.pdf$/i.test(file.name)) {
    const { inspectPrint } = await import("@/lib/kit/lib/preflight");
    const { PDFDocument } = await import("pdf-lib");
    const buf = new Uint8Array(await file.arrayBuffer());
    const doc = await PDFDocument.load(buf, { updateMetadata: false });
    const { docFor } = await import("@/lib/pdf/thumbs");
    const { OPS } = await (await import("@/lib/pdf/common")).pdfjs();
    const pdf = await inspectPrint(buf, doc, await docFor(file), OPS as unknown as Record<string, number>);
    facts.push(pm("{p} pages · {f} fonts · {i} image placements", { p: pdf.pages.length, f: pdf.fontsTotal, i: pdf.placed.length }));
    if (pdf.fontsLoose.length) facts.push(pm("Unembedded fonts: {list}", { list: pdf.fontsLoose.join(", ") }));
    if (pdf.colours.CMYK || pdf.colours.Spot) facts.push(pm("CMYK or spot colors may change"));
  }
  return facts.join(" · ") || pm("No inspection available");
}
export function InputCheck({ files, to }: { files: File[]; to: string }) {
  const pm = usePanels();
  const [results, set] = useState<Record<string, string>>({});
  return (
    <details className="min-w-0 text-sm">
      <summary className="cursor-pointer">{pm("Check source files before converting")}</summary>
      <div className="max-h-56 overflow-auto space-y-2">
        {files.map((f) => {
          const id = trayId(f);
          return (
            <div key={id} className="break-all">
              <button
                type="button"
                className="underline"
                onClick={async () => {
                  set((prev) => ({ ...prev, [id]: pm("Checking…") }));
                  const message = await check(f, to).catch(() => pm("Could not inspect this file in this browser."));
                  set((prev) => ({ ...prev, [id]: message }));
                }}
              >
                {pm("Inspect {name}", { name: f.name })}
              </button>
              <p role="status" className="break-words">
                {results[id]}
              </p>
            </div>
          );
        })}
      </div>
    </details>
  );
}

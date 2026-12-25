import assert from "node:assert/strict";
import { test } from "node:test";
import { pileOf } from "../../src/components/tactile/piles.ts";

test("task groups favor the action over matching a format name or stray letters", () => {
  for (const [slug, title, expected] of [
    ["compress-image-to-kb", "Compress Image to KB", "shape"],
    ["add-audio-to-video", "Add Audio to Video", "edit"],
    ["compare-images", "Compare Images", "check"],
    ["pdf-page-size", "PDF Page Size", "check"],
    ["qr-scanner", "QR Scanner", "check"],
    ["image-converter", "Image Converter", "convert"],
    ["invoice-generator", "Invoice Generator", "make"],
    ["qr-generator", "QR Generator", "make"],
    ["coin-flip", "Coin Flip", "make"],
    ["type-scale-generator", "Type Scale Generator", "make"],
    ["merge-csv-files", "Merge CSV Files", "shape"],
    ["rotate-video", "Rotate Video", "shape"],
    ["csv-formatter", "CSV Formatter", "edit"],
    ["timestamp-converter", "Timestamp Converter", "convert"],
    ["html-playground", "HTML Playground", "more"],
  ]) assert.equal(pileOf(slug, title), expected, slug);
});

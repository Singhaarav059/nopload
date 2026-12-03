# Limits audit

Every limit a user meets in Nopload, why it is there, and what this change did about it.
Verdicts: **REMOVE** (arbitrary; no dependency needed), **RELAX** (raised, made adjustable, or turned into a warning),
**KEEP** (a real browser, platform, privacy or crash limit; the reason is given), **NEEDS-DEPENDENCY** (the package is named; nothing was added).
The Status column says what happened: *Done*, *Partly*, *Left* (with the reason), or — for KEEP.

Line numbers are those of `combined` at dab5e50, before this change.

## Summary

| Part | Rows | REMOVE | RELAX | KEEP | NEEDS-DEPENDENCY |
|---|---|---|---|---|---|
| Main PDF tool options (A) | 36 | 5 | 25 | 6 | 0 |
| PDF processing, workspace, Office, OCR, AI, delivery (B) | 138 | 6 | 72 | 56 | 4 |
| Kit, 597 tools and custom screens (C) | 314 | 0 | 186 | 136 | 18 |

Rows with a split verdict ("RELAX the length, KEEP the volume") count under each.

Status totals: A Already open 1, Done 30, — 5; B Already open 1, Done 63, Kept 3, Left 1, Not added (no new dependencies in this change) 4, Partly 10, — 56; C Already open 1, Done 139, Done for files 1, Not added (no new dependencies in this change) 13, Partly 45, — 115.

## What changed for every tool

- **Selects take a custom value beside the presets.** Main tools: an option's `custom` (src/lib/tools.ts `CustomValue`) adds *Custom…* and a number field; the value stays a string, so processing reads it as it reads a preset. Kit: `own(sel(…), {kind: "number"|"text"})` (src/lib/kit/types.ts) does the same, for sizes (`1080x1350`), ratios (`3:2`), delimiters, currencies, rates, bitrates, sample rates, widths, frame rates and weights.
- **Sliders take a typed value.** Main tools: a number box beside every slider, from `typedMin` to `typedMax`. Kit: the same box allows up to ten times the slider's reach, except where max is the real end (shares, % of the image, angles, 8-bit levels, colour distances, audio levels; KitWorkspace `typedRange`).
- **Number fields don't fight the typing.** A value is clamped when the field is left, not on each keystroke (main tools); kit number fields no longer show their soft max as an error.
- **Device-aware caps.** The page-drawing budget is 128 million pixels on devices reporting 8 GB or more (64 million elsewhere, 16 million on iOS); thumbnails render four at a time on 8+ cores.

## A. Main PDF tool options (src/lib/tools.ts and the code that reads them)

| Tool | Where | Limit as the user saw it | Why it existed | Verdict | Status |
|---|---|---|---|---|---|
| Split (every N) | src/lib/tools.ts:136 | Every N pages stopped at 500 | Arbitrary | REMOVE | Done: up to 100,000 |
| N-up pages per sheet | src/lib/tools.ts:162, src/lib/pdf/impose.ts:73 | Only 2, 4 or 9 a sheet; anything else became 2 | Fixed grid table | REMOVE | Done: Custom… takes 1–1,024; the grid and sheet turn that draw pages largest are worked out (impose.ts gridFor) |
| N-up / booklet sheet | src/lib/tools.ts:163,171 | Own size, A4 or Letter only | Short list | RELAX | Done: A3, A5, Legal and a custom width × height in mm |
| Remove blank pages | src/lib/tools.ts:178, impose.ts:129 | Three fixed sensitivities | Presets | RELAX | Done: Custom ink limit in % of the page (0 counts only empty pages) |
| Scan to PDF page size | src/lib/tools.ts:191 | Fit, A4 or Letter | Short list | RELAX | Done: A3, A5, Legal and custom mm, as JPG to PDF has |
| Scan / JPG to PDF margin | src/lib/tools.ts:193,269 | Slider stops at 50 mm | Slider length | RELAX | Done: typed value up to 500 mm (convert.ts still keeps it inside the page) |
| Compress to a size | src/lib/tools.ts:204 | Custom target 10 KB – 100,000 KB | Arbitrary | RELAX | Done: 1 KB – 10,000,000 KB |
| Compress level | src/lib/tools.ts:206, optimize.ts:19 | Extreme/Recommended/Light only | Presets | RELAX | Done: Custom image DPI (36–1,200) and quality (10–100 %), optimize.ts levelSettings |
| Exam photo resizer | src/lib/tools.ts:216-219 | Width/height ≤ 4,000 px, size ≤ 5,000 KB | Arbitrary | RELAX | Done: 1–16,384 px (the canvas side limit), up to 100,000 KB |
| OCR resolution | src/lib/tools.ts:256 | 150, 200 or 300 dpi | Presets | RELAX | Done: Custom… 72–1,200 dpi; a page too big is read at the most that fits (ocr.ts) |
| OCR languages | src/lib/ocr-langs.ts:62 | At most 3 languages at once | Each costs a download and time per page | RELAX | Done: 5 (the cost stays; the picker still says so) |
| PDF to JPG custom DPI | src/lib/tools.ts:304, convert.ts:176 | 72–600 dpi | Arbitrary (fitScale already protects the device) | RELAX | Done: 10–2,400 dpi; past what the device draws, the image notes the dpi it got |
| PDF to JPG quality | convert.ts:195 | JPG/WebP always quality 92 | Not exposed | REMOVE | Done: Image quality 10–100 % |
| PDF to PDF/A raster DPI | src/lib/tools.ts:331 | 150/200/300 dpi | Presets | RELAX | Done: Custom… 72–1,200 dpi |
| Redact raster DPI | src/lib/tools.ts:538 | 150/200/300 dpi | Presets | RELAX | Done: Custom… 72–1,200 dpi |
| Rotate angle | src/lib/tools.ts:375 | 0/90/180/270 only | PDF /Rotate must be a multiple of 90 (ISO 32000-1 7.7.3.3) | KEEP | — |
| Page numbers: Bates digits | src/lib/tools.ts:386 | 1–12 digits | Arbitrary | RELAX | Done: 1–20 |
| Page numbers: start at | src/lib/tools.ts:388 | 1 – 999,999 | Arbitrary | RELAX | Done: 0 – 10^12 |
| Page numbers: skip pages | src/lib/tools.ts:390-391, 445 | At most 9,999 | Arbitrary | RELAX | Done: up to 10,000,000 |
| Page numbers / header-footer font size | src/lib/tools.ts:393,447 | Slider 6–36 pt | Slider length | RELAX | Done: typed 1–400 pt beside the slider (still kept inside the page by edit.ts) |
| Page numbers / header-footer margin | src/lib/tools.ts:395,449, edit.ts:245 | Small/normal/large | Presets | RELAX | Done: Custom… 0–200 mm (kept within a third of the page) |
| Fonts (numbers, watermark, header) | src/lib/tools.ts:442,456,501 | Five bundled families | Fonts are vendored files; a user font needs a font-file option | RELAX | Done: Your own font file (font: custom, fontFile): a .ttf, .otf, .woff or .woff2 chosen on the device is subset-embedded (fonts.ts ownFont), with Noto for characters it lacks; no file, or one that is not a font, is a clear error (missing_font, bad_font); tests/stamps.mjs and tests/e2e/options.mjs |
| Watermark font size | src/lib/tools.ts:408 | Slider 8–160 pt | Slider length | RELAX | Done: typed 1–2,000 pt (edit.ts still shrinks a mark larger than the page) |
| Watermark image scale / opacity | src/lib/tools.ts:411,415 | 5–100 % | % of the page / alpha | RELAX | Done: typed down to 1 %; 100 % stays the end |
| Watermark tile spacing | src/lib/tools.ts:414 | 60–300 % | Slider length | RELAX | Done: typed 10–2,000 % |
| Watermark rotation | src/lib/tools.ts:416 | −180…180° | Full turn | KEEP | — |
| Watermark position | src/lib/tools.ts:412 | 9 grid positions, fixed 24 pt inset | Simple model | RELAX | Done: Distance from the edge, 0–50 mm on the slider and up to 500 mm typed, for a mark at an edge or corner (markInset) |
| Colour options | Options.tsx:130 | Six swatches | — | KEEP | Already open: a colour picker sits beside the swatches |
| Resize PDF paper | src/lib/tools.ts:455, impose.ts:205 | Five presets | Short list | RELAX | Done: custom width × height in mm |
| Auto bookmarks depth | src/lib/tools.ts:475, structure.ts:132 | UI allowed 1–3 though processing takes 6 | UI behind code | REMOVE | Done: 1–6 (headings only go to h6) |
| HTML to PDF (static) paper, margin, width | src/lib/tools.ts:594-597, office/html.ts:614 | A4/Letter/A3/A5; three margins; three widths | Presets | RELAX | Done: Legal, custom mm paper, Custom… margin (0–200 mm) and screen width (200–10,000 px) |
| HTML to PDF (server) screen width | api/convert/html/route.server.ts:31 | 1440/1024/390 | Server validates input | KEEP | — (server build only; the static build, the real site, takes a custom width) |
| Number fields (all tools) | Options.tsx:115 | Each keystroke clamped: typing 1 on the way to 12 in a field starting at 10 jumped to 10 | Clamp on change | REMOVE | Done: free typing, clamped when the field is left (NumberField) |
| Sliders (all tools) | Options.tsx:118 | No typed value | Plain range input | RELAX | Done: a number box beside every slider (typedMin/typedMax) |
| Server LIMITS | src/lib/tools.ts:631 | 100 files, 200 MB per server task | Protects the server | KEEP | — (server build only; tools on the device have no cap and only warn, budget.ts) |
| minFiles | src/lib/tools.ts merge/mix/compare | Merge, mix and compare need 2 files | Meaning of the tool | KEEP | — |

## B. PDF processing, workspace, Office, OCR, AI and delivery

### How options reach processing code

`Workspace.tsx` collects the options from the `tools.ts` definitions and calls `runTool(id, files, options)` in
`src/lib/pdf/run.ts`. `run.ts` hand-maps each option, using `s()` (String), `n()` (Number) and `b()` (Boolean), into a
typed options object for the processing function. These consequences follow:
- A new option needs **three** edits: the `tools.ts` definition, the `run.ts` mapping, and the processing function.
  An option that is missing from `run.ts` is dropped without any error.
- Clamps in processing code (for example `Math.min(600, …)` for `customDpi`) are a second limit after the UI's
  `min`/`max`. When one is raised, the other has to be raised with it.
- `Options.tsx:115` clamps typed numbers to the definition's `min`/`max`, so the UI never sends a value outside them.
- Single-file paths: `split` uses `files[0]` (run.ts:80), and static `htmlToPdf` uses `files[0]` (run.ts:294).
  `htmlToPdf` also does not forward `hideOverlays` in static mode (run.ts:294 vs 299).

### Device-dependent render caps (`src/lib/pdf/common.ts`)

`renderLimits` (common.ts:46): iOS `{ pixels: 16e6, side: 16384, image: 50e6 }`, elsewhere `{ pixels: 64e6, side: 16384, image: 200e6 }`.
`fitScale()` (common.ts:50) lowers the scale of every page render to fit within these values. The affected paths are
PDF→image, OCR (also capped by `OCR_PIXELS` = 25e6), PDF/A rasterisation, redaction rasterisation, Word, PPT, compare and
blank detection. pdf.js also receives `maxImageSize` and `canvasMaxAreaInBytes` from these limits (common.ts:73-74).
Images over the `image` limit are **dropped from the rendering**, not downscaled. Only `thumbs.ts` (editor and page
thumbnails) does **not** go through `fitScale`.

### Verdict counts

| Verdict | Count |
|---|---|---|
| REMOVE | 6 (1 of them [WIP]) |
| RELAX | 72 (7 of them [WIP]) |
| KEEP | 56 |
| NEEDS-DEPENDENCY | 4 |
| **Total** | **138** |

### Table

#### Rendering, memory, budget

| Tool / area | file:line | Limit as the user sees it | Why it exists (your best reading of the code) | Verdict | Suggested fix | Status |
|---|---|---|---|---|---|---|
| All raster paths | src/lib/pdf/common.ts:46 | On a desktop, a page is never drawn above 64 MP. Example: A4 at 1200 dpi (139 MP) comes out at about 810 dpi with the `lowerDpi` note. | Memory: 64 MP is 256 MB of RGBA plus the encoded copy. | RELAX | Make it device-dependent: `pixels: deviceMemory >= 8 ? 128e6 : deviceMemory >= 4 ? 64e6 : 32e6` (use `deviceHints()` from budget.ts). Keep side 16384 and iOS 16e6. This matters more now that WIP `MAX_IMAGE_DPI` = 2400. | Done: 128 MP a page on devices reporting ≥ 8 GB (common.ts renderLimits) |
| All raster paths | src/lib/pdf/common.ts:46 | iOS/iPadOS: pages capped at 16 MP; pictures over 50 MP are left out of the drawing. | WebKit canvas limit of about 16.7 MP, and low tab memory. | KEEP | Platform limit. A tiled renderer could go past it, but the work is not justified. | — |
| All raster paths | src/lib/pdf/common.ts:46 (`image`) | A picture inside a PDF over 200 MP (50 MP on iOS) is **missing** from renders (images, OCR, PDF/A, redaction). | Decoding a 20k×20k image takes gigabytes. | RELAX | Turn the silent drop into a note: count the images over the limit (cheap with `pdf.js` `getOperatorList` and the image dims) and add a `pictureSkipped` note to the output. Raise to 300e6 on devices with `deviceMemory >= 8`. | Done: 300 MP on ≥ 8 GB devices; no note yet when a picture is left out |
| Thumbnails / Editor canvas | src/lib/pdf/thumbs.ts:43,55 | On an iPad at zoom 3 (900 px × 3 × dpr 2 = 5400 px wide, about 41 MP) the page image fails and the editor shows a blank page. | `thumbUrl` computes the scale from the CSS width and does not call `fitScale`. | RELAX | Use `fitScale(page, scale)` in `thumbUrl` (one line), so the bitmap is capped and the browser upscales it. | Done: thumbUrl draws within fitScale, so a page past the device limit is scaled up by the browser, not blank |
| Thumbnails | src/lib/pdf/thumbs.ts:29 | At most 2 page thumbnails render at a time. This is slow on large documents on fast machines. | Keeps memory and the main thread calm. | RELAX | `const MAX = Math.min(4, Math.max(2, (navigator.hardwareConcurrency||2)/2))`. | Done: 4 at a time with ≥ 8 cores |
| Workspace warning | src/lib/budget.ts:23-24 | A "big batch" warning appears above 2 GB on any desktop (deviceMemory is capped at 8 by the browser) and above 512 MB on phones. | Heuristic: a quarter of RAM. It is a warning only; nothing is blocked (Workspace.tsx:110). | KEEP | Warning only, which is correct. Optionally use `performance.memory?.jsHeapSizeLimit` on Chromium for a better number. | — |
| Workspace file count | src/components/workspace/Workspace.tsx:138 | Browser tools: no cap. Server tools: `LIMITS.files`. Compare: 2. | The server has its own limits; compare is two-sided by design. | KEEP | Correct as it is. | — |
| Server upload size | src/components/workspace/Workspace.tsx:130 | Server-runtime tools reject files over `LIMITS.mb`. | Server resource limit. | KEEP | Not a browser limit. | — |

#### Images ↔ PDF, scan, PDF→image

| Tool / area | file:line | Limit as the user sees it | Why it exists (your best reading of the code) | Verdict | Suggested fix | Status |
|---|---|---|---|---|---|---|
| PDF → JPG (custom dpi) | src/lib/pdf/convert.ts:176 | The custom dpi is clamped to 72–600, the same as the UI (tools.ts:304). | Arbitrary; `fitScale` already guards memory. | RELAX | Working tree: `MAX_IMAGE_DPI = 2400`, min 10. **Raise tools.ts:304 `max` to 2400 and `min` to 10 together**, or the new clamp is unreachable. | Done: 10–2,400 dpi |
| PDF → JPG (quality) | src/lib/pdf/convert.ts:189 | JPG and WebP always use quality 0.92; the user cannot choose. | Fixed default. | RELAX | WIP adds `quality`. Also map it in run.ts:131 (`quality: n(o.imageQuality)`) and add a tools.ts option. | Done: Image quality option |
| PDF → JPG (formats) | src/lib/pdf/convert.ts:167 | Output is JPG, PNG or WebP only. There is no TIFF (multi-page) and no AVIF. | The canvas encoders available. | NEEDS-DEPENDENCY | TIFF: `utif` (already vendored for TIFF input as UTIF.js), which can `encodeImage`, so no new package is needed. AVIF: browser `toBlob("image/avif")` works in Chromium; try it and fall back. | Not added (no new dependencies in this change) |
| Extract images | src/lib/pdf/convert.ts:240 | Pictures under 64×64 px are never extracted. | Skips icons and spacer pixels. | RELAX | Make it a threshold option ("skip small images": on by default), or lower it to 16×16. | Done: Skip pictures smaller than (imageMin), 64 px a side by default, 0 keeps every one |
| Extract images | src/lib/pdf/convert.ts:254 | JPX (JPEG 2000), JBIG2, CCITT, Lab, Separation and DeviceN images are skipped without notice. | `readImage` only decodes Flate/DCT in Gray/RGB/CMYK/Indexed. | RELAX | pdf.js already decodes all of these, and its OpenJPEG wasm is vendored (`wasmUrl`). Fall back to rendering via `page.getOperatorList()` + `page.objs.get(name)` (ImageBitmap/RGBA) for images `readImage` rejects. Add a `skipped` count note. | Done: a picture the own decoders can't read (JPEG 2000, JBIG2, CCITT, Lab, Separation, DeviceN) goes alone onto a one-page PDF and pdf.js decodes it (pdfjsimage.ts); it comes out as PNG with its alpha |
| Images → PDF (custom size) | src/lib/pdf/convert.ts:56 | The custom page has a 10 mm minimum and a 5080 mm (14,400 pt) maximum. | ISO 32000 / Acrobat page limits. | KEEP | Genuine reader limit. | — |
| Images → PDF | src/lib/pdf/convert.ts:26 | Paper presets are A3, A4, A5, Letter and Legal only. | Fixed table. | RELAX | Add B5, A6, Tabloid/Ledger and Executive to `SIZES`; custom already exists. | Already open: Custom size (mm) exists |
| Images → PDF | src/lib/pdf/convert.ts:62,70 | The image is always "fit inside" and centred. There is no fill/crop mode and no alignment. | Simplicity. | RELAX | Add a `fit: "contain" \| "cover" \| "stretch"` option: compute `scale = max(...)` for cover and clip with a rectangle path. | Partly: Picture on the page: whole picture, fill the page (edges cut off at the margins) or stretch (imageFit); always centred |
| Images → PDF (SVG) | src/lib/pdf/images.ts:260 | SVG is **rasterised** at no more than 4096 px (and at least 2400 px); the vector quality is lost. | pdf-lib cannot embed SVG. | NEEDS-DEPENDENCY | `svg2pdf.js` (needs jsPDF) or `@react-pdf/…`. A partial alternative with no new package is pdf-lib `drawSvgPath` for path-only SVGs. Meanwhile, raise the raster to 8192 px on desktop. | Not added (no new dependencies in this change) |
| Images → PDF (TIFF) | src/lib/pdf/imagebytes.ts:6 | Multi-page TIFFs over 1000 pages are refused. | Protects against malformed or cyclic IFD chains. | RELAX | Raise to 10,000. The cycle check (`seen`) already guards against loops. | Done: 10,000 pages |
| Scan filters | src/lib/pdf/convert.ts:115 | The "document" and "greyscale" filters downscale photos to 2400 px on the long side (about 200 dpi on A4). | Speed and memory of the box blur. | RELAX | Use 3508 (300 dpi A4). On low-memory devices keep 2400 (`deviceMemory < 4`). | Done: 3508 px on the long side (about 300 dpi on A4); 2400 on a device reporting under 4 GB |
| Scan filters | src/lib/pdf/convert.ts:135 | Filtered scans are always JPEG at quality 0.85. | Fixed. | RELAX | Use `canvasToBlob(canvas, "image/jpeg", 0.9)`. Optionally emit PNG for "document" (mostly white, compresses well). | Done: quality 0.9 |
| Scanner capture | src/components/workspace/Scanner.tsx:121 | The camera is requested at 2560×1920 "ideal", so phones with 12–50 MP sensors give about 5 MP. | Keeps the live preview light. | RELAX | Request `{ width: { ideal: 4096 }, height: { ideal: 3072 } }`. Where `ImageCapture` exists, use `takePhoto()` for the still, keeping the video stream for the preview. | Done: 4096 × 3072 ideal; the camera gives what it has |
| Scanner warp | src/components/workspace/Scanner.tsx:168 | The flattened page is at most 3000 px on its long side. | Bounds the warp time on the main thread. | RELAX | Use 4000 on desktop or when `deviceMemory >= 4`. | Done: 4000 px (3000 on a device reporting under 4 GB) |
| Scanner encode | src/components/workspace/Scanner.tsx:176 | Captured page JPEG quality is fixed at 0.92. | Fixed. | KEEP | Good default. | — |

#### Compress, target size, exam kit

| Tool / area | file:line | Limit as the user sees it | Why it exists (your best reading of the code) | Verdict | Suggested fix | Status |
|---|---|---|---|---|---|---|
| Compress levels | src/lib/pdf/optimize.ts:19-23 | Only 3 presets (72/150/220 dpi; quality 50/70/82); no custom dpi or quality. | Simplicity. | RELAX | WIP adds `levelSettings({level:"custom", dpi, quality})` (36–1200 dpi, 10–100). Wire run.ts:98 (`dpi: n(o.compressDpi), quality: n(o.compressQuality)`) and add a tools.ts `custom` choice. | Done: Custom level |
| Compress | src/lib/pdf/optimize.ts:269 | Images under 64×64 px are left as they are. | Too small to gain anything. | KEEP | Negligible effect. | — |
| Compress | src/lib/pdf/optimize.ts:271 | Images in Lab, Separation, DeviceN or CalRGB are not compressed. | No converter for those spaces. | KEEP | Correctness: converting spot colours would change print output. | — |
| Compress | src/lib/pdf/optimize.ts:146-160 | JPX, JBIG2, CCITT, 1/2/4-bit non-palette, and palette DCT images are untouched. | Only Flate/DCT 8/16-bit are decoded. | RELAX | Same pdf.js fallback as Extract images (pdf.js decodes JPX with its vendored OpenJPEG). Re-encoding JPX to JPEG often halves the size. | Partly: JPEG 2000 is decoded by pdf.js and re-encoded when JPEG (or lossless) is smaller, as RGB or grey; JPEG 2000 with alpha inside, JBIG2 and CCITT (already small, bilevel) and spot colours stay as they are |
| Compress | src/lib/pdf/optimize.ts:257 | Images with colour-key masks and soft masks (alpha) are kept as they are. | Re-encoding would break exact-colour masks and fringe alpha. | KEEP | Correctness. | — |
| Compress | src/lib/pdf/optimize.ts:48-49 | Images over 192 MB decoded and streams over 64 MB inflated are not recompressed. | Decompression-bomb guard. | KEEP | Crash protection. Could scale with `deviceMemory`, but is not needed. | — |
| Compress to size | src/lib/pdf/targetsize.ts:15-18 | The search range is 30–300 dpi and quality 20–85. Text and vectors are never rasterised, so text-heavy files hit a floor (`targetMissed`). | Keeps the text layer. | RELAX | Add an opt-in "allow rasterising pages" last resort: render pages to JPEG at the found dpi (PDF/A raster code path exists in convert.ts:723) when `targetMissed`. | Done: Turn pages into pictures if needed (allowRaster, off by default): when Compress can't reach the size, every page becomes a JPEG at the best of 150 down to 30 dpi that fits, greyscale at the bottom if allowed, with the text kept as an invisible layer; the image search itself is unchanged |
| Compress to size | src/lib/pdf/targetsize.ts:20 | At most 6 refinement passes after the floor pass, so the result may sit at 70–90% of the target. | Each pass re-encodes every image. | KEEP | Reasonable for time. Could be 8 when the file is under 20 MB. | — |
| Compress to size | src/lib/pdf/targetsize.ts:51 | Decoded-image cache capped at 256 MB. | Memory. | RELAX | `Math.min(1024, memoryBudget()/4)` MB (budget.ts). | Done: a quarter of the device budget, 256 MB to 1 GB |
| Exam kit | src/lib/pdf/examkit.ts:29-37 | The crop is always the **centre**; the face or signature cannot be positioned. | Simplicity. | RELAX | Accept `cropX/cropY` fractions (0–1) and use them for `x0/y0`, or reuse the Scanner corner UI for a crop box. | Done: Part to keep, any of nine positions (examAnchor), for Crop |
| Exam kit | src/lib/pdf/examkit.ts:88-90 | JPEG quality is searched from 10 to 95; below q10 the result is `tooBig`. | JPEG floor. | KEEP | At fixed pixel dims nothing else is lossless-safe. Optional: say "try greyscale" in the tooBig note. | — |
| Exam kit | src/lib/pdf/examkit.ts:125 | Output is always JPEG, with no DPI metadata (some portals check 200/300 dpi in JFIF). | Fixed. | RELAX | Write the JFIF density (bytes 13-17 of the APP0) from a `dpi` option. This is a few bytes of patching; `pad()` already edits segments. | Partly: Resolution written in the file: not set, 200, 300 or Custom… 1–2,400 dpi (JFIF density); output stays JPEG, which portals ask for |

#### Organise, split, impose

| Tool / area | file:line | Limit as the user sees it | Why it exists (your best reading of the code) | Verdict | Suggested fix | Status |
|---|---|---|---|---|---|---|
| N-up | src/lib/pdf/impose.ts:73 | Only 2, 4 or 9 pages per sheet; any other value becomes 2. | Fixed grid table. | REMOVE | WIP accepts any 1–1024 with `gridFor()`. Still needed: tools.ts `nupPages` choices (add 6, 8, 16 plus custom) and run.ts:210 (already `Number(o.nupPages)`, so fine). | Done: 1–1,024 a sheet |
| N-up | src/lib/pdf/impose.ts:56-64,76 | The sheet orientation and grid come from the **first page only**; mixed-size documents get badly fitted cells. | Simplicity. | RELAX | Use the most common page shape (or the largest) instead of `pages[0]`. | Done: the grid follows the most common page shape (impose.ts commonShape); any count and custom paper done |
| N-up / booklet | src/lib/pdf/impose.ts:67 | The margin is fixed at 3% of the short side, with a fixed gutter; there is no margin option. | Fixed constant. | RELAX | Add `margin` (mm) to the options; `m = mm*72/25.4`. | Partly: N-up has a Margin option (automatic, none or custom mm); booklet keeps its margin |
| N-up | src/lib/pdf/impose.ts:84 | Order is always left-to-right, top-to-bottom; there is no column-first or RTL order. | Fixed. | RELAX | Add `order: "rows" \| "columns" \| "rtl"`: compute `c`/`r` accordingly. | Done: Page order across then down, down then across, or right to left (nupOrder) |
| Booklet | src/lib/pdf/impose.ts:102-122 | Only a single saddle-stitch signature, always 2-up. There is no signature size (perfect binding), creep compensation, or duplex short/long-edge choice. | Basic implementation. | RELAX | Add `sheetsPerSignature` (split `bookletOrder` into chunks of 4×k pages), plus `creep` mm (shift x by i·creep). | Partly: Sheets in each signature (all in one, 4, 8 or Custom… 1–1,000), only the last padded; no creep compensation yet |
| Resize | src/lib/pdf/impose.ts:203-205 | Only 5 paper presets; unknown values fall back to A4. Always "fit inside", with no margin and no stretch/fill. | Fixed table. | RELAX | WIP adds custom `"WxHmm"` via `paperSize()`. Still needed: tools.ts custom w/h fields, and a `paperKey()` call in run.ts:226; add a margin option. | Done: custom mm |
| Remove blank | src/lib/pdf/impose.ts:129-133 | 3 fixed sensitivity levels. | Presets. | RELAX | WIP adds `custom` + `inkPercent`. Wire run.ts:218 (`inkPercent: n(o.inkPercent)`) and tools.ts. | Done: custom ink limit |
| Remove blank | src/lib/pdf/impose.ts:136,159 | Judged at 50 dpi with a fixed 4% edge band ignored, so a blank page with a small mark in the margin counts as blank (and the reverse for a page number). | Speed; ignores punch holes. | RELAX | Expose "ignore page edges" as a toggle (0% vs 4%). Keep 50 dpi. | Done: Ignore the page edges switch (blankEdges, on by default); 50 dpi kept |
| Mix | src/lib/pdf/impose.ts:193 | "Reverse" applies to the **second file only**; with 3+ files the others cannot be reversed. | Designed for duplex scans. | KEEP | Fits the purpose. Optionally `reverse` → per-file set. | — |
| Split by size | src/lib/pdf/organize.ts:576 | The minimum part size is 1 KB; one page bigger than the limit stays over it unless compression is allowed. | A page cannot be split. | KEEP | Genuine. | — |
| Split | src/lib/pdf/run.ts:80 | Split works on **one file only** (`files[0]`). | Output naming. | RELAX | Use `each(files, …)` like the other tools; names already carry the stem. | Done: several files in one run, each split the same way; a file the ranges miss is listed as skipped; bookmark parts start with the file name |
| Split by bookmarks | src/lib/pdf/organize.ts:452 | Outline depth capped at 256 (UI max 9). | Recursion guard against malicious outlines. | KEEP | Crash protection. | — |
| Split by bookmarks | src/lib/pdf/organize.ts:724 | Part file names are cut to 120 chars. | File-system safety. | KEEP | Windows path limits. | — |
| Bookmarks (auto) | src/lib/pdf/structure.ts:132 | Heading depth is clamped to 1–6 (UI allows 1–3, tools.ts:475). | HTML heading levels. | RELAX | Raise the UI max to 6 to match the processing clamp. | Done: UI 1–6 |
| Bookmarks (auto) | src/lib/pdf/structure.ts:156 | Bookmark titles are cut to 200 chars. | Readability. | KEEP | Fine. | — |
| Workflows | src/components/Workflows.tsx:288 | Merge can only be the **first** step. | Merge turns N files into one; later steps are per-file. | KEEP | Pipeline semantics. | — |
| Workflows (folder) | src/lib/folder.ts:19,25 | Folder input only picks up `.pdf` files, at most 8 subfolders deep. | The first step is PDF-only (most chainable tools). | RELAX | Filter by the first step's `tool.accept` instead of `/\.pdf$/`; depth 32. | Done: 32 folders deep; the filter stays .pdf because every step a workflow can start with takes PDFs |
| Workflows (link) | src/lib/recipe.ts:14 | A shared recipe link over 8000 base64 chars is rejected as "bad"; the name is cut to 80 chars. | Rejects links this page did not make. | RELAX | Raise to 32,000 (URL fragments in all browsers handle that). Optionally deflate the JSON with `fflate` (already a dependency). | Done: 64,000 |
| Workflows (link) | src/lib/recipe.ts:20-22 | Links carry only plain options: no files, images (watermark image) or passwords. | Privacy by design. | KEEP | Correct. | — |

#### Edit, stamps, page numbers, watermark, header/footer, forms

| Tool / area | file:line | Limit as the user sees it | Why it exists (your best reading of the code) | Verdict | Suggested fix | Status |
|---|---|---|---|---|---|---|
| Page numbers / header-footer | src/lib/pdf/edit.ts:245 | The margin is one of 3 presets (small/normal/large). | Fixed table. | RELAX | WIP adds `marginOf()` that accepts mm. Still needed: tools.ts:395/449 (custom mm number field). run.ts already passes `s(o.margin)`. | Done: custom mm |
| Header / footer | src/lib/pdf/edit.ts:375 | `{page}` is always the physical page number (i+1); there is no "start at" or number style, unlike Page numbers. | Simpler code path. | RELAX | Reuse `formatNumber(n, style)` and add `startAt`, so `{page}` = `startAt + i - skipFirst`. | Done: Start at and Number style, as in Page numbers; {pages} is the last such number |
| Header / footer | src/lib/pdf/edit.ts:166 + 211 | A header with a line break (or a non-Latin script outside the chosen family) is drawn as a **PNG image**, which is not selectable vector text. | `textLine` returns null for `\n`. | RELAX | Split on `\n` and call `drawLabel` per line, as the editor's text item does (edit.ts:584-589). | Kept: the header and footer fields are one line, which is drawn as vector text in the chosen family (with Noto for other scripts); a picture is used only for text no bundled font covers |
| Page numbers / header-footer | src/lib/pdf/edit.ts:339,373 | Font size is silently capped to 80% (numbers) or 40% (header) of the page height minus margins. | Keeps text on tiny pages. | KEEP | Only bites on very small pages. | — |
| Bates | src/lib/pdf/edit.ts:320 | Bates digits are 1–12 (UI also 12). | Number padding. | KEEP | 12 digits covers a trillion pages. | — |
| Roman / letter numbering | src/lib/pdf/edit.ts:221 | Roman numerals stop at 3999 and fall back to digits. | Definition of Roman numerals. | KEEP | Genuine. | — |
| Watermark (text) | src/lib/pdf/edit.ts:455-458 | A text mark larger than 90% of the page (after rotation) is **silently shrunk**, so the font-size slider stops having an effect. | Keeps the mark on the page. | RELAX | Keep it, but add a `note: "markShrunk"` when `k < 1`, or a "fit to page" toggle (default on) that skips the shrink when off. | Kept: a mark larger than the page is shrunk so it stays on it |
| Watermark (position) | src/lib/pdf/edit.ts:495 | Non-tiled marks use a fixed 24 pt inset from the edge; there are no x/y offsets. | Fixed padding. | RELAX | Add `offsetX/offsetY` mm, or reuse `marginOf()`. | Done: Distance from the edge in mm (markInset); x and y move together |
| Watermark (tiling) | src/lib/pdf/edit.ts:419 | Tile spacing is clamped to 50–400% (UI 60–300). | Too-dense tiling explodes the content stream. | KEEP | The UI range is inside it, so there is nothing to change. | — |
| Watermark (text fallback) | src/lib/pdf/common.ts:202 / edit.ts:398 | Text in scripts the font cannot shape becomes a 4× PNG in `700 system-ui` (font choice ignored, not vector). | No shaped font available. | RELAX | `layoutText` + `notoFaceFor` (fonts.ts) already exist for the editor (`fallbackRuns`). Use the same Noto fallback in `textLine` before falling back to PNG. | Done: watermarks and stamps lay text out in the chosen family with Noto for other scripts (edit.ts textLine → layoutText), as real text; the picture is only for characters no bundled font has (tests/e2e.mjs: Hindi, Chinese, Japanese, Russian, Thai, Arabic) |
| Editor text items | src/lib/pdf/edit.ts:586 | Added text is **always Helvetica** (with a Noto fallback); there is no font family, italic, alignment, opacity or wrapping to the box width. | Minimal editor. | RELAX | Pass `it.font` (UI select with the 5 bundled families: arimo/tinos/cousine/carlito/caladea, already used by `fontChoice`) and `maxWidth: w`. Add `italic` and `opacity` to `EditorItem`. | Partly: Font (Helvetica, Arimo, Tinos, Cousine, Noto Sans) and Opacity for text; no italic, alignment or wrapping yet |
| Editor text size | src/components/workspace/Editor.tsx:1013 | Font size is 6–96 pt. | UI clamp. | RELAX | Allow 4–400 (posters and large stamps). Processing has no cap. | Done: 1–999 pt, typed freely |
| Editor colours | src/components/workspace/Editor.tsx:34 | Only 7 fixed swatches; there is no custom colour. | UI simplicity. | REMOVE | Add an `<input type="color">` after the swatches. Processing already accepts any hex (`hexToRgb`). | Done: colour picker beside the swatches |
| Editor highlight | src/components/workspace/Editor.tsx:315 / edit.ts:609 | Highlight is always yellow `#facc15` at 38% opacity. | Fixed. | REMOVE | Use `style.color` when the user picked a colour while the highlight tool is active; make the opacity a slider (`it.opacity ?? 0.38`). | Done: a picked colour is used; opacity stays 38 % |
| Editor shapes | src/lib/pdf/edit.ts:600-606 | The fill colour is the same as the stroke colour; shapes have no opacity. | Single style colour. | RELAX | Add a separate `fill` colour picker and `opacity` on `EditorItem`; pass `opacity`/`borderOpacity` to pdf-lib. | Done: Fill colour picker once Fill is on (it starts as the outline colour) and Opacity 5–100 % for boxes, ellipses, lines and drawings |
| Editor stroke | src/components/workspace/Editor.tsx:1025 | Stroke width is 0.5–12 pt. | UI range. | RELAX | Raise to 0.25–36. | Done: 0.5–48 pt |
| Editor zoom | src/components/workspace/Editor.tsx:654,656,187 | Zoom is 50–300% of a page width capped at 900 CSS px; there is no "fit page" or 400%+. | UI. | RELAX | Range 25–600%, with the `thumbs.ts` `fitScale` fix above so large zoom stays safe; add "fit height". | Done: 10 % to 800 %, Whole page and Page width buttons; past the device's canvas limit the page is drawn at the most that fits and scaled up |
| Editor undo | src/components/workspace/Editor.tsx:90 | Undo history keeps the last 81 states. | Memory (each state is a full item list). | KEEP | Enough for real use. Could be 200, which is cheap since items are small. | — |
| Editor min box | src/components/workspace/Editor.tsx:1095-1098 | A resized item cannot be smaller than 2% of the page. | Keeps handles grabbable. | KEEP | Usability. | — |
| Forms (new fields) | src/lib/pdf/forms.ts:65 | Field font size is auto-set to 7–12 pt (lists ≤11); the user cannot choose. | Avoids pdf-lib auto-size overflow. | RELAX | Add an optional `fontSize` on the field spec; fall back to the current formula. | Done: Size per field, 4–72 pt (text, date, dropdown, list); empty keeps the size that fits the box |
| Signature pad (inks) | src/components/workspace/SignaturePad.tsx:9 | Only 3 ink colours. | UI. | REMOVE | Add `<input type="color">`. | Done: colour picker |
| Signature pad (pen) | src/components/workspace/SignaturePad.tsx:227 | Pen width is fixed at 1.6–4 px (pressure only); there is no thickness choice. | Fixed. | RELAX | Add a thickness slider: `lineWidth = base*(0.6 + p*0.8)` with base 1–8. | Done: Pen thickness 1–20 (4 is the old 1.6–4 px) |
| Signature pad (typed) | src/components/workspace/SignaturePad.tsx:12-20 | Only 3 handwriting fonts, Latin and Latin-Extended only; Devanagari, Arabic, CJK and Cyrillic names fall back to the system "cursive". | Vendored Fontsource subsets. | NEEDS-DEPENDENCY | Fontsource packages for script fonts (e.g. `@fontsource/kalam` (Devanagari), `@fontsource/reem-kufi` or `@fontsource/aref-ruqaa` (Arabic), `@fontsource/marck-script` (Cyrillic), `@fontsource/zhi-mang-xing` (CJK)). Vendored via scripts/vendor.mjs. Interim: fall back to the vendored Noto faces instead of the system cursive. | Not added (no new dependencies in this change) |
| Signature pad (typed) | src/components/workspace/SignaturePad.tsx:122-127 | The typed signature canvas is a fixed 1400×360, so a long name (about 15+ chars at 150 px) is **cut off on the right**. | Fixed canvas. | REMOVE | Measure first: `c.width = Math.ceil(ctx.measureText(name).width) + 80` (set the font, measure, then size and redraw). | Done: canvas sized to the name (≤ 16,384 px) |
| Signature pad (upload) | src/components/workspace/SignaturePad.tsx:150,159 | Uploads are downscaled to 1400 px wide. Light colours (lum >170/215) are made transparent, so a pale-blue or red stamp **loses its colour**, and there is no off switch. | Removes the paper background. | RELAX | Add a "remove background" toggle (default on for signature, off for stamp). Raise to 2000 px. | Done: Keep the background switch; uploads now kept up to 2,400 px on the long side |
| Signature pad (saved) | src/components/workspace/SignaturePad.tsx:139 | Only the last 4 signatures (per kind) are remembered. | localStorage size (data URLs). | KEEP | localStorage is about 5 MB; four PNG data URLs is a safe bound. | — |
| Signature pad (stamp) | src/components/workspace/SignaturePad.tsx:65 | A stamp can only be an uploaded image; it cannot be typed or drawn. | Design choice. | RELAX | Enable the "type" tab for stamps with a box/border style (reuse `typed()` with a sans font + `strokeRect`). | Done: a Type tab for stamps: your lines in bold capitals inside a double border, in any ink colour |

#### Signing, security, redaction, PDF/A

| Tool / area | file:line | Limit as the user sees it | Why it exists (your best reading of the code) | Verdict | Suggested fix | Status |
|---|---|---|---|---|---|---|
| Certificate sign | src/lib/pdf/sign.ts:195,212 | The digital signature is always **invisible** and always on page 1; there is no visible appearance or placement. | Simplest valid signature. | RELAX | `Rect` from a placed editor box (the editor already has placement) with `AP` built from the signer name/date (pdf-lib `drawText` into the existing `apRef` form). | Done: Show the signature on the page (cert.visible): a box with the signer, date, reason and location, under the drawn signature when there is room, else at the bottom right of the last page; upright on turned pages; the signature stays valid PAdES |
| Certificate sign | src/lib/pdf/sign.ts (cms) | No RFC 3161 timestamp and no LTV (OCSP/CRL), so the signature shows "time from signer's clock". | A TSA needs a network call to a third party; CSP is `connect-src 'self'` (privacy). | KEEP | Privacy/CSP. An opt-in TSA would need a CSP change, which is a product decision. | — |
| Certificate sign | src/lib/pdf/p12.ts:43-50 | Only RSA (always SHA-256) and ECDSA P-256/384/521 keys; Ed25519 and RSA-PSS are refused. | WebCrypto plus reader support. | KEEP | Acrobat's support for Ed25519 is poor. | — |
| Protect | src/lib/pdf/password.ts:9 | Password ≤127 bytes (UTF-8). | AES-256 R6 key-derivation limit (spec). | KEEP | Spec limit. | — |
| Protect | src/lib/pdf/security.ts:118 | AES-256 or AES-128 only; there is no RC4 or 40-bit. | RC4 is insecure. | KEEP | Security. | — |
| Redact | src/lib/pdf/security.ts:690 | Boxes are always **black** with no overlay text ("REDACTED", exemption codes such as FOIA (b)(6)). | Fixed. | RELAX | Add `fill` colour and `label` options; draw them in both the PDFium path and the raster path (`ctx.fillStyle = fill`; `fillText(label)`). | Done: Box colour (redactFill) and Text on each box (redactLabel); PDFium still removes what is under each box, the colour and label are painted over it; a label that is a searched text is left off |
| Redact | src/lib/pdf/security.ts:162-189 | Presets are fixed (emails, phones, cards, IBAN, Aadhaar, PAN, SSN, dates); there is no user regex in the quick marks. | Curated, validated patterns. | RELAX | `searchPattern()` already exists; expose a "regex" checkbox in the editor's search (security.ts:269). | Done: Pattern (regular expression) in the editor search; an invalid pattern, or one matching empty text, is refused with a message |
| Redact | src/lib/pdf/security.ts:575-580 | If a searched term survives, the result is refused (`RedactionLeakError`). | Safety guarantee. | KEEP | Privacy-critical. | — |
| PDF/A preflight | src/lib/pdf/pdfa.ts:620 | Files over 50 MB always show the raster options (they are not inspected). | Avoids parsing big files just to show or hide options. | KEEP | It only affects which options are shown. | — |
| PDF/A raster | src/lib/pdf/convert.ts:723,729 | Pages that must be rasterised are JPEG q0.88 at 150/200/300 dpi (UI). | Fixed quality. | RELAX | Allow 400/600 dpi in tools.ts (fitScale protects memory), and use q0.92 at ≥300 dpi. | Partly: dpi now Custom… 72–1,200; JPEG quality fixed |

#### OCR

| Tool / area | file:line | Limit as the user sees it | Why it exists (your best reading of the code) | Verdict | Suggested fix | Status |
|---|---|---|---|---|---|---|
| OCR languages | src/lib/ocr-langs.ts:62 | At most 3 languages at once (`MAX_OCR_LANGS`), enforced in both `LangPicker` and `ocrLangs()`. | Each language is a model download and extra time per page. | RELAX | Raise to 5 with a "slower" hint when there are more than 3. Both `ocrLangs` and tools.ts `max` read the same constant, so it is a one-line change. | Done: 5 |
| OCR skip | src/lib/pdf/ocr.ts:272 | Pages with more than 40 characters of text are **never OCR'd**, so pages with a junk or partial text layer (a scanned page with a typed header) cannot be fixed. | Avoids duplicating real text. | RELAX | Add an `ocrForce` option ("redo pages that already have text"); when it is on, use `todo = all pages` and skip `alreadyThere` filtering only for that run. Wire it through run.ts:111. | Done: Also read pages that already have text (ocrForce); words already in the text layer aren't added twice |
| OCR workers | src/lib/pdf/ocr.ts:291 | At most 4 Tesseract workers (cores/2). | Each worker holds a language model (about 15–40 MB). | RELAX | `Math.min(deviceMemory >= 8 ? 8 : 4, cores/2)`. | Done: six workers on 8 GB devices reading one or two languages; four otherwise |
| OCR resolution | src/lib/pdf/ocr.ts:24 | A page is read at no more than 25 MP (posters are read at below the chosen dpi). | Several copies of the page are held. | KEEP | Memory, and the letter page at 1500 dpi already fits. | — |
| OCR auto-rotate | src/lib/pdf/ocr.ts:~327 | A sideways page is only turned upright when confidence ≥60. | Avoids wrong turns. | KEEP | Correct. | — |
| High-accuracy OCR (Paddle) | src/lib/pdf/ocr.ts:290 / tools.ts `PADDLE_LANGS` | Accurate mode works only for some languages and **one at a time**; with more, it quietly uses Tesseract. | One recognition model per script. | RELAX | Add a note `ocrEngineFallback` when `accurate` is requested but not used, so the user knows. | Done: no quiet switch: High accuracy is offered only while the chosen language can use it (one of PADDLE_LANGS, one at a time), so the option is hidden rather than ignored |
| High-accuracy OCR (Paddle) | src/lib/pdf/paddle-engine.ts:65 | Detection is downscaled to 1600 px on the long side, so small print on large pages (A3/plans at 300 dpi = about 5000 px) is missed. | Speed of the DB detector. | RELAX | Tile: run detection on overlapping 1600-px tiles when `max(w,h) > 2400`, then merge the boxes. Or raise to 2560 with WebGPU. | Done: a page over 2,400 px is read on overlapping 1,280 px tiles of a copy up to 3,200 px, their probabilities joined before the boxes are found, so lines across tile edges stay whole; tests/ocr-accuracy.mjs largePage (A3 at 300 dpi, 4 pt print): 6.0 % → 0.0 % errors, about 3x the time; pages at the 200 dpi default stay untiled |
| High-accuracy OCR (Paddle) | src/lib/pdf/paddle-engine.ts:39 | CPU (wasm) only; there is no WebGPU. | Simplicity. | RELAX | `executionProviders: navigator.gpu ? ["webgpu","wasm"] : ["wasm"]` (onnxruntime-web ships `webgpu`; import `onnxruntime-web/webgpu`). | Left: WebGPU needs device testing |
| High-accuracy OCR (Paddle) | src/lib/pdf/paddle-engine.ts:36 | Single-threaded unless the page is cross-origin isolated. | SharedArrayBuffer needs COOP/COEP. | KEEP | Platform constraint. sw.js already adds the isolation headers for LibreOffice; the same applies here. | — |

#### Office → PDF (in-browser) and HTML → PDF

| Tool / area | file:line | Limit as the user sees it | Why it exists (your best reading of the code) | Verdict | Suggested fix | Status |
|---|---|---|---|---|---|---|
| Office route | src/lib/office/route.ts:32 | "Automatic" never uses LibreOffice on phones, Safari/iOS or devices reporting <4 GB, so it uses the lighter renderer. | LibreOffice needs about 1 GB and a 79 MB download; it does not start in WebKit. | KEEP | Genuine platform/memory limit. "High" fidelity still lets users try on capable non-WebKit devices. | — |
| LibreOffice | src/lib/office/libreoffice.ts:50 | A conversion is abandoned after 120 s + 60 s per MB. | Hang detection. | KEEP | Generous. Crash protection. | — |
| LibreOffice | src/lib/office/libreoffice.ts:7-10 | First use downloads about 79 MB (consent asked once). | Size of LibreOffice wasm. | KEEP | Inherent. | — |
| Light renderer (Excel/CSV) | src/lib/office/topdf.ts:494-495 | Spreadsheets always print on **A4** with a 28 pt margin, shrunk to fit the width; Letter users get A4. | Fixed constants. | RELAX | Pass `pageSize`/`margin` through `officePdf(…, o)` (print.ts already has `PrintOptions.pageSize`); default to Letter for `en-US` / `en-CA` locales. | Partly: Letter where it is the usual paper (US, Canada, Mexico, the Philippines and much of Latin America, from the browser's language), A4 elsewhere; LibreOffice (the default) follows each file's page setup; no paper option, as High fidelity ignores one |
| Light renderer (Excel/CSV) | src/lib/office/html.ts:71 | CSV column widths are clamped to 48–320 px, so long text columns wrap. | Readable layout. | KEEP | Cosmetic and sensible. | — |
| Light renderer (Excel/CSV) | src/lib/office/html.ts:163 | Always "fit all columns to page width" (zoom ≤1); there is no "actual size". | Avoids cut-off columns. | RELAX | Add `fitWidth` toggle; when off, set `zoom=1` and let `slice()` paginate horizontally too. | Kept: the light renderer runs only when LibreOffice can't (or Standard is chosen), and fitting all columns to the width is what keeps a sheet from being cut off; High fidelity prints at the file's own scale |
| Light renderer | src/lib/office/topdf.ts:538 | A single sheet/section is cut off after 2000 pages. | Runaway-loop guard. | RELAX | Raise to 20,000, or add a `truncated` note when it hits the limit. | Done: 5,000 pages a sheet, and a note (res.officeTruncated) says when a sheet was cut off and how to get all of it |
| Light renderer | src/lib/office/topdf.ts:219 | Non-PNG/JPEG images (GIF/WebP/SVG/BMP) are rasterised at ≤2× and ≤2400 px. | Canvas conversion for pdf-lib. | KEEP | Good enough for documents. | — |
| Light renderer / HTML | src/lib/office/html.ts (`blockRemote`) | Remote images, fonts and CSS in HTML/zip input are blocked. | Privacy (CSP `connect-src 'self'`). | KEEP | Privacy by design. A zip upload carries local assets. | — |
| HTML → PDF (static) | src/lib/office/html.ts:614-627 | Paper A4/Letter/A3/A5 only; margin is a preset. | Fixed table. | RELAX | WIP adds Legal, custom `WxHmm` and an mm margin. Wire tools.ts:596. | Done: Legal, custom mm, Custom… margin |
| HTML → PDF (static) | src/lib/pdf/run.ts:294 | One file per run; `hideOverlays` ignored. | Print dialog per page. | RELAX | Loop `each(files, …)` returning multiple `print:true` outputs (PrintResults can already list several). Implement `hideOverlays` with an injected CSS rule (`[class*=cookie],[id*=consent]{display:none}`) in `htmlPage`. | Partly: Hide cookie banners and pop-ups now works in the browser build too (a CSS rule for cookie, consent and chat overlays); still one file a run, as the screen takes a link or one file |
| PDF → PowerPoint | src/lib/pdf/convert.ts:505-511 | Slide size comes from **page 1**; other pages are **stretched non-uniformly** (sx≠sy) to it. | PPTX has one slide size per deck. | RELAX | Keep one slide size, but use `k = min(sx, sy)` for x, y, w and h with centring offsets (letterbox) instead of independent sx/sy. Use `sizing: {type:"contain"}` for the background. | Done: one scale both ways; a page of another shape is fitted whole and centred on the slide (page 1 still sets the slide size) |
| PDF → PowerPoint / Word | src/lib/pdf/convert.ts:507, word.ts:49,158,187 | Fixed render resolution: 144 dpi (`SCALE=2`) for slides/figures/"exact" Word, 115 dpi backgrounds; JPEG 0.85–0.9. | Output size. | RELAX | Add a "image quality: standard/high" option mapping to SCALE 2/4 (with `fitScale`). | Done: Picture quality, Standard (144 dpi) or High (288 dpi, JPEG 0.9–0.92), within the device's canvas limit; crops use the scale each page was actually drawn at |
| PDF → PowerPoint | src/lib/pdf/convert.ts:624 | Pictures smaller than 16×16 pt are not separate picture objects (they stay in the background). | Noise filter. | KEEP | Sensible. | — |
| PDF → Excel | src/lib/pdf/convert.ts:346 | Column width is capped at 60 characters. | Readability. | KEEP | Cosmetic; users can widen columns in Excel. | — |
| PDF → Excel | src/lib/pdf/convert.ts:332 | Sheet name ≤31 chars. | Excel's own limit. | KEEP | Spec. | — |
| Compare export | src/lib/pdf/compare-export.ts:186 / CompareView.tsx:152 | Unchanged runs over 400 chars are abbreviated with "…". | Readability of the report. | KEEP | Only unchanged text. | — |
| Compare view | src/components/workspace/CompareView.tsx:65 | Side-by-side render width is capped at 1800 px. | Memory. | KEEP | Fine for on-screen use. | — |

#### On-device AI (summary, chat, translate, listen)

| Tool / area | file:line | Limit as the user sees it | Why it exists (your best reading of the code) | Verdict | Suggested fix | Status |
|---|---|---|---|---|---|---|
| Chat retrieval | src/lib/ai/chat.ts:127, chunk.ts:14 | An answer sees only the top **4 chunks of ≤120 words** (about 500 words), so questions that need several sections fail. | Small model context. | RELAX | `k = aiModel === "large" ? 8 : 4` (Qwen3-0.6B has a 32k context); `maxWords` 160 for large. | Partly: the large model (32k context) gets the top 8 sources, the small one 4; passages stay at 120 words so one index serves both models |
| Chat answer length | src/lib/ai/chat.ts:135 | Answers stop at 320 new tokens. | Speed on CPU. | RELAX | 320 on wasm/CPU, 768 when the worker reports `webgpu` (worker.ts:60). | Done: 768 new tokens when the model runs on WebGPU, 320 on the CPU |
| Chat memory | src/lib/ai/chat.ts:131 | Only the last 2 Q/A turns are remembered. | Context size. | RELAX | Keep 4 messages for "small", 8 for "large". | Done: the last 4 turns (8 messages) with the large model, 2 with the small one |
| Summary (extractive) | src/lib/ai/extractive.ts:13-17 | Short/medium/long are capped at 3/7/15 sentences **regardless of document length** (a 300-page report also gets 15). | Fixed table. | RELAX | Scale the cap: `max = base + Math.floor(sentences/200)*base` (capped at about 60), or a "detailed" length (share 0.5, max 40). | Done: cap grows with the document (√n), up to 4× |
| Summary (extractive) | src/lib/ai/extractive.ts:20 | Only the 1200 sentences closest to the centroid enter the ranking graph. | O(n²) TextRank. | KEEP | Performance. 1200² is already 1.4 M similarities. | — |
| Summary (extractive) | src/lib/ai/extractive.ts:112 | Sentences >600 chars are never picked. | Excludes run-on extraction garbage. | KEEP | Quality filter. | — |
| Summary (model) | src/lib/ai/summarize.ts:133,146 | The LLM writes 3/5/8 bullet points and only sees the extractive "long" summary (≤15 sentences). | Small context. | RELAX | Feed `large` up to about 40 extractive sentences; points 3/6/12. | Done: the large model writes 3, 6 or 12 points; the extractive summary it reads already grows with the document, up to 60 sentences |
| Summary (model) | src/lib/ai/summarize.ts:141 | The "small" model is English-only; non-English documents fall back without saying so. | SmolLM2 is English. | KEEP | Model limit. The note already records `extractive`/`builtin`. | — |
| Language detection | src/lib/ai/summarize.ts:67, extractive.ts:50 | Language is detected from the first 4,000 / 20,000 chars only. | Speed. | KEEP | Enough for detection. | — |
| Translate (model) | src/lib/ai/translate.ts:85 | Each block gets at most 1024 new tokens, so a very long paragraph (>~3000 chars) is **truncated** in translation. | Bounding generation time. | RELAX | Split units over 1200 chars by sentence (`splitSentences` from extractive.ts) before calling `generate`, then join. | Done: a block over 1,200 characters goes to the model in pieces of whole paragraphs and sentences (a sentence without stops is cut at spaces) and is joined back |
| Translate | src/lib/ai/translate.ts:66,72 | Without Chrome's built-in Translator, only the "large" model can translate. | The small model is English-only. | KEEP | Model limit. | — |
| Listen (TTS) | src/lib/ai/speak.ts:31 | Speech is fed in ≤220-char pieces. | Chrome stops long utterances (bug). | KEEP | Browser bug workaround. | — |
| Model choice | src/lib/ai/models.json | Only SmolLM2-360M, Qwen3-0.6B, MiniLM embeddings. | Download size (about 270–600 MB). | NEEDS-DEPENDENCY | A larger optional model (e.g. Qwen3-1.7B ONNX q4f16, about 1.1 GB) would add a models.json entry plus vendoring. It is gated by `servedModels()`. | Not added (no new dependencies in this change) |

#### Delivery: ZIP, service worker, share target, handoff

| Tool / area | file:line | Limit as the user sees it | Why it exists (your best reading of the code) | Verdict | Suggested fix | Status |
|---|---|---|---|---|---|---|
| "Download all" ZIP | src/components/workspace/Results.tsx:31-41 | The ZIP is built **in memory** with `zipSync` (store-only). Batches near or over 2–4 GB fail (ArrayBuffer / no ZIP64), with no streaming. | Simplicity. | RELAX | Use fflate's streaming `Zip` + `ZipPassThrough`. With `showSaveFilePicker` (Chromium), pipe into `createWritable()`; elsewhere keep `zipSync`, but warn above `memoryBudget()`. | Done: built with fflate's streaming Zip from each file's stream into a list of Blobs (no single array); over 4 GB or 65,535 files is refused with a message, as there is no ZIP64 |
| ZIP | src/components/workspace/Results.tsx:41 | `level: 0` means no compression (fine for PDF/JPG), but Markdown, TXT and DOCX batches stay big. | Speed; PDFs are already compressed. | RELAX | `level: /\.(md\|txt\|csv\|json\|html)$/.test(name) ? 6 : 0` per entry. | Done: text files deflated, PDFs/images stored |
| Share target | public/manifest.webmanifest:28 | Sharing to Nopload from another app accepts PDF, images and DOCX only. PPTX, XLSX, ODT and HTML cannot be shared in, even though tools accept them. | The list was not extended. | REMOVE | Add the pptx/xlsx/odt/ods/odp/csv/html MIME types and extensions to `share_target.params.files[0].accept`. | Done: Office, OpenDocument, RTF, CSV and HTML added |
| Service worker | public/sw.js:28 | Only the last 60 visited pages are kept offline. | Cache size. | KEEP | Tool code and vendor assets are cached separately and unbounded; this only affects page HTML. | — |
| Handoff stash | src/lib/handoff.ts:29 | Files handed between tools or shared in expire after 10 minutes. | Avoids reviving files from an old visit. | KEEP | Privacy: don't keep user files around. | — |
| Resume | src/lib/resume.ts:10 | An interrupted job can only be resumed within 5 minutes. | Same as above. | KEEP | Privacy. | — |
| Extension handoff | src/lib/extension-handoff.ts:25 | Files from the browser add-on are always typed `application/pdf`. | The add-on only sends PDFs. | KEEP | Matches the add-on. | — |

### Option clamps that must change together with tools.ts (UI)

| Option | UI (tools.ts) | Processing | Status |
|---|---|---|---|---|
| `customDpi` (PDF→JPG) | 72–600 (tools.ts:304) | HEAD 72–600 (convert.ts:176); WIP 10–2400 | Raise the UI with the WIP |
| `bookmarkDepth` | 1–3 (tools.ts:475) | 1–6 (structure.ts:132) | The UI is lower than processing; raise the UI to 6 |
| `bookmarkLevel` | 1–9 (tools.ts:140) | ≤256 (organize.ts:452) | Fine |
| `tileSpacing` | 60–300% (tools.ts:414) | 50–400% (edit.ts:419) | Fine |
| `batesDigits` | 1–12 | 1–12 (edit.ts:320) | Fine |
| Watermark `fontSize` | 8–160 pt (tools.ts:408) | shrunk to ≤90% of the page (edit.ts:455) | Add a note when shrunk |
| `nupPages` | "2","4","9" (tools.ts:162) | HEAD 2/4/9; WIP 1–1024 | Add choices with the WIP |
| `blankLevel` | strict/normal/lenient (tools.ts:178) | WIP adds custom + inkPercent | run.ts:218 must pass `inkPercent` |
| compress `level` | 3 presets (tools.ts:206) | WIP adds custom dpi/quality | run.ts:98 must pass dpi/quality |
| PDF→JPG quality | none | WIP `quality` | run.ts:131 must pass it |
| page numbers / header `margin` | presets (tools.ts:395/449) | WIP accepts mm | the UI needs a custom mm field |
| htmlToPdf `pageSize`/`margin` | presets (tools.ts:596) | WIP accepts `WxHmm` and mm | the UI needs custom fields |
| resize `pageSize` | presets | WIP accepts `WxHmm` | the UI plus `paperKey()` in run.ts:226 |
| Editor font size | 6–96 (Editor.tsx:1013) | none | UI-only clamp |


## C. The kit (src/lib/kit, src/components/kit)

### How the generic UI enforces limits (read this first)

- `rg()` → `<input type="range" min max>` (KitWorkspace.tsx:241). **Hard limit**: the browser clamps the value; there is no way to type past `max`.
- `nm()` → `<input type="number" min max>` (KitWorkspace.tsx:249) with `onChange={… +e.target.value}`. **Soft limit**: nothing clamps; the spinner stops at `max` and the field turns `:invalid`, but a typed 50000 reaches `run()` unchanged. Only a few tools re-clamp in code (listed below). So most `nm()` rows are "the hint is too low / the spinner stops", not a hard wall.
- `sel()` → `<select>` (KitWorkspace.tsx:235). **Hard limit**: only listed choices.
- Custom screens use their own `<input type=range>` / `<select>`, also hard.

Verdict key: REMOVE (arbitrary, drop it) · RELAX (raise, or make adjustable) · KEEP (real platform / spec / crash / privacy limit) · NEEDS-DEPENDENCY (npm package named).

---

### 1. Workspace shell (KitWorkspace.tsx, DropAnything.tsx)

| Tool (slug or screen) | file:line | Limit as the user sees it | Why it exists | Verdict | Suggested fix | Status |
|---|---|---|---|---|---|---|
| every `rg()` option | KitWorkspace.tsx:241 | Slider stops at `max`; no typed value | Plain range input | RELAX | Add a small number box next to every slider that accepts values past `max` (see Systemic fix S1), except for the semantic ranges in section 14 | Done: S1 |
| every `sel()` option | KitWorkspace.tsx:235 | Only preset values | Plain select | RELAX | Add `custom?: "number" \| "text" \| "size"` to the select Opt type; render a "Custom…" option that reveals an input (S2) | Done: S2 (`own()`, applied to the selects named in the S2 list) |
| every `nm()` option | KitWorkspace.tsx:249 | Spinner stops at `max`, field shows invalid styling past it, so users believe they are capped | `max` passed straight to the input | RELAX | Drop `max` from the DOM for non-semantic number fields (keep it as a "recommended" hint text), or keep it and say "up to N recommended" (S3) | Done: S3 |
| any tool returning `table` | KitWorkspace.tsx:326 | Only the first 2,000 rows are drawn; header still says "N rows" with no hint | DOM size | RELAX | Keep the 2,000-row render cap but add "showing first 2,000 of N; CSV has all" and a "Show more" button like CsvStudio | Partly: the header now says the first 2,000 are shown and Copy/CSV have all; no Show more yet |
| any tool returning `files` | KitWorkspace.tsx:446 | Only the first 60 image thumbnails are previewed | Memory / object URLs | KEEP | Fine as is (list below still shows all); maybe add "+N more" text | — |
| any tool returning `files` | KitWorkspace.tsx:444 | "All as ZIP" builds the whole zip in memory with `zipSync` (level 0) | Simplicity | RELAX | Use fflate's streaming `Zip` + `ZipPassThrough` into a Blob array so multi-GB results zip without one giant Uint8Array. Also: duplicate names overwrite each other in `entries` (bug) | Done: All as ZIP streams through lib/zipstream.ts (no single array); over 4 GB or 65,535 files gives a message |
| any `text` output | KitWorkspace.tsx:385 | Result textarea grows to 22 rows max | Layout | KEEP | Resizable already | — |
| single-file tools | KitWorkspace.tsx:77, 172 | Extra dropped files are silently ignored (`slice(0, 1)`) | `input: "file"` | KEEP | Maybe a one-line notice "only the first file is used" | — |
| Drop Anything handoff | DropAnything.tsx:32 | Text files ≥ 4 MB are not pre-loaded into text tools (they open empty) | Avoid freezing the textarea | RELAX | Raise to ~20 MB, or still hand off and show a "large text, loading…" notice; textarea handles 10–20 MB | Done: text up to 20 MB is handed over |

### 2. Images (src/lib/kit/images.ts, lib/img.ts)

| Tool | file:line | Limit as the user sees it | Why | Verdict | Suggested fix | Status |
|---|---|---|---|---|---|---|
| all `im()` tools (fmt option) + conv tools | images.ts:12, 54 | "Save as" only Same/PNG/JPG/WebP (no AVIF/GIF/BMP/ICO there) | Kept short | RELAX | Reuse the image-converter list (AVIF where supported, BMP, GIF) in `fmtOpt` | Done: Save as offers the Image Converter's list (AVIF where the browser writes it, GIF, BMP, ICO) |
| quality slider (all) | images.ts:13, 54, 217, 237 | 0.1–1 | Encoder quality range | KEEP | Semantic bound (0–1). Optional: allow 0.01 min | — |
| image-converter | images.ts:217 | No TIFF/HEIC/SVG/PDF output | Browser encoders | NEEDS-DEPENDENCY | TIFF out: `utif2` is already a dependency (UTIF.encodeImage) → actually RELAX for TIFF; HEIC out needs `libheif-js` encoder build (current dep is decode-only) | Not added (no new dependencies in this change) |
| png-to-ico / image-converter ico / encode() | lib/img.ts:60 | ICO holds only 16/32/48/64 px | Hard-coded size list | RELAX | Add 128 and 256 (PNG-in-ICO supports 256; `ico()` already writes 0 for ≥256); let favicon/ico tools pick sizes | Done: ICO holds 16 to 256 px, every standard size up to the picture's own |
| favicon-generator | images.ts:499 | favicon.ico only 16/32/48; PNG set fixed (16, 32, 180, 192, 512) | Common set | RELAX | Add a "Extra sizes" text field (comma list) and 64/128/256 in the ico | Done: favicon.ico 16 to 256 on request, and More PNG sizes (8–2,048 px) |
| image-resizer | images.ts:179 | pct 1–1000 %, w/h/long 1–20000 px | nm hints (soft) | RELAX | Fine since soft; real ceiling is canvas area (~16k×16k / 268 MP in Chrome). Show an error when `w*h > 268e6` instead of a blank canvas | Done: the field no longer stops at max (S3) |
| image-compressor / compress-image-to-kb maxw | images.ts:237, 238 | 0–20000 px | soft hint | KEEP | soft already | — |
| compress-image-to-kb | images.ts:238, lib/img.ts:83-91 | Target 2–20000 KB (soft). Quality search 0.05–0.95; gives up after 6 down-scales (to ~26 %) and silently returns a file that may still be over target | Bounded search | RELAX | Report "could not reach X KB" when final blob > target; allow more scale rounds; PNG target via colour quantisation | Done: the field no longer stops at max (S3) |
| crop-image | images.ts:202, 250 | Aspect list of 9 ratios; free mode only in % (no pixel box) | Preset list | RELAX | Add "Custom ratio" (two numbers) and a pixel mode (x, y, w, h px) | Partly: Custom… added to its select (S2); any other part needs per-tool code |
| crop-image (free) x/y/w/h | images.ts:250 | 0–100 % | Percent of image | KEEP | Semantic (see §14) | — |
| rotate-image deg | images.ts:257 | −180…180 | Angle | KEEP | Semantic; full circle covered | — |
| image-upscaler | images.ts:264 | Scale only 2×/3×/4× | Preset | RELAX | Add Custom… (number, e.g. 1.5×–8×), warn above ~268 MP | Partly: Custom… added to its select (S2); any other part needs per-tool code |
| image-upscaler | images.ts:264 | "Enlarger" is bicubic + sharpen, no real super-resolution | No ML model | NEEDS-DEPENDENCY | `onnxruntime-web` is already present; needs a Real-ESRGAN/Swin2SR ONNX model (e.g. via `@huggingface/transformers` image-to-image) | Not added (no new dependencies in this change) |
| image-upscaler sharpen | images.ts:264 | 0–1 | arbitrary | RELAX | slider + typed up to 3 (convolve handles any amount) | Done: typed value beside the slider (S1) |
| square-image pad | images.ts:265 | 0–30 % | Padding share | RELAX | Allow typed up to 45 % (50 % = zero-size image, so bound <50) | Partly: typed values stop at the slider's end where that end is a real bound (KitWorkspace typedRange) |
| square-image size | images.ts:265 | 0–8000 px (soft) | hint | KEEP | soft | — |
| add-padding-to-image | images.ts:272 | 0–4000 px each side (soft) | hint | KEEP | soft | — |
| passport-photo-maker | images.ts:273 | 5 fixed photo sizes, 300 DPI fixed, sheets 4×6/A4 only | Preset list | RELAX | Add "Custom (w × h mm)" and DPI select with custom (300/600); add Letter and 5×7 sheets; zoom slider 1–2 → typed up to 4 | Partly: Custom… added to its select (S2); any other part needs per-tool code |
| passport-photo-maker up | images.ts:273 | Move up −30…30 % | arbitrary | RELAX | typed −50…50 | Done: typed value beside the slider (S1) |
| adjust-image | images.ts:288 | exp/b/c/s/vib/temp/tint −100…100, hue ±180, gamma 0.2–3 | Percent semantics | KEEP (b, c, h) / RELAX (s, vib, temp, tint, exp, gamma) | Saturation/vibrance/warmth/tint/exposure work past ±100 (math is unbounded); allow typed ±300. Contrast is clamped at 0.99 in code (images.ts:60) so ±100 is the real end; gamma typed 0.05–10 | Done: typed value beside the slider (S1) |
| image-filters amt | images.ts:289 | Strength 0–1 | Mix ratio | KEEP | Semantic (mix past 1 extrapolates; could allow up to 2 as "boost", optional) | — |
| blur-image r | images.ts:293 | 1–60 px | arbitrary | RELAX | Typed up to 500 (boxBlur is O(n) per pass, cost independent of radius) | Done: typed value beside the slider (S1) |
| sharpen-image amt | images.ts:294 | 0.1–2 | arbitrary | RELAX | typed up to 5 | Done: typed value beside the slider (S1) |
| pixelate-image size | images.ts:295 | 2–120 px | arbitrary | RELAX | typed up to 1000 (or % of width) | Partly: typed values stop at the slider's end where that end is a real bound (KitWorkspace typedRange) |
| pixelate-image box | images.ts:295 | 0–100 % box | percent | KEEP | Semantic; also add multiple boxes → already in Redact screen | — |
| posterize-image levels | images.ts:301 | 2–16 | arbitrary | RELAX | typed up to 128 (256 = no-op) | Done: typed value beside the slider (S1) |
| threshold-image t | images.ts:303 | 1–254 | 8-bit range | KEEP | Semantic | — |
| vignette-image amt/size | images.ts:309 | 0–1 / 0.1–1 | alpha / radius share | KEEP (amt) / RELAX (size → typed up to 2) | | Done: size typed 0.01–1.6 (past 1.6 the inner edge passes the outer); strength stays 0–1 |
| add-noise-to-image amt | images.ts:310 | 1–100 | arbitrary | RELAX | typed up to 255 | Partly: typed values stop at the slider's end where that end is a real bound (KitWorkspace typedRange) |
| tint-image amt | images.ts:311 | 0–1 | globalAlpha | KEEP | Semantic | — |
| color-blind-image-simulator sev | images.ts:322 | 0.1–1 | severity | KEEP | Semantic | — |
| add-border-to-image w / r | images.ts:324 | 1–300 px / 0–200 px | arbitrary | RELAX | typed up to 2000 px (or add a "% of width" unit option) | Partly: the slider takes a typed value (S1); the rest needs per-tool code |
| rounded-corners r | images.ts:330 | 0–50 % | 50 % = ellipse | KEEP | Semantic | — |
| circle-crop rw | images.ts:331 | ring 0–20 % | arbitrary | RELAX | typed up to 45 % | Done: Keep: the centre, an edge or a corner |
| circle-crop | images.ts:332 | Always centre crop of the short side, no position | simple | RELAX | Add anchor (POS) or x/y offset | Done: Keep: the centre, an edge or a corner |
| screenshot-beautifier | images.ts:337 | pad 0–25 %, radius 0–60 px, 5 gradient presets, canvas Fit/16:9/1:1/4:5 | presets | RELAX | radius typed up to 300; add custom 2-colour gradient (2 `col`), add Custom ratio and 9:16, 4:3 | Done: Your two colours with a direction, 9:16 and 4:3 canvases (and your own W:H); radius typed up to 600 px |
| device-mockup | images.ts:352 | 4 generic frames; no real device models | drawn frames | KEEP | Design choice (real device art = asset licensing) | — |
| image-shadow | images.ts:361 | blur 0–150, offset ±100, radius 0–100 px | arbitrary | RELAX | typed up to 1000 px each; op stays 0–1 | Partly: typed values stop at the slider's end where that end is a real bound (KitWorkspace typedRange) |
| image-watermark | images.ts:363 | size 1–30 % of width, op 0.05–1, angle ±90, one fixed font (system-ui 700) | presets | RELAX | size typed up to 100 %; angle full ±180; add font select (bundled Noto/Arimo/Caveat…) with Custom family name; tile spacing option | Partly: the slider takes a typed value (S1); the rest needs per-tool code |
| logo-watermark | images.ts:372 | logo 3–60 %, margin 0–20 % | arbitrary | RELAX | size typed up to 100 %; op stays ≤1 | Partly: typed values stop at the slider's end where that end is a real bound (KitWorkspace typedRange) |
| add-text-to-image | images.ts:373 | size 1–30 %, weight 400/600/800 only, one font, box opacity fixed 0.65 | presets | RELAX | size typed up to 100 %; weight 100–900 or Custom; add font select + Custom family; box opacity slider | Partly: Custom… added to its select (S2); any other part needs per-tool code |
| meme-generator | images.ts:388 | size 3–20 %; Impact only | preset | RELAX | size typed up to 40 %; font select | Partly: the slider takes a typed value (S1); the rest needs per-tool code |
| image-caption | images.ts:396 | size 1–15 %; align centre/left only | preset | RELAX | typed up to 30 %; add right | Partly: the slider takes a typed value (S1); the rest needs per-tool code |
| remove-background | images.ts:402 | tol 1–80, feather 0–6; solid-colour keying only (no subject segmentation) | Colour distance (80 ×4.42 ≈ 354 of 441 max) | KEEP (tol ≤100) / RELAX (feather → typed 30) / NEEDS-DEPENDENCY (AI cut-out) | AI background removal: `@huggingface/transformers` + RMBG-1.4/BiRefNet ONNX model (transformers and onnxruntime-web already in deps; only the model is missing) | Partly: tolerance typed to 100 (all colour distances), soften edge typed to 60; AI cut-out needs a model |
| signature-cleaner t | images.ts:403 | ink threshold 50–230 | luminance | RELAX | full 1–254 (semantic end 255) | Done: ink threshold typed 1–254 |
| make-color-transparent / trim-image tol | images.ts:418, 420 | 0–80 | colour distance | KEEP | ≤100 is the semantic end (100×4.42 ≥ 441); allow 0–100 | — |
| trim-image m | images.ts:420 | margin 0–500 px (soft) | hint | KEEP | soft | — |
| combine-images gap | images.ts:430 | 0–200 px | arbitrary | RELAX | typed up to 2000 | Done: a Grid direction with any number of columns |
| combine-images | images.ts:430 | Only one row or one column; no grid | scope | RELAX | Add "Grid (N columns)" mode or point to photo-collage | Done: a Grid direction with any number of columns |
| photo-collage | images.ts:441 | cols 0–10 (soft), cell 100–2000 px (soft), shapes 1:1/4:5/16:9, gap 0–80, radius 0–100 px; always JPEG out | presets | RELAX | gap/radius typed past max; add 3:2, 2:3, 9:16 and Custom ratio; add Save-as select (PNG keeps rounded corners on transparent) | Partly: Custom… added to its select (S2); any other part needs per-tool code |
| contact-sheet | images.ts:449-452 | cols 1–12, thumb 60–800 (soft); file names truncated to fit; JPEG only; single page | layout | RELAX | Add "Rows per page" → multi-page PDF/zip for big sets | Done: the field no longer stops at max (S3) |
| split-image | images.ts:455 | cols/rows 1–20 (soft) | hint | KEEP | soft; fine | — |
| sprite-sheet-generator | images.ts:460 | cols 0–50, pad 0–50 (soft) | hint | KEEP | soft | — |
| gif-maker | images.ts:468 | width 16–1600 px (soft), delay 20–10000 ms, loops 0–100 (soft); one frame time for all | hint | RELAX | Per-frame delay list (textarea); max width soft already. GIF min delay 20 ms is a real player limit → KEEP the 20 | Done: the field no longer stops at max (S3) |
| gif-to-frames / gif-speed-changer | images.ts:204, 209 | Only the first 300 frames are read (silently) | Memory: every frame kept as ImageBitmap | RELAX | Replace the fixed 300 with a pixel budget (e.g. frames × w × h ≤ 1.5 G px) and say "first N of M frames" when truncated | Done: every frame that fits in a third of the device's memory budget (300 at least), with a note when the file has more |
| gif-to-frames / gif-speed-changer | images.ts:205-206 | Needs ImageDecoder (Chromium only); Firefox/Safari error | Browser API | NEEDS-DEPENDENCY | `gifuct-js` (GIF) fallback; APNG via `upng-js` | Not added (no new dependencies in this change) |
| gif-speed-changer speed | images.ts:484 | 0.1–5× | arbitrary | RELAX | typed up to 20× (delay floor of 20 ms already guards it) | Done: typed value beside the slider (S1) |
| gif-speed-changer w | images.ts:484 | 0–1600 (soft) | hint | KEEP | soft | — |
| app-icon-generator | images.ts:508 | Fixed iOS/Android size list; no watchOS/macOS/adaptive-icon foreground | preset | RELAX | Add macOS (16–1024 @1x/@2x), watchOS, Android adaptive foreground/background, and an "Extra sizes" field | Done: iOS, Android, Android adaptive layers (foreground at 66 % and background), the macOS iconset, watchOS, and Extra sizes 8–4,096 px, in any mix |
| placeholder-image | images.ts:515 | w/h 1–8000 (soft) | hint | KEEP | soft | — |
| change-image-dpi | images.ts:146, 532 | JPG/PNG only (TIFF/WebP error); DPI 1–2400 (soft) | Header writers for JFIF/pHYs only | RELAX | 16-bit field allows up to 65535 → raise hint; TIFF via `utif2` (already a dep) | Done: the field no longer stops at max (S3) |
| image-histogram | images.ts:556 | Computed on a ≤800 px-wide downsample | speed | KEEP | statistically fine | — |
| image-to-base64 | images.ts:539 | `<img>` snippet shows only first 60 chars of the data URI | readability | KEEP | full URI is in the first text block | — |
| image-to-ascii w | images.ts:562 | 20–300 chars (soft) | hint | KEEP | soft | — |
| compare-images tol | images.ts:546 | 0–120 | per-channel diff | RELAX | allow 0–255 (semantic end) | Done: typed to 255 |
| edge-detection k / t | images.ts:570 | 0.5–5 / 0–120 | arbitrary | RELAX | k typed up to 20; t up to 255 | Partly: typed values stop at the slider's end where that end is a real bound (KitWorkspace typedRange) |
| photo-to-sketch r / dark | images.ts:582 | 1–40 / 0.5–3 | arbitrary | RELAX | typed r up to 200, dark up to 6 | Done: typed value beside the slider (S1) |
| halftone-generator cell / angle | images.ts:592 | dot 3–60 px / 0–90° | angle period is 90° | RELAX (cell → typed 300) / KEEP (angle) | | Done: dot size typed to 600 px (the shared 10× rule); angle stays 0–90°, its period |
| solarize-image t | images.ts:613 | 0–255 | 8-bit | KEEP | Semantic | — |
| colorize-image amt | images.ts:614 | 0–100 % | mix | KEEP | Semantic | — |
| green-screen-remover | images.ts:623 | Screen green/blue only; tol 5–100, soft 0–100 | presets | RELAX | Add "Pick a colour" (col) like remove-background; ranges are semantic % | Done: Pick a colour keys out any screen colour by chroma distance; tolerance and softness as before |
| pixel-art-converter | images.ts:633 | px across 8–512 (soft), scale 1–40 (soft), palettes 4/8/16/32/GB/BW | presets | RELAX | Add Custom colour count (2–256) and "Custom palette" textarea of hex colours | Done: the field no longer stops at max (S3) |
| window-frame pad | images.ts:654 | 0–20 % | arbitrary | RELAX | typed up to 40 % | Partly: typed values stop at the slider's end where that end is a real bound (KitWorkspace typedRange) |
| background-generator | images.ts:668 | 6 fixed sizes; seed 1–999 (soft) | preset | RELAX | Add "Custom (w × h)" with two number fields; seed soft already | Partly: Custom… added to its select (S2); any other part needs per-tool code |
| text-favicon | images.ts:679-680 | Text cut to first 3 characters; size 30–95 % | favicon legibility | KEEP (chars) / KEEP (size ≤100) | Could allow 4 chars; mostly a design choice | — |
| Photo Editor screen | custom/PhotoEditor.tsx:13 | Warmth/Tint ±50, Blur 0–40, Sharpen 0–100, Vignette 0–100 | slider list | RELAX | Warmth/Tint to ±100 (same `adjust()` as adjust-image); Blur typed up to 200 | Done: Warmth and Tint ±100; every slider has a typed field, Blur typed to 200 |
| Photo Editor screen | custom/PhotoEditor.tsx:176 | Brush 1–120 px | arbitrary | RELAX | typed up to 500 | Done: brush typed up to 500 px |
| Photo Editor screen | custom/PhotoEditor.tsx:185 | Quality 40–100 | arbitrary floor | RELAX | 10–100 (encoder accepts it) | Done: quality 10–100 |
| Photo Editor screen | custom/PhotoEditor.tsx:15 | Crop ratios Free/1:1/4:5/3:2/4:3/16:9/9:16 | preset | RELAX | Add 2:3, 3:4, 21:9 and Custom ratio fields | Done: 2:3, 3:4 and 21:9 added, and your own width:height |
| Photo Editor screen | custom/PhotoEditor.tsx:57 | Preview works on a ≤1400 px copy (export is full size) | speed | KEEP | correct design | — |
| Photo Editor screen | custom/PhotoEditor.tsx | No text tool, no straighten angle | scope | RELAX | Add text and free-angle rotate (rotate-image code exists) | Done: a Text tool (click to place; five fonts, size 8–2,000 px, colour, bold, outline) and Straighten, any angle from −45° to 45°, enlarged so no blank corners show; both are undone like the other steps |
| Redact Image screen | custom/ImageRedact.tsx:107 | Pixelate/blur strength fixed (cell = box/14 or /10, min 6 px); rectangles only | simple | RELAX | Add a "Strength" slider driving `cell`; freehand/ellipse optional. Note: weak blur on small boxes can be reversible, so keep a floor (privacy) | Partly: a Strength slider (1–10) for pixelate and blur, never under 6 px cells or over 24 across; still rectangles only |

### 3. PDF extras (src/lib/kit/pdf.ts, lib/typeset.ts, custom/PdfSlideshow.tsx)

| Tool | file:line | Limit as the user sees it | Why | Verdict | Suggested fix | Status |
|---|---|---|---|---|---|---|
| pdf-image-extractor | pdf.ts:137-139 | Only JPEG, JPX and 8-bit RGB/Gray Flate images are saved; CMYK, indexed, 1-bit, JBIG2, CCITT, masks are "skipped" | Raw stream decoding only | RELAX | Fall back to pdf.js (`pdfjs-dist`, already a dep): walk `page.getOperatorList()` for `paintImageXObject` and read the decoded `page.objs` bitmaps for anything skipped | Done: uses the Extract images code: JPEGs byte for byte, everything else (JPEG 2000 and JBIG2 through pdf.js, CMYK, palettes, 1-bit, 16-bit, Lab, soft masks as alpha) as PNG, each picture once |
| pdf-image-extractor | pdf.ts:137 | Images ≥ 60 MP skipped | Memory guard (ImageData) | KEEP | Crash protection | — |
| pdf-size-analyzer | pdf.ts:157 | "Largest images" lists top 10 only | Brevity | RELAX | Show top 50 or all (table already scrolls) | Done: the 25 largest images |
| pdf-inspector | pdf.ts:64 | /Encrypt is searched in the tail and first 200 KB only | Speed | KEEP | Fine heuristic; pdf.js also reports | — |
| duplicate-pdf-pages | pdf.ts:169 | Copies 2–50 (soft) | hint | KEEP | soft | — |
| insert-blank-pages | pdf.ts:175 | 1–20 each time (soft) | hint | KEEP | soft | — |
| bates-numbering | pdf.ts:194-201 | Helvetica only: non-ASCII prefix/suffix become "?"; colour always black; margin fixed 18 pt; 5 positions | Standard-14 font | RELAX | Embed a bundled font (Arimo/Noto via `lib/pdf/fonts` `layoutText`, as typeset does); add colour, margin and font-size options (size nm soft) | Done: the field no longer stops at max (S3) |
| add-date-to-pdf | pdf.ts:211-218 | 4 date formats; English month names; font size fixed 11 pt; margin 28 pt; ASCII only | Presets + Helvetica | RELAX | Add "Custom format" (e.g. `dd MMM yyyy`) using a tiny formatter or `Intl.DateTimeFormat`, size and margin options, bundled font | Partly: Custom… format (d, dd, m, mm, MMM, MMMM, yy, yyyy, EEE, EEEE), text size 4–96 pt and distance from the edge; month names stay English and the font Helvetica |
| pdf-margins | pdf.ts:226 | Margin 0–200 mm, binding 0–100 mm (soft) | hint | KEEP | soft | — |
| text-to-pdf / markdown-to-pdf | pdf.ts:247, 254, lib/typeset.ts:112 | Paper A4/Letter/Legal/A5 only | preset | RELAX | Add A3, B5, Tabloid and "Custom (w × h mm)"; landscape toggle | Done: A3 and a Custom… W x H in mm (50–2,000 mm) |
| text-to-pdf | pdf.ts:247 | Fonts: Sans/Serif/Mono (Arimo/Tinos/Cousine) | bundled fonts | RELAX | Add the other bundled families (Noto Sans, Carlito, Caladea, Caveat…) | Already open: all three bundled families (Arimo, Tinos, Cousine) are offered; the others named aren't bundled |
| markdown-to-pdf | pdf.ts:254 | Body font Sans/Serif only | preset | RELAX | Same list as text-to-pdf | Done: Monospace added, so all three bundled families; the others named aren't bundled |
| text-to-pdf / markdown-to-pdf size, margin | pdf.ts:247, 254 | size 6–32 / 7–20 pt, margin 5–50 mm (soft) | hint | KEEP | soft | — |
| markdown-to-pdf | lib/typeset.ts:25 | h4–h6 render as h3 | 3 heading styles | RELAX | Add h4–h6 styles | Done: h4, h5 and h6 have their own sizes |
| markdown-to-pdf | lib/typeset.ts:8-12 | Inline **bold**, *italic*, `code` and links are flattened to plain text; images dropped to "[alt]"; links not clickable | Simple typesetter | RELAX | Carry inline runs (bold/italic) to `layoutText`, add link annotations with pdf-lib | Done: **bold**, *italic* (slanted), `code` (monospace on a tint), ~~strikethrough~~ and links (blue, underlined, clickable for http, https and mailto; bare URLs too) inside headings, paragraphs, lists and quotes; images still print as [alt] |
| pdf-slideshow screen | custom/PdfSlideshow.tsx:70, 154 | Thumbnails (and the "start here" grid) only for the first 500 pages | Memory (data-URL thumbs) | RELAX | Lazy-render thumbs with IntersectionObserver; drop the cap | Done: every page is in the grid; thumbnails for the first 2,000, then page numbers |
| pdf-slideshow screen | custom/PdfSlideshow.tsx:139 | Auto-advance 3/5/10/15/30/60 s | preset | RELAX | Add Custom… seconds | Done: advance every any number of seconds (SecondsField) |

### 4. Data (src/lib/kit/data.ts, lib/chart.ts, lib/csv.ts, custom/CsvStudio.tsx)

| Tool | file:line | Limit as the user sees it | Why | Verdict | Suggested fix | Status |
|---|---|---|---|---|---|---|
| all CSV tools delimiter | data.ts:20 | Detect / , / Tab / ; / \| only | preset | RELAX | Add Custom… (any single character or string) | — |
| csv-delimiter-converter | data.ts:189 | Output ; , Tab \| only | preset | RELAX | Custom… | — |
| json-to-csv | data.ts:122 | Output , Tab ; only | preset | RELAX | Custom… | Done: Custom… on the select (S2) |
| json-studio / json-formatter / json-formatter-dev | data.ts:102, 111; developer.ts:511 | Indent 2 / 4 / Tab | preset | RELAX | Custom… number (1–8) | Done: Custom… number of spaces (0–10, JSON.stringify's own limit) |
| csv-profile (column summary) | data.ts:34 | Top value cut to 24 chars | table width | KEEP | cosmetic | — |
| csv-validator | data.ts:193 | Bad-row preview cut to 80 chars | table width | KEEP | cosmetic | — |
| csv-chart | data.ts:133, lib/chart.ts:12 | Chart fixed 840 × 460 px, SVG only; 8-colour palette repeats; x labels cut to 18 chars; series legend 150 px apart | Fixed layout | RELAX | Add width/height options, PNG export (render SVG to canvas), longer labels with wrap | Partly: width and height 240–8,000 px, and series legends wrap; still SVG only, 8 colours, labels cut at 18 |
| csv-chart (pie/donut) | lib/chart.ts:28 | Legend lists only the first 14 slices | Fits 460 px | RELAX | Group the tail into "Other", or grow H with the legend | Done: the legend takes as many rows as the height fits and the smallest slices past that become one Other slice |
| csv-chart bins | data.ts:133 | 2–60 (soft) | hint | KEEP | soft | — |
| statistics-calculator | data.ts:248 | Histogram auto bins 4–12 | auto | RELAX | Add a bins option (soft nm) | Done: the field no longer stops at max (S3) |
| frequency-table | data.ts:260 | Chart shows top 30 values (table has all) | chart width | KEEP | fine; say "top 30" in a note | — |
| excel-to-csv | data.ts:222 | .xlsx only (no .xls, .ods, .xlsb); dates lose their time part | exceljs reads xlsx only; `toISOString().slice(0,10)` | NEEDS-DEPENDENCY / RELAX | `xlsx` (SheetJS) for .xls/.ods/.xlsb; keep the time when non-midnight | Partly: a date with a time of day now keeps it (2024-03-05 14:30:00), formula results and rich text read as text; .xls, .ods and .xlsb need a reader this change doesn't add |
| csv-split-file | data.ts:215 | Rows per file ≥1, no max | — | KEEP | — | — |
| percentile-calculator p | data.ts:250 | 0–100 (soft) | semantic | KEEP | Semantic (do not raise) | — |
| CSV Studio screen | custom/CsvStudio.tsx:52 | Column types guessed from the first 2,000 rows | speed | KEEP | sampling; could re-check on sort | — |
| CSV Studio screen | custom/CsvStudio.tsx:80 | Column panel shows top 8 values | layout | RELAX | "Show all" toggle | Done: Show more lists every value, 50 at a time |
| CSV Studio screen | custom/CsvStudio.tsx:30, 164 | 200 rows, "Show more" adds 1,000 at a time | DOM | KEEP | already pageable | — |

### 5. Developer (src/lib/kit/developer.ts, custom/HttpClient.tsx, custom/Playground.tsx)

| Tool | file:line | Limit as the user sees it | Why | Verdict | Suggested fix | Status |
|---|---|---|---|---|---|---|
| regex-tester | developer.ts:372 | Only the first 2,000 matches highlighted / listed | DOM | RELAX | Count all matches, render first 2,000 and say "N more" | Done: up to 100,000 matches counted and listed (Copy and CSV have them all), 5,000 highlighted |
| unicode-inspector | developer.ts:465 | Only the first 2,000 characters inspected | DOM | RELAX | Same: count all, note truncation (table already caps at 2,000 rows anyway) | Done: up to 100,000 characters |
| regex-match-extractor group | developer.ts:384 | 0–20 (soft) | hint | KEEP | soft; also allow named groups | — |
| cron explainer | developer.ts:240 | Always "next 8 runs"; search capped at 600,000 minutes (~14 months) | Brute-force minute walk | RELAX | Option "How many runs" (soft nm); extend guard to ~5 years by skipping non-matching hours/days | Done: the field no longer stops at max (S3) |
| jwt-generator | developer.ts:387 | HS256/384/512 only | HMAC only | RELAX | Add RS256/ES256/EdDSA with a PEM key field — WebCrypto supports them, no dependency | Done: RS, PS and ES 256/384/512 and EdDSA with a PKCS#8 private key, or a new key pair made on the spot (WebCrypto, no dependency) |
| hmac-generator | developer.ts:402 | SHA-256/384/512 (no SHA-1, no MD5) | preset | RELAX | Add SHA-1 (WebCrypto supports it, still used by many webhooks); MD5-HMAC via existing `md5` helper | Partly: SHA-1 added; MD5 isn't in WebCrypto |
| uuid-generator | developer.ts:403 | v4 and v7 only; 1–1000 (soft) | preset | RELAX | Add v1/v6 (time) and v5/v3 (namespace + name, SHA-1/MD5 already available) | Done: the field no longer stops at max (S3) |
| nanoid-generator | developer.ts:409 | length 4–128, count 1–1000 (soft) | hint | KEEP | soft; add custom alphabet text field | — |
| rot13 shift | developer.ts:468 | −25…25 (soft) | mod 26 | KEEP | semantic (equivalent mod 26) | — |
| git-branch-name | developer.ts:499 | max length 10–120 (soft); prefix list of 6 | preset | RELAX | Prefix: Custom… text | Done: the field no longer stops at max (S3) |
| conventional-commit | developer.ts:498 | 11 fixed types | Conventional Commits spec list | RELAX | Custom… type text (spec allows any) | Done: Custom… type |
| mock-data / mock-json / mock-csv | developer.ts:503-505 | 1–5000 / 1–5000 / 1–10000 rows (soft); fixed field vocabulary | hint | KEEP (count, soft) / RELAX (fields) | Allow `name:enum(a,b,c)` / `name:int(1,100)` field specs | Done: the field no longer stops at max (S3) |
| cidr-splitter | developer.ts:516 | Error over 4,096 subnets; new prefix 1–32 | Table size | RELAX | Raise to 65,536 (table renders 2,000 rows; CSV has all) | Done: up to 65,536 subnets |
| code-to-image | developer.ts:527-530 | Fixed font metrics (8.6 px char, 22 px line), 2 themes, no font size, no syntax colours, SVG out | Simple SVG | RELAX | Font-size option, PNG export, light syntax highlighting | Partly: font size 6–96 px (metrics scale with it) and padding to 1,000; it already colours keywords, strings and comments; still SVG out |
| sql-formatter / xml-formatter indent | developer.ts:422, 436 | 2 / 4 / Tab | preset | RELAX | Custom… number | Done: Custom… number of spaces (0–16) |
| hex-encoder sep | developer.ts:453 | space / none / : / \x | preset | RELAX | Custom… separator text | Done: Custom… separator |
| unicode-converter fmt | developer.ts:458 | 6 escape styles | preset | KEEP | complete enough | — |
| number-formatter-dev from | developer.ts:540 | bases 10/16/2/8/36 | preset | RELAX | Custom base 2–36 (number-base-converter already does it) | Done: Custom… input base 2–36, read digit by digit (base 36 input no longer fails) |
| curl-converter to | developer.ts:491 | fetch/axios/requests/HTTPie/wget | preset | RELAX | add PHP, Go, Node http; no dependency | Done: PHP (cURL), Go (net/http) and Node.js (https) added |
| HTTP Client screen | custom/HttpClient.tsx:77 | Response body cut at 2 MB in the viewer ("download for the rest") | Textarea/JSON highlight freeze | KEEP | Reasonable; maybe raise to 10 MB | — |
| HTTP Client screen | custom/HttpClient.tsx:109 | Time limit 10/30/60/120 s | preset | RELAX | Add "No limit" and Custom… | Done: any time limit from 1 to 3,600 s (SecondsField); the page's CSP exception is unchanged |
| HTTP Client screen | custom/HttpClient.tsx:57 | History keeps 12 requests | localStorage tidy | KEEP | fine | — |
| HTTP Client screen | custom/HttpClient.tsx:84 | Cross-origin requests fail unless the server sends CORS headers | Browser same-origin policy (no proxy by design) | KEEP | Privacy design; nothing to fix client-side | — |

### 6. Text (src/lib/kit/text.ts)

| Tool | file:line | Limit as the user sees it | Why | Verdict | Suggested fix | Status |
|---|---|---|---|---|---|---|
| text-analyzer | text.ts:173 | Top words list = 15, only words > 3 letters | brevity | RELAX | Option "Top N" (soft nm) and min length | Done: the field no longer stops at max (S3) |
| duplicate-word-finder | text.ts:247 | Top 30 repeated words only | brevity | RELAX | Show all (table handles 2,000) | Done: every repeated word |
| repeated-phrase-finder | text.ts:249, 253 | Top 50 phrases; n 2–8 words (soft) | brevity | RELAX | Show all; n soft already | Done: the field no longer stops at max (S3) |
| slug-generator | text.ts:219 | Separator hyphen/underscore only; max 0–200 (soft) | preset | RELAX | Custom… separator (e.g. "." or "") | Done: the field no longer stops at max (S3) |
| lorem-ipsum | text.ts:220 | 1–200 (soft) | hint | KEEP | soft | — |
| markdown-toc depth | text.ts:237 | 1–6 | Markdown has 6 heading levels | KEEP | Semantic | — |
| word-frequency | text.ts:258 | Fixed English stop-word list (31 words) | English only | RELAX | Add a textarea of extra stop words | Done: an Also skip list in any language; the English list is optional |
| text-repeater | text.ts:264 | 1–10000 (soft) | hint | KEEP | soft; output textarea is the real limit | — |
| wrap-text | text.ts:285 | 10–400 chars (soft) | hint | KEEP | soft | — |
| case-converter etc. | text.ts:207 | fixed case list | complete set | KEEP | — | — |

### 7. Design (src/lib/kit/design.ts)

| Tool | file:line | Limit as the user sees it | Why | Verdict | Suggested fix | Status |
|---|---|---|---|---|---|---|
| glassmorphism-generator | design.ts:161 | blur 0–40 px, radius 0–60 px; alpha/border 0–1 | arbitrary / alpha | RELAX (blur → typed 200, radius → 500) / KEEP (alpha, border opacity) | | Done: blur typed to 400 px, radius to 600 px (the shared 10× rule); alpha and border stay 0–1 |
| color-picker alpha | design.ts:165 | 0–1 | alpha | KEEP | Semantic | — |
| color-mixer steps | design.ts:188 | 2–21 (soft) | hint | KEEP | soft | — |
| color-blindness-simulator sev | design.ts:189 | 0.1–1 | severity | KEEP | Semantic | — |
| palette-from-image k | design.ts:195, 197 | 2–16 colours (soft); sampled from a ≤160 px copy | speed | KEEP | soft; sampling fine (raise to 256 px for small details, optional) | — |
| gradient-generator | design.ts:217-221 | Max 4 colour stops, no stop positions, radial always "circle at center", angle 0–360 | toggles per stop | RELAX | Replace c1–c4 with a textarea "colour [position%]" per line (any number of stops); add radial shape/position select with Custom | Done: More stops, one a line with an optional position (any number); radial circle or ellipse; centre at nine positions for radial and conic |
| mesh-gradient | design.ts:223 | 4 colours fixed; seed 1–9999 (soft) | preset | RELAX | Colour list textarea | Done: the field no longer stops at max (S3) |
| box-shadow-generator | design.ts:228 | offset ±60, blur 0–120, spread ±40 px; layers 1–6 (soft) | arbitrary | RELAX | typed ±500 / 0–1000 / ±500; opacity stays 0–1 | Partly: typed values stop at the slider's end where that end is a real bound (KitWorkspace typedRange) |
| text-shadow-generator | design.ts:233 | offset ±30, blur 0–60 px | arbitrary | RELAX | typed ±200 / 0–300 | Done: typed value beside the slider (S1) |
| border-radius-generator all | design.ts:238 | 0–150 px | arbitrary | RELAX | typed up to 1000 (CSS clamps itself) | Done: typed value beside the slider (S1) |
| border-radius-generator per-corner % | design.ts:238 | 0–100 % | percent of box | KEEP | Semantic | — |
| neumorphism-generator | design.ts:246 | size 60–300, radius 0–150, distance 2–50, blur 0–100 px; intensity 0.02–0.5 | arbitrary | RELAX (px fields → typed up to 1000) / KEEP (intensity: lightness shift is clamped to 0–1 in code, design.ts:248) | | Done: px fields typed to 10× the slider (size 3,000, radius 1,500, distance 500, blur 1,000); intensity stays 0.02–0.5 |
| neo-brutalism-generator | design.ts:254 | border 1–8, offset 0–20, radius 0–40 px; 2 fonts | arbitrary | RELAX | typed up to 40 / 100 / 200; font Custom… | Partly: the slider takes a typed value (S1); the rest needs per-tool code |
| button-generator | design.ts:258 | radius 0–40, padding 2–30 / 4–60, font 10–32 px, weight 400–800 | arbitrary | RELAX | typed radius up to 999 (pill), padding up to 120, font up to 96; weights 100–900 | Done: typed value beside the slider (S1) |
| blob-generator | design.ts:265 | complexity 3–12; randomness 0.1–1 | arbitrary / ratio | RELAX (points → typed 32) / KEEP (randomness ≤1) | | Done: complexity typed to 120 points; randomness stays ≤1 |
| wave-generator | design.ts:271 | layers 1–5, waves 2–12; height 0.1–1 | arbitrary / ratio | RELAX (layers → 10, waves → 40) / KEEP (height ≤1) | | Done: layers typed to 50, waves to 120; height stays ≤1 |
| noise-texture-generator | design.ts:282-283 | grain 0.05–2, detail 1–6 octaves; opacity; tile 300 × 300 fixed | arbitrary | RELAX (freq typed to 5; octaves to 10; add tile size) / KEEP (opacity) | | Partly: grain typed to 20, detail to 60 octaves; the tile size is still 300 × 300 |
| css-pattern-generator s | design.ts:287 | 6–120 px | arbitrary | RELAX | typed up to 500 | Done: typed value beside the slider (S1) |
| css-triangle-generator | design.ts:302 | w/h 10–300 px | arbitrary | RELAX | typed up to 2000 | Done: typed value beside the slider (S1) |
| clamp-generator | design.ts:309 | sizes 1–400 px, screens 200–2000 / 300–3840 (soft), root 8–32 (soft) | hint | KEEP | soft | — |
| type-scale-generator | design.ts:317 | 9 named ratios; steps up 1–10, down 0–5 (soft); preview font list | preset | RELAX | Ratio: Custom… number | Done: Custom… on the select (S2) |
| font-pairing / font-stack-generator | design.ts:325, 330 | fixed pair/stack lists | curated | KEEP | curated content | — |
| line-height-calculator | design.ts:331, 334 | size 8–120, width 200–2000 (soft); preview width capped 560 px | layout | KEEP | soft | — |
| spacing-scale-generator | design.ts:336 | base 1–16, steps 4–24 (soft) | hint | KEEP | soft | — |
| css-grid-generator | design.ts:341 | gap 0–60 px; cols/rows 1–12 (soft); auto-fit min fixed 140 px | arbitrary | RELAX | gap typed up to 200; auto-fit min width number field | Partly: the slider takes a typed value (S1); the rest needs per-tool code |
| flexbox-generator | design.ts:347 | gap 0–40 px; items 1–12 (soft) | arbitrary | RELAX | gap typed up to 200 | Done: typed value beside the slider (S1) |
| cubic-bezier-generator | design.ts:352 | duration 0.2–4 s; x1/x2 0–1, y1/y2 −1…2 (soft) | CSS spec: x ∈ [0,1] | RELAX (dur → typed 30 s; y → typed −5…5) / KEEP (x1, x2) | | Done: the field no longer stops at max (S3) |
| css-animation-generator | design.ts:359 | duration 0.1–5 s, delay 0–3 s; repeat infinite/1/2/3 | preset | RELAX | duration/delay typed up to 60 s; Repeat: Custom… number | Partly: the slider takes a typed value (S1); the rest needs per-tool code |
| css-filter-generator | design.ts:365 | blur 0–20 px, brightness/contrast 0–200 %, saturate 0–300 %, hue 0–360, grayscale/invert/sepia/opacity 0–100 % | CSS | RELAX (blur → 100, brightness/contrast/saturate → typed 1000 %) / KEEP (hue, grayscale, invert, sepia, opacity) | | Done: blur typed to 200 px; brightness, contrast and saturate typed to 1,000 %; the 0–100 % ones stay |
| css-transform-generator | design.ts:369 | scale 0.2–2, move ±100 px, perspective 100–2000, skew ±60, tilt ±80, rotate ±180 | arbitrary / angle | RELAX (scale → 0.01–10, move → ±2000, perspective → 10000) / KEEP (rotate, skew, tilt: angles; skew could go to ±89) | | Done: scale typed 0.01–10, move ±1,000 px, perspective to 20,000 px; angles stay |
| squircle-generator | design.ts:373 | smoothness 2–10, size 40–512 px | arbitrary | RELAX | n typed up to 50; size up to 2048 | Done: typed value beside the slider (S1) |
| aspect-ratio-calculator | design.ts:380 | no max | — | KEEP | — | — |
| svg-optimizer prec | design.ts:386 | 0–6 decimals (soft) | hint | KEEP | Semantic enough | — |
| svg-to-png | design.ts:391 | scale 0.25–16× (soft), width 0–8000 (soft) | hint | KEEP | soft; canvas area is the real cap | — |
| font-inspector | design.ts:114 | WOFF2 not parsed ("convert it first") | Needs Brotli | NEEDS-DEPENDENCY | `wawoff2` (WASM) or `brotli-dec-wasm`; or try `DecompressionStream("brotli")` where the browser has it | Not added (no new dependencies in this change) |
| font-inspector size | design.ts:426 | preview 10–120 px | arbitrary | RELAX | typed up to 400 | Done: typed value beside the slider (S1) |
| random-palette-generator n | design.ts:443 | 2–10 (soft) | hint | KEEP | soft | — |
| palette-exporter | design.ts:436 | fixed export formats | complete enough | KEEP | — | — |

### 8. Files (src/lib/kit/files.ts, custom/FolderInspector.tsx)

| Tool | file:line | Limit as the user sees it | Why | Verdict | Suggested fix | Status |
|---|---|---|---|---|---|---|
| zip-creator | files.ts:124-129 | Whole archive built in memory with `zipSync`; fails around 2 GB total; no ZIP64 (>4 GB / >65,535 entries); folder structure flattened; no password | fflate sync API | RELAX (stream with fflate `Zip`, keep `webkitRelativePath` paths) / NEEDS-DEPENDENCY (password + ZIP64: `@zip.js/zip.js`) | | Partly: streamed (no single array, up to 4 GB and 65,535 files, with a message past that); folder paths kept for files picked from a folder; no password (needs a dependency) |
| zip-extractor | files.ts:136 | Password-protected ZIPs refused | fflate has no decryption | NEEDS-DEPENDENCY | `@zip.js/zip.js` (ZipCrypto + AES) | Not added (no new dependencies in this change) |
| zip-extractor / zip-viewer | files.ts:133-145 | Whole ZIP read into memory | fflate sync | RELAX | `unzip` streaming per entry; zip-viewer already lists without inflating | Done: read from the central directory and each entry's own slice (lib/zipread.ts): any size, ZIP64 too; stored entries are slices of the file, deflated ones are inflated in pieces |
| zip-viewer | files.ts:143 | "Possible zip bomb" warning at >200× and >1 GB | Safety note | KEEP | informational | — |
| file-size-analyzer | files.ts:150 | Donut shows top 8 types | chart legibility | KEEP | table has all | — |
| file-type-detector / sniff | files.ts:27, 123 | Reads first 64 KB / 4,000 chars | speed | KEEP | correct design | — |
| file-inspector | files.ts:118 | SHA-256 shown as first 16 hex chars | width | RELAX | Full hash on hover or a copy button | Done: the whole SHA-256 |
| batch-file-renamer | files.ts:152 | start 0–1e6, digits 1–8 (soft); case list | hint | KEEP | soft | — |
| compare-two-files | files.ts:179 | Both files loaded fully; >~2 GB fails; only "first difference" offset | arrayBuffer | RELAX | Compare in 8 MB slices; list first N differing ranges | Done: read in 8 MB slices (any size); every differing range listed (Differing ranges to list, 50 by default); CRC32 always, SHA-256 for files up to 512 MB |
| hex-viewer | files.ts:184 | Shows 16–262,144 bytes (soft) | DOM text size | KEEP | soft; paging buttons would help | — |
| file-checksum / file-hash | files.ts:186-188, security.ts:171 | Whole file in memory; >~2 GB fails (`crypto.subtle.digest` is one-shot) | WebCrypto has no streaming hash | NEEDS-DEPENDENCY | `hash-wasm` (streaming MD5/SHA-1/SHA-2/CRC32 over `file.stream()`) | Not added (no new dependencies in this change) |
| file-splitter | files.ts:191-193 | Part size 0.1–4000 MB (soft); refuses > 2,000 parts | Guard against tiny parts | RELAX | Raise to 10,000 (parts are zero-copy `Blob.slice`); the result list is the only cost | Done: the field no longer stops at max (S3) |
| text-encoding-converter | files.ts:204 | 10 encodings | preset | RELAX | Custom… label (TextDecoder supports ~40: koi8-r, euc-kr, euc-jp, gb18030, iso-8859-x, windows-125x…) | Done: Custom… takes any label the browser's TextDecoder knows, with a clear error otherwise |
| Folder Inspector screen | custom/FolderInspector.tsx:104 | Largest files: top 25 | brevity | RELAX | Top 100 or all (CSV export already has all) | Done: the 200 largest files (CSV) |
| Folder Inspector screen | custom/FolderInspector.tsx:90, 106 | Duplicates = same name + size only; top 50 groups | Reads names/sizes only (privacy promise: contents not read) | KEEP (method) / RELAX (50 → all) | Optional "verify by hash" toggle | Partly: every duplicate group is listed; duplicates are still judged by name and size |

### 9. Utilities (src/lib/kit/utilities.ts, lib/qr.ts, lib/barcode.ts, custom/Timers.tsx, custom/QrScanner.tsx, custom/Keyboard.tsx, custom/ColorPicker.tsx)

| Tool | file:line | Limit as the user sees it | Why | Verdict | Suggested fix | Status |
|---|---|---|---|---|---|---|
| unit converters | utilities.ts:10-21 | Fixed unit tables | curated | KEEP | add units as needed | — |
| money calculators currency | utilities.ts:38 | ₹ $ € £ ¥ None | preset | RELAX | Custom… text (any symbol/code) | Done: Custom… any symbol or code |
| compound-interest | utilities.ts:135 | Compounded monthly/quarterly/yearly/daily; rate 0–100 %, years 1–100 (soft) | preset | RELAX | Add half-yearly, weekly and Custom… periods per year | Partly: Custom… added to its select (S2); any other part needs per-tool code |
| loan / emi / mortgage / sip / lumpsum / inflation / savings | utilities.ts:147-153 | rate 0–30/50/100 %, years 0.5–40/50/60 (soft) | hint | KEEP | soft; percent ranges are fine to type past | — |
| emi-calculator schedule | utilities.ts:51 | Schedule shown yearly when > 60 months | readability | RELAX | Toggle "monthly rows" | Done: Every month in the schedule toggle |
| tip-calculator / fuel-cost | utilities.ts:156, 223 | people 1–100 / 1–50 (soft) | hint | KEEP | soft | — |
| discount / vat / tip percent | utilities.ts:155-159 | 0–100 % (soft) | semantic for discount | KEEP | Discount ≤100 semantic; VAT/tip may exceed (soft already) | — |
| gpa-calculator scale | utilities.ts:162 | 4.0 or 10-point | preset | RELAX | Add 5.0 and Custom max | Done: 5.0 added, and Custom… any scale 1–100 (the result says out of what) |
| factorial-calculator | utilities.ts:165 | n 0–5000 (soft) | BigInt cost | KEEP | soft; >20,000 gets slow, keep the hint | — |
| exponent-calculator | utilities.ts:166 | Exact BigInt only for e < 5000; result shown as first 40 digits | speed / width | RELAX | Raise to 100,000 digits with a "copy full" text block | Done: exact up to about a million digits, the whole number as text |
| number-base-converter | utilities.ts:172 | base 2–36 | `toString(radix)` | KEEP | Semantic | — |
| roman numerals | utilities.ts:79 | 1–3999 | Standard Roman notation | KEEP | (vinculum notation for larger is niche) | — |
| timezone-converter | utilities.ts:184 | 23 hard-coded zones | curated list | RELAX | Use `Intl.supportedValuesOf("timeZone")` with a datalist, as the World Clock screen already does (Timers.tsx:289) | Done: every IANA zone the browser knows, and an Also show list |
| relative-time | utilities.ts:183 | English output (`"en"`) | scope (kit is English-only) | KEEP | — | — |
| QR tools (all) | utilities.ts:112, lib/qr.ts:57 | ~2,900 bytes max | QR version 40 capacity | KEEP | Spec limit | — |
| QR tools scale | utilities.ts:112 | 2–40 px per module (soft) | hint | KEEP | soft | — |
| QR tools | lib/qr.ts | SVG only; no logo, no margin option | scope | RELAX | Add PNG export and quiet-zone option; logo overlay needs ecc H | Partly: a quiet-zone (margin) option; SVG out, no logo |
| barcode-generator | utilities.ts:204, lib/barcode.ts:19 | Code 128 printable ASCII only; height 20–300, bar 1–6 (soft) | Code 128 sets A/B only | RELAX (FNC4 Latin-1 is rare) / KEEP | Mostly KEEP | Done: the field no longer stops at max (S3) |
| ean/upc/itf | lib/barcode.ts:35-64 | Digit-count rules | Symbology spec | KEEP | — | — |
| random-number / random-picker / dice / coin | utilities.ts:207-212 | counts 1–10000 / 1000 / 100 / 1000 (soft) | hint | KEEP | soft | — |
| random-color n | utilities.ts:208 | 1–60 (soft) | hint | KEEP | soft | — |
| grid-calculator cols | utilities.ts:217 | 1–48 (soft) | hint | KEEP | soft | — |
| calorie-calculator age | utilities.ts:220 | 10–100 (soft) | formula validity | KEEP | Mifflin–St Jeor is for adults; leave | — |
| electricity-cost hours | utilities.ts:224 | 0–24 per day (soft) | semantic | KEEP | Semantic | — |
| Timers screen (timer) | custom/Timers.tsx:105, 136 | Hours 0–99 (clamped in code), minutes/seconds 0–59 | display format | RELAX (hours) / KEEP (min/sec) | Allow 999 h | Done: hours to 9,999, minutes and seconds typed freely; fields no longer clamp on each keystroke |
| Timers screen (pomodoro) | custom/Timers.tsx:190-193 | focus ≤180, short ≤60, long ≤90, every ≤12 (clamped) | arbitrary | RELAX | Raise to 600 / 180 / 240 / 24 | Done: focus up to 1,440 min, breaks up to 720, long break every up to 100 |
| Timers screen (metronome) | custom/Timers.tsx:227, 237, 242 | 20–300 BPM (slider and tap tempo clamp) | arbitrary | RELAX | 10–600 typed (Web Audio scheduling handles it) | Done: a typed tempo from 1 to 600 BPM beside the 20–300 slider |
| Timers screen (metronome) | custom/Timers.tsx:246 | Beats per bar 1,2,3,4,5,6,7,9,12 | preset | RELAX | Custom… 1–32 (8, 10, 11 missing) | Done: beats per bar typed, 1 to 32 |
| Timers screen (world clock) | custom/Timers.tsx:284 | Shift −24…+48 h | arbitrary | RELAX | ±168 h (a week) | Done: a typed shift up to a year either way beside the slider |
| QR Scanner screen | custom/QrScanner.tsx:13, 80 | Works only where BarcodeDetector exists (Chromium on Android/macOS/ChromeOS); Firefox, Safari, Windows Chrome get "not supported" | Browser API | NEEDS-DEPENDENCY | `zxing-wasm` (or `jsqr` for QR only) fallback | Not added (no new dependencies in this change) |
| QR Scanner screen | custom/QrScanner.tsx:44 | History 20 | tidy | KEEP | — | — |
| Keyboard tester screen | custom/Keyboard.tsx:41 | Event log 30 lines | tidy | KEEP | — | — |
| Color Picker screen | custom/ColorPicker.tsx:57, 70 | Picked palette keeps 24; sample sizes from a fixed list | tidy / preset | KEEP | — | — |

### 10. Business (src/lib/kit/business.ts)

| Tool | file:line | Limit as the user sees it | Why | Verdict | Suggested fix | Status |
|---|---|---|---|---|---|---|
| invoice/receipt/quote… (docTool) | business.ts:28-29 | Helvetica (WinAnsi) only: names/addresses in Hindi, Arabic, CJK, Cyrillic, Greek print as "?"; ₹ prints as "Rs." | Standard-14 fonts | RELAX | Use the bundled fonts through `lib/pdf/fonts` `layoutText` (Noto families already in deps), as text-to-pdf does | Done: text the standard font can't draw (Hindi, Arabic, CJK, Cyrillic, Greek…) is laid out in Arimo with Noto for other scripts, and ₹ prints as ₹; plain Latin text stays in Helvetica |
| docTool currency | business.ts:8-9 | 9 currencies | preset | RELAX | Custom… (code + symbol text) | Done: Custom… any code or symbol, printed before the amount |
| docTool paper | business.ts:147 | A4 / US Letter | preset | RELAX | Add A5, Legal | Done: US Legal added |
| docTool tax | business.ts:145 | One tax rate for the whole document (0–100 %, soft); CGST/SGST split only | simple model | RELAX | Optional per-line tax column (`desc | qty | price | tax%`) | Done: the field no longer stops at max (S3) |
| docTool | business.ts | No logo image | scope | RELAX | Add a logo file input (pdf-lib embedPng/Jpg) | Done: Logo (PNG or JPEG, up to 4 MB), top left at up to 160 × 48 pt; the business name goes under it |
| calculators currency | business.ts:156 | ₹ $ € £ None | preset | RELAX | Custom… | Done: Custom… any symbol or code |
| gst-calculator rate | business.ts:183 | 5/12/18/28/3/0.25 % | Indian GST slabs | RELAX | Custom… rate (also covers the 2025 slab changes and cess) | Done: Custom… on the select (S2) |
| markup-calculator margin | business.ts:171 | 0–99 % (soft) | 100 % divides by zero | KEEP | Semantic: must stay < 100 | — |
| roas / clv margin | business.ts:177, 185 | 1–100 % | semantic | KEEP | Semantic | — |
| freelance-rate weeks / hours / tax | business.ts:182 | weeks 1–52, hours 1–80, tax 0–60 % (soft) | semantic (weeks) / hint | KEEP (weeks) / soft others | | — |
| salary-calculator | business.ts:175 | hours 1–100, days 1–7 (soft) | semantic (days) | KEEP | | — |
| invoice-discount-late-fee | business.ts:186 | discount 0–50 %, late 0–20 %/month, months 0–60 (soft) | hint | KEEP | soft | — |
| commission/discount % | business.ts:145, 174 | 0–100 % (soft) | semantic | KEEP | | — |

### 11. Social (src/lib/kit/social.ts)

| Tool | file:line | Limit as the user sees it | Why | Verdict | Suggested fix | Status |
|---|---|---|---|---|---|---|
| social-media-image-resizer + 5 platform resizers | social.ts:10-22, 36-40 | Only the listed platform sizes (no Custom) | Preset table | RELAX | Add "Custom (w × h)" choice revealing two number fields; keep SIZES as presets | Partly: Custom… added to its select (S2); any other part needs per-tool code |
| platform size table | social.ts:10-22 | Missing networks/sizes (Snapchat, Reddit, Twitch, Telegram, Mastodon header, Bluesky banner, YouTube end screen…) | curated | RELAX | Extend table; Custom covers the rest | Done: Snapchat, Reddit, Twitch, Telegram, Mastodon, Bluesky and a YouTube video size added; Custom… takes any W x H |
| quote-card-maker | social.ts:160 | Size limited to Post/Story/Pin/OG subset | preset filter | RELAX | Offer the full table + Custom | Done: every size in the social table, plus Custom… W x H |
| og-image-generator | social.ts:165 | Fixed 1200 × 630 | OG standard | KEEP | (could add 1200×600, 1080×1080) | — |
| youtube-thumbnail-maker | social.ts:170-179 | Fixed 1280 × 720; text min 40 px / start 150 px; Impact font; darken 0–0.8; no photo zoom/position; "under 2 MB" claimed but not checked | Template | RELAX | Add zoom/offset, font select, size slider; call `encodeUnder(…, 2 MB)` to guarantee the claim; darken may go to 1 | Partly: the slider takes a typed value (S1); the rest needs per-tool code |
| profile-picture-maker | social.ts:184 | size 100–2000 (soft), zoom 1–3, no pan | template | RELAX | zoom typed up to 8; add x/y offset | Partly: the slider takes a typed value (S1); the rest needs per-tool code |
| thread-splitter | social.ts:115 | Platforms X 280 / Threads-Mastodon 500 / Bluesky 300 | preset | RELAX | Custom… limit (Mastodon instances differ, X Premium 25,000) | Done: Custom… on the select (S2) |
| hashtag-formatter max | social.ts:118 | 1–100 (soft) | hint | KEEP | soft | — |
| invisible-text n | social.ts:128 | 1–100 (soft) | hint | KEEP | soft | — |
| social-character-counter | social.ts:56-60 | Fixed platform list | curated | RELAX | Add "Custom limit" row from a number option | Done: Your own limit row |
| social-text-formatter | social.ts:100-105 | Bold/italic/underline/strike/mono only; Unicode maths letters (Latin only) | Unicode blocks exist only for Latin/Greek/digits | KEEP | Unicode limitation | — |

### 12. Security (src/lib/kit/security.ts)

| Tool | file:line | Limit as the user sees it | Why | Verdict | Suggested fix | Status |
|---|---|---|---|---|---|---|
| password-generator | security.ts:93 | length 4–256, count 1–100 (soft) | hint | KEEP | soft | — |
| passphrase-generator | security.ts:102 | words 3–20, count 1–50 (soft); built-in word list | hint | KEEP | soft (separator is already free text) | — |
| random-string / random-hex / random-base64 / pin / secret | security.ts:121-125 | counts and lengths soft (1–4096 etc.); secret sizes 128–512 bit | hint / preset | KEEP | soft; secret-generator: Custom… bits optional | — |
| encrypt-file / decrypt-file / encrypt-text | security.ts:19-38 | Single-shot AES-GCM on the whole file: fails above ~2 GB (and needs 2× RAM) | WebCrypto one-shot API | RELAX | Chunked format (e.g. 1 MB AES-GCM segments with counter nonces, "NOPLOAD2") over `file.stream()`; no dependency | Done for files: NOPLOAD2, 1 MB AES-256-GCM segments read and written one at a time (segment number and last flag authenticated); NOPLOAD1 files still open; Encrypt Text keeps the one-shot format (text is small) |
| encrypt-file / decrypt-file | security.ts:35 | Only Nopload's own format | design | NEEDS-DEPENDENCY | For interoperability: `age-encryption` (age) or `openpgp` (password-based OpenPGP) | Not added (no new dependencies in this change) |
| exif-viewer / exif-remover | security.ts:126, 133 | Remover takes JPG/PNG/WebP only (no HEIC, TIFF, AVIF) | Lossless chunk stripping implemented for these | NEEDS-DEPENDENCY | HEIC/AVIF lossless strip needs an ISOBMFF box editor (e.g. `exifr` to read; writing has no small lib) — or re-encode to JPEG via `libheif-js` (already a dep) as a lossy option | Not added (no new dependencies in this change) |
| exif parser | lib/exif.ts:20-21 | Array tags show at most 32 values, UNDEFINED tags 64 bytes | display | KEEP | cosmetic | — |
| text-redactor | security.ts:149 | Block style draws at most 12 █ | Don't reveal exact length | KEEP | Privacy by design | — |
| password-strength-checker | security.ts:115 | Common-password list small; score capped at 20 bits when matched | heuristic | NEEDS-DEPENDENCY | `@zxcvbn-ts/core` + language packs for a real estimate | Not added (no new dependencies in this change) |
| totp-generator | security.ts:188 | digits 6/8, period 30/60 s | presets | RELAX | Custom… period (any seconds), digits 6–10 (RFC 4226 allows) | Done: Custom… digits (4–10) and period (5–3,600 s) |
| key-pair-generator / ssh / rsa | security.ts:196-205 | P-256/P-384/Ed25519/RSA 2048–4096 | WebCrypto supported set | KEEP | (P-521 is in WebCrypto: could add) | — |
| hmac-signature-verifier | security.ts:206 | SHA-256 only, hex/base64 | preset | RELAX | Add SHA-1/SHA-512 select | Done: SHA-1, SHA-384 and SHA-512 too; sha1=/sha256=/v1= prefixes are read |

### 13. Media (src/lib/kit/media.ts, lib/audio.ts, custom/Recorder.tsx, custom/WebcamPhoto.tsx)

| Tool | file:line | Limit as the user sees it | Why | Verdict | Suggested fix | Status |
|---|---|---|---|---|---|---|
| all audio tools output | media.ts:8-9 | Output is WAV only (16/24/32-bit) — no MP3, M4A/AAC, OGG/Opus, FLAC | No encoder in the browser for most | NEEDS-DEPENDENCY | MP3: `@breezystack/lamejs` (or `wasm-media-encoders`); Opus/AAC: WebCodecs `AudioEncoder` + `mediabunny` (or `webm-muxer`/`mp4-muxer`) | Not added (no new dependencies in this change) |
| ringtone-maker | media.ts:137 | Length 5–40 s; WAV out (iPhone needs .m4r AAC) | iPhone ringtones ≤40 s | KEEP (40 s for iPhone) / RELAX (Android: typed up to 120) / NEEDS-DEPENDENCY (.m4r via `mediabunny`) | | Done: typed up to 120 s (Android); the slider keeps iPhone's 40 s |
| audio-trimmer fades | media.ts:84 | fade in/out 0–10 s | arbitrary | RELAX | typed up to 60 s | Done: typed value beside the slider (S1) |
| audio-joiner | media.ts:91 | crossfade 0–10 s, gap 0–10 s | arbitrary | RELAX | typed up to 60 s | Done: typed value beside the slider (S1) |
| change-audio-volume | media.ts:106 | gain −30…+30 dB; peak target −20…0 dBFS | arbitrary / 0 dBFS ceiling | RELAX (gain → ±60) / KEEP (target ≤0) | | Done: change typed to ±300 dB (the shared 10× rule); peak stays ≤0 dBFS |
| audio-speed-changer | media.ts:113 | 0.25–4× | arbitrary | RELAX | typed 0.05–16× | Done: typed value beside the slider (S1) |
| audio-converter sample rate | media.ts:115 | keep/48/44.1/22.05/16/8 kHz | preset | RELAX | Custom… Hz (OfflineAudioContext accepts 3,000–768,000) and 96 kHz | Done: Custom… on the select (S2) |
| remove-silence | media.ts:117 | threshold −80…−10 dB; pause 0.1–5 s; keep 0–2 s | arbitrary | RELAX | threshold −100…0 (0 dBFS is the semantic top); pause typed up to 60 s; keep up to 10 s | Partly: typed values stop at the slider's end where that end is a real bound (KitWorkspace typedRange) |
| waveform-generator | media.ts:136 | bars 10–400, w 200–4000, h 40–2000 (soft) | hint | KEEP | soft | — |
| tone-generator | media.ts:139 | length 0.1–60 s; freq 1–22,000 Hz (soft); volume 0–1 | arbitrary / Nyquist / gain | RELAX (length → typed 3600 s) / KEEP (freq ≤ sampleRate/2; volume ≤1) | | Done: the field no longer stops at max (S3) |
| noise-generator | media.ts:140 | length 1–600 s; volume 0–1 | arbitrary / gain | RELAX (length → 3600 s, memory: 1 h stereo 48 kHz float ≈ 1.4 GB, so warn) / KEEP (volume) | | Done: length typed to 6,000 s (the shared 10× rule); volume stays 0–1 |
| frequency-sweep | media.ts:145 | length 1–120 s; from/to 1–22,000 Hz (soft) | arbitrary / Nyquist | RELAX (length → 600) / KEEP (Hz) | | Done: the field no longer stops at max (S3) |
| binaural-beats | media.ts:146 | length 5–1800 s; carrier 40–1000 Hz (soft); beat 2/6/10/18/40 Hz | presets | RELAX | Beat: Custom… Hz (0.5–100); length typed up to 3600 | Partly: the slider takes a typed value (S1); the rest needs per-tool code |
| dtmf-generator | media.ts:147 | tone 0.05–1 s, gap 0.02–1 s | arbitrary | RELAX | typed up to 5 s | Done: typed value beside the slider (S1) |
| text-to-speech | media.ts:154-162 | rate 0.5–2, pitch 0–2; cannot save to a file | Web Speech API: rate 0.1–10, pitch 0–2; speechSynthesis has no audio output stream | RELAX (rate → 0.1–10) / KEEP (pitch, no download) / NEEDS-DEPENDENCY (download: an on-device TTS model, e.g. `kokoro-js` or Piper via `onnxruntime-web`) | | Done: speed typed 0.1–10 (the Web Speech range); pitch stays 0–2 |
| video-to-gif | media.ts:165 | length 0.5–20 s; width 64–1280 (soft); fps 8/10/15/20; speed 0.25–4× | Memory: every frame held as ImageData | RELAX | Replace 20 s with a frame-budget check (frames × w × h ≤ ~400 MP, i.e. length typed up to 60 s at 480 px); fps Custom… (1–30) | Partly: Custom… added to its select (S2); any other part needs per-tool code |
| video-frame-extractor | media.ts:174-176 | "Every N s" silently stops at 500 frames; every 0.1–60 s; count 1–500 (soft); w 0–3840 (soft) | Memory | RELAX | Encode and release each frame as it is captured (frames() keeps all ImageData) and say "first 500 of N" if a cap remains; `every` typed up to 3600 s | Partly: the slider takes a typed value (S1); the rest needs per-tool code |
| video-trimmer / compressor / mute / rotate / speed / add-text / crop / converter | media.ts:189-195, 257-266, lib/audio.ts:96-122 | Re-encoding runs in real time via MediaRecorder (a 1-hour video takes 1 hour, tab must stay open); output mostly WebM; MP4 "where supported" | MediaRecorder is the only built-in encoder path used | NEEDS-DEPENDENCY | WebCodecs `VideoEncoder`/`AudioEncoder` + `mediabunny` (demux + mux MP4/WebM, faster than real time) | Not added (no new dependencies in this change) |
| video-trimmer / compressor / converter bitrate | media.ts:189, 190, 266 | Bitrate presets only (1–8 Mbps), widths 1080p/720p/480p/360p | presets | RELAX | Custom… Mbps and Custom width | Done: Custom… on the select (S2) |
| mute-video / rotate-video / add-text-to-video | media.ts:191, 192, 195 | Bitrate hard-coded 4 Mbps; output always .webm even where MP4 works | hard-coded | RELAX | Add the same Quality + Format selects as video-trimmer | Done: the trimmer's Quality (with Custom… bps) and WebM/MP4 Format |
| rotate-video | media.ts:192 | 90/180/270 only | preset | KEEP | free angles would need cropping; fine | — |
| video-speed-changer | media.ts:193 | 0.25–4× | arbitrary (playbackRate allows 0.0625–16 in Chrome) | RELAX | typed 0.0625–16 | Partly: typed values stop at the slider's end where that end is a real bound (KitWorkspace typedRange) |
| add-text-to-video | media.ts:194-199 | size 2–15 %; 4 positions; one font; always 4 Mbps | presets | RELAX | size typed up to 40 %; add left/top-left/top-right; font select | Partly: the slider takes a typed value (S1); the rest needs per-tool code |
| video-crop | media.ts:257, 263 | 4 aspect presets + custom %; bitrate clamped 1.5–8 Mbps | presets | RELAX | Add 2:3, 3:4, 21:9 and Custom ratio; bitrate Custom… | Partly: Custom… added to its select (S2); any other part needs per-tool code |
| video-crop x/y/cw/ch | media.ts:257 | 0–95 %, 5–100 % | percent | KEEP | Semantic | — |
| audio-tempo-changer | media.ts:209 | 50–200 % | arbitrary (WSOLA works beyond) | RELAX | typed 25–400 % | Partly: typed values stop at the slider's end where that end is a real bound (KitWorkspace typedRange) |
| audio-pitch-changer | media.ts:214 | ±12 semitones, ±100 cents | one octave | RELAX (semitones → ±24) / KEEP (cents: ±100 = one semitone) | | Done: semitones typed to ±120 (the shared 10× rule); cents stay ±100 |
| audio-fade | media.ts:222 | fade 0–30 s each | arbitrary | RELAX | typed up to 600 s | Done: typed value beside the slider (S1) |
| audio-spectrogram | media.ts:235 | range 40–120 dB; w 400–4000, h 200–1600 (soft); FFT 1024/2048/4096 | presets | RELAX | FFT Custom… (256, 512, 8192, 16384) | Done: the field no longer stops at max (S3) |
| video-contact-sheet | media.ts:271 | cols 1–10, rows 1–12, w 80–960 (soft) | hint | KEEP | soft | — |
| Recorder screen | custom/Recorder.tsx:21, 126 | Quality 720p or 1080p only; bitrate fixed 2.5 / 5 Mbps | preset | RELAX | Add 480p, 1440p, 2160p and "Source"; Custom bitrate | Done: 480p, 720p, 1080p, 1440p and 4K, with the bitrate to match (1.2–16 Mbps) |
| Recorder screen | custom/Recorder.tsx:74 | Output WebM (or MP4 in Safari) only | MediaRecorder | NEEDS-DEPENDENCY | `mediabunny` to remux WebM → MP4 without re-encoding | Not added (no new dependencies in this change) |
| Webcam Photo screen | custom/WebcamPhoto.tsx:77 | Timer None/3/10 s (list) | preset | RELAX | Custom… seconds | Done: any timer from 0 to 600 s (SecondsField), the usual ones suggested |
| metronome (media family, Timers screen) | see §9 | 20–300 BPM | | RELAX | see §9 | Done: see the Timers screen rows |

---

### 14. Systemic fixes

**S1. Range sliders get a typed value past `max` (KitWorkspace `Options`, line 240-241).**
Render a compact `<input type="number">` beside the slider (replacing the read-out at line 232). The slider stays `min..max`; the number box accepts anything ≥ `min` (and ≤ an optional `hardMax`). Add to the `range` Opt type: `soft?: boolean` (default true) and `hardMax?: number`. Mark the semantic ranges below with `soft: false` (or `hardMax`). One change unlocks ~110 slider rows above (blur, radius, size %, padding, gaps, durations, fades, speeds, strengths…).

**S2. Selects get "Custom…" (KitWorkspace `Options`, line 234-237; `sel()` helper in types.ts).**
Add `custom?: { kind: "number" | "text" | "size" | "ratio"; unit?: string }` to the select Opt. The renderer appends a `"__custom"` option and, when chosen, shows an input; the stored value is the typed string, so `run()` code that does `+o.x` or `String(o.x).split("x")` / `split(":")` keeps working unchanged. Covers: delimiters/separators, indent widths, currencies, GST/tax rates, sample rates, bitrates, widths, fps, FFT size, image upscaler scale, crop/collage/screenshot/video-crop ratios ("ratio"), social/background/quote/passport sizes ("size" → `WxH`), thread limit, auto-advance seconds, beats per bar, compounding periods, TOTP period, text encodings, time zones (text + datalist), font family.
  - Ratio/size keys whose `run()` already parses "a:b" / "WxH": crop-image `ratio`, photo-collage `shape`, screenshot-beautifier `ratio`, video-crop `ar` (already has its own custom %), background-generator `size`, passport-photo-maker `size` (parses `"35x45"` mm). Social resizers use `"Platform|Name"` keys + `sizeOf()` → `sizeOf` needs a 3-line fallback that parses `WxH`.

**S3. Number fields: stop advertising soft caps as hard (KitWorkspace line 249).**
Either drop the `max` attribute (keep `min`) and show "recommended ≤ N" as helper text, or keep `max` only where it is semantic (`hardMax`). Today the spinner stops and the field turns invalid, so users think the cap is real even though `run()` receives typed values.

**S4. Truncation notices.** One helper `capped(list, n, label)` that returns the first n plus a note "showing n of N". Use in the 2,000-row table renderer (KitWorkspace:326), regex-tester (developer.ts:372), unicode-inspector (developer.ts:465), gif frame reader (images.ts:209), video-frame-extractor (media.ts:176), PdfSlideshow thumbs, FolderInspector, text-analyzer/duplicate/phrase "top N".

**S5. Bundled-font PDF text.** A shared `drawText(doc, page, text, …)` on `lib/pdf/fonts.layoutText` replaces Helvetica in business.ts (invoices), bates-numbering and add-date-to-pdf → fixes every "non-ASCII becomes ?" row.

**S6. Font select for canvas text.** A shared `fontOpt` (System, Arimo, Tinos, Cousine, Caveat, Dancing Script, Great Vibes, Noto…, Custom… family) for image-watermark, add-text-to-image, meme-generator, image-caption, youtube-thumbnail-maker, quote/og cards, add-text-to-video, code-to-image.

**S7. Streaming large files.** fflate streaming `Zip`/`Unzip`, slice-based compare, chunked AES-GCM, `hash-wasm` for hashes → removes the ~2 GB ArrayBuffer wall in zip-creator, zip-extractor, compare-two-files, file-checksum, file-hash, encrypt/decrypt-file, KitWorkspace "All as ZIP".

**S8. One media encoder dependency.** `mediabunny` (WebCodecs muxer/demuxer) + an MP3 encoder (`@breezystack/lamejs`) cover every media NEEDS-DEPENDENCY row: non-WAV audio output, m4r, faster-than-real-time video, MP4 everywhere.

### 15. Ranges/numbers that must NOT be treated as soft (true semantic bounds)

Pass `soft: false` / `hardMax` for these when applying S1/S3. Going past max either breaks the maths, produces invalid CSS/encoder input, or is meaningless.

**Quality / alpha / opacity / mix (0–1 or 0–100 %)**
- images: `q` on every im()/conv() tool, image-converter `q`, image-compressor `q` (encoder quality 0–1)
- image-filters `amt`, tint-image `amt`, vignette-image `amt`, colorize-image `amt` (0–100 %)
- image-shadow `op`, image-watermark `op`, logo-watermark `op`, screenshot-beautifier `sh`
- color-blind-image-simulator `sev`, color-blindness-simulator `sev`
- design: glassmorphism `alpha`, `border`; color-picker `a`; box-shadow-generator `op`; noise-texture-generator `op`; css-filter-generator `gs`, `inv`, `sep`, `op` (0–100 %); blob-generator `contrast`; wave-generator `height`
- social: youtube-thumbnail-maker `dark` (≤1; current 0.8 can rise to 1, not beyond)
- media: tone-generator `vol`, noise-generator `vol`, frequency-sweep `vol`, binaural-beats `vol` (>1 clips)
- PhotoEditor "Filter strength", "Vignette" (0–100), "Quality" (≤100)

**Percent of the image / box (position or size share)**
- crop-image `x`, `y`, `w`, `h`; pixelate-image `x`, `y`, `w`, `h`; video-crop `x`, `y`, `cw`, `ch`
- rounded-corners `r` (0–50 %; 50 % = ellipse)
- border-radius-generator `tl`, `tr`, `br`, `bl`, `tl2`, `tr2`, `br2`, `bl2` (0–100 %)
- square-image `pad`, favicon-generator `pad`, circle-crop `rw` (hard ceiling < 50 % or the image collapses to 0 px; current maxes can rise but must stay < 50)
- text-favicon `size` (≤100 %), logo-watermark `size` (≤100 %)

**Angles (full circle already covered)**
- rotate-image `deg` (±180), adjust-image `h` (±180), css-transform-generator `rot` (±180), gradient-generator `angle` (0–360), css-filter-generator `hue` (0–360), halftone-generator `angle` (0–90: screen period), image-watermark `rot` (may widen to ±180, not beyond), css-transform-generator `skx`/`sky` (must stay inside ±90; ±89 max), `rx`/`ry` (inside ±90)

**8-bit / colour-distance thresholds**
- threshold-image `t` (1–254), solarize-image `t` (0–255), signature-cleaner `t` (≤255), compare-images `tol` (≤255), edge-detection `t` (≤255)
- remove-background `tol`, make-color-transparent `tol`, trim-image `tol` (×4.42 → ≤100 covers max RGB distance 441), green-screen-remover `tol`, `soft` (0–100)

**Levels and tone where the code clamps**
- adjust-image `c` (contrast clamped at 0.99 in images.ts:60 → ±100 is the real end), `b` (±100 = ±255 levels). (`s`, `vib`, `temp`, `tint`, `exp`, `gamma` are safe to extend.)
- neumorphism-generator `int` (lightness shift clamped to 0–1 in design.ts:248)

**Audio limits**
- change-audio-volume `target` (≤ 0 dBFS), remove-silence `th` (≤ 0 dB)
- audio-pitch-changer `cents` (±100 = one semitone; use `st` for more)
- text-to-speech `pitch` (Web Speech spec 0–2), `rate` (spec 0.1–10: can widen to that, not beyond)
- tone-generator `f`, frequency-sweep `a`/`b` (≤ sampleRate / 2; 22,000 at 44.1 kHz)
- video-speed-changer `s` (HTMLMediaElement playbackRate 0.0625–16 in Chrome; widen to that, not beyond)
- ringtone-maker `len` (40 s is the iPhone ringtone ceiling; keep as default max, allow more only with an "Android" note)

**Numbers whose max is semantic (nm)**
- cubic-bezier-generator `x1`, `x2` (CSS requires 0–1; values outside make the timing function invalid)
- percentile-calculator `p` (0–100)
- markup-calculator `margin` (< 100; 100 divides by zero), roas-calculator `margin`, customer-lifetime-value `margin` (≤100)
- discount-calculator `d`, `d2`, docTool `disc` (≤100 %)
- number-base-converter `from`, number-formatter-dev base (2–36)
- cidr-splitter `to` (1–32), developer subnet prefix (0–32)
- rot13 `shift` (±25, mod 26)
- markdown-toc `depth` (1–6), svg-optimizer `prec` (0–6 is practical; harmless above)
- salary-calculator `days` (≤7), freelance-rate-calculator `weeks` (≤52), electricity-cost-calculator `h` (≤24 h/day)
- Timers minutes/seconds fields (≤59)
- totp `digits` (6–10 per RFC 4226)
- QR `ecc`, barcode symbology digit counts (spec)


## Not done, and why (short list)

- **New dependencies** (all NEEDS-DEPENDENCY rows): MP3/AAC/Opus output and faster video (`mediabunny`, `@breezystack/lamejs`), password ZIP and ZIP64 (`@zip.js/zip.js`), hashing past 2 GB (`hash-wasm`), `.xls`/`.ods` in the kit (`xlsx`), WOFF2 (`wawoff2`), QR scanning outside Chromium (`zxing-wasm`), vector SVG input (`svg2pdf.js`), non-Latin typed signatures (Fontsource script fonts). None was added.
- **Options that need new strings in 32 languages and their own UI** (OCR force, editor font; N-up order and margin, the watermark's distance from the edge and the redaction box colour and label are now done): left for a follow-up so each gets proper translations.
- **Memory-bound limits on phones** (light-renderer page cap, in-memory ZIP): kept until they can be tested on low-memory devices. Scanner capture and flattening, scan filter size, OCR workers and the target-size cache now follow the memory the device reports.
- **AI context limits** (chat chunks, answer length, history, model summary input): bound by the small models' context windows; raising them needs measuring per model.
- **Kit rows marked Left**: each needs its own tool code (a new mode, a parser, an output format) rather than the shared option changes.

## For QA session

Bugs found while working on limits that are outside this change's lane (options, caps and custom fields). Not fixed here.

| Where | Bug | How to see it |
|---|---|---|
| src/lib/pdf/impose.ts:44 (`shownPages`, `embedPages`) | N-up and booklet fail with "Can't embed page with missing Contents" on a page that has no /Contents stream (a valid blank page some generators write). | `PDFDocument.create()`, `addPage()` twice, save, run N-up or Booklet. A fix: give such pages an empty content stream before embedding. |
| contact pages (`out/*/contact.html`) | `node tests/seo.mjs` fails: the contact pages have no canonical or alternates, are missing from sitemap.xml and have no og:image; `_redirects` has unexpected `__next._full.txt` rules. Not touched by this change. | Build static, run `node tests/seo.mjs`. |
| home page category chips (`/en`) | `node tests/e2e/a11y.mjs chromium` fails color-contrast (12 nodes) on the light theme: the count inside a pressed category chip (`.opacity-70.tabular`) is too faint. Not touched by this change. | Build static, serve, run the a11y suite. |
| OCR high accuracy, Cancel (src/lib/pdf/paddle-engine.ts) | `node tests/e2e/cancel.mjs chromium` fails "OCR, high accuracy: Cancel stops PaddleOCR": 5 s after Cancel the page still uses about 23 % CPU (workers 6 → 1 and memory 1090 → 533 MB are back). Seen twice on an otherwise idle machine; the other three cancel tests pass. | Build static, serve on 3202, run the test with chromium. |
| footer (static build, `out/en/merge-pdf.html`) | `node tests/legal.mjs` fails: "footer has no Contact link" (the test wants an `<a href="mailto:…\|https:…">Contact</a>` in the footer). Not touched by this change. | Build static, run `node tests/legal.mjs`. |

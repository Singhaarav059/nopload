# Screenshot & Image Editor (`image-editor`): audit, research, new design

Owner's brief (12-08): redo the screenshot editor from scratch with a new method; research what
exists, learn from it without copying, and be better at in-place retyping, element selection and
moving with a clean background, speed and phone use. Test everything.

Code: `src/components/kit/custom/Shot.tsx` (entry) and `src/components/kit/custom/shot/*`;
pixel work in `src/lib/kit/lib/shot-vision.ts` (worker job `shot` in `src/lib/worker.ts`).
Tests: `tests/e2e/shot-editor.mjs` (fixtures in `tests/e2e/shot/fixtures.mjs`).

---

## 1. Audit of the old editor (`custom/image-editor/*`, 12-08)

Method: four realistic UI screenshots rendered by headless Chrome from known HTML (a settings
page in Arial, a chat in the system font, a receipt in Georgia, a dark dashboard with a gradient),
at 1× and 2×, driven with Playwright (`tests/.probe/audit-old*.mjs`, uncommitted). Each retype was
saved and diffed against the same HTML rendered with the new words (the truth). "mean" is the
mean absolute difference per channel (0–255) over the line's box; "bad" the share of pixels off
by more than 40.

| Case | Text read in | Retype vs truth | Untouched line vs truth |
|---|---|---|---|
| settings 1× (Arial 26 px bold) | 3.2 s | mean 4.6, bad 4.7 % | 41.2 / 24.3 % |
| settings 2× | 3.3 s | mean 6.7, bad 3.9 % | 41.6 / 21.7 % |
| chat 1× (system-ui 16 px 600) | 2.8 s | mean 11.4, bad 11.0 % | 19.0 / 12.2 % |
| receipt 1× (Georgia 14 px) | 3.0 s | mean 5.6, bad 5.4 % | 28.0 / 20.7 % |
| dark 1× (system-ui 26 px 600, gradient) | 2.9 s | mean 11.5, bad 9.2 % | 12.2 / 6.7 % |
| dark 2× | 2.8 s | mean 5.5, bad 4.2 % | 12.2 / 6.2 % |

Failures found, with evidence (crops in the session scratchpad `audit/cmp-*.png`):

1. **Retyped text doesn't match.** The matcher fits the letters' integer bounding box (threshold
   0.42) and makes up any width error with letter spacing, so a wrong size turns into wrong
   spacing; the error grows along the line (settings: the last letters sit about 1 px right).
   Weight 600 in the system font came out as 400/700 (chat, dark: mean 11.4 and 11.5, nearly as far
   from the truth as leaving the old words). Positions are whole pixels; DOM text sits on
   fractional pixels. Anti-aliasing isn't matched (the old letters' edges are softer or harder).
2. **Text editing isn't discoverable and waits.** Nothing is editable until "Edit text in
   picture" is pressed, and then nothing is clickable for about 3 s while every line is read.
3. **No element detection.** A button, chip or avatar has to be boxed by hand with the area or
   lasso tool; the box carries whatever background it caught, so a part moved onto a different
   colour drags a rectangle of its old background with it. (The fill left behind is clean on flat
   and gradient backgrounds: mean 0–0.3 in all four fixtures. That part works and is kept as an
   idea: fit the background.)
4. **Layout doesn't fit one screen.** At 1000×650 the tool list (236 px) and the settings
   (308 px) leave the picture 400×200 px (31 %); 10 controls are below the fold of their own
   panels and 32 buttons are under 40 px. The left tool list scrolls.
5. **Phone.** At 390×844 the file name overlaps undo/redo in the top bar; the bottom strip shows
   five tools with clipped names ("Select part of the…"), 18 controls lie off screen; 5 buttons
   under 40 px.
6. **Lag.** Dragging a rectangle on a 4K screenshot was smooth (16.7 ms average frame, vsync);
   the lag is in text: the line's look is matched on the main thread while typing starts, and a
   line matched between two keystrokes once split into two layers (fixed 12-07, but the design
   invites it).
7. **Selection.** Choosing a line didn't move the layout (checked), but picking anything
   required the right tool first; the select tool only picks layers you added.

## 2. Research

| Tool | Does well | Known failures / complaints |
|---|---|---|
| CleanShot X | Fast annotate, beautiful arrows, background "beautify", OCR to clipboard | No text replacement in place; Mac only; heavy app |
| Shottr | Tiny and fast; pixel ruler, colour picker, "remove" with background fill, OCR | Annotation basic; erase fill is rectangular and smears on gradients |
| Snagit (Smart Move, Grab Text) | Detects UI elements (OpenCV), moves them with background auto-fill; editable text | Users report lag on big captures, hard to pick layers once there are many; replaced text in a stock font; must "flatten" to finish |
| Xnapper | Auto-balance padding, gradient backgrounds, auto-redact of emails | Only presentation; no editing of content |
| Flameshot | Open, quick annotate, keyboard driven | Arrows/text look dated; no undo history beyond session, no element edit |
| macOS Markup | Everywhere, signature, shapes | Text boxes don't match anything, no erase/move of content |
| Windows Snipping Tool | Text actions (OCR, redact) | No in-place retype, no move |
| Photopea | Full layers, content-aware fill | Desktop-class UI, unusable on phones, slow first load, text replace is manual |
| Figma / Excalidraw / tldraw | Scene graph of immutable objects, separate static/interactive canvases (Excalidraw), exact undo, hit testing on shapes, pinch/pan | They edit vectors, not pixels |
| Photoshop (Match Font, Generative Fill), Canva Grab Text | Font suggestions; fill that looks plausible | Canva's own help says the font match "sometimes falls short" and bold/italic isn't carried; generative fill invents texture on flat UI and changes neighbouring pixels; online "change text in screenshot" sites paste a text box in a stock font over a blurred patch |

What we adopt: Excalidraw's split of a static scene canvas (redrawn only where something changed)
and an interactive overlay; Figma's immutable document with exact undo; Snagit's idea of
detected elements; CleanShot/Xnapper beautify; Shottr's speed.

What we avoid: generic inpainting on flat UI (smears and invented texture); "flatten to finish";
picking from a list to find a layer; a stock font for replaced text; waiting for OCR before
anything is clickable; panels that eat the picture.

What we invent (section 3): UI-structure detection without a model, self-checked background
reconstruction, font fitting by rendering and least squares on the letters' coverage with
sub-pixel position and an anti-alias curve, and soft cut-outs by un-mixing edge pixels.

## 3. Architecture

### Document (`shot/doc.ts`)
- `Doc = { w, h, base, objects[], crop, frame }`, immutable. `base` is an asset id; bitmaps
  live in an asset table (`shot/assets.ts`), never mutated, so a snapshot is a few pointers.
- Every edit is an object: `patch` (a reconstructed background or recoloured pixels, drawn
  onto the picture), `image` (a moved or copied part with its soft alpha, or an inserted
  picture), `text` (new text, or a retype: `orig` words + `under` patch; it draws nothing while
  its words are unchanged, so choosing a line changes no pixel), `rect`, `ellipse`, `line`,
  `arrow` (straight or curved through a control point), `pen`, `marker` (highlighter), `step`,
  `blur` (blur / pixelate / redact, a live filter of what's under it), `spot` (spotlight),
  `lens` (magnifier), `sticker` (emoji).
- History is a list of docs; undo and redo swap the doc, so they are exact.
- Rotate, flip and resize bake the patches into a new base and carry the live objects across.
- Save: the doc as JSON plus each asset as a PNG blob in IndexedDB (`shot/store.ts`), written
  0.8 s after each change; the intake offers "Continue editing".

### Rendering (`shot/render.ts`)
- One scene canvas at the picture's full size; the view is a CSS transform of it (zoom and pan
  never redraw). A change redraws only the union of the old and new bounds of what changed
  (clip, base, patches, objects that touch it).
- The overlay (hover, selection, handles, caret, crop) is an SVG in screen space updated from
  refs in `requestAnimationFrame`; pointer moves never touch React state. React renders the
  panels only when the selection or doc changes.
- Text is drawn to a cached alpha tile per object (font, size, spacing, the line's anti-alias
  curve), then tinted; a dragged text costs one `drawImage`.
- Export renders the same objects into a fresh canvas at full size, then crop and frame.

### Vision (worker job `shot`, `lib/kit/lib/shot-vision.ts`)
- **Detect** (on open, off the page): flat regions are labelled (neighbours within 2 levels),
  big ones are surfaces; a surface that is a rounded rectangle or ellipse and isn't the page is
  a box (button, chip, card, bubble, field, avatar, toggle); a thin outline round a surface is
  taken in. Lines of text come from `textfind.ts`. What's left, grouped, is icons and images.
  Elements nest (a label in a button in a card); a click picks the smallest, a second click its
  parent.
- **Background reconstruction**: under a part that is moved, deleted or retyped, the ring of
  pixels round it is fitted with a plane per channel (flat and linear gradients, which is most
  UI), with row and column interpolation (stripes, borders crossing the hole) and harmonic fill as
  rivals. Each is checked on a band of known pixels just inside the ring (filled as if missing),
  and the one that predicts it best wins. Texture synthesis (`inpaint.ts`) only when all are poor.
- **Soft cut-out**: an element's edge pixels are un-mixed from the background model
  (`p = B + α(C − B)`), so the part carries its own anti-aliasing and no rectangle of old
  background; it sits cleanly on any colour.
- **Recolour**: the flat region under a click (or a box's surface) and its blended edge
  pixels are moved from the old colour to the new by the same un-mixing; text on a button keeps
  its clean edges.

### Retype (`shot/retype.ts`)
- Lines are known at once (detection); the words are read with Tesseract (`textread.ts`) in
  the background right after opening, so a double-click edits straight away.
- The background under the line is fitted (as above); each pixel's coverage is un-mixed
  from it; the ink colour comes from the letters' solid cores.
- Every candidate font (system and served) and weight is drawn with the read words, sized from
  the letters' height, spaced from their width; the best few are refined by least squares on
  coverage over size, letter spacing and a sub-pixel origin, and an anti-alias curve
  (`α' = α^γ`) is fitted last. The result: same font, size, weight, spacing, colour, position
  and edge softness.

### Layout (`Shot.tsx`, CSS in `tools.css`)
- Desktop: one screen over the page. A 48 px top bar (close, name, undo/redo, zoom, copy,
  export), a 52 px icon rail of tools (tooltips with shortcuts), the picture, a 280 px panel for
  what's selected or the tool's options, and a document section (crop, turn, size, beautify).
  Panels scroll inside themselves only. Works at 1000×650 and on tall screens.
- Phone (≤ 760 px): top bar, the picture, a tool dock of 48 px buttons and a bottom sheet for
  options; pinch to zoom, two fingers to pan.
- Keys: V select, M box, Q lasso, T text, R rect, O ellipse, A arrow, L line, P pen, H highlight,
  N step, B blur, S spotlight, G magnify, E emoji, K recolour, C crop, Space pan, Delete,
  Ctrl+Z/Y, Ctrl+C/V/D, arrows nudge, Enter edits text, Escape ends.

### As built (12-08)
- `Shot.tsx` (intake: open, paste, drop, "Continue editing"; the editor loads only once a picture
  is chosen) → `shot/Editor.tsx` (state, history, keys, worker calls) → `shot/Stage.ts` (pointer,
  zoom, pan, pinch, overlay, all outside React) and `shot/Panel.tsx`, `shot/ExportPop.tsx`.
- Model `shot/doc.ts`, bitmaps `shot/assets.ts`, saving `shot/store.ts` (saves run in order and
  only the newest doc is written, so a slow older save can't overwrite a newer one), whole-picture
  changes `shot/ops.ts`, drawing `shot/render.ts` + `shot/text.ts`, geometry `shot/geom.ts`.
- Detection, fills, lifts, recolours and line analysis: `lib/kit/lib/shot-vision.ts`, worker job
  `shot` in `lib/worker.ts` (no new worker entry).
- Font fitting `shot/retype.ts`, three findings beyond the plan, each measured:
  (12-09: each of the three is now measured in the browser that's running, not assumed from
  Chrome: `shot/engine.ts`, section 5.)
  1. **Optical sizes.** Measuring a font at 100 px and scaling down is wrong for the system font
     (its shapes change with size): candidates are measured at the size itself.
  2. **Pages kern big text, canvases don't.** Chrome draws text of 20 px and up with
     `text-rendering: optimizeLegibility`; a canvas needs `textRendering`/`fontKerning` set to
     match. The fit tries both ("legible").
  3. **Pixel ratio.** A 2× screenshot's 52 px letters were shaped as 26 px type and enlarged; they
     are drawn that way (`dpr` on the text: set at size ÷ dpr, drawn scaled).
  Then a "round numbers" prior: a whole or half pixel size with no extra spacing is taken when it
  fits within 4 % as well, the origin refitted.
- Turned lines (found by the reader at any angle) are cut out upright, fitted, and set back at
  their angle; the background under them is turned back into place.
- Turn/flip/resize bake the picture's own changes (patches, the background under retyped lines)
  into a new picture and carry everything drawn on it across, still editable; blur strength is
  scaled with the picture.

## 4. Results (static build, Chrome, 12-08)

`tests/e2e/shot-editor.mjs`: 22/22. Retype against the truth (the same HTML drawn with the new
words), per line, mean absolute difference per channel over the line (0–255) / pixels off by more
than 40:

| Line | Old editor | New |
|---|---|---|
| settings 1× title, email (Arial 26/15 px) | 4.6 / 4.7 % | 0 / 0 %, 0 / 0 % |
| settings 2× title, email | 6.7 / 3.9 % | 0 / 0 %, 0 / 0 % |
| chat 1× name (system 16 px 600) | 11.4 / 11.0 % | 0.04 / 0 % |
| chat 2× name | — | 0.28 / 0.27 % |
| receipt 1× / 2× item (Georgia) | 5.6 / 5.4 % | 0.015 / 0 %, 0.01 / 0 % |
| dark 1× head, sub (system 26/14 px on a gradient) | 11.5 / 9.2 % | 0.32 / 0.34 %, 0.51 / 0.23 % |
| dark 2× head, sub | 5.5 / 4.2 % | 0.16 / 0.12 %, 0.05 / 0 % |

Over 12 lines: mean 0.115; worst 0.51. Threshold in the suite: mean ≤ 1.0 and ≤ 1 % bad. The line
is editable 0.3–2.5 s after a double click (the font fit), with the rest of the picture untouched
(whole-picture mean ≤ 0.2).

Moves: the gap left behind vs the truth with the part hidden: mean 0 (settings, chat, receipt),
0.12 (dark gradient); the part arrives intact (mean 0.02–0.07 against the original). Deleting the
chip: mean 0. Recolouring a button keeps its white words.

Phone: the open options sheet has a fixed height; the picture refits, centred, in the space above it,
and again when it closes. The tool row shows whole buttons only: as many as fit, sized to fill the
row, snapping one at a time, the row padded so its last screenful is whole too, its edge softened
while there's more. Dark theme: bars, options, sheet and export checked dark at 1280 and 390.

Behaviour: choosing anything changes no pixel and no layout box (CLS 0); undo and redo are
pixel-exact over 4 mixed edits; a reload reopens with an identical export; every tool draws; 17
tool keys, nudge, duplicate, delete, undo, zoom; 1000×650 shows all 19 tools and the top bar with
a 552 px picture; 390×844 has 44 px targets, no sideways scroll and a sheet from 394 to 782 px.
On a 4K screenshot, dragging a rectangle or a lifted part ran at 16.7 ms a frame (vsync) with no
long tasks; parts were found 5.3 s after opening (off the page; drawing works meanwhile). (12-09:
0.3 s, section 5.)

Also passing: `retype.mjs` (moved to the new editor), `appshell`, `dialogs`, `a11y`, and the QA
check that a blur still hides what it covered after a resize (it didn't: pixelation now shrinks
step by step so fine stripes can't come through, and blur strength scales with the picture).

Speed (static build behind a brotli proxy, mobile Lighthouse 13.7, 5 runs): 95, 100, 100, 100, 100
(median 100; FCP and LCP 1.5 s, CLS 0, TBT 0–230 ms). What it cost before: the drop target was drawn
by the tool's code after it loaded, so the largest paint waited for the JS (LCP 4–6 s, CLS 0.27).
It is now in the page's HTML at the tool's full height and full width, and its text is short
enough that the page's title stays the largest paint even when the code swaps it in. The editor,
its worker and the text reader load only once a picture is chosen.

i18n: 114 new phrases for the page (undo and redo name their step through the same table). 12-09:
all of them, the undo and redo labels and their 22 step names included, are in all 31 languages
(`kit-i18n check`: nothing missing for any language).

Known limits (12-08, see section 5 for what changed): text matching was checked in Chrome only;
detection is for UI screenshots; on photos the "parts" are coarse (a free box or lasso still works,
with texture fill).

## 5. 12-09: parts in 0.3 s, text matching that measures the browser it runs in

### Finding parts on a 4K screenshot

Measured in the static build, Chrome, from the file being chosen to the parts being known (median
of 3, `tests/.probe/time-detect.mjs`), before (main at 9453698e) and after:

| Picture | Before | After |
|---|---|---|
| settings, chat, receipt, dark @1× | 418–451 ms | 78–91 ms |
| the same @2× | 477–571 ms | 101–132 ms |
| settings, chat, receipt, dark at 3840×2160 | 1725–1769 ms | 289–316 ms |
| a busy 3840×2160 (every fixture twelve times over) | 1973 ms | 529 ms |

The parts and lines found are identical on every picture: `shot-editor.mjs` runs the old code
(`tests/e2e/shot/reference-*.ts`, copied at 9453698e) on the same pixels in Node and compares
the JSON. What made the difference, each exact:
1. **React's Suspense hold (300 ms of every open).** The editor was `lazy()`; React 19 holds a
   suspended part back for 300 ms before showing it. It's now imported with the picture's other
   modules and rendered directly (`Shot.tsx`).
2. **Morphology by doubling, four bytes at a time** (`textfind.ts`): running max/min over 9 pixels
   as windows of 1, 2, 4, 8 combined in place, on 32-bit words compared byte by byte with bit
   tricks; the vertical pass runs along rows. A randomized check against the byte-by-byte version
   (kept as `passBytes`, used on big-endian machines) found no difference.
3. **Only where something is going on.** A 64-pixel tile whose 3 × 3 neighbourhood spans fewer
   than LOW (20) grey levels can hold no mark (a top-hat there is under that span), so the
   morphology runs only on runs of busy tiles, cut out with a 2r margin: flat pages and gradients
   cost nothing. (The coarse tile minima and maxima are the pyramid's first level.)
4. **Flat regions without maps per pixel** (`shot-vision.ts`): union–find whose roots are each
   region's first pixel, so labels don't depend on join order; a pixel joined to its left neighbour
   just hangs under it; whole-pixel equality as one 32-bit compare; per-region counts and boxes in
   arrays, not Maps (8 million lookups each before).
In Node the detect job alone went 1.55–1.65 s → 0.17–0.23 s on the four 4K fixtures, 1.85 → 0.37 s
on the busy one, 1.97 → 0.50 s on a 4K "photo" of 4000 random discs. Splitting the work across a
second worker wasn't needed (and would cost a worker start and a 33 MB copy).

### Text matching that doesn't depend on Chrome

`shot/engine.ts` measures, once per page (and once per font, when it's first a candidate), what
this browser does with text; `retype.ts` uses the answers. What each probe replaced:

| Probe | Was (Chrome's habit) | Chrome says | WebKit says |
|---|---|---|---|
| `legibleFrom(font)`: the size from which the canvas's default drawing stops matching the page's text, so the fit also tries the legible drawing (optimizeLegibility, kerning on) | 20 px for every font ("pages kern from 20 px"; tried from 17) | system font 21 px, Arial every size (Chrome's canvas "auto" is a hair wider than its pages at all sizes) | never: its canvas draws as its pages do |
| `legible`: the canvas has textRendering or fontKerning | assumed | yes | no (neither knob) |
| `opsz(font)`: shapes change with size | assumed for every font | system font yes, Arial no | the same |
| `letterSpacing` on a canvas | assumed (spacing silently dropped where missing) | yes | yes; without it the fit keeps spacing 0, so what's matched can be drawn |
| `scaledSame`: text set at s/2 drawn 2× is the same as at s | pixel-ratio candidates always tried | no | no; where yes they're skipped (same drawing) |
| `bbox`: measureText's boxes match the ink | trusted | yes | no (left always 0, right the advance): the fit measures each candidate's ink from its pixels |

Found while running in WebKit: Safari's IndexedDB can fail on Blobs, so the saved doc now keeps
each PNG as bytes (docs saved earlier with Blobs still open); the recolour check read one fixed
pixel of the title, which is a letter's edge where WebKit places it (now: the title's darkest
pixel). Copying is checked by reading the clipboard back only in Chromium (no other engine lets a
test read it).

Results, static build:
- Chromium: retype over 12 lines mean 0.115, worst 0.51 (unchanged).
- **WebKit (Playwright webkit-2370, real): retype over 12 lines mean 0.120, worst dark@2× sub 0.60 /
  0.64 % bad; the rest of the suite passes too** (moves, delete, undo/redo exact, reload, every
  tool, layouts, phone, dark theme, 4K drag at 16.7 ms, parts identical to the slow path).
- Chromium, each probe outcome forced (`window.__shotEngine`, or the canvas feature taken away for
  real), retype on the four 1× fixtures against Chrome's own truth: no canvas letterSpacing, boxes
  off, one way of drawing as the page (every context starts legible and the knobs are gone, as in
  Safari), legible at every size, no optical sizes, scaled drawing the same: all within the
  suite's limits (worst line mean 0.51).
- **Firefox: not run for real.** Playwright's firefox-1555 doesn't start on this macOS ("Could not
  find profile folder"); its outcomes are covered only by the forced probes above. A real Firefox
  run is still pending.

Checks (12-09, static build): `shot-editor` chromium 31/31 (retype mean 0.115; 4K drag 16.7 ms a
frame, no long tasks; CLS 0), webkit 25/25 (parts on 4K in 0.37 s, busy 4K 0.68 s: the 1 s limit
is asserted in Chromium only), `retype` 15/15, `appshell` 15/15, `dialogs` 11/11. `a11y` 2/10, the
same 8 colour-contrast failures on main's build (home's web-only label, compress's step bar and
its pdf-extras link), nothing in the editor. Lighthouse 13.7 mobile on `/en/image-editor` behind
brotli: 99, 99, 99 (FCP and LCP 1.7 s, CLS 0, TBT 0).

Known limits now: real Firefox runs pending; detection is for UI screenshots (on photos the
"parts" are coarse).

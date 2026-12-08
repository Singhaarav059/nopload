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

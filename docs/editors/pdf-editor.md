# Edit PDF: audit, research and the new editor

Tool `edit` (slug `edit-pdf`). Promise: change anything already in a PDF (text, pictures and
shapes, even on scans) and add text, images, drawings and white-out.

This document has three parts: what was wrong with the old editor (with evidence), what other
editors do well and badly, and how the new editor works. Test numbers are in the last section.

---

## 1. Audit of the old editor (12-08)

**Method.** The old editor's own suites were run against a local static build: `editcontent`
4/4, `textedit` 1/1, `retype` 15/15, `forms` 4/4 and `edittools` 3/4. The fourth `edittools`
test fails on Sign's tick. The old editor was then driven with Playwright on a new corpus
(`tests/pdfedit/corpus.mjs`, made on the fly). The corpus has:

- `report`: a Chrome "Word-style" report with subset CID TrueType fonts, justified text, a
  list, a table, a photo, a vector chart, a link and bookmarks;
- `paper`: a two-column paper in STIX, which Chrome writes as Type 3 fonts, with ligatures;
- `type1`: a TeX-style document with a CFF Type 1 font, a Differences encoding with the fi
  ligature and no ToUnicode; words are spaced by TJ gaps and there is kerning;
- `cff`: a CIDFontType0 (CFF) subset from pdf-lib, with ligatures;
- `form`, `scanned`, `rotated` (/Rotate 90 and text turned 30°), `columns` (three columns);
- `rtlcjk` (Hebrew, Arabic, Chinese, Japanese), `shapes`, `type3`;
- `locked` (owner password only) and `big` (200 pages).

For each file the probe retyped the first paragraph with `" Zürich €42 fiß"` and saved. It then
checked the result with qpdf `--check`, `pdftotext`, `pdffonts`, counts of annotations, links,
fields and bookmarks, and screenshots.

**Failures found:**

| # | Failure | Evidence |
|---|---------|----------|
| 1 | **Font substitution.** A paragraph that needs one letter the subset lacks is retyped in a stand-in for every letter, with no fitting. | `report`: the heading came out in Arimo-Bold, not Arial-BoldMT, while the panel said "Keeps its font, Arial-BoldMT". `type1` (a Times-like serif): the paragraph came out in Tinos. `cff` (STIX, a serif): it came out in Arimo, a sans. `type3`: Arimo. |
| 2 | **Wrong reflow and overlap.** A one-line heading wraps inside its own tight width and runs into the text below. | `paper`: "On the Efficiency…" wrapped onto the author line. `columns`: the masthead wrapped over "Story 1" and "Story 4", across the rule. |
| 3 | **Paragraphs found wrongly.** Lines in columns are not grouped. | `columns`: 43 "paragraphs" for 19 real blocks. |
| 4 | **Text order broken after save.** | `columns`: the new words were read interleaved with the next column ("The Rivers Zürich Story 4 Story €421 fißide Times"). |
| 5 | **Type 3 text garbled after save.** | `paper`: the saved file's text read as "ffi ff ffi ff …". |
| 6 | **Encrypted but openable files fail.** | `locked`: "Expected instance of PDFDict, but got instance of undefined". Nothing could be saved. |
| 7 | **Scanned page needs an extra hidden step.** | `scanned`: no editable objects until OCR is started from a separate control. The suite's flow works; a first-time user sees nothing to click. |
| 8 | **File size blow-up from stand-in fonts.** | `type3`: 1.3 KB became 19 KB. `cff`: 6 KB became 25 KB. `report`: +25 %. |
| 9 | **Slow saves.** | About 4.8 to 5.1 s for every file, even a 1 KB one: the whole file goes through PDFium wasm. |
| 10 | **One page at a time.** | `big`: a "1 / 200" pager with no continuous scroll and no thumbnails rail. Pages can't be reordered or turned in the editor. |
| 11 | **Layout at 1000×650.** | The toolbar is clipped ("Ima…"), and only the top half of the page shows at 100 %. |
| 12 | **Nothing kept on the device.** | Edits are lost if the tab closes. Only the language-change session is kept. |

What held up: selecting caused no layout shift (0 px in every case). qpdf passed on every saved
file. Links, fields and bookmarks survived (PDFium keeps them).

---

## 2. Research: how others edit existing text

| Editor | How it edits existing text | Strengths | Known failures and complaints |
|---|---|---|---|
| **Adobe Acrobat (Edit PDF)** | Rebuilds text into paragraph boxes from the content stream and reflows inside each box. Uses the embedded font when it's fully embedded. With a subset it substitutes a system font: "the font is not available" warnings. | Real paragraph reflow; edits stay text. | Font substitution on subsets is the most common complaint: the changed paragraph switches typeface. Boxes are sometimes split oddly (one per line in columns). Heavy app. |
| **Foxit PDF Editor** | Paragraph and line editing modes; similar substitution. | Fast; "line mode" avoids reflow damage. | The same subset-font substitution; justified text loses its justification. |
| **PDF Expert (Readdle)** | Detects paragraphs and edits in place on macOS and iOS. | Polished, quick. | Substitutes fonts; poor with Type 3, CID and right-to-left text. |
| **Sejda / PDFescape / Smallpdf / iLovePDF "edit"** | Mostly **overlays**: a white box over the old text and new text on top. Sejda can edit text in place in simple fonts. | Works on anything. | The old text is still in the file (copy, search and redaction leaks). Wrong font and size. A visible box on tinted paper. |
| **Stirling-PDF** | Converts to an intermediate form (e.g. via LibreOffice or HTML) and back, or adds annotations. | Open source, self-hosted. | Round-trips change the layout. Annotation edits aren't content edits. |
| **PDF.js editor layers** | Adds FreeText, Ink, Stamp and Highlight **annotations**. Never edits page content. Text layer: absolutely positioned spans scaled to the glyph run widths. | Safe: the original stays intact. Its text-layer approach (spans stretched to the run width) is a good model for hit-testing. | Can't change existing text. |
| **Nutrient / PSPDFKit Web** | Content editor (paid): text blocks detected, edited with font fallback, written back to the content stream. | Real content editing in the browser. | Large commercial SDK. Fallback fonts on subsets. Detection of complex layouts varies. |
| **Apryse WebViewer content edit** | Paragraph detection and reflow in WASM; full font handling, with substitution when glyphs are missing. | The most complete web content editor. | Size and licence. Still substitutes on subsets. |
| **LibreOffice Draw PDF import** | Each text run becomes a separate text frame. | Everything editable. | Paragraphs are shattered, fonts substituted, the layout drifts. Saving re-renders the whole file. |

**What we adopt:**

- Acrobat's paragraph boxes with reflow.
- PDF.js's idea that what you see is the renderer's own drawing.
- Real content edits, not overlays: old glyphs are removed from the stream.

**What we avoid:**

- Substituting whole paragraphs when one letter is missing.
- White-box overlays for text.
- Round-tripping through another format.
- Rewriting the whole file on save.

**What we invented:**

- **Glyph surgery on subsets.** A missing letter is first made from the font's own outlines: an
  accented letter becomes a composite of its base and accent glyphs, with the accent centred
  and lifted for capitals. Otherwise the outline is borrowed from a metrically matched open font
  (Arimo/Tinos/Cousine/Carlito/Caladea, Noto for other scripts). It is *fitted*: x-height
  measured from the subset's own `x`, widths matched by the median ratio of letters both fonts
  have. It is then merged into a copy of the PDF's own TrueType program. Existing glyph numbers
  stay the same, so the paragraph keeps its own font and only the new letters are borrowed. CFF and
  Type 1 programs get the same: a copy of their own program (as CFF) with the new glyphs (cff.ts);
  only Type 3 fonts get a fitted companion font for just those letters. The inspector
  names the letters it borrowed or made.
- **The preview is the file.** While typing, the paragraph's band of the page is redrawn by
  pdf.js from the PDF as it will be saved. The caret comes from the same layout function the
  writer uses (`reflow.ts`), so the caret and the saved glyphs can't disagree. There is no
  look-alike HTML text and no old text showing through.
- **Operator-exact edits and incremental save.** Edits splice only the operators they touch. A
  removed glyph becomes a TJ adjustment of the same width, so nothing after it on the line
  moves. Saving appends only the changed objects after the original bytes (an xref stream if the
  original used one). Bookmarks, forms, links, metadata and untouched pages are byte-identical.
- **Self-describing paragraphs.** Text the editor writes is tagged as marked content:
  `/Span <</AllKit true /W … /G … /I … /R … /X … /A /justify>> BDC`. Opened again, it is exactly
  one paragraph with its own box, line gap, indents and alignment.

---

## 3. Architecture

```
src/lib/pdf/edit/                      (worker side unless noted)
  lexer.ts     content-stream tokens and operators, each with its byte span
  cmap.ts      ToUnicode and embedded encoding CMaps; pdf.js's binary predefined CMaps (bcmap)
  glyphnames.ts  Adobe Glyph List subset and the base encodings
  sfnt.ts      TrueType/OpenType/WOFF reader and writer: outlines, composites, GSUB, extendFont, newFont
  cff.ts       CFF reader and writer: Type 2 charstrings to outlines and back, Type 1 programs
               converted to CFF (hints kept), TrueType quadratics to cubics, CID-keyed copies
  shape.ts     Arabic joining forms and lam-alef (presentation-form keys), Unicode bidi (UAX #9)
  gpos.ts      GPOS pair kerning, cursive, mark-to-base/ligature/mark; the old kern table
  programs.ts  what glyphs an embedded program has (TrueType, CFF incl. CID-keyed, Type 1 eexec)
  font.ts      PdfFont: decode codes -> text and widths; has(code); encode(text), longest match first
  interp.ts    the page interpreter: graphics and text state, form XObjects, inline images
  layout.ts    lines -> paragraphs: direction groups, column gaps, line spacing, alignment, lists
  reflow.ts    paragraph layout (used on the page AND in the worker)
  donor.ts     missing glyphs: composites, borrowed and fitted outlines, companion and plain fonts
  session.ts   EditSession: per-edit states (undo = pop), ops, text blocks, staging, saving
  incremental.ts  appends changed objects; classic xref or xref stream; reachability
  job.ts       the "pdfedit" job of src/lib/worker.ts (no new worker entry)
  client.ts    page side: one worker per open document
src/components/pdfedit/
  PdfEditor.tsx  shell: toolbar, pages rail, virtualized pages, inspector, keys, autosave, pinch
  PageView.tsx   one page: pdf.js canvas, the live layer, pick boxes, frames, drawing tools
  TextBox.tsx    caret, selection and input (hidden textarea: IME, dictation, paste)
  scanpatch.ts   retyped scan lines: inpainted paper, matched font, the scan's blur and grain
  autosave.ts    IndexedDB, keyed by a hash of the file
  geometry.ts    page space <-> screen, with /Rotate
```

**Model.** A page is parsed into:

- **runs**: one per shown string, with font, size, Tc/Tw/Tz/rise, render mode, colours, the
  CTM, Tm, and per glyph its code, text, offset and advance;
- **images** and form XObjects, with their CTM;
- **shapes**: from the path's first operator to its paint operator, with bounding box, colours
  and width.

Layout analysis turns runs into paragraphs: direction groups, baselines, column-gap splits,
size and face continuity, steady line spacing, "a short line ends a paragraph", bullets, and
alignment detection.

**Edits.** Each op is applied to the state the previous ops left:

- `text`, `addText`, `delete`, `move` (page-space matrix, conjugated by the CTM at the drawing
  operator), `restyle`, `replaceImage`, `addImage`, `addPath`, `addLink`, `scanLine`;
- `pages`: order, turns and blank pages.

Undo pops a state, so the result is exact by construction (the test checks the bytes).

**Fonts on typing.** In order:

1. the font's own code (ligature glyphs where the text has the letters), through its CMap: Identity,
   an embedded CMap, or a predefined one (UniGB-UCS2-H, 90ms-RKSJ-H, …, read from pdf.js's
   `cmaps/*.bcmap` in the vendor folder when a font names one, with the Adobe collection's
   `Adobe-<Ordering>-UCS2` map for text when there's no ToUnicode);
2. the extended copy of the program: TrueType (glyf), or CFF of any kind (bare, CID-keyed,
   OpenType's, Type 1 converted). It keeps the program's glyph numbers and charstrings and adds
   glyphs made from its own outlines (base + accent) or borrowed and fitted;
3. the fitted companion font (Type 3 only now);
4. for new text, the nearest paragraph's font, or a plain family.

**Shaping and bidi (shape.ts, used by `reflow.ts` on the page and in the worker).**

- A line with right-to-left text is put in visual order by the bidi rules (weak types,
  neutrals, numbers, trailing spaces, mirrored brackets); Hebrew needs nothing more.
- Arabic letters take their joining form from their neighbours (joining types from Unicode's
  presentation forms; transparent marks skipped), and lam + alef is one ligature glyph.
- A form is asked of the font by its presentation-form code point. The font answers, in order,
  from its GSUB (init/medi/fina/isol singles from the letter's glyph, rlig/liga for lam-alef), its
  cmap (presentation forms), or the forms the page itself drew (each glyph's form is worked out
  from its neighbours on the page, so a Chrome subset with no GSUB and no cmap still answers).
  A form it lacks is borrowed (Noto Sans Arabic, fitted to the font's own letters), as any
  missing letter is.
- ToUnicode always names the letters, never the forms, so the text reads back as typed (a
  lam-alef's two letters in visual order, as pdf.js and poppler expect). A space a subset has no
  glyph for is left as a gap as wide as the page's own word gaps.

**Vertical text (WMode 1).** An Identity-V or `-V` CMap font is read as columns: each column is a
line whose direction runs down the page, lines go right to left, glyphs advance by W2/DW2 and
sit on their vertical origins. Retyping lays the column out with the same paragraph layout and
writes each glyph at its vertical origin with its own Tm. A copy for borrowed letters is
Identity-V too, with the original's W2. On the page the caret runs across the column, the
selection down it, and the arrows follow the column.

Emission places every glyph exactly where the shared layout put it, using TJ adjustments.
Justification, ligatures and rounding therefore can't drift.

**Saving.** The page dict is re-staged under its own object number, with a new Contents stream
and merged Resources. New objects are walked by reachability, then
`writeIncremental(original, changed)` runs. Damaged files without a usable `startxref` fall back
to a full pdf-lib save. Encrypted-but-openable files are decrypted with qpdf first; the
inspector says the owner password is gone.

**UI.** It is one screen (`useEdFit`, `.ed`):

- docked toolbar, a rail of lazy thumbnails, and pages under an IntersectionObserver
  (canvases are freed for far-away pages);
- an inspector that scrolls on its own;
- phones: the inspector becomes a bottom sheet, the rail a drawer, and pinch zooms;
- keys: V T D H R O L A W K tools; Ctrl+Z / Ctrl+Shift+Z; Ctrl+S; Delete; arrows nudge; + and −
  zoom.

Picking or hovering only draws outlines over the page, so nothing moves.

**Second pass (12-08).**

- **Old tools back:**
  - the eraser really removes content: letters whose middle is inside the box, and pictures or
    shapes wholly inside it;
  - stamps are vector, in Helvetica Bold;
  - ticks and crosses;
  - sticky notes are real Text annotations;
  - pen gestures: a scribble over words erases them; a loop offers highlight, white-out, erase
    or keep as drawing.
- **Paragraph growth:** a paragraph that grows offers "Move the text below down". Its column
  (everything under its old bottom that overlaps it) moves down by the new lines, as one edit
  with one undo:
  - whole text objects get a `cm`;
  - pictures and shapes are wrapped;
  - paragraphs that share a text object with text that stays are rewritten in place in their
    own fonts.
- **Owning the screen:**
  - while the editor is open the site header is solid, and the steps tip isn't shown;
  - on phones the editor is portalled over the whole screen: its own bar, a snapping tool row
    with Options beside it, and the page above the settings sheet;
  - keys typed right behind a click that opens a text box are kept for it (they used to fall to
    the one-letter tool shortcuts).
- **Engine fix:** the model cache is keyed by the state object (a paragraph push stores two
  steps as one edit, and a counter-based key could return a stale page).

**Honest limits.**

- Contextual GSUB (chained substitutions, calt, Urdu nastaliq) isn't applied, and a letter a
  font's GSUB decomposes into a skeleton and dot marks (Noto Sans Arabic does) is drawn
  composed: vowel marks go on the skeleton's anchors, but the dots can sit a pixel from where a
  browser puts them (2 % of ink pixels on vocalised text, 0.5 % on plain).
- A mark between a lam and its alef can't keep its place in the text: the lam-alef is one glyph.
- A Chrome subset has no GSUB and no cmap, so only the forms its page drew can be its own; other
  forms, digits and lam-alef are borrowed from Noto Sans Arabic.
- A CMap with no file in pdf.js's set is typed as Identity only when the page reads that way
  (checked against the program); otherwise it is drawn but retyped in a stand-in.
- Text inside a form XObject is rewritten into the page's own stream.

**Positioning, ligatures, Hebrew (12-09, second pass).**

- When the program has GPOS (or an old kern table), retyped text is positioned by it: pair
  kerning, cursive joins and marks on their bases (mark to base, ligature and mark), with the
  script's own features and GDEF classes. Kerning stops at word spaces, as browsers shape word
  by word. The layout asks the worker for these positions, so the caret matches the file; marks
  are written as glyphs of their own, each at its anchor.
- Ligatures are re-formed: the ones the page drew (by ToUnicode: fi, fl…) and any two or three
  letters the program's GSUB liga/rlig joins. They read back as their letters.
- Hebrew letters a subset lacks are borrowed from Arimo, Tinos or Cousine Hebrew (the vendor
  step copies those slices from the existing @fontsource packages). CJK already borrows from the
  bundled Noto Sans SC/JP slices.
- Type 1 programs keep their hints in the CFF copy: stems, and hint replacement as hintmasks.

### Editing a picture of the page (M2, 12-09)

A picked picture has **Edit picture**. It opens in the Screenshot & Image Editor with every
one of that editor's tools, and **Put back in the PDF** returns it to the page.

- **Taken out as it is.** `session.imageFile` copies the image object alone onto a one-page
  PDF, and pdf.js decodes it (`pdfjsimage.decodeImagePdf`). That covers every image kind:
  JPEG, Flate, JPEG 2000, JBIG2, CCITT, Indexed, CMYK and the rest. A soft mask comes back
  as transparency. Inline pictures, forms and stencil masks aren't offered.
- **Put back at its own size.** A crop goes back as transparency: the picture's box is
  unchanged, so it stays exactly where it was. An opaque JPEG goes back as a JPEG at quality
  0.92; anything else goes back as PNG (Flate), with a soft mask where there is transparency.
- **The page's drawing is left alone** (`editImage` op):
  - The picture is drawn once on the page: its name in the page's resources is pointed at the
    new picture. The content stream isn't touched, byte for byte.
  - The name is drawn more than once on the page: only that drawing's `Do` operand changes,
    to a new name.
  - Other pages drawing the same picture keep the old one: resources are copied per page when
    written.
  - The picture's shape changed (turned a quarter turn), or it sits in a form or is inline: it
    is fitted into the old box, as Replace does.
- **Keys stay with the open editor.** While the image editor is open, the PDF editor's
  shortcuts (undo, tool letters, Escape) don't run.
- **Tests:** `tests/e2e/pdf-image.mjs`, in Chromium and WebKit. Page streams are compared
  decoded, resource references are compared before and after, the soft mask's alpha is checked
  inside and outside the crop, and the saved file goes through qpdf `--check`.

---

## 4. Test results

`node tests/pdfedit/engine.mjs` (Node, pdf.js rendering at 2×, qpdf wasm) and
`node tests/e2e/pdf-editor.mjs chromium` (static build). Results on 12-08 (and 12-09 for the
former limits, below):

- **Pixels outside the edit:** 0 changed for every kind of PDF in the corpus. That covers report,
  paper (Type 3), type1 (CFF), cff, form, rotated, columns, rtlcjk, shapes, type3, locked and big:
  12 of 12 files, about 2 million pixels each.
- **Ground truth.** The text was retyped, then compared with pdf-lib drawing the same text:
  - Helvetica: 0 px differ;
  - an Arimo subset with borrowed, fitted letters: 0 px differ by more than 25 %, and 1,832
    anti-aliasing pixels differ slightly.
- **Content:**
  - new text reads back through ToUnicode in every case;
  - qpdf `--check` passes on every saved file;
  - every operator outside the edit is byte-identical;
  - the original's bytes are the saved file's prefix (incremental update).
- **Preservation:** pages, annotations, links, form fields and bookmarks are unchanged, and a
  form still fills after the edit.
- **Growth:** +0.7 KB (Type 3) to +19 KB (a report gaining six borrowed glyphs).
- **Undo:** after undoing, the saved file is byte-identical to the original.
- **Accents:** é and è are made as composites of the subset's own e and accents. ï is borrowed,
  because the subset has no dotless i.
- **Speed:**
  - in Node: 200-page open 32 ms, a page parsed in 10–12 ms, edit and save 6 ms;
  - in Chrome: 200-page first page about 1 s, scroll frames median 16.7 ms and p95 22–46 ms, an
    edit committed in 0.3–1.4 s.
- **The four limits closed on 12-09** (`node tests/pdfedit/engine.mjs`, section 5):
  - Arabic in rtlcjk's GeezaPro subset: 20 forms learned from the page; "مرحبا بالعالم 2026، هذا
    مستند لا" retyped with only the digits and lam-alef borrowed; pdf.js reads back the typed
    string; 0 px outside. Against Chrome shaping the same words in GeezaPro.ttc (FontFace), both
    at 2×, blurred 3×3 and placed at their best whole-pixel offset: the same 4 words, 9 of 1,409
    ink px differ by more than 25 % inside them (0.64 %). The whole line is 6 px of 240 narrower
    than Chrome's: the subset has no space glyph, so a word gap is the page's own measured gap.
  - Arabic in a font with GSUB (Noto Sans Arabic embedded whole): every form from its GSUB, none
    borrowed; positioned by its GPOS. Against Chrome drawing the string in the program extracted
    from the PDF (kerning on): 19 of 3,638 ink px differ by more than 25 % (0.52 %); vocalised
    ("مَرْحَبًا بِالْعَالَمِ، هٰذَا لا", marks on their anchors): 65 of 3,234 (2.01 %).
  - Latin kerning (Arimo whole, GPOS pairs): 3 of 5,098 ink px differ from Chrome (0.06 %).
  - Ligatures: the type1 file's fi and fl come back as its own codes 2 and 3; Carlito's GSUB
    ligatures (ffi, fi, ft…): 0 of 2,453 ink px differ from Chrome.
  - Hebrew with digits and Latin: read back in logical order by the editor and pdf.js; ט and ב,
    missing from the subset, borrowed from Tinos Hebrew.
  - A CMap name no viewer ships, with codes that are CIDs: typed as Identity in its own font.
  - 90ms-RKSJ-H: retyped in its own font as Shift-JIS codes (no ToUnicode; text from
    Adobe-Japan1), 0 px outside; a missing kanji borrowed into a copy of its program.
    UniGB-UCS2-H likewise.
  - UniJIS-UCS2-V: a three-column page retyped top to bottom, read back as one vertical
    paragraph, columns right to left; borrowed letters in an Identity-V copy; 0 px outside.
  - Type 1 (FontFile, eexec): ü and é made from its own charstrings, € borrowed into the CFF
    copy; the copy's own letters match the Type 1 original: 0 of 15,040 px differ, hints kept.
  - CID-keyed CFF (STIX subset): its letters through the copy: 0 of 17,045 px differ; é, è and
    Ü made from its own base and accent charstrings.
- **Browser:** picking text changes 0 pixels with 0 layout shift. Undo/redo, restore after a
  reload, the language-change resume, pages (turn, add, delete), one screen at 1000×650, the
  phone layout (a swipe scrolls and picks nothing; a sheet; pinch) and scan retyping all pass.

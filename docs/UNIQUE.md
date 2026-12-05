# AllKit: what makes each tool ours

Written 2026-12-05. For every tool: what the big sites do, and one thing AllKit adds that they don't. Each idea runs in the browser, on the device, with what is already installed. No new npm packages.

**How to read a line:** `slug` — **Them:** what competitors do — **Us:** our addition — effort.

- **Effort:** S is under half a day, M is 1 to 3 days, L is more than 3 days.
- **★** marks the 40 highest-impact items. They are listed again, in batches, under Build order.

**Competitors:**

| Short name | Site |
|---|---|
| iLP | iLovePDF |
| iLI | iLoveIMG |
| SP | Smallpdf |
| JK | Jellykit (jellykit.site, about 546 local tools) |
| TW | TinyWow (uploads files and deletes them after an hour) |
| P24 | PDF24 Tools |
| AA | Acrobat online |
| PP | Photopea |

"Them: same" means the competitors offer only the basic function.

**Already ours, so not proposed again:**

- **Editing:** existing text, paragraphs re-wrapped in their own font, scanned-text retyping, an objects panel, find and replace, undo.
- **Signatures and redaction:** PAdES signing with a checker; true redaction with a verification report and PII quick marks.
- **Compression and photo kit:** compress to an exact size; the exam photo kit.
- **Conversion:** statement mode and a totals check in PDF to Excel; PDF/A up to 3a with checks; LibreOffice in the browser.
- **Scans and OCR:** OCR with Tesseract and PaddleOCR; clean-up-scans (straighten, upright, borders, whiten).
- **AI on the device:** BiRefNet and MODNet cutouts; Real-ESRGAN upscaling.
- **Workflow:** workflows and recipe links; saved settings; drop anything.
- **Converters:** one converter per family (image, data, text, code, media, colour, unit, PDF convert bar).
- **Codes:** QR with a logo; Data Matrix.
- **Media:** WSOLA tempo change, LUFS loudness, a stabiliser, lossless split, join and loop.
- **Editors and tools:** Doc, Sheet, Slides and Screenshot editors; the image editor that retypes OCR'd text; the HTTP client.
- **Business:** invoice UPI QR; Bates numbering with continuous numbers and an exhibit index.

**Engines this plan builds on (all present):**

| Area | Engines |
|---|---|
| PDF | pdf.js, pdf-lib with fontkit, PDFium (objects, redaction), qpdf |
| OCR and layout | Tesseract (127 languages), PaddleOCR PP-OCRv5 (onnxruntime-web), layout.ts (XY-cut, figures), tables.ts |
| AI models | BiRefNet, MODNet, Real-ESRGAN |
| Images | jsquash (MozJPEG, WebP, AVIF, JXL, oxipng), libheif, utif2 |
| Media | mediabunny (WebCodecs) with AAC, MP3 and FLAC encoders |
| Office | LibreOffice wasm, docx, docx-preview, mammoth, exceljs, pptxgenjs |
| Files and codes | fflate, jszip, diff, jsQR |
| Crypto | node-forge, pkijs, asn1js, WebCrypto |
| Fonts | @fontsource fonts: Carlito, Caladea, Arimo, Tinos and Cousine (metric-compatible with Calibri, Cambria, Arial, Times and Courier), Noto for 10 scripts, Caveat and others |
| Browser APIs | Chrome's built-in Translator and LanguageDetector; Window Management; File System Access |

---

## Build order

The 40 ★ items in 13 batches. Each batch can go to its own agent: no two batches own the same source file.

**Rules for the files every batch shares:**

- **tools.ts and dict/en.ts:** in `src/lib/tools.ts`, edit only your own tool's block. In `src/lib/i18n/dict/en.ts`, add new keys only, next to your tool's existing keys. Translate into the other 31 languages in one pass after all batches merge.
- **KitWorkspace.tsx:** only Batch 9 may touch `src/components/kit/KitWorkspace.tsx` (one line in `CUSTOM`).
- **Merging:** merge batches one at a time. Run e2e tests once, at the end.

| Batch | ★ items | Files it owns |
|---|---|---|
| 1. Page engine | merge-pdf (contents page, duplicate pages), split-pdf (smart boundaries), organize-pdf (printed order) | `src/lib/pdf/organize.ts`, `src/lib/pdf/split-plan.ts`, `src/components/workspace/PageBoard.tsx`, `SplitPreview.tsx`, `splitHints.ts` |
| 2. Size and Word | compress-pdf (per-image picker), pdf-to-word (embedded fonts, fidelity score) | `src/lib/pdf/optimize.ts`, `placements.ts`, `targetsize.ts`, `src/components/workspace/CompareQuality.tsx`, `src/lib/pdf/word.ts` |
| 3. Data from PDFs | pdf-to-excel (many statements, balance chain), ocr-pdf (proofread), compare-pdf (changed figures), pdf-to-jpg (figures) | `src/lib/pdf/tables.ts`, `sheets.ts`, `ocr.ts`, new `src/components/workspace/OcrProof.tsx`, `src/lib/pdf/compare.ts`, `compare-export.ts`, `src/components/workspace/CompareView.tsx`, `src/lib/pdf/convert.ts`, `layout.ts` |
| 4. Editor and stamps | edit-pdf ("nothing moved" proof, metric-matched fallback), add-page-numbers (free-margin placement, document font), add-watermark (per-recipient copies) | `src/components/workspace/Editor.tsx`, `src/lib/pdf/objects.ts`, `contentchange.ts`, `edit.ts`, `stamplayout.ts`, `src/components/workspace/StampPreview.tsx` |
| 5. Trust | redact-pdf (pseudonymise), sign-pdf (fingerprint QR), pdf-forms (CSV mail merge) | `src/lib/pdf/security.ts`, `sign.ts`, `src/components/workspace/SignaturePad.tsx`, `CertificateSign.tsx`, `src/lib/pdf/forms.ts`, `src/components/workspace/FormFields.tsx` |
| 6. Scans | scan-to-pdf (auto-capture, book spreads), clean-up-scans (punch holes, staples, thumbs) | `src/components/workspace/Scanner.tsx`, `src/lib/pdf/cleanscan.ts`, `ocrprep.ts` |
| 7. Reading and AI | translate-pdf (bilingual edition), summarize-pdf (study pack), accessible-pdf (reading-order editor) | `src/lib/ai/translate.ts`, `summarize.ts`, `src/lib/pdf/tag.ts`, `a11ycheck.ts`, new `src/components/workspace/ReadingOrder.tsx` |
| 8. Image engine | image-converter (format shoot-out), image-compressor (looks-identical floor), passport-photo-maker (head-size check) | `src/lib/kit/images.ts`, `src/lib/kit/lib/img.ts`, `encoders.ts`, `resample.ts` |
| 9. Image screens | photo-editor (object eraser), redact-image (auto-find), ai-background-remover (refine brush) | `src/components/kit/custom/PhotoEditor.tsx`, `ImageRedact.tsx`, new `CutoutRefine.tsx`, new `src/lib/kit/lib/inpaint.ts`, `src/lib/kit/lib/ai-engine.ts`, `KitWorkspace.tsx` (`CUSTOM` line only) |
| 10. Media | video-compressor (WebCodecs, target MB), video-trimmer (instant lossless), remove-silence (voice clean-up) | `src/lib/kit/media.ts`, `src/lib/kit/video.ts`, `src/lib/kit/lib/vconv.ts`, `audio.ts`, `audioenc.ts` |
| 11. Data and dev | csv-merge-files (join and lookup), csv-studio (pivot), regex-tester (explain and diagram) | `src/lib/kit/data.ts`, `src/lib/kit/lib/csv.ts`, `src/components/kit/custom/CsvStudio.tsx`, `src/lib/kit/developer.ts`, new `src/lib/kit/lib/regexplain.ts` |
| 12a. Small families | text-analyzer (style hints), contrast-checker (screenshot audit), zip-creator (AES ZIP), pdf-inspector (print preflight) | `src/lib/kit/text.ts`, `src/lib/kit/design.ts`, `src/lib/kit/files.ts`, new `src/lib/kit/lib/zipaes.ts`, `src/lib/kit/pdf.ts` |
| 12b. Small families | encrypt-file (self-opening HTML), qr-generator (scan test, art QR), invoice-generator (e-invoice XML), social-character-counter (feed preview) | `src/lib/kit/security.ts`, `src/lib/kit/utilities.ts`, `src/lib/kit/lib/qr.ts`, `src/lib/kit/business.ts`, `src/lib/kit/social.ts` |

40 items: 3 + 2 + 4 + 3 + 3 + 2 + 3 + 3 + 3 + 3 + 3 + 4 + 4.

**Order if agents are limited:**

- **First, the biggest gaps:** 4, 5, 3, 10.
- **Then the PDF suite:** 1, 2, 6, 7.
- **Then the kit:** 8, 9, 11, 12a, 12b.

## Owner patterns that apply to every tool

Every line below is also held to these. They are not repeated per tool.

- **(a) Edit in place:** the result keeps the original look. New marks use the document's own font and colour, and nothing moves.
- **(b) One screen:** the tool fits one screen on desktop. On a phone the tool comes first, with no clutter.
- **(c) Every option:** each tool has every option a person would expect.
- **(d) On the device:** the work runs locally, and the privacy chip proves it.
- **(e) Look:** hand-drawn doodles; fast and uncrowded.
- **(f) One converter per family.**
- **(g) Ideas of our own:** that is this document.

---

## PDF (main tools)

### Organize
- ★ `merge-pdf` — **Them:** iLP/SP/P24 join in the chosen order. — **Us:** an optional clickable contents page (from file names or bookmarks), set in the first file's own font; also a "same page twice" finder across files (thumbnail hash) with one tap to drop. — M
- ★ `split-pdf` — **Them:** ranges, every N, size. — **Us:** smart boundaries: finds where printed "Page 1 of N" or an invoice number restarts, or where the letterhead changes, and proposes named parts in the coloured preview. — M
- `extract-pages` — **Them:** pick pages. — **Us:** extract by content: pages containing a word or regex, or with a table, photo or signature-like ink, selected live on the thumbnails. — S
- `remove-pages` — **Them:** click to delete. — **Us:** remove look-alikes: pick one page (an ad, a cover sheet) and every visually similar page is selected too (thumbnail hash distance). — S
- ★ `organize-pdf` — **Them:** drag thumbnails. — **Us:** "Put in printed order": reads each page's printed number (text layer or OCR) and sorts shuffled scans, flags missing or duplicate numbers, and turns upside-down pages. — M
- `n-up-pdf` — **Them:** P24 pages per sheet. — **Us:** smart n-up that trims each page's white margins before tiling, so the type comes out bigger; 6-, 8- and 16-up and cut marks. — S
- `pdf-booklet` — **Them:** P24 booklet. — **Us:** a one-sheet printer test first, showing how your printer flips the paper; creep compensation for thick booklets. — S
- `remove-blank-pages` — **Them:** P24/Sejda remove blanks. — **Us:** a strip of candidate pages with each one's ink %, and a guard that keeps a near-blank page that holds only a signature or stamp (one small, dense blob of ink). — S
- `alternate-mix-pdf` — **Them:** Sejda alternate mix. — **Us:** detects which file holds the reversed backs from where the page numbers fall, so the order is never a guess. — S
- ★ `scan-to-pdf` — **Them:** iLP sends phone scans to the browser; SP app. — **Us:** hands-free auto-capture when the page is steady and its edges lock; book mode splits a two-page spread and flattens the curve. — M

### Optimize
- ★ `compress-pdf` — **Them:** three levels. — **Us:** a per-image list: every picture with its bytes and a thumbnail, set to keep, medium or strong one by one, with the predicted total updating live. — M
- `exam-photo-resizer` — **Them:** single-portal resizer sites. — **Us:** a portal rule check (pixel size, KB, background brightness, face fill) shown as ticks, with a "last verified" date on each preset. — S
- `optimize-pdf-for-web` — **Them:** P24 web optimize. — **Us:** a "first page in N KB" report, before and after: how much a browser downloads before page 1 shows. — S
- ★ `accessible-pdf` — **Them:** autotagging is Acrobat Pro only. — **Us:** a reading-order editor: numbered blocks you drag, headings and artifacts marked with a tap, alt text pre-filled from the nearest caption. — M
- `grayscale-pdf` — **Them:** P24 to greyscale. — **Us:** an ink-saver mode: big dark fills and backgrounds lightened, text kept black, with an estimate of the toner saved. — S
- `repair-pdf` — **Them:** iLP repair. — **Us:** a plain-words report of what was broken (xref rebuilt, pages salvaged, objects lost) with before and after thumbnails. — S
- ★ `ocr-pdf` — **Them:** iLP/SP OCR, with caps. — **Us:** a proofread pass: words read with low confidence are underlined on the page image; tap to fix them before saving, and the fixes go into the invisible text. — M
- ★ `clean-up-scans` — **Them:** P24 "Straighten scans", Sejda deskew. — **Us:** removes punch holes, staple marks and thumb shadows at the edges (a mask, then an inpaint fill). — M

### Convert to PDF
- `jpg-to-pdf` — **Them:** orientation and margins. — **Us:** document photos are found, cropped to the paper and deskewed (the scanner's edge finder); ordinary photos are left alone. — S
- `word-to-pdf` — **Them:** upload and convert. — **Us:** a fidelity check: the file renders through both engines (docx-preview and LibreOffice) and the pages where they differ are flagged, so you pick the faithful one. — M
- `powerpoint-to-pdf` — **Them:** slides only. — **Us:** handouts with 2, 3 or 6 slides and note lines beside them. — S
- `excel-to-pdf` — **Them:** whole sheets. — **Us:** page breaks shown on a sheet preview, draggable, with the header row repeated on every page. — M
- `html-to-pdf` — **Them:** URL to PDF. — **Us:** reader-mode capture (the article only, no navigation or ads) and a clickable contents list from the headings. — S

### Convert from PDF
- ★ `pdf-to-jpg` — **Them:** pages or embedded images. — **Us:** a figures mode that finds each chart, diagram and photo region (layout figures plus vector clusters) and saves it cropped at high DPI, named from its caption. — M
- ★ `pdf-to-word` — **Them:** editable DOCX, uploaded. — **Us:** the PDF's own fonts embedded in the DOCX, so it looks the same on any PC, plus a fidelity score from re-rendering the DOCX beside the PDF. — M
- `pdf-to-powerpoint` — **Them:** editable slides. — **Us:** "deck from headings": turns a report into an outline deck with one slide per section, besides the page-faithful mode. — M
- ★ `pdf-to-excel` — **Them:** tables to XLSX. — **Us:** many statements in one go, into one sheet sorted by date, with a balance chain check (each closing balance equals the next opening one) and a category column from payee rules you type. — M
- `pdf-to-pdfa` — **Them:** convert only. — **Us:** PDF/A-3 with the source files attached (the DOCX or XLSX it came from), for archives that must keep the original. — S
- `pdf-to-markdown` — **Them:** iLP 2026 PDF to Markdown. — **Us:** a "for AI" mode: chunks with page anchors and a token count for each, plus the images in a ZIP beside it. — S
- ★ `summarize-pdf` — **Them:** SP summarizer and question generator. — **Us:** a study pack: summary, flashcards and quiz, each item linked to its page, as an Anki-ready CSV and a printable sheet. — M
- `chat-with-pdf` — **Them:** AA AI Assistant (paid), SP chat. — **Us:** ask across several PDFs at once, with citations by file and page; scrubbed before sending, as today. — M
- `read-pdf-aloud` — **Them:** AA Read Out Loud on the desktop app. — **Us:** skips headers, footers, page numbers and footnote marks, and reads tables row by row ("Row 2: Tea, 2, 4.50"). — S
- ★ `translate-pdf` — **Them:** iLP translates with the layout kept. — **Us:** a bilingual edition: original and translation side by side, or on alternating pages, with matching blocks highlighted for checking. — S
- `pdf-viewer` — **Them:** SP reader. — **Us:** night reading (pages inverted, photos kept true) and a reflow mode that sets the text to the phone's width. — M

### Edit
- `rotate-pdf` — **Them:** rotate all or one page. — **Us:** "fix all sideways": text direction is read on each page (OCR orientation) and only the wrong pages are turned. — S
- ★ `add-page-numbers` — **Them:** position, size, font. — **Us:** each number goes into a free margin on its own page, never over content, in the document's own body font and size. — M
- ★ `add-watermark` — **Them:** text or image, opacity. — **Us:** per-recipient copies: a list of names makes one copy each ("Copy for Priya"), each with an invisible traceable ID that a checker can read back. — M
- `crop-pdf` — **Them:** margins or an area. — **Us:** auto-crop to content on each page, as one box or one per page, and an e-reader preset that crops for a 6-inch screen. — S
- ★ `edit-pdf` — **Them:** iLP (Feb 2026) edits line by line; AA Pro reflows paragraphs. — **Us:** a "nothing moved" proof: after saving, every untouched area is pixel-compared with the original and anything that shifted is highlighted; missing glyphs are set in the closest metric-compatible bundled face (Carlito, Caladea, Arimo, Tinos or Cousine, matched by width). — M
- ★ `pdf-forms` — **Them:** iLP field auto-detect (2026). — **Us:** mail merge: a CSV fills the form once per row, files are named from a column, and all come in one ZIP, flattened if you want. — M
- `add-header-footer` — **Them:** P24/Sejda. — **Us:** running headers from the bookmarks (the current chapter's title on each page), with the same free-margin placement as page numbers. — S
- `resize-pdf` — **Them:** P24 page size. — **Us:** mixed sizes onto one paper at true scale (receipts are never blown up), with a "fit the content, not the page" option. — S
- `edit-pdf-metadata` — **Them:** P24 document info. — **Us:** a privacy view of what a stranger sees (author, software, XMP edit history, hidden layers), with one tap to clean. — S
- `pdf-bookmarks` — **Them:** P24 bookmarks. — **Us:** bookmarks from a printed contents page: its "Chapter 3 … 47" lines are matched to pages, with the page offset found automatically. — M
- `flatten-pdf` — **Them:** SP/P24 flatten. — **Us:** selective flatten: flatten signatures and comments, keep the fields you pick fillable. — S
- `pdf-attachments` — **Them:** rare. — **Us:** attachments previewed inline (images, text, CSV, nested PDFs) before you extract them. — S
- `sanitize-pdf` — **Them:** AA Pro only. — **Us:** a threat report before cleaning: JavaScript, launch actions, and external links grouped by domain. — S

### Security
- `unlock-pdf` — **Them:** remove the password. — **Us:** each owner restriction explained in plain words, and a "forgot it" helper that tries variants of your own guesses (case, years, symbols) on the device. — M
- `protect-pdf` — **Them:** password and permissions. — **Us:** a share card that carries the password as a separate QR or text to send another way. — S
- ★ `sign-pdf` — **Them:** iLP/SP e-sign and requests. — **Us:** a visible stamp with a small QR holding the file's fingerprint; scanning it opens our verify page, which checks the file on the device. — M
- `verify-pdf-signature` — **Them:** P24 verify. — **Us:** "changed after signing": the signed revision is rendered against the final file, and edits made after the signature are highlighted. — M
- ★ `redact-pdf` — **Them:** iLP/SP black boxes. — **Us:** pseudonymise: names become "Person 1", account numbers keep their last 4 (XXXX1234), set in the original font; the same mapping holds across all files, with a private key file to reverse it. — M
- ★ `compare-pdf` — **Them:** iLP side-by-side diff. — **Us:** a figures table first: every changed number, amount and date ("₹12,000 → ₹15,000, p. 4"), with re-wrapped text ignored. — M

## PDF extras (kit)
- `pdf-slideshow` — **Them:** SP presenter. — **Us:** presenter view on a second screen (Window Management API): next page, timer and notes. — S
- `pdf-to-text` — **Them:** copy text. — **Us:** two-column pages read in order (XY-cut) and tables kept as TSV. — S
- `pdf-to-html` — **Them:** P24 PDF to HTML. — **Us:** one self-contained semantic HTML file with headings, lists, tables and the pictures inline. — M
- ★ `pdf-inspector` — **Them:** P24 PDF info. — **Us:** print preflight: page boxes and bleed, image DPI at printed size, RGB or CMYK, fonts and transparency, with a pass or fail for print shops. — M
- `pdf-page-counter` — **Them:** count pages. — **Us:** colour pages counted apart from black-and-white ones, with a print cost estimate at your shop's two prices. — S
- `pdf-page-size` — **Them:** list sizes. — **Us:** odd-sized or turned pages flagged, with one tap to Resize. — S
- `pdf-word-counter` — **Them:** count words. — **Us:** a translation quote: words per page, repeats left out, times your rate per word. — S
- `search-in-pdf` — **Them:** P24 search in PDFs. — **Us:** scanned pages searched too (OCR), with regex, and the results as a CSV. — S
- `pdf-link-extractor` — **Them:** list links. — **Us:** a phishing check: links whose shown text names a different site from their target. — S
- `pdf-image-extractor` — **Them:** extract images. — **Us:** duplicates grouped, and each picture's DPI at its placed size. — S
- `pdf-size-analyzer` — **Them:** none. — **Us:** a one-tap fix beside each culprit ("this 9 MB photo → about 400 KB"), opening Compress with that setting. — S
- `pdf-odd-even-pages` — **Them:** odd or even. — **Us:** a printer wizard: print the odd pages, flip as shown for your printer, then get the evens in the right order. — S
- `reverse-pdf` — **Them:** reverse. — **Us:** reverse within each section (by bookmark). — S
- `duplicate-pdf-pages` — **Them:** none. — **Us:** copies labelled "Customer copy" and "Office copy". — S
- `insert-blank-pages` — **Them:** blank pages. — **Us:** lined, grid or dot note pages instead of blank ones. — S
- `split-pdf-pages-in-half` — **Them:** P24 halve pages. — **Us:** the gutter found on each page, not assumed at the centre. — S
- `bates-numbering` — **Them:** AA Pro (paid). — **Us:** a Bates range log as a CSV (file, first number, last number) for the production letter. — S
- `add-date-to-pdf` — **Them:** none. — **Us:** a "Received" office-stamp look: round or boxed, in ink colour, slightly turned, with texture. — S
- `pdf-margins` — **Them:** none. — **Us:** a lined notes column on one side (Cornell style). — S
- `pdf-fonts` — **Them:** P24 info. — **Us:** a glyph sample from each embedded font and the characters it lacks (why some edits fall back). — S
- `text-to-pdf` — **Them:** P24 text to PDF. — **Us:** a code listing mode: line numbers and syntax colours in Cousine. — S
- `markdown-to-pdf` — **Them:** P24. — **Us:** PDF bookmarks and a clickable contents page from the headings, and the title in a running header. — S

## Images
- ★ `image-converter` — **Them:** iLI/JK convert to one format. — **Us:** a format shoot-out: each image encoded as AVIF, WebP, JXL and JPG at equal SSIM, the sizes shown, and the smallest picked. — M
- `jpg-to-png` — **Them:** same. — **Us:** an optional "remove JPEG blockiness" deblock pass before saving the lossless file. — S
- `png-to-jpg` — **Them:** same. — **Us:** the colour behind see-through areas picked from the image's edge, so logos never get black boxes. — S
- `webp-to-png` — **Them:** same. — **Us:** an animated WebP gives an APNG or every frame. — S
- `webp-to-jpg` — **Them:** same. — **Us:** the original EXIF date restored from the file name (IMG-20240512) when WebP lost it. — S
- `png-to-webp` — **Them:** same. — **Us:** a lossless vs lossy size table for each file before choosing. — S
- `jpg-to-webp` — **Them:** same. — **Us:** the `<picture>` HTML snippet with JPG fallback written for you. — S
- `heic-to-jpg` — **Them:** iLI/TW convert. — **Us:** the portrait depth map (libheif auxiliary image) also saved, for later background blur. — M
- `heic-to-png` — **Them:** same. — **Us:** every image in a HEIC burst or collection, not only the first. — S
- `avif-to-jpg` — **Them:** same. — **Us:** HDR AVIF tone-mapped properly instead of washed out. — M
- `avif-to-png` — **Them:** same. — **Us:** keeps 16-bit depth when the AVIF has it. — S
- `tiff-to-jpg` — **Them:** same. — **Us:** every page of a multi-page fax TIFF as its own JPG, or all of them as one PDF. — S
- `tiff-to-png` — **Them:** same. — **Us:** 1-bit fax TIFFs saved as tiny 1-bit PNGs. — S
- `bmp-to-png` — **Them:** same. — **Us:** palettes kept, so a 256-colour BMP stays an 8-bit PNG. — S
- `gif-to-png` — **Them:** same. — **Us:** pick the frame from a scrub strip. — S
- `png-to-ico` — **Them:** same. — **Us:** a preview of each ICO size at true pixels, with per-size sharpening. — S
- `svg-to-jpg` — **Them:** same. — **Us:** missing fonts in the SVG detected and swapped for bundled fonts, with a warning. — S
- `jpg-to-bmp` — **Them:** same. — **Us:** 24-, 8- and 1-bit choices, for embedded displays and printers. — S
- `image-resizer` — **Them:** iLI by % or px. — **Us:** content-aware resize (seam carving) to change the aspect ratio without squashing faces. — M
- ★ `image-compressor` — **Them:** iLI/TW one slider. — **Us:** a "looks identical" floor: for each image, the lowest quality whose SSIM stays at or above the target (the compare-images engine). — S
- `compress-image-to-kb` — **Them:** single-target sites. — **Us:** the sharpest result for the KB limit chosen across resolution and quality together, not quality alone. — S
- `crop-image` — **Them:** drag a box. — **Us:** subject-aware auto-crop (MODNet or BiRefNet mask) for each aspect ratio, in a batch. — M
- `rotate-image` — **Them:** iLI rotates landscape or portrait only. — **Us:** auto-straighten from horizon or text lines (Hough lines). — M
- `flip-image` — **Them:** same. — **Us:** flips the text back: OCR finds mirrored text in selfie photos and suggests the flip. — S
- `image-upscaler` — **Them:** iLI/TW upscale. — **Us:** a per-region "detail" brush: Real-ESRGAN where painted, Lanczos elsewhere, for natural skin. — M
- `ai-image-upscaler` — **Them:** iLI/TW, uploaded. — **Us:** tiles in a worker with a before/after slider for each tile while it works. — S
- `square-image` — **Them:** blur background. — **Us:** outpaint-style edge extension (mirrored and blurred stretch) that looks like real background. — S
- `add-padding-to-image` — **Them:** none. — **Us:** padding to reach an exact aspect or social size in one step. — S
- ★ `passport-photo-maker` — **Them:** single-country sites. — **Us:** a head-size check: the MODNet person mask gives the head top and chin estimate, checked against each country's rules (head %, eye line) and auto-fitted, with a white-background fix. — M
- ★ `redact-image` — **Them:** iLI blur face (manual or server). — **Us:** auto-find: OCR plus PII patterns (emails, phones, cards, Aadhaar, PAN) and people via the mask, all boxed; you untick what to keep. — M
- `image-editor` — **Them:** PP layers (manual). — **Us:** brand-swap: retype all text in a screenshot in a chosen font in one go, as a localised mock-up. — M
- ★ `photo-editor` — **Them:** TW "Remove objects" (server AI); PP healing. — **Us:** an object eraser: paint over a thing and it's filled from the surroundings (patch-match inpaint in a worker), on the device. — L
- `adjust-image` — **Them:** PP adjustments. — **Us:** auto-adjust from a reference photo (match its colour and tone statistics). — S
- `levels-image` — **Them:** PP levels. — **Us:** a clipping overlay while dragging the points. — S
- `curves-image` — **Them:** PP curves. — **Us:** export the curve as a .cube LUT to reuse in video tools. — S
- `hsl-image` — **Them:** PP. — **Us:** pick the range by clicking a colour in the photo. — S
- `apply-lut` — **Them:** few online. — **Us:** a LUT browser: preview every .cube in a dropped folder as thumbnails. — S
- `image-filters` — **Them:** iLI presets. — **Us:** a "make a filter from this photo" mode that saves a look from a reference as a LUT. — M
- `grayscale-image` — **Them:** same. — **Us:** a channel mixer with film presets (red filter for skies, green for skin). — S
- `sepia-image` — **Them:** same. — **Us:** split-toning (warm highlights, cool shadows). — S
- `invert-image` — **Them:** same. — **Us:** a film-negative scan mode that removes the orange mask of colour negatives. — M
- `blur-image` — **Them:** TW blur background (server). — **Us:** depth-style background blur from the AI mask with lens bokeh, on the device. — M
- `sharpen-image` — **Them:** same. — **Us:** deblur for text photos: sharpens only edges found by OCR boxes. — M
- `pixelate-image` — **Them:** same. — **Us:** irreversible pixelation: blocks salted with noise, so de-pixelation tricks fail. — S
- `posterize-image` — **Them:** same. — **Us:** export as layered SVG (vector posters). — M
- `duotone-image` — **Them:** same. — **Us:** palette presets taken from famous duotone looks, plus pick two colours from the photo. — S
- `threshold-image` — **Them:** same. — **Us:** adaptive (Sauvola) threshold for unevenly lit documents. — S
- `vignette-image` — **Them:** same. — **Us:** off-centre vignette that follows the subject mask. — S
- `add-noise-to-image` — **Them:** same. — **Us:** film-stock grain profiles that change with brightness. — S
- `tint-image` — **Them:** same. — **Us:** tint only the background or only the subject (AI mask). — S
- `emboss-image` — **Them:** same. — **Us:** export as a height map and normal map for 3D or game use. — S
- `mirror-image` — **Them:** same. — **Us:** kaleidoscope modes (4-, 6- and 8-way). — S
- `color-blind-image-simulator` — **Them:** same. — **Us:** "fix for colour blindness": daltonise the image and show the before and after for each type. — S
- `add-border-to-image` — **Them:** same. — **Us:** borders in hand-drawn doodle styles (pencil, tape, torn paper). — S
- `rounded-corners` — **Them:** same. — **Us:** iOS-continuous (squircle) corners. — S
- `circle-crop` — **Them:** same. — **Us:** auto-centre on the face, using the subject mask. — S
- `screenshot-beautifier` — **Them:** JK. — **Us:** auto-blur PII inside the screenshot before styling it (redact-image engine). — S
- `device-mockup` — **Them:** JK. — **Us:** perspective, tilted 3D device angles (warp), not only flat frames. — M
- `image-shadow` — **Them:** same. — **Us:** a realistic contact shadow cast from the cut-out shape onto a floor. — S
- `image-watermark` — **Them:** iLI watermark. — **Us:** an invisible watermark (DCT-domain ID) with a checker that reads it back. — M
- `logo-watermark` — **Them:** iLI. — **Us:** auto-placement in the calmest corner of each photo (least detail). — S
- `add-text-to-image` — **Them:** iLI editor. — **Us:** text set behind the subject (AI mask), magazine-cover style. — S
- `meme-generator` — **Them:** iLI. — **Us:** auto-fit text to avoid the faces (subject mask). — S
- `image-caption` — **Them:** none. — **Us:** an alt-text draft from OCR'd text plus the size and colours, for accessibility. — S
- `remove-background` — **Them:** iLI AI. — **Us:** the colour keyer with a live tolerance overlay and an "only inside the box" option. — S
- ★ `ai-background-remover` — **Them:** iLI/TW (server). — **Us:** a refine brush (keep or erase strokes re-run on that patch), hair edge decontamination, and a regenerated soft shadow. — M
- `signature-cleaner` — **Them:** none. — **Us:** output as SVG vector paths as well as PNG, for crisp signing in PDFs. — M
- `make-color-transparent` — **Them:** same. — **Us:** pick several colours with tolerance and feathered edges. — S
- `flatten-transparency` — **Them:** same. — **Us:** checks for a halo of pre-multiplied fringe and removes it. — S
- `trim-image` — **Them:** same. — **Us:** trims to the subject (AI mask), not just plain borders. — S
- `combine-images` — **Them:** iLI none. — **Us:** auto-align overlapping screenshots into one long scroll capture (stitching by matching rows). — M
- `photo-collage` — **Them:** TW collage. — **Us:** face-aware cropping in every cell. — S
- `contact-sheet` — **Them:** none. — **Us:** EXIF columns (date, camera, lens) printed under the thumbnails. — S
- `split-scanned-photos` — **Them:** none online. — **Us:** each found photo auto-rotated upright (OCR or horizon) and named by date. — S
- `split-image` — **Them:** carousel splitters. — **Us:** a seamless carousel preview that swipes as Instagram would. — S
- `sprite-sheet-generator` — **Them:** few. — **Us:** an animation preview of the frames at a chosen FPS. — S
- `gif-maker` — **Them:** iLI GIF from JPGs. — **Us:** auto-align handheld frames (stabilise) before the GIF. — M
- `gif-to-frames` — **Them:** same. — **Us:** dedupes identical frames and keeps their timing. — S
- `gif-speed-changer` — **Them:** ezgif. — **Us:** an ease-in/out speed ramp. — S
- `gif-resizer` — **Them:** ezgif. — **Us:** a size target in KB (for Slack or Discord limits). — S
- `gif-cropper` — **Them:** ezgif. — **Us:** auto-crop to the moving region only. — S
- `gif-reverse` — **Them:** ezgif. — **Us:** a seamless-loop finder that picks the best start and end frames. — M
- `gif-rotate` — **Them:** ezgif. — **Us:** auto-detect a sideways recording. — S
- `gif-optimizer` — **Them:** ezgif. — **Us:** a lossy LZW option (like gifsicle --lossy) written in JS. — M
- `add-text-to-gif` — **Them:** ezgif. — **Us:** captions that follow a timeline (different text per range) with SRT import. — S
- `gif-to-mp4` — **Them:** ezgif. — **Us:** WebCodecs encode (mediabunny), faster than real time. — S
- `gif-loop-count` — **Them:** ezgif. — **Us:** applies to a whole folder in one go. — S
- `favicon-generator` — **Them:** realfavicongenerator. — **Us:** a live preview in fake browser tabs, light and dark. — S
- `app-icon-generator` — **Them:** appicon.co. — **Us:** an icon squircle mask preview on fake home screens. — S
- `placeholder-image` — **Them:** placehold sites. — **Us:** blurhash and LQIP strings for each size. — S
- `image-info` — **Them:** EXIF viewers. — **Us:** an "is it edited?" hint: software tags, error-level analysis map and thumbnail mismatch. — M
- `change-image-dpi` — **Them:** same. — **Us:** print-quality advice: "prints sharp up to 10×15 cm". — S
- `image-to-base64` — **Them:** same. — **Us:** auto-pick the smallest form (SVG text vs Base64) and a CSS size warning. — S
- `base64-to-image` — **Them:** same. — **Us:** finds every data URI inside pasted HTML or CSS and saves them all. — S
- `compare-images` — **Them:** few. — **Us:** auto-align (shift or scale) before diffing, so screenshots from different sizes compare. — M
- `image-histogram` — **Them:** PP. — **Us:** exposure advice (ETTR, clipping %) in plain words. — S
- `image-to-ascii` — **Them:** same. — **Us:** an animated ASCII GIF from a GIF or video. — S
- `edge-detection` — **Them:** same. — **Us:** Canny with clean SVG line output for laser cutters and plotters. — M
- `photo-to-sketch` — **Them:** same. — **Us:** hand-drawn doodle style matching the site's look (ink lines and hatching). — S
- `halftone-generator` — **Them:** same. — **Us:** SVG output with one layer per CMYK plate for screen printing. — S
- `solarize-image` — **Them:** same. — **Us:** a curve control for the flip point. — S
- `colorize-image` — **Them:** TW AI colorize (server). — **Us:** guided colourise: dab colours, which spread within edges, on the device. — M
- `green-screen-remover` — **Them:** few. — **Us:** applies to video frames too, by sending you to the video tool with the settings. — S
- `pixel-art-converter` — **Them:** same. — **Us:** export as a bead or cross-stitch pattern with colour counts. — S
- `window-frame` — **Them:** JK. — **Us:** dark or light window chrome matched to the screenshot automatically. — S
- `background-generator` — **Them:** JK. — **Us:** hand-drawn doodle patterns, tileable. — S
- `text-favicon` — **Them:** JK. — **Us:** emoji rendered from the bundled font, so it looks the same on every OS. — S

## Data
- ★ `csv-studio` — **Them:** JK CSV Studio. — **Us:** a pivot table: drag fields to rows, columns and values (sum, count, average), with a chart, exportable. — M
- `spreadsheet-editor` — **Them:** none local. — **Us:** open a PDF's tables straight into the sheet (the PDF to Excel engine). — S
- `json-studio` — **Them:** JK. — **Us:** an array of objects edited as a grid, then saved back to JSON. — M
- `json-formatter` — **Them:** same. — **Us:** repairs broken JSON (single quotes, trailing commas, Python True/None) and lists each fix. — S
- `json-validator` — **Them:** same. — **Us:** validation against a pasted JSON Schema, with error paths. — S
- `json-viewer` — **Them:** same. — **Us:** copy any node's path, search, and stream huge files (100 MB). — M
- `json-schema` — **Them:** same. — **Us:** a live form preview generated from the schema. — S
- `json-diff` — **Them:** same. — **Us:** JSON Patch (RFC 6902) out, and apply-patch. — S
- `csv-to-json` — **Them:** same. — **Us:** nested objects from dotted headers (address.city). — S
- `json-to-csv` — **Them:** same. — **Us:** arrays split into a second, linked CSV (relational export). — S
- `csv-analyzer` — **Them:** same. — **Us:** a mini histogram for each column and suggested SQL types. — S
- `csv-cleaner` — **Them:** same. — **Us:** per-column normalising of phones, dates and currency, by locale. — S
- `csv-chart` — **Them:** same. — **Us:** an animated bar-race export (MP4 or GIF). — M
- `csv-duplicates` — **Them:** same. — **Us:** fuzzy duplicates (typos, swapped names) with a similarity slider. — M
- `csv-missing` — **Them:** same. — **Us:** fill from the previous or next value, the mean or median, or interpolation. — S
- `data-quality-report` — **Them:** none. — **Us:** saved rules re-run on next month's file. — S
- `csv-split-column` — **Them:** same. — **Us:** smart splits for names (first and last) and Indian addresses (PIN, state). — S
- `csv-merge-columns` — **Them:** same. — **Us:** a template such as `{first} {last} <{email}>`. — S
- `csv-sort-filter` — **Them:** same. — **Us:** multi-level sort and an AND/OR condition builder. — S
- `tsv-to-csv` — **Them:** same. — **Us:** auto-detects encoding (Windows-1252 from Excel). — S
- `csv-to-tsv` — **Them:** same. — **Us:** "copy for Google Sheets" puts it on the clipboard, ready to paste. — S
- `csv-delimiter-converter` — **Them:** same. — **Us:** sniffs the delimiter and decimal comma by locale. — S
- `csv-validator` — **Them:** same. — **Us:** per-column rules (required, regex, range, unique) saved as a profile. — M
- `csv-formatter` — **Them:** same. — **Us:** a PDF table output with the header repeated on each page. — S
- `csv-transpose` — **Them:** same. — **Us:** unpivot (wide to long) and pivot back. — S
- `csv-column-extractor` — **Them:** same. — **Us:** rename and reorder columns by drag. — S
- ★ `csv-merge-files` — **Them:** stack files. — **Us:** join and lookup (VLOOKUP) on a key, with fuzzy matching ("Infosys Ltd" ≈ "Infosys Limited") and a report of what didn't match. — M
- `csv-split-file` — **Them:** same. — **Us:** split by size in MB for upload limits. — S
- `excel-to-csv` — **Them:** same. — **Us:** merged cells unmerged and filled; formulas or their values. — S
- `csv-to-excel` — **Them:** same. — **Us:** auto-format: currency and date columns, filters, widths, colour scales. — S
- `statistics-calculator` — **Them:** same. — **Us:** a box plot and histogram, and a normality test in plain words. — S
- `standard-deviation` — **Them:** same. — **Us:** grouped data (class intervals) for school problems. — S
- `percentile-calculator` — **Them:** same. — **Us:** Excel's PERCENTILE.INC and .EXC side by side, explained. — S
- `correlation-calculator` — **Them:** same. — **Us:** a correlation-matrix heatmap of every numeric column. — S
- `frequency-table` — **Them:** same. — **Us:** class intervals (Sturges) with an ogive. — S
- `data-converter` — **Them:** JK per pair. — **Us:** TOML, INI and NDJSON added, round-trip safe. — S

## Developer
- ★ `regex-tester` — **Them:** regex101 (online). — **Us:** a plain-English explanation of each part and a railroad diagram (SVG), on the device. — M
- `regex-library` — **Them:** lists. — **Us:** every pattern tested live against your own sample text. — S
- `regex-escape` — **Them:** same. — **Us:** escape for several flavours side by side. — S
- `regex-splitter` — **Them:** same. — **Us:** shows the matches as coloured separators in the text. — S
- `regex-match-extractor` — **Them:** same. — **Us:** named groups become CSV columns. — S
- `diff-checker` — **Them:** diffchecker. — **Us:** a three-way merge with conflict picking. — M
- `jwt-decoder` — **Them:** jwt.io. — **Us:** a JWKS paste to verify by `kid`, and expiry on a timeline. — S
- `jwt-generator` — **Them:** jwt.io. — **Us:** claim presets for Supabase, Firebase and Auth0. — S
- `base64` — **Them:** same. — **Us:** shows the size overhead and a line-wrap preview for MIME. — S
- `base64-decode` — **Them:** same. — **Us:** auto-detects what the bytes are (image, PDF, gzip) and previews them. — S
- `base64-file` — **Them:** same. — **Us:** splits into chunks for env-var limits. — S
- `base64-to-file` — **Them:** same. — **Us:** opens gzip or deflate output too. — S
- `url-encoder` — **Them:** same. — **Us:** shows which characters changed, highlighted. — S
- `url-decoder` — **Them:** same. — **Us:** expands nested redirect URLs (Google, Facebook link wrappers). — S
- `html-entities` — **Them:** same. — **Us:** a minimal-escape mode for attributes or text. — S
- `html-decode` — **Them:** same. — **Us:** detects double encoding automatically. — S
- `hash-generator` — **Them:** same. — **Us:** also SHA-3 and BLAKE2 (pure JS) and an SRI string. — S
- `hmac-generator` — **Them:** same. — **Us:** webhook presets (Stripe, GitHub). — S
- `uuid-generator` — **Them:** same. — **Us:** decodes a pasted UUID (version, v7 time). — S
- `nanoid-generator` — **Them:** same. — **Us:** a collision-probability calculator for your length and rate. — S
- `ulid-generator` — **Them:** same. — **Us:** converts ULID to and from UUID. — S
- `timestamp-converter` — **Them:** same. — **Us:** guesses the unit (s, ms, µs, ns) from the digit count. — S
- `unix-timestamp` — **Them:** same. — **Us:** a live clock and the countdown to 2038. — S
- `sql-formatter` — **Them:** same. — **Us:** dialect choice (Postgres, MySQL, SQLite, BigQuery). — M
- `sql-minifier` — **Them:** same. — **Us:** a parameterised-query output for logging. — S
- `sql-in-clause` — **Them:** same. — **Us:** chunks at 1000 items (the Oracle limit). — S
- `csv-to-sql` — **Them:** same. — **Us:** column types inferred, with a CREATE INDEX hint. — S
- `json-to-sql` — **Them:** same. — **Us:** nested arrays become child tables. — M
- `sql-insert-generator` — **Them:** same. — **Us:** UPSERT (ON CONFLICT) output. — S
- `yaml-formatter` — **Them:** same. — **Us:** a Kubernetes and GitHub Actions schema lint. — M
- `yaml-json` — **Them:** same. — **Us:** keeps comments as `_comment` keys. — S
- `json-to-yaml` — **Them:** same. — **Us:** block or flow style chosen per depth. — S
- `xml-formatter` — **Them:** same. — **Us:** collapse and expand nodes, with an XPath tester. — M
- `xml-validator` — **Them:** same. — **Us:** checks against a pasted XSD's required elements (subset). — M
- `xml-to-json` — **Them:** same. — **Us:** the XPath of each value shown. — S
- `json-to-xml` — **Them:** same. — **Us:** an attribute mapping using `@` keys. — S
- `cron-helper` — **Them:** crontab.guru. — **Us:** a calendar heatmap of the next 100 runs. — S
- `http-status` — **Them:** lists. — **Us:** "which code should I return?", a decision helper. — S
- `mime-lookup` — **Them:** same. — **Us:** drop a file to get its true MIME from its bytes. — S
- `http-headers-reference` — **Them:** MDN. — **Us:** paste response headers for a security grade (CSP, HSTS). — S
- `git-commands` — **Them:** cheat sheets. — **Us:** "I want to undo…", a guided picker. — S
- `ascii-table` — **Them:** same. — **Us:** control characters explained, with their keyboard shortcuts. — S
- `user-agent` — **Them:** same. — **Us:** Client Hints shown beside the UA. — S
- `browser-info` — **Them:** same. — **Us:** a fingerprint uniqueness estimate (what sites can see). — S
- `http-client` — **Them:** Postman (app). — **Us:** request collections saved locally, with an environment-variable switcher. — M
- `keyboard-tester` — **Them:** same. — **Us:** a ghosting and rollover test pattern. — S
- `hex-encoder` — **Them:** same. — **Us:** C, Python and JS array output. — S
- `hex-decoder` — **Them:** same. — **Us:** auto-detects the endianness of numbers. — S
- `binary-converter` — **Them:** same. — **Us:** an IEEE-754 float view. — S
- `ascii-converter` — **Them:** same. — **Us:** an extended code-page table (CP437, 1252). — S
- `octal-converter` — **Them:** same. — **Us:** escapes for shell `$'...'`. — S
- `unicode-converter` — **Them:** same. — **Us:** a normalisation (NFC, NFD) difference view. — S
- `code-point-converter` — **Them:** same. — **Us:** each character's name from a bundled UCD subset. — M
- `unicode-inspector` — **Them:** same. — **Us:** confusable (homoglyph) detection for phishing domains. — S
- `base32-encoder` — **Them:** same. — **Us:** Crockford and z-base-32 variants. — S
- `rot13` — **Them:** same. — **Us:** auto-solves Caesar shifts by letter frequency. — S
- `morse-code` — **Them:** same. — **Us:** decodes Morse from microphone or audio file beeps. — M
- `json-minifier` — **Them:** same. — **Us:** a gzip size estimate beside the minified size. — S
- `json-sort-keys` — **Them:** same. — **Us:** canonical JSON (RFC 8785) for signing. — S
- `json-flatten` — **Them:** same. — **Us:** an env-var form (APP__DB__HOST). — S
- `json-unflatten` — **Them:** same. — **Us:** reads .env and properties files. — S
- `json-escape` — **Them:** same. — **Us:** escape for a shell one-liner as well. — S
- `json-unescape` — **Them:** same. — **Us:** unescapes repeatedly until it's plain. — S
- `json-path` — **Them:** same. — **Us:** click a node to get its path. — S
- `json-to-typescript` — **Them:** quicktype. — **Us:** Zod schema output as well. — S
- `json-to-go` — **Them:** same. — **Us:** Rust serde structs as well. — S
- `url-parser` — **Them:** same. — **Us:** flags lookalike domains and punycode. — S
- `url-cleaner` — **Them:** same. — **Us:** unwraps Amazon and YouTube links to canonical short forms. — S
- `utm-builder` — **Them:** GA builder. — **Us:** saved naming conventions that keep campaign names consistent. — S
- `utm-cleaner` — **Them:** same. — **Us:** cleans links inside a whole pasted email or document. — S
- `query-string-parser` — **Them:** same. — **Us:** an editable table that rebuilds the URL. — S
- `query-string-builder` — **Them:** same. — **Us:** shows the PHP, Rails and qs array styles side by side. — S
- `curl-converter` — **Them:** curlconverter. — **Us:** runs it directly in the HTTP Client. — S
- `curl-generator` — **Them:** same. — **Us:** generates from a pasted raw HTTP request. — S
- `fetch-generator` — **Them:** same. — **Us:** retry and timeout boilerplate included. — S
- `axios-generator` — **Them:** same. — **Us:** an interceptor template. — S
- `httpie-generator` — **Them:** same. — **Us:** an xh variant. — S
- `python-requests-generator` — **Them:** same. — **Us:** an httpx async variant. — S
- `gitignore-generator` — **Them:** gitignore.io. — **Us:** drop a project folder to detect the stack. — S
- `conventional-commit` — **Them:** same. — **Us:** paste a diff for a suggested type and scope (heuristic). — S
- `git-branch-name` — **Them:** same. — **Us:** reads the ticket ID from a pasted Jira or GitHub URL. — S
- `semver-calculator` — **Them:** same. — **Us:** a changelog-driven bump (breaking, feat, fix). — S
- `semver-parser` — **Them:** same. — **Us:** a range visualiser on a version line. — S
- `github-url-parser` — **Them:** same. — **Us:** a permalink at a commit and a jsDelivr CDN link. — S
- `mock-data-generator` — **Them:** mockaroo. — **Us:** Indian and other locale formats (PAN, PIN, +91), seeded so they repeat. — S
- `mock-json` — **Them:** same. — **Us:** generated from a pasted JSON Schema. — M
- `mock-csv` — **Them:** same. — **Us:** foreign keys that stay consistent across two files. — M
- `html-formatter` — **Them:** same. — **Us:** an accessibility lint (missing alt, label). — S
- `html-minifier` — **Them:** same. — **Us:** a gzip and brotli-estimate comparison. — S
- `css-formatter` — **Them:** same. — **Us:** sort properties by group (layout, box, type). — S
- `css-minifier` — **Them:** same. — **Us:** finds unused selectors against pasted HTML. — M
- `js-minifier` — **Them:** same. — **Us:** a source-size table by function. — S
- `json-formatter-dev` — **Them:** same. — **Us:** JSON5 and JSONC output modes. — S
- `html-playground` — **Them:** CodePen. — **Us:** saves to a shareable #fragment link, no server. — S
- `css-playground` — **Them:** same. — **Us:** a device-width toggle row (390, 768, 1440). — S
- `javascript-playground` — **Them:** same. — **Us:** a timing and benchmark runner for two snippets. — S
- `subnet-calculator` — **Them:** same. — **Us:** a visual address-space bar. — S
- `cidr-splitter` — **Them:** same. — **Us:** variable-length (VLSM) planning from host counts. — M
- `ip-range-to-cidr` — **Them:** same. — **Us:** merges many ranges (aggregate). — S
- `ipv6-calculator` — **Them:** same. — **Us:** EUI-64 from a MAC address. — S
- `ip-converter` — **Them:** same. — **Us:** private, reserved and CGNAT classification. — S
- `chmod-calculator` — **Them:** same. — **Us:** reads `ls -l` output back to octal. — S
- `code-to-image` — **Them:** carbon.sh. — **Us:** highlights chosen lines and exports an animated typing GIF. — M
- `line-ending-converter` — **Them:** same. — **Us:** detects mixed endings and lists the lines. — S
- `string-escape` — **Them:** same. — **Us:** round-trip test (escape, then unescape, the same?). — S
- `number-formatter-dev` — **Them:** same. — **Us:** two's complement at 8, 16, 32 and 64 bits. — S
- `text-code-converter` — **Them:** JK per pair. — **Us:** auto-detects what the input is. — S

## Text
- `markdown-editor` — **Them:** StackEdit. — **Us:** a hand-drawn diagram block (simple boxes and arrows syntax rendered as doodle SVG). — M
- `text-cleaner` — **Them:** same. — **Us:** "cleaned from PDF" preset: fixes ligatures (ﬁ), hyphen breaks and page headers. — S
- ★ `text-analyzer` — **Them:** Hemingway (paid app). — **Us:** inline style hints: long sentences, passive voice, adverbs and weak words highlighted in the text, on the device. — M
- `word-counter` — **Them:** same. — **Us:** live per-section counts under each heading. — S
- `character-counter` — **Them:** same. — **Us:** the SMS segment and encoding (GSM-7 vs UCS-2) explained. — S
- `reading-time` — **Them:** same. — **Us:** per-language reading speeds. — S
- `sentence-counter` — **Them:** same. — **Us:** a sentence-length rhythm chart. — S
- `paragraph-counter` — **Them:** same. — **Us:** flags wall-of-text paragraphs for the web. — S
- `line-counter` — **Them:** same. — **Us:** code mode: comment and blank lines counted apart. — S
- `remove-duplicate-lines` — **Them:** same. — **Us:** near-duplicates (fuzzy) too. — S
- `sort-lines` — **Them:** same. — **Us:** sorting by locale (Hindi, Swedish rules) with Intl.Collator. — S
- `reverse-lines` — **Them:** same. — **Us:** reverse within blocks separated by a marker. — S
- `remove-empty-lines` — **Them:** same. — **Us:** keep one blank line between paragraphs. — S
- `shuffle-lines` — **Them:** same. — **Us:** seeded shuffle, so the result can be repeated. — S
- `line-numbers` — **Them:** same. — **Us:** numbering that restarts at each heading. — S
- `trim-whitespace` — **Them:** same. — **Us:** shows the invisible characters it removed. — S
- `remove-extra-spaces` — **Them:** same. — **Us:** CJK and Latin spacing rules. — S
- `strip-html-tags` — **Them:** same. — **Us:** tables kept as TSV. — S
- `smart-quotes` — **Them:** same. — **Us:** auto-detects the language for its quote style. — S
- `whitespace-visualizer` — **Them:** same. — **Us:** finds zero-width characters used to watermark text. — S
- `extract-urls` — **Them:** same. — **Us:** groups the links by domain and flags trackers. — S
- `extract-emails` — **Them:** same. — **Us:** validates syntax and flags disposable domains (bundled list). — S
- `extract-hashtags` — **Them:** same. — **Us:** splits camelCase hashtags into words, for accessibility. — S
- `extract-mentions` — **Them:** same. — **Us:** separate lists for each platform. — S
- `extract-numbers` — **Them:** same. — **Us:** units and currencies kept with the numbers. — S
- `extract-phone-numbers` — **Them:** same. — **Us:** country detection and E.164 output. — S
- `case-converter` — **Them:** same. — **Us:** a preview of every case at once. — S
- `camel-case` — **Them:** same. — **Us:** converts a whole code snippet's identifiers. — S
- `pascal-case` — **Them:** same. — **Us:** keeps acronyms (HTTPServer). — S
- `snake-case` — **Them:** same. — **Us:** converts a column of database names. — S
- `kebab-case` — **Them:** same. — **Us:** strips non-URL-safe characters. — S
- `constant-case` — **Them:** same. — **Us:** builds an env-var block. — S
- `dot-case` — **Them:** same. — **Us:** an i18n key mode. — S
- `path-case` — **Them:** same. — **Us:** Windows and POSIX separators. — S
- `lowercase` — **Them:** same. — **Us:** locale rules (Turkish dotted İ). — S
- `uppercase` — **Them:** same. — **Us:** locale rules (German ß to SS). — S
- `title-case` — **Them:** same. — **Us:** AP, Chicago and APA styles side by side. — S
- `sentence-case` — **Them:** same. — **Us:** keeps proper nouns from a list. — S
- `slug-generator` — **Them:** same. — **Us:** checks for duplicate slugs in a list. — S
- `lorem-ipsum` — **Them:** same. — **Us:** realistic text in Hindi, Arabic and Japanese for layout tests. — S
- `text-diff` — **Them:** diffchecker. — **Us:** moved blocks detected and shown as moves. — M
- `markdown-diff` — **Them:** same. — **Us:** the rendered diff (changes shown in the preview). — M
- `find-replace` — **Them:** same. — **Us:** across many dropped files, with a ZIP out. — S
- `markdown-preview` — **Them:** same. — **Us:** print-ready CSS and PDF export. — S
- `document-editor` — **Them:** Word online. — **Us:** track changes and comments saved into DOCX. — L
- `slides-editor` — **Them:** PowerPoint online. — **Us:** outline-to-slides: paste bullet text and get designed slides. — M
- `markdown-to-html` — **Them:** same. — **Us:** an email-safe (inlined CSS) HTML mode. — S
- `html-to-markdown` — **Them:** same. — **Us:** paste rich text from the clipboard directly. — S
- `markdown-toc` — **Them:** same. — **Us:** GitHub anchor rules with duplicate-name suffixes. — S
- `markdown-link-extractor` — **Them:** same. — **Us:** relative links checked against dropped files. — S
- `markdown-formatter` — **Them:** prettier. — **Us:** wraps prose at a width while keeping tables. — S
- `duplicate-word-finder` — **Them:** same. — **Us:** inline highlighting with one-tap fixes. — S
- `repeated-phrase-finder` — **Them:** same. — **Us:** a heatmap over the text. — S
- `reverse-text` — **Them:** same. — **Us:** right-to-left-aware reversal. — S
- `add-prefix-suffix` — **Them:** same. — **Us:** different prefixes by line pattern. — S
- `join-lines` — **Them:** same. — **Us:** an Oxford-comma list mode in many languages (Intl.ListFormat). — S
- `word-frequency` — **Them:** same. — **Us:** a word cloud export (SVG). — S
- `text-repeater` — **Them:** same. — **Us:** a variable template ({n}, {date}). — S
- `fancy-text-generator` — **Them:** TW/lingojam. — **Us:** a screen-reader warning showing how VoiceOver reads each style. — S
- `bold-text-generator` — **Them:** same. — **Us:** the same screen-reader warning, plus where each platform shows it. — S
- `italic-text-generator` — **Them:** same. — **Us:** the screen-reader warning. — S
- `cursive-text-generator` — **Them:** same. — **Us:** the screen-reader warning. — S
- `strikethrough-text` — **Them:** same. — **Us:** a preview in a mock post. — S
- `underline-text` — **Them:** same. — **Us:** a preview in a mock post. — S
- `upside-down-text` — **Them:** same. — **Us:** mirror and upside-down combined. — S
- `small-caps-text` — **Them:** same. — **Us:** the missing letters flagged. — S
- `bubble-text` — **Them:** same. — **Us:** a negative (filled) variant. — S
- `monospace-text` — **Them:** same. — **Us:** aligned ASCII tables for chat apps. — S
- `fullwidth-text` — **Them:** same. — **Us:** punctuation converted too. — S
- `fancy-text-styles` — **Them:** same. — **Us:** each style's accessibility and readability rated. — S
- `fancy-to-plain-text` — **Them:** few. — **Us:** cleans a whole pasted bio, emoji kept. — S
- `unique-words` — **Them:** same. — **Us:** lemmatised for English (runs and running counted as one). — M
- `nato-alphabet` — **Them:** same. — **Us:** speaks it aloud with the device voice. — S
- `remove-line-breaks` — **Them:** same. — **Us:** a PDF-copy preset that also fixes hyphenation. — S
- `wrap-text` — **Them:** same. — **Us:** CJK-aware width (full-width characters count double). — S
- `text-format-converter` — **Them:** JK per pair. — **Us:** auto-detects the source format. — S

## Design
- `color-converter` — **Them:** same. — **Us:** the nearest named colour and the Pantone-like closest from an open list. — S
- `color-picker` — **Them:** same. — **Us:** the screen EyeDropper API: pick from anywhere on the screen (Chromium). — S
- `image-color-picker` — **Them:** same. — **Us:** a magnifier loupe and an average over a radius. — S
- ★ `contrast-checker` — **Them:** WebAIM (one pair). — **Us:** a screenshot audit: drop a screenshot and every text and background pair (OCR boxes) is checked, with fails marked on the image. — M
- `palette-generator` — **Them:** coolors. — **Us:** the palette previewed on a sample UI and checked for contrast pairs. — S
- `shades-generator` — **Them:** uicolors. — **Us:** OKLCH-even steps with an APCA label on each. — S
- `color-mixer` — **Them:** same. — **Us:** paint-like (subtractive) mixing mode. — M
- `color-blindness-simulator` — **Them:** same. — **Us:** suggests the nearest safe replacement colours. — S
- `palette-from-image` — **Them:** same. — **Us:** exports to Figma tokens and Adobe ASE. — S
- `gradient-generator` — **Them:** cssgradient. — **Us:** an OKLCH smooth-gradient fix for grey dead zones. — S
- `mesh-gradient` — **Them:** same. — **Us:** export as PNG or SVG at any size. — S
- `box-shadow-generator` — **Them:** same. — **Us:** shadows from a light-source position. — S
- `text-shadow-generator` — **Them:** same. — **Us:** a legibility score over a chosen photo. — S
- `border-radius-generator` — **Them:** same. — **Us:** nested-radius calculator (outer = inner + padding). — S
- `glassmorphism-generator` — **Them:** same. — **Us:** a contrast check over the backdrop. — S
- `neumorphism-generator` — **Them:** same. — **Us:** an accessibility warning with a fix. — S
- `neo-brutalism-generator` — **Them:** same. — **Us:** Tailwind class output. — S
- `button-generator` — **Them:** same. — **Us:** every state (hover, focus, disabled) with the focus ring checked. — S
- `blob-generator` — **Them:** same. — **Us:** an animated morphing blob between seeds (CSS). — S
- `wave-generator` — **Them:** same. — **Us:** a hand-drawn wobble option. — S
- `noise-texture-generator` — **Them:** same. — **Us:** a tileable seamless check. — S
- `css-pattern-generator` — **Them:** same. — **Us:** doodle patterns in SVG. — S
- `css-triangle-generator` — **Them:** same. — **Us:** a tooltip-arrow helper with a border. — S
- `clip-path-generator` — **Them:** bennettfeely. — **Us:** draggable polygon points. — M
- `clamp-generator` — **Them:** same. — **Us:** a WCAG zoom check (text must reach 200%). — S
- `type-scale-generator` — **Them:** typescale.com. — **Us:** fluid clamp() steps for each size. — S
- `font-pairing` — **Them:** fontpair. — **Us:** pairs using the bundled @fontsource fonts, downloadable. — S
- `font-stack-generator` — **Them:** modernfontstacks. — **Us:** shows which font your device actually used. — S
- `line-height-calculator` — **Them:** same. — **Us:** a vertical-rhythm baseline grid overlay. — S
- `spacing-scale-generator` — **Them:** same. — **Us:** a token JSON for Figma. — S
- `css-grid-generator` — **Them:** cssgrid-generator. — **Us:** draw areas by dragging (grid-template-areas). — M
- `flexbox-generator` — **Them:** same. — **Us:** "why is it not centred?" hints. — S
- `cubic-bezier-generator` — **Them:** cubic-bezier.com. — **Us:** spring-to-bezier and linear() easing output. — S
- `css-animation-generator` — **Them:** animista. — **Us:** a staggered group preview. — S
- `css-loader-generator` — **Them:** same. — **Us:** hand-drawn doodle loaders. — S
- `css-filter-generator` — **Them:** same. — **Us:** a filter chain to tint an SVG to an exact hex colour (solver). — M
- `css-transform-generator` — **Them:** same. — **Us:** a matrix() decomposition reader. — S
- `squircle-generator` — **Them:** same. — **Us:** CSS mask output as well as SVG. — S
- `aspect-ratio-calculator` — **Them:** same. — **Us:** social and video presets. — S
- `svg-optimizer` — **Them:** SVGOMG. — **Us:** a per-element size breakdown. — M
- `svg-to-png` — **Them:** same. — **Us:** multiple sizes and @2x in one go. — S
- `svg-to-css` — **Them:** same. — **Us:** a `currentColor` conversion. — S
- `svg-inspector` — **Them:** same. — **Us:** an accessibility check (title, role). — S
- `font-inspector` — **Them:** same. — **Us:** every glyph as a grid, OpenType feature toggles, and a subset TTF (fontkit). — M
- `palette-exporter` — **Them:** same. — **Us:** Android XML and iOS asset catalogue. — S
- `random-palette-generator` — **Them:** coolors. — **Us:** lock colours and regenerate the rest. — S
- `hex-to-rgb` — **Them:** same. — **Us:** many colours, each with an alpha preview. — S
- `rgb-to-hex` — **Them:** same. — **Us:** 8-digit hex with alpha. — S

## Files
- `folder-inspector` — **Them:** WinDirStat (app). — **Us:** a treemap view. — M
- `file-inspector` — **Them:** same. — **Us:** an "is it safe?" check: double extension, macro-enabled Office, executable inside ZIP. — S
- `file-type-detector` — **Them:** same. — **Us:** a batch rename to the correct extensions. — S
- ★ `zip-creator` — **Them:** zip without a password. — **Us:** AES-256 password ZIP (the WinZip AE-2 format via WebCrypto) that Windows 7-Zip and macOS tools open. — M
- `zip-extractor` — **Them:** same. — **Us:** opens AES and ZipCrypto password ZIPs. — M
- `zip-viewer` — **Them:** same. — **Us:** previews files inside the ZIP without extracting. — S
- `file-size-analyzer` — **Them:** same. — **Us:** a "what to compress" list linking to our tools. — S
- `batch-file-renamer` — **Them:** apps. — **Us:** renames photos from EXIF date and PDFs from their title. — S
- `duplicate-file-finder` — **Them:** apps. — **Us:** near-duplicate photos found by perceptual hash. — M
- `compare-two-files` — **Them:** same. — **Us:** a text diff when both files are text. — S
- `hex-viewer` — **Them:** same. — **Us:** templates that label known headers (PNG, ZIP, PDF). — M
- `file-checksum` — **Them:** same. — **Us:** checks a whole SHA256SUMS file against a folder. — S
- `file-splitter` — **Them:** same. — **Us:** 7-Zip-compatible .001 naming. — S
- `file-joiner` — **Them:** same. — **Us:** verifies the joined file against its checksum. — S
- `text-encoding-converter` — **Them:** same. — **Us:** auto-repairs mojibake (UTF-8 read as Latin-1, twice). — S

## Utilities
- `unit-converter` — **Them:** same. — **Us:** natural input ("5 ft 3 in", "2 cups flour in grams") with a density table for cooking. — M
- `length-converter` — **Them:** same. — **Us:** feet-inches with fractions for carpentry. — S
- `weight-converter` — **Them:** same. — **Us:** Indian units (tola, seer) and gold karat. — S
- `temperature-converter` — **Them:** same. — **Us:** an oven gas-mark table. — S
- `speed-converter` — **Them:** same. — **Us:** pace (min/km) both ways. — S
- `area-converter` — **Them:** same. — **Us:** Indian land units by state (bigha, gunta, cent). — S
- `volume-converter` — **Them:** same. — **Us:** cooking cups by country (US, UK, metric). — S
- `bytes-converter` — **Them:** same. — **Us:** the "why is my 1 TB drive 931 GB" explanation. — S
- `time-converter` — **Them:** same. — **Us:** decimal hours to h:mm for timesheets. — S
- `pressure-converter` — **Them:** same. — **Us:** tyre presets (PSI and bar). — S
- `energy-converter` — **Them:** same. — **Us:** food kcal and kJ label mode. — S
- `power-converter` — **Them:** same. — **Us:** horsepower kinds (PS, bhp). — S
- `fuel-economy-converter` — **Them:** same. — **Us:** an EV kWh/100 km equivalence. — S
- `angle-converter` — **Them:** same. — **Us:** slope % and roof pitch. — S
- `percentage-calculator` — **Them:** same. — **Us:** every form at once, with the working shown. — S
- `percentage-change` — **Them:** same. — **Us:** percentage points vs percent explained. — S
- `ratio-calculator` — **Them:** same. — **Us:** split an amount by ratio. — S
- `proportion-calculator` — **Them:** same. — **Us:** inverse proportion mode. — S
- `compound-interest` — **Them:** same. — **Us:** an inflation-adjusted (real) line on the chart. — S
- `simple-interest` — **Them:** same. — **Us:** day-count by dates (actual/365). — S
- `cagr-calculator` — **Them:** same. — **Us:** XIRR from dated cash flows. — M
- `loan-calculator` — **Them:** same. — **Us:** the effect of prepayments on the schedule. — S
- `emi-calculator` — **Them:** bank sites. — **Us:** part-prepayment: reduce the EMI vs reduce the tenure, compared. — S
- `mortgage-calculator` — **Them:** same. — **Us:** rent vs buy comparison. — M
- `sip-calculator` — **Them:** Groww. — **Us:** SIP with step-up and a goal back-solve. — S
- `lumpsum-calculator` — **Them:** same. — **Us:** lumpsum vs SIP side by side. — S
- `inflation-calculator` — **Them:** same. — **Us:** India CPI history from a bundled table. — M
- `savings-goal` — **Them:** same. — **Us:** several goals planned together. — S
- `rule-of-72` — **Them:** same. — **Us:** an accuracy chart (rule vs exact). — S
- `discount-calculator` — **Them:** same. — **Us:** "buy 2 get 1" deal comparisons. — S
- `tip-calculator` — **Them:** same. — **Us:** tipping norms by country. — S
- `split-bill` — **Them:** Splitwise (app). — **Us:** a UPI QR for each payer. — S
- `unit-price` — **Them:** same. — **Us:** reads the price and weight from a photo of a shelf label (OCR). — M
- `vat-calculator` — **Them:** same. — **Us:** a reverse-charge and multiple-rates invoice. — S
- `average-calculator` — **Them:** same. — **Us:** which average to use, explained. — S
- `weighted-average` — **Them:** same. — **Us:** "what do I need on the final?" back-solve. — S
- `gpa-calculator` — **Them:** same. — **Us:** CGPA to percentage by Indian university rules. — S
- `prime-checker` — **Them:** same. — **Us:** a factor tree diagram. — S
- `gcd-lcm` — **Them:** same. — **Us:** a prime-factor Venn diagram. — S
- `factorial-calculator` — **Them:** same. — **Us:** Stirling's approximation compared. — S
- `exponent-calculator` — **Them:** same. — **Us:** modular exponentiation. — S
- `logarithm-calculator` — **Them:** same. — **Us:** log rules shown step by step. — S
- `modulo-calculator` — **Them:** same. — **Us:** the modular inverse. — S
- `quadratic-solver` — **Them:** same. — **Us:** a graph with the roots and vertex. — S
- `fraction-calculator` — **Them:** same. — **Us:** steps shown like a school answer. — S
- `scientific-calculator` — **Them:** same. — **Us:** variables and history kept, with units in expressions. — M
- `number-base-converter` — **Them:** same. — **Us:** fractional parts converted. — S
- `roman-numerals` — **Them:** same. — **Us:** dates in Roman numerals (for tattoos and clocks). — S
- `number-to-words` — **Them:** same. — **Us:** Hindi and other languages via Intl and bundled rules. — M
- `amount-in-words` — **Them:** same. — **Us:** a cheque-printing layout preview. — S
- `time-calculator` — **Them:** same. — **Us:** timesheet totals from in and out times. — S
- `date-difference` — **Them:** same. — **Us:** Indian and other public-holiday lists to exclude. — M
- `age-calculator` — **Them:** same. — **Us:** age on a cut-off date (exam eligibility). — S
- `add-days` — **Them:** same. — **Us:** a legal deadline mode that skips holidays. — S
- `working-days` — **Them:** same. — **Us:** custom weekends (Fri and Sat). — S
- `week-number` — **Them:** same. — **Us:** fiscal weeks (April start). — S
- `iso-8601-formatter` — **Them:** same. — **Us:** parses any messy date string. — S
- `relative-time` — **Them:** same. — **Us:** many languages via Intl.RelativeTimeFormat. — S
- `timezone-converter` — **Them:** same. — **Us:** a meeting planner with work-hours overlap bars. — M
- `world-clock` — **Them:** same. — **Us:** a day and night map. — M
- `countdown-timer` — **Them:** same. — **Us:** a shareable countdown link (#fragment). — S
- `stopwatch` — **Them:** same. — **Us:** lap splits exported as CSV. — S
- `timer` — **Them:** same. — **Us:** several named timers at once (cooking). — S
- `pomodoro-timer` — **Them:** same. — **Us:** a task list with a daily focus log, kept locally. — S
- `duration-calculator` — **Them:** same. — **Us:** DST changes accounted for and explained. — S
- ★ `qr-generator` — **Them:** QR sites with logo. — **Us:** a scan test before download (jsQR at small, medium and large sizes, plus a blur pass) and art QR (photo halftone modules) that still scans. — M
- `wifi-qr` — **Them:** same. — **Us:** a printable table-tent card. — S
- `vcard-qr` — **Them:** same. — **Us:** a photo in the vCard, and a business-card print. — S
- `upi-qr` — **Them:** same. — **Us:** a shop standee print with the amount fixed or open. — S
- `sms-email-qr` — **Them:** same. — **Us:** a calendar event (iCal) QR. — S
- `qr-scanner` — **Them:** same. — **Us:** a safety preview of the decoded URL (lookalike domain check). — S
- `barcode-generator` — **Them:** same. — **Us:** batch from a CSV to a label sheet (Avery layouts). — M
- `ean-barcode` — **Them:** same. — **Us:** validates the GS1 country prefix. — S
- `upc-barcode` — **Them:** same. — **Us:** UPC-E compression shown. — S
- `data-matrix-generator` — **Them:** few. — **Us:** batch GS1 labels from a CSV. — S
- `random-number` — **Them:** same. — **Us:** a verifiable draw (seed published first). — S
- `random-color` — **Them:** same. — **Us:** accessible pairs only. — S
- `random-name` — **Them:** same. — **Us:** Indian regional name sets. — S
- `random-picker` — **Them:** wheelofnames. — **Us:** a spin-wheel animation in doodle style. — S
- `dice-roller` — **Them:** same. — **Us:** a probability distribution chart. — S
- `coin-flip` — **Them:** same. — **Us:** a hand-drawn flip animation. — S
- `px-to-rem` — **Them:** same. — **Us:** converts a whole CSS file. — S
- `viewport-calculator` — **Them:** same. — **Us:** dvh, svh and lvh explained. — S
- `dpi-calculator` — **Them:** same. — **Us:** a viewing-distance "retina" check. — S
- `resolution-calculator` — **Them:** same. — **Us:** the nearest standard resolution. — S
- `grid-calculator` — **Them:** same. — **Us:** a visual overlay. — S
- `golden-ratio` — **Them:** same. — **Us:** a spiral overlay on your image. — S
- `bmi-calculator` — **Them:** same. — **Us:** Asian BMI cut-offs. — S
- `calorie-calculator` — **Them:** same. — **Us:** an Indian food portion table. — M
- `water-intake-calculator` — **Them:** same. — **Us:** gentle reminders (Notification API, local). — S
- `pace-calculator` — **Them:** same. — **Us:** race predictions (Riegel). — S
- `fuel-cost-calculator` — **Them:** same. — **Us:** a petrol vs EV vs CNG comparison. — S
- `electricity-cost-calculator` — **Them:** same. — **Us:** slab tariffs by Indian state. — M
- `percentage-of-total` — **Them:** same. — **Us:** a pie or waffle chart export. — S

## Business
- ★ `invoice-generator` — **Them:** P24 e-invoice (ZUGFeRD); others plain PDF. — **Us:** Factur-X/ZUGFeRD XML embedded in a PDF/A-3, plus Indian GST e-invoice JSON (IRP schema) for upload; also a local client and item book with auto-numbering. — M
- `receipt-generator` — **Them:** same. — **Us:** thermal 58 and 80 mm receipt layout. — S
- `quote-generator` — **Them:** same. — **Us:** convert the quote to an invoice in one tap, carrying the items. — S
- `bill-generator` — **Them:** same. — **Us:** kirana-style quick bill from typed shorthand ("2 milk 56"). — S
- `expense-report` — **Them:** same. — **Us:** amounts read from receipt photos (OCR), with the receipts appended as pages. — M
- `packing-slip` — **Them:** same. — **Us:** a barcode per line and a shipping label. — S
- `purchase-order` — **Them:** same. — **Us:** a PO-vs-invoice match check. — S
- `proforma-invoice` — **Them:** same. — **Us:** customs HS codes and the incoterm line. — S
- `credit-note` — **Them:** same. — **Us:** pulls the original invoice's items from a dropped AllKit invoice PDF. — S
- `invoice-hours` — **Them:** same. — **Us:** imports timesheet CSV (Toggl/Clockify). — S
- `profit-margin` — **Them:** same. — **Us:** margin vs markup confusion explained. — S
- `markup-calculator` — **Them:** same. — **Us:** price-ending choices (.99, round 10). — S
- `break-even-calculator` — **Them:** same. — **Us:** a break-even chart. — S
- `revenue-calculator` — **Them:** same. — **Us:** a monthly projection with growth. — S
- `commission-calculator` — **Them:** same. — **Us:** tiers table editor. — S
- `salary-calculator` — **Them:** same. — **Us:** India in-hand pay (new regime tax, PF). — M
- `roi-calculator` — **Them:** same. — **Us:** annualised vs total explained. — S
- `roas-calculator` — **Them:** same. — **Us:** target CPA back-solve. — S
- `conversion-rate` — **Them:** same. — **Us:** A/B significance test. — S
- `ctr-calculator` — **Them:** same. — **Us:** industry benchmarks. — S
- `cpm-calculator` — **Them:** same. — **Us:** solves for any of the three. — S
- `cpc-calculator` — **Them:** same. — **Us:** budget planner. — S
- `freelance-rate-calculator` — **Them:** same. — **Us:** a project quote from the rate. — S
- `gst-calculator` — **Them:** same. — **Us:** HSN lookup from a bundled list. — M
- `payback-period` — **Them:** same. — **Us:** discounted payback. — S
- `customer-lifetime-value` — **Them:** same. — **Us:** CAC ratio verdict. — S
- `invoice-discount-late-fee` — **Them:** same. — **Us:** the annualised rate of the discount. — S

## Social
- ★ `social-character-counter` — **Them:** counters. — **Us:** a feed preview: exactly where "…more" cuts the text on X, Instagram and LinkedIn, drawn in mock cards. — S
- `social-media-image-resizer` — **Them:** JK per platform. — **Us:** safe-zone overlays (profile picture and buttons) for each platform. — S
- `instagram-image-resizer` — **Them:** same. — **Us:** the 3:4 grid crop preview of your profile. — S
- `youtube-thumbnail-resizer` — **Them:** same. — **Us:** a check that the timestamp badge doesn't cover text. — S
- `linkedin-image-resizer` — **Them:** same. — **Us:** the mobile and desktop crop shown together. — S
- `twitter-image-resizer` — **Them:** same. — **Us:** multi-image layout preview (2, 3 or 4). — S
- `facebook-cover-resizer` — **Them:** same. — **Us:** the mobile vs desktop safe area. — S
- `thread-splitter` — **Them:** same. — **Us:** splits at sentence ends and keeps links whole. — S
- `instagram-line-break` — **Them:** same. — **Us:** a live phone-preview card. — S
- `social-text-formatter` — **Them:** same. — **Us:** the screen-reader warning. — S
- `hashtag-formatter` — **Them:** same. — **Us:** banned or spammy tag warning (bundled list). — S
- `hashtag-counter` — **Them:** same. — **Us:** per-platform best-practice counts. — S
- `emoji-remover` — **Them:** same. — **Us:** replace emoji with words (:smile:). — S
- `invisible-text` — **Them:** same. — **Us:** tests which platforms keep each character. — S
- `whatsapp-link-generator` — **Them:** same. — **Us:** a QR poster print. — S
- `share-link-generator` — **Them:** same. — **Us:** an OG-preview check of the shared page (paste HTML). — S
- `youtube-timestamp-link` — **Them:** same. — **Us:** a chapter list built from many timestamps. — S
- `youtube-embed-code` — **Them:** same. — **Us:** a lite facade embed (thumbnail until click) for speed. — S
- `engagement-rate-calculator` — **Them:** same. — **Us:** a benchmark by follower tier. — S
- `quote-card-maker` — **Them:** Canva. — **Us:** a carousel of many quotes from a list. — S
- `og-image-generator` — **Them:** same. — **Us:** a batch from a CSV of titles. — S
- `youtube-thumbnail-maker` — **Them:** Canva. — **Us:** subject cut-out with an outline (AI mask). — S
- `profile-picture-maker` — **Them:** same. — **Us:** auto face-centre with the subject mask. — S

## Security
- `password-generator` — **Them:** same. — **Us:** site-rule presets (max length, banned symbols). — S
- `passphrase-generator` — **Them:** same. — **Us:** Hindi and other language wordlists. — M
- `password-strength-checker` — **Them:** same. — **Us:** an offline breach-pattern check (keyboard walks, years, names). — S
- `random-string` — **Them:** same. — **Us:** guaranteed character classes. — S
- `secret-generator` — **Them:** same. — **Us:** .env lines ready to paste. — S
- `random-hex` — **Them:** same. — **Us:** colour preview for 3 and 6 digits. — S
- `random-base64` — **Them:** same. — **Us:** an entropy readout. — S
- `pin-generator` — **Them:** same. — **Us:** avoids birthdays too. — S
- `exif-viewer` — **Them:** same. — **Us:** the nearest town from a bundled city list (map tiles would break the no-network rule) and a privacy risk score. — S
- `exif-remover` — **Them:** same. — **Us:** HEIC and video metadata too. — M
- `exif-editor` — **Them:** few. — **Us:** batch shift of dates (camera clock wrong). — S
- `text-redactor` — **Them:** same. — **Us:** reversible tokens with a local key. — S
- `jwt-inspect` — **Them:** same. — **Us:** a security lint (alg none, long expiry). — S
- `file-hash` — **Them:** same. — **Us:** a VirusTotal-ready hash copy (no upload). — S
- ★ `encrypt-file` — **Them:** none client-side. — **Us:** a self-opening HTML file: the recipient opens it in any browser and types the password, with no app and no AllKit needed. — S
- `decrypt-file` — **Them:** same. — **Us:** drag-and-drop of the self-opening files too. — S
- `encrypt-text` — **Them:** same. — **Us:** a QR of the ciphertext. — S
- `decrypt-text` — **Them:** same. — **Us:** reads the ciphertext from a QR photo. — S
- `totp-generator` — **Them:** same. — **Us:** imports Google Authenticator export QR. — M
- `totp-secret-generator` — **Them:** same. — **Us:** recovery codes as well. — S
- `key-pair-generator` — **Them:** same. — **Us:** JWK output. — S
- `ssh-key-generator` — **Them:** same. — **Us:** an encrypted private key with a passphrase. — M
- `rsa-key-generator` — **Them:** same. — **Us:** a CSR generator. — M
- `hmac-signature-verifier` — **Them:** same. — **Us:** a timestamp tolerance check (Stripe). — S
- `luhn-checker` — **Them:** same. — **Us:** IMEI, Aadhaar (Verhoeff) and ISBN check digits. — S

## Media
- `voice-recorder` — **Them:** same. — **Us:** live noise reduction and a loudness meter. — M
- `screen-recorder` — **Them:** Loom (uploads). — **Us:** a webcam bubble and click highlights, saved locally. — M
- `webcam-photo` — **Them:** same. — **Us:** an ID-photo guide overlay. — S
- `webcam-recorder` — **Them:** same. — **Us:** a teleprompter scroll over the preview. — S
- `metronome` — **Them:** same. — **Us:** a practice trainer that speeds up every N bars. — S
- ★ `video-trimmer` — **Them:** TW trim (uploads). — **Us:** an instant lossless trim (keyframe-snapped, mediabunny) with only the edges re-encoded for frame accuracy, so no real-time wait. — M
- `audio-trimmer` — **Them:** same. — **Us:** a waveform with snap to silence. — S
- `audio-joiner` — **Them:** same. — **Us:** auto-level each clip to the same loudness. — S
- `change-audio-volume` — **Them:** same. — **Us:** platform presets checked against true peak. — S
- `audio-speed-changer` — **Them:** same. — **Us:** speed by target length. — S
- `reverse-audio` — **Them:** same. — **Us:** a hidden-message (backmasking) demo. — S
- `audio-converter` — **Them:** same. — **Us:** ID3 tags and cover art editing. — S
- `extract-audio-from-video` — **Them:** TW. — **Us:** WebCodecs speed, chapter split. — S
- ★ `remove-silence` — **Them:** few. — **Us:** voice clean-up: spectral-gate noise reduction, hum removal (50/60 Hz notch), silence trim and loudness in one pass, on the device. — M
- `audio-info` — **Them:** same. — **Us:** a "is it fake lossless?" spectral cut-off check. — S
- `waveform-generator` — **Them:** same. — **Us:** an animated waveform video for posts. — M
- `ringtone-maker` — **Them:** same. — **Us:** an iPhone M4R export. — S
- `tone-generator` — **Them:** same. — **Us:** a hearing-range test. — S
- `noise-generator` — **Them:** same. — **Us:** a sleep timer with fade. — S
- `frequency-sweep` — **Them:** same. — **Us:** a speaker rattle-test guide. — S
- `binaural-beats` — **Them:** same. — **Us:** session presets with ramp. — S
- `dtmf-generator` — **Them:** same. — **Us:** decodes DTMF from audio. — M
- `text-to-speech` — **Them:** TW. — **Us:** per-paragraph voices (dialogue mode). — M
- `video-to-gif` — **Them:** TW/ezgif. — **Us:** a size target in MB, with frame rate and width chosen automatically. — S
- `video-frame-extractor` — **Them:** same. — **Us:** the sharpest frame picked in each second (blur score). — S
- `video-thumbnail` — **Them:** same. — **Us:** the best frame suggested (faces, sharpness, not black). — S
- `video-info` — **Them:** same. — **Us:** "will it play on WhatsApp, iPhone or TV?" compatibility ticks. — S
- ★ `video-compressor` — **Them:** TW (uploads). — **Us:** WebCodecs (mediabunny) encoding faster than real time, plus target-size presets (WhatsApp 16 MB, Discord 10 MB, email 25 MB) that set the bitrate. — M
- `mute-video` — **Them:** same. — **Us:** lossless and instant (copy the video track). — S
- `rotate-video` — **Them:** same. — **Us:** an instant rotation flag, with no re-encode. — S
- `video-speed-changer` — **Them:** same. — **Us:** speed ramps by segment. — M
- `add-text-to-video` — **Them:** same. — **Us:** timed captions on a timeline. — M
- `video-recorder-check` — **Them:** same. — **Us:** hardware encoder support (WebCodecs isConfigSupported). — S
- `audio-tempo-changer` — **Them:** same. — **Us:** a BPM detector, then a target BPM. — S
- `audio-pitch-changer` — **Them:** same. — **Us:** key detection, then a target key. — M
- `audio-fade` — **Them:** same. — **Us:** auto fade to the beat. — S
- `stereo-to-mono` — **Them:** same. — **Us:** a vocal remover (centre cancel). — S
- `audio-spectrogram` — **Them:** same. — **Us:** remove a sound by painting on the spectrogram. — L
- `video-crop` — **Them:** same. — **Us:** subject-following 9:16 reframe (AI mask per frame). — L
- `video-converter` — **Them:** same. — **Us:** WebCodecs speed for every format. — M
- `video-contact-sheet` — **Them:** same. — **Us:** scene-change-based picks. — S
- `media-converter` — **Them:** JK per pair. — **Us:** auto-picks the smallest compatible format for the target device. — S
- `video-joiner` — **Them:** TW. — **Us:** transitions (crossfade) between clips. — M
- `video-splitter` — **Them:** same. — **Us:** split by detected scene changes. — S
- `add-audio-to-video` — **Them:** same. — **Us:** auto-ducking of music under speech. — M
- `reverse-video` — **Them:** same. — **Us:** a boomerang mode. — S
- `loop-video` — **Them:** same. — **Us:** seamless-loop point finder. — M
- `flip-video` — **Them:** same. — **Us:** lossless via a metadata flag where the player supports it. — S
- `resize-video` — **Them:** TW. — **Us:** a blurred-fill background for shape changes. — S
- `stabilize-video` — **Them:** few. — **Us:** a rolling-shutter wobble fix. — L
- `burn-subtitles` — **Them:** few. — **Us:** subtitle styling presets (TikTok word-pop). — S
- `images-to-video` — **Them:** TW. — **Us:** Ken Burns pan towards the subject (mask). — S
- `video-to-mp3` — **Them:** TW. — **Us:** splits the audio into tracks at silences (podcast chapters). — S

---

## Sources

- **iLovePDF:** [all tools](https://www.ilovepdf.com/) and the [advanced editor, February 2026](https://www.ilovepdf.com/blog/new-advanced-pdf-editing-ilovepdf).
- **PDF Association:** [report on iLovePDF's editing, March 2026](https://pdfa.org/ilovepdf-introduces-advanced-pdf-editing-capabilities/).
- **iLoveIMG:** [tools](https://www.iloveimg.com/).
- **Smallpdf:** [tools](https://smallpdf.com/pdf-tools), including the AI question generator and Chat with PDF.
- **PDF24:** [all tools](https://tools.pdf24.org/en/all-tools), including e-invoices, straighten scans and the PDF overlay.
- **Jellykit:** [jellykit.site](https://jellykit.site/), about 546 local tools.
- **TinyWow:** [tinywow.com](https://tinywow.com/). Uploads are deleted after an hour; it has AI object removal and colourise.
- **Acrobat:** [feature comparison](https://www.adobe.com/acrobat/pdf-software-comparison.html) and [editing PDFs by chat](https://helpx.adobe.com/acrobat/desktop/use-acrobat-ai/get-started-with-smart-actions/edit-pdfs-via-chat-overview.html).
- **AllKit's own research:** `docs/market-research-2026-10.md` and `docs/JELLYKIT-GAP.md`.

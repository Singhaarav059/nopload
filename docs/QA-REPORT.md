# AllKit QA report

Pre-launch QA of every feature, on branch `claude/admiring-knuth-o5zu27` (cut from `combined` at dab5e50).

Each round worked the same way: audit and test, fix what was found, then test again. This report is the state after the last round.

- **Per-test tables** (every kit tool, custom screen, site check, main-tool case and repository suite, per browser): [qa/RESULTS.md](qa/RESULTS.md). It is generated from `tests/qa/.results/` by `node tests/qa/summarize.mjs`.
- **How to run everything again**: see [How to re-run](#how-to-re-run) at the end.

<!-- COUNTS -->

## 1. Summary counts

## 2. Per-feature results

Verdicts: **works**, **works with issues** (works, with an open issue in section 3 or a limit that's out of our hands), **broken**, **untestable here** (needs hardware, a service or a browser feature this machine lacks). The per-test rows for each feature are in [qa/RESULTS.md](qa/RESULTS.md).

### Main PDF tools

| Feature | What was tested | Behaviour | Verdict | Evidence |
|---|---|---|---|---|
| Merge, split, extract, remove, organize, alternate mix, N-up, booklet, remove blank | Every option in each panel; odd inputs (locked, truncated, not a PDF, zero pages, rotated pages, 0-byte, huge page); output page counts and order | Right pages in the right order; odd inputs get a plain message | works | pdf-deep options/inputs; `test:organize`, `test:split`, `test:impose`, e2e `pageboard` |
| Compress, exact-size compression, optimize for web, grayscale | Every level; target sizes; pages-to-pictures last resort; bomb images | Hits the target or says how close it got; text stays searchable | works | pdf-deep; `test:compress`, `test:targetsize`, e2e `exactsize` |
| OCR, clean up scans, scan to PDF | Language picker (about 100), both engines, auto-OCR in converters, camera scan with corner drag | Searchable text in the right language; camera pages square to A4 | works | pdf-deep; `test:ocr`, `test:auto-ocr`, `test:cleanscan`, e2e `ocr-langs`, `scanner` |
| PDF/A, accessible PDF (PDF/UA), repair | Every PDF/A level; tags and language; broken xrefs | Valid structure; bad language tags fall back | works | pdf-deep; `test:pdfa`, `test:pdfua`, `test:structure` |
| JPG, Word, PowerPoint, Excel, HTML to PDF | Standard and High fidelity (LibreOffice in the browser, after consent); every option | Correct page count and text; High fidelity writes with LibreOffice | works | pdf-deep; e2e `office-high`, `office-phone`, `html`; `test:office` |
| PDF to JPG, Word, PowerPoint, Excel, Markdown | Every option; rotated text; tables; big scans | Text, tables and pictures land in the right place | works | pdf-deep; `test:word`, `test:ppt`, `test:tables`, `test:rotated-text` |
| Summarize, chat, translate, read aloud | Static build: no server AI, the tools say so. Read aloud with the browser's voices | Clear message without the server AI; read aloud follows reading order | works with issues (server AI and voices untestable here) | pdf-deep; `test:ai`, `test:ai-cloud`, `test:narrate`, e2e `summarize`, `listen`, `ai-cloud` |
| Rotate, page numbers, watermark, header/footer, crop, resize, metadata, bookmarks | Every option, own font file, rotated pages | Stamps follow the page as shown | works | pdf-deep; `test:stamps`, e2e `rotate` |
| Edit, sign, forms, redact, flatten | Editors on every page type; drawn and certificate signatures; form fill and detect; true redaction including bomb images | Edits saved; redacted text gone from the file | works | pdf-deep; e2e `edittools`, `textedit`, `sign`, `forms`; `test:redact`, `test:redact-trust` |
| Protect, unlock, sanitize, attachments, PAdES verify, compare | Passwords and permissions; signatures valid, tampered and unsigned; compare text and pixels | Correct verdicts; compare highlights the changes | works | pdf-deep; `test:protect`, `test:pades`, `test:compare`, e2e `pades`, `compare` |
| Chaining, recipes, batch, cancel, resume | "Continue with" across tools; saved recipes; many files; cancel mid-job; reopening a session | Output carries over; cancel stops work (CPU drops); session restores | works | pdf-deep chaining; `test:recipe`, `test:batch`, e2e `workflows`, `cancel`, `session` |

### Kit (625 tools)

| Feature | What was tested | Behaviour | Verdict | Evidence |
|---|---|---|---|---|
| Every kit tool's engine | Defaults, every option value, empty, Unicode/RTL/emoji, huge and garbage input, wrong file types, 24 MP photos; outputs decoded | No crashes, no NaN/undefined in output; wrong input gets a message | works | kit-direct (Chromium) |
| Known answers | 300+ hand-checked answers (calculators, converters, formatters, PDFs, images, media) | Right answers | works | kit-direct `--oracles` (Chromium, WebKit) |
| Image Editor and Document Editor (new in `combined`) | Their own e2e, plus: blur through a resize, the draft and its settings over reloads and the offline warm-up, Word files from odd and hostile HTML (scripts, handlers, `javascript:` links, remote pictures, SVG), Markdown, keys | Works after the fixes; nothing from an opened file runs or reaches the network | works | editors, e2e `doc-editor`, `image-editor` |
| Slides Editor and Spreadsheet Editor | Their own e2e (Chromium, Firefox, WebKit), plus: crafted pptx colours, tampered saved drafts, CSV injection, xlsx text that looks like a formula, Save while typing, 5,000- and 30,000-row chains, SUMPRODUCT speed, speaker notes through save and reopen, Undo with notes, Tab and Escape, control characters in pptx | Works after the fixes; nothing from an opened file runs or reaches the network | works | editors, e2e `sheet-editor`, `slides-editor` |
| Family converters (new in `combined`: Convert Images, Data, Text & Codes, Text Formats, Audio & Video) | Their own e2e (Chromium, Firefox, WebKit), plus a code review and: Swap, Detect on YAML and CSV edge cases, every binary form read back, Markdown and HTML detection and escaping, kelvins, a sound file to a video format (gives a sound-only MP4) | Works after the fixes | works | converters, e2e `converters` |
| Every kit page through the UI | Load, run, result, no console errors, no network egress | All run | works | kit-ui (Chromium, WebKit) |
| Custom screens (QR, camera, recorder, photo editor, CSV studio, HTTP client, timers, keyboard tester…) | Real interaction with a fake camera and microphone; QR and shop barcodes from photos | Work in Chromium; WebKit lacks a fake camera and video MediaRecorder | works with issues (WebKit media untestable here) | kit-custom |
| Kit languages | Names, descriptions, options and help in 32 languages (merged from `combined`) on the home index, search and the desk; the server build's kit pages in each language | Translated; the static build keeps kit pages at `/en/…` | works with issues | open #3 |

### Drop anything, favourites, search

| Feature | What was tested | Behaviour | Verdict | Evidence |
|---|---|---|---|---|
| Drop anything (the home page desk) | PDF, image, Office, audio, text and unknown files dropped on the desk; file carried into the chosen main or kit tool | Offers the right tools, kit ones too; the file arrives | works | kit-custom |
| Favourites | Star, reload, unstar, order | Kept in this browser | works | kit-custom |
| Search | Synonyms, word order, plurals, kit and PDF tools | Finds "combine pdf", "shrink image", "mp3 cut" | works | kit-search, kit-custom |

### Site-wide

| Feature | What was tested | Behaviour | Verdict | Evidence |
|---|---|---|---|---|
| 32 languages, RTL, language redirect | Every language at 375 and 1280 px; every key translated; Accept-Language redirect | Correct language and direction | works | site |
| Contact page | Static build (mail app) and server build (API, validation) | Works in both | works | site, site-server, `test:server-routes` |
| PWA, share target, offline | Manifest, file handlers, share target; offline after one visit | Installs; every tool works offline after one visit; a page never opened falls back to home, by design | works | site, site-server, e2e `share`, `offline`, `sw` |
| Privacy chip, CSP | 0 bytes sent after a tool run; CSP blocks inline and foreign scripts | Holds | works | site, e2e `csp`, `isolation` |
| Phone tab bar (Home, Tools, Search, Workflows, More) | Pixel in Chromium, iPhone in WebKit: tab sizes, the lit label in 32 languages at 320 px, the Tools sheet (modal; closes with its button and Escape), Search to a tool, More's theme, the action button and footer clear of the bar, two tiles a row, a kit tool, right to left | Works; labels fit after the fix | works | phone |
| Accessibility | axe WCAG 2.1 AA in light and dark; keyboard only; screen-reader names | 0 violations | works | site, e2e `a11y` |
| 375 px layouts, dark mode | Every language's home and tool page; kit pages | No sideways scroll; dark everywhere | works | site |
| Performance | First load bytes and timings | Within budget | works | site |
| SEO, sitemap | Titles, descriptions, canonicals, hreflang, sitemap, robots | Complete; every title and description fits search results (two translated titles are long on their own; their pages drop the brand suffix) | works | site, `test:seo` |
| 404 pages | Unknown slugs and deep paths, per language, both builds | Localized 404 with status 404 and noindex, the first time too | works | site, site-server, `test:server-routes` |

## 3. Bugs

### Fixed in this branch

Each fix has a regression test, named in the Evidence column.

#### Main PDF tools

| Severity | Fix | Where | Evidence |
|---|---|---|---|
| major | Redact ran out of memory on a PDF with a decompression-bomb image: a few hundred kB holding a 20000 × 20000 picture used 1.35 GB in PDFium. Pages with an image over 40 MP now go straight to the raster path, which pdf.js draws within its image limit. This was the last known robustness failure (P1-09). | `src/lib/pdf/pdfium.ts` biggestImage / redactInPlace | `npm run test:robust "^redact "`: 51/51; `tests/robustness/known-failures.json` is now empty |
| minor | A PDF with no pages was handled differently by each tool. PDF to Word and PDF to Excel made an empty document; remove blank pages and repair returned an empty PDF without a word; PDF to JPG blamed the page ranges; PDF to PowerPoint showed "Something went wrong"; extract pages and remove pages showed an empty board and "Click pages to select them"; the editor tools (crop, edit, sign, forms, redact) showed a blank editor with the button off and no message. All now say "This PDF has no pages", like the other tools. Repair checks its result, since a damaged file can look empty and still be repaired. | `src/lib/pdf/run.ts` needPages, `src/components/workspace/Workspace.tsx` (page boards), `src/components/workspace/Editor.tsx` (editors) | pdf-deep "zero pages input" for every PDF tool (now flags any file made from it, and an empty board) |
| major | PDF to Word lost the words on short-text pages whose `/Rotate` disagrees with the text (for example an inherited Rotate 180). Such pages were taken for turned scans and inserted as pictures. Known failure P0-09. | `src/lib/pdf/word.ts` (turnedScan) | `test:robust` word odd-boxes.pdf |
| major | PDF to Word drew page images at up to 64 MP with several copies, so a 200-inch scan used 1.1 GB. Crops also assumed the uncapped scale. Images now fit 16 MP and crop at the scale actually drawn. Known failure P1-09 (word). | `src/lib/pdf/word.ts`, `src/lib/pdf/common.ts` (renderPage `pixels`) | `test:robust` word huge-scan.pdf, `test:word` |
| major | Accessible PDF: a typed language that isn't a BCP 47 tag (for example "Ünïcødé ✓ مرحبا 中文") produced an unreadable PDF. Invalid tags now fall back to the detected language, and valid tags are canonicalised (pt-br becomes pt-BR). | `src/lib/pdf/tag.ts` | `test:pdfua` "a language that isn't a tag…" |

#### Kit tools

| Severity | Fix | Where | Evidence |
|---|---|---|---|
| major | Image Editor: resizing the picture scaled blur, erase and step boxes twice. Halving a screenshot left a blur a quarter its size, so most of a hidden name showed in the saved file. | `src/components/kit/custom/ImageEditor.tsx` scaleDoc | editors "a blur still hides all it covered after a resize" (Chromium, WebKit) |
| major | Document Editor: on a first visit, the offline warm-up loads the page again in a hidden frame; that copy's editor saved its empty page as the draft, over what the visitor was typing (WebKit and Firefox: the draft gone after a reload). The frame is named and keeps no draft. | `src/lib/warmframe.ts`, `src/lib/offline.ts`, `DocEditor.tsx` persist | e2e `doc-editor` (failed in WebKit and Firefox); editors "a draft typed on the first visit survives the offline warm-up" |
| major | Document Editor: the draft kept the name and paper from before the last change (a reload brought back "Document", A4, portrait), and renaming or changing the paper alone wasn't kept. A draft too big for the browser (a few photos) failed silently; it now says to save it as a file. | `DocEditor.tsx` persist, keep | editors "a new name and landscape are kept" |
| major | Document Editor, Word files: a form feed or other control character made a file Word won't open; list items whose words sit in a paragraph (a list pasted from Google Docs) came out empty; source line breaks and indentation became runs of spaces; `<pre>` lines ran together; loose words took the page margin as an indent; right-to-left paragraphs came out left to right. | `src/lib/kit/lib/docs.ts` runsOf, toDocx | editors "Word file from odd HTML opens in Word" |
| minor | Document Editor: toolbar Bold, Italic and the other marks were styled spans, so Markdown lost them; Ctrl+K opened the command bar over the link box; Tab trapped the keyboard in the page (Escape, then Tab, now leaves, and screen readers are told); opening a file with SVG kept its script's code as words; the page setup button was named only "Letter". | `DocEditor.tsx`, `docs.ts` clean, `src/components/CommandBar.tsx` | editors (Markdown, Ctrl+K and Tab) |
| major | Slides Editor and the Office preview: a crafted PowerPoint could inject markup. Colours and other values from the file went into `style=""` unescaped, so a pptx could add elements (an `<img onerror>`) and make the page fetch from other sites. Colours, sizes and alignments are now checked, every style attribute is escaped, and decks opened from files, saved drafts and pastes are rebuilt from checked values (numbers, enums, fonts, sanitised HTML, `data:` pictures only). | `src/lib/office/html.ts`, `src/lib/kit/lib/slides.ts` safeDeck/safeEl, `SlidesEditor.tsx` | editors "a crafted pptx can't add markup or reach other sites", "a tampered saved draft is cleaned" |
| major | Spreadsheet: a running total more than about 3,000 rows long showed #VALUE! (a stack overflow while parsing became a cached error) or #CIRC!. Chains in either direction now work out (30,000 rows in under 0.2 s), and SUMPRODUCT no longer re-flattens its ranges on every row (it was quadratic). A range used as one value takes the cell in the same row, as in Excel (`=B1:B3*2` in row 2). | `src/lib/kit/lib/sheet.ts` value, warm, scalar, SUMPRODUCT | editors "a 5,000-row chain and SUMPRODUCT over it" |
| major | Spreadsheet: CSV export let a cell like `=HYPERLINK(...)` or `@SUM(...)` run as a formula when opened in Excel (CSV injection); text in an opened xlsx that looked like a formula became one; Save while still typing in a cell dropped the typing. | `src/lib/kit/lib/sheetio.ts` csvSafe, asText; `SheetEditor.tsx` saveAs, finish | editors "CSV export can't start a formula", "text … opens as text", "Save while still typing" |
| minor | Spreadsheet: keys typed right after clicking a cell into a formula went in before the address (`=B22*` for `=B2*2`, Firefox): the caret was placed a frame late. Tab trapped the keyboard in the grid (Escape, then Tab, now leaves, and screen readers are told). | `SheetEditor.tsx` caretTo, onGridKey | e2e `sheet-editor` (failed in Firefox); editors "Tab doesn't trap the keyboard" |
| minor | Slides Editor: speaker notes were lost when a saved deck was opened again; Undo with notes being typed threw away the notes and the step before; Tab went round a slide's shapes forever; a control character in the text or notes made a pptx PowerPoint refuses. | `slides.ts` fromPptx (pptxNotes), toPptx (xmlSafe); `SlidesEditor.tsx` keepNotes, onKey | editors "notes are kept on reopening …", "Tab doesn't trap the keyboard" |
| minor | Spreadsheet: a quick drag of the fill handle sometimes filled nothing: let go right after the last move, the target came from the previous render (e2e `sheet-editor` failed 1 run in 5 in WebKit; 6/6 after). Newer functions came from Excel as `_xlfn.IFS(...)` and didn't work, and were saved without the prefix, so Excel showed #NAME?. A workbook too big for the browser's storage went quiet; it now says to save it as a file. | `SheetEditor.tsx` fillRef, kept; `sheetio.ts` xlfn | e2e `sheet-editor`; editors "text … opens as text" (IFS), "too big for the browser's storage" |
| minor | Slides Editor: WebP, AVIF and BMP pictures went into the pptx as they were, which PowerPoint shows broken; they go in as PNG. Present asked for full screen after the show was drawn, which Safari refuses, and gave no focus back; it now asks in the click, with older Safari's webkit names, and returns focus. | `slides.ts` pptxPicture; `SlidesEditor.tsx` presentAt | editors "a WebP picture goes into the pptx" |
| major | Family converters (new in `combined`): Swap exchanged From and To but kept the input, so it was read the other way round. JSON was taken for CSV (rows keyed `[{"id":1`), and "Hi" was read as binary. The result now becomes the input. Convert Data's Detect, the default, took YAML starting with a `#` comment, or with a comma in a value (`title: Hello, world`), for CSV. | `src/components/kit/KitWorkspace.tsx` (swapped), `src/lib/kit/data.ts` sniff | converters "Swap: the result becomes the input" (Chromium, WebKit), "Detect reads YAML…" |
| major | Remembered settings (new in `combined`) on converter pair pages: after a Swap on json-to-csv, the next visit to json-to-csv opened as CSV to JSON, because the pair page kept its From and To like any other setting. Pair pages now keep every setting except From and To. | `src/components/kit/KitWorkspace.tsx` keptOpts | converters "Pair page opens at its own pair after a Swap" |
| minor | Converter pair pages (mov-to-mp4, m4a-to-mp3, flac-to-mp3 and the rest): From is preset to one format, so a WAV or MP4 dropped on mov-to-mp4 was left out with "this tool doesn't take it", though the same converter takes it with From set to Any. Now From switches to Any, the page says so, and the file is added. Found by kit-ui: 12 failures across Chromium and WebKit. | `src/components/kit/Tray.tsx` add(), `src/components/kit/KitWorkspace.tsx` widen | converters "Pair page: a file only Any takes…", kit-ui media pairs |
| minor | Family converters: binary to text couldn't read the converter's own binary with 0b prefixes, UTF-16 units or code points. Text Formats' Detect sent Markdown with an inline `<br>` down the HTML path, where it came back unchanged. Plain text to Markdown escaped `*` twice and left `<` and `&` live. HTML with "Full HTML page" asked gave no page. The Unit Converter showed kelvins as a bare degree sign. Excel to CSV took a sheet number as ExcelJS's internal id rather than the tab's place. | `developer.ts` binary-converter, `text.ts` sniffText and text → Markdown, `utilities.ts` unitRun, `data.ts` excel-to-csv | converters suite (Node checks) |
| minor | Image Editor: light words on a dark bar (a button, a dark theme) were read only in part in Chromium and Firefox ("Pay now with card 1]" for "…card ending 4242"): the reader, made for dark ink on light paper, took the bar for ink. Where a screenshot's surroundings are dark it now reads the negative. And the typing box took focus after it was painted, so a key pressed as it appeared was lost (WebKit: "nvoice total"). | `src/lib/kit/lib/layers.ts` lightPaper, `ImageEditor.tsx` (focus before paint) | e2e `image-editor` (failed in Chromium and Firefox, then WebKit; 9/9 after) |
| minor | Image Editor: a text reading still going when the picture was turned or cropped put its lines where the text had been; clicking a found line while its font loaded undid a change made meanwhile; Copy failed in Safari (the clipboard write started after an await). | `ImageEditor.tsx` readText, fromFound, saveIt | code review; e2e `image-editor` |
| major | On every kit tool that takes several files of any kind (Encrypt File, Zip, file hashing and others), the file picker offered only ZIP files. The tray adds `.zip` to the tool's own types, since a ZIP is unpacked, but a tool with no types got `accept=".zip"` alone. Desktop pickers hide other files behind "All files", and phone pickers can't show them at all. A tool that takes any file now sets no filter. (From the merge of `combined` at 2c7b24c.) | `src/components/kit/Tray.tsx:184` | kit-custom "encrypt-file → decrypt-file" checks the picker isn't limited (failed before the fix) |
| major | In Arabic, numbers stamped or typed into a PDF in Arabic-Indic digits came out backwards inside each number: Sign PDF's date stamp read "٤/٢١/٦٢٠٢" for ٤/١٢/٢٠٢٦ (WebKit, where the Arabic date uses those digits; also page numbers and added text). The layout engine turns any run in a right-to-left script around, and digits are a left-to-right run in that script. Such runs are now turned first, so they come out in order. | `src/lib/pdf/fonts.ts` (layoutText, run loop) | tool specs `sign-pdf` date (the year must read in order) and `pdf-to-excel` statement now read Arabic-Indic digits; 15/15 in WebKit and Chromium |
| major | Saving audio as M4A (AAC) never finished on recordings that start in digital silence and then sound: Change Volume, Ringtone Maker, Extract Audio from Video and every other audio tool with an M4A choice showed "Working" for good. The AAC encoder (FFmpeg's, in WebAssembly, also in the newest 1.66.5) stalls at that onset and never answers. A noise floor at −120 dBFS, below what 16 bits can hold, keeps it going; and an encoder that stops answering for a minute now ends in a message naming another format instead of a page that works forever. | `src/lib/kit/lib/audioenc.ts` (encodeAudio, slice) | kit-direct `change-audio-volume`/`ringtone-maker` `afmt=m4a` hung (45 s limit) before, pass after; the same tone at peak 0.5, 0.999 and 1.0 hangs before and encodes after |
| major | Video tools in Safari stopped with "the GOP… timestamps" error whenever they wrote AAC sound: Safari's own AAC encoder dates its last packet backwards and the muxer refuses it. Video conversion now uses our AAC encoder, as the audio tools already did. | `src/lib/kit/lib/vconv.ts` (registerOwnAac) | kit-ui WebKit: 5 video tools and Burn Subtitles failed before, pass after |
| minor | AI Image Upscaler and AI Background Remover said "None of the 2 files could be opened as pictures" when the pictures opened fine but the AI couldn't run (the model missing from a build, or its worker failing to start), and a worker that didn't start read "The AI worker failed: undefined". The reason is now the message when every file failed the same way, a file that opened but failed says "couldn't be done", and the worker's failure is in words. | `src/lib/kit/images.ts` (batch loop), `src/lib/kit/lib/ai.ts:31` | kit-direct: the AI tools' errors now read "The AI worker couldn't start. Reload the page and try again." |
| major | The licences page left out the licences of code compiled into three audio encoders: FFmpeg's LGPL 2.1 (AAC), LAME's (MP3) and libFLAC's. `@mediabunny` keeps them in a `licenses/` folder, and the generator read only top-level files; the LGPL asks for its text to go with the program. The folder's files are now reproduced under each package. The licences test crashed on that folder instead of noticing; it now checks those files too. (From the merge of `combined`.) | `scripts/vendor.mjs` text/ownLicences | legal "each package's own licence and notice files are reproduced" (5 files missing before the fix) |
| minor | Summarize and Translate shared 52% of their English page text, past the content test's 50% limit, because the new "Is my personal information sent to the AI?" answer was word for word the same on both. Each now says it in terms of its own tool. | `src/lib/i18n/dict/en.ts` tool.summarize.a6, tool.translate.a6 | content "no two English tool pages share half their text" |
| test | `tests/summarize.mjs` and `tests/ai.mjs` expected the result note without `:kept2`. The new "Keep personal details on this device" switch keeps the sample report's email and phone number here, so the note says so. The tests now expect it and check that the email never reaches the AI. | `tests/summarize.mjs`, `tests/ai.mjs` | both pass |
| minor | Search results cut off many pages' titles and descriptions mid-word: 92 tool titles ran past 70 characters with " · Nopload", and 491 descriptions past 160, across the 32 languages (French Merge PDF: an 89-character title and a 176-character description). A title that would run long now goes without the brand suffix, and a description is cut at the last sentence that fits, or at a word with an ellipsis. Social cards keep the full text. 22 titles were over 70 on their own, as translated; 20 are shortened in their dictionaries (French Merge PDF, Chat with PDF in nine languages, Verify signatures, Translate, Exam kit). Tamil Exam kit and Telugu Attachments are left for a native speaker. | `src/lib/seo.ts` searchText, used in `src/app/[lang]/[slug]/page.tsx` generateMetadata | seo "every page's title and description fit search results" (689 pages failed before the fix); site "SEO" |
| major | Password Generator and PIN Generator froze the tab when their length field was cleared and Generate pressed. The password loop retried an empty password that can never contain every character set, and an empty PIN counts as an "easy" pattern, so neither loop ended. Both now say what to enter. | `src/lib/kit/security.ts` (password-generator, pin-generator) | kit-direct `--only "^(password\|pin)-generator$"`: cleared, 0 and negative lengths are handled; found in the browser by clearing Length and pressing Generate |
| blocker | Cron helper: a step of 0 (`*/0`) froze the tab in an endless loop. | `src/lib/kit/developer.ts` cron | oracle cron-helper |
| major | QR scanner only worked where `BarcodeDetector` exists (Chrome on Android, Mac and ChromeOS). Firefox, Safari, and Chrome on Windows and Linux got an error. jsQR now loads as a fallback. | `src/components/kit/custom/QrScanner.tsx` | kit-custom "qr-scanner: decode a QR image file" (Chromium and WebKit) |
| major | HTTP client saved Authorization, Cookie, API-key and token values in localStorage history. Values are now blanked, including in older saved entries. | `src/components/kit/custom/HttpClient.tsx` | kit-custom "http-client: GET a mocked API…" |
| major | Invoice, quote and receipt PDFs printed non-Latin names as "??". These scripts are now drawn with the bundled Noto fonts. | `src/lib/kit/business.ts` documentPdf | oracle invoice-generator "non-Latin customer name" |
| major | Extract Images from PDF garbled Flate images that use PNG or TIFF predictors (Word, Ghostscript and scanners write these). | `src/lib/kit/pdf.ts` unpredictPng | oracle pdf-image-extractor "Flate image with PNG predictors" |
| major | Bates numbering and date stamps landed sideways in the wrong corner on rotated pages. Split Pages in Half cut rotated pages the wrong way. | `src/lib/kit/pdf.ts` shown() | oracles bates-numbering, add-date-to-pdf, split-pdf-pages-in-half (Rotate 90) |
| major | EXIF remover dropped the orientation, so portrait phone photos came out on their side. | `src/lib/kit/lib/exif.ts` stripJpeg | oracle exif-remover "keeps the orientation" |
| major | Photo editor: rotate and flip erased the drawing. | `src/components/kit/custom/PhotoEditor.tsx` geo() | kit-custom "photo-editor: a drawing survives rotate" |
| major | Keyboard tester trapped Tab and swallowed Enter/Space on buttons (WCAG 2.1.2). | `src/components/kit/custom/Keyboard.tsx` | site "keyboard tester doesn't trap Tab" |
| major | Scientific calculator gave -2^2 = 4 (it is -4). Several calculators were also wrong or showed raw errors: EMI yearly schedule, amount in words (paise), add-days month overflow, date difference sign, random number with min > max, pace 4:60, GPA 10-point scale, average with thousands separators, divide by zero in modulo and fraction. | `src/lib/kit/utilities.ts` | oracles per tool |
| minor | Developer formatters fixed: SQL formatter (tokens, strings, comments), CSS formatter (selectors), JS minifier (`//` inside strings), SQL minifier (strings), XML formatter (attribute escaping), JSON to XML (top-level array), JSON to TypeScript (array root), CSS minifier (`calc()`), JSON path (`$..`), Unicode decode (`\U0001F600`), JSON to SQL (leading-zero strings), base-36 numbers, semver pre-release, Unix timestamp day of year, UUID v7 and ULID order, YAML quoting (`#`, trailing colon). | `src/lib/kit/developer.ts`, `src/lib/kit/lib/yaml.ts` | oracles per tool |
| minor | Text tools fixed: reverse text splits emoji, phone extraction misses "(020)", strip HTML double-decodes `&amp;lt;`, extract numbers treats hyphens as minus, find/replace whole-word misses accented letters, slug drops Cyrillic and Greek, text diff counts spaces as words, number parsing splits 1,234,567. | `src/lib/kit/text.ts`, `src/lib/kit/lib/csv.ts` | oracles per tool |
| minor | Money shown with Indian grouping for every currency. Signature toggle ignored. YouTube timestamps "1H2M" gave NaN and chapters over an hour showed 62:03. Emoji remover left keycaps and flags behind. Password crack time showed "0 minutes". | `src/lib/kit/business.ts`, `social.ts`, `security.ts` | oracles per tool |
| minor | Media and images fixed: audio and video trimmer and ringtone maker accepted a start past the end, audio info showed the decoder's sample rate instead of the file's, AVIF with "same format" threw, ICO from a source under 16 px was empty, pixelate wasn't a true average. | `src/lib/kit/media.ts`, `images.ts`, `lib/img.ts`, `ImageRedact.tsx` | oracles per tool, kit-custom "redact-image…" |
| minor | Text Encoding Converter turned images into garbage "UTF-8". Base64 to File saved an empty file. Both now say what's wrong. | `src/lib/kit/files.ts`, `developer.ts` | oracles text-encoding-converter, base64-to-file |
| minor | Stopwatch and timers: Space on a focused button triggered start/stop instead of pressing the button. | `src/components/kit/custom/Timers.tsx` | kit-custom "stopwatch: …Space presses the focused button" |
| minor | Recorder: a refused microphone left the screen share running. | `src/components/kit/custom/Recorder.tsx` | code review (needs a real permission prompt) |
| minor | CSV studio: delete-row buttons were hidden from the keyboard. HTML playground sample threw when its button was missing. | `CsvStudio.tsx`, `Playground.tsx` | kit-custom csv-studio, html-playground |
| major | Big inputs broke or froze kit tools. Spreading arrays into `Math.max`/`Math.min` overflowed the stack: CSV tools above ~150k rows, statistics above ~150k numbers, pixel art at 512 px. Word frequency took 16.9 s on 50k words (now 0.15 s). The markdown emphasis regex was quadratic (4 s down to 2 ms on 20k markers). | `lib/csv.ts`, `lib/chart.ts`, `data.ts`, `images.ts`, `text.ts`, `lib/markdown.ts` | oracles csv-transpose (200k rows), csv-analyzer, statistics-calculator, pixel-art-converter, word-frequency, markdown-to-html |
| major | Text redactor blacked out 8-digit dates and amounts as phone numbers, and redacted card-like numbers that fail Luhn. | `src/lib/kit/security.ts` | oracle text-redactor |
| major | Time tools read UTC as local time: week number, ISO 8601 and time zone defaults were off by hours (11 h in Sydney). | `src/lib/kit/utilities.ts` wallNow() | oracles week-number, iso-8601-formatter, timezone-converter (TZ=Australia/Sydney) |
| major | EXIF remover dropped the Adobe APP14 segment, so colours shifted on RGB-coded and CMYK JPEGs. | `src/lib/kit/lib/exif.ts` | oracle exif-remover "adobe" |
| minor | Converters and parsers fixed: curl quotes, YAML bare list items and comments after apostrophes, CSV date sort, UTF-8 BOM, csv-to-sql mid-cell quotes, `[object Object]` in JSON to CSV, Excel rich text, JSON to TypeScript name clashes, HTML entities (full table, no RangeError), markdown (URLs, tables after paragraphs, mixed lists), mock data cities. | `developer.ts`, `data.ts`, `lib/yaml.ts`, `lib/markdown.ts`, `lib/csv.ts` | oracles per tool |
| minor | Calculators fixed: HMAC verifier now accepts Stripe headers and compares hex without case. Date difference weekdays, working-days holidays, payback "Infinity years", "—%" on ÷0, "2th root", modulo float noise, X counter emoji and links, hashtag counter emails and URL fragments. | `security.ts`, `utilities.ts`, `business.ts`, `social.ts` | oracles per tool |
| minor | Images and files fixed: BMP and redacted GIF/AVIF transparency turned black. DPI wasn't written to EXIF. Base64 with charset failed. Compress-to-KB silently missed the target. Passport photo had no DPI. AAC was detected as MP3. Split UTF-8 at the 1 MiB sample edge was flagged as not UTF-8. Name and type mismatches weren't shown. EAN and UPC quiet zones were too narrow. | `images.ts`, `lib/img.ts`, `lib/exif.ts`, `files.ts`, `lib/barcode.ts`, `ImageRedact.tsx` | oracles per tool |
| minor | Media fixed: remove-silence duplicated audio. Video tools named Safari's MP4 output `.webm`. Video to GIF had timing drift and ran past the end. Frequency sweep with equal start and end frequencies produced silence. Text to speech ignored the chosen voice. | `src/lib/kit/media.ts` | oracles remove-silence, video-to-gif; code review for the Safari-only cases |
| minor | Custom screens: CSV studio cells couldn't be edited from the keyboard (now Enter or F2). Image redact boxes could only be drawn with a mouse (now a button and arrow keys). Webcam photo countdown leaked; the PDF slideshow didn't handle zero pages or focus; folder inspector mishandled several dropped roots. | `CsvStudio.tsx`, `ImageRedact.tsx`, `WebcamPhoto.tsx`, `PdfSlideshow.tsx`, `FolderInspector.tsx` | kit-custom suite |
| major | EXIF remover re-encoded WebP photos lossily at quality 0.95 (a 2.5 KB WebP became 6.5 KB), despite promising "without recompressing". It now removes the EXIF and XMP chunks and leaves the picture bytes alone. | `src/lib/kit/lib/exif.ts` stripWebp, `src/lib/kit/security.ts:140` | oracle exif-remover "WebP: EXIF and XMP chunks dropped, picture bytes kept" (failed before: 6496 bytes vs 2514) |
| major | QR scanner could not read shop barcodes (EAN-13, UPC-A, EAN-8) in Firefox, Safari or Chrome on Windows and Linux. It now has a built-in reader after jsQR, with sub-pixel edges, a local threshold, rows and columns, either way up, and the check digit required. | `src/lib/kit/lib/ean.ts`, `src/components/kit/custom/QrScanner.tsx` | `npm run test:ean` (synthetic photos; 300-code stress run: 0 wrong reads, 0 false positives on noise); kit-custom "qr-scanner: read an EAN-13 and a UPC-A photo of the site's own barcodes" |
| major | World clock showed every zone a minute off for 30 seconds of each minute: Tokyo as UTC+08:59, Kolkata as UTC+05:29, New York as UTC−05:01, London as UTC−00:01. The wall time, formatted without seconds, was compared with the exact moment. | `src/components/kit/custom/Timers.tsx` offsetMin | kit-custom "world-clock: add Tokyo, plan +3 h" (clock pinned at :45; failed before with "UTC+08:59") |
| minor | Kit PDF tools gave a raw error on a PDF with no pages. They now say "This PDF has no pages." | `src/lib/kit/pdf.ts` load() | kit-direct edge inputs |

#### Site-wide

| Severity | Fix | Where | Evidence |
|---|---|---|---|
| minor | Tests behind features merged in `combined`: `test:content` read the questions' answers with innerText, which leaves out a closed `<details>`, so it found 828 missing answers once the questions became tap-to-open (the answers are on the page, as search engines read accordions). `test:ocr` expected no note for a clear reading, but the result now says how many pages and words were read. The protect-pdf tool test asked WebKit for a clipboard permission it doesn't have, which also broke the next page. The converters e2e took the sample's result while it was still showing (1 run in 4). (Test fixes, not site bugs.) | `tests/tool-content.mjs`, `tests/ocr.mjs`, `tests/e2e/tools/protect-pdf.mjs`, `tests/e2e/converters.mjs` | each suite passes (converters 6/6 runs) |
| minor | Test suites: positions read during the site's smooth scrolling put drags and clicks off target. WebKit crop-pdf drags missed the page, so Crop stayed disabled, and Firefox sheet-editor clicks landed a row low. The helpers now scroll at once. One e2e phone test opened the header Menu, which phones no longer show, instead of the tab bar's More. (Test fixes, not site bugs.) | `tests/e2e/tools/lib.mjs` drag, `tests/e2e/sheet-editor.mjs`, `slides-editor.mjs`, `phone-editor.mjs`, `tests/e2e.mjs` | `tools/run.mjs webkit` crop-pdf 4/4 (was 2-3/4); e2e `sheet-editor` Firefox 3/3 |
| minor | On phones, the tab bar's chosen tab cut its name off in many languages: Polish "Strona główna", Russian and Bulgarian "Инструменты", Spanish "Herramientas", Portuguese, Malay and Arabic Home. The other tabs now give way, down to 44 px each, so the name fits whole even at 320 px. | `src/app/app.css` (the tab bar, phones) | phone "every language's lit tab label fits at 320 px" (Chromium, WebKit) |
| minor | 32 kit pages had search descriptions of 161–223 characters, cut off in results: the tool's line plus "Runs in your browser; nothing is uploaded." Their lines grew in the options audit (`/en/image-resizer` 208, `/en/ai-background-remover` 222). The promise now goes when it doesn't fit, and a line still over 160 is cut at a word. | `src/app/[lang]/[slug]/page.tsx` kitSnippet | site "SEO": `/en/image-resizer` within 160; every kit description is at most 159 characters |
| major | Server build: an address with no page (`/en/no-such-tool`, `/de/nope`) answered 200 the first time anyone asked for it, a soft 404 that search engines may index. Partial Prefetching streams the route's fallback shell before the page can call `notFound()`, and the status is sent with the first chunk. Only the cached repeat got a 404. Kit pages also rendered under every language on the server (`/de/json-formatter`), though they live under /en only, as in the static build. A path deeper than a tool page (`/de/pdf-zusammenfuegen/x/y`) showed Next's bare English 404. The proxy now sends any address with no page, deep ones included, to a prerendered `/{lang}/404`, which answers 404 at once with the localized page, in the right language and direction, marked noindex. |  `src/proxy.server.ts`, `src/lib/pages.ts` (pageOf and hasPage, shared with `src/app/[lang]/[slug]/page.tsx`), `src/app/[lang]/404/page.server.tsx` | `test:server-routes` "an address with no page answers 404 the first time"; site-server "404 pages per language" |
| major | Homepage search matched the whole query as one phrase: "pdf merge", "combine pdf", "shrink pdf" and "reduce pdf size" found nothing. In the kit, "shrink image" and "mp3 cut" found nothing. Both searches now match every word in any order, with English synonyms, plurals and filler words handled. | `src/lib/kit/search.ts`, `src/components/ToolGrid.tsx:44`, `src/components/kit/KitSearch.tsx` | `node tests/qa/kit-search.mjs` |
| minor | Scroll-driven reveals faded text by scroll position, so a heading resting just above the fold (for example `#how-title` on /ar at 1440 × 900) stayed half-transparent and blurred, below WCAG contrast, until the page was scrolled. Reveals now slide without fading. | `src/app/globals.css` (.reveal) | site "axe WCAG 2.1 AA", now run with motion on |
| major | Offline, Add watermark, Add page numbers and Header and footer failed after one visit with "Failed to load chunk" (a regression from the merged live preview). Turbopack defined the loader for `edit.ts` once per `import()` site under one module id, each with its own chunks; an offline reload could pick a chunk the warm-up never fetched. The preview now loads `edit.ts` through `run.ts`, the run and the warm-up share one `import()` of `run.ts`, and `run.ts` imports each engine through one `import()`. | `src/components/workspace/Workspace.tsx`, `StampPreview.tsx`, `src/lib/pdf/run.ts`, `src/lib/offline.ts` | e2e `offline` "watermark opens an owner-password file offline" (Chromium, WebKit) |
| minor | Offline, a page never opened before served the home page's HTML under the tool's address, so React built it as the tool's page and threw hydration error #418. It now redirects to the home page in that language. | `public/sw.js:258` | e2e `offline` "an unvisited page offline falls back to its language's home"; site "offline" |
| minor | Server build, offline: a page never opened was a network error, because without the static build's precache manifest the service worker never kept the visitor's home page. It now takes the language from the page's URL and keeps that home page. | `public/sw.js` clientLocale | site-server "offline" |
| test | `listen` failed in Firefox ("never got to [data-passage='0'][aria-current] mark"): the test finished the stand-in voice's utterance every 150 ms without waiting for the next one, and Firefox starts the next one later, so a passage ended before its first word was marked. The page marks words correctly in Firefox. The test now waits for each next utterance to start. | `tests/e2e/listen.mjs` (until) | `node tests/e2e/listen.mjs chromium firefox webkit` 27/27 |
| test | `appshell` failed once under load ("mac: navigation is undefined"): it read the first App navigation it found, which can be the tab bar the page is built with before app.css hides it. It now waits for the side navigation itself. | `tests/e2e/appshell.mjs` | `node tests/e2e/appshell.mjs chromium webkit firefox` 36/36 |
| test | The tools test in WebKit failed Summarize PDF: WebKit doesn't route a request that went through the service worker, so the test's AI stand-in never received the request and the static server answered 404. The app was fine: real visitors reach the real /api/ai. The server-AI specs (Summarize, Translate, Chat with PDF) now run in a context without the worker, in WebKit only. | `tests/e2e/tools/run.mjs` | `node tests/e2e/tools/run.mjs --browser webkit` |
| major | The main PDF Viewer (`/pdf-viewer`, merged from main) was hidden in every language by the kit's older, simpler PDF Viewer at the same slug: the page looks the kit up first. /en/pdf-viewer showed the kit tool, and /ar/pdf-viewer, /es/visor-pdf and the rest showed an English kit page with the English canonical, no hreflang alternates, the home social card, a 103-character description, and sitemap entries that weren't canonical (127 test:seo problems). The kit's duplicate is removed, and a test now fails if any kit tool takes a tool's slug. | `src/lib/kit/pdf.ts:66`, `src/app/[lang]/[slug]/page.tsx:67,120` | `test:content` "no kit tool has a tool's slug"; `test:seo`, `test:content` |
| major | Desk redesign: the home page's desk offered only the main tools, so a CSV, JSON, song, video or ZIP dropped there got "No tool takes all of these files" although the kit has tools for each (Drop anything used to offer them). The desk now lists the kit's tools for that kind of file after the main ones and hands the file over. The later Studio redesign rewrote the desk without this; it was re-applied there, as cards with each kit tool's icon, colour and description. | `src/components/HeroDrop.tsx`, `src/app/[lang]/page.tsx` | kit-custom "drop anything: a CSV dropped on the home desk…" |
| minor | Desk redesign: favourites and recently opened kit tools were shown only by the home page's old kit section, which the redesign removed, so a star saved to a list no page showed. Family pages show them now. | `src/components/kit/KitSearch.tsx` | kit-custom "favourites and recents survive a reload" |
| major | Desk redesign: a tool page's sidebar lists every tool in its group (over 80 on developer pages) between the page's skip link and the tool, so a keyboard user tabbed through all of them. Each sidebar now starts with a link past it (WCAG 2.4.1). | `src/components/tools/ToolPageView.tsx`, `src/components/kit/KitPages.tsx`, `src/app/tools.css` | site "keyboard only": 6 tabs to the tool |
| minor | Desk redesign: the header's search button was named "Search tools and actions" while showing "Search tools", which in Arabic and most languages isn't contained in the name (WCAG 2.5.3). It is named by its visible words now. | `src/components/Header.tsx:173` | site axe "label-content-name-mismatch" |
| minor | Studio redesign: the left rail's search button had the same mismatch: named "Search tools and actions" while it shows "Search tools" and a key hint, which in most languages isn't in the name (WCAG 2.5.3). Named by its visible words now; the key hint is hidden from the name and given as `aria-keyshortcuts`. | `src/components/Sidebar.tsx:59` | site axe "label-content-name-mismatch" on 19 pages (both themes, both browsers) before the fix |
| cosmetic | CSV Studio said "1 rows × 2 columns" for a one-row file. | `src/components/kit/custom/CsvStudio.tsx:128` | seen after dropping a CSV on the home desk |
| minor | Studio redesign, offline: the hand-drawn notes' font (Caveat) wasn't precached, since it isn't preloaded and so no page's HTML names it. An unvisited page opened offline fell back to a home page that drew it and threw "Load failed" (WebKit). The site's own fonts are now in the offline shell (190 KB). | `scripts/static-extras.mjs` (shell) | e2e offline "an unvisited page offline falls back to its language's home", WebKit |
| test | After the redesign, five checks tested the old page rather than the product: the tools e2e drag started under the sticky tool bar at 1440 px (Crop, Redact: 12 cases); the search-result h1 test didn't allow the heading's aria-hidden underline drawing; the content-overlap test counted the side rail and the icons' hidden word sprite as page text (211 pairs "over 50%"); the app shell test clicked the header search that the rail hides; the QA site check expected light as the default theme (dark is, `src/lib/theme.ts`) and kit-custom looked for the old directory links. | `tests/e2e/tools/lib.mjs`, `tests/seo.mjs`, `tests/tool-content.mjs`, `tests/e2e/appshell.mjs`, `tests/qa/site.mjs`, `tests/qa/kit-custom.mjs` | each passes on the redesigned build, Chromium and WebKit |
| major | Desk redesign, phone app: the hero got a stacking context (z-index 1 on a grid item) and the Open button's "What do you want to do with it?" sheet was inside it, so the home board, the directory search and its jump bar drew over the sheet, covering Compress, Merge and Split. The sheet renders at the page's root now. | `src/components/OpenFab.tsx`, `src/app/globals.css` | e2e `appshell` "phone: Open asks what to do with the file" |
| minor | Desk redesign: its entrance animation ran in the installed app, which opens already there. | `src/app/tools.css` | e2e `appshell` "the app's first frame" |
| minor | Desk redesign: with the near-black brand colour, a selected option card's tint is grey, and muted text on it fell to 3.9–4.3:1 (Compress's options, both themes). The muted grey is a step darker in light, lighter in dark: 4.5:1 or more on 8 and 12 % tints. | `src/app/globals.css` (--muted) | e2e `a11y` 10/10 |
| test | `compare` looked up the OCR PDF link anywhere on the page; the redesign's sidebar lists it too. It reads the link in the "no text" message. | `tests/e2e/compare.mjs` | e2e `compare` 6/6 |
| test | `rotate`, `pageboard` and `intake` found page cards as `main ul li`; the redesign's sidebar is a list inside `main` too, so they clicked or dropped on tool links. They take the list items with a thumbnail. | `tests/e2e/rotate.mjs`, `pageboard.mjs`, `intake.mjs` | rotate 6/6, pageboard 9/9, intake 6/6 |
| minor | Offline in Safari (WebKit), every link prefetch on a page (`/en?_rsc=…`, `/en/workflows?_rsc=…`) threw an uncaught page error, "Response served by service worker is an error": the service worker answered a prefetch it had no copy of with `Response.error()`. It answers with a plain 503 now, which the app falls back from. Server build; the static build's prefetches don't go through that branch. | `public/sw.js` (fetch handler, offline fallback) | site-server "offline" in WebKit: no page errors (3 runs) |
| test | kit-custom after the merge: the countdown timer opens counting to a date, so the 1-minute check picks the Timer tab first; Encrypt and Decrypt Text have password fields, "Password again" and Encrypt/Decrypt buttons; Encrypt File's button is "Process file" and text boxes can open a file (a second file input). | `tests/qa/kit-custom.mjs` | kit-custom 8/8 on those checks in both browsers |
| test | pdf-deep's chaining check looked for "Compress PDF" anywhere in `main`, found the sidebar's link first and opened Compress with no file. It looks in the tool's own column now. Also the axe helper waits for the install banner's fade, which can start after its first look, so contrast isn't measured mid-fade. | `tests/qa/pdf-deep.mjs`, `tests/qa/site.mjs` | pdf-deep "chaining" in both browsers; site axe (dark) |
| major | The sitemap left out all the kit pages (597 then) and the contact page. | `src/lib/seo.ts`, `src/app/sitemap.xml/*` | site "sitemap and robots", `test:seo` |
| minor | The logo and language button had unclear accessible names. The English kit section on non-English homepages had no `lang="en"`. Kit result textarea and table had no label. The search box had low contrast. | `Header.tsx`, `Footer.tsx`, `KitWorkspace.tsx`, `KitSearch.tsx`, `src/app/[lang]/page.tsx` | site axe and keyboard checks |
| minor | Kit pages had no OG image or Twitter card. Family pages had 40–50 character descriptions. The contact page had no description. | `src/app/[lang]/[slug]/page.tsx`, `contact/page.tsx` | site "SEO: titles, descriptions, canonicals, hreflang", `test:seo` |

### Open, ranked

Nothing open is a blocker or major. These are what's left, with why each stays open.

| # | Severity | Issue | Repro | Expected | Actual | Where |
|---|---|---|---|---|---|---|
| 1 | minor | Code 128, Data Matrix and other non-shop barcodes need `BarcodeDetector` | Scan a Code 128 label in Firefox or Safari | Read | The screen says this browser reads QR and shop barcodes only, and names the browsers that read the rest | `src/components/kit/custom/QrScanner.tsx:128` |
| 2 | cosmetic | Two translated search titles are over 70 characters on their own: Tamil Exam kit (77) and Telugu PDF Attachments (77) | Open `/ta` Exam kit or `/te` Attachments and read the `<title>` | Under 70 | Search results cut the end off (the pages already drop " · Nopload") | `src/lib/i18n/dict/ta.ts`, `te.ts` (`tool.examKit.title`, `tool.attachments.title`); needs a native speaker |
| 3 | cosmetic | In the static build, the 625 kit pages are English, under /en only (their names and descriptions on the home index and in search are translated; the server build serves each language) | From `/de` on the static site, open a kit tool | German | The English page at `/en/…`, its links marked `lang="en"` | `src/components/kit/KitPages.tsx` kitLang |

**Untestable here, and why**

- **Server AI** (summarize, chat and translate with a provider answering; the studio voice). Needs provider keys. The static build without it was tested: the tools say they can't run here. The request and response shapes are covered by `test:ai-cloud` against a stub.
- **Summary in another language** needs the browser's Translator API, which headless Chromium lacks. The tool says so (`res.summaryNoLang`).
- **WebKit camera, microphone and video recording**: Playwright's WebKit on Linux has no fake media devices and no video MediaRecorder. Chromium covers these screens.
- **Real permission prompts** (refused microphone during screen recording): fixed from the code; a test needs a real prompt.
- **WebM with Vorbis sound in WebKit**: Playwright's Linux WebKit (GStreamer) never finishes decoding Vorbis, so kit-ui gives WebKit the MP4 clip. Safari on a Mac decodes it; Chromium covers WebM.
- **The image AI in kit-direct**: its module worker isn't emitted by the esbuild bundle that harness uses, so those two tools are "skip" there; kit-ui runs them on the real site.
- **Read aloud's sound**: headless browsers have no voices; reading order and controls are tested.

## 4. Improvements by feature

Ranked within each feature, most useful first.

**Main PDF tools**
- Warn before a job that will likely run out of memory, for example a 1 GB scan or 2,000 pages on a phone. Give an estimate and offer page ranges. The engines already cap their own work (16 MP Word pictures, the 40 MP redaction cap); exposing these as a pre-flight check would also close gap 7.
- Redact: on pages that go to the raster path (huge images, PDFium failures), say so in the report. The user then knows the page is now a picture and can run OCR on it.
- OCR: show the language pack download size next to each ticked language, and offer to keep the packs offline.
- Office to PDF, High fidelity: the 79 MB download takes minutes on slow links. Show the remaining time, and cache it in the service worker so the next use is instant (it already asks once).
- Compare: add an "only changed pages" export, to match iLovePDF's compare.
- Recipes: ship 3–5 ready-made recipes, such as "Scan to searchable PDF/A", "Job application bundle" and "Email-ready (under 5 MB)". They would show off chaining, and PDF24 has a similar feature.

**Kit (625 tools)**
- Static build: give kit pages their language too (`/de/<kit-slug>`), as the server build does; the strings are already translated (open #3). Each tool has short strings, so they could go through the existing dictionary pipeline.
- Show each tool's known-answer example (the oracle inputs in `tests/qa/kit-oracles.mjs`) as a "Try an example" button. Users get a working demo, and the tests stay tied to the UI.
- Image tools: keep the original format and metadata choice visible ("Keep EXIF", "Keep ICC") on every converter, not only EXIF remover.
- PNG "Squeeze" level 6 takes about 30 s on a 1080p picture for under 1% more saving than level 2 (5 s), with no progress shown. Show progress or a time estimate, or label level 6 "slow, tiny gain".
- Media tools: Safari and Firefox lack some MediaRecorder formats. State the output format before the run, not only in the file name.
- Spreadsheet: Cut then Paste should move a cell the way Excel does, with formulas that point at it following it; today it copies and clears. Sort with one cell chosen should sort the block around it (Excel's current region), not every used row of the sheet.
- Slides: a pptx's triangles, stars and arrows come back as rectangles, because the Office preview draws only rectangles and ellipses; carry the preset shape name through.
- Developer tools: add "copy as cURL / fetch / Python" to the HTTP client, and offer a matching "Paste cURL" input.

**Drop anything, favourites, search**
- QR scanner: Code 128 and Data Matrix still need `BarcodeDetector`. Shop barcodes and QR codes now work everywhere.
- Search: synonyms now work in English only. Add synonym lists per UI language and tolerate typos ("compres", "mearge").
- Favourites: let people reorder them and export/import them, since they live only in this browser's storage.
- Drop anything: when a file type has one obvious tool (for example .heic), offer it as the first, highlighted choice.

**Site-wide**
- SEO: 96 titles and 288 descriptions are over the usual lengths (60 / 160 characters), mostly in Tamil, French, Greek and Swahili. Shorter translations of the title and description strings would display fully in search results.
- Offline: pages not yet visited fall back to the home page. Pre-cache the most used tools' pages after install, or show an "available when online" page that lists what does work offline.
- Server build: send a real 404 status for unknown slugs on the first request. Today the framework streams a 200 before `notFound()` runs (see open bugs).
- Publish a "limits and privacy" page: what runs where, the memory needed per tool type, and the checks the privacy chip performs. Competitors publish size caps; this is the honest equivalent.

## 5. Against the competition

Checked on 2026-12-03 against each competitor's own website. The family-by-family tool count against Jellykit is in [JELLYKIT-GAP.md](JELLYKIT-GAP.md).

| | AllKit | Jellykit | iLovePDF | Smallpdf | PDF24 | Stirling-PDF | TinyWow |
|---|---|---|---|---|---|---|---|
| Tools | 53 PDF + 625 kit | 546 (61 PDF) | about 33 | 30–40 | about 125 | 50–100 | 200+ |
| Where files go | Stay in the browser | Stay in the browser | Uploaded | Uploaded | Uploaded (Creator app is local) | Your own server or their cloud | Uploaded |
| Free limits | None besides the device | None stated | Caps on file size and file count | Daily task limit | None (ads) | Credits for automation | Ads and CAPTCHAs |
| UI languages | 32, with RTL | English | 26 | 24 | 43 | 40+ | Unverified |
| Offline / install | PWA with file handlers and share target | Works offline once loaded | Paid desktop app | Apps | Windows app | Desktop app, Docker | No |
| OCR, PAdES, PDF/A, PDF/UA | All four | None | OCR (advanced is paid), PDF/A, e-sign | OCR, e-sign | OCR, signing, PDF/A, PDF/UA check | All | OCR |

### What this QA pass fixed that matters against competitors

- **QR scanning in every browser.** Before, it only worked where `BarcodeDetector` exists. It now works in Firefox, Safari, and Chrome on Windows and Linux.
- **Invoices in any script.** Indian, Chinese, Arabic and Cyrillic names used to print as "??". Business documents are a draw for Jellykit-style users.
- **Rotated PDFs.** Stamps and page halves now land where the page is shown, and PDF to Word keeps the text on rotated pages.

### Where AllKit is ahead

- It is the only one that is both fully in the browser and deep:
  - OCR in about 100 languages;
  - PAdES signing and verification;
  - PDF/A;
  - PDF/UA tagging;
  - true redaction;
  - exact-size compression;
  - AI that runs on the device.
- **Against Jellykit**, the closest competitor:
  - about 100 more tools;
  - 32 languages instead of English only;
  - installs as an app;
  - "Drop anything" carries the dropped file into the tool you pick;
  - a privacy chip that proves nothing was sent.
- **No size or task limits and no paywall**, against iLovePDF, Smallpdf and TinyWow.

### Gaps (ranked; suggestions in section 4)

1. **No "request a signature".** iLovePDF and Smallpdf let you send a document for others to sign.
2. **No API, CLI or automation integrations.** Stirling has REST and MCP; iLovePDF has iLoveAPI and Zapier.
3. **No app-store or desktop presence.** iLovePDF, Smallpdf, PDF24 and Stirling all have native apps.
4. **Kit pages are English in the static build.** Their strings are in 32 languages now (home, search, the desk, and the server build's pages); the static site's kit pages are still `/en` only.
5. **Fewer UI languages than PDF24 (43) and Stirling (40+).**
6. **No ready-made recipe bundles.** PDF24 has packs such as a job-application bundle.
7. **Memory limits are not published.** Competitors state their size caps. AllKit depends on the device and gives no warning before a very large job.

## 6. For limits session

These findings are about which options a tool offers, its defaults or its caps. That area belongs to the limits session (branch `claude/peaceful-dijkstra-34dlu8`), so I left them alone.

| Tool | Finding | Where |
|---|---|---|
| GST Calculator (India) | The slabs are 5/12/18/28/3/0.25 %. Since GST 2.0 (22 Sep 2025) the main slabs are 5 % and 18 %, plus 40 % for luxury and sin goods. 12 % and 28 % are gone for most goods, and 40 % is missing. | `src/lib/kit/business.ts:202` |
| Commission Calculator | The description promises "flat or tiered", but there are no tier options, only one rate. | `src/lib/kit/business.ts:193` |
| Early Payment and Late Fee | The annualised discount assumes a fixed 20-day window (`365 / 20`). The discount period and the net days should be options, as in 2/10 net 30. | `src/lib/kit/business.ts:205` |
| Invoice, quote and receipt | The tax rate defaults to 18 % with a CGST + SGST split, which is India-specific, while the currency is selectable. A non-INR currency could default the split off. | `src/lib/kit/business.ts:163` |
| Exponent Calculator | Very large exponents (e = 1e9) show "Infinity"; needs a cap or an overflow message. | `src/lib/kit/utilities.ts` (exponent) |
| X character counter | Bare domains count as 23-character links only for a short list of common TLDs; twitter-text uses the full list. | `src/lib/kit/social.ts` (~48) |
| Recipe links | `npm run test:recipe` fails: "6,300 characters: no link: expected null". The limits commit 69793d3 raised the recipe link cap from 8,000 to 64,000 characters on purpose, but `tests/recipe.mjs:37-45` still expects a 6,300-character recipe to make no link. The test needs a case over the new cap (and line 61's 9,000-character "too long" case re-checked). | `src/lib/recipe.ts:15`, `tests/recipe.mjs:45` |
| Kit number fields | A number field passes whatever is typed to the tool: cleared (NaN), 0, negative or far past its maximum. Typing 1000000000 into Password Generator's Length (max 256) keeps it, and Generate then runs with it. In kit-direct, 77 such cases hang or crash the tab, across 57 tools. Past the maximum: uuid, nanoid, ulid, mock data/JSON/CSV, lorem ipsum, random number/colour/name/string/hex/Base64, dice, coin, password and passphrase "how many", palette, box-shadow, blob, wave, CSS grid, flexbox, colour mixer, compound interest, loan, EMI, SIP, factorial, grid calculator, insert blank pages, split image, blur, sketch, favicon and square-image padding, background-removal feather, waveform bars (crash), DTMF tone. Cleared, zero or negative: image compressor and compress-to-KB max width, square image size, passport and profile photo zoom, logo watermark size, photo collage cell, contact sheet thumb, GIF maker and GIF speed width, halftone cell, video speed 0, audio tempo and pitch cleared. Clamping to the field's min and max (and falling back to the default when cleared) in the shared number field would cover them all. Two that looped forever on a cleared field are fixed in this branch (Password and PIN Generator, section 3). | kit number field (`nm` in `src/lib/kit/types.ts`) and the kit custom-field code; results in `tests/qa/.results/kit-direct-chromium.json` (status `hang`) |
| Recipe links | `src/lib/recipe.ts` now makes links up to 64,000 characters (it was about 6,000, the size the reader took), so `tests/recipe.mjs` "one too long isn't made" fails: it expects no link at 6,300 characters. Either the test follows the new cap, or the cap goes back. | `src/lib/recipe.ts:15`, `tests/recipe.mjs:45` |
| Hashtag Generator and Formatter | A fixed 30-hashtag limit, which is Instagram's. Other platforms differ: X and LinkedIn suggest about 3–5, and TikTok counts characters. A per-platform limit option would fit. | `src/lib/kit/social.ts:125` |

## How to re-run

The harness needs Playwright's Chromium and WebKit, and esbuild. It finds esbuild in `node_modules`, at `QA_ESBUILD`, or fetches it once with npx. Fixtures (PDFs, images, audio, video, Office files, text) are generated in code into `tests/qa/.fixtures/` on first use; ffmpeg makes the media ones when it is installed.

```bash
npm run build:static
```

```bash
node tests/qa/run.mjs
```

`run.mjs` starts the static server on :3202 if needed, then runs each suite as its own process:

| Suite | What it covers |
|---|---|
| `tests/qa/kit-direct.mjs` | Every kit tool's `run()` in a real page: defaults, every option value and edge inputs (`--family`), plus known answers (`--oracles`, from `kit-oracles.mjs`). `--only <regex>` runs some tools. |
| `tests/qa/kit-ui.mjs` | Every kit page through the UI: load, run, result, no errors, no network egress. |
| `tests/qa/kit-custom.mjs` | The custom kit screens (QR, camera, recorder, photo editor, CSV studio, HTTP client, timers…), Drop anything, favourites and search. Uses a fake camera and microphone. |
| `tests/qa/site.mjs` | 32 languages and RTL, the language redirect, the contact page, the PWA manifest and share target, offline, the privacy chip, CSP, axe WCAG 2.1 AA, keyboard use, 375 px layouts, dark mode, performance, SEO and the sitemap. `BASE_URL=http://localhost:3300` runs it against the server build. |
| `tests/qa/phone.mjs` | The website on a phone (Pixel in Chromium, iPhone in WebKit): the tab bar, its labels in 32 languages at 320 px, the Tools and More sheets, Search, two tiles a row, and nothing hidden under the bar. |
| `tests/qa/converters.mjs` | The family converters: Detect on YAML and CSV edge cases, binary read back in every form, Markdown and HTML detection and escaping, kelvins (engines in Node), and Swap in the browser. |
| `tests/qa/editors.mjs` | The Image, Document, Slides and Spreadsheet Editors beyond their own e2e: crafted pptx and tampered drafts; CSV injection, xlsx text, Save while typing, a 5,000-row chain; speaker notes, Undo and Tab; a blur kept over what it hid through a resize; the draft's name and paper kept; a draft typed on the first visit kept through the offline warm-up; Word files from odd HTML (list paragraphs, form feeds, `<pre>`, right to left) that Word opens; toolbar marks in Markdown; Ctrl+K and the keyboard's way out. |
| `tests/qa/pdf-deep.mjs` | The main PDF tools: every option in each options panel, odd inputs (locked, truncated, not a PDF, zero pages, rotated…) and chaining. |
| `tests/qa/existing.mjs` | The repository's own node and browser suites, one after another. |
| `tests/qa/summarize.mjs` | Writes [qa/RESULTS.md](qa/RESULTS.md) from `tests/qa/.results/`. |

Useful flags: `--quick` (kit defaults and known answers only), `--browsers chromium`, and `--skip <regex>` to leave suites out.

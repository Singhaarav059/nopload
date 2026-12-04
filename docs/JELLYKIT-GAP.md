# Nopload vs Jellykit: gap analysis

Compared on 2026-12-03 against jellykit.site's sitemap (546 tools in 12 families).

## Count by family

| Family | Jellykit | Nopload | Notes |
|---|---:|---:|---|
| Images | 99 | 91 | Their extra count is mostly single-purpose duplicates (`batch-resize`, `batch-crop`, `image-flip`…): every Nopload image tool already takes many files at once. |
| PDF | 61 | 74 | 51 full PDF tools (OCR, PAdES signing, PDF/A, redaction, forms, compare, 32 languages) plus 23 PDF extras in the kit. |
| Data | 38 | 33 | All Jellykit data slugs exist here; theirs include format pairs we fold into one tool. |
| Developer | 134 | 106 | Every Jellykit developer tool has a match here, the HTTP client included. |
| Text | 68 | 73 | |
| Design | 45 | 48 | |
| Files | 17 | 15 | `zip-create`, `zip-tool` and `zip-browser` are our zip creator, extractor and viewer. |
| Utilities | 90 | 93 | |
| Business | 32 | 27 | All Jellykit business slugs are covered. |
| Social | 33 | 23 | Their per-platform image pages (`x-post-image`, `youtube-banner-image`…) are presets inside our social image resizer. |
| Security | 36 | 24 | Every Jellykit security tool has a match here; their `remove-metadata` is our EXIF remover, and `sanitize-pdf` covers PDFs. |
| Media | 41 | 41 | |
| **Total** | **546** | **648** | |

## Closed in this pass

- **Kit engine:** 597 tools in 12 families, loaded per family, all running in the browser.
- **Favourites and recents:** both features are in.
- **Drop anything:** drop any file on the home page to see every tool that can open it. The file is already loaded in the tool you pick, PDF tools included. Jellykit only routes you to the tool, without the file.
- **Custom screens:**
  - stopwatch, countdown timer, Pomodoro, metronome and world clock;
  - voice, screen and webcam recorders;
  - keyboard tester;
  - HTML, CSS and JS playgrounds;
  - CSV studio;
  - photo editor;
  - image colour picker;
  - QR scanner.
- **Media:**
  - tempo change that keeps the pitch (WSOLA) and pitch change that keeps the length;
  - fades, channel tools and spectrogram;
  - video crop (9:16, 1:1, 4:5), video converter and thumbnail sheet.
- **Images:**
  - edge detection, pencil sketch, halftone (mono or CMYK), solarise and colourise;
  - green-screen removal, pixel-art converter and macOS/Windows window frames;
  - background generator and text or emoji favicon.
- **PDF extras:**
  - Text to PDF and Markdown to PDF, set in embedded fonts, so Hindi, Japanese, Arabic and other scripts work;
  - inspector, image extractor, size analyser and font checker;
  - Bates numbering, date stamp, margins, page halves, odd/even and blank pages.

## Where Nopload is ahead

- **PDF depth:** real OCR, PAdES signatures with a checker, PDF/A, true redaction, form fields, visual compare, exact-size compression and an exam photo kit.
- **Languages:** 32 for the PDF tools.
- **Installable app:** "Open with" and share-sheet support.
- **Privacy:** a strict CSP stops the page from connecting to any other site.
- **Results flow into the next tool:** "Continue with…".

## The one network exception

- **HTTP client** (`/en/http-client`): the only page whose policy lets it connect to other sites (`https:` and local `http://localhost`/`127.0.0.1`), set in `security-exceptions.json` and applied by next.config.ts and scripts/static-extras.mjs. It sends only the request the user typed, when they press Send, without cookies, and the privacy chip counts it. Images and scripts from other sites stay blocked there too; `tests/e2e/csp.mjs` checks that no other page gained the exception.

## Also closed (second pass, 2026-12-03)

- **Webcam photo:** still photos with a timer, mirror, JPG/PNG/WebP and a ZIP of all shots.
- **Redact image:** drag boxes to black out, white out, pixelate or blur; the saved file carries no EXIF.
- **Folder inspector:** pick or drop a folder for sizes by type and subfolder, biggest files, likely duplicates and a CSV of every file.
- **PDF slideshow:** full-screen presenting with keys, click/tap, auto-advance, loop, blank screen and a clock.

## Also closed (2026-12-04)

- **QR and barcode scanning everywhere:** jsQR and a built-in EAN/UPC reader take over where the browser has no BarcodeDetector (Firefox, Safari, Chrome on Windows and Linux).
- **AI background removal:** BiRefNet or MODNet on the device finds the subject in any photo, beside the solid-colour keyer.
- **Codes:** QR codes with a logo, corner styles and a transparent background; Code 93, UPC-E and ITF-14 barcodes; a Data Matrix generator (with GS1); every code saves as SVG or PNG.

## Still open

- **Video tools re-encode in real time** with MediaRecorder: a 3-minute clip takes about 3 minutes, and the tab has to stay open.
- **Not built:** per-platform social image pages as separate URLs (they are presets inside the social image resizer).

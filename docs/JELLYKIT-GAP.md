# Nopload vs Jellykit: gap analysis

Compared on 2026-12-03 against jellykit.site's sitemap (546 tools in 12 families).

## Count by family

| Family | Jellykit | Nopload | Notes |
|---|---:|---:|---|
| Images | 99 | 90 | Their extra count is mostly single-purpose duplicates (`batch-resize`, `batch-crop`, `image-flip`…): every Nopload image tool already takes many files at once. |
| PDF | 61 | 73 | 51 full PDF tools (OCR, PAdES signing, PDF/A, redaction, forms, compare, 32 languages) plus 22 PDF extras in the kit. |
| Data | 38 | 33 | All Jellykit data slugs exist here; theirs include format pairs we fold into one tool. |
| Developer | 134 | 105 | All Jellykit developer slugs exist here except `http-client` (left out on purpose, see below). |
| Text | 68 | 73 | |
| Design | 45 | 48 | |
| Files | 17 | 14 | `zip-create`, `zip-tool` and `zip-browser` are our zip creator, extractor and viewer. |
| Utilities | 90 | 93 | |
| Business | 32 | 27 | All Jellykit business slugs are covered. |
| Social | 33 | 23 | Their per-platform image pages (`x-post-image`, `youtube-banner-image`…) are presets inside our social image resizer. |
| Security | 36 | 24 | Every Jellykit security tool has a match here; their `remove-metadata` is our EXIF remover, and `sanitize-pdf` covers PDFs. |
| Media | 41 | 40 | |
| **Total** | **546** | **643** | |

## Closed in this pass

- **Kit engine:** 592 tools in 12 families, loaded per family, all running in the browser.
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

## Left out on purpose

- **`http-client`:** the CSP (`connect-src 'self'`) is what backs the "never uploads" promise. A request tool would need that rule loosened for every page.

## Still open

- **QR scanning** uses the browser's own BarcodeDetector. Chrome and Edge have it on Android, Mac and ChromeOS, but desktop Windows/Linux and Firefox do not.
  - Fix: bundle a decoder such as `jsqr`. That needs a new dependency and an updated lockfile, so it is the owner's call.
- **Remove background** keys out a solid backdrop only. AI segmentation would need a model download, following the opt-in model approach of P2-06.
- **Video tools re-encode in real time** with MediaRecorder: a 3-minute clip takes about 3 minutes, and the tab has to stay open.
- **Not built:**
  - folder inspector (needs a directory picker);
  - image redaction (drawing boxes);
  - PDF slideshow mode;
  - per-platform social image pages as separate URLs.

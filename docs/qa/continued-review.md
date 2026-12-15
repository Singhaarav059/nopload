# Continued AllKit end-to-end review

Baseline review commit: `b16d67c`, [immutable Cloudflare preview](https://cdfaf698.nopload.pages.dev).
The browser results below are distinct from [the earlier smoke matrix](review-kit-matrix.tsv)
and [the tool workflow review](tool-workflow-review.md). A route present or an individual
result passing does not count as testing all its options.

| Area | Evidence or change |
|---|---|
| Extract Pages | The original [English CI](https://github.com/Singhaarav059/nopload/actions/runs/49485645302/job/152339700409) ran 133 cases across 53 main tools; 131 passed. Two Extract Pages tests forced clicks during entry. Use actionable page controls and confirm each selection. Four Chromium cases on the exact baseline preview then produced the expected two-page PDF, odd/even selections and two one-page ZIP entries. |
| Resize PDF | A custom page can no longer be silently rotated by the hidden orientation setting or source rotation. Preserve the previous visible crop within the newly sized paper; this changes presentation, not underlying source data. The engine suite renders the colors inside and outside the original crop and checks mixed/rotated geometry. |
| PDF Bookmarks | Automatic detection finding zero headings returns the original file with its bookmarks intact. Explicit Remove still removes navigation. |
| Folder input and ZIP export | Keep relative source folders for selected folders, folder drops, and ZIP imports; display the path when basenames collide. Export nested folders by default, or turn folders off to flatten with collision suffixes. Verified two identical basenames, regular Unicode names, and rejected non-relative metadata at the archive boundary. |
| Batch recovery | Retry only unfinished inputs with the last batch settings. Keep completed downloads. An explicitly downloaded JSON report carries relative names, file sizes and status, but no input content, raw error details or options. |
| Phone settings | Scroll the options, not the Settings handle or Run action. Settings and Run remain available with long lists in a small viewport. |
| Keyboard navigation | Keep the result for the command box’s advertised phrases stable when the search index loads. The command still accepts exact names and normal catalog search. |
| PDF browser compatibility | Chromium 143 reproduced an actual PDF error (`getOrInsertComputed is not a function`) in Remove Blank Pages. It also affected thumbnails and any tool using the same renderer. Use the [upstream PDF.js compatibility build](https://github.com/mozilla/pdf.js/wiki/Frequently-Asked-Questions) for both the browser and worker. A browser regression with the newer Map methods unavailable reads real PDF text, checks red pixels from a rendered page and encodes a JPEG thumbnail. |
| PDF thumbnail status | A failed render no longer leaves an indefinite blank preview with no explanation. Page-board tests wait for actionable controls; the separate renderer regression still checks actual pixels. |
| Privacy proof | When the worker is inactive, the home receipt no longer displays zero uploads as though it measured them. The verification link and request counters remain. |
| Missing CI scripts | Run the maintained Edit PDF browser suite for objects, text, persistence and phone gestures instead of referring to three removed browser test files. |
| Split PDF localization | Added the 28 missing core interface strings to every affected language. All 31 non-English dictionaries now pass key and placeholder validation (3,067/3,067 each). The independent Kit gate is reported below. |

## Product evidence and tradeoffs

[Squoosh’s batch-processing request](https://github.com/GoogleChromeLabs/squoosh/issues/1259) and
[output filename request](https://github.com/GoogleChromeLabs/squoosh/issues/1406) are useful demand
signals. Mirroring folders adds something beyond bulk conversion and custom names: two same-named
files from different shoots or projects stay identifiable. Keeping the paths relative avoids exposing
local directory names above the folder the user selected.

[Adobe’s Action Wizard](https://helpx.adobe.com/acrobat/desktop/edit-documents/apply-pdf-actions/action-wizard-acrobat-pro.html)
offers an action report. AllKit’s portable report is opt-in and keeps file contents and settings out;
retry works inside the same batch rather than requiring the completed files to run again.

## Additional tools and checks

- **Channels and Extract Audio from Video.** Select a numbered channel, mix every channel to mono, or keep the existing stereo tools. A six-tone fixture verified the exact tone in the saved mono WAV from both a multichannel WAV and a multichannel WebM, all six tones in the mono mix, invalid-number feedback, and the existing stereo swap.
- **Remove Silence.** The source and cleaned playback are separate. Preview and WAV export share the same hum/noise processing, analysis, cut points and normalization. Both the waveform component test and the real Chromium route verified the 3.14-second preview/export and matching peaks from a five-second synthetic recording.
- **Background Generator.** Custom dimensions are exact or rejected explicitly, tiny dotted presets cannot produce a zero-step loop, and users can set the gradient angle and dot spacing. Chromium verified the 3×5 download, color direction at 90°/270°, invalid dimensions, and too-dense dots.
- **Edit PDF session.** Restore an individual tab’s carried edits before its first page model loads. If the replay fails, reopen the original and retain the draft for retry. All four Chromium session scenarios passed on the [audio and restoration preview](https://8987acf6.nopload.pages.dev), including Hindi, Back, two isolated tabs, and discarding typed passwords during a language change.
- **Browser manifest.** Test the site’s browser-mode manifest and absent app handlers, rather than treating Chrome’s ability to manually install ordinary websites as a product defect.
- **Offline and language tests.** Click the explicit offline download and wait for bytes; keeping the original intentionally skips auto-download. The phone OCR test opens its settings before checking the language list.
- **Repeatable QA.** The main browser runner can shard tools, keeping protection/unlock fixtures together, and save a report after each case. Kit tests can recycle browser contexts to reduce memory pressure. Initial Kit interruptions in Background Generator, Add Subtitles and Compress Image to KB passed again in isolated Chromium runs; the first failures are still recorded as interrupted demonstrations, not silently turned into passes.
- The [batch and settings preview](https://c7af2a25.nopload.pages.dev) passed three Chromium scenarios: two ZIP layouts with identical basenames, retry/report while keeping the completed file, and a phone options panel checked at 360px with a 1280px desktop comparison.
- The same preview served **715 of 715 English tool routes**, with no directory-index inconsistencies. This checks routes and listing, not processing.
- [Per-tool evidence at this checkpoint](live-tool-coverage.tsv) lists all 715 routes. The ledger separates presence, default processing or intended validation, and the targeted live UI runs actually recorded. The CI main-tool matrix also saves its per-language case JSON as artifacts, including partial runs.
- In the Chromium Kit engine run, 630 of 662 entries passed their default check, including the separately rerun interruptions. Thirty entries use custom interfaces and were not run by that engine pass; two needed separate fixtures (AI image upscaling and decryption). A default check does not cover every setting.
- The [PDF compatibility preview](https://9781d7ae.nopload.pages.dev) passed 14 Chromium 143 cases across Remove Blank Pages, Clean Up Scans, PDF to JPG (including alternate formats), and Resize PDF. This exercises the deployed renderer, not just the stand-alone compatibility test.
- All 53 main tools passed 133 English Chromium cases on that preview, split across four browser runs. The [CI main-tool matrix on `682b112`](https://github.com/Singhaarav059/nopload/actions/runs/49493655117) independently passed 133/133 in English, Arabic, and Japanese (399 cases). The three separate browser suites still reported failures; their offline steps passed.
- Firefox passed all eight targeted browser cases on the hosted preview for Extract Pages, Remove Blank Pages, and Resize PDF. The runner used the same Chromium-generated file fixtures; Firefox performed every actual tool operation.
- **Workflows.** Move steps up or down, including with a keyboard, without deleting or re-entering their options. Merge remains pinned first because it joins the original inputs. The companion recipe test exercises the intentionally supported 64,000-character URL fragment cap, including multibyte text and a valid recipe exceeding the cap. Two browser specs now select the PDF intake rather than the saved-workflow JSON import. Both produced three-page PDFs on the compatibility preview. A separate Chromium component check verified reordering and restoring the new order from a recipe link.
- **Custom Kit screens.** 33 selected Chromium scenarios passed after rerunning the EAN-13/UPC-A fixture with its local build dependency configured. These scenarios include timers, media recorders, image tools, encrypted-file and encrypted-text round trips, and home-desk handoff. They are not 33 distinct custom screens.
- **Commission Calculator.** As in [Oracle’s rate tables](https://docs.oracle.com/en/cloud/saas/incentive-compensation/facmi/options-for-splitting-attainment-numbers-across-rate-tiers.html), a sale can be split across tiers or use one rate for the entire sale. AllKit shows the amount and commission for each tier, with an exportable breakdown and a flat option. Checks cover the old formula, both tier models, an exact threshold, and malformed tiers.
- **Early Payment and Late Fee.** Instead of assuming a 20-day gap, accept the actual discount deadline and invoice due date (as in [standard invoice terms](https://docs.oracle.com/en/cloud/saas/financials/26d/fairp/guidelines-for-defining-payment-terms.html)). Show early, on-time, and late totals, the fee and discount amounts, and explain simple annualization. Checks cover two day-count bases, equal dates, and dates in the wrong order.
- **Exponent Calculator.** Negative odd roots are real, negative powers of zero are not defined, and over/underflow keeps its sign and order of magnitude. The exact-text export still contains the full number, with the sign correctly excluded from its digit count.
- **Separate release gates.** A failed translation check still blocks release. It no longer prevents the independent server and static build checks from running.
- **Document Editor.** Page setup moves beside Undo and Redo, rather than hiding behind formatting overflow. The previously failing test passed once it opened the old layout's overflow; the new layout adds a separate 360px/900px access check.
- **Summarize PDF.** Keep Copy and plain-text download disabled until the summary is ready. The two previously failing Chromium checks now wait for rendered text and inspect the server-AI disclosure in the current page layout.
- **Spreadsheet Editor.** The live editor reproduced a 5,000-row chain that showed #VALUE! for an early reference even though later cells calculated correctly. Recovery now computes explicit prerequisites first instead of trying the same row order again. Regression cases cover the 5,000 rows, cross-sheet chains, a real cycle, and a circular reference in an unused branch.
- **Screenshot Editor.** Actual-size PNG, JPG, WebP and PDF export, clipboard PNG, and desktop/phone layout passed on the live screenshot route. Export now also accepts an exact custom width without distorting the aspect ratio. The Chromium export-modal check read back 233×163 from a 380×266 input and confirmed zero and excessive widths could not be saved.
- **Video Frame Extractor.** Desktop and phone Chromium runs passed on the hosted preview: three scene starts, ten real keyframes, repeat skipping, four named captures and a ZIP containing only the three selected images.
- The French offline compression tests pass on the hosted preview, both by direct navigation and by an in-app link. The test follows the vendor version registered by the deployed service worker rather than assuming its version matches the local checkout.

## Release verification pass

- The strict locale checks now pass for every supported non-English locale. Kit added 3,937 missing translations across 31 locales, removed 1,426 retired entries, and checked 1,556 metadata and 5,768 option/UI keys per locale. No English fallback or validation exemption was counted as a translation.
- The [December 15 CI baseline](https://github.com/Singhaarav059/nopload/actions/runs/49498557137) identified test failures in OCR and Summary, independently of the main tool engine. OCR has a proofing view and an explicit Download button. Summary cases must wait for that result to stop reporting itself busy, not just for a nonempty loading label.
- Against the [exact baseline preview](https://4a5d39a8.nopload.pages.dev), Chromium downloaded and extracted the expected text from scanned invoice 4471; real Summary controls showed 230, 403, and 621 characters for the three lengths with a deterministic server stand-in and exported both formats without off-origin requests. All three Chromium batch regressions passed, including folder collisions/retry and the 360px settings panel.
- Ten more assertions cover size and rotation variants: four exam-photo presets plus padded grayscale and JFIF density; Resize PDF A3, A5, Legal and custom millimeters; rotated pages; and named Split PDF ZIPs. The immutable baseline passed 22/22 selected cases across four tools in Japanese and all seven Exam Photo cases in English and Arabic. The runner identifies which phase times out and waits only for the page and application to become usable, rather than waiting for unrelated resources.
- PDF thumbnail swipes capture the pointer on the thumbnail from the start. The page-board check scrolls the correct thumbnail into view before swiping, checks selection before export, and keeps ordinary keyboard selection available. The Edit PDF corpus can now use a CFF OpenType font on either macOS or Linux; the browser jobs install Chromium for corpus printing, even when testing the application in another browser.
- The static build and SEO test now agree on the existing 18,600-file internal budget (Cloudflare Pages limit 20,000). The SEO test separately verifies that the standalone /world design preview is noindex and absent from the sitemap rather than mistaking it for a public landing page.
- The hosted all-Kit UI rerun hit HTTP 429 and browser-process interruptions after hundreds of attempts. Do not count them as passes or regressions in the tool itself. The runner now records throttling explicitly, saves evidence, and stops after three consecutively rate-limited cases rather than making requests through a failing host. The previous route/engine coverage is still separate from current live-UI results.

- Repair PDF now validates the structural repair in the reader that actually opens it. This avoids needlessly replacing protected text documents with page images. The regression checks the original permissions, page count, and selectable text in an owner-protected fixture and confirms that a required opening password is still required. The saved file stays protected.
- Two Chromium Page Board swipes on the review preview rotated and removed the expected pages. The updated component also passed an isolated real pointer-on-image test for removing and restoring a thumbnail, while keyboard selection still worked. In the actual Edit PDF route, Arabic, Shift-JIS, vertical, and Type 1 text were edited, saved, and read back.
- A separate isolated Chromium Kit engine run recorded 236 passing nondefault choices from six families. It was not an end-to-end site test: sixteen asset-dependent defaults could not be validated in the standalone fixture origin, and custom screens were outside that pass.

## Closing the browser and Kit checks

- **Sign PDF:** start opening the picked PDF alongside the lazy editor, instead
  of waiting for the editor to mount before reporting a password error. The
  [three browser suites](https://github.com/Singhaarav059/nopload/actions/runs/49577978881)
  passed the original 2,000 ms gate. WebKit showed the notice in 469 ms in that
  run, including the correct file name and Unlock PDF link; a normal second
  selection opened without leaving the old alert behind.
- **Edit PDF:** pages near the scroll viewport share one observer. A fast scroll
  defers new canvas and model work; a stale render is cancelled. That brought
  WebKit's 200-page scroll from 56.38 ms to 29.20 ms median but left it above budget.
  Removing blurred paper shadows and the scroller's rounded clipping passed
  the original 20 ms median and 50 ms p95 budgets in
  [two clean WebKit runs](https://github.com/Singhaarav059/nopload/actions/runs/49583237081).
  Both edited page 150 and verified the downloaded PDF.
- **Kit UI:** the [Kit UI workflow](https://github.com/Singhaarav059/nopload/actions/workflows/kit-ui.yml)
  shards the actual static build on localhost in Chromium and WebKit. The
  coverage gate checks the exact registry against each shard, rejects missing,
  duplicate or unexpected results, and separates default workflows from
  rendering custom workspaces. It requires the dedicated successful
  Encrypt File → Decrypt File round trip. Linux WebKit's unavailable video
  recorder is recorded specifically for Video Speed Changer, not counted as
  a completed conversion. Custom media capture requires an actual device or
  suitable fixture; the headless WebKit run does not simulate one.
- **Real input pairs:** the new checks send PDFs, DOCX, XLSX and the advertised
  media container into the controls the browser actually renders. They check
  extracted content or probe the actual downloaded format and streams.
  PDF-to-Text's earlier timeout was an unfed upload control, not an extractor
  failure. Word-to-Markdown uses Mammoth's browser bundle without allowing
  string evaluation in the site policy. WebKit MP4-to-WebM now converts the
  44.1 kHz input soundtrack to 48 kHz Opus instead of failing the mux; FFprobe
  confirmed video and audio in the three-second result. Compatible Opus packets
  were unchanged in a before/after engine check.
- **Output previews and names:** show the embedded PNG from ICNS and decode
  TGA for the gallery and lightbox; downloads keep the original native bytes.
  Dedicated browser checks verify dimensions and PNG payloads for ICNS,
  and transparency, colors and native encoding for TGA. Base64 plain text
  downloads as `file.txt`, with its content and an explicit filename unchanged.
- **Image Editor:** Pixels uses deterministic tile averages and the fallback
  Blur performs a real separable blur. On synthetic browser exports after a
  resize, both modes kept the exact rectangle, lowered contrast inside its
  corners, and left uncovered stripes unchanged. These are image effects;
  sensitive content should be covered with opaque redaction instead.
- **Gallery controls:** the targeted desktop/phone checks use the actual
  options disclosure, mobile settings sheet, keyboard drag handle and name
  controls. A real pointer click after ordinary scrolling and separate
  keyboard navigation were verified without increasing timeouts.
  In the keyboard-order check, wait for the moved neighbor, not a generic
  live-region message that can also report pickup. The
  [focused repeat](https://github.com/Singhaarav059/nopload/actions/runs/49592289875)
  passed three times on desktop and phone in both browsers (12/12), including
  final tray order and result order in the gallery.

The matrix checks each English Kit route and its default workflow or dedicated
workspace. It does not claim every option combination, every locale, or
physical camera/microphone coverage.

A separate [PDF engine run](https://github.com/Singhaarav059/nopload/actions/runs/49588432184/job/152698985115)
timed out on LibreOffice’s formatted Excel-sheet conversion. This is not part
of the WebKit scroll, Sign PDF unlock, or Kit coverage passes reported above.

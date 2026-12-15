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
| Split PDF localization | Added missing core UI strings for Arabic, Hindi and Japanese. The other required translations are not waived. The separate Kit translation gate is also incomplete. |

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
- **Remove Silence.** The source and cleaned playback are separate. Preview and WAV export share the same hum/noise processing, analysis, cut points and normalization. An isolated Chromium test played the actual waveform component and verified the 3.14-second preview/export and matching peaks from a five-second synthetic recording. The full route test is separate.
- **Background Generator.** Custom dimensions are exact or rejected explicitly, tiny dotted presets cannot produce a zero-step loop, and users can set the gradient angle and dot spacing. Chromium verified the 3×5 download, color direction at 90°/270°, invalid dimensions, and too-dense dots.
- **Edit PDF session.** Restore an individual tab’s carried edits before its first page model loads. If the replay fails, reopen the original and retain the draft for retry. The initialization and recovery passed a focused implementation test; browser end-to-end verification remains required.
- **Browser manifest.** Test the site’s browser-mode manifest and absent app handlers, rather than treating Chrome’s ability to manually install ordinary websites as a product defect.
- **Offline and language tests.** Click the explicit offline download and wait for bytes; keeping the original intentionally skips auto-download. The phone OCR test opens its settings before checking the language list.
- **Repeatable QA.** The main browser runner can shard tools, keeping protection/unlock fixtures together, and save a report after each case. Kit tests can recycle browser contexts to reduce memory pressure. Initial Kit interruptions in Background Generator, Add Subtitles and Compress Image to KB passed again in isolated Chromium runs; the first failures are still recorded as interrupted demonstrations, not silently turned into passes.
- The [batch and settings preview](https://c7af2a25.nopload.pages.dev) passed three Chromium scenarios: two ZIP layouts with identical basenames, retry/report while keeping the completed file, and a phone options panel checked at 360px with a 1280px desktop comparison.

## Open

Full desktop/mobile/browser coverage and individualized verification of the remaining tools
are not complete. Open CI failures outside these changes include session restoration, offline
compression, OCR and workflow downloads. The reported English browser coverage does not
establish coverage of those flows in other languages or browsers.

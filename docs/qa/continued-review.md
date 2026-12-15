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

## Open

Full desktop/mobile/browser coverage and individualized verification of the remaining tools
are not complete. Open CI failures outside these changes include session restoration, offline
compression, OCR and workflow downloads. The reported English browser coverage does not
establish coverage of those flows in other languages or browsers.

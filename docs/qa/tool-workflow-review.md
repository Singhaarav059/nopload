# Individual tool workflow reviews

The [Chromium smoke matrix](review-kit-matrix.tsv) is not an individual
workflow review. This log records a specific user problem, the change,
and the associated regression. Tools not listed here are not represented
as individually reviewed by this pass.

| Tool | Problem and change | Regression |
|---|---|---|
| Split PDF | Paste a filename per output, validate counts, and see the actual ZIP names next to source pages. Structurally blank dividers also work without a text layer. [Mail-merge demand example](https://github.com/Stirling-Tools/Stirling-PDF/issues/4223). | Duplicate and Unicode names, filename-to-page mapping, and a text-free packet with a blank divider. |
| Merge PDF | A landscape page could have a portrait duplex back. Fillers now copy media box, crop box, and rotation. | Duplex, separator, and combined modes with every right-angle turn. |
| PDF to JPG: embedded images | Identical compressed RGB bytes could hide different transparency. Deduplicate only after applying the mask. | Two exported PNG masks remain distinct; a true duplicate is collapsed. |
| Video Joiner | Skipping a silent clip moved the next clip’s sound earlier than its picture. Preserve silent intervals and offer explicit mute. | Sound measured before, during, and after the silent interval; silent-only and muted exports. |
| Character Counter and Social Character Counter | A flat 160-character cap missed GSM extension characters, Unicode, and multipart boundaries. Both tools use the same calculator and leave the text unchanged. [SMS reference](https://www.twilio.com/docs/glossary/what-sms-character-limit). | Single and multipart limits, two-septet characters, and UTF-16 surrogate pairs. |
| Audio Trimmer | A partial time such as `1xyz` was accepted. Validate edit points and tell the user if the end was clamped. | Complete timestamps and malformed input cases. |
| Add Audio to Video | An invalid offset became zero, or an offset past the end silently returned no added sound. Reject both and report failures to read the original soundtrack when mixing. | Shared timestamp fixtures and checks against the clip duration. |
| Compare Images | Different sizes and differences beneath a highlight threshold could be called identical. Compare at original dimensions by default, with optional scaling, and report equality separately from highlighting. | Tiny pixel differences and transparent regions outside one image’s bounds. |
| Compress Image to KB | Exact dimensions could silently shrink to fit. Keep requested dimensions, report an unmet byte limit, and respect the width cap when reaching for a minimum size. | Exact dimensions and byte limits are distinct constraints in the encoder. |
| JPG to PDF | One unreadable image could discard all the readable images, even with separate outputs. | Mixed batches keep input order and report skipped filenames without leaving grid holes. |
| Scan to PDF | One failure in a parallel filter could discard every readable page. | Process files independently; preserve readable output, report the original filename, and honor cancellation. |
| Merge CSV Files | Normalized and fuzzy matches could silently pair distinct IDs, pick duplicate rows, or break ties by file order. | Exact keys are the default; users can choose normalization or a similarity threshold, explicitly resolve duplicate keys, and download a conflict report instead of an ambiguous result. |

| Invoice Generator and Hourly Invoice | The printable invoice and the XML attachment could disagree on what the customer owed. Both XML formats and the PDF now share the rounded line totals, discounts, tax, payments, and balance. The PDF labels net prices clearly when tax-inclusive rates were entered. | Extracted real PDF text and parsed UBL for fractional-cent items, hourly EUR with tax included, and JPY; decoded the INR payment QR and checked it against the PDF and XML. |

| Loop Video | Target duration used to round up silently to whole copies. Choose a cut to the target or whole lossless repeats; mute independently and see the measured export duration. [Compare EZGIF's modes](https://ezgif.com/loop-video). | Read back the duration, frames and sound in downloaded videos, including a short single clip, a partial final repeat with sound and a lossless whole repeat. |
| Text Diff and Markdown Diff | A large rewrite stalled the page when two long inputs barely resembled each other. Bound the fine comparison and fall back to lines, then show the unmatched middle as a marked block without inventing precise counts. | A 670 KB rewrite completes without a hang; smaller comparisons retain counts, and a large one-line edit still gets accurate line counts. |

| Convert Data, JSON Lines to JSON and new JSON to JSON Lines | JSONL exports were labeled single JSON, and a one-key wrapper could disappear. Keep whole objects by default; select the nested array by path if you want its items. Read mixed JSON values back and identify a malformed line by its original line number. | Round-trip primitive and object records, preserve wrappers, handle an empty input array, resolve escaped path keys, and detect arrays written as JSON Lines. |

| Markdown to Word | Long Markdown with tables and nested lists could freeze during repeated layout recalculation. Keep checked and unchecked tasks in the Word file, and read table cells without mutating the page for every value. | The original 300 KB case now passes; the DOCX archive contains task states, tables, links and the last heading. |
| PDF Booklet and N-up | PDF pages without content streams are valid blank sheets, but the tools failed to embed them. Preserve their slots; booklets also keep a landscape left/right fold. | Opened generated PDFs to verify placement, front/back order and named paper dimensions. |
| Audio Joiner | An inactive silence slider could override the crossfade, and one short clip shortened every transition. Direct join, silence and crossfade are now distinct; only neighboring clips affect each transition. | Real WAV exports measured 12.2 s direct, 16.2 s with gaps, and 11.1 s crossfaded; an unreadable clip is identified by name. |
| Time Zone Converter | A skipped local hour could return a different hour silently. Reject skipped times and show both possibilities with their UTC offsets during repeated hours. | Verified New York, a half-hour change in Lord Howe, and the skipped date in Apia; invalid dates are rejected. |

| Markdown Preview, Markdown Table of Contents and Markdown to HTML | Repeated headings shared one link target; link markup and fenced examples could produce misleading entries. Published IDs and the contents now share the same unique targets, including repeated, accented and emoji headings. | Each contents link resolves to its corresponding heading, even after filtering the displayed levels; fenced code is excluded. |

| PDF Attachments | Extracting from multiple PDFs stopped at the first broken file. Return the readable attachments, preserve source-file prefixes, and name every skipped file and reason. | A batch containing a corrupt PDF, one useful attachment and a PDF with no attachments preserves the useful file and reports both skips. |
| Add Days to a Date, Date Difference and Working Days Calculator | Large weekday offsets could freeze, calendar dates could shift with the device time zone, and some reversed ranges returned contradictory figures. Use calendar-date math, reject invalid inputs and count long ranges without stepping through every day. | Reverse ranges, duplicate holidays, Saturdays, leap-month clamping, extreme amounts and a date skipped locally in Apia. |

| Age Calculator and Week Number | Month-end or leap-day age could borrow the wrong number of days, and week calculations depended on device-local dates. Age now uses clamped calendar anniversaries and an explicit leap-day convention; Week Number uses civil dates and handles ISO year boundaries. | Jan 31 to Mar 1, both leap-birthday conventions, year 0001, ISO week 53, and the historical skipped date in Apia. |

| Date Formatter and Relative Time | Date Formatter silently shifted or guessed local times around clock changes. It can now read input as UTC or local time, rejects skipped times and displays both repeated instants. Relative Time previously dropped the leftover seconds from its exact duration. | Verified the New York clock repeat and gap for the actual tool, explicit UTC parsing, and a 90-second comparison. |

The shared table Copy action now serializes actual tab-delimited cells instead
of replacing commas in CSV, so it preserves commas and line breaks inside cells.
The browser QA runner now clears deadline timers, snapshots crashes before
restarting, refreshes long sessions, and fails on hangs outside the default fixture.
Its `--shard` and `--case` options let reviewers rerun a small group of tools or
just the variant that failed instead of repeating the whole catalog.

## Directory changes

- Group by the task: Compress Image to KB stays with resizing/compression
  instead of conversions, and QR Scanner goes with inspection rather than
  generation. Classification uses the catalog, not a translated label.
- The directory now offers both a compact list and cards. The live result
  count, synonyms, keyboard search reset, and favorites work in either view.
  Exercised the actual directory component with Chromium at 390px and
  1280px. The complete Next app did not start in this environment, so this is
  not a deployed-page verification of these changes.

## Checks run on this pass

- TypeScript, the PDF page engine, document assembly, and image-to-PDF
  fixtures passed. The fixtures opened the named output PDFs, confirmed both
  transparency masks, and checked the surviving pages in mixed photo batches.
- Nine Chromium video cases passed, including actual audio measurements
  across the silent interval and rejected bad offsets.
- Two Chromium image cases passed: an impossible 2 KB limit still returned
  exactly 512×384 pixels with an explanation, and differently sized images
  were not reported identical.
- The SMS/timestamp/pixel unit tests and the data join suite passed.
  New labels still need translations for the full locale gate. This is not
  a live deployment.

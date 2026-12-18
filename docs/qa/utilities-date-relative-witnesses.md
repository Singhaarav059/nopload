# Utilities option witnesses: Date Formatter and Relative Time

Baseline `2aaad5a8e3c9ee1955e6a41eb4bbfafafa3f320e` (immutable preview `65fe146f.nopload.pages.dev`), [Kit UI artifact run](https://github.com/Singhaarav059/nopload/actions/runs/50039242355). Both routes were default-workflow only in the two historical phone artifacts, not named option witnesses.

| Tool | Mounted phone evidence on baseline / source-equivalent overlay |
|---|---|
| Date Formatter (`iso-8601-formatter`) | Eight baseline checks in Chromium 156 and WebKit 27.2 at 390×850: UTC-to-New-York date rollover, Kolkata +05:30, all four exposed display locale styles, exact UTC instants and offsets for a repeated New York wall time, and a normal error for the skipped wall time. Product unchanged. |
| Relative Time | Chromium baseline renders 90 minutes future as “in 2 hours” and the same magnitude past as “1 hour ago” with exact details intact. Source fix rounds magnitude then restores the sign. Chromium 156 and WebKit 27.2 passed all 14 Relative Time checks each on the attested scoped preview overlay: mirrored ±89/90/91 minute results with exact details, automatic English/French, French numeric long, English short/narrow, unchanged ±400ms zero wording, and fixed current time. Combined with the eight unchanged Date Formatter checks in each engine, these are 44 named outcomes across both tools. |

The source expression check preserves signed zero for −0.4 seconds, positive zero and exact zero, and changes only the past 90-minute tie among the adjacent minute test points. The regular version of the browser regression uses a fixed reference clock for the near-zero cases rather than typing unavailable subsecond values into a minute-only picker. Scope: synthetic inputs and 390px emulated English browser UI; not a production, all locale/zone combinations, or physical-device claim.

```sh
BASE_URL=https://<preview> node tests/qa/date-relative-options.mjs chromium webkit
```

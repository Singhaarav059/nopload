# Utilities mounted numerical edges: Scientific and Amount in Words

The exact baseline is `2aaad5a8e3c9ee1955e6a41eb4bbfafafa3f320e`, preview `65fe146f.nopload.pages.dev`, with [Kit UI coverage run 50039242355](https://github.com/Singhaarav059/nopload/actions/runs/50039242355). Both tools were default-workflow only in the exact Chromium and WebKit phone artifacts (no named focused assertions there). This supplements the [Utilities phone evidence](https://github.com/Singhaarav059/nopload/blob/3cac122cc9e7de8ff93508485de0f7340aa81d84/docs/qa/utilities-pace-tip-discount-witnesses.md).

| Tool | Verified 390×850 mounted output | What changed |
|---|---|---|
| Scientific Calculator | Degrees/radians, unary/exponent precedence, factorial, ordinary plain/scientific formatting, Engineering at 2 and 0 decimals, positive/negative subnormal, max finite, zero, actual division infinity, and carry across positive/negative exponent boundaries | Exact old WebKit rendered finite `5e-324` as `Infinitye-324` and rounded `999.999` to `1000e+0`. Corrected mode returns `4.94e-324` (2 decimals) and `1e+3`. Only engineering display changed, not expression parsing or other formatters. |
| Amount in Words | 42.25 across INR/USD/EUR/GBP; negative dollar/cents split at −1.25 and −0.25; decimal rounded to zero | Exact old WebKit rendered −1.25 as “Dollars Minus Two and Minus Twenty-Five Cents Only.” Now absolute minor units split correctly and get one sign. Existing ordinary positive wording and rounding stay in place. |

Chromium 156.0.8078.4 and Playwright WebKit 27.2 each passed the 12 named browser witnesses (24 total) on a read-only immutable-preview mirror with only the two source-equivalent edits applied in the attested Utilities module. These are real mounted synthetic outputs, not a hosted candidate build, physical device, desktop, all formulas, all precisions, arbitrary currency rounding, or financial advice.

```sh
BASE_URL=https://<preview> node tests/qa/utils-engineering-amount-options.mjs chromium webkit
```

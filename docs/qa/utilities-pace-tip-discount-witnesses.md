# Utilities phone option evidence: Pace, Tip, Discount

Exact baseline `2aaad5a8e3c9ee1955e6a41eb4bbfafafa3f320e`, immutable preview `65fe146f.nopload.pages.dev`. [Kit UI run 50039242355](https://github.com/Singhaarav059/nopload/actions/runs/50039242355), phone coverage artifacts 17109811245 (Chromium) and 17110275698 (WebKit), each list 94 Utilities routes. Within those artifacts, 87 Chromium and 89 WebKit routes have no named focused phone assertion. That describes those artifacts, not a claim of broken tools or a count updated with later tests. Week Number and Fraction Calculator already have focused phone witnesses and were excluded here.

| Default-only route in exact artifacts | Mounted phone output witnesses added |
|---|---|
| Pace Calculator | Four race presets × kilometres/miles × time/pace modes; distance-from-two in both units; custom 5 miles and mode change; explicit legacy numeric 10 and half-marathon saved settings. |
| Tip Calculator | A synthetic 101 bill at 15% among three: exact 15.15 tip, 116.15 total, 38.72 or 39 per share as rounding changes; no-symbol output proven. |
| Discount Calculator | Synthetic 200 price at 20% then 25% off, then 10% tax: 132 paid, 80 saved, 40% effective discount. One discount holds, and 100% gives exact zero. |

At 8:00/mi, the unchanged preview's 5K and 10K switches gave 5/10 miles and 40:00/1:20:00. The correction gives 3.11/6.21 displayed miles and 24:51/49:43. Half/full still give 13.11/26.22 displayed miles. Saved half/full choice values remain unchanged. A legacy saved numeric 5 or 10 remains its previous numeric amount in the selected unit; because those values didn't record whether a user chose a preset or typed a number, the new menu displays legacy numeric values as Custom rather than silently changing their distance.

Both Chromium 156.0.8078.4 and Playwright WebKit 27.2 ran the mounted 390×850 fixture. The candidate-equivalent verification mirrors exact baseline bytes with the two scoped edits in the same loaded Pace module, not a deployed candidate. This does not cover desktop, all currencies, separate race-table accessibility, every numerical input, or the browser's full option catalog.

```sh
BASE_URL=https://<preview> node tests/qa/utils-pace-tip-discount-options.mjs chromium webkit
```

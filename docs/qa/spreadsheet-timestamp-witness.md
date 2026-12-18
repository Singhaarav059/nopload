# Spreadsheet Editor: native XLSX cross-sheet and timestamp witness

Baseline: `2aaad5a8e3c9ee1955e6a41eb4bbfafafa3f320e` (immutable preview `65fe146f.nopload.pages.dev`, mirrored). This adds a focused output witness for Spreadsheet Editor to the [Data ledger](https://github.com/Singhaarav059/nopload/blob/bec14c27ef1d8121a0e8e84d9af66548e7718939/docs/qa/data-workflow-evidence.md), not blanket workbook support.

Each browser drove real Open a workbook, named worksheet tabs, the Name box and formula bar, Save as Excel and Download precision.xlsx. An independent read of the resulting native XLSX established:

- `Input Data` and `Report` kept original names and order; numeric `3,8`, string `0007`, and boolean `true` kept values and types.
- `SUM('Input Data'!A1:A2)` showed 10 before changing A2 from 7 to 8, and 11 afterward. The saved formula and cached result were unchanged/exact.
- Baseline input dates `2024-02-29T12:34:56.789Z` and `2024-02-29T23:59:59.999Z` lost their fractional seconds in every native download. The isolated correction preserved both exact timestamps across the same four contexts.
- The existing exported date-format presentation `yyyy-mm-dd` and Excel epoch conversion were unchanged by the correction. This is precision preservation, not preservation of custom source date-time formatting.

| Browser | Phone 390×850 | Desktop 1280×850 |
|---|---|---|
| Chromium 156.0.8078.4 | Baseline defect; corrected native proof passed | Baseline defect; corrected native proof passed |
| Playwright WebKit 27.2 | Baseline defect; corrected native proof passed | Baseline defect; corrected native proof passed |

The candidate-equivalent browser proof used the exact baseline assets with only the known date arithmetic expression overlaid in the workbook-import module, attested once per context. Exact original/patched TypeScript read→write proof independently confirmed dates, types, formula and unchanged format. Not a hosted candidate run. Styled ranges, hidden sheets, imported 1904 settings, other formulas/export formats and physical devices were outside this fixture.

```sh
BASE_URL=https://<preview> node tests/qa/spreadsheet-timestamp-roundtrip.mjs chromium webkit
```

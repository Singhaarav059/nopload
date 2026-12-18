# Data conversion mounted-output ledger supplement

Extends the [48-route Data phone ledger](https://github.com/Singhaarav059/nopload/blob/bec14c27ef1d8121a0e8e84d9af66548e7718939/docs/qa/data-workflow-evidence.md). Baseline `2aaad5a8e3c9ee1955e6a41eb4bbfafafa3f320e`, immutable preview `65fe146f.nopload.pages.dev`, exact [Kit UI run](https://github.com/Singhaarav059/nopload/actions/runs/50039242355). Both selected aliases had default-workflow evidence in each exact 390px CI artifact, no focused case and 77 planned witnesses for the shared adapter. The rows below are separately mounted native downloads with independent expected values, not full shared-adapter coverage.

| Tool | Native 390×850 witnesses in Chromium 156 and WebKit 27.2 | Output checks / remaining |
|---|---|---|
| CSV to JSON | Explicit semicolon; typed objects/arrays/columns; types off; duplicate array labels; duplicate object and column keys | `data.json` parsed after native Save; verifies TRUE/false, leading-zero identifiers, typed null vs literal empty, multiline quoted cells, and preservation of all 3 named columns. No other delimiters, arbitrary field values, or locale coverage inferred. |
| TSV to CSV | Semicolon, all quotes, BOM on, no header; comma, minimal quotes, BOM off, header on | `data.csv` exact bytes after native Save; verifies embedded semicolon/comma, doubled quote, newline and trailing empty cells. Alternate delimiters/trim and huge tables not covered. |

Baseline duplicate-header native exports in both engines silently discarded `First`: `[{ "Name": "Second", "Name (2)": "Third" }]`. Array shape kept all three values. The isolated fix preserves all original names, allocates the next free suffix to repeated labels, and keeps arrays and unique-input behavior. The regression expects the original first `Name`, the second `Name (3)`, and the occupied literal `Name (2)`, in source column order.

Reproduce against a build of this isolated branch:

```sh
BASE_URL=https://<preview> node tests/qa/delimited-conversion-downloads.mjs chromium webkit
```

The focused fix verification uses exact baseline bytes through a read-only local mirror with one attested source-equivalent patch in the loaded module. Browser-emulated phone results are not a hosted candidate or a physical-device claim. No production connection or release changes are needed.

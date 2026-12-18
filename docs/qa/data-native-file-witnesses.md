# Native Data file downloads: focused ledger supplement

Exact baseline: `2aaad5a8e3c9ee1955e6a41eb4bbfafafa3f320e`, immutable preview `65fe146f.nopload.pages.dev` through a read-only loopback mirror; no JS, assets or runtime settings changed. [Exact CI](https://github.com/Singhaarav059/nopload/actions/runs/50039242355) supplies default-workflow credit, not the focused witnesses below. This supplements the [48-tool Data phone ledger](https://github.com/Singhaarav059/nopload/blob/bec14c27ef1d8121a0e8e84d9af66548e7718939/docs/qa/data-workflow-evidence.md).

| Tool | Native download witness at 390×850 | Independent verification |
|---|---|---|
| Split CSV File | By named column, header on | ZIP name, member names/order and exact member bytes: sanitization-colliding groups `a/b` and `a:b` kept distinct; Unicode `Café` and blank groups retained; quoted multiline and embedded commas preserved. |
| Split CSV File | Three equal parts, header off | Exact separate CSV members, original order, 3/2/2 rows, no duplicated, omitted or added data/header lines. |
| CSV to Excel | Semicolon, chosen `Orders 2026` worksheet, bold/frozen on | Exact XLSX sheet, header, one-row freeze and bold style; visitor-supplied identifiers and numeric/quoted/multiline payloads read from downloaded XLSX. |
| CSV to Excel | Changed worksheet to `Plain`, bold/frozen off | Exact same cell values (independent ExcelJS parser); no authored/frozen view and no bold header. |

Each of the four witnesses passed Chromium 156.0.8078.4 and Playwright WebKit 27.2 (8 unique checks; no desktop or physical device credit). No verified data loss. The WebKit `tap` harness stalled scrolling back to Settings with output displayed; the final checks use the regular output gallery control, native clicks and keyboard Settings where needed. These are export correctness checks, not an assertion about handling every tap/scroll in mobile Safari. Arbitrary files, locale options, malformed CSV, and all workbook variants remain unexhausted.

```sh
BASE_URL=https://<preview> node tests/qa/data-native-file-downloads.mjs chromium webkit
```

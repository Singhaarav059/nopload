# Data workflow evidence and next tests

Baseline: `2aaad5a8e3c9ee1955e6a41eb4bbfafafa3f320e`, immutable Cloudflare Pages preview `65fe146f.nopload.pages.dev`. [Kit UI run 50039242355](https://github.com/Singhaarav059/nopload/actions/runs/50039242355) provides the full registry and four per-browser/viewport reports (Chromium/WebKit, phone/desktop). Use their `evidence`, `focusedPasses` and `plannedWitnesses` separately: planned fields are **not** passes, a screen witness does not certify an export, a default workflow is not an option matrix, and a direct-engine oracle is not a mounted UI result. Entries below are the reviewed Data tranche, not an assertion about every route in the family.

| Tool | Strongest separately reviewed evidence | Option/input witnesses | Explicit gap / next action |
|---|---|---|---|
| CSV Duplicate Finder | Real mounted result, Chromium + WebKit 390×850, 4/4 each | all columns or named tag × unique or duplicate rows; quoted semicolon; exact rows/count | other delimiters and large tables |
| CSV Missing Values | Real mounted result, Chromium + WebKit 390×850, 4/4 each | report/drop/fill/mean; exact report percentages and rows; text fallback when numeric mean does not exist | nonrectangular inputs and saved bytes |
| Frequency Table | Real mounted result, Chromium + WebKit 390×850, 5/5 each | three split modes, all sort modes, default case/punctuation handling, top limits and exact denominator | chart rendering, disabling both normalizers |
| Percentile Calculator | Real mounted result, Chromium + WebKit 390×850, 5/5 each | P0/25/90/100, tied and non-tied rank, exact interpolation | other distributions and decimals |
| Correlation and Regression | Focused CI mounted output, browser/viewport credited per artifact | named/numbered columns, malformed observation handling and constant-column rejection | more parsing/interactions; independent large-data numerical checks |
| Merge CSV Files | Exact baseline has a direct functional oracle on two small CSVs, not a focused mounted options witness in the option suite | baseline engine oracle checks presence of two names | High priority: upload and saved-byte verification for stack/browser joins, review/first/all, joins by key name/number, invalid key bounds |
| Excel to CSV | Direct functional oracle in exact baseline; earlier focused engine regressions for BOM and worksheet selection | ordinary workbook output; prior sheet selection and BOM cases | mounted workbooks with multiple or empty sheets, date and per-sheet export modes |
| Split CSV File | Native phone WebKit mounted file result checked earlier; current exact option coverage to corroborate in artifacts | 3 synthetic rows, rows-per-file 1, three separately named outputs | equal-count/column modes, exact downloaded archive or file bytes on both engines |
| Spreadsheet Editor / CSV Studio | No focused output verified in this ledger; consult CI artifacts rather than inferring from route reachability | none credited here | repeat a native import/edit/export round trip and verify edited sheet/cell bytes |

The first four results have a [standalone test](https://github.com/Singhaarav059/nopload/blob/0b96b756d52bd70cdc74e8e30d212c347576a641/tests/qa/data-option-oracles.mjs), exercised on exact preview bytes through an isolated HTTP mirror. Evidence is confined to benign English fixtures and browser emulation. No production traffic, deployments or release ref changes are implied.

## Complete Data phone registry (48 tools)

Read directly from exact CI `kit-coverage-chromium-phone` and `kit-coverage-webkit-phone`, run 50039242355. `Focused` shows mounted named passing cases and keys, not all values. `Plan` is only the count of intended witnesses. If a row has no focused cases, its options remain to be covered by independent named outputs. Studio rows with screen-only evidence have no default result credit.

| Tool | Chromium | WebKit | Plan | Focused Chromium | Focused WebKit |
|---|---|---|---:|---|---|
| `spreadsheet-editor` | screen only | screen only | 0 | 0 (—) | 0 (—) |
| `csv-studio` | screen only | screen only | 0 | 0 (—) | 0 (—) |
| `json-studio` | default workflow | default workflow | 9 | 1 (view) | 1 (view) |
| `data-converter` | default workflow | default workflow | 77 | 0 (—) | 0 (—) |
| `json-formatter` | default workflow | default workflow | 8 | 2 (ind, sort, ascii) | 2 (ind, sort, ascii) |
| `json-validator` | default workflow | default workflow | 2 | 0 (—) | 0 (—) |
| `json-viewer` | default workflow | default workflow | 0 | 0 (—) | 0 (—) |
| `json-schema` | default workflow | default workflow | 12 | 0 (—) | 0 (—) |
| `json-diff` | default workflow | default workflow | 10 | 0 (—) | 0 (—) |
| `csv-analyzer` | default workflow | default workflow | 8 | 0 (—) | 0 (—) |
| `csv-cleaner` | default workflow | default workflow | 16 | 0 (—) | 0 (—) |
| `csv-chart` | default workflow | default workflow | 19 | 0 (—) | 0 (—) |
| `csv-duplicates` | default workflow | default workflow | 9 | 0 (—) | 0 (—) |
| `csv-missing` | default workflow | default workflow | 11 | 0 (—) | 0 (—) |
| `data-quality-report` | default workflow | default workflow | 29 | 0 (—) | 0 (—) |
| `csv-split-column` | default workflow | default workflow | 11 | 0 (—) | 0 (—) |
| `csv-merge-columns` | default workflow | default workflow | 11 | 0 (—) | 0 (—) |
| `csv-sort-filter` | default workflow | default workflow | 18 | 2 (sort, desc, fcol, op, fval) | 2 (sort, desc, fcol, op, fval) |
| `csv-validator` | default workflow | default workflow | 6 | 0 (—) | 0 (—) |
| `csv-formatter` | default workflow | default workflow | 9 | 0 (—) | 0 (—) |
| `csv-transpose` | default workflow | default workflow | 6 | 0 (—) | 0 (—) |
| `csv-column-extractor` | default workflow | default workflow | 7 | 2 (delim, cols) | 2 (delim, cols) |
| `csv-merge-files` | default workflow | default workflow | 23 | 0 (—) | 0 (—) |
| `csv-split-file` | default workflow | default workflow | 8 | 0 (—) | 0 (—) |
| `statistics-calculator` | default workflow | default workflow | 4 | 0 (—) | 0 (—) |
| `standard-deviation` | default workflow | default workflow | 0 | 0 (—) | 0 (—) |
| `percentile-calculator` | default workflow | default workflow | 2 | 0 (—) | 0 (—) |
| `correlation-calculator` | default workflow | default workflow | 11 | 4 (x, y, header, delim) | 4 (x, y, header, delim) |
| `frequency-table` | default workflow | default workflow | 14 | 0 (—) | 0 (—) |
| `csv-to-json` | default workflow | default workflow | 77 | 0 (—) | 0 (—) |
| `json-to-csv` | default workflow | default workflow | 77 | 0 (—) | 0 (—) |
| `tsv-to-csv` | default workflow | default workflow | 77 | 0 (—) | 0 (—) |
| `csv-to-tsv` | default workflow | default workflow | 77 | 2 (trim, flat) | 2 (trim, flat) |
| `csv-delimiter-converter` | default workflow | default workflow | 77 | 0 (—) | 0 (—) |
| `excel-to-csv` | default workflow | default workflow | 77 | 0 (—) | 0 (—) |
| `csv-to-excel` | default workflow | default workflow | 77 | 0 (—) | 0 (—) |
| `yaml-json` | default workflow | default workflow | 77 | 0 (—) | 0 (—) |
| `json-to-yaml` | default workflow | default workflow | 77 | 0 (—) | 0 (—) |
| `xml-to-json` | default workflow | default workflow | 77 | 0 (—) | 0 (—) |
| `json-to-xml` | default workflow | default workflow | 77 | 0 (—) | 0 (—) |
| `csv-to-sql` | default workflow | default workflow | 77 | 0 (—) | 0 (—) |
| `json-to-sql` | default workflow | default workflow | 77 | 0 (—) | 0 (—) |
| `json-to-toml` | default workflow | default workflow | 77 | 0 (—) | 0 (—) |
| `csv-to-markdown-table` | default workflow | default workflow | 77 | 0 (—) | 0 (—) |
| `csv-to-html-table` | default workflow | default workflow | 77 | 0 (—) | 0 (—) |
| `html-table-to-csv` | default workflow | default workflow | 77 | 0 (—) | 0 (—) |
| `json-to-ndjson` | default workflow | default workflow | 77 | 0 (—) | 0 (—) |
| `ndjson-to-json` | default workflow | default workflow | 77 | 0 (—) | 0 (—) |

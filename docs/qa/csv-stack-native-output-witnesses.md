# Merge CSV Files: duplicate headings in stack mode

On the exact `736e1c7` deployed preview, Stack the rows → By header name collapsed duplicate `metric` columns. The dropped values (11, 12 and 21) also made two otherwise different rows appear identical to the optional deduper. The resulting native `merged.csv` dropped one row as well as the whole second metric.

The isolated correction aligns header name and occurrence (first with first, second with second), retaining the spelling and position of existing headings. A missing second occurrence yields a blank, not a shifted value. Position mode is unchanged. The browser fixture loads three files, including a reordered header and a missing second occurrence; it verifies literal native output bytes, row count, custom semicolon output, source filenames, and deduplication against the full data. The control case uses position mode with commas and their default order.

Exact-source pre/post witnesses passed for both modes. Phone-width WebKit (390×850) baseline and a source-equivalent run on the immutable preview verified the corrected native by-name output. The latter replaced only the attested stack expression in the served `3h9s_k078nekn.js`; it is not a patched hosted deployment. Chromium, other locales, physical devices, large files and joins are not claimed.

```sh
BASE_URL=https://<preview> node tests/qa/csv-stack-native-exports.mjs webkit
```

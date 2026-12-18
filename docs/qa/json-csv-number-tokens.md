# JSON to CSV: exact numeric text

On hosted preview `f3b25156`, the JSON to CSV alias turned both `900719925474099312345` and `900719925474099312346` into `900719925474099300000` and erased signed zero. All three native controls reproduced this (one column per element, join the list, JSON in one cell).

CSV writes text, so this route now sends the original numeric tokens rather than IEEE 754 values to the exporter. The ordinary converter still unwraps nested one-property list envelopes and uses the declared array mode. A semicolon-delimited, UTF-8 BOM native `data.csv` passed byte-level checks for all three modes at 390×850 in WebKit, using two attested source-equivalent substitutions in `1jqm39lx-q1zz.js`. No patched hosted deployment or Chromium coverage is claimed. Separate source tests verified explicit column order and headers, invalid JSON and the existing 12 formatter/sorter controls. Spreadsheet software may still round numbers on CSV import; these checks verify the file's bytes.

```sh
BASE_URL=https://<preview> node tests/qa/json-csv-number-tokens.mjs webkit
```

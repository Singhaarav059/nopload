# Merge CSV Files: ordered composite keys

Existing single-key inputs and saved options are unchanged. For data like an account repeated across several periods, turn on **Match on multiple columns** under Join, write one additional name or column number per line, and keep right-hand keys in the same order. If the additional right fields have the same names, leave that list blank. Exact and normalized matching work component by component; the tool warns when fuzzy matching is selected because fuzzy matching across a tuple has no defined policy here. Incomplete tuples never match. For a full join, all key components from right-only rows remain in the result.

[Microsoft Power Query](https://learn.microsoft.com/en-in/power-query/merge-queries-overview) similarly supports selecting multiple keys in a defined order. In the synthetic account/period fixture, a single account key yields six combinations; the composite key pairs only matching periods. The regression checks exact CSV, unmatched rows, full join, legacy single-key parity, and the first/all/review duplicate rules. Separate route checks verified validation for mismatched list lengths, repeated and unknown keys, stored fuzzy selection, and preserving a literal comma in the original single-key field.

```sh
node tests/csv-composite-join.mjs
BASE_URL=https://<preview> node tests/qa/csv-composite-native-exports.mjs webkit
```

Phone-width WebKit confirmed three native exports (full, first, conflicts) and two browser validation errors (fuzzy and mismatched lists) against an immutable `80bef318` preview with an attested equivalent UI and source substitution. This is not a hosted patched deployment. 31 locale dictionaries were checked for all eight new messages and required placeholders. Chromium could not hydrate the preview within the run; no Chromium pass is claimed. Full visual/locale, large-input, physical-device and deployment coverage is separate.

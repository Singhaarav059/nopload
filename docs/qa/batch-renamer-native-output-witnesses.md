# Batch File Renamer: native archive witnesses

Entry point `/en/batch-file-renamer`, English, 390×850 phone viewport. Browser fixtures contain only ordinary, benign filenames and UTF-8 contents. All witnesses click the normal selected-files ZIP action and reopen native `renamed.zip` with Python `zipfile`, checking archive CRC, entry order, exact entry names and exact payload bytes.

On the unchanged hosted baseline, both Chromium and WebKit changed `Template {n} $&.TXT` into `Template 01 {name} [copy 01].TXT`, and `Notes {date}.md` into a name containing the current date. The requested pattern was `{name} [copy {n}].{ext}`, so only the explicit copy-number placeholder should change. A one-pass replacement fixes both the accidental second expansion and JavaScript replacement-string interpretation; inserted filename text remains literal.

| Witness | Option values | Verified output |
| --- | --- | --- |
| Given order | `{n}-{name}.{ext}`, start 7, two digits, given order, Keep | `07-draft 10.txt`, `08-draft 2.Txt`, payloads in input order. |
| Numeric sort and replacement | `{n}-{name}`, start 4, three digits, by name, `draft`→`Release`, lowercase | `004-release 2.txt`, `005-release 10.txt` in numeric order, correct corresponding bytes. |
| Name collision | `intake`, given order, Keep, file extension inferred | Both payloads retained as `intake.txt` and `intake-2.txt`. |
| Literal filename text | `{name} [copy {n}].{ext}`, start 1, two digits, given order, Keep | `Template {n} $& [copy 01].TXT` and `Notes {date} [copy 02].md`; copied payloads unchanged. |

Hosted source was `496a49f44fb32cf84f5d85757f2ede63222ce4a0` (`fc4807e5.nopload.pages.dev`), with `src/lib/kit/files.ts` identical to work base `27231fb4cb1818ade609750ecc32717028fe361d` (blob `8cdc3c95731614ff78caed7779b9e6954d82ef71`). Patched browser evidence is the exact hosted baseline with one source-equivalent attested substitution in `1amndstiw7jok.js` for isolated product commit `74e9a4038347e255fd186b51941820316582c92c`; it is not a separately deployed candidate.

```sh
BASE_URL=https://<preview> node tests/qa/batch-renamer-native-exports.mjs chromium webkit
```

Not covered: remaining case conversions, date/size ordering, standalone date formatting, ZIP gallery filtering/folder options, large batches, desktop and physical Safari. Requires Python 3 for the independent ZIP check.

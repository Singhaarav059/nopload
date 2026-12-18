# Text Encoding Converter: native UTF-8 downloads

Entry point `/en/text-encoding-converter`, English phone viewport 390×850. Synthetic Windows-1252 `Café` and `€` were separated by mixed lone CR, CRLF, and lone LF. A second file has an independent UTF-16BE BOM and `東京 ☕` plus `Café`.

Before the fix, the explicit Windows CRLF choice left the first standalone CR after `Café` unchanged (`c3 a9 0d 50`), even when the requested UTF-8 BOM was correctly emitted. The Windows choice now rewrites each CRLF, lone CR and lone LF to exactly one CRLF (`c3 a9 0d 0a 50`). Keep and LF modes and BOM policy do not change.

| Source | Line endings | Add UTF-8 BOM | Exact native output |
| --- | --- | --- | --- |
| Windows-1252 | Keep | No | 24 bytes, original CR/CRLF/LF retained and accents decoded. |
| Windows-1252 | LF | No | 23 bytes, three lone LF separators. |
| Windows-1252 | CRLF | Yes | 29 bytes, BOM `EF BB BF` followed by three CRLF separators. |
| Auto: UTF-16BE fixture | Keep | No | 16 UTF-8 bytes, no BOM, intact non-Latin text. |

Hosted baseline `496a49f44fb32cf84f5d85757f2ede63222ce4a0` (`fc4807e5.nopload.pages.dev`) and work base `27231fb4cb1818ade609750ecc32717028fe361d` have byte-identical `src/lib/kit/files.ts` blob `8cdc3c95731614ff78caed7779b9e6954d82ef71`. Isolated product `a632b1f48ceff1a1951bdf02dfb59edaf41033fe` was verified from actual downloads using one attested source-equivalent replacement in hosted baseline chunk `1amndstiw7jok.js`. This is not a hosted patched deployment.

```sh
BASE_URL=https://<preview> node tests/qa/text-encoding-native-exports.mjs chromium webkit
```

Does not certify other encodings, arbitrary invalid sequences, mixed-file batches, physical Safari, or large inputs.

# JSON Sort Keys: native download witnesses

Exact hosted draft `a81ec390af687f2ace0fc557be8be00c09d33962` at `7deaeba6.nopload.pages.dev`; English, 390×850 phone viewport, headless WPE WebKit 27.2. The normal Save button emitted native `sorted.json` downloads. Each download was compared byte-for-byte to a separate expectation, including the exact 21-digit number, `-0`, nested `-0.0`, exponent spelling, and stable duplicate keys (last value still effective).

| Order | Nested keys | Sort plain arrays | Indent | Native bytes |
| --- | --- | --- | --- | --- |
| A to Z | On | Off | 2 spaces | 189 |
| Z to A | Off | On | 4 spaces | 225 |
| Natural | On | On | Tab | 171 |

All three WebKit downloads and all three direct exact-source checks passed. Chromium native downloads were not run because its pinned executable was absent after a cloud reset. Other inputs, locales, physical Safari, and all control combinations are outside this fixture. No product change: the route and lossless engine files already match the associated older `29d9ba7` work.

```sh
BASE_URL=https://<preview> node tests/qa/json-sort-native-exports.mjs chromium webkit
```

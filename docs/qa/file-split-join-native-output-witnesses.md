# File Splitter and File Joiner: native workflow witnesses

English phone viewport 390×850; exact immutable hosted baseline `5dd46f14ee2e4aa5e3f5ccd2495c4aac78346d98` (`d39ce372.nopload.pages.dev`). Tests use only synthetic benign text. Native `*-parts.zip` is reopened through Python `zipfile`, verifies CRC and names/count/bytes, and checksum compares to independent SHA-256. The resulting pieces are uploaded in reverse order and File Joiner downloads the original bytes using a guessed or chosen filename.

Reported defect reproduced in real Chromium and WebKit downloads: requesting 6 parts from 10 bytes gave five two-byte pieces. The fix in `c89a5b3e4b1e27c3452817c81bdab46720a802bc` distributes the remainder without dropping a part: 2, 2, 2, 2, 1, 1 bytes. Size mode does not change. If fewer bytes than requested parts are available, the previous nonempty-only policy remains. An input of three bytes with five requested parts yields three one-byte files; the existing result note reports the actual total. An input below two bytes is still returned unsplit.

| Fixture | Controls and expected results |
|---|---|
| Exact count | 10 bytes, six parts, SHA-256 on; exact six entries plus checksum; reverse-order join to guessed source name. |
| Even count | Eight bytes, four parts, SHA-256 off; four exact entries, reverse-order join to `custom.txt`. |
| Nonempty cap | Three bytes, five requested, SHA-256 off; three one-byte entries and existing actual count note. |
| Fixed size | 110,000 bytes, custom size 0.1 MB, SHA-256 off; 104,858+5,142 bytes and original recombined. |

Exact isolated source was independently exercised for all listed results plus zero/one-byte fixtures. A patched mounted run uses the immutable baseline with two attested replacements in `3q4liyqjsxm5y.js`; this is not a deployed patched candidate. See staged build evidence for independent release verification.

```sh
BASE_URL=https://<preview> node tests/qa/file-split-join-native-exports.mjs chromium webkit
```

Not covered: folder and multi-file input, large files, maximum part count, non-English browsers and physical devices.

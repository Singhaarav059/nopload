# Markdown to HTML: native output witnesses

Entry point: `/en/markdown-to-html`, English, phone viewport 390×850 with touch enabled. Tested Chromium 156.0.8078.4 and WPE WebKit 27.2; this is not physical Safari evidence.

User-visible failure: the native `document.html` download split an escaped pipe in a two-column Markdown table into a third cell, moving the numeric value out of the aligned column. The same error broke inline code containing an escaped pipe. The bug was reproduced in the hosted deployment at `2aaad5a8e3c9ee1955e6a41eb4bbfafafa3f320e`; `src/lib/kit/lib/markdown.ts` had blob `0615eeee0837e55411981167c0522c0da06e5220` there and at `386630e`.

| Settings | Output checks |
| --- | --- |
| Fragment; contents off | Two cells per row; the right-aligned numeric column stays intact; escaped pipe preserved as text and as inline code. No document wrapper or contents links. |
| Fragment; contents on | Same table checks plus `#café` and `#café-1` pointing at the distinct duplicate heading IDs. |
| Full page; contents on; no styles; custom title | Same table and links, valid doctype, exact parsed title `Café & <Planning>`, no stylesheet. |

Patched browser evidence uses the immutable preview bytes via localhost with one attested renderer substitution in `/_next/static/chunks/43djnsnei0nto.js`, equivalent to the source change at `0fd13896c9cc433b454437755ca212e700a9b95a`. Both browser engines independently parsed actual files obtained through the normal Save action. It is not a separately deployed candidate or production result. A source check also covered an escaped header, literal pipes at the edges of cells, missing outer delimiters, empty cells, and odd/even backslash counts.

Run against an assembled patched preview:

```sh
BASE_URL=https://<preview> node tests/qa/markdown-html-native-export.mjs chromium webkit
```

Not covered: other page styles, desktop, physical devices, localization, full GFM conformance, other converters that share the renderer, and large files.

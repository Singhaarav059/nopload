# Public-launch audit, 2026-12-16

**Release decision:** hold the public announcement until the fixes are verified
together and the production service-worker cache rule is corrected. Production
was checked at `fb70345`; the audit branch is a separate candidate.

## What this pass verified on production

- The homepage, Merge PDF, Sign PDF and Image Editor loaded in a fresh
  browser at phone and desktop widths without page-level horizontal overflow.
  Merge PDF downloaded two readable fixture pages in the correct order on
  both widths. A second desktop merge after an offline reload downloaded both
  pages in reversed fixture order.
- The robots file points to the canonical sitemap, which lists 2,979 URLs
  on `allkit.site`. Twenty sampled sitemap URLs returned 200; a missing
  page returned 404. Privacy, terms and contact loaded. This does not assert
  search-engine indexing or external email delivery.
- The live worker and its manifest agree on their build. The custom domain
  serves both worker URLs with `max-age=14400`, while the immutable Pages
  copy sends `no-cache`. The other release header checks passed. See
  [the cache runbook](../ci.md#service-worker-cache-on-cloudflare).

## Coverage is not a blanket pass

- [Main CI](https://github.com/Singhaarav059/nopload/actions/runs/49718275768)
  passed on the deployed commit. Its three main-tool runs contain 143
  cases in each of English, Arabic and Japanese.
- [Kit UI coverage](https://github.com/Singhaarav059/nopload/actions/runs/49595576626)
  accounted for 662 entries per browser on the release tree. Headless
  recording/device exceptions are not passes.
- The new inventory enumerates the registry's controls, values and activation
  conditions, including aliases. These are planned cases, not results.
  Dedicated editors and hardware-backed flows need separate assertions.
  See [the PDF option audit](pdf-options-audit.md) for tool-level evidence.
- Option coverage requires an asserted result (decoded media, parsed
  spreadsheet, PDF placement, exact text, or an intentional user-facing
  validation), not only a button click or a completed promise. A failed
  fixture, unsupported browser codec, blocked permission, or renderer crash
  is reported separately and cannot verify a tool.

## Additional measured evidence

- An isolated Chromium engine sweep represented 299 Kit routes in five families
  and completed structural checks on 7,604 option outputs. The run separately
  recorded 112 fixture/validity questions, a confirmed NATO reverse-conversion
  defect, and a headless renderer crash that passed when isolated. These counts
  are not an assertion that all semantics or every input combination passed.
- The NATO correction is tested across all nine spacing/casing combinations,
  including X-ray and word boundaries. A targeted rerun with corrected CSV,
  barcode and document fixtures checked 173 overlapping option outputs;
  do not add those to the broad total.
- The combined settings inventory has 19,692 planned witnesses across 662
  entries. Many are aliases; most dedicated screens need separate UI-specific
  tests. Independent hardware-backed Safari capture still needs real devices.

## Reproduce

`node tests/qa/kit-option-plan.mjs` writes the option inventory. Against a
local static build, `node tests/qa/kit-option-oracles.mjs --browsers chromium`
checks real option outputs on desktop and phone viewports. Run **Kit UI** on
the audit branch for the sharded default workflows in Chromium and WebKit.
Keep broad sweeps off the public host.

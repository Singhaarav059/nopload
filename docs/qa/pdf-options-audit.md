# PDF options audit

Baseline: production release `fb70345`. Its [main CI run](https://github.com/Singhaarav059/nopload/actions/runs/49718275768) passed all nine jobs, including 143 named PDF variants in each of English, Arabic, and Japanese (429 case executions). Tool coverage is not option coverage. The PDF catalog defines 263 option instances across 53 tools, with 128 conditional instances, 369 single-select choices and 984 multi-select choices before any repeated inputs, editor controls, or independent-value combinations. The baseline matrix explicitly named 81 of those instances through its generic option helpers; custom DOM interactions, specialized browser suites, and engine tests cover additional cases, so this is a lower bound on exercised options, not a pass percentage.

| Regression | Reproduction and release gate |
|---|---|
| N-up, large margins | At 390 and 1440 CSS pixels, production downloaded an A4 64-up file with a 60 mm margin whose four embedded pages all used a negative scale on both axes. The fix retains the outer margin and bounds the inset inside each grid cell. The mobile Chromium test opens Options, changes the custom count and margin, selects right-to-left and outlines, and checks the actual download for positive text orientation. The engine test also verifies cell direction and that every placement is inside the margins across rows, columns, and RTL. |
| PDF tools, phone landscape | The fixed Options pane began 48 pixels above a 390px-high viewport, clipping the title and earliest controls. Limit the full pane to the space above the action and tab bars, keep it internally scrollable, and exercise the first option, scroll, Run and Close on a short touch viewport. |
| Grayscale, preserve images | An indexed image and adjacent vector shared a palette. Disabling image conversion changed the image’s sampled color from RGB 0,255,0 to 150,150,150. Preserve the palette and image blending space; remap the vector color operators instead. Browser regression opens the output PDF and checks both retained image palette and converted vector operators. Engine regression renders pixels with the toggle on and off. |

Do not count device camera/mic behavior, platform dialogs, every custom numerical input, or every combination as covered by these tests. The two regressions are production release candidates until their branch is independently checked and merged.

## Option workflow expansion, December 17, 2026

| Workflow | What the downloaded output must prove |
|---|---|
| Alternate & Mix | With three inputs, reverse the first two independently and use two- and three-page steps. The third input keeps its ordinary one-page step. Before the fix it inherited the first input's step, contrary to the option label. |
| Edit PDF Metadata | Reopen the exported PDF and read both Info and XMP. An archival year such as 0099 remains 0099 rather than changing to 1999. A nonexistent local time during a spring clock change returns the existing date error instead of silently shifting an hour. |
| PDF Booklet | Right binding on US Letter with custom one-sheet signatures yields landscape paper, the correct page in each physical left/right slot, and the correct empty slots. |
| Remove Blank Pages | On a marked fixture, strict, normal, lenient, and custom zero with margin counting each retain the exact expected source pages. The width of each page identifies it independently of text or output length. |
| PDF Bookmarks and Attachments | Verify the manual bookmark tree and its destinations, and compare the extracted JPEG to the original input byte for byte. |

These are focused output checks, not a certification of every option combination. The standard PDF-tool browser runner exercises the new cases along with its other locale variants.

## Resize and stamping controls

- Resize PDF now keeps local navigation aligned with resized content. Reopened outputs use two orientations of a rotated destination page to verify named and explicit view coordinates, an area zoom, a bookmark, a shared OpenAction and the source link rectangle. The no-enlargement and typed margin options are checked against PDF geometry.
- Add Page Numbers compares zero-based labels in preview and export and verifies all 20 digits from the Bates control. The browser suite verifies a zero-based custom label with a selected page range and full-width Bates labels.
- Add Header and Footer verifies that range and skip-first controls leave excluded pages untouched, alphabetic numbering starts at the requested value, and the marks appear at the top and bottom right.

These cases verify exported document bytes. They do not cover every font, margin, input format, PDF action type, or device.

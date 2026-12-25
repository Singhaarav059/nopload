# Editor rebuild contract

This document is the working contract for the screenshot/image editor and PDF editor rebuild.

## Product promise

The editors should make the user feel that the opened file is editable, regardless of whether its
content is native text, vector artwork, a raster image, or a scan. They must also be honest about
what is being reconstructed. A successful save is not the same thing as a successful edit: the
saved result must be rendered and checked before it is offered for download.

## Principles carried forward

1. **Local by default.** Input bytes, OCR, previews, undo history and exports stay in the browser.
   Network work is opt-in and never required for basic editing.
2. **One document model, multiple renderers.** The editor state is a serializable scene graph of
   pages and objects. PDF, image and scan adapters populate that graph; the UI does not know how
   an object was discovered.
3. **Non-destructive edits.** Every operation is an immutable command with undo/redo, stable ids,
   and a deterministic export path. The original is never mutated.
4. **Render what will be saved.** The preview is produced by the same export representation that
   produces the final file, with only an interaction overlay allowed to differ.
5. **Progressive fidelity.** Open quickly with a low-resolution preview, then replace it with the
   full-resolution render and richer object model. A slow OCR or font-match pass must never block
   pan, zoom, select, or export of the already-known content.
6. **Text is evidence, not magic.** Native PDF text is edited as text. Raster text is detected by
   OCR, then replaced with a sampled/inpainted background plus a matched text object. If confidence
   is low, the UI exposes “type over” and never pretends the original was recovered perfectly.
7. **Everything is an object when possible.** Text runs, images, paths, shapes, links, annotations,
   highlights, masks and page backgrounds all have selectable bounds, transform handles, z-order,
   and keyboard-accessible actions.
8. **Large-file safety.** Virtualize pages, decode only visible regions, cap canvas allocations,
   release off-screen bitmaps, and keep work off the main thread where the browser supports it.
9. **Touch is first-class.** Pointer events, pinch zoom, two-finger pan, safe areas, keyboard
   access, reduced motion, and a bottom-sheet inspector are part of the base interaction model.
10. **Honest failure.** Unsupported formats, low-confidence OCR, missing fonts, memory pressure and
    export warnings are typed states with recovery actions, not silent fallbacks.

## Rebuild architecture

```text
intake -> normalized document -> object discovery -> shared scene graph
                                      |                    |
                                      v                    v
                               preview renderer      interaction overlay
                                      |                    |
                                      +------ export ------+
                                             |
                                      render + verify
```

The first implementation will keep the proven PDFium/pdf.js, OCR, font matching, inpainting and
image codec engines already in this repository, but move their outputs behind the shared model.
The existing editors remain available as a safety net until each tool family has parity in the new
surface.

## Fidelity tiers

- **Tier A — native:** editable PDF text/vector/image objects, with exact geometry preserved.
- **Tier B — reconstructed:** OCR text over an inpainted background, with confidence and font
  match metadata retained for review.
- **Tier C — overlay:** a new object placed over content that cannot safely be reconstructed.

The editor should prefer A, use B for raster text, and fall back to C rather than corrupting the
source.

## Delivery order

1. Shared responsive shell, command history, selection model, pointer gestures and export status.
2. Screenshot/image adapter: text retype, object selection, patch/inpaint, transforms, shapes,
   blur/redaction, image insertion, and verified PNG/WebP/JPEG export.
3. PDF adapter: page virtualization, native text/image/vector editing, scan OCR/type-over, page
   operations, and verified PDF export.
4. Cross-device hardening: mobile layout, low-memory limits, offline reopen, accessibility and
   browser matrix tests.

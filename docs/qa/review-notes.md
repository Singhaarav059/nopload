# AllKit QA review, December 15, 2026

The audit covers 714 English routes (53 main tools and 661 Kit entries, including
89 converter aliases). A route check confirms that the exported page and search
entry are present. It does not prove that a tool's UI or output works.

## Verified checks

- The first review commit built and exported all 3,133 static pages. All 714
  English tool routes and all 572 intended search entries passed the route audit.
- Chromium's default and known-answer engine pass covered all 661 Kit entries
  in 943 runs: 627 working entries, 30 custom screens, two skipped entries, and
  two image-format warnings. Separate checks verified the two skipped entries
  (the production AI Upscaler worker and Encrypt File → Decrypt File) and both
  formats (ICNS embedded icon frames and TGA pixel packets). This is not a
  claim that every setting has been exercised.
- Smart Split's phone test edited a boundary, kept a divider, and downloaded
  the plan and ZIP. Output names and the order of all four original pages
  matched the edited plan. An additional test checks the handoff to ranges.
- Remove Pages passed pointer and typed-range variants in English, Arabic and
  Japanese. Organize PDF exported the correct five pages after a pointer delete.
  GIF Maker cleared both the input tray and the old result.
- Targeted runs verified DOCX conversion, a real inversion LUT, EAN-13 and UPC-A
  scanning, and redacting an email in an ordinary synthetic image.
- Edit PDF's rectangle and text variants exported valid three-page PDFs.
  The family desk's pin, reload, recents, and unpin flows passed in Chromium
  with the real component mounted in isolation.
- The EPUB writer's default and known-answer tests opened the generated archive,
  checked its uncompressed first entry, and followed its chapter links.
- Repair PDF recovered all three pages when only the cross-reference table
  was removed, and distinguished a file with irretrievably missing page data.

## Release gates

- The independent UI matrix and the PDF browser runs are separate from the
  engine sweep. Unfinished variants and missing browser launches are not passes.
- The generated service worker has a revalidation header. The live site still
  returned a four-hour cache lifetime during this audit; verify the hosting rule
  rather than treating the local check as evidence about production.
- No changes were deployed. Rebuild and rerun affected browser tests before
  merging the review branch for release.

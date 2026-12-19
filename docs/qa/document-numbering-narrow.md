# Narrow Document Editor keyboard numbering

On the [immutable 5aa3808 preview](https://f3b25156.nopload.pages.dev) ([Pages check](https://github.com/Singhaarav059/nopload/runs/155274431237)), WebKit at 320 × 640 initially clipped Numbering to the right of the horizontal toolbar. Native Tab brought it into view by scrolling only the toolbar; the document did not overflow horizontally. Enter numbered the paragraph, and the actual 9,887-byte Word download contained both its text and the Word numbering properties.

The existing 320 px DOCX and ZIP regression now also checks this keyboard path using relative bounds, not fixed offsets.

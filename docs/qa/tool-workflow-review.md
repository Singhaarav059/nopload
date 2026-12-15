# Individual tool workflow reviews

The [Chromium smoke matrix](review-kit-matrix.tsv) is not an individual
workflow review. This log records a specific user problem, the change,
and the associated regression. Tools not listed here are not represented
as individually reviewed by this pass.

| Tool | Problem and change | Regression |
|---|---|---|
| Split PDF | Paste a filename per output, validate counts, and see the actual ZIP names next to source pages. Structurally blank dividers also work without a text layer. [Mail-merge demand example](https://github.com/Stirling-Tools/Stirling-PDF/issues/4223). | Duplicate and Unicode names, filename-to-page mapping, and a text-free packet with a blank divider. |
| Merge PDF | A landscape page could have a portrait duplex back. Fillers now copy media box, crop box, and rotation. | Duplex, separator, and combined modes with every right-angle turn. |
| PDF to JPG: embedded images | Identical compressed RGB bytes could hide different transparency. Deduplicate only after applying the mask. | Two exported PNG masks remain distinct; a true duplicate is collapsed. |
| Video Joiner | Skipping a silent clip moved the next clip’s sound earlier than its picture. Preserve silent intervals and offer explicit mute. | Sound measured before, during, and after the silent interval; silent-only and muted exports. |
| Character Counter and Social Character Counter | A flat 160-character cap missed GSM extension characters, Unicode, and multipart boundaries. Both tools use the same calculator and leave the text unchanged. [SMS reference](https://www.twilio.com/docs/glossary/what-sms-character-limit). | Single and multipart limits, two-septet characters, and UTF-16 surrogate pairs. |
| Audio Trimmer | A partial time such as `1xyz` was accepted. Validate edit points and tell the user if the end was clamped. | Complete timestamps and malformed input cases. |
| Add Audio to Video | An invalid offset became zero, or an offset past the end silently returned no added sound. Reject both and report failures to read the original soundtrack when mixing. | Shared timestamp fixtures and checks against the clip duration. |
| Compare Images | Different sizes and differences beneath a highlight threshold could be called identical. Compare at original dimensions by default, with optional scaling, and report equality separately from highlighting. | Tiny pixel differences and transparent regions outside one image’s bounds. |
| Compress Image to KB | Exact dimensions could silently shrink to fit. Keep requested dimensions, report an unmet byte limit, and respect the width cap when reaching for a minimum size. | Exact dimensions and byte limits are distinct constraints in the encoder. |

A listed regression describes the intended assertion. See the test results
for what actually ran on the review environment. This is not a live deployment.

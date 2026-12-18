# Palette Exporter: transparency in native outputs

Entry point `/en/palette-exporter`, English, 390×850 phone viewport. Exact baseline `496a49f44fb32cf84f5d85757f2ede63222ce4a0`, immutable Cloudflare preview `fc4807e5.nopload.pages.dev`, Chromium 156.0.8078.4 and WPE WebKit 27.2.

The synthetic palette has an asymmetric semi-transparent RGBA color (`#0f408080`), an opaque color (`#1256ab`), and a fully transparent color that still has meaningful RGB (`#ab568900`). Both engines downloaded all four initial formats. Android XML incorrectly received CSS RGBA byte order. SwiftUI omitted opacity, defaulting to opaque, even for the fully transparent color.

| Format | Native filename | Expected actual output |
| --- | --- | --- |
| CSS variables | `colors.css` | Original RGBA values unchanged; verified via CSS parser. |
| JSON/design tokens | `tokens.json` | Original RGBA values unchanged with `$type: color`; verified by JSON parser. |
| SwiftUI | `Colors.swift` | Preserve all RGB and opacity values when decoded to 8-bit channels; opaque output retains the original initializer. |
| Android XML | `colors.xml` | Valid XML; exact ARGB `#800F4080`, `#1256AB`, and `#00AB5689`. |
| SCSS | `_colors.scss` | Exact original RGBA values in the variable declarations, WebKit on unchanged baseline. |
| Tailwind | `colors.js` | Exact original RGBA values in all three config entries, WebKit on unchanged baseline. |

Target format references: [Android color resources](https://developer.android.com/guide/topics/resources/more-resources#Color) and [SwiftUI sRGB Color initializer](https://developer.apple.com/documentation/swiftui/color/init(_:red:green:blue:opacity:)).

Product patch `302783702c64638bd36350e4bddd0b5019ab86bb`; patched browser evidence was obtained using the immutable preview response with exactly two attested equivalent substitutions in `/_next/static/chunks/28e3blklryf_6.js`. The browser Save action downloaded files; these were then parsed independently. This is not a hosted patched deployment.

```sh
BASE_URL=https://<preview> node tests/qa/palette-alpha-native-exports.mjs chromium webkit
```

Not covered: SCSS/Tailwind in Chromium (shared browser cache cleared during a cloud reconnect), unusual or duplicate names, alternate input color notation, wide-gamut fidelity, desktop and physical Safari, or compiling the exported snippets in Xcode/Android Studio.

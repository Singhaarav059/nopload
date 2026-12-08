#!/usr/bin/env python3
"""Sort every tool slug in src/lib (tools.ts + kit/*.ts) into an action type.
First matching rule wins; prints a count and examples per action. Used for machines-plan.md."""
import collections, pathlib, re, sys

root = pathlib.Path(__file__).resolve().parents[4]
src = [root / "src/lib/tools.ts", *sorted((root / "src/lib/kit").glob("*.ts"))]
slugs = sorted({m for f in src for m in re.findall(r'slug:\s*"([a-z0-9-]+)"', f.read_text())})

RULES = [
    ("hub", r"-tools$"),
    ("archive", r"^zip-"),
    ("compress", r"compress|optimiz|minif|flatten-pdf|stereo-to-mono"),
    ("merge", r"merge|joiner|combine|alternate-mix|join-lines|images-to-video|photo-collage|contact-sheet|^n-up|sprite-sheet|pdf-booklet"),
    ("split", r"split|gif-to-frames|file-splitter|regex-splitter|thread-splitter"),
    ("extract", r"extract|image-extractor|link-extractor|video-to-mp3|video-frame|video-thumbnail|palette-from-image|pdf-attachments"),
    ("cut out", r"background-remover|remove-background|green-screen|make-color-transparent|signature-cleaner|flatten-transparency"),
    ("remove", r"^remove-|emoji-remover|duplicate-(lines|word)|remove-silence|unique-words|trim-whitespace"),
    ("reorder", r"organize|reverse-(pdf|lines|text)|sort|shuffle|transpose|odd-even"),
    ("rotate/flip", r"rotate|flip|mirror"),
    ("crop/trim", r"crop|trim|circle-crop|square-image|margins"),
    ("resize", r"resiz|upscal|dpi|padding|exam-photo|passport|profile-picture|app-icon|favicon|page-size|change-image-dpi|split-pdf-pages-in-half"),
    ("render to image", r"pdf-to-jpg|code-to-image|pdf-slideshow|screenshot|og-image|youtube-thumbnail|quote-card"),
    ("assemble to pdf", r"jpg-to-pdf|scan-to-pdf|text-to-pdf|markdown-to-pdf|html-to-pdf|word-to-pdf|excel-to-pdf|powerpoint-to-pdf|pdf-to-pdfa"),
    ("pdf to office", r"pdf-to-(word|excel|powerpoint|html|markdown|text)"),
    ("redact/scrub", r"redact|exif-remover|sanitize|url-cleaner|utm-cleaner|strip-html|text-cleaner"),
    ("protect", r"protect|encrypt"),
    ("unlock", r"unlock|decrypt|repair"),
    ("verify", r"verify|validator|checker|luhn|contrast|regex-tester|jwt-inspect|jwt-decoder"),
    ("sign/stamp", r"sign-pdf|watermark|bates|page-numbers|header-footer|add-date|edit-pdf-metadata|exif-editor"),
    ("read (ocr)", r"ocr|qr-scanner|image-caption|search-in-pdf"),
    ("speak/listen", r"text-to-speech|read-pdf-aloud|voice"),
    ("ai assist", r"summarize|chat-with|translate"),
    ("compose/edit", r"editor|edit-|^add-(text|audio|border|noise)|burn-subtitles|insert-blank|duplicate-pdf|pdf-forms|playground|studio|markdown-editor|find-replace|gif-maker|accessible|meme|clean-up-scans"),
    ("encode/decode", r"base64|base32|hex-|binary|octal|roman|morse|rot13|nato|unicode|url-(en|de)code|html-(entities|decode)|code-point|number-base|ascii|escape|unescape|encoding|fancy|code-converter|invisible"),
    ("convert", r"convert|-to-|yaml-json|data-converter"),
    ("calculate", r"calculator|interest|emi|sip|mortgage|loan|tip|vat|discount|percent|ratio|factorial|gcd|prime|quadratic|logarithm|exponent|modulo|fraction|rule-of-72|cagr|inflation|lumpsum|savings|split-bill|unit-price|unit-converter|golden|px-to-rem|clamp|subnet|ipv6|ip-|cidr|chmod|amount-in-words|number-to-words|weighted|proportion|number-formatter|grid-calculator|line-height"),
    ("time", r"timer|stopwatch|pomodoro|countdown|clock|timezone|timestamp|unix|relative-time|iso-8601|cron|week-number|working-days|date|duration|time-calculator|age-calculator|add-days"),
    ("hash", r"(^|-)hash(-|$)|checksum|hmac"),
    ("compare", r"diff|compare"),
    ("count/measure", r"count|reading-time|frequency|statistics|analy|histogram|size|percentile|standard-deviation|average|correlation|data-quality|repeated|text-analyzer|whitespace"),
    ("inspect", r"info|inspect|viewer|detector|lookup|browser-info|user-agent|keyboard|http-status|parser|font-pairing|semver-parser|fonts|bookmarks"),
    ("make codes", r"qr|barcode|(^|-)ean-|upc|data-matrix|pin-generator"),
    ("make random/ids", r"uuid|ulid|nanoid|random|lorem|mock|password|passphrase|secret|key|dice|coin|picker|totp|jwt-generator|name"),
    ("record", r"recorder|webcam|screen"),
    ("retime media", r"speed|tempo|loop|reverse-(video|audio)|gif-reverse|fade|stabilize|mute|pitch|volume"),
    ("tone/filter", r"adjust|levels|curves|hsl|tint|sepia|grayscale|invert|posterize|solarize|threshold|duotone|vignette|sharpen|blur|noise|emboss|edge-detection|halftone|pixel|colorize|filters|apply-lut|sketch|color-blind|image-shadow|rounded-corners"),
    ("sound synth", r"tone|sweep|binaural|dtmf|waveform|spectrogram|ringtone|metronome|wave-generator"),
    ("format code", r"format|beautif|prettif|toc|sort-keys|flatten|unflatten|schema|json-path|sql-|line-ending|line-numbers|wrap|join|smart-quotes|case|slug|prefix|instagram-line|repeater|social-text"),
    ("build snippet", r"curl|fetch|axios|httpie|requests|builder|query-string|gitignore|git-branch|conventional|share-link|whatsapp|youtube|utm|embed|http-client|vcard|sms|wifi|upi"),
    ("design generator", r"palette|color|gradient|css-|glass|neumorph|neo-brutal|blob|mesh|pattern|button|flexbox|border-radius|shadow|type-scale|spacing|shades|squircle|cubic|loader|svg-to-css|font-stack|aspect-ratio|placeholder|background-generator|meme|mockup|window-frame|device"),
]
groups = collections.OrderedDict((k, []) for k, _ in RULES)
groups["other"] = []
for s in slugs:
    for k, p in RULES:
        if re.search(p, s):
            groups[k].append(s)
            break
    else:
        groups["other"].append(s)
if "--json" in sys.argv:
    import json; print(json.dumps(groups)); sys.exit()
for k, v in groups.items():
    print(f"{k:18s} {len(v):4d}  {' '.join(v[:12])}")
print("total", len(slugs))

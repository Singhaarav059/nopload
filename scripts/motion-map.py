#!/usr/bin/env python3
"""Writes docs/motion-map.md: every tool and every surface with its signature motion, light build and status.
Tools are read from the source (src/lib/tools.ts and src/lib/kit/*.ts), so the map never misses one."""
import re, glob, os, json
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DONE = json.load(open(os.path.join(ROOT, "docs", "motion-done.json"))) if os.path.exists(os.path.join(ROOT, "docs", "motion-done.json")) else {}

FAMILY_FILE = {"images": "images", "pdf": "pdf", "data": "data", "developer": "developer", "text": "text", "design": "design", "files": "files",
               "utilities": "utilities", "business": "business", "social": "social", "security": "security", "media": "media", "video": "media"}
tools = []  # (family, slug, name)
src = open(os.path.join(ROOT, "src/lib/tools.ts")).read()
for m in re.finditer(r'id: "(\w+)", slug: "([\w-]+)", category: "(\w+)"', src):
    tools.append(("pdf", m.group(2), m.group(2).replace("-", " ").title(), m.group(3)))
seen = {t[1] for t in tools}
for f in sorted(glob.glob(os.path.join(ROOT, "src/lib/kit/*.ts"))):
    fam = FAMILY_FILE.get(os.path.basename(f)[:-3])
    if not fam: continue
    txt = open(f).read()
    pats = [r'slug: "([\w-]+)", name: "([^"]+)"', r'\b\w*[Tt]ool\(\s*"([a-z0-9-]+)",\s*"([^"]+)"']
    for pat in pats:
        for m in re.finditer(pat, txt):
            if m.group(1) in seen: continue
            seen.add(m.group(1)); tools.append((fam, m.group(1), m.group(2), ""))

RULES = [
 (r"compress|smaller|reduce-size|shrink|optimi[sz]e|squeeze|kb", "Vacuum squeeze, size counts down on an odometer"),
 (r"merge|combine|join|concat|append", "Pages slide together and a staple clicks"),
 (r"split|separate|extract-pages|burst", "A dashed cut line runs, the pages part"),
 (r"\bocr\b|ocr-|to-text|extract-text|read-text|scan-to", "A scanner beam sweeps, text lines lift off"),
 (r"sign(?!al)|signature", "The pen stroke draws itself"),
 (r"unlock|decrypt|remove-password|unprotect", "A key turns in the lock"),
 (r"protect|encrypt|lock|password-protect", "A padlock closes with a vault click"),
 (r"watermark|stamp", "A stamp presses down and lifts"),
 (r"redact|censor|blur-face|anonymi|pixelate", "Black bars slide across"),
 (r"translat", "Letters morph across into the new language"),
 (r"summar|clean|tidy|dedup|normali|trim-space|whitespace", "Lines collapse into a tidy block"),
 (r"metadata|exif|strip-|remove-info", "Tags peel off one by one"),
 (r"compare|diff", "Two sheets slide to overlay, differences light up"),
 (r"sort|organi[sz]e|reorder|arrange|shuffle", "Cards reorder with a spring"),
 (r"rotate|flip|straighten|orient", "The object itself turns, live"),
 (r"crop|resize|scale|aspect|pad|border|margin", "The object resizes live with a ruler"),
 (r"background|remove-bg|cutout|cut-out|transparent", "The subject lifts off with a soft cut edge"),
 (r"upscal|enhance|sharpen|denoise|restore", "Pixels sharpen in from a coarse grid"),
 (r"collage|grid|montage|sprite|mosaic", "Tiles snap into place"),
 (r"filter|colou?r|hue|tone|tint|grayscale|greyscale|sepia|invert|brightness|contrast|saturat|curve|levels|duotone", "A swatch sweeps across the picture"),
 (r"gif|frame", "Frame ticks run along a strip"),
 (r"video|mp4|webm|mov|trim|clip", "A film strip runs through the gate"),
 (r"audio|mp3|wav|sound|voice|tone|silence|speech|music|bpm|metronome", "The waveform draws, handles trim it"),
 (r"regex", "Matches highlight live as you type"),
 (r"hash|checksum|fingerprint", "A fingerprint draws itself"),
 (r"uuid|random|generat|lorem|password-gen|passphrase|nanoid", "Slot digits roll and settle"),
 (r"encode|decode|base64|url-|escape|unescape|binary|hex", "A tape feeds through and comes out changed"),
 (r"minif", "Whitespace collapses"),
 (r"json|yaml|xml|toml|format|beautif|prettif|indent", "Indentation settles; the tree unfolds"),
 (r"case|upper|lower|title|camel|snake|kebab", "Letters flip to their new case"),
 (r"count|words|characters|statistic|reading-time|frequency", "Counters roll like an odometer"),
 (r"find|replace|search|highlight", "A highlight sweeps the matches"),
 (r"readab", "A gauge needle settles"),
 (r"csv|excel|xlsx|sheet|table|sql|tsv", "Rows slide into columns"),
 (r"pivot|group", "Cells regroup"),
 (r"chart|graph|plot|histogram", "The chart draws its lines and bars"),
 (r"palette|swatch", "Swatches fan out"),
 (r"gradient", "The gradient slides into place"),
 (r"font|typograph|text-shadow|specimen", "The specimen morphs"),
 (r"shadow|radius|glass|neumorph|css", "Sliders with detents, the preview responds"),
 (r"contrast|wcag|accessib", "A ring fills to the score"),
 (r"qr|barcode", "The code assembles pixel by pixel"),
 (r"invoice|receipt|quote|bill|estimate", "A receipt prints with a tear edge"),
 (r"resume|cv|letter", "Sheets assemble into a document"),
 (r"card|thumbnail|post|banner|cover|story|header|profile", "Cards deal onto the table"),
 (r"hashtag|caption|bio|tweet|thread|emoji", "Words type in"),
 (r"unzip|extract-archive|open-zip", "The archive box opens"),
 (r"zip|archive|tar|bundle", "Files collapse into an archive box with a strap"),
 (r"rename", "Labels swap"),
 (r"timer|stopwatch|pomodoro|countdown|clock", "A ring draws round the dial"),
 (r"date|calendar|age|day", "The month flips softly"),
 (r"unit|convert|calculator|calc|percent|bmi|loan|tax|tip|currency|interest|mortgage", "The result rolls like an odometer; a ruler slides"),
 (r"strength|breach|leak", "A shield fills"),
 (r"scan|check|verify|validat|lint", "Checks tick off one by one"),
 (r"edit|annotate|draw|write", "The caret blinks and the line lights"),
 (r"to-pdf|pdf-to|to-jpg|to-png|to-webp|to-word|to-excel|convert|to-", "The card flips to its new face with the extension stamped"),
]
DEFAULT = {"pdf": "Pages fan out", "images": "The polaroid develops", "media": "A film strip runs", "text": "A typewriter line prints",
           "developer": "A terminal line types", "data": "Rows slide into columns", "design": "Swatches fan out", "files": "Files drop into a box",
           "utilities": "The result rolls like an odometer", "business": "A receipt prints", "social": "Cards deal onto the table", "security": "A shield fills"}
LIGHT = "inline SVG + CSS keyframes / WAAPI from the shared motion kit; static end state under reduced motion and saveData"

def archetype(fam, slug, name):
    key = (slug + " " + name).lower()
    for pat, label in RULES:
        if re.search(pat, key): return label
    return DEFAULT.get(fam, "Pages fan out")

SURFACES = [
 ("Theme", "Pull-cord dark/light switch with palette cross-fade (CSS variables + 20 lines of JS)"),
 ("Page transitions", "Panel slide, no white flash (View Transitions API, fallback fade)"),
 ("Scroll unfolding", "Sections rise and fade once at 12% in view (CSS animation-timeline: view(), IntersectionObserver fallback)"),
 ("Search palette (Cmd+K)", "Results fly into place, 24ms stagger"),
 ("Directory filters", "Grid morphs with FLIP"),
 ("Cards", "Hover lift and lit edge; tilt only on fine pointers"),
 ("Focus rings", "Ring draws in"),
 ("Skeleton loaders", "The family's line-art object breathing"),
 ("Empty states", "A small looping doodle (SVG stroke animation)"),
 ("404", "The document drifts, lost in clouds (poster + CSS drift)"),
 ("Offline / update bar", "A small paper tag slides up"),
 ("Settings toggles", "Tactile detents"),
 ("Toasts", "Slide in as small receipts"),
 ("Tooltips", "Fade and 4px rise"),
 ("Scrollbars / selection", "Peach selection, thin hairline scrollbar"),
 ("Tab title + favicon", "Progress dot and percentage while processing"),
 ("Page-top progress", "Thin peach line"),
 ("Phone bottom bar", "Springy active pill"),
 ("Sticky action bar", "Slides up when the first file lands"),
 ("Keyboard hints", "Keys press in on use"),
 ("Language switcher", "Labels flip"),
 ("Counters (everywhere)", "Odometer roll"),
 ("Privacy note", "Vault chip clicks shut when a file is processed locally"),
 ("Results (every tool)", "Receipt prints with tear edge; peach Download pops; line-drawn tick; copy/share confirm"),
 ("Drop zone (every file tool)", "Morphing pill: idle, release, file absorbed with weight and shadow, progress, tick; invalid file shakes with a plain reason; many files stack and fan"),
 ("Batch queue", "Files line up as a stack; each peels off when done"),
 ("Step trail (Add, Set up, Download)", "The trail draws to the next step"),
 ("Forms and options", "Odometer numbers, detented sliders, dial for quality"),
 ("Errors", "Plain sentence + gentle shake + retry; file never lost"),
 ("Welcome / first visit", "One-time paper tag explaining 'runs on your device'"),
 ("Share / copy link", "The link card slides out with a tick"),
 ("Recent files / history", "Cards stack on a little shelf"),
 ("Favourites", "Pin presses into the card"),
 ("Drag to reorder", "Lift with shadow, others make room with a spring"),
 ("Open with / handoff", "The file arrives as a paper sliding in"),
 ("Image editor", "Tools as a labelled rail; edits apply in place; saving prints a receipt"),
 ("PDF editor", "Caret blink on the line being edited; pages fan in the side strip"),
 ("Doc / sheet / slides editors", "Cell and line highlights settle; export prints a receipt"),
 ("Workflows", "Tool cards chain together with a drawing connector"),
 ("Compare view", "Two sheets slide to overlay, differences light up"),
 ("Chat with PDF / AI answers", "Answer types in; cited lines light in the document"),
 ("Read aloud", "Waveform under the spoken line"),
 ("Camera scan", "Corners lock on with a click"),
 ("Analytics dashboard (owner)", "Bars draw, totals roll"),
 ("Home world", "Live three.js on capable desktops; WebP stills (6-15 KB each) on phones, tablets, saveData and reduced motion"),
]

fams = ["pdf", "images", "data", "developer", "text", "design", "files", "utilities", "business", "social", "security", "media"]
rows, done = {f: [] for f in fams}, 0
for fam, slug, name, cat in tools:
    a = archetype(fam, slug, name)
    st = DONE.get(slug, "planned")
    done += st == "done"
    rows.setdefault(fam, []).append((slug, name, a, st))
sdone = sum(1 for s, _ in SURFACES if DONE.get("surface:" + s) == "done")
total = len(tools) + len(SURFACES)
out = [f"# Motion map\n\nGenerated by `scripts/motion-map.py` from the tool registry, so no tool is missed. Every tool gets a signature moment that mirrors what it does; tools that share an action share an archetype but get their own object and label.\n",
       f"**Coverage: {done + sdone} done of {total}** ({len(tools)} tools, {len(SURFACES)} surfaces). Light build for every row: {LIGHT}. Live WebGL only on the home page, on capable desktops.\n",
       "## Surfaces\n", "| Surface | Moment | Status |", "|---|---|---|"]
out += [f"| {s} | {m} | {DONE.get('surface:' + s, 'planned')} |" for s, m in SURFACES]
for f in fams:
    r = sorted(rows.get(f, []))
    out += [f"\n## {f.title()} ({len(r)})\n", "| Tool | Moment | Status |", "|---|---|---|"]
    out += [f"| {name} (`{slug}`) | {a} | {st} |" for slug, name, a, st in r]
open(os.path.join(ROOT, "docs", "motion-map.md"), "w").write("\n".join(out) + "\n")
print(f"tools {len(tools)}, surfaces {len(SURFACES)}, done {done + sdone}/{total}")
from collections import Counter
print(Counter(archetype(f, s, n) for f, s, n, _ in tools).most_common(8))

# AllKit: "The Desk" (12-06, restart from Aarav's jiro.build references)

Supersedes every earlier look (Ember & Paper, teal, 3D world, Studio). Tools, speed and accessibility rules stay.

References studied by eye (jiro.build):
- **Velto header**: white page, 0→100 loader on a hairline, mono caps nav, a curved 3D arc of bold poster cards.
- **Mymodz header**: cream grid paper with ruler ticks (px numbers) on the top edge, pill eyebrow, light serif headline on two staggered lines with an inline sticker between words, real desk objects scattered (polaroids, notebook, ruler, sticky notes) with handwritten captions, terracotta pill CTA, nav = small icon + mono caps label.
- **Mymodz about**: pill "OUR MANIFESTO", a big paragraph that fills word by word from grey to ink on scroll, one key word framed by a design-tool selection box with corner handles, a handwritten "trusted by" label.
- **Kade how-it-works**: mono eyebrow, two-weight headline ("**Sketch,** weeks 1–2."), short side copy, a big visual, tabs along the bottom with thin progress bars that advance step by step.
- **Offhand testimonial**: paper receipts in pastel colours pegged on a line, torn edges, mono print, star row, they sway.
- **Quotify** (locked preview): serif headline over large flat colour circles.

## Concept
AllKit is a maker's desk on grid paper. Files are paper objects you put on the desk; tools work on them in front of you; results come back as receipts. Light mode = the desk lamp is on. Dark mode = the lamp is off, the desk at night.
Uniform system, each section its own physical idea, told by scrolling (paper unfolding, notes peeling, receipts printing).

## Signature components (our own, physical, all keyboard-usable)
1. **Bulb switch** (theme): a bulb hanging on a cord from the header. Light mode: bulb lit (warm filament, soft cone of light on the page top). Dark: bulb off, glass grey. Click/Enter or pull the cord. Cross-fade 300ms; reduced motion = instant.
2. **Grid paper + rulers**: page background is fine grid paper; section tops carry a ruler with tick numbers (mono 10px).
3. **Sticky notes**: family/tool groups, slightly rotated, peel/fold open on hover/focus.
4. **Selection box**: a key word framed with corner handles (manifesto, tool titles).
5. **Receipts on a peg line**: results and "done today" examples (honestly labelled examples).
6. **Paper fold**: sections and cards enter by unfolding from a crease (rotateX from the fold line, two panels), transform/opacity only, never on the first screen (LCP).
7. **Polaroid / folded PDF / ruler / stamp** objects as SVG/CSS.

## Tokens
Light (lamp on): paper `#F4EFE4`, paper-2 `#EBE4D5`, card `#FFFDF8`, grid line `rgb(29 27 23 / .07)`, ink `#1D1B17`, ink-2 `#4D4840`, ink-3 `#6F685D`, line `rgb(29 27 23 / .12)`.
Dark (lamp off): desk `#16140F`, desk-2 `#1F1C16`, card `#26221B`, grid `rgb(244 239 228 / .06)`, ink `#F1EBDD`, ink-2 `#C9C1B1`, ink-3 `#9C9483`.
Accent (one): terracotta `#C4532F` fill with white text (AA), `#E06A48` for large marks, dark mode `#EF8A66` marks.
Sticky pastels (objects only, never text-on-colour below 4.5:1): butter `#F6E39B`, rose `#F3C4CD`, sky `#BCD6EC`, peach `#F7C9A8`. NO green, NO purple.
Radii: notes 4px, cards 16px, pills 999px. Shadows: paper `0 1px 0 rgb(0 0 0/.06), 0 12px 24px -12px rgb(29 27 23/.35)`.

## Type
Display: Instrument Serif (regular + italic), light feel, 64–112px, tracking -0.02em. UI/body: Inter Tight 15–16px. Labels/nav: Geist Mono 11px caps +.08em. Handwriting captions: Caveat (captions on objects only).

## Home order
1. Header (logo, icon+mono nav, search pill, bulb).
2. Desk hero: ruler, pill eyebrow, two-line staggered serif headline with an inline sticker, lede, terracotta "Choose a file" + search, scattered file objects with handwritten captions. Tools first: CTA + search above the fold.
3. Poster arc: the 12 families as bold poster cards on a curved 3D arc, turning with scroll.
4. Manifesto: word-by-word ink fill, "your device" in a selection box.
5. How it works (Kade): three steps, two-weight headline, live mini tool demo per step, tabs with progress.
6. Tool board: sticky notes per family that fold open to their tools (the directory).
7. Receipts line: examples of finished jobs pegged on a line.
8. Footer: big wordmark on grid paper with ruler.

## Tool pages
Grid paper title strip with ruler and selection-box title, drop zone as a paper tray, settings as a clipboard card, result as a receipt on a peg, steps as Kade tabs (static), related tools as sticky notes. No WebGL, LCP = server text, no first-screen fades.

## Rules
Accessibility WCAG 2.2 AA, 44px targets, visible focus, reduced motion = no folds/scrubs. Speed: keep live tool pages 90+ (see memory speed-lessons). No slop: no glow except the bulb's own light, no gradient text, no emoji, no generic three-card grids.

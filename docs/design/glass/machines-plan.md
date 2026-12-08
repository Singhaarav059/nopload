# Machines for every tool: plan

Every AllKit tool shows a small code-built machine while it works. We don't hand-build 630 machines. We build **one machine per action type (40)**, give each a **material skin per medium (7)**, and feed it **the tool's own labels, formats, numbers and family colour**. Together these make each tool's machine its own.

The counts come from `tools/actions.py`. It reads every `slug:` in `src/lib/tools.ts` and `src/lib/kit/*.ts` (607 slugs today) and sorts each into the first action that fits. Run it again after adding tools: `python3 docs/design/glass/tools/actions.py`.

The 8 machines that exist (`m/*.js`, shown in `machines.html`) are marked ●. The rest are concepts for the same system.

## Action types

| # | Action | Tools | Example slugs | Machine concept (what physically happens) | Readout |
|---|---|---|---|---|---|
| 1 | Compress ● | 14 | compress-pdf, image-compressor, js-minifier, gif-optimizer | **Bench press**: the platen comes down and the loose stack squeezes flat; the minifier skin presses a ribbon of code tight | size falls, −% tag |
| 2 | Merge ● | 16 | merge-pdf, audio-joiner, combine-images, csv-merge-files | **Jogger tray + binder clip**: items drop in, square up, a clip snaps shut (audio skin: tape splicer joins reels) | files n/N → 1 |
| 3 | Split ● | 13 | split-pdf, file-splitter, gif-to-frames, csv-split-file | **Trimmer rail**: the rail lands, the cutter runs the line, the halves part (frames skin: a film strip is snipped) | ranges per part |
| 4 | Extract | 18 | extract-pages, extract-audio-from-video, extract-emails, palette-from-image | **Tweezers + specimen tray**: the arm picks the matching items out of the source and lays them in a tray | found count |
| 5 | Cut out ● | 6 | remove-background, green-screen-remover, signature-cleaner | **Loupe lift**: the lens sweeps, the background turns to dust, the subject rises onto a checkerboard | PNG · transparent |
| 6 | Remove | 11 | remove-pages, remove-blank-pages, remove-empty-lines, emoji-remover | **Sorting gate**: items ride a belt; a flap kicks the unwanted ones into a bin | removed n |
| 7 | Reorder | 10 | organize-pdf, reverse-pdf, sort-lines, shuffle-lines | **Card sorter**: cards fan out, swap positions on rails, restack | new order |
| 8 | Rotate/flip | 8 | rotate-pdf, flip-image, mirror-image, rotate-video | **Turntable**: the sheet sits on a detented dial that clicks 90° (flip skin: a hinge turns it over) | angle |
| 9 | Crop/trim | 10 | crop-image, crop-pdf, video-trimmer, audio-trimmer | **Corner guides + rule**: four L-guides close in, a blade trims the margin (media: in/out handles on a tape) | new size / duration |
| 10 | Resize | 16 | image-resizer, ai-image-upscaler, passport-photo-maker, favicon-generator | **Pantograph**: linked arms trace the original and draw it larger or smaller | W × H |
| 11 | Render to image ● | 7 | pdf-to-jpg, code-to-image, og-image-generator, quote-card-maker | **Photo printer**: each page feeds out as a print, develops, tears off onto the pile | page n/N → JPG |
| 12 | Assemble to PDF | 9 | jpg-to-pdf, word-to-pdf, scan-to-pdf, html-to-pdf | **Bookbinder**: loose pages slide in, the spine is stitched, a cover closes | pages bound |
| 13 | PDF to office | 6 | pdf-to-word, pdf-to-excel, pdf-to-powerpoint | **Typesetter's case**: the page breaks into blocks that drop into labelled drawers (paragraph, table, slide) | blocks kept |
| 14 | Convert ● | 39 | image-converter, audio-converter, csv-to-json, video-converter | **Split-flap board**: the format code clatters from JPG to PNG while the item waits; its look changes on exit | FROM → TO |
| 15 | Encode/decode | 37 | base64, url-encoder, morse-code, binary-converter | **Cipher wheel**: two rings turn and each character passes through the gap re-cut | chars n |
| 16 | Redact/scrub | 9 | redact-pdf, exif-remover, sanitize-pdf, url-cleaner | **Roller stamp**: an ink roller blacks out the marked lines; the scrub skin is a squeegee wiping metadata tags off | items cleared |
| 17 | Protect ● | 3 | protect-pdf, encrypt-file, encrypt-text | **Vault**: the file drops through the slot, the dial dials its code, the bolts throw | AES-256 · locked |
| 18 | Unlock / repair | 4 | unlock-pdf, decrypt-file, repair-pdf | **Locksmith**: a key turns and the bolts draw back (repair skin: a press flattens a torn page and tapes it) | unlocked |
| 19 | Verify | 12 | verify-pdf-signature, json-validator, password-strength-checker, contrast-checker | **Inspection gauge**: a feeler arm runs the item and the needle settles in a pass/fail band | pass / n issues |
| 20 | Sign/stamp | 10 | sign-pdf, add-watermark, add-page-numbers, bates-numbering | **Rubber stamp / pen plotter**: the arm inks and stamps every page in turn, or the plotter writes the signature | stamped n/N |
| 21 | Read (OCR) ● | 4 | ocr-pdf, qr-scanner, image-caption, search-in-pdf | **Flatbed scanner**: the light bar sweeps; lines lift off and type into the text card | lines · confidence |
| 22 | Speak/listen | 3 | text-to-speech, read-pdf-aloud, voice-recorder | **Gramophone horn + needle**: text tape feeds under the needle and a waveform flows out of the horn | mm:ss |
| 23 | AI assist | 3 | summarize-pdf, translate-pdf, chat-with-pdf | **Distiller**: pages drop into a glass still and a short slip of text condenses out | words in → out |
| 24 | Compose/edit | 27 | edit-pdf, image-editor, add-text-to-image, burn-subtitles | **Drafting table**: a parallel rule slides and the pen adds the new layer to the item | layers |
| 25 | Calculate | 58 | emi-calculator, bmi-calculator, percentage-calculator, unit-converter | **Mechanical adding machine**: number wheels roll, the crank turns, the paper tape prints the result | the result |
| 26 | Time | 14 | timer, stopwatch, timezone-converter, unix-timestamp | **Flip clock / chronograph**: real time on flaps; converters turn a dual-face dial | hh:mm:ss |
| 27 | Hash | 5 | file-hash, hash-generator, hmac-generator, file-checksum | **Meat grinder → fingerprint**: the file is fed in and a fingerprint card is embossed | first 8 hex |
| 28 | Compare | 6 | compare-pdf, text-diff, json-diff, compare-images | **Light table**: two sheets slide over each other on a lit glass and the differences glow | changes n |
| 29 | Count/measure | 23 | character-counter, csv-analyzer, image-histogram, file-size-analyzer | **Tally counter + tape measure**: a clicker counts as items pass under a measuring tape | count / size |
| 30 | Inspect | 24 | file-inspector, exif-viewer, font-inspector, audio-info | **Jeweller's loupe on a tray**: the item turns under a loupe and the spec tags pop out | key facts |
| 31 | Make codes | 10 | qr-generator, barcode-generator, wifi-qr, upi-qr | **Punch press**: the head punches the module grid into a card, row by row | type · size |
| 32 | Make random/IDs | 29 | password-generator, uuid-generator, dice-roller, mock-data-generator | **Lottery tumbler**: lettered balls tumble and drop into the slot in sequence | the value |
| 33 | Record | 4 | screen-recorder, webcam-recorder, webcam-photo | **Film camera**: the reel turns, the REC lamp breathes, the frame counter ticks | mm:ss |
| 34 | Retime media | 13 | video-speed-changer, audio-tempo-changer, reverse-video, loop-video | **Tape deck**: the capstan speeds up, slows down or reverses; a loop skin threads the tape back on itself | 1.5× / rev |
| 35 | Tone/filter | 29 | adjust-image, grayscale-image, blur-image, apply-lut | **Darkroom enlarger**: a filter disc turns into the beam and the print below takes on the look | filter name |
| 36 | Sound synth | 8 | tone-generator, metronome, waveform-generator, binaural-beats | **Oscillator panel**: knobs turn, the scope draws the wave (metronome: a pendulum) | Hz / BPM |
| 37 | Format code | 25 | json-formatter, sql-formatter, case-converter, line-numbers | **Type compositor**: jumbled sorts are combed into tidy lines in a composing stick | lines |
| 38 | Build snippet | 13 | curl-generator, utm-builder, gitignore-generator, http-client | **Label maker**: dial in the parts, squeeze, an embossed strip of code comes out | chars |
| 39 | Design generator | 30 | gradient-generator, box-shadow-generator, palette-generator, css-grid-generator | **Paint mixer**: tins pour into a swatch card that sets into the result (CSS skin: a style card) | value copied |
| 40 | Archive | 3 | zip-creator, zip-extractor, zip-viewer | **Vacuum sealer**: files go into a pouch, the air is drawn out, the bag seals (extract: the bag is cut open) | files · ratio |

The 11 `*-tools` hub pages show their family's folder, not a machine. Seven slugs fall into no rule yet (csv-chart, csv-cleaner, csv-duplicates, csv-missing, duplicate-file-finder, markdown-preview, pdf-extras). Each joins its nearest action: Compose, Redact, Remove, Count, Compare, Compose and Inspect respectively.

## How one machine becomes 630

A machine is `M.def(action, {css, html, init, render(p)})`; the page mounts it with the tool's data. Five things vary per tool:

1. **Skin, by the medium being worked on** (from `tool.family` and its `accept`/`out` types). The same press squeezes:
   - **Paper** (PDF, Office): white sheets with ruled lines and a header bar.
   - **Photo** (Images): bordered prints with a gradient scene.
   - **Film** (Video, GIF): a sprocketed strip of frames.
   - **Tape** (Audio): a reel ribbon with a waveform printed on it.
   - **Cards** (Data: CSV, JSON, SQL): punched index cards with cells.
   - **Type** (Text, Developer): slugs of type or a printed ribbon of code.
   - **Token** (Security, Utilities): an embossed metal tag.

   Each skin is one CSS class over shared parts (`.pg`, `.ln`). That's about 150 bytes per skin, and every machine takes all seven.
2. **Labels.** The LCD and tags show the tool's real input and output formats (`PDF → JPG`, `CSV → JSON`, `HEIC → PNG`). They also show its real numbers: size before and after, page counts, the code that was dialled. LCD text is format codes and digits, so it needs no translation. Tags use the tool's existing i18n strings.
3. **Colour.** `--ac` takes the family accent: PDF tangerine, Images coral, Media sky, Text ochre, Data cobalt, Design rose, Files sand, Developer and Security navy. It colours the status lamp, the platen strip, button caps, the light inside the bay and the porthole glow. The machine body stays neutral metal and graphite, so every family's machines read as one product line.
4. **Options drive the motion.** The tool's settings change what the machine does:
   - Compress strength sets how far the press goes down.
   - Split mode sets how many cuts the rail makes, and where.
   - Rotate angle sets the detent count.
   - Speed ×N sets the capstan speed.
   - Target KB sets the counter's stop value.
   - Batch size sets how many items queue on the infeed.

   These are `render(p, opts)` parameters, not new code.
5. **Progress is real.** The worker's progress events set `m.set(p)`, so the machine shows the actual job. Before any file is dropped, the machine loops as a demo. When the job finishes it holds at `p = 1` and shows the result tag.

So each slug maps to an action, a skin, labels, a colour and its options, all from data the registry already holds. Two tools with the same action still look different. Compress PDF presses paper and reads `4.82 → 1.21 MB`. JS minifier presses a ribbon of code and reads `38.2 → 11.7 KB`. GIF optimizer presses a film strip and reads frames and colours.

## Wiring (when it is built into the site)

- `src/lib/machines/` holds one module per action (≈1.5–2 KB gzip each, measured in `machines.html`) plus `core` (1.8 KB). It loads only the action a page needs, lazily, after the tool's UI.
- `machineFor(tool)` holds the slug and family → action map from `tools/actions.py`. It lives next to `iconfor.ts` and is generated, not hand-kept.
- There is one `requestAnimationFrame` for all machines on a page. Only `transform`, `opacity` and `clip-path` are animated. There are no filters on moving parts and no images; everything is CSS gradients and shadows.
- With reduced motion, the machine draws one still at its finished state (`still` per machine). The progress bar and result tag still update.
- On phones the machine is drawn at 0.8× inside the tool's dock, and its bay has no backdrop-filter. That keeps the two-glass-layer budget for the header and the tool panel.
- Testing: a Playwright check mounts every action with every skin at `p = 0, .5, 1`, then screenshots and asserts that nothing overflows 320 × 220.

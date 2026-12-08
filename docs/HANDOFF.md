# Continuation handoff (2026-12-07)

Repo: `/Users/aarav/Claude/Projects/nopload-combined`, branch `main` only (no `combined` any more). Push main after each step; Cloudflare builds each SHA once.

Site: AllKit (https://allkit.site). It has about 630 in-browser file tools in 32 languages. Built with Next 16 as a static export; before writing Next code, read `node_modules/next/dist/docs/`.

## Rules the owner (Aarav) has set
- **Tone:** JARVIS: calm, dry, short replies. Act, then report. Ask only when the choice is his or the step is hard to undo. Full text in `~/.claude/CLAUDE.md`.
- **Design:**
  - Navy `#1F2B4D` on white, surface `#F4F4F2`, tangerine `#F7941D` as the accent (navy text on it). Dark mode: `#05070A` and `#10141C`.
  - No green anywhere.
  - Decoration is stickers plus marker strokes (`src/components/home2/Stickers.tsx`). No line-art stick figures. Generated textures are satin, never noisy.
  - Tools stay in focus: "minimal" never means hiding tools.
  - No empty areas and no overlapping text. The footer is compact and at the bottom.
- **Process:**
  - When he says "minor tweaking" or "not up to the mark", stop polishing. Show 2–3 full-size layout concepts, let him pick, then rebuild.
  - He wants proper rebuilds, not small tweaks.
- **Speed:** tool pages must score 90+ in Lighthouse with LCP < 2.5 s. No WebGL on tool pages. Home's ToolIndex stays SSR (the appshell test needs it).
- **Secrets and links:**
  - The analytics token is in `~/.allkit-stats-token`; never print it.
  - The coffee link is exactly `https://buymeacoffee.com/Singhaarav059`.
- **Git:**
  - Never commit `tests/.probe/` or `docs/qa/`.
  - Never run `kit-i18n prune`.
  - Commit messages end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- **Usage:**
  - Keep the main chat small.
  - Use at most 3 subagents, in worktrees (`isolation: worktree`).
  - Use sonnet for translation and mechanical work.
  - Worktrees need `npm ci`; a symlinked node_modules breaks Turbopack.

## Build, serve, test
```bash
npm run -s build:static            # → out/
node scripts/serve-static.mjs      # serves out/ on :3202 (no gzip)
export CHROME_PATH="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
node tests/e2e/<suite>.mjs chromium
node tests/a11y.mjs
npx tsc --noEmit -p . && npx eslint <files>
```
- **Key suites:** retype, shot-editor (the Screenshot Editor, `docs/editors/screenshot-editor.md`), textedit, editcontent, sheet-feel, sheet-editor, doc-editor, slides-editor, phone-editor, convert-all, converters, pdf-convert, images, kit-batch, home-goals, appshell, dialogs.
- **Known local failures:**
  - Firefox won't launch on this Mac.
  - The WebKit "More is a modal… focus back" test fails because WebKit doesn't focus a clicked button.
  - `options.mjs` has 3 old failures: 2 invoice-logo tests, plus Quality folded inside a closed section.
- **Whole-site sweep (uncommitted probes):**
  - `node tests/.probe/sweep.mjs 1440` and `… 390` write `tests/.probe/sweep-<w>.json`, which lists overflow, overlapping text and clipped buttons.
  - Remaining hits are false positives: tables and editor toolbars that scroll inside their own box.
  - `tests/.probe/shotlist.mjs <w> out.png /en/a@scrollY …` makes a contact sheet.

## Done in this session (all on main)
- **Home v3** (his pick, "A hero + B bento"): big search hero (`HeroSearch.tsx`), goal chips and family tiles, then a bento with the navy drop tray. The tray lists its tools under the file card.
- **Tool pages:**
  - Bento layout: the tool sits on a navy field, with tiles beside it.
  - Full editors get `tp-wide tp-bare` (whole width, no frame). Two-input tools get `tp-wide` (whole width, frame kept). See `src/components/kit/KitPages.tsx` (`WIDE`) and `ed/fit.ts`, which no longer breaks out of the column.
- **Back button:** every tool's working and result view has "← Back" (`StepTrail` `onBack`, key `ws.back` in all 32 languages). The PDF editor confirms before discarding edits.
- **Loading state:** a skeleton of the tool shows while its code loads (`.kw-skel` / `.kw-shell`).
- **Sweep fixes:** 404 page (gutter, long and CJK titles), licences list, HTTP client on phones, countdown spacing, family search bar. The results bar's ZIP options are folded.
- **Text editing rebuilt** (merged from an agent):
  - In-house line finder `src/lib/kit/lib/textfind.ts`, with Tesseract reading one line at a time.
  - `textmatch.ts` matches size, colour and font from the line's own letters.
  - Selection stays stable in the image editor (`image-editor/*`).
  - The PDF editor (replaced 12-08, see `docs/editors/pdf-editor.md`) now types in the PDF's own font through `src/lib/pdf/edit/`; scanned pages still use the line finder (`scanedit.ts`).
  - Test: `tests/e2e/retype.mjs`.
- **Spreadsheet editor rebuilt** (SheetEditor + shared `ed/`):
  - Gliding selection, fill handle, resize with auto-fit, Excel/Sheets clipboard, right-click menus.
  - Sheet tabs can be dragged to reorder. Charts sit on the sheet. Freeze works.
  - One-row toolbar with a More menu and tooltips. The grid is dark in dark mode. Shared with Doc and Slides.
  - Test: `tests/e2e/sheet-feel.mjs`.
- **Converters:**
  - One From→To window per family (`image-converter`, `data-converter`, `text-format-converter`, `media-converter`). Old slugs open preset to their pair, and `?from=&to=` works.
  - New formats are hand-written in `src/lib/kit/lib/rawimg.ts` and `docout.ts`.
  - Test: `tests/e2e/convert-all.mjs`.
- **Translations:** 121 new strings translated in all 31 other languages. `kit-i18n check` exits 1 only because of 27 unused phrases (leave them).

## Done in the follow-up session (2026-12-07)
- **One worker script** (`src/lib/worker.ts`, a job name per message). Turbopack starts every worker from one file and tells them apart by the URL's #fragment; Chrome can give a second worker the first one's fragment, so two kinds of worker on one page answered for each other. Never add another `new Worker(new URL(…))` entry: add a job there.
- **Line finder off the page:** `textfind.ts` (pixels) runs in that worker; `textread.ts` reads the lines.
- **Spreadsheet:** Enter/Tab walk a chosen range; Ctrl/⌘+click adds ranges (style, clear, totals and deleting rows/columns act on all of them; copy, paste, fill and insert act on the last one); the formula bar takes several lines and grows over the grid.
- **Slides:** the shared palette (`ed/Swatch.tsx`) replaces the native colour pickers.
- **Speed (local build, brotli, mobile Lighthouse medians):** home 95, merge-pdf 98, spreadsheet 94, image-converter 99, text-format-converter 99 (was 83, LCP 4.6 s), json-formatter 99. Text tools draw their sample in the HTML; full editors keep one skeleton at full size; on phones a text tool's settings show once the first result is in.
- **Dark mode on the converters:** checked, no light panels.
- **404 note** in all 32 languages; **CSS Filter preview** no longer runs under the CSS card.

**Text editing, second pass (2026-12-07):**
- **(Old editor, replaced 12-08 by `src/components/pdfedit/`.) PDF editor, words on their own:** colour and bold apply to the chosen words (`marks` on a paragraph, `src/lib/pdf/marks.ts`; saved by `paintMarks` in `objects.ts`, which cuts only the affected text objects). Bold is an outline in the same font, so nothing moves. Size and alignment stay paragraph-wide. With nothing chosen, both apply to the whole paragraph.
- **PDF editor:** the old text no longer shows through while typing (each letter used to restart the preview).
- **Small print:** faint letters are kept, the gap under an i's dot is restored, and capitals under 11 px are read three ways with a vote per word (`textfind.ts`, `textread.ts`).
- **Turned text** in the image editor: found at any angle, sideways and upside down, read line by line and retyped at its angle (`cutTurned`, `turnsOf`). The whole-page reader is now only for pictures where no line is found. Scanned PDF pages still use it when turned or skewed.
- **Bold headings at 2× and 3×** no longer lose letters.
- **Image editor:** a line whose look was matched between two keystrokes could become two layers and lose letters; fixed (`became` in `image-editor/Editor.tsx`).

**Decided (Aarav, 2026-12-07):** jpg-to-pdf and pdf-to-jpg stay separate tools; don't fold them into Convert Images.

## Open items, in order
1. ~~Live Lighthouse~~ done 12-07 (mobile, live): home 93 (LCP 2.6 s, just over target), merge-pdf 94, spreadsheet-editor 93, image-converter 95, text-format-converter 96, json-formatter 96; CLS ≈ 0 everywhere. Home LCP needs 0.1 s.
2. **`tests/e2e/ai-images.mjs` is out of date:** its 5 remover tests look for the old settings panel; the remover has its own screen (`CutoutRefine.tsx`) and works.
3. **Text editing gaps:**
   - Text under 10 px at 1× still misreads now and then; Arial's I and l are the same shape, so "Illegal" can read "lllegal".
   - A scanned PDF page's lines are styled whole, not by the word.
4. **Formats not possible yet:** HEIC out, traced SVG, TOML in, AVI out, fonts. Add them only if an encoder or library appears.
5. **Test in Firefox and WebKit** (on another machine or in CI) for editors and converters.
6. **`sheet-feel`** fails now and then on a busy Mac (scroll frame times, tab drag); passes on a quiet one.
7. **Clean-up:** the finished agent worktrees in `../pdf-tools/.claude/worktrees/` (branches `worktree-agent-*`, all merged) can be removed.

## Memory
The project memory is in `~/.claude/projects/-Users-aarav-Claude-Projects-pdf-tools/memory/` (index in `MEMORY.md`). On another account it won't load automatically, so read this file plus `MEMORY.md` first.

## Editors rebuilt from scratch (2026-12-09, on main)
- **Screenshot & Image Editor** (`imageeditor`): `src/components/kit/custom/Shot.tsx` + `shot/`, vision in `src/lib/kit/lib/shot-vision.ts` (worker job `shot`). Design + research: `docs/editors/screenshot-editor.md`. Test: `tests/e2e/shot-editor.mjs` (23). The old ImageEditor, areas.ts, textmatch.ts and image-editor.mjs are gone.
- **Edit PDF** (`edit`): engine in `src/lib/pdf/edit/` (worker job `pdfedit`, incremental saves, borrowed glyphs), UI in `src/components/pdfedit/`. Design + research: `docs/editors/pdf-editor.md`. Tests: `tests/e2e/pdf-editor.mjs` (12) + the engine suite.
- Open: Arabic / CJK / vertical retype uses a stand-in font; built accents are TrueType-only; text matching checked in Chrome only; translations are machine-made (native check for sw, mr, te, ta, bn, ur, fa).

# Continuation handoff (2026-12-07)

Repo: `/Users/aarav/Claude/Projects/nopload-combined`, branch `main` only (no `combined` any more). `origin/main` is `dc9ebf25`. Push main after each step; Cloudflare builds each SHA once.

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
- **Key suites:** retype, image-editor, textedit, editcontent, sheet-feel, sheet-editor, doc-editor, slides-editor, phone-editor, convert-all, converters, pdf-convert, images, kit-batch, home-goals, appshell, dialogs.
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
  - The PDF editor types in the PDF's embedded font (`pagefonts.ts`, `ContentLayer.tsx`), and scanned pages use the line finder (`scanedit.ts`).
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

## Open items, in order
1. **Ask Aarav (pending):** should jpg-to-pdf and pdf-to-jpg be folded into Convert Images? They are separate today because they are main PDF tools with 32-language localized slugs and richer options; their From/To bar hands off to Convert Images.
2. **Re-check speed:** run live Lighthouse on home, a tool page, an editor and a converter. Command: `npx lighthouse https://allkit.site/en/... --chrome-flags="--headless=new --host-resolver-rules='MAP allkit.site 104.21.48.198'"`. The text family now pulls in the PDF-extras module.
3. **Check dark mode on the new converters.** The agent's dark screenshots rendered light.
4. **Spreadsheet gaps:**
   - Enter and Tab should walk through a selected range.
   - Ctrl+click should allow several ranges.
   - The formula bar should be multiline.
   - Slides should use palettes instead of native colour pickers.
5. **Text editing gaps:**
   - 10 px light-grey text misreads at 1×.
   - The line finder runs on the main thread (1–2 s on 4K): move it to a worker.
   - Rotated text still uses the old whole-page reader.
   - The PDF editor styles a whole paragraph, not the selected word.
6. **Formats not possible yet:** HEIC out, traced SVG, TOML in, AVI out, fonts. Add them only if an encoder or library appears.
7. **Test in Firefox and WebKit** (on another machine or in CI) for editors and converters.
8. **Small layout items:**
   - The CSS Filter Generator preview runs slightly under the CSS card on narrow screens.
   - The handwritten 404 note ("this file wandered off") is English in every language.
9. **Clean-up:** the finished agent worktrees in `../pdf-tools/.claude/worktrees/` (branches `worktree-agent-*`, all merged) can be removed.

## Memory
The project memory is in `~/.claude/projects/-Users-aarav-Claude-Projects-pdf-tools/memory/` (index in `MEMORY.md`). On another account it won't load automatically, so read this file plus `MEMORY.md` first.

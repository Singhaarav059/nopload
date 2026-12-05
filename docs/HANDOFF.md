# Continuation handoff (2026-12-05)

Repo: `combined` in this checkout (`/Users/aarav/Claude/Projects/nopload-combined`). `origin/main` = `origin/combined` = 733f4317 at the time of writing. Push main first (`git push origin combined:main`), then combined. Cloudflare builds each SHA once.

## Keep usage down (measured 12-05)
- The main chat was the drain: 389M weighted tokens, against 160M for all 54 subagents. Every call re-read about 250k tokens of context.
- Keep the chat short. Start a fresh one past about 150k tokens.
- Run at most 3 subagents, and use sonnet for translation and mechanical work.
- Merge in batches, and run the full tests once at the end.

## Done and live
- QA report fixes (A–E), first-party analytics, and docs/UNIQUE.md (687 tools, 40 ★ items in 13 batches).
- Layout audit script: `tests/audit/layout-audit.mjs`. Its findings doc (docs/LAYOUT-AUDIT.md) was not written yet: run the script against `out/` to get it.
- Kit run-time wording is complete in 14 locales: ca de es fr id it ms nl pl pt ru vi zh-cn zh-tw.
- Analytics dashboard: https://allkit.site/admin/stats. The token is in `~/.allkit-stats-token` (never print it). To rotate, set `STATS_TOKEN_SHA256`.

## Left to do, in order
1. **Translate the remaining kit phrases:** 1,358 phrases × 17 locales (ar bg bn el fa hi ja ko mr sv sw ta te th tr uk ur), plus the en-only list from `node scripts/kit-i18n.mjs todo`. Method: `kit-i18n todo` → translate the JSON (sonnet) → `kit-i18n merge` → `kit-i18n check`.
   - **Already running (started 12-05 afternoon):** 3 sonnet agents in worktrees, committing one locale at a time as `Kit run-time wording: <locale>`.
   - Find their branches with `git log --all --oneline --grep='Kit run-time wording: ' | head -20`.
   - Merge whatever locales landed, then do only the remaining ones.
2. **Finish the unfinished editor branches** (each branch is `worktree-agent-<id>`; the worktrees are in `../pdf-tools/.claude/worktrees/agent-<id>`):
   - `ae9502c7c14d1499d`, Image Editor full rebuild (+2.9k lines). **18 tsc errors** in ImageEditor.tsx and image-editor/Editor.tsx. Fix these first.
   - `a123132986ede3fcf`, Edit PDF: in-place edits and one-screen layout. tsc clean, but unfinished.
   - `a516312e249dadb0d`, other editors: rich options and one screen. tsc clean, but unfinished.
   - Acceptance criteria (see memory feedback-edit-in-place-one-screen):
     - Nothing moves on select (CLS ≈ 0), and edits look original.
     - Core controls fit inside 1000x650 with docked panels.
     - Phone 360x700 uses a bottom sheet.
3. **Uniqueness batches** (docs/UNIQUE.md "Build order"):
   - WIP branches: 3 `ae569393f2d60f2f0`, 7 `a2e24b903b625dd77`, 12a `a3fd1f4ac3a73f431`, 12b `a4f735cbf0d8eece7`.
   - No work saved: 1, 2, 5, 6, 8, 10.
   - Not started: 4 (Editor.tsx), 9 (PhotoEditor/ImageRedact) and 11 (CsvStudio). These wait for the editor branches.
   - The nine "PageProps/LayoutProps/RouteContext" tsc errors in these worktrees are only Next's generated types. Run `next build` or typegen there, or ignore them.
4. After merging:
   - Run `kit-i18n scan`, then translate the new phrases.
   - Fix the layout-audit findings tool by tool.
   - Run `npm run -s build:static` and all the suites, then push.
   - Report one line per group.

## Rules that still apply
- No new npm deps.
- Keep docs/qa/ and tests/.probe/ out of commits.
- Buy Me a Coffee link must be exactly https://buymeacoffee.com/Singhaarav059.
- Commits end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

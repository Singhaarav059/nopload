# Text phone witnesses: Join Lines and Remove Duplicate Lines

Exact baseline `2aaad5a8e3c9ee1955e6a41eb4bbfafafa3f320e`, immutable preview `65fe146f.nopload.pages.dev`. [Exact Kit UI coverage run](https://github.com/Singhaarav059/nopload/actions/runs/50039242355) recorded 83 phone Text routes per engine. Join Lines (18 planned) and Remove Duplicate Lines (13 planned) were both default-workflow only with zero named focused phone witnesses. The pre-fix `src/lib/kit/text.ts` blob was identical on examined draft `c654228d`.

- **Join Lines:** Chromium and WebKit native baseline TXT wrote a trailing Windows path backslash immediately before a closing quote and the wrapped result could not round-trip. The isolated correction doubles literal backslashes inside quoted items before escaping the selected quote, but does not change unquoted joining or Split. A regular quoted Unicode/NBSP fixture remained intact. Fresh native TXT exports for double quotes, single quotes and backticks preserved leading/middle/trailing backslashes, embedded relevant quotes and Unicode. The double-quoted safe fixture was parsed with JSON.parse and the other two with a small non-evaluating quoted-list decoder. This checks the tool's backslash escape convention, not a CSV/XML/JavaScript template serializer or arbitrary control characters. Raw output and Split with deliberate blank/space retention also passed both engines.
- **Remove Duplicate Lines:** Case/edge-whitespace insensitivity retained the original first or last spelling as selected; unique-only plus report showed exactly 6 original, 1 retained, 5 removed, and both Café and Japanese duplicate frequency rows. Exact native downloaded retained payload was `unique` in each browser. No code changes for this tool.

These are 12 unique mounted output/wire witnesses per engine at 390×850, Chromium 156.0.8078.4 and Playwright WebKit 27.2. Evidence combines baseline and attested source-equivalent overlay on exact immutable preview bytes; no hosted candidate or physical-device claim. WebKit quote exports use one download per fresh context to avoid repeated same-name download event interference. Other separators, script-dependent case folding and large input coverage remain open.

```sh
BASE_URL=https://<preview> node tests/qa/text-line-native-outputs.mjs chromium webkit
```

# Jam compliance: OpenGame Game Jam #1

Rules: https://opengame.io/rules (version read on 2026-12-08). Entries open 18 Nov 2026, close 18 Dec 2026, 11:59 pm PT
(19 Dec 2026, 07:59 UTC). The checks below run with `npm run check:jam` and as part of `npm test`.

## Dates and origin

| Fact | Evidence |
| --- | --- |
| The jam opened before this repository existed | Jam opens 2026-11-18. First commit `cc9c9f1` is dated 2026-12-08 10:15 UTC. |
| One root commit, history never rewritten | `git rev-list --max-parents=0 HEAD` returns one commit. Commit dates are the real dates they were made. |
| Every commit is inside the jam window | `check-jam` fails if any commit is before 2026-11-18 or after the close. |
| Some code predates the jam | General-purpose engine modules from the author's earlier project were imported in commit `f8b5249`. The list and the reasons are in `docs/import-report.md`. No gameplay, levels, enemies, progression or art were imported. |
| Dated planning evidence | `.kiro/steering/` and `.kiro/specs/last-broadcast-core/`, all dated 2026-12-08 or later. |

Section 06 allows general-purpose code, shaders and a person's own engine pieces, and bans pre-existing games, levels and finished systems.
This repository follows that line, and says so in CREDITS.md and the in-game About screen.

## Requirements

| Rule | How it is met | Checked by |
| --- | --- | --- |
| Desktop browser, keyboard and mouse complete, gamepad optional | `src/game/input.ts`: no touch path. Every action has a key. | review by playing |
| Resizes with the window | `GameView.resize` on every `resize` event, full-window canvas, no letterbox | `scripts/smoke.mjs` (1366x768), review at the 5 sizes |
| Static build, `index.html` at root, base `./` | `vite.config.ts` | `check-jam`, `opengame check` |
| three.js bundled, no CDN, no bare imports | `three` from npm | `scripts/check-dist.mjs` |
| No alert, confirm or prompt | none in the code | `check-dist`, `check-jam` |
| https and wss only | the only network calls are the OpenGame SDK and same-origin files | `check-dist` |
| First frame without network | no network is needed to draw; models and audio load after | `scripts/smoke.mjs` records external requests (none) |
| No login, no email wall | no sign-in code | `check-jam` |
| No ads, tracking, payments, tips, crypto | none present | `check-jam`, `check-dist` |
| No API keys in the build | keys live in `.env` (git-ignored), read only by `tools/` | `check-dist` scans `dist/` for key patterns and `.env` values; a pre-commit hook blocks `.env` |
| Every asset owned or licensed | `CREDITS.md` lists each asset, tool, licence and date | `check-jam` (row for every shipped model) |
| A complete game | hub, raid, win and lose, run summary, upgrades, three frequencies | playtest |
| Performance targets (under 50 MB, 10 s, 45 fps, 1.2 GB) | first download under 1 MB; models and audio are lazy | `opengame check`, Phase 6 report |

## Things only the author can confirm

- You are 18 or older, entering as an individual in your own name, from an eligible country, with one account.
- Your Meshy plan allows commercial use of API output. Your ElevenLabs plan allows use of generated audio in a free browser game.
- You will not enter more than two games.
- The sponsor tracks (Meshy, ElevenLabs) may ask for the email on your sponsor account, and Meshy may ask for a link to your post on X.

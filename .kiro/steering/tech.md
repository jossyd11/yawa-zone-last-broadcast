# Tech (2026-12-08)

- three.js from npm, bundled by Vite. `base: './'`. No CDN. No bare imports in output. No alert/confirm/prompt.
- TypeScript strict. Tests with vitest (`npm test`). `npm run build` ends with `scripts/check-dist.mjs` (key-pattern grep over dist/).
- OpenGame: `@opengamehq/sdk`, used only through `src/platform/og.ts`. The game must run when the SDK is absent.
- Generation tools live in `tools/` and read keys from `.env` (git-ignored). Generated outputs are committed as static files; the game never calls a generation API at runtime.
- Service worker: not used. docs.opengame.io/reference/runtimes.md makes it optional, OpenGame serves the page itself, and `opengame dev` cannot test it. Caching would gain little and add risk.
- Budgets: first download under 50 MB (target under 8 MB), playable under 10 s, 60 fps on an ordinary laptop, each GLB under 1 MB, textures at most 1024 px, meshopt-compressed.

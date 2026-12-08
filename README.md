# Yawa Zone: Last Broadcast

A browser extraction shooter for OpenGame Game Jam #1 (Shooter & survival; Meshy and ElevenLabs tracks).
A rogue radio signal counts down over a ruined district. Scavenge, survive, reach the extraction rift
before the broadcast ends, bank your loot, tune the next frequency, raid again.

Desktop browser. Keyboard and mouse; gamepad optional.

## Commands

- `npm install`: install dependencies
- `npm run dev`: local dev server
- `npm test`: unit tests
- `npm run build`: typecheck, bundle, then `scripts/check-dist.mjs`
- `opengame dev . --build` and `opengame check . --build`: OpenGame preview and checks

Deploying is done by the author after review. See `docs/import-report.md` for what code predates the jam,
`CREDITS.md` for asset rights, and `docs/generation-log.md` for generation prompts.

## Generation tools

`tools/` holds scripts that call Meshy and ElevenLabs. They read keys from `.env` (copy `.env.example`).
The game never calls them: their outputs are static files committed under `public/` and `src/assets/`.

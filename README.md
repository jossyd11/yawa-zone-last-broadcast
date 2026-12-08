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

## Models

- `npm run models:dry`: print every Meshy request, spend nothing
- `npm run models:generate`: create the models (needs `MESHY_API_KEY` in `.env`, uses credits)
- `npm run models:optimize`: meshopt-compress, cap textures at 1024 px, make LOD1, write `public/models/manifest.json`
- `npm run models:review`: six-angle contact sheet per model in `assets_source/review/`
- `npm run check:models`: size, compression and texture budget

Models load after the game is playable. If they are missing, primitive stand-ins are drawn.

## Audio

- `npm run audio:dry`: show the plan and a cost estimate, spend nothing
- `npm run audio:generate`: make the host's voice lines, sound effects, ambience and score (needs `ELEVENLABS_API_KEY` in `.env`, uses credits)
- `npm run audio:analyze`: measure loudness and write `public/audio/manifest.json`

Host lines come from `src/core/cues.json`, so captions and voice say the same words. If the audio files are missing the game is silent and every cue still shows as a caption and a screen flash.

## Generation tools

`tools/` holds scripts that call Meshy and ElevenLabs. They read keys from `.env` (copy `.env.example`).
The game never calls them: their outputs are static files committed under `public/` and `src/assets/`.

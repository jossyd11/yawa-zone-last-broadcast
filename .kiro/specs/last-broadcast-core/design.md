# Design: Last Broadcast core (2026-12-08)

- `src/core/*`: pure, testable rules (raid state machine, loot, upgrades, frequencies, spawn director, scoring).
- `src/render/*`: three.js scene, instancing, LOD, quality tiers.
- `src/platform/og.ts`: the only module that touches the OpenGame SDK. Falls back to a no-op when `init()` fails or times out.
- `src/ui/*`: HUD, hub, captions, summary. Plain DOM over the canvas.
- Raid state machine: `hub -> briefing -> raid (scavenge) -> raid (rift open) -> extracted | dead | timeout -> summary -> hub`.
- Frequencies are data: each changes hazard rules, enemy mix and loot multiplier. Combos multiply multipliers and stack hazards.
- Extraction risk/reward: the rift opens at T-3:00 with a small payout; a larger cache appears at T-1:30 inside the hot zone.

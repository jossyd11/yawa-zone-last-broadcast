# Generation log

Every model and sound in this game is generated with a tool whose terms allow use in a browser game.
One row per generation. Prompts are exactly what was sent. Keys are never logged.
`tools/meshy/generate.mjs` appends the Meshy rows itself.

## Meshy (3D models)

Style prompt shared by every asset (appended to each asset prompt, see `tools/meshy/assets.json`):

> Stylized game-ready asset, chunky readable silhouette, hand-painted look, weathered matte metal and cloth, muted slate and rust palette with teal glowing details and small orange warning lights, single object, no ground, no base, no text, no logos

Settings: one-call textured Text to 3D, `meshy-t2.5` smart topology at the polycount in the asset list, `meshy-7` texturing with PBR, GLB only.

Pipeline per model: generate, view from six angles (`npm run models:review`), `gltf-transform optimize --compress meshopt` with textures at most 1024 px, a simplified LOD1, then `npm run check:models`.

| Date (UTC) | Asset | Task ID | Model | Credits | Prompt |
| --- | --- | --- | --- | --- | --- |
| 2026-12-08 12:40 | husk | 01a255aa-70a3-71f6-85bf-9e9921cd29fc | meshy-t2.5 + meshy-7 | 15 | Static Husk: a gaunt humanoid scavenger fused with dead broadcast equipment, hunched shoulders, long dangling arms wrapped in torn cable and bent antenna rods, a cracked television-glass face with a faint red glow, tattered rags, bare feet. Stylized game-ready asset, chunky readable silhouette, hand-painted look, weathered matte metal and cloth, muted slate and rust palette with teal glowing details and small orange warning lights, single object, no ground, no base, no text, no logos |

## ElevenLabs (audio)

Filled in during Phase 5.

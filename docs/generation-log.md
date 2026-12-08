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
| 2026-12-08 12:43 | drone | 01a255ad-6ed6-727c-a78c-f7d51471c3de | meshy-t2.5 + meshy-7 | 15 | Relay Drone: a hovering signal relay robot, round armoured core with a single red sensor eye, a thin glowing teal ring around its body, a folded satellite dish on top, short stubby thruster pods, dented and sooty panels. Stylized game-ready asset, chunky readable silhouette, hand-painted look, weathered matte metal and cloth, muted slate and rust palette with teal glowing details and small orange warning lights, single object, no ground, no base, no text, no logos |
| 2026-12-08 12:44 | howler | 01a255ae-187c-742c-9841-d7c58e9d0af4 | meshy-t2.5 + meshy-7 | 15 | Howler: a hulking brute with a huge rusted loudspeaker horn for a head and a gaping glowing pink mouth, two curved bone horns, massive slab shoulders, thick arms dragging cable, chest plated with scavenged road signs, heavy stance. Stylized game-ready asset, chunky readable silhouette, hand-painted look, weathered matte metal and cloth, muted slate and rust palette with teal glowing details and small orange warning lights, single object, no ground, no base, no text, no logos |
| 2026-12-08 12:45 | tower | 01a255af-411c-7670-85b8-78a9fd5d6b5d | meshy-t2.5 + meshy-7 | 15 | A tall ruined radio broadcast tower, lattice steel mast with several satellite dishes and sagging antenna arrays, a concrete transmitter building at the base, a red beacon light at the top, rust and collapsed sections. Stylized game-ready asset, chunky readable silhouette, hand-painted look, weathered matte metal and cloth, muted slate and rust palette with teal glowing details and small orange warning lights, single object, no ground, no base, no text, no logos |
| 2026-12-08 12:46 | watertower | 01a255b0-0bab-7741-81c4-261d4db83e23 | meshy-t2.5 + meshy-7 | 15 | A rusted elevated water tower, round steel tank on tall cross-braced legs, a ladder on one side, patched holes, hanging pipes and a faint teal glow leaking from a seam. Stylized game-ready asset, chunky readable silhouette, hand-painted look, weathered matte metal and cloth, muted slate and rust palette with teal glowing details and small orange warning lights, single object, no ground, no base, no text, no logos |
| 2026-12-08 12:48 | gantry | 01a255b1-5251-700a-9d1c-966d749f7233 | meshy-t2.5 + meshy-7 | 15 | A railway signal gantry bridge, wide steel truss spanning over tracks, several broken signal lights and a dead display board, cables hanging down, corroded and tilted slightly. Stylized game-ready asset, chunky readable silhouette, hand-painted look, weathered matte metal and cloth, muted slate and rust palette with teal glowing details and small orange warning lights, single object, no ground, no base, no text, no logos |
| 2026-12-08 12:49 | crate | 01a255b2-7af9-76ad-b160-609f1f6d4f8c | meshy-t2.5 + meshy-7 | 15 | A battered military supply crate, dented olive metal box with corner reinforcements, a latch, faded stencil marks without readable text, a faint teal glowing handle strip. Stylized game-ready asset, chunky readable silhouette, hand-painted look, weathered matte metal and cloth, muted slate and rust palette with teal glowing details and small orange warning lights, single object, no ground, no base, no text, no logos |
| 2026-12-08 12:50 | vault | 01a255b3-826c-7041-bae7-8483f0ea2e04 | meshy-t2.5 + meshy-7 | 15 | A heavy armoured vault safe, thick dark steel casing with golden seams and a round combination wheel, glowing gold lines, rivets and scorch marks. Stylized game-ready asset, chunky readable silhouette, hand-painted look, weathered matte metal and cloth, muted slate and rust palette with teal glowing details and small orange warning lights, single object, no ground, no base, no text, no logos |

## ElevenLabs (audio)

Filled in during Phase 5.

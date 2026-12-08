# Import report: reusable engine modules (2026-12-08)

These files were copied from my earlier project, jossyd11/YAWAZONE, in the commit
"Import reusable engine modules". That project is a different game that existed before the jam.
Under the jam rules (section 06, "Code you wrote before the jam"), general-purpose code, shaders and
my own engine pieces are allowed. Gameplay, levels, enemies, progression and finished systems are not,
so none of those were imported. The new game's history starts at an empty repository.

## What was imported, and why it is general-purpose

| Area | Files | Why it is general-purpose |
| --- | --- | --- |
| Math and RNG | core/math, core/rng | Clamp, lerp, smoothstep, seeded generator. |
| Terrain data | core/terrain/heightfield, noise, sight | A height grid with bilinear sampling, value noise, and line-of-sight against a grid. No map data. |
| Fire | core/fire/fireConfig, fireField, fireHaze; render/fire/* | A cellular heat/fuel spread simulation and its GPU burn map and particles. The map supplies fuel through `setFuelFunction`. |
| Water | core/water/ripples, wet, audioMix; render/water/particlePool, refraction, waterParticleShaders, waterShared; audio/waterAudio | Ripple maths, particle pool, screen-space refraction, procedural water sound. The old waterfall layout and pool were not imported. |
| Camera | core/camera/cameraRig, cameraCollision | Third-person boom camera with shoulder swap and obstruction handling. The scripted waterfall shot was not imported. |
| Environment | core/environment/*, render/light/skyEnv, render/weather | Sun position and sky/lighting profiles, rain and snow particles. |
| Foliage | render/trees, forestConfig, grass, mergeStatic | Instanced trees, grass blades, static mesh merging. The grass shader's old region and plateau masks were removed. |
| Terrain render | render/terrain/heightTexture, markers | Height texture upload and GLSL sampler. The old terrain mesh was not imported (it contained map regions). |
| Loader | render/worldGlb | GLTFLoader with the meshopt decoder and a model cache. Its asset glob is replaced for this game. |
| Perf and quality | core/perf/frameStats, core/platform/qualityDefaults, ui/FpsMeter | Frame-time statistics and device-based default quality. |
| Input | game/input | Keyboard and mouse. The touch code was removed and a gamepad path added in a later commit. |
| Tooling | scripts/check-assets, scripts/asset-thumbs, tsconfig, the asset-budget hook | Asset size budget, a four-view GLB contact sheet, compiler settings. |
| Tests | cameraOrbit, cameraRig.property, frameStats, qualityDefaults, sunState, trees, fireHaze | They only test the modules above. |

## Edits made to imported files
- Names from the old game were removed from comments.
- `render/grass.ts`: region masks, river and plateau terms removed from the density shader.
- `render/qualityConfig.ts`, `core/terrain/index.ts`, `core/fire/fuel.ts`, `core/fire/index.ts`, `core/worldConsts.ts`, `game/input.ts` were rewritten for this game and are new code.

## Deliberately NOT imported
Waves, the boss, Echo Shadow, time-debt and materialize weapons, regions, missions, save game,
social and daily challenge, lore, story bible, the enemy roster, PAKO and the squirrel allies,
the old audio engine (its sound graph is built around the echo-shadow mechanic, and most of its
methods are old-game sound effects; a new audio bus is written for this game), the scenic waterfall
camera, Capacitor/Android, the service worker, and every GLB and image from the old project.

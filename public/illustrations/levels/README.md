# Level overview artwork

Images used by the shared level overview (`src/pages/LevelOverviewPage.jsx`) and the level sidebar.
Headings, counts, buttons and progress are always HTML; no text is baked into these images.
Rebuild them with `python scripts/make_level_art.py <stage-3-reference.png> <stage-2-reference.png>`.

| File | Placement | Source | Status |
| --- | --- | --- | --- |
| `level-1-hero.jpg` | Level 1 hero (right of the copy) | Composed from `stages/scene-1.jpg`: sharp torii + emblem panel over a blurred extension of the same cliffs | Generated, replace with dedicated art when available |
| `level-2-hero.jpg` | Level 2 hero | Library, learner, glowing book and distant castle, taken from the Stage 2 reference (right of its text) and extended left into navy | Generated from the reference at its resolution (≈960 px wide source, upscaled); request a full-resolution master |
| `level-3-hero.jpg` | Level 3 hero | Learner, gold gateway, floating castle, mountains and waterfalls, taken from the Stage 3 reference and extended left | Same as Level 2 |
| `level-4-hero.jpg` … `level-10-hero.jpg` | Levels 4–10 hero | Composed from `stages/scene-N.jpg` like Level 1; each shows its own emblem | Generated, replace with dedicated art when available |
| `level-3-landmark.png` | Level 3 sidebar landmark (bottom of the sidebar) | Gold gateway on the cliff, from the Stage 3 reference | Generated from the reference; request a full-resolution master |
| `badge-3-gold.webp` | Level 3 emblem on the sidebar crest and rewards panel | `stages/badge-3.webp` recoloured from purple to gold | Generated; the journey map still uses the purple badge (see below) |

Other placements reuse existing art:

- Level 2 sidebar landmark: `../level2-sidebar-castle.png`.
- Levels 1 and 4–10 sidebar landmarks: `../stages/pedestal-N.webp`.
- Emblems: `../stages/badge-N.webp` (Level 3 uses `badge-3-gold.webp`).

Open questions for the art owner:

- The existing Level 3 symbol (`stages/badge-3.webp`, `stages/scene-3.jpg`, the journey map) is purple, but the Stage 3 design is gold. The level screen uses gold. Decide whether the map's Level 3 badge and scene should also become gold.
- Level 9's existing crown emblem is also gold. Its theme (`royal-amber`) uses a deeper amber with white button text to stay distinct from Level 3, but the two are still close.
- Levels 1 and 4–10 have no dedicated hero illustration yet (no learner in the scene, unlike the Stage 2 and 3 designs).

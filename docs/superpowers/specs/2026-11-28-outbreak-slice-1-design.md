# Outbreak: design, and slice 1 (the city)

Date: 2026-11-28

## Intent

Outbreak is a standalone Three.js game: an isometric, top-down 3D zombie city simulation. It is a clean rewrite of page 015 of the `brainrot` repo. The behaviour comes from that page's specification (`015/spec.md`, copied here as `docs/spec.md`); no code is taken from brainrot. Assets are low-poly models made in Blender.

## Goals, non-goals, anti-goals

- **Goal:** the game the spec describes, with its rules and numbers, seen in 3D.
- **Goal:** something to look at after every slice.
- **Non-goal:** the same city as 015 for the same seed. A new generator gives new cities.
- **Non-goal:** gameplay changes. The spec is the script.
- **Anti-goal:** a simulation that depends on the renderer or the page (spec §19).
- **Anti-goal:** a page that repaints identical frames (spec §14, paint rate).

## Approaches considered

1. **Visible slices, city first (chosen by the user).** Each slice adds one part of the spec and shows it in 3D, with that part's scenario tests.
2. **Simulation first, headless.** Cleaner rules, but nothing to see for a long time and feel problems found late.
3. **Reuse 015's simulation code.** Rejected by the user: this is a rewrite.

## Slices

1. City generation, isometric camera, ground. **(this document)**
2. Buildings and furniture in 3D; first Blender assets.
3. People and their day (spec §2–5, §7.1–7.2); routing; figures.
4. Zombies and police (§6, §8, §9.1, §10).
5. Medics, hunger, economy, crime (§7.3–7.10, §9.2–9.3, §11).
6. Fire, builders, army, feed, news, report (§7a, §9.4–9.5, §12–17).

Each slice gets its own short design before it starts.

## Constraints (all slices)

- Vite + TypeScript + `three`; versions pinned exactly and checked against npm when added. Tests with `node --test` on `.ts` files, beside the code.
- `src/sim/`: pure TypeScript, no DOM, no `three`. All state is flat typed arrays (spec §19).
- `src/view/`: the Three.js renderer. `src/main.ts` and `index.html`: the page and the HTML HUD.
- 1 cell = 1 world unit. Cell `(x, y)` is the world point `(x + 0.5, 0, y + 0.5)`.
- `assets/*.glb` for exported models, `blender/*.blend` for their sources. Asset conventions follow the handoff §6 (origin bottom centre, +Z forward, vertex colours, no image textures).
- Constants are named and grouped as in spec §18. No inline magic values.

## Slice 1: what gets built

### Simulation side (`src/sim/`)
- `rng.ts`: a seeded generator (my call: mulberry32; the spec asks only that a seed reproduces its city).
- `city.ts`: `generate(seed, people)` returning a `City`, covering spec §1.1, §1.2 steps 1–6 and 8, §1.3 and §1.5:
  - the 480 × 270 tile grid, the base colour per cell and the id per cell;
  - zones around a wandering downtown centre;
  - the ring road and streets by recursive block splitting, kept as segments;
  - lots, buildings, rooms by BSP, internal doors and street doors, each building's anchor;
  - kinds by district, farms as fields, the civic buildings picked by size;
  - street lamp positions.
- Left for later slices: furniture and the rack (slice 2), the segment next-hop matrix and door trees (slice 3, with routing), settling people (slice 3; `people` is accepted now and unused until then).

### View side (`src/view/`)
- `iso.ts` (pure, tested): cell ↔ world mapping, and screen point → ground cell for the isometric camera.
- `ground.ts`: one 480 × 270 plane with a `DataTexture` of the base colours, nearest filtering.
- `camera.ts`: an orthographic camera looking along `(1, 1, 1)`; left drag pans along the ground; the wheel zooms 1× to 16× towards the cursor.
- Painting is on demand: a frame is drawn only when the camera moved or the window resized.

### Page
- A setup dialog with the seed (number box and reroll) and the population, skipped when the URL carries `seed`.
- URL params: `seed`, `pop`, `zoom`, `cx`, `cy`.
- Debug hooks: `window.__city`, `window.__paints`.

### Tests (`node --test`)
- The same seed and count give the same city; another seed gives another.
- Every cell has a valid tile; the ring road is street; no room is under `MIN_ROOM`; no building is under `MIN_BUILDING`.
- Every floor cell can be reached from the street through doors.
- Seed 1 has a police station, a hospital, a fire station, a care home and a prison.
- `iso.ts`: a cell maps to the world and back; a screen point picks the expected cell.

### Done when
- `npm test` and `npm run build` pass.
- The page opens on a seeded city: streets, grass, fields, walls, floors and doors in the spec's colours, with pan and zoom, and no repaint while idle.

## Calls I made (not decided by the user)
- mulberry32 as the generator.
- The spec is copied into this repo as `docs/spec.md`.
- No Blender asset in slice 1; the first asset and the glTF pipeline check come with slice 2.
- `CENTRE_WANDER` 0.3 is read as a span about the middle (0.15 either way). Read as 0.3 either way, half of downtown falls off the map and housing drops to about 4,500.
- The view zooms out to 0.5× (the spec says 1×), because the map seen at an angle is wider than a screen at 1×.
- The fire station's floor colour (`#8c4a3c`) is not in the spec's palette.
- Suburb ground uses the rural green; the palette has only downtown and rural ground.
- Housing holds about 6,500 to 8,400 people by seed (7,100 on seed 1) against the spec's 8,560 on seed 1. To be tuned in slice 3, when people are settled.
- Furniture and routing tables wait for the slices that use them.

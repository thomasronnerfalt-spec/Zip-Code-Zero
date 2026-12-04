# Night report – 2026-12-04 → 05

Overnight brief: [docs/overnight-brief.md](docs/overnight-brief.md). Style packs: [docs/regional-style-packs.md](docs/regional-style-packs.md).
This file is filled in step by step during the night; the summary at the end is written last.

## 1. Audit – status against the spec (start of the night, commit 19a6944)

### Original brief (milestones 1–9)
| Item | Status |
|---|---|
| M1 Setup (Vite/TS/Three, Vitest, Playwright, Pages deploy) | done |
| M2 Mapgen (fixtures, Overpass/Nominatim + cache, OSM → Level, grid, spawns, tests) | done |
| M3 Level rendering (stylised city, props, trees, light, building fade, live search) | done |
| M4 Squad | done (Brick now carries the RK-7 rifle instead of the Breacher shotgun, by user request) |
| M5 Aliens & stealth (two types, AI states, cones, detection, noise, takedowns, distraction) | done |
| M6 Mission loop + tactical pause | done |
| M7 Hook (share URLs, featured places, loading, intro) | done – replaced by the globe dive (design update §2) |
| M8 Batch testing (+ tile ids, style tags, bridges, Assault rename, lower camera, elevation data) | done |
| M9 Polish + audio | done |
| "Report bad map" button | done (HUD) |
| Click on a 2D map to choose the centre | replaced by clicking the globe (design update §2) |
| Gamepad / touch controls | **missing** (nice-to-have in the spec) |

### Design update
| Section | Status |
|---|---|
| §1 Name / no "XCOM" | done (only the user's own spec text mentions it) |
| §2 Globe start screen + dive | done |
| §3 Fog of war, last-known silhouettes | done |
| §4 Tone of violence (goo, dissolve, downed marker) | done |
| §5 Mission variety (Rescue, Spire, Hold the Line, Steal the Tech) | **missing** → M10 tonight |
| §6 Place shapes gameplay (terrain profile, hedges/fences along plots, reacting missions/aliens) | **partly**: water/bridges block and make chokepoints, OSM barrier lines (fence/wall/hedge) become props, ambience picks water/green. No terrain profile tag, no generated hedges along residential plots, alien/mission placement does not react → M10 tonight |
| §6b Audio | done (placeholder synth + CC0 list) |
| §6c Art direction | done in G (palette, roofs from tags, windows, curbs, lamps, lane markings, post FX, optional tilt-shift, infestation layer). Generated hedges along residential plots: **missing** (goes with §6) |
| §6d Characters & aliens look | done in G (chibi squad + aliens at real scale by user request, blob shadows, ?/! overlays). Squad speech-bubble icons and a victory pose: **missing** (small) |
| §6e Playtest bot | **missing** → P tonight. The game logic (src/game) is already pure TS with a seeded RNG and no Three.js/DOM, but main.ts drives it with the variable frame time and calls squad/session methods directly – no fixed timestep, no command interface, no replays yet |
| §7 Neighbouring tiles & campaign | tile ids exist (M8); barrier/campaign map **missing** → M11 if time |
| §8 Later ideas | style tags are stored (M8) and drive roofs (G). Regional style packs: the user asked tonight to apply the Swedish ones (`nordic-stone-city`, `nordic-villa`) → after the bot work. Rest: not started (by design) |

### Order for tonight
1. Audit (this section) · 2. M10 · 3. P sim refactor + replay determinism test · 4. Bot runs + HTML report · 5. Tuning sweeps (report only) · 6. Swedish style packs · 7. M11 if time remains.

## 2. M10 – mission variety + place-based gameplay: done

- Five data-driven mission types: Beacon, Rescue, Destroy the Spire, Hold the Line, Steal the Tech. They can be picked on the start screen or with `?mission=`, and share links carry the mission.
- Terrain profile per level (dense / residential / open / water / mixed). It sets the brute share, drone eyesight and the "Auto" mission.
- Hedges are generated along villa plots, as low cover with gates.
- Tests: 9 new unit tests (one flow per mission type, profiles, hedges + reachability) and a new e2e test (picker → each type). Batch: 7/7 fixtures ok on seeds 1–3.
- Details: DECISIONS.md → "Milestone 10".

# Claude Code prompt – "Real XCOM" playable web demo

You are building a playable vertical-slice demo of a game I'm designing. It runs **entirely in the web browser** – no installs for players. Read this whole brief first, then work milestone by milestone. After each milestone: make sure it builds and runs, commit, push, and give me a 3–5 line status including how to try it. Don't ask me questions unless truly blocked – make a sensible choice, note it in `DECISIONS.md`, and keep going.

---

## 1. The game in one paragraph

A cartoony, top-down (angled ~55–60° from above, not first person) 3D action/stealth shooter. The player types in a real place in the world – e.g. their own street – and fights an alien invasion there. Levels are generated live from OpenStreetMap data, so players recognize their own neighborhood, but everything is rendered in the game's own stylized low-poly look. Feel: Commandos / Hidden Dangerous (small squad, stealth + action) with a light XCOM layer later. Working title: **Real XCOM**.

## 2. Goal of this demo

Prove two things, nothing more:
1. **The hook:** typing in a real address produces a recognizable, playable level within seconds, in the browser.
2. **The fun:** moving a small squad through it, sneaking past and fighting aliens, feels good for 5–10 minutes.

Explicitly **out of scope:** base building, research, economy, campaign map, multiplayer, accounts, save/load (beyond settings), real art assets, audio polish, WWII mode, Steam/desktop packaging, own map server.

## 3. Hard design rules

- **No civilians, ever.** Streets are empty (story: evacuated/abducted). Only the player squad and aliens.
- **Fictional weapon names** (e.g. "K-7 Carbine", "Hush pistol", "Breacher shotgun"). No real brands or models.
- **Cartoony, not gritty.** Flat colors, chunky shapes, readable silhouettes, no gore. Aliens dissolve when killed.
- Present-day setting, alien enemy.

## 4. Tech stack

- **TypeScript + Vite + Three.js.** Plain DOM/CSS (or a tiny lightweight lib) for UI/HUD – no heavy framework needed.
- **No physics engine.** Use a 2D walkability grid (1 m cells) for collision, pathfinding (A*), line of sight and spawn placement. Characters move on the ground plane; collision is circle-vs-grid / circle-vs-polygon. Keep it simple and fast.
- **Map data, fetched live from the player's browser:**
  - Geocoding: **Nominatim** (search on submit only, no autocomplete-per-keystroke, max 1 request/s, cache results).
  - Map features: **Overpass API** (bbox query, cache raw responses in IndexedDB keyed by rounded center + size, so re-playing a place costs no request). Handle timeouts/errors gracefully with a retry button and a fallback Overpass mirror.
  - Show "© OpenStreetMap contributors" in the UI. Respect the OSM/Overpass/Nominatim usage policies.
  - **No Google Maps / Google 3D tiles** (licensing).
- **Level generation is a pure TypeScript module** (`src/mapgen/`) with no Three.js or DOM dependency, so the same code runs in the browser *and* in Node for batch testing on my home server later.
- **Dev environment note:** your sandbox may not reach Overpass/Nominatim. That's fine – the player's browser does the fetching. For development and tests, create small hand-made OSM fixture files in `fixtures/` (a city block, a suburb, a park with water) and add a dev menu option to load them. If you *can* reach Overpass, also save 2–3 real raw responses as fixtures.
- Flat terrain in the demo (elevation later).
- Target: 60 fps in desktop Chrome/Firefox/Safari on a mid-range laptop; must at least load and be playable-ish on a recent phone (touch controls are a nice-to-have, not required).
- **Hosting:** GitHub Pages, deployed automatically by a GitHub Actions workflow on push to `main`. The build must also work as plain static files I can drop on my home NAS.

## 5. Level data format

`mapgen` converts raw Overpass JSON into a `Level` object (and can serialize it to JSON). Local metric coordinates: origin = requested center, x = east, z = south, units = meters. Suggested type (improve if needed, document in `docs/level-format.md`):

```ts
type Level = {
  meta: { name: string; lat: number; lon: number; sizeM: number; source: "OpenStreetMap"; generated: string };
  buildings: { id: string; polygon: [number, number][]; heightM: number; kind: "residential"|"commercial"|"industrial"|"school"|"church"|"other" }[];
  roads:     { id: string; line: [number, number][]; widthM: number; kind: string }[];
  areas:     { id: string; polygon: [number, number][]; kind: "park"|"grass"|"forest"|"water"|"parking"|"plaza" }[];
  trees:     [number, number][];
  props:     { kind: "car"|"dumpster"|"busstop"|"fence"|"crates"; pos: [number, number]; rotY: number }[];
  spawns:    { player: [number, number]; aliens: [number, number][]; objective: [number, number]; extraction: [number, number] };
};
```

Generation rules:
- Default area 400 m × 400 m centered on the chosen point (option up to 600 m).
- Project lat/lon to local meters (equirectangular around the center is fine at this scale).
- Clip to the square; simplify polygons (Douglas–Peucker ~0.5 m); drop buildings < ~12 m²; handle multipolygon relations at least for simple cases.
- Height: `height` tag → else `building:levels × 3.2 m` → else defaults by kind (house 7 m, apartment 15 m, commercial 10 m, industrial 8 m).
- Road widths by highway type with sensible defaults.
- Scatter cover props along roads and parking areas, deterministic from a seed (same place = same level).
- Build the walkability grid (buildings, water, dense props blocked).
- Auto-place spawns: player on open road near one edge; objective near the center on open ground; extraction on the far side; 8–15 aliens spread over reachable ground, biased toward the objective. Verify reachability with the grid; if a spot fails, pick another.
- Generation (excluding network) should take < 1 s for a typical city block. Log timings and counts.

## 6. Rendering in Three.js

- Buildings: extruded polygons (flat roofs), flat/pastel colors per kind with slight per-building variation, cartoon look via toon shading (`MeshToonMaterial`) and/or edge outlines. **Merge geometry** per material to keep draw calls low.
- Roads: flat dark-grey strips slightly above ground; footways lighter. Areas: grass green, forest darker green with tree instances, water blue, parking grey.
- Trees and props: simple low-poly primitives via `InstancedMesh`.
- One directional light with soft shadows (shadow map sized to the camera view, not the whole level), plus ambient/hemisphere light.
- Characters and aliens: simple, chunky primitive-built models with clear silhouettes and team colors. Small bob/lean animations in code are enough.
- Buildings between the camera and the active character fade to semi-transparent.

## 7. Camera & controls

- Angled top-down camera, smooth follow of the active squad member, mouse-wheel zoom (limited range), Q/E rotate in 90° steps.
- **Keyboard + mouse:**
  - WASD move (camera-relative), mouse aims, left click fire, R reload.
  - C crouch toggle (slower, quieter, smaller detection range).
  - F melee takedown when behind an unaware alien.
  - G throw distraction (noise-maker that pulls nearby aliens to investigate).
  - Tab / 1-2-3 switch active squad member. Inactive members **hold** or **follow** (toggle H) and shoot at aliens they see.
  - V toggle vision cones.
  - Space = **tactical pause** (milestone 6): time freezes; right-click to queue a move target for any squad member, click an alien to assign a target; unpause and they execute.
- Gamepad (Gamepad API) and touch are nice-to-haves.

## 8. Squad

| Name | Role | Weapon | Ability |
|---|---|---|---|
| "Hawk" | Sniper | Long rifle – slow, high damage, long range | Tag: aliens shot at stay visible through walls for 10 s |
| "Brick" | Heavy / demolitions | Breacher shotgun | Throwable charge (area damage, loud) |
| "Ghost" | Infiltrator | Hush pistol (silenced) | Fastest crouch speed, silent takedowns |

Health ~100, no regen; downed = dead (permadeath feel). Mission fails if all three die.

## 9. Aliens

- **Drone:** small, patrols routes, weak, calls others when it spots you.
- **Brute:** slow, tough, hits hard at close range.

AI states: patrol → suspicious (investigate noise/glimpse) → alert (chase & shoot) → search (go to last known position) → back to patrol. Pathfinding via the grid A* (cache/stagger path requests).

Stealth rules:
- Vision cones drawn on the ground, blocked by buildings and cover (grid raycasts).
- Detection meter fills faster when close, standing, or in the cone center.
- Noise events with radius: unsilenced shots, explosions, running, distraction throws.
- Alerted aliens alert others within a radius.

## 10. Mission: "Disable the Beacon"

1. Swoop-in intro, spawn at the player point.
2. Reach the alien beacon at the objective and hold E for 5 s to disable it (this alerts nearby aliens – intended tense moment).
3. Get at least one squad member to extraction.

HUD: active character name/portrait, health of all three, ammo, objective text, compass arrow to current objective, alert status. End screen: success/fail, time, aliens killed, stealth takedowns, squad survived; buttons "Retry", "New location", and **"Copy link"** (see below).

## 11. Start screen & the hook

- Search box: "Enter your street or any place". Geocode with Nominatim, show the top results to pick from.
- Alternatively click on a simple 2D map (Leaflet with OSM tiles is fine, respecting tile usage policy) to choose the center.
- A few one-click featured locations (e.g. a Stockholm city block, a US suburb, Paris near the Eiffel Tower).
- Loading screen with progress steps ("Fetching map… Building streets… Deploying aliens…").
- **Shareable URL:** the location is encoded in the URL (`?lat=…&lon=…&seed=…`), so a link opens straight into that level. This is core to the viral idea ("play your own street" links).
- **Intro shot:** 2–3 s camera swoop from very high above the area down to the squad. This is the clip people will share – make it look good.

## 12. Quality & testing

- **Unit tests (Vitest)** for `mapgen`: projection, clipping, height rules, simplification, spawn reachability, determinism (same input + seed = same level). Use the fixtures.
- **Browser smoke test (Playwright):** loads each fixture level via the dev menu, waits for the scene, takes a screenshot to `test-results/`, asserts no console errors and that FPS stays above a threshold. Use these screenshots yourself to check that levels look right.
- **Batch tool for my home server:** `npm run batch -- --random 100 --bbox <minLon,minLat,maxLon,maxLat>` runs in Node, fetches random locations from Overpass (slowly, respecting rate limits, with cache), runs `mapgen`, checks reachability and counts, and writes a CSV (location, ok/fail, reason, gen time, building count, alien count). Document how to run it nightly with cron.
- Add an in-game **"Report bad map"** button that copies location + seed + a short description to the clipboard (no backend yet).

## 13. Project structure (suggested)

```
/src
  /mapgen      pure TS: overpass query, parsing, projection, level generation, grid, pathfinding
  /render      Three.js scene building, materials, camera
  /game        squad, aliens, AI, combat, stealth, mission, tuning.ts
  /ui          start screen, loading, HUD, end screen
/fixtures      small OSM fixture files
/scripts       batch.ts
/tests         vitest + playwright
/docs          level-format.md, controls.md
.github/workflows/deploy.yml
README.md      how to run locally, deploy, test, run batch
DECISIONS.md   choices you made and why
```

## 14. Milestones (in order)

1. **Setup** – Vite + TS + Three.js project, empty scene with the camera, start screen shell, Vitest + Playwright configured, GitHub Pages deploy workflow working. Tell me the URL.
2. **Mapgen** – fixtures, Overpass + Nominatim clients with caching, OSM → `Level` conversion, grid, spawns; unit tests pass.
3. **Level rendering** – stylized city from a `Level`, props, trees, lighting, building fade; 60 fps on fixtures; live search → real level works in my browser.
4. **Squad** – three characters, movement with grid collision, switching, follow/hold, shooting, health, crouch.
5. **Aliens & stealth** – two alien types, AI states, vision cones, detection, noise, takedowns, distraction.
6. **Mission loop + tactical pause** – beacon objective, extraction, HUD, end screen, retry; tactical pause with queued orders.
7. **Hook** – shareable URLs, featured locations, loading screen, swoop-in intro shot.
8. **Batch testing** – Node batch runner + CSV report + cron instructions; Playwright screenshots for all fixtures.
9. **Polish pass** – tune feel (speeds, aim, detection), toon shading/outlines, simple placeholder sound effects (Web Audio, generated or free/CC0), fix the worst generation cases.

**Definition of done:** I open a link on my laptop, type in my own neighborhood, get a recognizable level in under ~15 seconds, and play one full mission that's fun to replay. Then I can send a link with my street to a friend and it opens straight into that level.

## 15. Working style

- Keep code simple and readable; small modules over clever abstractions. Strict TypeScript.
- Placeholder art only (primitives, flat/toon materials) – but cohesive and intentional, not grey boxes.
- All gameplay numbers in one file (`src/game/tuning.ts`) so I can tweak feel easily.
- No secrets or API keys needed; don't add any paid services.
- Start now with milestone 1.

---

# Development

Requires Node 22+.

```bash
npm install
npm run dev          # http://localhost:5173
npm test             # Vitest unit tests
npx playwright install chromium   # once
npm run test:e2e     # builds, serves, smoke-tests in Chromium; screenshots in test-results/
npm run build        # static site in dist/ – works on GitHub Pages or any static host / NAS
```

Useful scripts:

```bash
npx tsx scripts/gen-fixture.ts              # run mapgen on all fixtures, print counts + timings
npx tsx scripts/make-fixtures.ts            # regenerate the hand-made fixtures
npx tsx scripts/fetch-one.ts <name> <lat> <lon>   # save a real Overpass response as a fixture
```

In the game, the start screen's **Dev menu** loads any fixture without network access.

**Deploy:** pushing to `main` runs `.github/workflows/deploy.yml` (test → build → GitHub Pages).
Pages must be enabled with source "GitHub Actions" (Settings → Pages).

Live: https://thomasronnerfalt-spec.github.io/Zip-Code-Zero/

See `DECISIONS.md` for choices made along the way, `docs/level-format.md` for the level format and `docs/controls.md` for controls.

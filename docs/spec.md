# Local Contact – full game spec & Claude Code brief (original brief + design update)
> **Name update (2026-12-03):** the game is now called **Not on my street: Alien Invasion**. The spec below still says "Local Contact" – read that as the new name. The no-trademark rule in section 1 of the design update still applies.

You are building a playable vertical-slice demo of a game I'm designing. It runs **entirely in the web browser** – no installs for players. Read this whole brief first, then work milestone by milestone. After each milestone: make sure it builds and runs, commit, push, and give me a 3–5 line status including how to try it. Don't ask me questions unless truly blocked – make a sensible choice, note it in `DECISIONS.md`, and keep going.

---

## 1. The game in one paragraph

A cartoony, top-down (angled ~55–60° from above, not first person) 3D action/stealth shooter. The player types in a real place in the world – e.g. their own street – and fights an alien invasion there. Levels are generated live from OpenStreetMap data, so players recognize their own neighborhood, but everything is rendered in the game's own stylized low-poly look. Feel: Commandos / Hidden Dangerous (small squad, stealth + action) with a light XCOM layer later. Working title: **Local Contact** (never use the name XCOM in code, UI or repo).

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

# Design update – read before continuing (applies from milestone 4 onward)

Milestones 1–3 are done. This update adds design decisions made since the original brief. **Keep working through the milestones in order (M4 → M9).** Don't build the new features below early – add them where the updated plan at the bottom says. Record anything you adapt in `DECISIONS.md`, and add a short "Design overview" section to `README.md` summarizing this update.

---

## 1. Name

- Working title is now **Local Contact**. Never use the name "XCOM" in code, UI, assets, repo, or docs (it's a trademark). Rename anything that already uses it.

## 2. Globe zoom-in intro (new – core to the hook)

The signature moment of the game: you start looking at a full 3D globe in space, pick your place, and the camera dives continuously from orbit down onto your own street, ending in the playable level. Think Google Earth's zoom-in, but in our stylized look.

- **Start screen = the globe.** A slowly rotating, stylized 3D Earth (Three.js sphere). Search box overlaid ("Enter your street or any place"). Featured locations appear as glowing pins. Clicking anywhere on the globe also selects a location.
- **Flight:** on selection, a smooth ~4–6 s camera flight: rotate the globe to bring the target to the front → dive in → transition through map zoom levels → land at the angled gameplay camera above the squad. Use eased curves; it must feel continuous, never cut to black.
- **Layers during the dive:**
  1. Orbit: globe textured with **NASA Blue Marble** (public domain) – or a stylized low-poly/toon Earth if that looks better with our art direction.
  2. Region/city: flat map tiles fade in under the camera. In dev, OSM raster tiles are acceptable (respect the tile usage policy, attribute OSM). Abstract this behind a `TileProvider` interface so we can switch to a commercial provider (e.g. MapTiler) or self-hosted tiles before launch.
  3. Street: the generated 3D level rises out of the flat map (buildings extrude up from the ground over ~1 s) as the camera settles into gameplay view.
- **Hide loading inside the flight:** start the Overpass fetch and level generation the moment the location is chosen. If generation isn't done when the camera reaches street level, hover over the flat map with a "Scanning area…" effect until it is.
- **Alien flavor:** alien ships/glow visible over the target city during the descent; the invasion zone is visibly marked on the map layer.
- **Replayable:** "New location" zooms back out to the globe in reverse. Shareable links (`?lat=&lon=&seed=`) skip the globe and go straight to a short dive from city height.
- Must hold 60 fps on desktop and degrade gracefully on phones (lower texture resolution, shorter flight).
- This replaces the simple "swoop-in intro" from the original brief.

## 3. Map visibility / fog of war

- **The map (streets, buildings) is always fully visible** – recognition is the whole hook; never hide the player's own neighborhood.
- **Aliens are only visible when a squad member has line of sight** to them (same grid raycasts as the vision system).
- Aliens you've seen but lost sight of are shown as a faded **"last known position" silhouette** that fades out after ~10 s.
- Hawk's tag ability and any future scout drone become the main ways to see enemies through walls.

## 4. Tone of violence

- Cartoony, no blood. Hits produce colorful **alien goo splashes** (green/purple), alien bodies dissolve/evaporate on death.
- Squad members who go down: no gore – they collapse and a simple "downed" marker shows.
- Make aliens threatening through design, sound and behavior instead: odd organic structures growing on buildings, pods in the streets, strange noises.
- Target age rating around PEGI 12. Keep clips platform-friendly (TikTok/YouTube).

## 5. Mission variety (after M6, before polish)

Keep one map, vary the objective. Implement as data-driven mission definitions so new types are cheap:
- **Disable the Beacon** (existing)
- **Rescue:** free neighbors trapped in alien pods and escort them to extraction. They are the *only* humans ever shown, and only as rescue targets inside pods – never as targets that can be shot.
- **Destroy the Spire:** plant charges on an alien tower; loud finale.
- **Hold the Line:** defend a position for 3 waves.
- **Steal the Tech:** pure stealth – grab an alien device and get out undetected for a bonus.

## 6. Place shapes gameplay

Use the OSM data to make each place play differently, so your street feels different from your neighbor's:
- Parks/open areas → long sightlines (sniper-friendly, dangerous to cross).
- Villa/residential areas → hedges, fences, gardens as stealth routes (generate hedge/fence props along residential plot edges and roads).
- Dense city centers → narrow alleys, close-quarters fights.
- Water → blocks movement, creates chokepoints at bridges.
Tag each level with a simple "terrain profile" and let mission and alien placement react to it.

## 6b. Music, sound & atmosphere

Sound carries the mood: familiar streets that are eerily empty. Build an **audio system** first with placeholder sounds, then swap in better assets later without code changes.

**System (Web Audio API; Howler.js or similar is fine):**
- **Adaptive music in layers**, all loops in the same key/tempo, crossfaded by game state:
  - *Explore* – calm, eerie ambient pad (no one has noticed you).
  - *Tension* – adds pulse/percussion when any alien is suspicious or the detection meter rises.
  - *Combat* – full, driving action layer when aliens are alerted.
  - *Cooldown* – tension layer fades back to explore ~10 s after the last alert ends.
  - Short stingers on top: alien spotted you, beacon disabled, squad member down, mission success, mission fail.
- **Positional 3D audio** for everything in the world (alien sounds, gunshots, distant alarms), with distance falloff and simple muffling when a building is between the sound and the active character.
- **Gameplay link:** alien sounds play even when the alien isn't visible yet (fog of war), so sound is an early warning. Noise events the player makes (shots, running, explosions) should also be audible so the player feels the stealth cost.
- **Ambience by place:** pick ambience beds from the level's terrain profile (city center, residential, park, near water).
- Separate volume sliders for master, music, effects, ambience. Mute toggle (M). Audio must start only after the first user interaction (browser autoplay rules).
- All audio files listed in one manifest (`src/audio/manifest.ts`) with ids, so assets can be replaced by dropping in new files.

**Sources for placeholders:** CC0 libraries only (e.g. Kenney audio packs, Freesound filtered to CC0, OpenGameArt CC0). Simple sounds may be synthesized in code. Record the source and license of every file in `assets/audio/CREDITS.md`. No copyrighted music.

**Audio asset list (what we need):**

| Category | Sounds |
|---|---|
| Music | Explore loop, Tension loop, Combat loop (same key/tempo); Main menu/globe theme; Stingers: spotted, objective done, squad member down, victory, defeat |
| Globe intro | Space ambience at orbit, whoosh/rush during the dive, wind building up, "landing" impact as buildings rise, alien ship hum over the city |
| City ambience (loops) | Wind through empty streets; distant car/house alarm; creaking swing/gate; flapping tarp or flag; birds (daytime parks); water lapping (near water); faint radio/TV from an empty house; distant emergency siren |
| Alien world sounds | Organic growth/pulsing from alien structures; beacon hum; pod bubbling; spire charging |
| Aliens – Drone | Idle clicks/chirps, footsteps (light), suspicious "query" sound, alert shriek (calls others), attack shot, hit/goo splash, death dissolve |
| Aliens – Brute | Idle growl/breathing, heavy footsteps, suspicious grunt, alert roar, melee smash, hit, death dissolve |
| Squad – weapons | K-7 Carbine shot, Hush pistol (silenced) shot, long rifle shot + echo, Breacher shotgun blast, reload for each, empty click, shell casings |
| Squad – actions | Footsteps on asphalt / grass / gravel (walk, run, crouch), melee takedown, throw (distraction, charge), distraction noise-maker beeping, charge arming + explosion, hit taken, downed |
| Squad – voice barks (optional, later) | Short lines per character: selected, moving, spotted enemy, reloading, takedown, downed. Placeholder: wordless grunts or text-to-speech |
| Mission objects | Hold-to-interact loop (disabling beacon), beacon shutting down, barrier collapsing, extraction zone reached, pod opening (rescue) |
| UI | Button click/hover, tactical pause on/off (time-freeze whoosh), order queued, ability ready, objective updated, menu open/close |

Planning: build the audio system and placeholders as part of **M9 Polish** (alien warning sounds can go in during M5 if cheap). Globe intro sounds go with **M7**.

## 6c. Art direction – "Islanders-inspired, our own"

Do this as a dedicated **graphics milestone** (before M7, so the globe dive lands in the final look). Goal: the calm, clean, toy-like beauty of *Islanders* – applied to real cities – without copying it.

**Take from Islanders (principles, not assets):**
- Minimal geometry with strong, clean silhouettes; no textures – color and light do the work.
- Soft pastel, low-saturation palette with a few warm accents; harmonious, never random.
- One soft sun with long gentle shadows, strong soft ambient occlusion, subtle gradient sky/background.
- Toy-like miniature feel; calm, uncluttered composition; lots of breathing room.
- Flat water with a subtle color gradient and soft shoreline.
- Minimal, unobtrusive UI.

**Make it ours (must differ):**
- **Own palette:** our base is a Nordic-urban pastel set (slate blues, sage greens, warm sand, terracotta, off-white facades, copper-green roofs) plus a **toxic alien accent** (acid green / magenta glow) that Islanders never has. Define it in `src/render/palette.ts`.
- **Real-city buildings:** shapes come from OSM, with our own details – roof shapes from `roof:shape` (fallback: gabled for small houses, flat for large/apartment), roof overhangs, plinth/base trim, procedural window rows per floor, doors facing the street, occasional chimneys/AC units/balconies. Slightly beveled edges.
- **Alien layer as visual contrast:** organic growths on buildings, glowing pods, beacon light pillars – the calm pastel city being "infected" is our signature image.
- **Own UI, typography, logo and icons.** Do not reproduce Islanders' UI, fonts, models or any asset.
- Gameplay readability first: characters and aliens must pop against the soft city (see 6d).

**Technical:**
- Lighting/post: soft shadows, SSAO/GTAO, warm key light + cool hemisphere fill, subtle bloom (alien glow only), light distance fog, gentle color grading. Use the `postprocessing` library.
- Streets: curbs and sidewalks, faint lane markings, street lamps, hedges along residential plots, 3–4 stylized tree variants (round/cone, Islanders-like simplicity but our shapes).
- Optional tilt-shift depth of field (settings toggle) for the miniature look.
- Keep 60 fps: merged geometry, instancing, LOD for distant detail.
- Deliver before/after Playwright screenshots of every fixture.

## 6d. Characters & aliens look – "Tiny Troopers-inspired, our own"

Base the character style on *Tiny Troopers* (principles, not assets): chibi soldiers that read perfectly from a high top-down camera, cute but punchy, a little humorous. Blend it with the calm Islanders-style city (6c) so everything looks like one toy diorama.

**Take from Tiny Troopers (principles):**
- **Chibi proportions:** head ~1/3 of total height, short compact body, big hands, chunky boots, oversized weapons. Characters ~1.3× realistic scale so they read at gameplay zoom.
- Big expressive helmet/headgear silhouettes; simple dot eyes or visors, no detailed faces.
- Snappy, bouncy animation: quick waddle-run, little hop when switching characters, exaggerated recoil, comic "pop" reactions. Done procedurally in code (squash/stretch, bob, lean) – no skeletal animation needed for the demo.
- Toy-soldier humor: small speech bubble icons ("!", "?", "zZz"), victory pose at extraction.

**Make it ours (must differ):**
- **Not an army:** our squad is a **neighborhood resistance team** in the present day – urban gear (hoodies, padded vests, cargo pants, sneakers/boots, bike/ski helmets with taped-on visors, improvised tech). No military camo, ranks, insignia or WWII/army styling.
- **Our palette:** squad wears soft city-palette base colors (6c) plus one strong **team accent** – safety orange with teal details – so they pop against the pastel city without clashing. Each member has a personal secondary color.
- **Shading matches the buildings:** same soft toon/flat shading, same sun and AO as the city; a subtle rim light/outline keeps them visible behind cover. No textures beyond flat colors and small decals.
- Own designs, faces, helmets, weapons, UI, icons and logo – do not reproduce Tiny Troopers' characters, uniforms, models or interface.

**Squad silhouettes:**
- **Hawk (sniper):** tall for a chibi, hood + long scarf, oversized long rifle with a big round scope, one-eye visor.
- **Brick (heavy):** extra wide, big hiking backpack stuffed with charges, hockey/bike helmet, huge shotgun.
- **Ghost (infiltrator):** smallest, sleek dark hoodie, glowing teal visor strip, tiny silenced pistol, crouches lower than others.

**Aliens – same chibi toy logic, opposite feel:**
- Same proportions and soft shading so they belong in the diorama, but organic and slightly unsettling: bulbous, glossy, asymmetric, in the alien accent colors (acid green / magenta / purple), glowing weak spots.
- **Drone:** knee-high hopping/floating blob, one huge eye, wobbling antennae, tiny legs. **Brute:** twice squad height, wide armored shell, small head, glowing back sacs, stomps.
- State readable by glow color: calm = dim, suspicious = yellow, alert = bright magenta/red; "?" / "!" bubbles above heads like the squad.
- Hits: colorful goo splats (Splatoon-like readability); death: comic pop + dissolve into goo puddle that evaporates. No blood, no gore.

**Effects & tech:**
- Simple blob shadows under characters in addition to real shadows, for readability.
- Build characters from primitives (capsules, spheres, rounded boxes) merged per character; CC0 bases (Kenney, Quaternius) only if they match the chibi style. Log sources in `CREDITS.md`.
- Deliver a "character lineup" screenshot (all squad members + both aliens, front and gameplay-camera view) for my review before wiring them into gameplay.

## 6e. Playtest bot for balance testing

After the graphics milestone, build an automated **playtest bot** that plays missions on many levels and reports whether the game is balanced. It will run nightly on my home server together with the map batch test.

**Architecture requirement (applies from now, incl. M4–M6):**
- Keep game logic separate from rendering: a pure, **deterministic simulation** (`src/sim/`) with fixed timestep and seeded RNG, no Three.js/DOM inside. Rendering and input only read state and send commands.
- The sim must run **headless in Node, much faster than real time** (target: a full mission in a few seconds).
- All player actions go through one **command interface** (move, aim, fire, crouch, switch, ability, pause orders), so a human and the bot control the squad the same way.

**Bot profiles** (each plays the same levels and seeds):
- **Stealth** – avoids vision cones, uses distractions and takedowns, fires only when needed.
- **Aggressive** – runs straight for the objective and shoots everything.
- **Tactical** – mixes both, uses cover, abilities and tactical pause sensibly.
- **Novice** – noisy, poor aim (random aim error), slow reactions; simulates a first-time player.
Bots get the same information a player has (no wallhacks: only line-of-sight, sounds, last-known positions).

**Runner:** `npm run playtest -- --levels fixtures|random:N --bbox ... --runs 20 --profiles all`
- Runs N missions per level × profile, in parallel worker threads.
- Saves each run as a **replay** (level seed + command log) that I can open and watch in the browser at any speed, especially failed or extreme runs.

**Metrics per run:** win/lose, mission time, squad members lost, times detected, alerts triggered, shots fired/hit, kills by alien type, damage taken by source, ammo running out, ability usage, where squad members died (heatmap), objective phase where runs fail.

**Report:** CSV + a static HTML report (`playtest-report/index.html`) with win rate per profile, distributions, death heatmaps on the map, and a list of **outlier levels** (too easy/too hard, unwinnable, spawn problems).

**Balance targets** (put in `tuning.ts`, show pass/fail in the report): Novice 20–40% win, Aggressive 40–60%, Stealth 60–80%, Tactical 70–90%; median mission 5–10 min of game time; Stealth runs should be clearly quieter (fewer alerts) than Aggressive – otherwise stealth isn't rewarded.

**Tuning sweeps:** `npm run playtest:sweep -- --param alien.detectionRate --range 0.6:1.4:0.1` runs the bots across a range of values for one or more tuning parameters and charts how win rates move, so I can pick values with data instead of guessing. Never change `tuning.ts` automatically – suggest values in the report.

## 7. Neighboring tiles & campaign spread (later – after the demo milestones)

- The world is divided into fixed tiles of ~400 × 400 m (snap to a global grid, so tile IDs are stable).
- The level edge is an **alien energy barrier**. Completing a mission collapses the barrier to one neighboring tile of the player's choice (N/E/S/W), which is generated only when unlocked.
- A simple campaign map of the player's area shows freed tiles, alien-held tiles and where the invasion is spreading – starting from the player's own address.
- Each freed tile gives resources and sometimes a new recruit (rescued from pods).
- Build the tile/ID system now in `mapgen` (cheap), but the campaign layer waits.

## 8. Later ideas (do NOT build yet – just keep the architecture open)

- **Adaptive aliens:** heavy stealth play → aliens that sense through walls appear; loud play → armored aliens appear.
- **Day/night:** night is better for stealth but brings more dangerous aliens. Keep lighting setup parameterized so this is easy later.
- **Regional style packs:** facade/roof/color styles by region (Paris Haussmann + zinc roofs, London brick terraces, Amsterdam gables, New York brownstones, Stockholm stone city + copper roofs). Choose style from location + OSM tags (`roof:shape`, `roof:colour`, `building:colour`, `building:material`, `building:part`). Start by making sure the generator already reads and stores these tags.
- **Landmarks:** hand-built low-poly models for famous buildings (5–10 per major city), placed by OSM ID/coordinates, replacing the generic extrusion.
- **Destructible outdoor props & cover:** cars, barrels, bushes/hedges, fences, bus stops, crates etc. that you can hide behind *and* shoot apart. Cover degrades as it takes damage (car windows shatter, bushes get shredded, fences break), some props react (barrels explode, car alarms go off = noise event that draws aliens). Destroyed cover changes sightlines mid-fight. Keep props as data-driven entities with health and "cover value" so this can be added without reworking the level builder.
- **Sprint:** hold Shift to sprint (~1.6× run speed) with a stamina bar that drains while sprinting and recovers when walking/still. Sprinting is loud (bigger noise radius), you can't aim or fire while sprinting, and there's a short slow-down when stopping. Optional: slide into cover at the end of a sprint. Inactive squad members following you sprint along. Add the tuning values (speed, stamina, noise radius) to `tuning.ts` and include sprint in the playtest bot's action set.
- Light base/research layer, co-op.

## 9. Reference games

- Gameplay/pacing: Shadow Tactics, Desperados III (stealth, vision cones, tactical pause), Door Kickers 2 (real-time top-down squad control), XCOM: Chimera Squad (small-squad urban tactics), Helldivers (top-down co-op action vs aliens), Alien Swarm (top-down alien shooter feel).
- Art/style: Townscaper and Islanders (stylized simple buildings that look great – very relevant for generated cities), Fortnite/Overwatch (cartoony but not childish), Destroy All Humans! (aliens in everyday settings, humor).

## 10. Updated plan

1. **M4 Squad** – as originally specified.
2. **M5 Aliens & stealth** – as specified, plus the line-of-sight visibility and last-known silhouettes (section 3) and the goo/dissolve effects (section 4).
3. **M6 Mission loop + tactical pause** – as specified.
3b. **Graphics milestone** – art direction and character/alien look (sections 6c and 6d).
3c. **Playtest bot** – headless sim runner, bot profiles, replays, report, balance targets and tuning sweeps (section 6e). (Keep the sim/render separation from 6e already while building M4–M6.)
4. **M7 Hook** – shareable URLs, featured locations, **globe start screen and zoom-in flight (section 2)**, loading hidden inside the flight.
5. **M8 Batch testing** – as specified; add stable tile IDs to `mapgen` (section 7) and store the style-related OSM tags (section 8).
6. **M9 Polish** – as specified, plus the full audio system, adaptive music and placeholder sounds (section 6b).
7. **M10 Mission variety** – section 5, plus place-based gameplay (section 6).
8. **M11 Neighboring tiles & campaign map** – section 7.

After each milestone: commit, push, give me a 3–5 line status and how to try it.

## Additions to M8 (user request, 2026-12-03)

Added to the next milestone (M8) on top of batch testing:

1. **Rename the Heavy class to Assault.** Brick's role label becomes "Assault" everywhere (UI, code, docs, tests).
2. **Lower camera angle.** Allow tilting the camera further down toward the horizon so you can see further ahead (today the mouse tilt stops at 30° above the horizon, `tuning.camera.pitchMinDeg`). Fog/draw distance and fog of war must still work at the lower angle.
3. **Height and bridges.** Height differences are not captured the way they are in the real place, and bridges are missing because everything is flattened to one top-down level. M8 should:
   - represent bridges (OSM `bridge=*` / `layer=*` on roads and footways) as walkable decks above what they cross, with ramps at the ends, instead of dropping them;
   - handle what goes under them (roads/water/rails stay passable below; `tunnel=*` stays underground and is not drawn);
   - look at representing terrain height (elevation) so slopes and levels read like the real place – decide data source and approach in DECISIONS.md (no paid services, no API keys);
   - let the batch report flag levels with bridges/height so they can be checked.

## Development queue (updated 2026-12-04)

The design update above was re-sent on 2026-12-04 with three new sections (6c art direction, 6d characters & aliens look, 6e playtest bot) and sprint under "later ideas". Its plan puts the graphics milestone and the playtest bot before M7, but M7 and M9 are already done, so they are queued after M8 instead:

1. **M8 Batch testing** (+ tile IDs, style tags, Heavy → Assault, lower camera angle, bridges; terrain height data) – done.
2. **G Graphics milestone** – done 2026-12-04 (chibi models approved and in play the same day). Sections 6c + 6d (palette, building details and roofs from the stored style tags, streets, post-processing, chibi squad + aliens with a lineup screenshot for review first). **Terrain height rendering goes here too** (the ground, roads and buildings get rebuilt anyway; the elevation data is ready from M8).
3. **Gameplay additions (user request 2026-12-04)** – done 2026-12-04: 12–20 aliens per level, Brick carries the RK-7 Rowhouse rifle.
   - **More enemies:** raise the number of aliens per level (today 8–15) – tune with the batch/playtest data so levels stay winnable.
   - **Characters in scale with the buildings (user request 2026-12-04, overrides 6d's "~1.3× realistic scale"):** soldiers and aliens must not look oversized next to houses – a soldier ~1.8 m tall against 3.2 m storeys. Done together with the new chibi models in G (chibi proportions, real-world height; readability comes from outlines, colour and rings instead of size).
   - **Assault class gets an assault rifle:** Brick (Assault) swaps the Breacher shotgun for a fictional assault rifle (automatic, mid range); the charge ability stays. The new chibi Brick model in G already carries the rifle.
4. **P Playtest bot** – section 6e (pure deterministic `src/sim/` with fixed timestep + command interface, headless runner, bot profiles, replays, report, balance targets, tuning sweeps). Runs nightly next to `npm run batch`.
5. **M10 Mission variety + place-based gameplay** – sections 5 and 6. Done in the night run 2026-12-04 (before P, as the overnight brief orders).
6. **M11 Neighboring tiles & campaign map** – section 7 (tile ids exist from M8).
7. Later ideas (section 8, incl. sprint and destructible cover) – only when asked.

# Not on my street: Alien Invasion

A cartoony top-down squad stealth/action game that runs in the browser. Type in a real place, such as your own street, and fight an alien invasion there. The level is generated live from OpenStreetMap data. The repo is named `Zip-Code-Zero`; the game is called **Not on my street: Alien Invasion**.

Live demo: https://thomasronnerfalt-spec.github.io/Zip-Code-Zero/

Status: milestones 1–9 are done (setup, map generation, level rendering, squad, aliens & stealth, mission loop + tactical pause, globe start screen + zoom-in dive with shareable links, batch testing + bridges + tile ids, polish + adaptive audio), plus mouse look and a minimap. The graphics milestone G is done too (palette, detailed buildings and roofs, painted streets, terrain height, post-processing, alien growths and pods); with new chibi characters at real scale (compare them on `lineup.html`). Since then: more enemies + the Assault rifle, and **M10** (five mission types, terrain profiles, hedges along villa plots; pick a mission on the start screen). Night run 2026-12-04: see `NIGHT_REPORT.md`.

The full spec (original brief + design update) is in [`docs/spec.md`](docs/spec.md).

## Design overview

This summarizes the design update that applies from M4 onward. Details are in `docs/spec.md`.

- **Name.** The game is called *Not on my street: Alien Invasion* (earlier working titles are retired; the first one was a trademarked name and must never be used).
- **The hook is a globe intro.** The start screen is a slowly rotating stylized 3D Earth with a search box and glowing pins for featured places. Picking a place starts a continuous 4–6 s dive:
  - It begins from orbit (Blue Marble or toon Earth).
  - It continues through flat map tiles behind a swappable `TileProvider`.
  - It ends at street level, where the generated buildings rise out of the map.
  - Map fetching and generation are hidden inside the flight. Shared links (`?lat=&lon=&seed=`) skip the globe and only do a short dive. This arrives in M7.
- **Fog of war only covers enemies.** Streets and buildings are always fully visible. Aliens are visible only while a squad member has line of sight, and the last known position shows as a fading silhouette for about 10 s. This arrives in M5.
- **Violence is cartoony (around PEGI 12).** There is no blood. Hits make colorful alien goo, and dead aliens dissolve. Downed squad members collapse with a marker. Aliens feel threatening through their design, sound and behavior.
- **No civilians.** The only humans ever shown are neighbors trapped in pods in the Rescue mission, and they can never be shot.
- **Mission variety, data-driven (M10).** The missions are Disable the Beacon, Rescue, Destroy the Spire, Hold the Line and Steal the Tech.
- **The place shapes the gameplay (M10).** Each level gets a terrain profile:
  - Parks have long sightlines.
  - Villa areas have hedges and fences that make stealth routes.
  - Dense centres have alleys.
  - Water creates chokepoints at bridges.
- **Audio (M9).** Music is adaptive in layers: explore, tension, combat and cooldown, plus stingers. World sounds are positional 3D audio, and alien sounds give early warning through the fog of war. Ambience depends on the place. There are volume sliders and M mutes. All files are listed in `src/audio/manifest.ts`, with CC0 sources recorded in `assets/audio/CREDITS.md`. Globe intro sounds come with M7.
- **Neighboring tiles and campaign (M11).** The world uses fixed 400 m tiles with stable IDs; the ID system is added to mapgen in M8. An alien barrier surrounds each level, and winning a mission frees one neighboring tile.
- **Kept open for later, not built now:**
  - adaptive aliens
  - day/night
  - regional building styles (the style-related OSM tags are stored from M8)
  - landmarks
  - destructible cover (props are data-driven with health and cover value)
  - a light base layer and co-op

**Milestones:** M4 Squad → M5 Aliens & stealth (+ visibility, goo) → M6 Mission loop + tactical pause → M7 Hook (globe + dive, URLs) → M8 Batch testing (+ tile IDs, style tags, Heavy → Assault, lower camera angle, bridges, elevation data) → M9 Polish (+ audio) → **G** Graphics milestone (art direction, chibi characters, terrain height) → **P** Playtest bot → M10 Mission variety + place-based play → M11 Neighboring tiles & campaign map.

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
npx tsx scripts/fetch-one.ts <name> <lat> <lon>   # save a real (trimmed) Overpass response as a fixture
npx tsx scripts/trim-fixture.ts <file…>     # shrink an existing fixture (clip huge lakes/seas to the play area)
```

In the game, the start screen's **Dev menu** loads any fixture without network access.

## Batch testing (map generator)

```bash
npm run batch -- --fixtures                                   # offline: every file in fixtures/
npm run batch -- --random 100 --bbox 17.9,59.28,18.15,59.37   # random places in a box (minLon,minLat,maxLon,maxLat)
npm run batch -- --points places.csv                          # one "lat,lon[,name]" per line
```

Options: `--size 400`, `--seed 1`, `--delay 12` (seconds between Overpass requests – be polite, the servers are shared),
`--rand-seed 42` (same random places every night), `--no-elevation`, `--out batch-results`, `--cache .cache`.

For every place it fetches OSM data (cached on disk in `.cache/overpass/`), runs `mapgen`, checks that the objective,
extraction and every alien can be reached from the player spawn, and looks up the terrain height (free AWS Terrain
Tiles, cached in `.cache/elevation/`). It writes `batch-results/batch-<time>.csv` with: name, lat, lon, tileId, ok,
reason, flags (`unreachable`, `few-buildings`, `slow`, `bridges`, `hilly`, `no-elevation`), generation and fetch time,
element/building/road/area/alien/bridge counts, highest bridge deck, buildings with style tags, relief (p95−p5
height), steepest slope and min/max height. Failures are rows in the CSV, not crashes; a summary is printed at the end.

**Nightly on a home server (cron):**

```cron
# every night at 03:15: 100 random places around Stockholm, same places each night, keep a log
15 3 * * * cd /home/me/Zip-Code-Zero && git pull -q && npm ci --silent && npm run batch -- --random 100 --bbox 17.9,59.28,18.15,59.37 --rand-seed 42 >> batch-results/cron.log 2>&1
```

Use a new `--rand-seed` (or leave it out) to sample new places; the disk cache keeps repeat runs free.
On Windows the same command runs from Task Scheduler.

**Deploy:** pushing to `main` runs `.github/workflows/deploy.yml` (test → build → GitHub Pages).
Pages must be enabled with source "GitHub Actions" (Settings → Pages).

See `DECISIONS.md` for choices made along the way, `docs/spec.md` for the full spec, `docs/level-format.md` for the level format and `docs/controls.md` for controls.

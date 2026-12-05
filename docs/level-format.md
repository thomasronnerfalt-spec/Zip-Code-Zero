# Level format

`src/mapgen` turns raw Overpass JSON into a `Level` (see `src/mapgen/types.ts`). A `Level` is plain JSON
(`JSON.stringify(level)` round-trips) and contains everything needed to rebuild the walkability grid
with `buildGrid(level)` – generation and rebuild produce identical grids (tested).

## Coordinates

- Local metric coordinates, origin = requested centre. **x = east, z = south**, units = meters.
- Equirectangular projection around the centre (`src/mapgen/project.ts`).
- The level covers the square `[-sizeM/2, sizeM/2]²` (default 400 m, max 600 m). All geometry is clipped to it.
- Values are rounded to centimetres (rotations to 1/1000 rad) to keep JSON small.

## Shape

```ts
type Level = {
  version: 1;
  meta: { name; lat; lon; sizeM; seed; source: "OpenStreetMap"; generated /* ISO time */; tileId? /* world tile, e.g. "t41554_28129" */; region? /* "nordic" – coarse lat/lon lookup, picks the style pack */ };
  buildings: { id; polygon: Ring; holes?: Ring[]; heightM; kind: "residential"|"commercial"|"industrial"|"school"|"church"|"other";
               style?: { roofShape?; roofColour?; roofMaterial?; colour?; material?; levels?; roofLevels?; type? } /* raw OSM style tags */ }[];
  roads:     { id; line: Vec2[]; widthM; kind: RoadKind; bridge?: { layer /* ≥1 */; deckM /* deck height, m */ } }[];
  areas:     { id; polygon: Ring; holes?: Ring[]; kind: "park"|"grass"|"forest"|"water"|"parking"|"plaza"|"garden"|"driveway" }[];
  plots?:    { building: number; polygon: Ring; front: Vec2 | null; edge: "hedge"|"fence"|"wall"|"open" }[];  // villa plots (mapgen/plots.ts)
  trees:     Vec2[];
  props:     { kind: "car"|"dumpster"|"busstop"|"fence"|"crates"|"hedge"; pos: Vec2; rotY }[];
  profile?:  { kind: "dense"|"residential"|"open"|"water"|"mixed"; buildingShare; greenShare; waterShare; houseShare; avgHeightM }; // M10
  spawns:    { player: Vec2; aliens: Vec2[]; objective: Vec2; extraction: Vec2 };
  terrain?:  { stepM /* 10 */; heights: number[] /* row by row along z from (−size/2, −size/2), m, relative to the player spawn */ };
};
type Vec2 = [x, z];
type Ring = Vec2[]; // open: first point is not repeated
```

Changes vs. the original brief: `version`, `meta.seed`, optional `holes` (courtyards, lake islands),
and `RoadKind` is a fixed set: motorway, primary, secondary, tertiary, residential, service, pedestrian,
footway, path, cycleway, steps, track, rail, other.

- `terrain` is drawn only (ground, roads, buildings, characters are lifted onto it); gameplay stays on the flat 2D grid.
  It is left out when the place is flat (relief under 1.5 m). Source: AWS Terrain Tiles (Terrarium, z14), loaded during the
  flight with a 6 s timeout; fixtures carry the same data in a `relief` field so tests and offline play have hills.
- `id` is the OSM id prefixed with `w` (way) or `r` (relation); a suffix `_n` marks pieces of a split/clipped shape.
- `areas` are sorted in draw order: grass, park, forest, plaza, parking, water.
- `rotY` follows Three.js: rotation about +Y; a prop's local +X axis points along `(cos rotY, -sin rotY)` in (x, z).
  Prop footprints (length along local X × width along local Z) are in `PROP_SIZE` in `grid.ts`.

## Walkability grid (`Grid`, 1 m cells)

| Flag | Meaning |
|---|---|
| `BLOCK_MOVE` | buildings, water, trees, props, outer border |
| `BLOCK_SIGHT` | buildings |
| `COVER` | low cover: trees, cars, crates, fences… |
| `ROAD` | any road/path surface (used for spawn placement) |
| `WATER` | water |
| `BRIDGE` | bridge deck (walkable, also over water); `grid.deck[i]` holds its height |
| `UNDER` | a deck with a road/rail running underneath (two levels; see `standHeight`) |

`buildingId` maps a cell to its index in `level.buildings` (used for building fade-out).
Bridges are added after water and normal roads (`addRoadsAndBridges`), lowest layer first. Deck height: 5 m × layer
over roads/rail, 1.8 m over water, 1.2 m otherwise, with ramps at unclipped ends (`deckHeight`).
`findPath` (A*, 8-dir, no corner cutting), `lineOfSight` (DDA raycast) and `walkableLine` live in `pathfind.ts`.

## Generation rules (summary)

- Buildings: `height` → `building:levels × 3.2 m` → defaults (house 7, apartments 15, commercial 10, industrial 8,
  school 10, church 14, garage/shed 3, other 8). Buildings < 12 m² are dropped.
- Polygons are clipped to the square and simplified with Douglas–Peucker (0.5 m).
- Rivers/canals/streams given only as lines become chains of water quads.
- Props are scattered deterministically from `seed` + location: parked cars along roads, rows in parking lots,
  dumpsters/crates, bus stops from OSM nodes, fence segments from `barrier=fence|wall|hedge`, and (M10) generated `hedge` segments along residential streets in front of small houses, with a gate every 12.5 m.
- Trees: OSM tree nodes, tree rows, and scatter in forests/parks/grass.
- Spawns are placed on the largest connected walkable region: player on a road 12–45 m from an edge, objective on
  open ground near the centre, extraction near the opposite edge (far by walking distance), 12–20 aliens (at least 8 on cramped maps; `tuning.aliens`) ≥ 45 m from
  the player, spread ≥ 12 m apart, biased toward the objective.

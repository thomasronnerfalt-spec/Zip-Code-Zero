# AA art pass – Stockholm (2026-12)

Goal: lift the Stockholm levels from "clean toy diorama" to a rich, warm **stylized AA look** without breaking the
art direction in `spec.md` §6c (Islanders-inspired, toy-like, colour and light do the work) or gameplay
readability (§6d). Target: 60 fps on an ordinary laptop. Everything here is render only: mapgen, grid, simulation
and replays never see it, so bots and replays are unchanged.

## Step 1 – reference and baseline

**Stockholm character we aim for** (described, not copied from any image):
- *Stenstad* (Södermalm, Östermalm, Vasastan, 1880–1930): 5–7 storey plastered blocks in ochre, saffron, soft pink,
  pale green and off-white; white window frames with glazing bars; a white cornice under the eave; granite plinth;
  black, grey or red-painted standing-seam sheet-metal roofs that slope down to the street and the courtyard, with
  rows of dormers and brick chimneys; copper-green roofs on landmarks; fire walls where neighbours differ in height.
- *Gamla stan*: narrow medieval houses, warm render, steep red-brown or black roofs, cobbled lanes and squares.
- *Funkis and miljonprogram* (Tensta, 1930–75): free-standing slabs, plain light render, buff or brown brick,
  wide windows, rows of concrete balconies, flat roofs with a parapet.
- *Hammarby Sjöstad* (2000s): light render and wood, glass balconies, flat roofs, canals and quays.
- *Villa Stockholm* (Danderyd): falu-red, yellow and white timber houses, gardens, hedges, trampolines.
- *Street*: granite kerbs, wide pavements, lamps hung on wires over the street, bike racks, benches, parked cars,
  boats at granite quays, low Nordic sun with long shadows.

**Fixed views** (`scripts/dev/aa-shots.ts`): Södermalm, Gamla stan, Östermalm, Hammarby Sjöstad, Danderyd, Tensta;
seed 2, beacon mission, 400 m; three cameras each – `play` (start view), `close` (26 m, tilted toward the horizon)
and `wide` (95 m). Output in `test-results/aa/<label>/`, plus `budget.json` (meshes, triangles, instances, fps).

**Budget** (before the pass): 250 meshes, 100–165 k triangles per level, 60 fps on the dev GPU. Ceiling for the
pass: ≤ 300 meshes, ≤ 400 k triangles, still 60 fps; the low-quality setting must stay usable on phones.

**Biggest problems found** (before images): stone-city blocks have flat roofs and read as boxes; windows are flat
painted rectangles; plain ground is a dead khaki plane; water is a flat colour; few street details in the city;
the level edge is an empty plane; lighting is the same flat noon everywhere.

## Step 2 – buildings (render/cityRoof.ts, render/buildings.ts)
Sloped sheet-metal band roofs on blocks (no slope against a neighbour → roofs meet, fire walls show), dormers and
chimneys, cornice, string course and granite plinth on street/yard edges, free-standing slabs get a post-war look
with balcony rows and a parapet, windows with sky reflection, curtains, recess shadow and glazing bars, standing
seams on metal roofs, tagged OSM colours toned down to the palette.

## Step 3 – materials, ground and water (render/groundPaint.ts)
Procedural surfaces painted into the ground texture once per level: asphalt grain and patch repairs, 1.5 m pavement
slabs, cobbles on pedestrian streets and squares, mottled lawns and forest floor, open yards as grass patches and
worn ground (more grass where the measured green share is higher). Water is cut out of the ground and drawn 0.55 m
lower with granite quay walls (earth banks outside dense places), animated ripples and a sky fresnel. Facades get
subtle plaster unevenness and splash dirt. The toon shading stays (it matches the characters, spec §6d).

## Step 4 – street life
Shopfronts in ~45 % of city ground floors (all commercial ones): display windows, doors, a dark fascia, awnings in
six canvas colours on the street side. Stockholm streets also get benches and green litter bins; boats moor along
quays wide enough for them. Nothing new is cover: all of it is render only and none of it blocks movement or sight.

## Step 5 – moods and finish (render/mood.ts, render/ambience.ts)
Four lighting moods picked per level (seed + place; `?mood=day|golden|overcast|dusk` overrides): clear day, golden
hour, overcast, dusk with ~40 % lit windows, glowing lamps and warm light pools. A gradient sky dome, drifting cloud
shadows on the ground, gulls circling, and a low-detail city / villa ring / woods beyond the alien barrier that
fades into the fog.

**Budget after the pass**: 256–324 meshes (incl. characters and effects), 110–206 k triangles, 60 fps on the dev GPU
in all six places. Before/after sheets: `npx tsx scripts/dev/aa-compare.ts` → `test-results/aa/compare-*.png`.

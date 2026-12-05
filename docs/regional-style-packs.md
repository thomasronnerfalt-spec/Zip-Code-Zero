# Regional style packs – Europe + US (later milestone)

Goal: a player instantly feels "this is *my* kind of town", even though buildings are generated. Each region gets a **style pack**: palette, roof rules, facade details and street props – all within our Islanders-inspired toy look (section 6c). Same geometry generator, different "skins" and rules.

Do NOT build before the demo milestones are done. Now: make sure `mapgen` reads and stores `roof:shape`, `roof:colour`, `roof:material`, `building:colour`, `building:material`, `building:levels`, `building:part`, `start_date`/`building:age` where present, and the country code (from Nominatim or a coarse country lookup).

## How a style is picked

1. **Region** from country code (+ a few sub-regions, e.g. US South vs New England is a later refinement).
2. **Building context** from OSM: building type (house, terrace, apartments, commercial, industrial, church), height/levels, footprint size, density of the area (city core vs suburb vs village), and age tags if present.
3. **Explicit OSM tags win** when they exist (e.g. `roof:colour=green` → copper-green roof even outside Stockholm).
4. Unknown country → a neutral "Generic European" or "Generic North American" pack.

Each pack is a data file (`src/render/styles/<id>.json`), so new regions can be added without code changes.

## Style packs

| ID | Regions | Typical buildings | Facade & palette | Roofs | Street details |
|---|---|---|---|---|---|
| `nordic-stone-city` | Stockholm, Oslo, Helsinki, Gothenburg city cores | 5–7 storey plastered blocks around courtyards | Ochre, saffron, soft pink, pale green, off-white render; window rows with white frames | Black or grey sheet metal, copper-green on landmarks, dormers | Bike racks, cobble/granite curbs, street lamps on wires |
| `nordic-villa` | Swedish/Norwegian/Finnish suburbs & villages | Detached 1–2 storey timber houses, garages | Falu red, mustard yellow, white, pale grey wood panels with white trim | Gabled, dark red/black tiles | Hedges, picket fences, mailboxes, trampolines, flagpoles |
| `danish-brick` | Denmark, northern Germany | Brick row houses and apartment blocks | Red/yellow brick, white windows | Red clay tiles, gabled | Many bikes, low hedges |
| `uk-terrace` | UK, Ireland | Long terraces, semi-detached houses | Red-brown brick, white bay windows, colourful front doors | Grey slate, chimneys with pots | Red post boxes (generic red pillar shape), low brick walls, wheelie bins |
| `paris-haussmann` | Paris & large French cities | 6–7 storey cream stone blocks with continuous balconies | Cream/limestone, wrought-iron balcony lines (thin dark strips) | Blue-grey zinc mansard roofs with dormers, chimney rows | Plane trees, kiosks, café terraces (empty chairs) |
| `dutch-gable` | Amsterdam, Dutch & Belgian old towns | Narrow, tall canal houses | Dark brown/red brick, white window frames | Stepped or bell gables facing the street | Canals, bikes everywhere, narrow streets |
| `german-altbau` | German, Austrian, Swiss cities | 4–5 storey ornate apartment blocks | Pastel render, decorative cornices (simple bands) | Red tiles or grey slate, dormers | Tram lines, kiosks, bike lanes |
| `half-timbered` | German/Central European old towns, Alsace | Small 2–4 storey village/old-town houses | White render with dark timber pattern (simple geometric decal) | Steep red tile roofs | Cobblestone plazas, fountains |
| `mediterranean` | Spain, Portugal, Italy, Greece, southern France | 2–5 storey houses and blocks | White, sand, terracotta, ochre; shutters (green/blue) | Terracotta clay tiles or flat roofs with terraces | Palm/olive trees, scooters, awnings, narrow alleys |
| `central-east-panel` | Poland, Czechia, Baltics, Balkans, eastern Germany | Mix: pastel baroque old towns + large panel blocks (8–12 storeys) | Pastel old towns; grey/beige panels with colourful painted stripes on blocks | Flat on panel blocks, tiles on old towns | Courtyard playgrounds, garages, trams |
| `alpine` | Alps (CH, AT, Bavaria, N. Italy) | Chalets, small hotels | Dark wood upper floors, white lower floors, flower boxes | Wide, shallow gabled roofs with big overhangs | Firewood stacks, fences, slopes (later, with elevation) |
| `us-suburb` | US/Canada suburbs | Detached 1–2 storey houses with garages | Siding in pastel blues, greys, beige, white trim; front porches | Asphalt shingles (grey/brown), hipped or gabled | Lawns, driveways, mailboxes on posts, basketball hoops, fire hydrants |
| `us-downtown` | US city centers | Glass/steel towers, mid-rise brick | Blue-grey glass curtain walls, tan/brown brick | Flat with rooftop units, water towers (NYC) | Wide roads, traffic lights, newspaper boxes, yellow-ish taxis (generic) |
| `us-brownstone` | NYC, Boston, Philadelphia rowhouse areas | 3–5 storey rowhouses with stoops | Brownstone/red brick | Flat with cornice | Stoops, fire escapes, street trees |

## Rules

- Keep it **stylized and simple**: patterns are simple geometry or flat decals, never photo textures.
- Palettes stay soft/pastel to match 6c; the alien accent colors remain unique to aliens.
- No real brand logos, shop names or trademarked designs (generic post boxes, taxis, kiosks only).
- Landmarks (section 8) override the style pack for specific buildings.

## Rollout

1. `nordic-stone-city` + `nordic-villa` (test on Stockholm and Danderyd-type suburbs). **Done 2026-12-04** – see DECISIONS.md and `docs/screenshots/style-packs/`.
   Villa eras + plots added 2026-12-05.
   **2026-12-05: villa packs `us-suburb`, `uk-terrace`, `mediterranean`** (villa context only – their city/downtown
   halves are still to come). Each has its own eras (`eras` + `eraMix` in the JSON), plot boundaries
   (`PLOT_STYLES` in mapgen/plots.ts) and villa-street treatment. Screenshots: Levittown, Pasadena, Stoneleigh,
   Leeds, Sant Cugat, Torrelodones.
   **2026-12-05: city packs `us-downtown`, `uk-city`, `med-city`, `euro-city`** – `euro-city` is a first,
   shared stand-in for `paris-haussmann` / `german-altbau` across continental Europe (new region `eu`). New facade
   patterns: cut stone with iron balconies (9), render with shutters (10), glass curtain wall (11, US towers ≥ 30 m).
   Kerb details: hydrants (US), bollards (UK, EU), potted plants (Med), bike racks (EU). Screenshots: Chicago Loop,
   Back Bay, Islington, York, Eixample, Trastevere, Marais, Prenzlauer Berg.
   **2026-12-05: Denmark, the Netherlands and Germany** – regions `dk`, `nl` (+ Flanders/Brussels), `de` (+ Austria,
   German-speaking Switzerland). Packs `danish-city` / `danish-villa`, `dutch-city` (steep street gables on narrow
   canal houses) / `dutch-villa`, `german-city` (Altbau, facade 12) / `german-villa` (incl. half-timbered era,
   facade 13). Dutch villa streets are paved in red brick. Screenshots: Nørrebro, Gentofte, Jordaan, Utrecht,
   Amstelveen, Prenzlauer Berg, Schwabing, Kleinmachnow.
2. `us-suburb` + `us-downtown` (biggest Steam market).
3. `uk-terrace`, `paris-haussmann`, `german-altbau`, `mediterranean`.
4. The rest.

Validate each pack with Playwright screenshots of 3–5 real locations per region before moving on.

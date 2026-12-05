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

## 3. P – deterministic headless sim + replays: done

- `src/sim/`: a fixed 60 Hz timestep over the existing pure game session. All player actions are `Command`s, so
  level + seed + command log = a replay. The browser plays through the same `Sim`; gameplay code is unchanged.
- Determinism is proven in unit tests: scripted run + full bot run → JSON → replay ⇒ identical state hash and tick
  count; different seed ⇒ different hash. Unit 140 → 148 tests, e2e 18 → 19, all green.
- Replays play in the game: `?replay=<url>` or drop a `.json` on the window (+/− speed, Space pause, Esc leave).
- Bots (`src/sim/bot.ts`): stealth, aggressive, tactical, novice. They only use what a player sees.

## 6. Swedish style packs: done

- `nordic-stone-city` + `nordic-villa` as data files (`src/render/styles/*.json`), picked from a coarse region
  lookup + building context; explicit OSM tags win. White window frames, timber boards, dormers, copper landmarks,
  falu red / mustard villas with dark gabled roofs, and render-only mailboxes, flagpoles, trampolines, lamps on wires
  and bike racks.
- Screenshots of 5 real places in `docs/screenshots/style-packs/` (Gamla stan, Södermalm, Vasastan, Djursholm,
  Enskede).

## 7. M11 – neighbouring tiles & campaign map: done (basic)

- Energy barrier around the level; a campaign win frees the tile and lets you bring down one neighbour's barrier;
  the invasion spreads one tile per win; campaign map (start screen + end screen); resources/recruits counted.
- Not done: spending resources, recruits joining the squad, alien counter-attacks on freed tiles.

## 4. Bot runs + HTML report: done

10 000 runs: 25 levels (7 fixtures + 18 of 20 random Stockholm levels) × 20 level seeds × 5 missions × 4 bots, 25 min.
Report: `playtest-report/night/index.html` (gitignored, regenerate with `npm run playtest -- --levels fixtures,random:20 --runs 20 --out playtest-report/night`).
Screenshot + summary: `docs/playtest/night-report.png`, `docs/playtest/night-summary.json`. All balance targets **fail**:

| Target | Result | Goal |
|---|---|---|
| novice / aggressive / stealth / tactical win rate | 100 / 99 / 98 / 98 % | 20–40 / 40–60 / 60–80 / 70–90 % |
| median mission time | 2.7 min | 5–10 min |
| stealth alerts vs aggressive | 6.8 vs 9.1 (74 %) | ≤ 60 % |

## 5. Tuning sweeps: done (report only – tuning.ts unchanged)

5 sweeps × 5 values, fixtures × 4 seeds × 5 missions × 4 bots (560 runs per value). Raw data in `docs/playtest/sweep-*.json`,
charts in `playtest-report/night/sweep-*.html`. "Miss score" = how far the win rates/median are outside the targets.

| Parameter(s) | Now | Best tested | Win rate nov / agg / ste / tac | Median min | Miss score now → best |
|---|---|---|---|---|---|
| aliens.countMin, aliens.countMax | 12 / 20 | 18 / 30 (×1.5) | 100% / 96% / 99% / 100% | 2.8 | 1.49 → 1.48 |
| aliens.drone.damage | 8 | 8 (×1) | 100% / 96% / 100% / 100% | 2.7 | 1.49 → 1.49 |
| aliens.drone.hp, aliens.brute.hp | 60 / 180 | 132 / 396 (×2.2) | 99% / 96% / 94% / 99% | 2.7 | 1.49 → 1.40 |
| aliens.hitChanceNear, aliens.hitChanceFar | 0.75 / 0.25 | 0.75 / 0.25 (×1) | 100% / 96% / 100% / 100% | 2.7 | 1.49 → 1.49 |
| stealth.detectRate | 1.1 | 2.42 (×2.2) | 100% / 96% / 100% / 99% | 2.7 | 1.49 → 1.49 |

**Result: no single alien parameter moves the balance**, even at ×2–3 (drone damage ×3, hit chance ×1.8, detect
rate ×2.2, ×2 aliens, ×2.2 hp). The best (alien hp ×2.2) only lowers stealth to 94 %. The squad's combined
auto-fire kills aliens before they matter, so the fix has to be on the squad side (see recommendations).

## Summary

**Done:** audit, M10, P (sim + replays + determinism tests), bot runs + HTML report, Swedish style packs, M11 (basic).
**Not done:** spending campaign resources/recruits; gamepad/touch.

### Top 5 balance findings
1. **Far too easy.** Every bot wins about 98–100 %, even the novice (42 % hit rate, almost never loses a soldier: 0.01 lost per run).
2. **Aliens hardly hurt the squad.** Aggressive takes about 3 HP of damage per mission. A single drone dies within about 2 s of being alerted and fires about 1 shot, because all three squad members auto-fire (checked by hand in `scripts/dev/drone-check.ts`).
3. **Missions are short**: median 2.7 min (target 5–10). Hold is longest at 4.8 min; beacon, spire and steal take about 2.2 min.
4. **Difficulty depends on the level layout, not the mission type.** When runs fail, all five missions tend to fail on the same level seed. Example: random 1 #13 (water) puts the objective 60 m from the player with 5 aliens 46 m away, and the squad is wiped in 21 s.
5. **Stealth is barely quieter than aggressive** (74 % of the alerts vs the ≤ 60 % target). Stealth has the most timeouts (57): on random 15 a path exists, but the stealth bot waits forever. That is a bot limitation, not a broken level.

### Recommended tuning
The sweeps show that alien numbers alone can't fix it (section 5), so the order is:
- Then raise alien hp ×2 (the only lever that moved anything in the sweeps), together with drone damage ×2.
- **First:** weaken follower auto-fire – `squad.reactionSeconds` 0.8 → 2.0 and a hit-chance penalty for followers, or only let followers fire when the active soldier fires. Sweep this next (it was not in tonight's 5).
- Keep the objective ≥ 120 m from the player spawn, so missions get longer and fewer start in a firefight.
- Make the novice bot weaker before trusting its numbers (aimError 0.16 → 0.3, react 0.9 → 1.5 s).

### Broken levels
- random 12 and random 13: "no large walkable area" on every seed (generation problem).
- random 1 #13: unfair spawn (see finding 4).

### Replays worth watching
In the report table: random 15 #1 (stealth bot stuck), random 1 #13 (21-second wipe), park-water #19 hold (slowest win), city-block #17 hold (closest call).

### Next step
Sweep follower auto-fire (`squad.reactionSeconds`, follower accuracy) → change tuning.ts → re-run the bots. Fix the stealth bot's endless waiting and the "no walkable area" levels.

## Follow-up 2026-12-05 (morning): harder aliens

On request: following squad members no longer shoot (only the leader), and the aliens got tougher – see DECISIONS.md.
Bots on 25 levels × 4 seeds: novice 22 % · aggressive 68 % · stealth 58 % · tactical 80 % (was ~98–100 % for all).
Still open: aggressive slightly above target, stealth slightly below (partly bot timeouts), median mission 2.4 min.

import { BLOCK_MOVE, BRIDGE, ROAD, bfsDistance, clearanceMap, components, type Grid } from "./grid";
import type { Rng } from "./rng";
import type { Spawns, Vec2 } from "./types";
import { tuning } from "../game/tuning";

export class SpawnError extends Error {}

/**
 * Place player, objective, extraction and aliens on the largest connected walkable region,
 * so everything is mutually reachable by construction.
 */
export function placeSpawns(g: Grid, rng: Rng): Spawns {
  const n = g.size, half = g.half;
  const { labels, largest, sizes } = components(g);
  if (largest < 0 || sizes[largest]! < 400) throw new SpawnError("no large walkable area");
  const clear = clearanceMap(g);
  const inMain = (i: number) => labels[i] === largest;
  const onGround = (i: number) => inMain(i) && !(g.flags[i]! & BRIDGE); // player, beacon, exit: not on a bridge deck
  const pos = (i: number): Vec2 => g.center(i % n, (i / n) | 0);
  const edgeDist = (i: number, edge: number) => {
    const ix = i % n, iz = (i / n) | 0;
    return [iz, n - 1 - ix, n - 1 - iz, ix][edge]!; // 0=N 1=E 2=S 3=W
  };
  const choose = (cands: number[], k: number) => cands[Math.floor(rng() * Math.min(k, cands.length))]!;

  // --- player: on a road near an edge ---
  const firstEdge = Math.floor(rng() * 4);
  let player = -1, playerEdge = firstEdge;
  outer: for (const needRoad of [true, false]) {
    for (let e = 0; e < 4; e++) {
      const edge = (firstEdge + e) % 4;
      const cands: number[] = [];
      for (let i = 0; i < n * n; i++) {
        if (!onGround(i) || clear[i]! < 2) continue;
        if (needRoad && !(g.flags[i]! & ROAD)) continue;
        const d = edgeDist(i, edge);
        if (d >= 12 && d <= 45) cands.push(i);
      }
      if (cands.length) {
        // prefer cells closer to the middle of that edge
        cands.sort((a, b) => sideOffset(a, edge) - sideOffset(b, edge) || a - b);
        player = choose(cands, Math.max(20, cands.length >> 3));
        playerEdge = edge;
        break outer;
      }
    }
  }
  if (player < 0) throw new SpawnError("no player spawn");
  function sideOffset(i: number, edge: number) {
    const ix = i % n, iz = (i / n) | 0;
    return Math.abs((edge % 2 === 0 ? ix : iz) - half);
  }

  const fromPlayer = bfsDistance(g, player);

  // --- objective: open ground near the centre ---
  let objective = -1;
  for (const minClear of [4, 3, 2, 1]) {
    const cands: number[] = [];
    for (let i = 0; i < n * n; i++) if (onGround(i) && clear[i]! >= minClear && fromPlayer[i]! > 40) cands.push(i);
    if (!cands.length) continue;
    const c = (i: number) => Math.hypot((i % n) - half, ((i / n) | 0) - half);
    cands.sort((a, b) => c(a) - c(b) || a - b);
    objective = choose(cands, 12);
    break;
  }
  if (objective < 0) throw new SpawnError("no objective spot");

  // --- extraction: far side, far by walking distance ---
  const opposite = (playerEdge + 2) % 4;
  let extraction = -1;
  for (const band of [45, 90, Infinity]) {
    const cands: number[] = [];
    for (let i = 0; i < n * n; i++) {
      if (!onGround(i) || clear[i]! < 2 || edgeDist(i, opposite) > band) continue;
      cands.push(i);
    }
    if (!cands.length) continue;
    cands.sort((a, b) => fromPlayer[b]! - fromPlayer[a]! || a - b);
    extraction = choose(cands, 10);
    break;
  }
  if (extraction < 0) throw new SpawnError("no extraction spot");

  // --- aliens: countMin–countMax (tuning.ts), spread out, biased toward the objective ---
  const { countMin, countMax, countFloor } = tuning.aliens;
  const count = countMin + Math.floor(rng() * (countMax - countMin + 1));
  const P = pos(player), O = pos(objective), X = pos(extraction);
  const cands: number[] = [];
  for (let i = 0; i < n * n; i += 2) {
    if (!inMain(i) || clear[i]! < 1) continue;
    const p = pos(i);
    if (Math.hypot(p[0] - P[0], p[1] - P[1]) < 45 || Math.hypot(p[0] - X[0], p[1] - X[1]) < 15) continue;
    cands.push(i);
  }
  if (cands.length < countFloor) throw new SpawnError("not enough room for aliens");
  const aliens: Vec2[] = [];
  for (let tries = 0; aliens.length < count && tries < 5000; tries++) {
    const p = pos(cands[Math.floor(rng() * cands.length)]!);
    const dObj = Math.hypot(p[0] - O[0], p[1] - O[1]);
    if (rng() > 1 / (1 + (dObj / 70) ** 2)) continue; // bias toward objective
    const minSep = tries < 3000 ? 12 : 6;
    if (aliens.some((a) => Math.hypot(a[0] - p[0], a[1] - p[1]) < minSep)) continue;
    aliens.push(p);
  }
  if (aliens.length < countFloor) throw new SpawnError("could not place enough aliens");

  // sanity: everything walkable
  for (const p of [P, O, X, ...aliens]) if (g.flagsAt(p[0], p[1]) & BLOCK_MOVE) throw new SpawnError("spawn on blocked cell");
  return { player: P, objective: O, extraction: X, aliens };
}

import { BLOCK_SIGHT, COVER, type Grid } from "../mapgen/grid";
import { raycast } from "../mapgen/pathfind";
import { damageAlien, type Alien } from "./aliens";
import { tuning } from "./tuning";
import type { WeaponDef } from "./weapons";

export interface Tracer {
  from: { x: number; z: number };
  to: { x: number; z: number };
  /** What stopped the shot. */
  hit: "alien" | "wall" | "cover" | "none";
}

export interface ShotResult {
  tracers: Tracer[];
  kills: number;
  hits: number;
  noiseM: number;
  origin: { x: number; z: number };
  /** Ids of aliens struck (one entry per pellet that hit). */
  hitIds: number[];
  /** Set by Squad: which soldier fired. */
  shooterId?: string;
}

/**
 * Fire one trigger pull: `pellets` rays with random spread from `from` toward `angle` (radians, atan2(dx, dz)).
 * Each ray stops at the first building cell (BLOCK_SIGHT) or the first alien circle it meets. Low cover (COVER
 * cells) close to the struck alien can soak the shot. `random` is injectable for deterministic tests.
 */
export function fireWeapon(
  grid: Grid, from: { x: number; z: number }, angle: number, weapon: WeaponDef, spreadFactor: number,
  aliens: Alien[], random: () => number = Math.random,
): ShotResult {
  const C = tuning.combat;
  const out: ShotResult = { tracers: [], kills: 0, hits: 0, hitIds: [], noiseM: weapon.noiseM, origin: { ...from } };
  for (let p = 0; p < weapon.pellets; p++) {
    const a = angle + (random() * 2 - 1) * weapon.spreadRad * spreadFactor;
    const dx = Math.sin(a), dz = Math.cos(a);
    const ray = raycast(grid, [from.x, from.z], dx, dz, weapon.rangeM, BLOCK_SIGHT, COVER);
    let best: Alien | null = null, bestT = ray.dist;
    for (const al of aliens) {
      if (!al.alive) continue;
      // ray–circle intersection
      const ox = al.pos.x - from.x, oz = al.pos.z - from.z;
      const tc = ox * dx + oz * dz;
      if (tc < 0) continue;
      const d2 = ox * ox + oz * oz - tc * tc;
      const r2 = al.radius * al.radius;
      if (d2 > r2) continue;
      const t = tc - Math.sqrt(r2 - d2);
      if (t >= 0 && t < bestT) { best = al; bestT = t; }
    }
    let hit: Tracer["hit"] = best ? "alien" : ray.dist < weapon.rangeM ? "wall" : "none";
    if (best && ray.softDist < bestT && bestT - ray.softDist < C.coverNearTargetM && random() < C.coverBlockChance) {
      hit = "cover";
      bestT = ray.softDist + 0.3;
      best = null;
    }
    if (best) {
      out.hits++;
      out.hitIds.push(best.id);
      if (damageAlien(best, weapon.damage)) out.kills++;
    }
    out.tracers.push({ from: { ...from }, to: { x: from.x + dx * bestT, z: from.z + dz * bestT }, hit });
  }
  return out;
}

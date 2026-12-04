import type { Grid } from "../mapgen/grid";
import { findPath } from "../mapgen/pathfind";
import type { Rng } from "../mapgen/rng";
import type { Level, Vec2 } from "../mapgen/types";
import type { SoldierId } from "./squad";
import { tuning } from "./tuning";

export type AlienKind = "drone" | "brute";
export type AlienState = "patrol" | "suspicious" | "alert" | "search";
type P = { x: number; z: number };

export interface Alien {
  id: number;
  kind: AlienKind;
  pos: P;
  facing: number; // radians about +Y (Three.js rotation.y)
  hp: number;
  maxHp: number;
  radius: number;
  alive: boolean;
  /** Seconds since death (drives the dissolve), -1 while alive. */
  deadFor: number;
  /** Seconds since last hit (drives the hit flash). */
  hitFor: number;

  // ---- AI ----
  state: AlienState;
  stateFor: number;
  /** Detection meter 0..1 (1 = alert). */
  awareness: number;
  /** Where a suspicious/searching alien is heading or looking. */
  interest: P | null;
  /** Last known position of the squad (alert/search). */
  lastKnown: P | null;
  targetId: SoldierId | null;
  lostFor: number;
  home: P;
  route: P[];
  routeIdx: number;
  waitFor: number;
  path: Vec2[] | null;
  repathIn: number;
  cooldown: number;
  moving: boolean;

  // ---- what the player knows (fog of war) ----
  visible: boolean;
  lastSeenPos: P | null;
  lastSeenFor: number;
  taggedFor: number;

  // ---- M10 ----
  /** Eyesight multiplier (drones see farther on open ground, shorter in dense city cores). */
  visionFactor: number;
  /** Hold the Line: which wave this alien belongs to (0 = a normal level alien). */
  wave: number;
  /** Wave aliens wait off-map until their wave starts (alive = false meanwhile, so nothing sees or hits them). */
  dormant: boolean;
}

export const alienDef = (k: AlienKind) => tuning.aliens[k];

/**
 * Create the aliens at the level's spawn points. The ones nearest the objective become brutes (guards); the rest are
 * drones with short patrol routes of reachable points around their spawn.
 */
export function spawnAliens(level: Level, grid?: Grid, rng: Rng = Math.random): Alien[] {
  const ob = level.spawns.objective;
  const order = level.spawns.aliens
    .map((p, i) => ({ i, d: Math.hypot(p[0] - ob[0], p[1] - ob[1]) }))
    .sort((a, b) => a.d - b.d);
  const prof = level.profile ? tuning.profiles[level.profile.kind] : null;
  const bruteCount = Math.round(order.length * (prof?.bruteShare ?? tuning.aliens.bruteShare));
  const brutes = new Set(order.slice(0, bruteCount).map((o) => o.i));

  return level.spawns.aliens.map(([x, z], i) => {
    const kind: AlienKind = brutes.has(i) ? "brute" : "drone";
    const def = alienDef(kind);
    const home = { x, z };
    const facing = rng() * Math.PI * 2;
    return {
      id: i, kind, pos: { x, z }, facing, hp: def.hp, maxHp: def.hp, radius: def.radius,
      alive: true, deadFor: -1, hitFor: 99,
      state: "patrol" as const, stateFor: 0, awareness: 0, interest: null, lastKnown: null, targetId: null, lostFor: 0,
      home, route: kind === "drone" && grid ? makeRoute(grid, home, rng) : [home], routeIdx: 0,
      waitFor: rng() * tuning.aliens.patrolWaitSeconds, path: null, repathIn: rng(), cooldown: 0, moving: false,
      visible: false, lastSeenPos: null, lastSeenFor: 99, taggedFor: 0,
      visionFactor: kind === "drone" ? prof?.droneVision ?? 1 : 1, wave: 0, dormant: false,
    };
  });
}

/**
 * Hold the Line: the wave aliens, created up front (dormant) so ids and the renderer stay fixed. Every
 * `bruteEvery`-th one is a brute. No RNG, so the other missions keep the exact same random stream.
 */
export function makeWaveAliens(spawns: P[], startId: number): Alien[] {
  const H = tuning.missions.hold;
  const out: Alien[] = [];
  let k = 0;
  H.waves.forEach((count, w) => {
    for (let j = 0; j < count; j++, k++) {
      const kind: AlienKind = (k + 1) % H.bruteEvery === 0 ? "brute" : "drone";
      const def = alienDef(kind);
      const s = spawns[k % spawns.length]!;
      const home = { x: s.x + ((j % 3) - 1) * 1.5, z: s.z + (Math.floor(j / 3) - 0.5) * 1.5 };
      out.push({
        id: startId + out.length, kind, pos: { ...home }, facing: 0, hp: def.hp, maxHp: def.hp, radius: def.radius,
        alive: false, deadFor: -1, hitFor: 99,
        state: "patrol", stateFor: 0, awareness: 0, interest: null, lastKnown: null, targetId: null, lostFor: 0,
        home, route: [home], routeIdx: 0, waitFor: 0, path: null, repathIn: j * 0.1, cooldown: 0, moving: false,
        visible: false, lastSeenPos: null, lastSeenFor: 99, taggedFor: 0, visionFactor: 1, wave: w + 1, dormant: true,
      });
    }
  });
  return out;
}

/** A loop of reachable, walkable points around `home` (home first). */
function makeRoute(grid: Grid, home: P, rng: Rng): P[] {
  const A = tuning.aliens;
  const pts: P[] = [home];
  for (let tries = 0; tries < 40 && pts.length < A.patrolPoints; tries++) {
    const ang = rng() * Math.PI * 2, r = A.patrolRadius * (0.35 + 0.65 * rng());
    const p = { x: home.x + Math.sin(ang) * r, z: home.z + Math.cos(ang) * r };
    if (!grid.walkableAt(p.x, p.z)) continue;
    const prev = pts[pts.length - 1]!;
    if (!findPath(grid, [prev.x, prev.z], [p.x, p.z], 6000)) continue;
    pts.push({ x: Math.floor(p.x) + 0.5, z: Math.floor(p.z) + 0.5 });
  }
  return pts;
}

/** Apply damage; returns true if this killed the alien. */
export function damageAlien(a: Alien, dmg: number): boolean {
  if (!a.alive) return false;
  a.hp = Math.max(0, a.hp - dmg);
  a.hitFor = 0;
  if (a.hp === 0) {
    a.alive = false;
    a.deadFor = 0;
    a.moving = false;
    return true;
  }
  return false;
}

/** Timers that run whether or not the AI is active (hit flash, dissolve, tag, last-seen). */
export function updateAlienTimers(aliens: Alien[], dt: number) {
  for (const a of aliens) {
    a.hitFor += dt;
    if (!a.alive) a.deadFor += dt;
    a.taggedFor = Math.max(0, a.taggedFor - dt);
    a.lastSeenFor += dt;
  }
}

/** @deprecated M4 name – kept for callers that only need the timers. */
export const updateAliens = updateAlienTimers;

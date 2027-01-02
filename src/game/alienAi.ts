import { BLOCK_SIGHT, COVER, type Grid } from "../mapgen/grid";
import { difficultyMods, type DifficultyMods } from "./difficulty";
import { lineOfSight, raycast } from "../mapgen/pathfind";
import type { Rng } from "../mapgen/rng";
import { alienDef, type Alien } from "./aliens";
import { stepToward, type PathBudget } from "./nav";
import type { Soldier, Squad } from "./squad";
import { tuning } from "./tuning";

type P = { x: number; z: number };

export type NoiseKind = "step" | "shot" | "distraction" | "explosion" | "takedown" | "beacon";
export interface Noise { x: number; z: number; radius: number; kind: NoiseKind }

export type AlienEvent =
  | { type: "shot"; alienId: number; from: P; to: P; hit: boolean }
  | { type: "smash"; alienId: number; at: P; hit: boolean }
  | { type: "call"; alienId: number; at: P; radius: number } // shriek / roar that alerts others
  | { type: "suspicious"; alienId: number };

const T = tuning.stealth;
const DEG = Math.PI / 180;
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
const angleTo = (a: P, b: P) => Math.atan2(b.x - a.x, b.z - a.z);
const dist = (a: P, b: P) => Math.hypot(b.x - a.x, b.z - a.z);

/**
 * How fast `a` detects soldier `s` right now (meter units per second), 0 if it can't see them.
 * Vision is a cone (wider/longer when alerted) plus a small all-round radius, blocked by buildings; crouching
 * behind low cover hides you completely. Exported for tests and the vision-cone renderer.
 */
export function detectionRate(grid: Grid, a: Alien, s: Soldier, mult = 1): number {
  if (!a.alive || !s.alive) return 0;
  const def = alienDef(a.kind);
  const alerted = a.state === "alert";
  const range = def.visionRange * a.visionFactor * (alerted ? T.alertedVisionFactor : 1);
  const half = def.visionHalfAngleDeg * DEG * (alerted ? T.alertedVisionFactor : 1);
  const d = dist(a.pos, s.pos);
  if (d > range) return 0;
  const diff = Math.abs(wrap(angleTo(a.pos, s.pos) - a.facing));
  const inCone = diff <= half;
  if (!inCone && d > T.nearAllAroundM) return 0;
  if (!lineOfSight(grid, [a.pos.x, a.pos.z], [s.pos.x, s.pos.z], BLOCK_SIGHT)) return 0;
  if (s.crouched && d > T.nearAllAroundM) {
    const dx = (a.pos.x - s.pos.x) / d, dz = (a.pos.z - s.pos.z) / d;
    const r = raycast(grid, [s.pos.x, s.pos.z], dx, dz, Math.min(d, 2), BLOCK_SIGHT, COVER);
    if (r.softDist <= 1.6) return 0; // hidden behind a car / fence / crates
  }
  const prox = 1 - d / range;
  const centre = inCone ? 1.4 - 0.8 * (diff / half) : 0.35;
  const posture = s.crouched ? T.crouchFactor : 1;
  const motion = s.moving ? T.movingFactor : T.stillFactor;
  return T.detectRate * mult * (0.35 + 1.3 * prox) * centre * posture * motion;
}

/** Runs every alien's perception and state machine: patrol → suspicious → alert → search → patrol. */
export class AlienDirector {
  constructor(
    private readonly grid: Grid,
    readonly aliens: Alien[],
    private readonly rng: Rng,
    private readonly budget?: PathBudget,
    private readonly mods: DifficultyMods = difficultyMods("normal"),
  ) {}

  update(dt: number, squad: Squad, noises: Noise[]): AlienEvent[] {
    const events: AlienEvent[] = [];
    for (const n of noises) this.hear(n, events);

    for (const a of this.aliens) {
      if (!a.alive) continue;
      a.stateFor += dt;
      a.cooldown = Math.max(0, a.cooldown - dt);

      // ---- perception ----
      let seen: Soldier | null = null, best = 0;
      for (const s of squad.members) {
        const r = detectionRate(this.grid, a, s, this.mods.detect);
        if (r > best) { best = r; seen = s; }
      }
      if (seen) {
        a.awareness = Math.min(1, a.awareness + best * dt);
        if (a.state === "alert") {
          a.lastKnown = { ...seen.pos };
          a.targetId = seen.id;
          a.lostFor = 0;
        } else if (a.awareness >= 1) {
          this.goAlert(a, seen.pos, seen.id, events);
        } else if (a.awareness >= T.suspiciousAt) {
          if (a.state === "patrol") { a.state = "suspicious"; a.stateFor = 0; events.push({ type: "suspicious", alienId: a.id }); }
          if (a.state === "suspicious" || a.state === "search") a.interest = { ...seen.pos };
        }
      } else if (a.state !== "alert") {
        a.awareness = Math.max(0, a.awareness - T.decayPerSecond * dt);
      }

      // ---- behaviour ----
      if (a.state === "alert") this.alert(a, dt, squad, seen, events);
      else if (a.state === "search") this.search(a, dt);
      else if (a.state === "suspicious") this.suspicious(a, dt);
      else this.patrol(a, dt);
    }
    this.separate();
    return events;
  }

  /** Put an alien on alert at `pos` (optionally knowing who). The first time, it calls nearby aliens too. */
  goAlert(a: Alien, pos: P, targetId: Soldier["id"] | null, events: { push: (e: AlienEvent) => unknown } = [] as AlienEvent[], call = true) {
    if (!a.alive) return;
    const fresh = a.state !== "alert";
    a.state = "alert";
    a.awareness = 1;
    a.lastKnown = { ...pos };
    if (targetId) a.targetId = targetId;
    a.lostFor = targetId ? 0 : Math.max(a.lostFor, 0.01);
    if (!fresh) return;
    a.stateFor = 0;
    a.path = null;
    if (!call) return;
    const radius = alienDef(a.kind).callRadius;
    events.push({ type: "call", alienId: a.id, at: { ...a.pos }, radius });
    for (const o of this.aliens) {
      if (o === a || !o.alive || o.state === "alert") continue;
      if (dist(o.pos, a.pos) <= radius) this.goAlert(o, pos, null, events, false);
    }
  }

  private hear(n: Noise, events: AlienEvent[]) {
    for (const a of this.aliens) {
      if (!a.alive) continue;
      const d = dist(a.pos, n);
      if (d > n.radius) continue;
      const loud = n.kind === "shot" || n.kind === "explosion";
      if (loud && d <= n.radius * T.shotAlertFraction) {
        if (a.state !== "alert" || a.lostFor > 0) this.goAlert(a, n, null, events);
        continue;
      }
      if (a.state === "alert") continue;
      if (a.state === "patrol") events.push({ type: "suspicious", alienId: a.id });
      a.state = "suspicious";
      a.stateFor = 0;
      a.interest = { x: n.x, z: n.z };
      a.awareness = Math.max(a.awareness, T.suspiciousAt);
      a.path = null;
    }
  }

  // ------------------------------------------------------------ states
  private patrol(a: Alien, dt: number) {
    const def = alienDef(a.kind);
    if (a.kind === "brute") {
      // Guard: stay home, look one way then the other.
      if (dist(a.pos, a.home) > 1.5) { this.walk(a, a.home, def.patrolSpeed, dt); return; }
      a.moving = false;
      const phase = Math.floor(a.stateFor / tuning.aliens.guardTurnSeconds) % 2;
      this.face(a, (a.id * 1.7) + phase * Math.PI * 0.9, dt, 2);
      return;
    }
    if (a.waitFor > 0) { a.waitFor -= dt; a.moving = false; this.face(a, a.facing + Math.sin(a.stateFor) * 0.3, dt, 1); return; }
    const goal = a.route[a.routeIdx % a.route.length]!;
    if (dist(a.pos, goal) < 0.8) {
      a.routeIdx = (a.routeIdx + 1) % a.route.length;
      a.waitFor = tuning.aliens.patrolWaitSeconds * (0.6 + this.rng() * 0.8);
      return;
    }
    this.walk(a, goal, def.patrolSpeed, dt);
  }

  private suspicious(a: Alien, dt: number) {
    const def = alienDef(a.kind);
    const goal = a.interest ?? a.home;
    if (a.stateFor < 1) { a.moving = false; this.face(a, angleTo(a.pos, goal), dt, 6); return; } // "huh?"
    if (dist(a.pos, goal) > 1.5 && a.stateFor < T.suspiciousMaxSeconds - T.lookAroundSeconds) {
      this.walk(a, goal, def.investigateSpeed, dt);
      return;
    }
    a.moving = false;
    this.face(a, a.facing + 1.2, dt, 1.5); // look around
    if (a.stateFor > T.suspiciousMaxSeconds || (a.awareness < T.suspiciousAt * 0.5 && a.stateFor > 4)) this.backToPatrol(a);
  }

  private search(a: Alien, dt: number) {
    const def = alienDef(a.kind);
    if (a.stateFor > T.searchSeconds) { this.backToPatrol(a); return; }
    const goal = a.interest ?? a.lastKnown ?? a.home;
    if (dist(a.pos, goal) > 1.2) { this.walk(a, goal, def.investigateSpeed, dt); return; }
    a.moving = false;
    this.face(a, a.facing + 2, dt, 1.5);
    if (this.rng() < dt * 0.6) {
      // pick another spot nearby to check
      const c = a.lastKnown ?? a.pos;
      for (let k = 0; k < 6; k++) {
        const ang = this.rng() * Math.PI * 2, r = 3 + this.rng() * 6;
        const p = { x: c.x + Math.sin(ang) * r, z: c.z + Math.cos(ang) * r };
        if (this.grid.walkableAt(p.x, p.z)) { a.interest = p; a.path = null; break; }
      }
    }
  }

  private alert(a: Alien, dt: number, squad: Squad, seen: Soldier | null, events: AlienEvent[]) {
    const def = alienDef(a.kind);
    if (!seen) {
      a.lostFor += dt;
      if (a.lostFor > T.loseTargetSeconds) {
        a.state = "search";
        a.stateFor = 0;
        a.awareness = 0.6;
        a.interest = a.lastKnown ? { ...a.lastKnown } : null;
        a.path = null;
        return;
      }
      if (a.lastKnown && dist(a.pos, a.lastKnown) > 1) this.walk(a, a.lastKnown, def.chaseSpeed, dt);
      else { a.moving = false; this.face(a, a.facing + 2.5, dt, 1.5); }
      return;
    }
    const d = dist(a.pos, seen.pos);
    const toTarget = angleTo(a.pos, seen.pos);
    if (a.kind === "brute") {
      if (d > def.attackRange * 0.85) this.walk(a, seen.pos, def.chaseSpeed, dt);
      else a.moving = false;
      this.face(a, toTarget, dt, 10);
      if (d <= def.attackRange && a.cooldown <= 0) this.smash(a, seen, squad, events);
      return;
    }
    // Drone: keep some distance and shoot.
    if (d > def.attackRange * 0.85) this.walk(a, seen.pos, def.chaseSpeed, dt);
    else if (d < def.keepDistance * 0.6) this.walk(a, { x: a.pos.x - (seen.pos.x - a.pos.x), z: a.pos.z - (seen.pos.z - a.pos.z) }, def.patrolSpeed, dt);
    else a.moving = false;
    this.face(a, toTarget, dt, 10);
    if (d <= def.attackRange && a.cooldown <= 0 && Math.abs(wrap(toTarget - a.facing)) < 0.3) this.shoot(a, seen, squad, d, events);
  }

  private backToPatrol(a: Alien) {
    a.state = "patrol";
    a.stateFor = 0;
    a.interest = null;
    a.targetId = null;
    a.path = null;
    a.awareness = Math.min(a.awareness, 0.15);
  }

  // ------------------------------------------------------------ attacks
  private shoot(a: Alien, s: Soldier, squad: Squad, d: number, events: AlienEvent[]) {
    const def = alienDef(a.kind), A = tuning.aliens;
    a.cooldown = def.attackInterval * (0.85 + this.rng() * 0.3);
    let chance = A.hitChanceNear + (A.hitChanceFar - A.hitChanceNear) * Math.min(1, d / def.attackRange);
    if (s.crouched) {
      const r = raycast(this.grid, [s.pos.x, s.pos.z], (a.pos.x - s.pos.x) / d, (a.pos.z - s.pos.z) / d, Math.min(d, 2), BLOCK_SIGHT, COVER);
      if (r.softDist <= 1.6) chance *= A.hitChanceCoverFactor;
    }
    const hit = this.rng() < chance;
    const miss = hit ? { x: 0, z: 0 } : { x: (this.rng() - 0.5) * 3, z: (this.rng() - 0.5) * 3 };
    if (hit) squad.damage(squad.members.indexOf(s), def.damage * this.mods.alienDamage);
    events.push({ type: "shot", alienId: a.id, from: { ...a.pos }, to: { x: s.pos.x + miss.x, z: s.pos.z + miss.z }, hit });
  }

  private smash(a: Alien, s: Soldier, squad: Squad, events: AlienEvent[]) {
    const def = alienDef(a.kind);
    a.cooldown = def.attackInterval;
    squad.damage(squad.members.indexOf(s), def.damage * this.mods.alienDamage);
    events.push({ type: "smash", alienId: a.id, at: { ...s.pos }, hit: true });
  }

  // ------------------------------------------------------------ helpers
  private walk(a: Alien, goal: P, speed: number, dt: number) {
    const r = stepToward(this.grid, a, goal, speed, dt, a.radius * 0.8, tuning.aliens.repathSeconds, this.budget);
    a.moving = r.moved;
    if (r.moved) this.face(a, Math.atan2(r.dirX, r.dirZ), dt, 8);
  }

  private face(a: Alien, goal: number, dt: number, sharpness: number) {
    a.facing += wrap(goal - a.facing) * (1 - Math.exp(-sharpness * dt));
  }

  private separate() {
    const live = this.aliens.filter((a) => a.alive);
    for (let i = 0; i < live.length; i++) {
      for (let j = i + 1; j < live.length; j++) {
        const A = live[i]!, B = live[j]!;
        const min = (A.radius + B.radius) * 0.9;
        const dx = B.pos.x - A.pos.x, dz = B.pos.z - A.pos.z, d = Math.hypot(dx, dz);
        if (d >= min || d < 1e-4) continue;
        const push = (min - d) / 2, nx = dx / d, nz = dz / d;
        if (this.grid.walkableAt(A.pos.x - nx * push, A.pos.z - nz * push)) { A.pos.x -= nx * push; A.pos.z -= nz * push; }
        if (this.grid.walkableAt(B.pos.x + nx * push, B.pos.z + nz * push)) { B.pos.x += nx * push; B.pos.z += nz * push; }
      }
    }
  }
}

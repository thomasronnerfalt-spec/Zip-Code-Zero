import { BLOCK_SIGHT, type Grid } from "../mapgen/grid";
import { difficultyMods, type Difficulty } from "./difficulty";
import { lineOfSight, raycast } from "../mapgen/pathfind";
import { mulberry32, type Rng } from "../mapgen/rng";
import type { Level } from "../mapgen/types";
import { AlienDirector, type AlienEvent, type Noise } from "./alienAi";
import { damageAlien, makeWaveAliens, spawnAliens, updateAlienTimers, type Alien } from "./aliens";
import type { ShotResult } from "./combat";
import { Mission, type MissionEvent } from "./mission";
import { planMission, type MissionType } from "./missions";
import { PathBudget, stepToward } from "./nav";
import { Squad, type SoldierId, type SquadInput } from "./squad";
import { tuning } from "./tuning";

type P = { x: number; z: number };
export type ThrowKind = "distraction" | "charge";

export type GameEvent =
  | AlienEvent
  | MissionEvent
  | { type: "squadShot"; shot: ShotResult }
  | { type: "noise"; noise: Noise; fromSquad: boolean }
  | { type: "alienHit"; alienId: number; at: P }
  | { type: "alienKilled"; alienId: number; at: P; by: "shot" | "takedown" | "explosion" }
  | { type: "takedown"; alienId: number; at: P; silent: boolean }
  | { type: "throw"; kind: ThrowKind; from: P; to: P; flight: number }
  | { type: "beep"; at: P }
  | { type: "explosion"; at: P; radius: number };

interface Thrown { kind: ThrowKind; from: P; to: P; t: number; landed: boolean; timer: number; beepsLeft: number; owner: SoldierId }

/** Squad input plus the E key (interact: beacon / extraction). */
export interface GameInput extends SquadInput { interact?: boolean }

export type AlertLevel = "hidden" | "suspicious" | "alert";

const T = tuning.stealth, TH = tuning.throwables;
const dist = (a: P, b: P) => Math.hypot(b.x - a.x, b.z - a.z);
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

/**
 * One playable level: the squad, the aliens and everything that connects them – noise, fog-of-war visibility,
 * takedowns, throwables, Hawk's tag. Pure logic; the renderer consumes the returned events.
 */
export class GameSession {
  readonly squad: Squad;
  readonly aliens: Alien[];
  readonly director: AlienDirector;
  readonly mission: Mission;
  readonly budget = new PathBudget(tuning.aliens.pathBudgetPerFrame);
  readonly thrown: Thrown[] = [];
  readonly distractions: Record<SoldierId, number>;
  charges: number = TH.chargesBrick;
  readonly stats = { kills: 0, takedowns: 0, shotsFired: 0 };
  time = 0;
  private readonly rng: Rng;
  private readonly stepTimers = new Map<SoldierId, number>();
  private pending: GameEvent[] = [];
  private noises: Noise[] = [];

  constructor(readonly level: Level, readonly grid: Grid, readonly seed: number = level.meta.seed, missionType: MissionType = "beacon", readonly difficulty: Difficulty = "normal") {
    const mods = difficultyMods(difficulty);
    this.rng = mulberry32(seed * 7919 + 17);
    const sp = level.spawns.player, ob = level.spawns.objective;
    this.squad = new Squad(grid, sp, Math.atan2(ob[0] - sp[0], ob[1] - sp[1]), this.rng);
    this.squad.budget = this.budget;
    this.aliens = spawnAliens(level, grid, this.rng);
    this.director = new AlienDirector(grid, this.aliens, this.rng, this.budget, mods);
    const plan = planMission(level, missionType);
    if (missionType === "hold") this.aliens.push(...makeWaveAliens(plan.waveSpawns, this.aliens.length));
    for (const a of this.aliens) a.hp = a.maxHp = Math.round(a.maxHp * mods.alienHp);
    this.mission = new Mission(plan);
    this.distractions = { hawk: TH.distractionsPerSoldier, brick: TH.distractionsPerSoldier, ghost: TH.distractionsPerSoldier };
  }

  // ------------------------------------------------------------ player commands
  /** The alien the active soldier could take down right now (close, from behind, not alerted). */
  takedownTarget(): Alien | null {
    const L = this.squad.leader;
    if (!L.alive) return null;
    let best: Alien | null = null, bd = Infinity;
    for (const a of this.aliens) {
      if (!a.alive || a.state === "alert") continue;
      const d = dist(a.pos, L.pos);
      if (d > T.takedownRangeM + a.radius || d >= bd) continue;
      const fromAlien = Math.atan2(L.pos.x - a.pos.x, L.pos.z - a.pos.z);
      if (Math.abs(wrap(fromAlien - a.facing)) < (T.takedownBehindDeg * Math.PI) / 180) continue;
      best = a;
      bd = d;
    }
    return best;
  }

  takedown(): boolean {
    const a = this.takedownTarget();
    if (!a) return false;
    const L = this.squad.leader;
    damageAlien(a, a.hp);
    this.stats.takedowns++;
    this.stats.kills++;
    const silent = L.id === "ghost";
    L.facing = Math.atan2(a.pos.x - L.pos.x, a.pos.z - L.pos.z);
    this.pending.push({ type: "takedown", alienId: a.id, at: { ...a.pos }, silent });
    this.pending.push({ type: "alienKilled", alienId: a.id, at: { ...a.pos }, by: "takedown" });
    if (!silent) this.makeNoise({ x: a.pos.x, z: a.pos.z, radius: T.takedownNoiseM, kind: "takedown" }, true);
    return true;
  }

  canThrow(kind: ThrowKind) {
    const L = this.squad.leader;
    if (!L.alive) return false;
    return kind === "charge" ? L.id === "brick" && this.charges > 0 : this.distractions[L.id] > 0;
  }

  /** Throw a distraction (anyone) or a charge (Brick) toward `aim`, clamped to range and stopped by walls. */
  throwItem(kind: ThrowKind, aim: P | null): boolean {
    if (!this.canThrow(kind)) return false;
    const L = this.squad.leader;
    const target = aim ?? { x: L.pos.x + Math.sin(L.facing) * 10, z: L.pos.z + Math.cos(L.facing) * 10 };
    let d = Math.min(TH.maxThrowM, dist(L.pos, target));
    if (d < 1) d = 1;
    const ang = Math.atan2(target.x - L.pos.x, target.z - L.pos.z);
    const dx = Math.sin(ang), dz = Math.cos(ang);
    const wall = raycast(this.grid, [L.pos.x, L.pos.z], dx, dz, d, BLOCK_SIGHT).dist;
    if (wall < d) d = Math.max(0.5, wall - 0.6);
    const to = { x: L.pos.x + dx * d, z: L.pos.z + dz * d };
    if (kind === "charge") this.charges--;
    else this.distractions[L.id]--;
    L.facing = ang;
    const flight = TH.flightSeconds * (0.5 + d / TH.maxThrowM / 2);
    this.thrown.push({ kind, from: { ...L.pos }, to, t: 0, landed: false, timer: flight, beepsLeft: TH.distractionBeeps, owner: L.id });
    this.pending.push({ type: "throw", kind, from: { ...L.pos }, to, flight });
    this.squad.version++;
    return true;
  }

  // ------------------------------------------------------------ simulation
  update(dt: number, input: GameInput): GameEvent[] {
    if (this.mission.over) return [];
    this.time += dt;
    this.budget.refill();
    const events = this.pending;
    this.pending = [];

    // squad
    const shots = this.squad.update(dt, input, this.aliens);
    for (const shot of shots) {
      this.stats.shotsFired++;
      events.push({ type: "squadShot", shot });
      this.makeNoise({ x: shot.origin.x, z: shot.origin.z, radius: shot.noiseM, kind: "shot" }, true, events);
      const shooter = this.squad.members.find((m) => m.id === shot.shooterId);
      for (const id of new Set(shot.hitIds)) {
        const a = this.aliens[id]!;
        events.push({ type: "alienHit", alienId: id, at: { ...a.pos } });
        if (shot.shooterId === "hawk") a.taggedFor = T.tagSeconds;
        if (!a.alive) {
          this.stats.kills++;
          events.push({ type: "alienKilled", alienId: id, at: { ...a.pos }, by: "shot" });
        } else if (shooter) {
          this.director.goAlert(a, shooter.pos, shooter.id, events);
        }
      }
    }

    // footsteps (standing walk is audible, crouching is silent)
    for (const m of this.squad.members) {
      if (!m.alive || !m.moving || (m.crouched && !m.sprinting)) continue;
      const t = (this.stepTimers.get(m.id) ?? 0) - dt;
      if (t <= 0) {
        // running is loud: bigger, more frequent footstep noise
        this.makeNoise({ x: m.pos.x, z: m.pos.z, radius: m.sprinting ? T.sprintNoiseM : T.footstepNoiseM, kind: "step" }, true, events, false);
        this.stepTimers.set(m.id, m.sprinting ? T.sprintStepEverySeconds : T.footstepEverySeconds);
      } else this.stepTimers.set(m.id, t);
    }

    this.updateThrown(dt, events);

    // aliens
    const alienEvents = this.director.update(dt, this.squad, this.noises);
    this.noises = [];
    events.push(...alienEvents);
    updateAlienTimers(this.aliens, dt);
    if (this.aliens.some((a) => a.alive && a.state === "alert")) this.squad.combatFor = Math.max(this.squad.combatFor, 2);

    this.updateVisibility();

    // mission (E at the objective / extraction)
    const M = this.mission;
    if (!M.detected && this.aliens.some((a) => a.alive && a.state === "alert")) M.detected = true;
    if (M.type === "hold") M.waveAlive = this.aliens.filter((a) => a.wave === M.wave && a.wave > 0 && a.alive).length;
    for (const ev of M.update(dt, this.squad, !!input.interact)) {
      events.push(ev);
      if (ev.type === "beaconHum") this.makeNoise({ x: ev.at.x, z: ev.at.z, radius: ev.radius, kind: "beacon" }, true, events);
      if (ev.type === "beaconDisabled") this.alarm(ev.at, tuning.mission.beaconAlarmRadiusM, events);
      if (ev.type === "spireDestroyed") {
        const S = tuning.missions.spire;
        this.explode(ev.at, events, S.blastRadiusM, S.blastDamage, S.blastNoiseM);
        this.alarm(ev.at, S.alarmRadiusM, events);
      }
      if (ev.type === "waveStart") {
        for (const a of this.aliens) {
          if (a.wave !== ev.wave || !a.dormant) continue;
          a.dormant = false;
          a.alive = true;
          this.director.goAlert(a, ev.at, null, events, false);
        }
      }
    }
    this.moveRescued(dt);
    return events;
  }

  /** Every alien within `radius` of `at` goes on alert toward it. */
  private alarm(at: P, radius: number, events: GameEvent[]) {
    for (const a of this.aliens) {
      if (a.alive && dist(a.pos, at) <= radius) this.director.goAlert(a, at, null, events, false);
    }
  }

  /** Rescue: freed neighbors trot after the squad in a line behind the active soldier. */
  private moveRescued(dt: number) {
    const R = tuning.missions.rescue, L = this.squad.leader;
    if (!L.alive) return;
    this.mission.rescued.forEach((r, k) => {
      const back = R.followBackM + k * 1.3;
      const goal = { x: L.pos.x - Math.sin(L.facing) * back, z: L.pos.z - Math.cos(L.facing) * back };
      const to = this.grid.walkableAt(goal.x, goal.z) ? goal : L.pos;
      if (dist(r.pos, to) < 1.2) { r.moving = false; return; }
      const st = stepToward(this.grid, r, to, R.followSpeed, dt, 0.35, 0.8, this.budget);
      r.moving = st.moved;
      if (st.moved) r.facing = Math.atan2(st.dirX, st.dirZ);
    });
  }

  private makeNoise(n: Noise, fromSquad: boolean, events: GameEvent[] = this.pending, show = true) {
    if (n.radius <= 0) return;
    this.noises.push(n);
    if (show) events.push({ type: "noise", noise: n, fromSquad });
  }

  private updateThrown(dt: number, events: GameEvent[]) {
    for (let i = this.thrown.length - 1; i >= 0; i--) {
      const th = this.thrown[i]!;
      th.timer -= dt;
      if (!th.landed) {
        if (th.timer > 0) continue;
        th.landed = true;
        th.timer = th.kind === "charge" ? TH.chargeFuseSeconds : 0;
      }
      if (th.kind === "distraction") {
        if (th.timer > 0) continue;
        events.push({ type: "beep", at: { ...th.to } });
        this.makeNoise({ x: th.to.x, z: th.to.z, radius: TH.distractionNoiseM, kind: "distraction" }, true, events);
        th.beepsLeft--;
        th.timer = 1;
        if (th.beepsLeft <= 0) this.thrown.splice(i, 1);
      } else if (th.timer <= 0) {
        this.explode(th.to, events);
        this.thrown.splice(i, 1);
      }
    }
  }

  private explode(at: P, events: GameEvent[], R: number = TH.chargeRadiusM, damage: number = TH.chargeDamage, noiseM: number = TH.chargeNoiseM) {
    events.push({ type: "explosion", at: { ...at }, radius: R });
    const falloff = (d: number) => damage * (1 - 0.7 * Math.min(1, d / R));
    for (const a of this.aliens) {
      if (!a.alive) continue;
      const d = dist(a.pos, at);
      if (d > R + a.radius || !lineOfSight(this.grid, [at.x, at.z], [a.pos.x, a.pos.z], BLOCK_SIGHT)) continue;
      events.push({ type: "alienHit", alienId: a.id, at: { ...a.pos } });
      if (damageAlien(a, falloff(d))) {
        this.stats.kills++;
        events.push({ type: "alienKilled", alienId: a.id, at: { ...a.pos }, by: "explosion" });
      }
    }
    this.squad.members.forEach((m, i) => {
      if (!m.alive) return;
      const d = dist(m.pos, at);
      if (d <= R && lineOfSight(this.grid, [at.x, at.z], [m.pos.x, m.pos.z], BLOCK_SIGHT)) this.squad.damage(i, falloff(d));
    });
    this.makeNoise({ x: at.x, z: at.z, radius: noiseM, kind: "explosion" }, true, events);
  }

  /** Fog of war: an alien is visible while a squad member has line of sight to it (or it is tagged). */
  private updateVisibility() {
    const eyes = this.squad.members.filter((m) => m.alive);
    for (const a of this.aliens) {
      if (!a.alive) continue;
      let seen = a.taggedFor > 0;
      for (const m of eyes) {
        if (seen) break;
        if (dist(m.pos, a.pos) > T.playerVisionM) continue;
        seen = lineOfSight(this.grid, [m.pos.x, m.pos.z], [a.pos.x, a.pos.z], BLOCK_SIGHT);
      }
      a.visible = seen;
      if (seen) {
        a.lastSeenPos = { ...a.pos };
        a.lastSeenFor = 0;
      }
    }
  }

  /** Overall threat for the HUD (and later the adaptive music). */
  alertLevel(): AlertLevel {
    let lvl: AlertLevel = "hidden";
    for (const a of this.aliens) {
      if (!a.alive) continue;
      if (a.state === "alert") return "alert";
      if (a.state === "suspicious" || a.state === "search" || a.awareness > 0.15) lvl = "suspicious";
    }
    return lvl;
  }
}

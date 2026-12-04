// Playtest bots (design update §6e). A bot only sends Commands (like a player) and only uses what a player can see:
// the map, its own squad, aliens a squad member has line of sight to (+ their cones/glow state), last-known
// silhouettes, and the mission HUD. No wallhacks: hidden aliens are invisible to it.
import { detectionRate } from "../game/alienAi";
import type { Alien } from "../game/aliens";
import type { Soldier } from "../game/squad";
import { tuning } from "../game/tuning";
import { findPath } from "../mapgen/pathfind";
import { mulberry32, type Rng } from "../mapgen/rng";
import type { Vec2 } from "../mapgen/types";
import { wideLine } from "../game/nav";
import { SIM_DT, type Command, type Sim } from "./sim";

export type BotProfile = "stealth" | "aggressive" | "tactical" | "novice";
export const BOT_PROFILES: readonly BotProfile[] = ["stealth", "aggressive", "tactical", "novice"];

interface Cfg {
  /** Decide every N ticks (reaction granularity). */
  thinkTicks: number;
  /** Preferred active soldier: 0 Hawk, 1 Brick, 2 Ghost. */
  leader: number;
  crouch: "always" | "near" | "never";
  /** Who gets shot: anyone in range, or only aliens that are on to us (alert) / blocking the way. */
  fireAt: "any" | "threat";
  /** Random aim error (radians, ±). */
  aimError: number;
  /** An alien must have been visible this long before the bot reacts to it. */
  reactSeconds: number;
  takedowns: boolean;
  distractions: boolean;
  charges: boolean;
  /** Wait outside vision cones (seconds of patience before forcing through), 0 = don't care. */
  patience: number;
  /** Stand still to shoot (tighter spread) instead of run-and-gun. */
  standToShoot: boolean;
  /** Use tactical-pause style orders (followers focus the bot's target). */
  orders: boolean;
  /** Followers stay at the start (lone infiltrator). */
  solo: boolean;
  /** Chance per think to wander off for a moment (first-time player). */
  wander: number;
}

const CFG: Record<BotProfile, Cfg> = {
  stealth: { thinkTicks: 6, leader: 2, crouch: "always", fireAt: "threat", aimError: 0.02, reactSeconds: 0.3, takedowns: true, distractions: true, charges: false, patience: 8, standToShoot: true, orders: false, solo: true, wander: 0 },
  aggressive: { thinkTicks: 6, leader: 1, crouch: "never", fireAt: "any", aimError: 0.03, reactSeconds: 0.25, takedowns: false, distractions: false, charges: true, patience: 0, standToShoot: false, orders: false, solo: false, wander: 0 },
  tactical: { thinkTicks: 6, leader: 2, crouch: "near", fireAt: "threat", aimError: 0.03, reactSeconds: 0.3, takedowns: true, distractions: true, charges: true, patience: 4, standToShoot: true, orders: true, solo: false, wander: 0 },
  novice: { thinkTicks: 15, leader: 0, crouch: "never", fireAt: "any", aimError: 0.16, reactSeconds: 0.9, takedowns: false, distractions: false, charges: false, patience: 0, standToShoot: false, orders: false, solo: false, wander: 0.02 },
};

type P = { x: number; z: number };
const dist = (a: P, b: P) => Math.hypot(a.x - b.x, a.z - b.z);
const DEG = Math.PI / 180;
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

/** What the bot did (for the report: ability usage). */
export interface BotUsage { takedowns: number; distractions: number; charges: number; orders: number; waits: number }

export class Bot {
  readonly cfg: Cfg;
  readonly usage: BotUsage = { takedowns: 0, distractions: 0, charges: 0, orders: 0, waits: 0 };
  private readonly rng: Rng;
  private path: Vec2[] | null = null;
  private pathGoal: P | null = null;
  private repathAt = 0;
  private lastPos: P = { x: 0, z: 0 };
  private stuckSince = 0;
  private nudgeUntil = 0;
  private nudge: P = { x: 0, z: 0 };
  private waited = 0;
  private wanderGoal: P | null = null;
  private wanderUntil = 0;
  private readonly seenSince = new Map<number, number>();
  private readonly ordered = new Set<number>();
  private zoneSince = -1;
  private started = false;

  constructor(readonly profile: BotProfile, readonly sim: Sim, seed: number) {
    this.cfg = CFG[profile];
    this.rng = mulberry32(seed * 1013 + profile.length * 7919);
  }

  /** Call once per tick before sim.step(). */
  update() {
    const sim = this.sim;
    if (sim.over || sim.tick % this.cfg.thinkTicks !== 0) return;
    for (const c of this.think()) sim.send(c);
  }

  private think(): Command[] {
    const sim = this.sim, g = sim.game, sq = g.squad, M = g.mission, cfg = this.cfg;
    const out: Command[] = [];
    const now = sim.time;

    // ---- setup ----
    if (!this.started) {
      this.started = true;
      if (sq.members[cfg.leader]?.alive && sq.active !== cfg.leader) out.push({ c: "select", i: cfg.leader });
      if (cfg.solo) out.push({ c: "mode" }); // the others hold at the start
      this.lastPos = { ...sq.members[cfg.leader]!.pos };
      this.stuckSince = now;
      return out;
    }
    const L = sq.leader;
    if (!L.alive) return out;

    // ---- what the player can see ----
    for (const a of g.aliens) {
      if (a.alive && a.visible) { if (!this.seenSince.has(a.id)) this.seenSince.set(a.id, now); }
      else this.seenSince.delete(a.id);
    }
    const seen = g.aliens.filter((a) => a.alive && a.visible);
    const reacted = seen.filter((a) => now - this.seenSince.get(a.id)! >= cfg.reactSeconds);
    const alerted = reacted.filter((a) => a.state === "alert");

    // ---- goal from the mission HUD ----
    let goal = this.missionGoal();
    let interact = false;
    const act = M.interaction(sq);
    if (act && act.kind !== "extract") interact = true;
    if (act?.kind === "extract") {
      // everyone else is far / holding: leave without them after a moment in the zone
      if (this.zoneSince < 0) this.zoneSince = now;
      interact = now - this.zoneSince > (cfg.solo ? 0.5 : 4);
    } else this.zoneSince = -1;

    // ---- crouch ----
    const near = seen.some((a) => dist(a.pos, L.pos) < 25);
    const wantCrouch = cfg.crouch === "always" || (cfg.crouch === "near" && near && alerted.length === 0);
    if (wantCrouch !== L.crouched && !(M.type === "hold" && M.wave > 0)) out.push({ c: "crouch" });

    // ---- takedowns (from behind, unaware) ----
    if (cfg.takedowns && g.takedownTarget()) { out.push({ c: "takedown" }); this.usage.takedowns++; }
    // hunt an unaware alien that is close and turned away – cheaper than sneaking around it
    if (cfg.takedowns && !interact && alerted.length === 0) {
      const prey = reacted.find((a) => a.state !== "alert" && dist(a.pos, L.pos) < 9
        && Math.abs(wrap(Math.atan2(L.pos.x - a.pos.x, L.pos.z - a.pos.z) - a.facing)) > tuning.stealth.takedownBehindDeg * DEG);
      if (prey) goal = prey.pos;
    }

    // ---- target ----
    const range = L.weapon.rangeM * 0.95;
    const inRange = reacted.filter((a) => dist(a.pos, L.pos) <= range);
    const holdFight = M.type === "hold" && M.wave > 0 && M.phase === "objective";
    let target: Alien | null = null;
    const pool = cfg.fireAt === "any" || holdFight ? inRange : inRange.filter((a) => a.state === "alert" || (a.state !== "patrol" && dist(a.pos, L.pos) < 6));
    for (const a of pool) if (!target || dist(a.pos, L.pos) < dist(target.pos, L.pos)) target = a;

    // ---- charges: two or more alerted aliens bunched up at mid range ----
    if (cfg.charges && g.charges > 0 && sq.members[1]!.alive) {
      const bunch = alerted.find((a) => {
        const d = dist(a.pos, L.pos);
        return d > 8 && d < tuning.throwables.maxThrowM && alerted.filter((b) => dist(a.pos, b.pos) < 4).length >= 2;
      });
      if (bunch && dist(sq.members[1]!.pos, L.pos) < 6) {
        const back = sq.active;
        if (back !== 1) out.push({ c: "select", i: 1 });
        out.push({ c: "throw", kind: "charge", aim: { ...bunch.pos } });
        if (back !== 1) out.push({ c: "select", i: back });
        this.usage.charges++;
      }
    }

    // ---- orders: followers focus our target ----
    if (cfg.orders && target && target.state === "alert" && !this.ordered.has(target.id)) {
      this.ordered.add(target.id);
      for (const [i, m] of sq.members.entries()) if (i !== sq.active && m.alive) out.push({ c: "orderTarget", i, id: target.id });
      this.usage.orders++;
    }

    // ---- stealth: don't walk into a vision cone; wait, distract, or go anyway ----
    let hold = false;
    if (cfg.patience > 0 && alerted.length === 0 && !interact) {
      const ahead = this.lookAhead(L, goal, 3);
      const watcher = ahead ? seen.find((a) => a.state !== "alert" && this.wouldSee(a, L, ahead) && !this.wouldSee(a, L, L.pos)) : undefined;
      if (watcher) {
        this.waited += SIM_DT * cfg.thinkTicks;
        if (this.waited === SIM_DT * cfg.thinkTicks) this.usage.waits++;
        if (this.waited > cfg.patience * 0.5 && cfg.distractions && g.distractions[L.id] > 0 && dist(watcher.pos, L.pos) < tuning.throwables.maxThrowM + 6) {
          // lure it away: throw behind it
          const d = dist(watcher.pos, L.pos) || 1;
          out.push({ c: "throw", kind: "distraction", aim: { x: watcher.pos.x + ((watcher.pos.x - L.pos.x) / d) * 8, z: watcher.pos.z + ((watcher.pos.z - L.pos.z) / d) * 8 } });
          this.usage.distractions++;
        }
        hold = this.waited < cfg.patience;
      } else this.waited = 0;
    }

    // ---- novice: wanders now and then ----
    if (cfg.wander > 0 && !interact) {
      if (now > this.wanderUntil) this.wanderGoal = null;
      if (!this.wanderGoal && this.rng() < cfg.wander) {
        const a = this.rng() * Math.PI * 2, r = 6 + this.rng() * 12;
        const p = { x: L.pos.x + Math.sin(a) * r, z: L.pos.z + Math.cos(a) * r };
        if (g.grid.walkableAt(p.x, p.z)) { this.wanderGoal = p; this.wanderUntil = now + 3; }
      }
      if (this.wanderGoal) goal = this.wanderGoal;
    }

    // ---- movement ----
    let move = { x: 0, z: 0 };
    const atGoal = holdFight ? dist(L.pos, goal) < 3 : interact;
    if (!hold && !atGoal && !(target && cfg.standToShoot && target.state === "alert")) move = this.steer(L, goal, now);

    // ---- aim & fire ----
    let aim: P | null = null, fire = false;
    if (target) {
      const d = dist(target.pos, L.pos);
      const err = (this.rng() * 2 - 1) * cfg.aimError;
      const ang = Math.atan2(target.pos.x - L.pos.x, target.pos.z - L.pos.z) + err;
      aim = { x: L.pos.x + Math.sin(ang) * d, z: L.pos.z + Math.cos(ang) * d };
      fire = L.reloadLeft <= 0;
      if (L.mag === 0 && L.reloadLeft <= 0) out.push({ c: "reload" });
    } else if (L.mag < L.weapon.magSize * 0.4 && L.reloadLeft <= 0 && alerted.length === 0) {
      out.push({ c: "reload" }); // top up between fights
    }
    out.push({ c: "input", moveX: move.x, moveZ: move.z, aim, fire, interact });
    return out;
  }

  /** Where the HUD's objective points (with mission-specific twists). */
  private missionGoal(): P {
    const M = this.sim.game.mission, L = this.sim.game.squad.leader;
    if (M.phase === "extract") return M.extraction;
    if (M.type === "spire" && M.planted) return M.extraction; // get clear!
    if (M.type === "rescue") return M.nearestPod(L.pos)?.pos ?? M.extraction;
    return M.objective;
  }

  /** Would this (visible) alien start detecting a soldier standing at p? */
  private wouldSee(a: Alien, s: Soldier, p: P) {
    const probe = { ...s, pos: p, moving: true } as Soldier;
    return detectionRate(this.sim.game.grid, a, probe) > 0;
  }

  /** The point ~`d` meters ahead along the current path. */
  private lookAhead(L: Soldier, goal: P, d: number): P | null {
    const wp = this.path?.[0] ? { x: this.path[0][0], z: this.path[0][1] } : goal;
    const dd = dist(wp, L.pos);
    if (dd < 0.01) return null;
    const k = Math.min(1, d / dd);
    return { x: L.pos.x + (wp.x - L.pos.x) * k, z: L.pos.z + (wp.z - L.pos.z) * k };
  }

  /** Path following with A* (refreshed every 2 s or when the goal moves), plus a stuck breaker. */
  private steer(L: Soldier, goal: P, now: number): P {
    const g = this.sim.game.grid;
    if (now < this.nudgeUntil) return this.nudge;
    // stuck: hardly moved for 5 s while trying to
    if (dist(L.pos, this.lastPos) > 1) { this.lastPos = { ...L.pos }; this.stuckSince = now; }
    else if (now - this.stuckSince > 5) {
      const a = this.rng() * Math.PI * 2;
      this.nudge = { x: Math.sin(a), z: Math.cos(a) };
      this.nudgeUntil = now + 1;
      this.stuckSince = now;
      this.path = null;
      return this.nudge;
    }
    const here: Vec2 = [L.pos.x, L.pos.z];
    if (wideLine(g, here, [goal.x, goal.z], tuning.squad.radius + 0.1)) {
      this.path = null;
      return { x: goal.x - L.pos.x, z: goal.z - L.pos.z };
    }
    if (!this.path || !this.pathGoal || dist(this.pathGoal, goal) > 3 || now > this.repathAt) {
      this.path = findPath(g, here, [goal.x, goal.z]);
      this.pathGoal = { ...goal };
      this.repathAt = now + 2;
    }
    const path = this.path;
    if (!path || !path.length) return { x: goal.x - L.pos.x, z: goal.z - L.pos.z };
    while (path.length > 1 && wideLine(g, here, path[1]!, tuning.squad.radius + 0.1)) path.shift();
    let wp = path[0]!;
    if (Math.hypot(wp[0] - L.pos.x, wp[1] - L.pos.z) < 0.6 && path.length > 1) { path.shift(); wp = path[0]!; }
    return { x: wp[0] - L.pos.x, z: wp[1] - L.pos.z };
  }
}

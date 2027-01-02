// One bot run + its metrics (§6e "Metrics per run"). Used by the Node runner (scripts/playtest.ts) and the tests.
import type { MissionType } from "../game/missions";
import type { Difficulty } from "../game/difficulty";
import { alienDef } from "../game/aliens";
import type { GameEvent } from "../game/session";
import type { Grid } from "../mapgen/grid";
import type { Level } from "../mapgen/types";
import { Bot, type BotProfile, type BotUsage } from "./bot";
import { SIM_HZ, Sim } from "./sim";

export interface RunMetrics {
  success: boolean;
  /** extracted · squad-lost · timeout */
  reason: "extracted" | "squad-lost" | "timeout";
  timeSeconds: number;
  /** Mission phase when it ended ("objective" on a fail = never finished the objective). */
  phaseAtEnd: string;
  /** Objective progress at the end (0..1; rescue = pods freed / needed, hold = waves reached / waves). */
  objectiveProgress: number;
  lost: number;
  survived: number;
  /** Times the squad was found: the threat level went to "alert". */
  detections: number;
  /** Aliens that went on alert (sum over aliens and episodes). */
  alerts: number;
  shotsFired: number;
  shotsHit: number;
  killsDrone: number;
  killsBrute: number;
  dmgDrone: number;
  dmgBrute: number;
  dmgExplosion: number;
  /** Magazines run dry (had to reload in a fight). */
  emptyMags: number;
  usage: BotUsage;
  /** Hawk hits that tagged an alien. */
  tags: number;
  deaths: { id: string; x: number; z: number; t: number }[];
  rescued: number;
  stealthBonus: boolean;
  ticks: number;
}

export interface RunSpec {
  level: Level;
  grid: Grid;
  mission: MissionType;
  profile: BotProfile;
  /** Session seed (defaults to the level seed). */
  seed?: number;
  maxMinutes?: number;
  difficulty?: Difficulty;
}

export function runBot(spec: RunSpec): { metrics: RunMetrics; sim: Sim } {
  const sim = new Sim(spec.level, spec.grid, { mission: spec.mission, seed: spec.seed ?? spec.level.meta.seed, difficulty: spec.difficulty ?? "normal" });
  const bot = new Bot(spec.profile, sim, sim.game.seed);
  const g = sim.game, M = g.mission;
  const maxTicks = Math.round((spec.maxMinutes ?? 15) * 60 * SIM_HZ);
  const m: RunMetrics = {
    success: false, reason: "timeout", timeSeconds: 0, phaseAtEnd: "objective", objectiveProgress: 0, lost: 0, survived: 0,
    detections: 0, alerts: 0, shotsFired: 0, shotsHit: 0, killsDrone: 0, killsBrute: 0, dmgDrone: 0, dmgBrute: 0, dmgExplosion: 0,
    emptyMags: 0, usage: bot.usage, tags: 0, deaths: [], rescued: 0, stealthBonus: false, ticks: 0,
  };
  let prevAlert = false;
  const prevState = g.aliens.map((a) => a.state);
  const prevHp = g.squad.members.map((s) => s.hp);
  const prevMag = g.squad.members.map((s) => s.mag);
  const prevAlive = g.squad.members.map((s) => s.alive);

  while (!sim.over && sim.tick < maxTicks) {
    bot.update();
    const events: GameEvent[] = sim.step();
    let drone = 0, brute = 0;
    for (const e of events) {
      if (e.type === "squadShot") { m.shotsFired++; m.shotsHit += e.shot.hits > 0 ? 1 : 0; if (e.shot.shooterId === "hawk") m.tags += e.shot.hits > 0 ? 1 : 0; }
      else if (e.type === "alienKilled") { if (g.aliens[e.alienId]!.kind === "brute") m.killsBrute++; else m.killsDrone++; }
      else if (e.type === "shot" && e.hit) drone += alienDef("drone").damage;
      else if (e.type === "smash" && e.hit) brute += alienDef("brute").damage;
    }
    // damage by source: what the alien attacks explain, the rest was an explosion (own charge / spire)
    let lostHp = 0;
    g.squad.members.forEach((s, i) => { lostHp += Math.max(0, prevHp[i]! - s.hp); prevHp[i] = s.hp; });
    const att = Math.min(lostHp, drone + brute);
    m.dmgDrone += Math.min(drone, att);
    m.dmgBrute += Math.max(0, att - Math.min(drone, att));
    m.dmgExplosion += Math.max(0, lostHp - att);
    g.squad.members.forEach((s, i) => {
      if (prevMag[i]! > 0 && s.mag === 0) m.emptyMags++;
      prevMag[i] = s.mag;
      if (prevAlive[i] && !s.alive) m.deaths.push({ id: s.id, x: Math.round(s.pos.x * 10) / 10, z: Math.round(s.pos.z * 10) / 10, t: Math.round(sim.time) });
      prevAlive[i] = s.alive;
    });
    g.aliens.forEach((a, i) => { if (a.state === "alert" && prevState[i] !== "alert" && a.alive) m.alerts++; prevState[i] = a.state; });
    const alertNow = g.alertLevel() === "alert";
    if (alertNow && !prevAlert) m.detections++;
    prevAlert = alertNow;
  }

  const r = M.result;
  m.ticks = sim.tick;
  m.timeSeconds = Math.round(sim.time * 10) / 10;
  m.success = !!r?.success;
  m.reason = r ? (r.success ? "extracted" : "squad-lost") : "timeout";
  m.phaseAtEnd = r ? (r.success ? "success" : lastPhase(M)) : M.phase;
  m.lost = g.squad.members.filter((s) => !s.alive).length;
  m.survived = r?.survived ?? 0;
  m.rescued = r?.rescued ?? 0;
  m.stealthBonus = !!r?.stealthBonus;
  m.objectiveProgress = objectiveProgress(M);
  return { metrics: m, sim };
}

/** For a fail, which phase the squad died in. */
function lastPhase(M: Sim["game"]["mission"]): string {
  return objectiveProgress(M) >= 1 ? "extract" : "objective";
}

function objectiveProgress(M: Sim["game"]["mission"]): number {
  if (M.phase === "extract" || M.phase === "success") return 1;
  switch (M.type) {
    case "rescue": return Math.min(1, M.freedCount / 2);
    case "hold": return M.wave / 3;
    case "spire": return M.planted ? 0.9 : M.progress * 0.8;
    default: return M.progress;
  }
}

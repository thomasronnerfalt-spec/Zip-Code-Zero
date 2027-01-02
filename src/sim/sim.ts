// The deterministic simulation (design update §6e). Wraps the pure game logic (src/game) with
//  - a fixed timestep (SIM_DT) – the same in the browser, in Node and in replays,
//  - one command interface for everything a player can do, so a human (main.ts) and the playtest bot drive the
//    squad the same way,
//  - a command log, so a run = level + seed + mission + commands, and replaying it gives the identical game.
// No Three.js, no DOM, no wall clock, no Math.random.
import type { Grid } from "../mapgen/grid";
import type { Difficulty } from "../game/difficulty";
import type { Level } from "../mapgen/types";
import type { MissionType } from "../game/missions";
import { GameSession, type GameEvent, type GameInput, type ThrowKind } from "../game/session";

export const SIM_HZ = 60;
export const SIM_DT = 1 / SIM_HZ;
/** At most this many fixed steps per rendered frame (a long hitch slows the game instead of spiralling). */
export const MAX_STEPS_PER_FRAME = 4;

type P = { x: number; z: number };

export type Command =
  /** Held controls – stay in effect until the next "input" command. */
  | { c: "input"; moveX: number; moveZ: number; aim: P | null; fire: boolean; interact: boolean; sprint?: boolean }
  | { c: "select"; i: number }
  | { c: "cycle"; dir: 1 | -1 }
  | { c: "mode" } // follow / hold (H)
  | { c: "crouch" }
  | { c: "reload" }
  | { c: "takedown" }
  | { c: "throw"; kind: ThrowKind; aim: P | null }
  | { c: "orderMove"; i: number; x: number; z: number; append: boolean }
  | { c: "orderTarget"; i: number; id: number | null }
  | { c: "clearOrders"; i: number };

/** [tick the command was applied before, command]. */
export type LoggedCommand = [number, Command];

/** Quantise floats so a logged command means exactly what was applied (JSON round-trips it bit-for-bit). */
const q = (v: number) => Math.round(v * 1000) / 1000;
const qp = (p: P | null) => (p ? { x: q(p.x), z: q(p.z) } : null);

export function normalize(cmd: Command): Command {
  switch (cmd.c) {
    case "input": return { c: "input", moveX: q(cmd.moveX), moveZ: q(cmd.moveZ), aim: qp(cmd.aim), fire: !!cmd.fire, interact: !!cmd.interact, ...(cmd.sprint ? { sprint: true } : {}) };
    case "throw": return { c: "throw", kind: cmd.kind, aim: qp(cmd.aim) };
    case "orderMove": return { ...cmd, x: q(cmd.x), z: q(cmd.z), append: !!cmd.append };
    default: return cmd;
  }
}

const sameInput = (a: GameInput, b: Command & { c: "input" }) =>
  a.moveX === b.moveX && a.moveZ === b.moveZ && a.fire === b.fire && !!a.interact === b.interact && !!a.sprint === !!b.sprint
  && (a.aim === null ? b.aim === null : b.aim !== null && a.aim.x === b.aim.x && a.aim.z === b.aim.z);

export interface SimOptions {
  mission?: MissionType;
  /** Session seed (alien facings, patrols, hit rolls…); defaults to the level seed. */
  seed?: number;
  /** Keep a command log (default true). */
  record?: boolean;
  /** Player-picked difficulty (default normal). */
  difficulty?: Difficulty;
}

export class Sim {
  readonly game: GameSession;
  tick = 0;
  readonly log: LoggedCommand[] = [];
  private input: GameInput = { moveX: 0, moveZ: 0, aim: null, fire: false, interact: false };
  private acc = 0;
  private readonly record: boolean;

  constructor(readonly level: Level, readonly grid: Grid, opts: SimOptions = {}) {
    this.game = new GameSession(level, grid, opts.seed ?? level.meta.seed, opts.mission ?? "beacon", opts.difficulty ?? "normal");
    this.record = opts.record ?? true;
  }

  get over() { return this.game.mission.over; }
  get time() { return this.tick * SIM_DT; }

  /** Apply a command now (before the next step). Returns whether it did anything (e.g. a throw with none left = false). */
  send(raw: Command): boolean {
    const cmd = normalize(raw);
    if (cmd.c === "input") {
      if (sameInput(this.input, cmd)) return true;
      this.input = { moveX: cmd.moveX, moveZ: cmd.moveZ, aim: cmd.aim, fire: cmd.fire, interact: cmd.interact, sprint: !!cmd.sprint };
      if (this.record) this.log.push([this.tick, cmd]);
      return true;
    }
    if (this.record) this.log.push([this.tick, cmd]);
    const g = this.game, sq = g.squad;
    switch (cmd.c) {
      case "select": sq.select(cmd.i); return true;
      case "cycle": sq.cycle(cmd.dir); return true;
      case "mode": sq.toggleMode(); return true;
      case "crouch": sq.toggleCrouch(); return true;
      case "reload": sq.reload(); return true;
      case "takedown": return g.takedown();
      case "throw": return g.throwItem(cmd.kind, cmd.aim);
      case "orderMove": return sq.orderMove(cmd.i, { x: cmd.x, z: cmd.z }, cmd.append);
      case "orderTarget": sq.orderTarget(cmd.i, cmd.id); return true;
      case "clearOrders": sq.clearOrders(cmd.i); return true;
    }
  }

  /** One fixed step with the held controls. */
  step(): GameEvent[] {
    if (this.over) return [];
    const ev = this.game.update(SIM_DT, this.input);
    this.tick++;
    return ev;
  }

  /** Real time → fixed steps (for the browser). */
  advance(realDt: number, speed = 1): GameEvent[] {
    this.acc = Math.min(this.acc + realDt * speed, SIM_DT * MAX_STEPS_PER_FRAME * Math.max(1, speed));
    const out: GameEvent[] = [];
    while (this.acc >= SIM_DT && !this.over) {
      this.acc -= SIM_DT;
      out.push(...this.step());
    }
    return out;
  }
}

/** A cheap fingerprint of the whole game state, to prove two runs are identical. */
export function stateHash(g: GameSession): string {
  let h = 2166136261 >>> 0;
  const mix = (v: number) => {
    // FNV-1a over the float's exact bits
    const f = new Float64Array([v]), b = new Uint8Array(f.buffer);
    for (let i = 0; i < 8; i++) { h ^= b[i]!; h = Math.imul(h, 16777619) >>> 0; }
  };
  mix(g.time);
  for (const m of g.squad.members) { mix(m.pos.x); mix(m.pos.z); mix(m.facing); mix(m.hp); mix(m.mag); mix(+m.crouched); }
  for (const a of g.aliens) { mix(a.pos.x); mix(a.pos.z); mix(a.facing); mix(a.hp); mix(a.awareness); mix(["patrol", "suspicious", "alert", "search"].indexOf(a.state)); }
  const M = g.mission;
  mix(["objective", "extract", "success", "fail"].indexOf(M.phase)); mix(M.progress); mix(M.time); mix(M.wave); mix(M.freedCount);
  mix(g.stats.kills); mix(g.stats.shotsFired);
  return h.toString(16).padStart(8, "0");
}

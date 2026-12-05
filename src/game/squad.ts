import { BLOCK_SIGHT, type Grid } from "../mapgen/grid";
import { lineOfSight, walkableLine } from "../mapgen/pathfind";
import type { Vec2 } from "../mapgen/types";
import type { Alien } from "./aliens";
import { fireWeapon, type ShotResult } from "./combat";
import { moveWithCollision } from "./explore";
import { stepToward, type PathBudget } from "./nav";
import { tuning } from "./tuning";
import { WEAPONS, type WeaponDef } from "./weapons";

export type SoldierId = "hawk" | "brick" | "ghost";

export interface Soldier {
  id: SoldierId;
  name: string;
  role: string;
  color: number;
  weapon: WeaponDef;
  pos: { x: number; z: number };
  facing: number; // radians about +Y (Three.js rotation.y): direction (sin f, cos f) in x/z
  hp: number;
  alive: boolean;
  crouched: boolean;
  /** Running this tick (leader holding Shift, or a follower keeping up with a running leader). */
  sprinting: boolean;
  mag: number;
  reloadLeft: number; // > 0 while reloading
  cooldown: number; // until next shot allowed
  moving: boolean;
  holdPos: { x: number; z: number } | null;
  path: Vec2[] | null;
  repathIn: number;
  /** Tactical-pause move orders, walked in order once time runs again. */
  orders: { x: number; z: number }[];
  /** Tactical-pause target: this alien is shot whenever it can be (even outside a fight). */
  targetId: number | null;
  /** Reaction time: who this soldier is lining up on and for how long. */
  reactTarget: number | null;
  reactFor: number;
}

export interface SquadInput {
  /** Desired move direction in world x/z (any length; 0 = stand still). */
  moveX: number;
  moveZ: number;
  /** World point the mouse points at, if any. */
  aim: { x: number; z: number } | null;
  fire: boolean;
  /** Hold Shift: run. */
  sprint?: boolean;
}

export const SQUAD_DEFS: { id: SoldierId; name: string; role: string; color: number; weapon: WeaponDef }[] = [
  { id: "hawk", name: "Hawk", role: "Sniper", color: 0x2f80ed, weapon: WEAPONS.longbow },
  { id: "brick", name: "Brick", role: "Assault", color: 0xe8743b, weapon: WEAPONS.rk7 },
  { id: "ghost", name: "Ghost", role: "Infiltrator", color: 0x7d5ce0, weapon: WEAPONS.hush },
];

const S = tuning.squad;
const angleTo = (from: { x: number; z: number }, to: { x: number; z: number }) => Math.atan2(to.x - from.x, to.z - from.z);
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
const turn = (cur: number, goal: number, k: number) => cur + wrap(goal - cur) * k;

/**
 * The player's three soldiers. One is active (driven by WASD + mouse); the others follow in formation or hold
 * position, and return fire at aliens they can see once the squad is in a fight. Pure logic – no Three.js.
 */
export class Squad {
  readonly members: Soldier[];
  active = 0;
  mode: "follow" | "hold" = "follow";
  /** Seconds left of "we are in a fight" – inactive members only shoot while > 0. */
  combatFor = 0;
  /** Monotonic counter, bumped whenever something the HUD shows changes. */
  version = 0;
  private time = 0;
  /** Optional shared A* budget (set by the game session). */
  budget?: PathBudget;

  constructor(private readonly grid: Grid, spawn: Vec2, facing: number, private readonly random: () => number = Math.random) {
    // Spawn in a little triangle behind the leader, on walkable cells.
    this.members = SQUAD_DEFS.map((d, i) => {
      const back = i === 0 ? 0 : S.followSlotBack, side = i === 0 ? 0 : (i === 1 ? -1 : 1) * S.followSlotSide;
      const p = this.slotPoint({ x: spawn[0], z: spawn[1] }, facing, back, side) ?? { x: spawn[0], z: spawn[1] };
      return {
        ...d, pos: p, facing, hp: S.maxHp, alive: true, crouched: false, sprinting: false, mag: d.weapon.magSize, reloadLeft: 0,
        cooldown: 0, moving: false, holdPos: null, path: null, repathIn: i * 0.2, orders: [], targetId: null, reactTarget: null, reactFor: 0,
      };
    });
  }

  get leader(): Soldier { return this.members[this.active]!; }
  get allDead() { return this.members.every((m) => !m.alive); }

  // ------------------------------------------------------------ commands
  select(i: number) {
    const m = this.members[i];
    if (!m || !m.alive || i === this.active) return;
    const prev = this.leader;
    if (this.mode === "hold") prev.holdPos = { ...prev.pos };
    this.active = i;
    m.path = null;
    m.holdPos = null;
    this.version++;
  }
  cycle(dir = 1) {
    for (let k = 1; k <= this.members.length; k++) {
      const i = (this.active + dir * k + this.members.length * 3) % this.members.length;
      if (this.members[i]!.alive) return this.select(i);
    }
  }
  toggleMode() {
    // In follow mode with soldiers parked by orders, H first calls them back (regroup).
    const parked = this.members.filter((m, i) => i !== this.active && m.alive && (m.holdPos || m.orders.length));
    if (this.mode === "follow" && parked.length) {
      for (const m of parked) { m.holdPos = null; m.orders = []; m.path = null; }
      this.version++;
      return;
    }
    for (const m of this.members) m.orders = [];
    this.mode = this.mode === "follow" ? "hold" : "follow";
    for (const [i, m] of this.members.entries()) {
      m.holdPos = this.mode === "hold" && i !== this.active ? { ...m.pos } : null;
      m.path = null;
    }
    this.version++;
  }
  toggleCrouch() {
    if (!this.leader.alive) return;
    this.leader.crouched = !this.leader.crouched;
    this.version++;
  }
  reload(m = this.leader) {
    if (!m.alive || m.reloadLeft > 0 || m.mag === m.weapon.magSize) return;
    m.reloadLeft = m.weapon.reloadSeconds;
    this.version++;
  }
  damage(i: number, dmg: number) {
    const m = this.members[i];
    if (!m || !m.alive) return;
    m.hp = Math.max(0, m.hp - dmg);
    if (m.hp === 0) {
      m.alive = false; // downed = dead (permadeath feel)
      m.moving = false;
      if (i === this.active) this.cycle(1);
    }
    this.version++;
  }

  /** Tactical pause: send soldier i to a point (append = queue after earlier orders). False if not walkable. */
  orderMove(i: number, p: { x: number; z: number }, append = false): boolean {
    const m = this.members[i];
    if (!m || !m.alive || !this.grid.walkableAt(p.x, p.z)) return false;
    if (!append) m.orders = [];
    if (m.orders.length >= tuning.pause.orderMaxQueue) return false;
    m.orders.push({ x: p.x, z: p.z });
    m.path = null;
    this.version++;
    return true;
  }
  /** Tactical pause: soldier i focuses this alien (null clears). */
  orderTarget(i: number, alienId: number | null) {
    const m = this.members[i];
    if (!m || !m.alive) return;
    m.targetId = alienId;
    this.version++;
  }
  clearOrders(i: number) {
    const m = this.members[i];
    if (!m) return;
    m.orders = [];
    m.targetId = null;
    this.version++;
  }

  speedOf(m: Soldier) {
    if (m.sprinting) return S.sprintSpeed;
    if (!m.crouched) return S.walkSpeed;
    return m.id === "ghost" ? S.ghostCrouchSpeed : S.crouchSpeed;
  }

  // ------------------------------------------------------------ simulation
  update(dt: number, input: SquadInput, aliens: Alien[]): ShotResult[] {
    this.time += dt;
    this.combatFor = Math.max(0, this.combatFor - dt);
    const shots: ShotResult[] = [];
    const turnK = 1 - Math.exp(-S.turnSharpness * dt);

    for (const m of this.members) {
      if (!m.alive) continue;
      m.cooldown = Math.max(0, m.cooldown - dt);
      if (m.reloadLeft > 0) {
        m.reloadLeft -= dt;
        if (m.reloadLeft <= 0) { m.reloadLeft = 0; m.mag = m.weapon.magSize; this.version++; }
      }
    }

    // ---- active soldier ----
    const L = this.leader;
    if (L.alive) {
      const len = Math.hypot(input.moveX, input.moveZ);
      L.moving = len > 0;
      L.sprinting = L.moving && !!input.sprint;
      if (L.moving) {
        if (L.orders.length) { L.orders = []; this.version++; } // taking the controls cancels its orders
        const step = this.speedOf(L) * dt;
        moveWithCollision(this.grid, L.pos, (input.moveX / len) * step, (input.moveZ / len) * step, S.radius);
      } else if (L.orders.length) {
        this.walkOrders(L, dt);
      }
      // Twin-stick: face the mouse when there is one, otherwise the walking direction.
      if (input.aim && Math.hypot(input.aim.x - L.pos.x, input.aim.z - L.pos.z) > 0.5) L.facing = turn(L.facing, angleTo(L.pos, input.aim), turnK);
      else if (L.moving) L.facing = turn(L.facing, Math.atan2(input.moveX, input.moveZ), turnK);
      if (input.fire) {
        const angle = input.aim && Math.hypot(input.aim.x - L.pos.x, input.aim.z - L.pos.z) > 0.5 ? angleTo(L.pos, input.aim) : L.facing;
        const shot = this.tryFire(L, angle, aliens);
        if (shot) shots.push(shot);
      }
    }

    // ---- the others ----
    for (const [i, m] of this.members.entries()) {
      if (i === this.active || !m.alive) continue;
      m.sprinting = false;
      if (m.orders.length) {
        this.walkOrders(m, dt);
      } else if (this.mode === "follow" && L.alive && !m.holdPos) {
        m.crouched = L.crouched;
        m.sprinting = L.sprinting;
        this.follow(m, i, L, dt);
      } else {
        m.moving = false;
        if (m.holdPos && Math.hypot(m.holdPos.x - m.pos.x, m.holdPos.z - m.pos.z) > 0.6) this.walkToward(m, m.holdPos, this.speedOf(m), dt);
      }
      // Following the leader = only the leader shoots (2026-12-05). Holding / on move orders / an ordered target: they fire.
      const following = this.mode === "follow" && !m.holdPos && !m.orders.length;
      const shot = this.autoFire(m, aliens, turnK, dt, following && !S.followersFire);
      if (shot) shots.push(shot);
    }

    this.separate();
    if (shots.length) this.combatFor = S.combatMemorySeconds;
    return shots;
  }

  private tryFire(m: Soldier, angle: number, aliens: Alien[]): ShotResult | null {
    if (m.cooldown > 0 || m.reloadLeft > 0) return null;
    if (m.mag <= 0) { this.reload(m); return null; }
    m.mag--;
    m.cooldown = m.weapon.fireInterval;
    const spread = m.sprinting ? S.sprintSpreadFactor : (m.crouched ? tuning.combat.crouchSpreadFactor : 1) * (m.moving ? tuning.combat.moveSpreadFactor : 1);
    const shot = fireWeapon(this.grid, m.pos, angle, m.weapon, spread, aliens, this.random);
    shot.shooterId = m.id;
    if (m.mag === 0) this.reload(m);
    this.version++;
    return shot;
  }

  /** Inactive members: in a fight, turn to the nearest visible alien in range and shoot when lined up. */
  private autoFire(m: Soldier, aliens: Alien[], turnK: number, dt: number, onlyOrdered = false): ShotResult | null {
    let target: Alien | null = null, best = Infinity;
    let ordered = false;
    // An ordered target is engaged whenever possible – even while sneaking (that's a deliberate choice).
    if (m.targetId !== null) {
      const a = aliens[m.targetId];
      if (!a || !a.alive) { m.targetId = null; this.version++; }
      else if (a.visible && Math.hypot(a.pos.x - m.pos.x, a.pos.z - m.pos.z) <= m.weapon.rangeM * 0.9
        && lineOfSight(this.grid, [m.pos.x, m.pos.z], [a.pos.x, a.pos.z], BLOCK_SIGHT)) { target = a; ordered = true; }
    }
    if (!target && (this.combatFor <= 0 || onlyOrdered)) { if (onlyOrdered) m.reactTarget = null; return null; }
    if (!target) for (const a of aliens) {
      if (!a.alive || !a.visible) continue;
      const d = Math.hypot(a.pos.x - m.pos.x, a.pos.z - m.pos.z);
      if (d > m.weapon.rangeM * 0.9 || d >= best) continue;
      if (!lineOfSight(this.grid, [m.pos.x, m.pos.z], [a.pos.x, a.pos.z], BLOCK_SIGHT)) continue;
      target = a;
      best = d;
    }
    if (!target) { m.reactTarget = null; return null; }
    // A new target takes a moment to react to (so a spotted alien isn't shot down the same instant).
    if (m.reactTarget !== target.id) { m.reactTarget = target.id; m.reactFor = 0; }
    m.reactFor += dt;
    const goal = angleTo(m.pos, target.pos);
    m.facing = turn(m.facing, goal, turnK);
    if (m.reactFor < (ordered ? S.orderedReactionSeconds : S.reactionSeconds)) return null;
    if (Math.abs(wrap(goal - m.facing)) > (S.autoFireAimToleranceDeg * Math.PI) / 180) return null;
    return this.tryFire(m, goal, aliens);
  }

  /** Walk the queued move orders; after the last one the soldier holds there. */
  private walkOrders(m: Soldier, dt: number) {
    const goal = m.orders[0]!;
    if (Math.hypot(goal.x - m.pos.x, goal.z - m.pos.z) <= tuning.pause.orderReachM) {
      m.orders.shift();
      m.path = null;
      if (!m.orders.length) { m.moving = false; if (m !== this.leader) m.holdPos = { ...goal }; }
      this.version++;
      return;
    }
    this.walkToward(m, goal, this.speedOf(m), dt);
  }

  private follow(m: Soldier, i: number, L: Soldier, dt: number) {
    // Formation slot behind the leader (left for #1, right for #2 in member order, skipping the leader).
    const others = this.members.map((_, k) => k).filter((k) => k !== this.active);
    const side = others.indexOf(i) === 0 ? -1 : 1;
    const slot = this.slotPoint(L.pos, L.facing, S.followSlotBack, side * S.followSlotSide) ?? L.pos;
    const dist = Math.hypot(slot.x - m.pos.x, slot.z - m.pos.z);
    if (dist < (m.moving ? 0.4 : S.followStartDist)) {
      m.moving = false;
      if (this.combatFor <= 0) m.facing = turn(m.facing, L.facing, 1 - Math.exp(-4 * dt));
      return;
    }
    // Match the leader near the slot, speed up (to catchUpSpeedFactor) when lagging behind.
    const base = Math.min(this.speedOf(L), this.speedOf(m));
    const speed = base * Math.min(S.catchUpSpeedFactor, 0.5 + dist / 2);
    this.walkToward(m, slot, speed, dt);
  }

  /** Move toward a point: straight if the line is walkable, else along a (periodically refreshed) A* path. */
  private walkToward(m: Soldier, goal: { x: number; z: number }, speed: number, dt: number) {
    const r = stepToward(this.grid, m, goal, speed, dt, S.radius, S.repathSeconds, this.budget);
    m.moving = r.moved;
    if (r.moved && this.combatFor <= 0) m.facing = turn(m.facing, Math.atan2(r.dirX, r.dirZ), 1 - Math.exp(-S.turnSharpness * dt));
  }

  /** Soft push so soldiers don't stand inside each other. */
  private separate() {
    const alive = this.members.filter((m) => m.alive);
    for (let a = 0; a < alive.length; a++) {
      for (let b = a + 1; b < alive.length; b++) {
        const A = alive[a]!, B = alive[b]!;
        const dx = B.pos.x - A.pos.x, dz = B.pos.z - A.pos.z, d = Math.hypot(dx, dz);
        if (d >= S.separation || d < 1e-4) continue;
        const push = (S.separation - d) / 2, nx = dx / d, nz = dz / d;
        // The leader isn't pushed by followers.
        if (A !== this.leader) moveWithCollision(this.grid, A.pos, -nx * push, -nz * push, S.radius);
        if (B !== this.leader) moveWithCollision(this.grid, B.pos, nx * push, nz * push, S.radius);
      }
    }
  }

  private slotPoint(c: { x: number; z: number }, facing: number, back: number, side: number) {
    const fx = Math.sin(facing), fz = Math.cos(facing);
    // right-hand vector of the facing direction (x/z with z = south): (-fz, fx)
    const x = c.x - fx * back - fz * side, z = c.z - fz * back + fx * side;
    if (this.grid.walkableAt(x, z) && walkableLine(this.grid, [c.x, c.z], [x, z])) return { x, z };
    return null;
  }

  /** Small debug/telemetry snapshot. */
  snapshot() {
    return {
      active: this.active, mode: this.mode, combatFor: Math.round(this.combatFor * 10) / 10,
      members: this.members.map((m) => ({ orders: m.orders.length, targetId: m.targetId, id: m.id, x: +m.pos.x.toFixed(2), z: +m.pos.z.toFixed(2), hp: m.hp, alive: m.alive, mag: m.mag, crouched: m.crouched, reloading: m.reloadLeft > 0 })),
    };
  }
}

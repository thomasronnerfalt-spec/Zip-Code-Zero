import { BLOCK_SIGHT, type Grid } from "../mapgen/grid";
import { findPath, lineOfSight, walkableLine } from "../mapgen/pathfind";
import type { Vec2 } from "../mapgen/types";
import type { Alien } from "./aliens";
import { fireWeapon, type ShotResult } from "./combat";
import { moveWithCollision } from "./explore";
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
  mag: number;
  reloadLeft: number; // > 0 while reloading
  cooldown: number; // until next shot allowed
  moving: boolean;
  holdPos: { x: number; z: number } | null;
  path: Vec2[] | null;
  repathIn: number;
}

export interface SquadInput {
  /** Desired move direction in world x/z (any length; 0 = stand still). */
  moveX: number;
  moveZ: number;
  /** World point the mouse points at, if any. */
  aim: { x: number; z: number } | null;
  fire: boolean;
}

export const SQUAD_DEFS: { id: SoldierId; name: string; role: string; color: number; weapon: WeaponDef }[] = [
  { id: "hawk", name: "Hawk", role: "Sniper", color: 0x2f80ed, weapon: WEAPONS.longbow },
  { id: "brick", name: "Brick", role: "Heavy", color: 0xe8743b, weapon: WEAPONS.breacher },
  { id: "ghost", name: "Ghost", role: "Infiltrator", color: 0x7d5ce0, weapon: WEAPONS.hush },
];

const S = tuning.squad;
const angleTo = (from: { x: number; z: number }, to: { x: number; z: number }) => Math.atan2(to.x - from.x, to.z - from.z);
/** Walkable for a body of radius r: the centre line and two lines offset sideways by r. */
function wideLine(g: Grid, a: Vec2, b: Vec2, r = S.radius + 0.1) {
  const dx = b[0] - a[0], dz = b[1] - a[1], d = Math.hypot(dx, dz) || 1;
  const ox = (-dz / d) * r, oz = (dx / d) * r;
  return walkableLine(g, a, b) && walkableLine(g, [a[0] + ox, a[1] + oz], [b[0] + ox, b[1] + oz]) && walkableLine(g, [a[0] - ox, a[1] - oz], [b[0] - ox, b[1] - oz]);
}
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

  constructor(private readonly grid: Grid, spawn: Vec2, facing: number, private readonly random: () => number = Math.random) {
    // Spawn in a little triangle behind the leader, on walkable cells.
    this.members = SQUAD_DEFS.map((d, i) => {
      const back = i === 0 ? 0 : S.followSlotBack, side = i === 0 ? 0 : (i === 1 ? -1 : 1) * S.followSlotSide;
      const p = this.slotPoint({ x: spawn[0], z: spawn[1] }, facing, back, side) ?? { x: spawn[0], z: spawn[1] };
      return {
        ...d, pos: p, facing, hp: S.maxHp, alive: true, crouched: false, mag: d.weapon.magSize, reloadLeft: 0,
        cooldown: 0, moving: false, holdPos: null, path: null, repathIn: i * 0.2,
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

  speedOf(m: Soldier) {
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
      if (L.moving) {
        const step = this.speedOf(L) * dt;
        moveWithCollision(this.grid, L.pos, (input.moveX / len) * step, (input.moveZ / len) * step, S.radius);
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
      if (this.mode === "follow" && L.alive) {
        m.crouched = L.crouched;
        this.follow(m, i, L, dt);
      } else {
        m.moving = false;
        if (m.holdPos && Math.hypot(m.holdPos.x - m.pos.x, m.holdPos.z - m.pos.z) > 0.6) this.walkToward(m, m.holdPos, this.speedOf(m), dt);
      }
      const shot = this.autoFire(m, aliens, turnK);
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
    const spread = (m.crouched ? tuning.combat.crouchSpreadFactor : 1) * (m.moving ? tuning.combat.moveSpreadFactor : 1);
    const shot = fireWeapon(this.grid, m.pos, angle, m.weapon, spread, aliens, this.random);
    shot.shooterId = m.id;
    if (m.mag === 0) this.reload(m);
    this.version++;
    return shot;
  }

  /** Inactive members: in a fight, turn to the nearest visible alien in range and shoot when lined up. */
  private autoFire(m: Soldier, aliens: Alien[], turnK: number): ShotResult | null {
    if (this.combatFor <= 0) return null;
    let target: Alien | null = null, best = Infinity;
    for (const a of aliens) {
      if (!a.alive) continue;
      const d = Math.hypot(a.pos.x - m.pos.x, a.pos.z - m.pos.z);
      if (d > m.weapon.rangeM * 0.9 || d >= best) continue;
      if (!lineOfSight(this.grid, [m.pos.x, m.pos.z], [a.pos.x, a.pos.z], BLOCK_SIGHT)) continue;
      target = a;
      best = d;
    }
    if (!target) return null;
    const goal = angleTo(m.pos, target.pos);
    m.facing = turn(m.facing, goal, turnK);
    if (Math.abs(wrap(goal - m.facing)) > (S.autoFireAimToleranceDeg * Math.PI) / 180) return null;
    return this.tryFire(m, goal, aliens);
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
    m.repathIn -= dt;
    let target = goal;
    const here: Vec2 = [m.pos.x, m.pos.z];
    if (!wideLine(this.grid, here, [goal.x, goal.z])) {
      if (!m.path || m.repathIn <= 0) {
        m.path = findPath(this.grid, here, [goal.x, goal.z]);
        m.repathIn = S.repathSeconds;
      }
      // Skip waypoints we can already see past.
      while (m.path && m.path.length > 1 && wideLine(this.grid, here, m.path[1]!)) m.path.shift();
      const wp = m.path?.[0];
      if (wp) {
        target = { x: wp[0], z: wp[1] };
        if (Math.hypot(wp[0] - m.pos.x, wp[1] - m.pos.z) < 0.35) m.path!.shift();
      }
    } else {
      m.path = null;
    }
    const dx = target.x - m.pos.x, dz = target.z - m.pos.z, d = Math.hypot(dx, dz);
    if (d < 1e-3) { m.moving = false; return; }
    const step = Math.min(d, speed * dt);
    moveWithCollision(this.grid, m.pos, (dx / d) * step, (dz / d) * step, S.radius);
    m.moving = true;
    if (this.combatFor <= 0) m.facing = turn(m.facing, Math.atan2(dx, dz), 1 - Math.exp(-S.turnSharpness * dt));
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
      members: this.members.map((m) => ({ id: m.id, x: +m.pos.x.toFixed(2), z: +m.pos.z.toFixed(2), hp: m.hp, alive: m.alive, mag: m.mag, crouched: m.crouched, reloading: m.reloadLeft > 0 })),
    };
  }
}

import type { Grid } from "../mapgen/grid";
import { findPath, walkableLine } from "../mapgen/pathfind";
import type { Vec2 } from "../mapgen/types";
import { moveWithCollision } from "./explore";

/** Anything that walks on the grid: soldiers and aliens. */
export interface Walker {
  pos: { x: number; z: number };
  path: Vec2[] | null;
  repathIn: number;
}

/** Limits how many A* searches may run per frame, shared by everyone (stagger path requests). */
export class PathBudget {
  private tokens: number;
  constructor(readonly perFrame = 3) { this.tokens = perFrame; }
  refill() { this.tokens = this.perFrame; }
  take() {
    if (this.tokens <= 0) return false;
    this.tokens--;
    return true;
  }
}

/** Walkable for a body of radius r: the centre line and two lines offset sideways by r. */
export function wideLine(g: Grid, a: Vec2, b: Vec2, r: number) {
  const dx = b[0] - a[0], dz = b[1] - a[1], d = Math.hypot(dx, dz) || 1;
  const ox = (-dz / d) * r, oz = (dx / d) * r;
  return walkableLine(g, a, b)
    && walkableLine(g, [a[0] + ox, a[1] + oz], [b[0] + ox, b[1] + oz])
    && walkableLine(g, [a[0] - ox, a[1] - oz], [b[0] - ox, b[1] - oz]);
}

export interface StepResult {
  moved: boolean;
  /** Unit direction of this step (for facing). */
  dirX: number;
  dirZ: number;
  /** True when there is no route at all (A* failed). */
  stuck: boolean;
}

/**
 * Move a walker toward `goal`: straight when a body-wide line is walkable, else along an A* path that is refreshed
 * at most every `repathSeconds` and only when the shared budget allows.
 */
export function stepToward(
  grid: Grid, w: Walker, goal: { x: number; z: number }, speed: number, dt: number, radius: number,
  repathSeconds: number, budget?: PathBudget,
): StepResult {
  w.repathIn -= dt;
  let target = goal;
  let stuck = false;
  const here: Vec2 = [w.pos.x, w.pos.z];
  if (!wideLine(grid, here, [goal.x, goal.z], radius + 0.1)) {
    if ((!w.path || w.repathIn <= 0) && (!budget || budget.take())) {
      w.path = findPath(grid, here, [goal.x, goal.z]);
      w.repathIn = repathSeconds;
      stuck = !w.path;
    }
    while (w.path && w.path.length > 1 && wideLine(grid, here, w.path[1]!, radius + 0.1)) w.path.shift();
    const wp = w.path?.[0];
    if (wp) {
      target = { x: wp[0], z: wp[1] };
      if (Math.hypot(wp[0] - w.pos.x, wp[1] - w.pos.z) < 0.35) w.path!.shift();
    }
  } else {
    w.path = null;
  }
  const dx = target.x - w.pos.x, dz = target.z - w.pos.z, d = Math.hypot(dx, dz);
  if (d < 1e-3) return { moved: false, dirX: 0, dirZ: 0, stuck };
  const step = Math.min(d, speed * dt);
  moveWithCollision(grid, w.pos, (dx / d) * step, (dz / d) * step, radius);
  return { moved: true, dirX: dx / d, dirZ: dz / d, stuck };
}

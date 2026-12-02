import { BLOCK_MOVE, type Grid } from "../mapgen/grid";

/**
 * Circle-vs-grid movement: try the full move, else slide along X or Z.
 * Probes 8 points on the circle; any probe in a move-blocked cell blocks the move.
 */
export function moveWithCollision(grid: Grid, pos: { x: number; z: number }, dx: number, dz: number, radius: number) {
  const free = (x: number, z: number) => {
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * Math.PI * 2;
      if (grid.flagsAt(x + Math.cos(a) * radius, z + Math.sin(a) * radius) & BLOCK_MOVE) return false;
    }
    return true;
  };
  if (free(pos.x + dx, pos.z + dz)) { pos.x += dx; pos.z += dz; return; }
  if (dx && free(pos.x + dx, pos.z)) { pos.x += dx; return; }
  if (dz && free(pos.x, pos.z + dz)) { pos.z += dz; }
}

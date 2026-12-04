import type { Alien, AlienKind } from "../../src/game/aliens";
import { alienDef } from "../../src/game/aliens";
import { BLOCK_MOVE, BLOCK_SIGHT, COVER, Grid } from "../../src/mapgen/grid";

export const openGrid = (size = 100) => new Grid(size);

/** 100 m grid with a solid wall at x = 10..12 for all z. */
export function wallGrid() {
  const g = new Grid(100);
  for (let iz = 0; iz < g.size; iz++) for (let ix = 60; ix < 62; ix++) g.flags[g.idx(ix, iz)] = BLOCK_MOVE | BLOCK_SIGHT;
  return g;
}

/** Mark one cell (world coords) as low cover. */
export function addCover(g: Grid, x: number, z: number) {
  g.flags[g.idx(g.cellX(x), g.cellZ(z))]! |= BLOCK_MOVE | COVER;
}

export function makeAlien(x: number, z: number, facing = 0, kind: AlienKind = "drone", id = 0): Alien {
  const def = alienDef(kind);
  return {
    id, kind, pos: { x, z }, facing, hp: def.hp, maxHp: def.hp, radius: def.radius, alive: true, deadFor: -1, hitFor: 99,
    state: "patrol", stateFor: 0, awareness: 0, interest: null, lastKnown: null, targetId: null, lostFor: 0,
    home: { x, z }, route: [{ x, z }], routeIdx: 0, waitFor: 999, path: null, repathIn: 0, cooldown: 0, moving: false,
    visible: true, lastSeenPos: null, lastSeenFor: 99, taggedFor: 0, visionFactor: 1, wave: 0, dormant: false,
  };
}

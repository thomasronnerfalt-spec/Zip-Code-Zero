import { BufferGeometry, Color, DoubleSide, Float32BufferAttribute, Mesh, MeshToonMaterial } from "three";
import { BRIDGE_MIN_HALF_WIDTH, UNDER, deckHeight, type Grid } from "../mapgen/grid";
import type { Road, Vec2 } from "../mapgen/types";

const DECK_THICKNESS = 0.6;
const RAIL_HEIGHT = 0.95;
const PILLAR_EVERY = 14;
const COL = { deck: 0x5a6070, foot: 0xd2c9b6, side: 0xb9b3a6, rail: 0x9aa2b0, pillar: 0xa8a294 };

/** One mesh for all bridge decks: raised deck with ramps, side skirts, railings and pillars (none in traffic). */
export function buildBridges(roads: Road[], grid: Grid, ground: (x: number, z: number) => number = () => 0): Mesh | null {
  const bridges = roads.filter((r) => r.bridge);
  if (!bridges.length) return null;
  const pos: number[] = [], col: number[] = [];
  const c = new Color();
  const quad = (a: number[], b: number[], cc: number[], d: number[], hex: number) => {
    pos.push(...a, ...b, ...cc, ...a, ...cc, ...d);
    c.setHex(hex);
    for (let k = 0; k < 6; k++) col.push(c.r, c.g, c.b);
  };
  const box = (x: number, z: number, y0: number, y1: number, r: number, hex: number) => {
    const p = [[x - r, z - r], [x + r, z - r], [x + r, z + r], [x - r, z + r]] as const;
    for (let k = 0; k < 4; k++) {
      const a = p[k]!, b = p[(k + 1) % 4]!;
      quad([a[0], y0, a[1]], [b[0], y0, b[1]], [b[0], y1, b[1]], [a[0], y1, a[1]], hex);
    }
  };

  for (const r of bridges) {
    const pts = resample(r.line, 1.5);
    const cum = [0];
    for (let k = 1; k < pts.length; k++) cum.push(cum[k - 1]! + Math.hypot(pts[k]![0] - pts[k - 1]![0], pts[k]![1] - pts[k - 1]![1]));
    const len = cum[cum.length - 1]!;
    const edge = (p: Vec2) => Math.max(Math.abs(p[0]), Math.abs(p[1])) >= grid.half - 1;
    const rampA = !edge(r.line[0]!), rampB = !edge(r.line[r.line.length - 1]!);
    const hw = Math.max(r.widthM / 2, BRIDGE_MIN_HALF_WIDTH);
    const top = r.kind === "footway" || r.kind === "path" || r.kind === "cycleway" || r.kind === "pedestrian" || r.kind === "steps" ? COL.foot : COL.deck;
    const ys = cum.map((s, k) => deckHeight(s, len, r.bridge!.deckM, rampA, rampB) + 0.1 + ground(pts[k]![0], pts[k]![1]));
    const gs = pts.map((p) => ground(p[0], p[1]));
    const side = pts.map((_, k) => {
      const a = pts[Math.max(0, k - 1)]!, b = pts[Math.min(pts.length - 1, k + 1)]!;
      const dx = b[0] - a[0], dz = b[1] - a[1], d = Math.hypot(dx, dz) || 1;
      return [-dz / d, dx / d] as const;
    });
    for (let k = 0; k < pts.length - 1; k++) {
      const p = pts[k]!, q = pts[k + 1]!, n = side[k]!, m = side[k + 1]!, y0 = ys[k]!, y1 = ys[k + 1]!;
      const L0 = [p[0] + n[0] * hw, p[1] + n[1] * hw], R0 = [p[0] - n[0] * hw, p[1] - n[1] * hw];
      const L1 = [q[0] + m[0] * hw, q[1] + m[1] * hw], R1 = [q[0] - m[0] * hw, q[1] - m[1] * hw];
      quad([L0[0]!, y0, L0[1]!], [L1[0]!, y1, L1[1]!], [R1[0]!, y1, R1[1]!], [R0[0]!, y0, R0[1]!], top);
      const b0 = Math.max(gs[k]!, y0 - DECK_THICKNESS), b1 = Math.max(gs[k + 1]!, y1 - DECK_THICKNESS);
      for (const [A, B] of [[L0, L1], [R0, R1]] as const) {
        quad([A[0]!, b0, A[1]!], [B[0]!, b1, B[1]!], [B[0]!, y1, B[1]!], [A[0]!, y0, A[1]!], COL.side);
        if (y0 > gs[k]! + 0.5 || y1 > gs[k + 1]! + 0.5) quad([A[0]!, y0, A[1]!], [B[0]!, y1, B[1]!], [B[0]!, y1 + RAIL_HEIGHT, B[1]!], [A[0]!, y0 + RAIL_HEIGHT, A[1]!], COL.rail);
      }
      if (b0 > gs[k]! + 0.05 || b1 > gs[k + 1]! + 0.05) quad([L0[0]!, b0, L0[1]!], [R0[0]!, b0, R0[1]!], [R1[0]!, b1, R1[1]!], [L1[0]!, b1, L1[1]!], COL.side);
    }
    // pillars, never in the road/rail running underneath
    for (let s = PILLAR_EVERY / 2; s < len; s += PILLAR_EVERY) {
      const k = cum.findIndex((v) => v >= s);
      const p = pts[Math.max(0, k)]!, y = ys[Math.max(0, k)]! - DECK_THICKNESS, g0 = gs[Math.max(0, k)]!;
      if (y < g0 + 1.5) continue;
      const ix = grid.cellX(p[0]), iz = grid.cellZ(p[1]);
      if (!grid.inBounds(ix, iz) || grid.flags[grid.idx(ix, iz)]! & UNDER) continue;
      box(p[0], p[1], g0 - 0.2, y, 0.45, COL.pillar);
    }
  }
  const g = new BufferGeometry();
  g.setAttribute("position", new Float32BufferAttribute(pos, 3));
  g.setAttribute("color", new Float32BufferAttribute(col, 3));
  g.computeVertexNormals();
  const mesh = new Mesh(g, new MeshToonMaterial({ vertexColors: true, side: DoubleSide }));
  mesh.castShadow = mesh.receiveShadow = true;
  mesh.name = "bridges";
  return mesh;
}

/** Points along a line no further apart than `step` (keeps the original vertices). */
function resample(line: Vec2[], step: number): Vec2[] {
  const out: Vec2[] = [line[0]!];
  for (let k = 0; k < line.length - 1; k++) {
    const a = line[k]!, b = line[k + 1]!, n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / step));
    for (let j = 1; j <= n; j++) out.push([a[0] + ((b[0] - a[0]) * j) / n, a[1] + ((b[1] - a[1]) * j) / n]);
  }
  return out;
}

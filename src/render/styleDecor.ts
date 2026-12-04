// Street details from the regional style packs (render only – they never block movement or sight, so gameplay and
// replays are identical with or without them). nordic-villa: mailboxes, flagpoles, trampolines behind houses.
// nordic-stone-city: street lamps hung on wires across the street, bike racks on the pavement.
import {
  BoxGeometry, BufferGeometry, CylinderGeometry, Group, InstancedMesh, MeshToonMaterial, Object3D,
  TorusGeometry,
} from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { BLOCK_MOVE, ROAD, WATER, type Grid } from "../mapgen/grid";
import type { Level } from "../mapgen/types";
import { hash2, orientedBox } from "./buildings";
import { PALETTE } from "./palette";
import type { StylePack } from "./styles";

type Ground = (x: number, z: number) => number;
type Spot = { x: number; z: number; rotY: number };

const MAX = { mailboxes: 300, flagpoles: 120, trampolines: 60, wires: 80, racks: 60 };

export function buildStyleDecor(level: Level, grid: Grid, ground: Ground, packs: (StylePack | null)[]): { group: Group; dispose(): void } {
  const group = new Group();
  group.name = "styleDecor";
  const disposables: { dispose(): void }[] = [];
  const free = (x: number, z: number) => {
    const ix = grid.cellX(x), iz = grid.cellZ(z);
    if (!grid.inBounds(ix, iz)) return false;
    const i = grid.idx(ix, iz);
    return grid.buildingId[i] === -1 && !(grid.flags[i]! & (BLOCK_MOVE | ROAD | WATER));
  };
  const isRoad = (x: number, z: number) => {
    const ix = grid.cellX(x), iz = grid.cellZ(z);
    return grid.inBounds(ix, iz) && !!(grid.flags[grid.idx(ix, iz)]! & ROAD);
  };
  const packAt = (x: number, z: number) => {
    const ix = grid.cellX(x), iz = grid.cellZ(z);
    if (!grid.inBounds(ix, iz)) return null;
    const b = grid.buildingId[grid.idx(ix, iz)]!;
    return b >= 0 ? packs[b] ?? null : null;
  };

  const mailboxes: Spot[] = [], flagpoles: Spot[] = [], trampolines: Spot[] = [], wires: (Spot & { span: number })[] = [], racks: Spot[] = [];

  // ---- villas ----
  level.buildings.forEach((b, i) => {
    const pack = packs[i];
    if (!pack?.street.length || pack.context !== "villa" || b.kind === "industrial") return;
    const o = orientedBox(b.polygon);
    if (o.L * o.W * 4 < 45) return; // garages and sheds
    const v = hash2(o.cx, o.cz);
    // front = the side whose ray reaches a road first
    const dirs = [[o.vx, o.vz, o.W], [-o.vx, -o.vz, o.W], [o.ux, o.uz, o.L], [-o.ux, -o.uz, o.L]] as const;
    let front = -1, frontD = Infinity;
    dirs.forEach(([dx, dz, h], k) => {
      for (let d = h + 1; d < h + 16; d += 1) if (isRoad(o.cx + dx * d, o.cz + dz * d)) { if (d - h < frontD) { frontD = d - h; front = k; } break; }
    });
    if (front >= 0 && pack.street.includes("mailboxes") && mailboxes.length < MAX.mailboxes) {
      const [dx, dz, h] = dirs[front]!;
      const side = (v - 0.5) * o.L * 0.8;
      const sx = front < 2 ? o.ux : o.vx, sz = front < 2 ? o.uz : o.vz;
      const d = h + frontD - 0.9;
      const x = o.cx + dx * d + sx * side, z = o.cz + dz * d + sz * side;
      if (free(x, z)) mailboxes.push({ x, z, rotY: Math.atan2(dx, dz) });
    }
    const back = front >= 0 ? (front ^ 1) : 1;
    if (pack.street.includes("trampolines") && v < 0.22 && trampolines.length < MAX.trampolines) {
      const [dx, dz, h] = dirs[back]!;
      for (const d of [h + 4.5, h + 6]) {
        const x = o.cx + dx * d, z = o.cz + dz * d;
        if ([[0, 0], [1.9, 0], [-1.9, 0], [0, 1.9], [0, -1.9]].every(([a, c]) => free(x + a!, z + c!))) { trampolines.push({ x, z, rotY: 0 }); break; }
      }
    }
    if (pack.street.includes("flagpoles") && hash2(v, 5) < 0.3 && flagpoles.length < MAX.flagpoles) {
      const k = hash2(v, 9) < 0.5 ? 2 : 3;
      const [dx, dz, h] = dirs[k]!;
      const x = o.cx + dx * (h + 3), z = o.cz + dz * (h + 3);
      if (free(x, z)) flagpoles.push({ x, z, rotY: v * Math.PI * 2 });
    }
  });

  // ---- stone city: wires with lamps across streets, bike racks ----
  const cityRoads = level.roads.filter((r) => !r.bridge && r.widthM >= 5 && r.kind !== "rail" && r.kind !== "motorway");
  for (const r of cityRoads) {
    let acc = 14, side = 1;
    for (let s = 1; s < r.line.length; s++) {
      const a = r.line[s - 1]!, c = r.line[s]!;
      const len = Math.hypot(c[0] - a[0], c[1] - a[1]);
      if (len < 0.1) continue;
      const ux = (c[0] - a[0]) / len, uz = (c[1] - a[1]) / len, nx = -uz, nz = ux;
      for (; acc < len; acc += 26) {
        const px = a[0] + ux * acc, pz = a[1] + uz * acc;
        // city blocks on both sides, close to the street?
        const hit = (sg: number) => { for (let d = r.widthM / 2 + 1; d < r.widthM / 2 + 9; d += 1) { const p = packAt(px + nx * d * sg, pz + nz * d * sg); if (p) return p.context === "city" && p.street.includes("wireLamps") ? d : -1; } return -1; };
        const dl = hit(1), dr = hit(-1);
        if (dl > 0 && dr > 0 && wires.length < MAX.wires) {
          const mid = (dl - dr) / 2;
          wires.push({ x: px + nx * mid, z: pz + nz * mid, rotY: Math.atan2(nx, nz), span: dl + dr });
        }
        if ((dl > 0 || dr > 0) && racks.length < MAX.racks && hash2(px, pz) < 0.35) {
          const sg = dl > 0 && (dr < 0 || side > 0) ? 1 : -1;
          side = -side;
          const d = r.widthM / 2 + 1.1;
          const x = px + nx * d * sg, z = pz + nz * d * sg;
          if (free(x, z) && free(x + ux * 1.5, z + uz * 1.5) && free(x - ux * 1.5, z - uz * 1.5)) racks.push({ x, z, rotY: Math.atan2(ux, uz) });
        }
      }
      acc -= len;
    }
  }

  // ---- meshes ----
  const tmp = new Object3D();
  const place = (geo: BufferGeometry, color: number, spots: Spot[], y: (s: Spot) => number = (s) => ground(s.x, s.z), scaleX?: (s: Spot, k: number) => number) => {
    if (!spots.length) { geo.dispose(); return; }
    const mat = new MeshToonMaterial({ color });
    const m = new InstancedMesh(geo, mat, spots.length);
    spots.forEach((s, k) => {
      tmp.position.set(s.x, y(s), s.z);
      tmp.rotation.set(0, s.rotY, 0);
      tmp.scale.set(scaleX?.(s, k) ?? 1, 1, 1);
      tmp.updateMatrix();
      m.setMatrixAt(k, tmp.matrix);
    });
    m.castShadow = true;
    group.add(m);
    disposables.push(geo, mat);
  };
  const merge = (parts: BufferGeometry[]) => { const g = mergeGeometries(parts.map((p) => (p.index ? p.toNonIndexed() : p)))!; parts.forEach((p) => p.dispose()); return g; };
  const at = (g: BufferGeometry, x: number, y: number, z: number) => g.translate(x, y, z);

  // mailbox: post + box
  place(at(new BoxGeometry(0.1, 1.0, 0.1), 0, 0.5, 0), 0x5b4a3a, mailboxes);
  place(at(new BoxGeometry(0.34, 0.3, 0.5), 0, 1.12, 0), 0x2f5d8a, mailboxes);
  // flagpole: white pole, gold knob, pale pennant
  place(merge([at(new CylinderGeometry(0.05, 0.07, 7, 6), 0, 3.5, 0)]), PALETTE.offWhite, flagpoles);
  place(at(new BoxGeometry(0.16, 0.16, 0.16), 0, 7.05, 0), 0xe0b84a, flagpoles);
  place(at(new BoxGeometry(2.2, 0.32, 0.04), 1.15, 6.6, 0), 0x6f9bd1, flagpoles);
  // trampoline: mat, padding ring, legs
  place(at(new CylinderGeometry(1.55, 1.55, 0.04, 20), 0, 0.88, 0), 0x2b2e33, trampolines);
  place(merge([at(new TorusGeometry(1.7, 0.12, 6, 24).rotateX(Math.PI / 2), 0, 0.9, 0)]), 0x3a8fb7, trampolines);
  place(merge([0, 1, 2, 3].map((k) => at(new CylinderGeometry(0.04, 0.04, 0.9, 5), Math.cos(k * Math.PI / 2) * 1.6, 0.45, Math.sin(k * Math.PI / 2) * 1.6))), 0x8a9099, trampolines);
  // wire with a hanging lamp in the middle (span scales the wire only)
  const wireY = (s: Spot) => ground(s.x, s.z) + 7.6;
  place(new BoxGeometry(0.035, 0.035, 1), 0x2f3338, wires, wireY, undefined);
  if (wires.length) {
    const m = group.children[group.children.length - 1] as InstancedMesh;
    wires.forEach((w, k) => { tmp.position.set(w.x, wireY(w), w.z); tmp.rotation.set(0, w.rotY, 0); tmp.scale.set(1, 1, w.span); tmp.updateMatrix(); m.setMatrixAt(k, tmp.matrix); });
  }
  place(merge([at(new CylinderGeometry(0.02, 0.02, 0.5, 4), 0, -0.25, 0), at(new CylinderGeometry(0.12, 0.38, 0.28, 10), 0, -0.6, 0)]), PALETTE.slateDark, wires, wireY);
  place(at(new CylinderGeometry(0.3, 0.3, 0.05, 10), 0, -0.76, 0), PALETTE.windowLit, wires, wireY);
  // bike rack: five hoops + two bikes
  // (local z runs along the pavement; hoops and bikes stand across it)
  place(merge([-1.2, -0.6, 0, 0.6, 1.2].map((z) => at(new TorusGeometry(0.38, 0.035, 4, 10, Math.PI), 0, 0.02, z))), 0x8a9099, racks);
  const bike = (z: number) => [at(new TorusGeometry(0.32, 0.04, 4, 12), -0.5, 0.34, z), at(new TorusGeometry(0.32, 0.04, 4, 12), 0.5, 0.34, z), at(new BoxGeometry(1.0, 0.05, 0.05), 0, 0.62, z)];
  place(merge([...bike(-0.9), ...bike(0.3)]), 0x2f3338, racks);
  return { group, dispose: () => disposables.forEach((d) => d.dispose()) };
}

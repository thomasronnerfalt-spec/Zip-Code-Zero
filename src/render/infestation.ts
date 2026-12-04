// The alien layer on top of the city (section 6c): organic growths creeping over the walls of the buildings around
// the beacon, glowing pods where the aliens nest, and a light pillar over the beacon you can see from anywhere.
// Purely decorative – nothing here touches the gameplay grid. Only the alien palette is used, so the invasion reads
// at a glance against the pastel city.
import {
  AdditiveBlending, Color, CylinderGeometry, DoubleSide, Group, IcosahedronGeometry, InstancedBufferAttribute, InstancedMesh, Mesh,
  MeshBasicMaterial, MeshToonMaterial, Object3D, SphereGeometry, type BufferGeometry,
} from "three";
import type { Building, Level, Vec2 } from "../mapgen/types";
import { hash2 } from "./buildings";
import type { BuildingFade } from "./fade";
import { PALETTE } from "./palette";

/** How far from the beacon buildings get growths, and how many at most. */
const GROWTH_RADIUS_M = 55;
const GROWTH_MAX_BUILDINGS = 7;

export interface Infestation {
  group: Group;
  /** Meshes that should bloom. */
  glow: Object3D[];
  update(t: number): void;
  /** The beacon is down: pods dim, the pillar goes out. */
  setDisabled(on: boolean): void;
  dispose(): void;
}

/** bi = building index (for the see-through fade), −1 for blobs on open ground. */
interface Blob { x: number; y: number; z: number; sx: number; sy: number; sz: number; ry: number; bi?: number }

const dist = (a: Vec2, b: Vec2) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const centroid = (b: Building): Vec2 => {
  let x = 0, z = 0;
  for (const p of b.polygon) { x += p[0]; z += p[1]; }
  return [x / b.polygon.length, z / b.polygon.length];
};
/** Signed area (positive = counter-clockwise in x/z). */
const signedArea = (r: Vec2[]) => {
  let a = 0;
  for (let i = 0; i < r.length; i++) { const p = r[i]!, q = r[(i + 1) % r.length]!; a += p[0] * q[1] - q[0] * p[1]; }
  return a / 2;
};

export function buildInfestation(level: Level, ground: (x: number, z: number) => number, fade?: BuildingFade): Infestation {
  const group = new Group();
  const [ox, oz] = level.spawns.objective;
  const rnd = (a: number, b: number, k: number) => hash2(a * 1.7 + k * 13.1, b * 0.9 - k * 7.3);

  // ---- growths: blobs at the foot of walls, crawling up them, and a crust on the roof edge ----
  const near = level.buildings
    .map((b, bi) => ({ b, bi, c: centroid(b) }))
    .map((o) => ({ ...o, d: dist(o.c, [ox, oz]) }))
    .filter((o) => o.d < GROWTH_RADIUS_M && o.b.polygon.length >= 3)
    .sort((a, b) => a.d - b.d)
    .slice(0, GROWTH_MAX_BUILDINGS);
  const flesh: Blob[] = [], nodes: Blob[] = [];
  for (const { b, bi } of near) {
    const ring = b.polygon.slice(0, b.polygon[0]![0] === b.polygon[b.polygon.length - 1]![0] && b.polygon[0]![1] === b.polygon[b.polygon.length - 1]![1] ? -1 : undefined);
    const sign = signedArea(ring) > 0 ? 1 : -1;
    let base = Infinity;
    for (const p of ring) base = Math.min(base, ground(p[0], p[1]));
    // the walls facing the beacon get the most
    const edges = ring.map((p, i) => {
      const q = ring[(i + 1) % ring.length]!;
      const len = dist(p, q);
      const mx = (p[0] + q[0]) / 2, mz = (p[1] + q[1]) / 2;
      // outward normal: for a CCW ring (x right, z down in the math sense) it is (dz, -dx) / len
      const nx = (sign * (q[1] - p[1])) / (len || 1), nz = (sign * -(q[0] - p[0])) / (len || 1);
      const facing = -(nx * (ox - mx) + nz * (oz - mz)) / (Math.hypot(ox - mx, oz - mz) || 1);
      return { p, q, len, nx, nz, facing };
    }).filter((e) => e.len > 2).sort((a, b) => a.facing - b.facing).slice(0, 3);
    for (const [ei, e] of edges.entries()) {
      const clusters = Math.max(1, Math.min(4, Math.round(e.len / 7)));
      for (let k = 0; k < clusters; k++) {
        const t = (k + 0.5) / clusters + (rnd(e.p[0], e.p[1], k + ei * 7) - 0.5) * 0.3 / clusters;
        const x = e.p[0] + (e.q[0] - e.p[0]) * t, z = e.p[1] + (e.q[1] - e.p[1]) * t;
        const ry = Math.atan2(e.nx, e.nz);
        const climb = Math.min(b.heightM * 0.75, 3 + rnd(x, z, 3) * 7);
        // foot mound on the ground, in front of the wall
        flesh.push({ x: x + e.nx * 0.5, y: ground(x, z), z: z + e.nz * 0.5, sx: 1.4 + rnd(x, z, 1), sy: 0.7, sz: 1.0, ry, bi });
        // a vine of flattened blobs up the wall, thinning out
        const steps = Math.max(2, Math.round(climb / 1.1));
        for (let s = 0; s < steps; s++) {
          const f = s / steps, w = 1.0 - f * 0.6, jitter = (rnd(x, z, 10 + s) - 0.5) * 1.2;
          flesh.push({ x: x + e.nx * 0.12 + Math.cos(ry) * jitter, y: base + 0.4 + f * climb, z: z + e.nz * 0.12 - Math.sin(ry) * jitter, sx: w, sy: 0.75 * w, sz: 0.28, ry, bi });
          if (s % 2 === 1) nodes.push({ x: x + e.nx * 0.32 + Math.cos(ry) * jitter, y: base + 0.5 + f * climb, z: z + e.nz * 0.32 - Math.sin(ry) * jitter, sx: 0.22, sy: 0.22, sz: 0.22, ry, bi });
        }
        // crust over the roof edge for the closest buildings
        if (ei === 0 && b.heightM < 16) flesh.push({ x: x - e.nx * 0.4, y: base + b.heightM, z: z - e.nz * 0.4, sx: 1.3, sy: 0.4, sz: 0.9, ry, bi });
      }
    }
  }

  // ---- pods: a ring around the beacon, and one nest per alien spawn (spawns closer than 12 m share one) ----
  const pods: Blob[] = [];
  const podAt = (x: number, z: number, k: number, scale = 1) => {
    const s = (0.8 + rnd(x, z, k) * 0.5) * scale;
    pods.push({ x, y: ground(x, z), z, sx: s * 0.7, sy: s * 1.25, sz: s * 0.7, ry: rnd(x, z, k + 1) * 6.28 });
  };
  for (let k = 0; k < 5; k++) {
    const a = (k / 5) * Math.PI * 2 + 0.4, r = 4.2 + rnd(ox, oz, k) * 1.2;
    podAt(ox + Math.cos(a) * r, oz + Math.sin(a) * r, k);
  }
  const nests: Vec2[] = [];
  for (const s of level.spawns.aliens) if (!nests.some((n) => dist(n, s) < 12) && dist(s, [ox, oz]) > 10) nests.push(s);
  for (const [ni, n] of nests.entries()) for (let k = 0; k < 2; k++) {
    const a = rnd(n[0], n[1], k + ni) * 6.28, r = 2.2 + k * 0.9;
    podAt(n[0] + Math.cos(a) * r, n[1] + Math.sin(a) * r, k + 20, 0.75);
  }

  // ---- meshes ----
  const owned: { dispose(): void }[] = [];
  const keep = <T extends { dispose(): void }>(x: T) => { owned.push(x); return x; };
  const tmp = new Object3D();
  const instanced = (geo: BufferGeometry, mat: MeshToonMaterial | MeshBasicMaterial, list: Blob[], colors?: number[]) => {
    if (fade && list.some((b) => b.bi !== undefined)) {
      // growths on a wall fade together with that building when it hides the squad
      geo.setAttribute("bIndex", new InstancedBufferAttribute(new Float32Array(Math.max(1, list.length)).map((_, i) => list[i]?.bi ?? 0), 1));
      fade.apply(mat);
    }
    const m = new InstancedMesh(keep(geo), keep(mat), Math.max(1, list.length));
    m.count = list.length;
    const c = new Color();
    list.forEach((b, i) => {
      tmp.position.set(b.x, b.y, b.z);
      tmp.rotation.set(0, b.ry, 0);
      tmp.scale.set(b.sx, b.sy, b.sz);
      tmp.updateMatrix();
      m.setMatrixAt(i, tmp.matrix);
      if (colors) m.setColorAt(i, c.setHex(colors[Math.floor(hash2(b.x, b.z) * colors.length)]!));
    });
    m.castShadow = m.receiveShadow = true;
    group.add(m);
    return m;
  };
  instanced(new IcosahedronGeometry(1, 1), new MeshToonMaterial({ color: 0xffffff }), flesh, [PALETTE.alienPurple, 0x6a3fc4, 0x9b5cf0, 0x7a2f9e]);
  const nodeMat = new MeshToonMaterial({ color: PALETTE.acid, emissive: PALETTE.acid, emissiveIntensity: 0.9 });
  const nodeMesh = instanced(new SphereGeometry(1, 10, 8), nodeMat, nodes);
  nodeMesh.castShadow = false;
  const podMat = new MeshToonMaterial({ color: 0xc8ff8a, emissive: PALETTE.acid, emissiveIntensity: 0.45, transparent: true, opacity: 0.92 });
  const podMesh = instanced(new SphereGeometry(1, 16, 12).translate(0, 0.85, 0), podMat, pods);
  instanced(new CylinderGeometry(0.55, 0.9, 0.35, 10).translate(0, 0.17, 0), new MeshToonMaterial({ color: 0x4b2f7a }), pods.map((p) => ({ ...p, sx: p.sx, sy: 1, sz: p.sx })));

  // ---- light pillar over the beacon (no depth write, additive: a soft column of light) ----
  const pillarMat = keep(new MeshBasicMaterial({ color: PALETTE.acid, transparent: true, opacity: 0.3, depthWrite: false, side: DoubleSide }));
  const pillar = new Mesh(keep(new CylinderGeometry(0.9, 1.6, 90, 20, 1, true).translate(0, 45, 0)), pillarMat);
  const core = new Mesh(keep(new CylinderGeometry(0.25, 0.4, 90, 10, 1, true).translate(0, 45, 0)), keep(new MeshBasicMaterial({ color: 0xeaffd0, transparent: true, opacity: 0.75, blending: AdditiveBlending, depthWrite: false })));
  pillar.position.set(ox, ground(ox, oz) + 3, oz);
  core.position.copy(pillar.position);
  pillar.renderOrder = core.renderOrder = 5;
  group.add(pillar, core);

  let disabled = false;
  return {
    group,
    glow: [nodeMesh, podMesh, pillar, core],
    update(t) {
      if (disabled) return;
      nodeMat.emissiveIntensity = 0.7 + 0.35 * Math.sin(t * 2.2);
      podMat.emissiveIntensity = 0.4 + 0.2 * Math.sin(t * 1.6 + 1);
      pillarMat.opacity = 0.26 + 0.08 * Math.sin(t * 3);
      pillar.rotation.y = t * 0.4;
    },
    setDisabled(on) {
      if (on === disabled) return;
      disabled = on;
      pillar.visible = core.visible = !on;
      nodeMat.emissiveIntensity = podMat.emissiveIntensity = on ? 0.05 : 0.8;
      nodeMat.color.setHex(on ? 0x6b7a5e : PALETTE.acid);
      podMat.color.setHex(on ? 0x8a9a80 : 0xc8ff8a);
    },
    dispose() { for (const o of owned) o.dispose(); },
  };
}

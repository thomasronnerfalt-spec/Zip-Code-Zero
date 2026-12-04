import {
  BoxGeometry, BufferAttribute, BufferGeometry, Color, CylinderGeometry, EdgesGeometry, ExtrudeGeometry,
  Float32BufferAttribute, Group, IcosahedronGeometry, InstancedMesh, LineBasicMaterial, LineSegments, Matrix4, Mesh,
  MeshToonMaterial, Object3D, PlaneGeometry, Quaternion, Shape, ShapeGeometry, Vector2, Vector3, Euler,
  type Material,
} from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { Grid } from "../mapgen/grid";
import { isCarRoad } from "../mapgen/classify";
import type { AreaKind, BuildingKind, Level, PropKind, Ring, Road, Vec2 } from "../mapgen/types";
import { buildBridges } from "./bridges";
import { BuildingFade } from "./fade";
import { makeBeacon, makeExtraction } from "./models";

export const COLORS = {
  ground: 0xd9dfb8,
  outside: 0xb9bfa0,
  area: { grass: 0xa9d77e, park: 0x93cc6a, forest: 0x6fae55, water: 0x5fb6e8, parking: 0xb4b7bd, plaza: 0xe6dcc8 } as Record<AreaKind, number>,
  road: 0x4f5664,
  footway: 0xd8d2c4,
  rail: 0x8a7563,
  track: 0xc8b48c,
  lane: 0xf4f1e6,
  building: {
    residential: [0xf6d7a7, 0xf3b8a5, 0xf7e3b5, 0xe9c4b0],
    commercial: [0xc9d6ea, 0xb8cde0, 0xd7d0ea],
    industrial: [0xc7c3b8, 0xb9c2b2, 0xd0c7b5],
    school: [0xf2a98c, 0xf0b98a],
    church: [0xe8e1c6, 0xdcd3b8],
    other: [0xe8dcc8, 0xd9d4c5, 0xe5cfc0],
  } as Record<BuildingKind, number[]>,
  roof: 0x8b8f99,
  tree: [0x5fae45, 0x6cbf4f, 0x4f9e3b, 0x7cc35a],
  trunk: 0x8a6142,
  car: [0xe85d5d, 0x4f8fe8, 0xf2c14e, 0xffffff, 0x3c3f47, 0x7bc47f, 0xe08cd0],
};

/** Deterministic 0..1 hash of a number pair (for per-object colour/scale variation). */
const hash2 = (a: number, b: number) => {
  let h = Math.imul(Math.round(a * 100) ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(Math.round(b * 100), 0xc2b2ae35);
  h ^= h >>> 15; h = Math.imul(h, 0x2c1b3c6d); h ^= h >>> 12;
  return (h >>> 0) / 4294967296;
};

const toShape = (outer: Ring, holes: Ring[] = []) => {
  // Shape lives in (x, y) with y = -z; rotateX(-90°) later maps it back to world (x, ·, z).
  const s = new Shape(outer.map(([x, z]) => new Vector2(x, -z)));
  for (const h of holes) s.holes.push(new Shape(h.map(([x, z]) => new Vector2(x, -z))));
  return s;
};

export interface LevelView {
  group: Group;
  fade: BuildingFade;
  /** The plain ground around the level (hidden during the dive so the real map shows there). */
  outside: Mesh;
  update(t: number, dt: number): void;
  /** Beacon progress / shutdown and the extraction pulse. */
  setMission(progress: number, working: boolean, disabled: boolean): void;
  dispose(): void;
  stats: { drawCalls: number; triangles: number };
}

export function buildLevelView(level: Level, grid: Grid): LevelView {
  const group = new Group();
  group.name = "level";
  const disposables: { dispose(): void }[] = [];
  const keep = <T extends { dispose(): void }>(x: T) => (disposables.push(x), x);
  const size = level.meta.sizeM;

  // ---- ground ----
  const outside = new Mesh(keep(new PlaneGeometry(size * 4, size * 4)), keep(new MeshToonMaterial({ color: COLORS.outside })));
  outside.rotation.x = -Math.PI / 2;
  outside.position.y = -0.05;
  outside.receiveShadow = true;
  const ground = new Mesh(keep(new PlaneGeometry(size, size)), keep(new MeshToonMaterial({ color: COLORS.ground })));
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  group.add(outside, ground);

  // ---- areas (merged per kind) ----
  const AREA_Y: Record<AreaKind, number> = { grass: 0.01, park: 0.02, forest: 0.03, plaza: 0.04, parking: 0.05, water: 0.06 };
  const byKind = new Map<AreaKind, BufferGeometry[]>();
  for (const a of level.areas) {
    const g = new ShapeGeometry(toShape(a.polygon, a.holes));
    g.rotateX(-Math.PI / 2);
    g.translate(0, AREA_Y[a.kind], 0);
    if (!byKind.has(a.kind)) byKind.set(a.kind, []);
    byKind.get(a.kind)!.push(g);
  }
  for (const [kind, geoms] of byKind) {
    const merged = keep(mergeGeometries(geoms.map(strip))!);
    geoms.forEach((g) => g.dispose());
    const m = new Mesh(merged, keep(new MeshToonMaterial({ color: COLORS.area[kind], polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -AREA_Y[kind] * 40 })));
    m.receiveShadow = true;
    group.add(m);
  }

  // ---- roads (ribbons + joint discs, merged per class) ----
  const roadClass = (r: Road) => (isCarRoad(r.kind) ? "car" : r.kind === "rail" ? "rail" : r.kind === "track" ? "track" : "foot");
  const ROAD_Y = { car: 0.08, rail: 0.085, track: 0.075, foot: 0.09 } as const;
  const ROAD_COLOR = { car: COLORS.road, rail: COLORS.rail, track: COLORS.track, foot: COLORS.footway } as const;
  const classes = new Map<keyof typeof ROAD_Y, number[]>();
  const lanes: number[] = [];
  for (const r of level.roads) {
    if (r.bridge) continue; // drawn raised by buildBridges
    const c = roadClass(r);
    if (!classes.has(c)) classes.set(c, []);
    ribbon(classes.get(c)!, r.line, r.widthM, ROAD_Y[c]);
    if (isCarRoad(r.kind) && r.widthM >= 6) dashes(lanes, r.line, ROAD_Y.car + 0.01);
  }
  for (const [c, verts] of classes) {
    const g = keep(flatGeometry(verts));
    const m = new Mesh(g, keep(new MeshToonMaterial({ color: ROAD_COLOR[c], polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -8 })));
    m.receiveShadow = true;
    group.add(m);
  }
  if (lanes.length) {
    const m = new Mesh(keep(flatGeometry(lanes)), keep(new MeshToonMaterial({ color: COLORS.lane, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -12 })));
    m.receiveShadow = true;
    group.add(m);
  }

  const bridges = buildBridges(level.roads, grid);
  if (bridges) { keep(bridges.geometry); keep(bridges.material as Material); group.add(bridges); }

  // ---- buildings (one merged mesh + one merged outline) ----
  const heights = level.buildings.map((b) => b.heightM);
  const fade = new BuildingFade(grid, heights);
  const bGeoms: BufferGeometry[] = [];
  const eGeoms: BufferGeometry[] = [];
  const wall = new Color(), roof = new Color();
  level.buildings.forEach((b, i) => {
    const g = new ExtrudeGeometry(toShape(b.polygon, b.holes), { depth: b.heightM, bevelEnabled: false, curveSegments: 1 });
    g.rotateX(-Math.PI / 2);
    const palette = COLORS.building[b.kind];
    const v = hash2(b.polygon[0]![0], b.polygon[0]![1]);
    wall.setHex(palette[Math.floor(v * palette.length)]!).offsetHSL((v - 0.5) * 0.03, 0, (hash2(v, i) - 0.5) * 0.06);
    roof.copy(wall).lerp(new Color(COLORS.roof), 0.45);
    const n = g.attributes.position!.count;
    const col = new Float32Array(n * 3);
    // ExtrudeGeometry groups: 0 = caps (roof/floor), 1 = sides
    for (const grp of g.groups) {
      const c = grp.materialIndex === 0 ? roof : wall;
      for (let k = grp.start; k < grp.start + grp.count; k++) { col[k * 3] = c.r; col[k * 3 + 1] = c.g; col[k * 3 + 2] = c.b; }
    }
    g.setAttribute("color", new BufferAttribute(col, 3));
    g.setAttribute("bIndex", new BufferAttribute(new Float32Array(n).fill(i), 1));
    g.clearGroups();
    bGeoms.push(g);
    const e = new EdgesGeometry(g, 35);
    e.setAttribute("bIndex", new BufferAttribute(new Float32Array(e.attributes.position!.count).fill(i), 1));
    eGeoms.push(e);
  });
  if (bGeoms.length) {
    const merged = keep(mergeGeometries(bGeoms)!);
    bGeoms.forEach((g) => g.dispose());
    const mat = keep(new MeshToonMaterial({ vertexColors: true }));
    fade.apply(mat);
    const mesh = new Mesh(merged, mat);
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.name = "buildings";
    group.add(mesh);

    const edges = keep(mergeGeometries(eGeoms)!);
    eGeoms.forEach((g) => g.dispose());
    const lmat = keep(new LineBasicMaterial({ color: 0x2a2f3a, transparent: true, opacity: 0.55 }));
    fade.apply(lmat);
    group.add(new LineSegments(edges, lmat));
  }

  // ---- trees (instanced) ----
  if (level.trees.length) {
    const trunkGeo = keep(new CylinderGeometry(0.16, 0.24, 1.8, 6));
    trunkGeo.translate(0, 0.9, 0);
    const crownGeo = keep(new IcosahedronGeometry(1.7, 0));
    const trunks = new InstancedMesh(trunkGeo, keep(new MeshToonMaterial({ color: COLORS.trunk })), level.trees.length);
    const crowns = new InstancedMesh(crownGeo, keep(new MeshToonMaterial({ color: 0xffffff })), level.trees.length);
    const m = new Matrix4(), q = new Quaternion(), s = new Vector3(), p = new Vector3(), c = new Color();
    level.trees.forEach(([x, z], i) => {
      const h = hash2(x, z), k = 0.75 + h * 0.6;
      s.set(k, k, k);
      p.set(x, 0, z);
      q.setFromEuler(new Euler(0, h * 6.28, 0));
      trunks.setMatrixAt(i, m.compose(p, q, s));
      p.set(x, 1.8 * k + 1.2 * k, z);
      s.set(k, k * (0.9 + hash2(z, x) * 0.4), k);
      crowns.setMatrixAt(i, m.compose(p, q, s));
      c.setHex(COLORS.tree[Math.floor(hash2(z, h) * COLORS.tree.length)]!);
      crowns.setColorAt(i, c);
    });
    trunks.castShadow = crowns.castShadow = true;
    crowns.receiveShadow = true;
    group.add(trunks, crowns);
  }

  // ---- props (instanced per part) ----
  const byProp = new Map<PropKind, { pos: Vec2; rotY: number }[]>();
  for (const pr of level.props) {
    if (!byProp.has(pr.kind)) byProp.set(pr.kind, []);
    byProp.get(pr.kind)!.push(pr);
  }
  type Part = { geo: BufferGeometry; color: number | number[]; offset: [number, number, number] };
  const PARTS: Record<PropKind, Part[]> = {
    car: [
      { geo: new BoxGeometry(4.2, 0.75, 1.8), color: COLORS.car, offset: [0, 0.62, 0] },
      { geo: new BoxGeometry(2.1, 0.6, 1.6), color: 0xbcd6ea, offset: [-0.25, 1.28, 0] },
      { geo: new BoxGeometry(3.2, 0.42, 1.95), color: 0x2b2f38, offset: [0, 0.25, 0] },
    ],
    dumpster: [{ geo: new BoxGeometry(2.0, 1.25, 1.3), color: 0x3f7d5a, offset: [0, 0.62, 0] }],
    crates: [
      { geo: new BoxGeometry(1.3, 1.1, 1.3), color: 0xc08a4f, offset: [0, 0.55, 0] },
      { geo: new BoxGeometry(0.9, 0.8, 0.9), color: 0xd59d5c, offset: [0.1, 1.5, -0.05] },
    ],
    busstop: [
      { geo: new BoxGeometry(3.3, 0.15, 1.5), color: 0x3a6fb0, offset: [0, 2.45, 0] },
      { geo: new BoxGeometry(3.2, 1.8, 0.08), color: 0xbfe0f2, offset: [0, 1.4, -0.65] },
      { geo: new BoxGeometry(0.1, 2.4, 0.1), color: 0x3a6fb0, offset: [1.55, 1.2, -0.65] },
      { geo: new BoxGeometry(0.1, 2.4, 0.1), color: 0x3a6fb0, offset: [-1.55, 1.2, -0.65] },
    ],
    fence: [{ geo: new BoxGeometry(2.5, 1.1, 0.12), color: [0xf0ece0, 0xb08a64], offset: [0, 0.55, 0] }],
  };
  const tmp = new Object3D(), local = new Vector3(), c = new Color();
  for (const [kind, list] of byProp) {
    for (const part of PARTS[kind]) {
      const mesh = new InstancedMesh(keep(part.geo), keep(new MeshToonMaterial({ color: 0xffffff })), list.length);
      list.forEach((pr, i) => {
        tmp.position.set(pr.pos[0], 0, pr.pos[1]);
        tmp.rotation.set(0, pr.rotY, 0);
        local.set(...part.offset).applyEuler(tmp.rotation);
        tmp.position.add(local);
        tmp.updateMatrix();
        mesh.setMatrixAt(i, tmp.matrix);
        const pal = Array.isArray(part.color) ? part.color : [part.color];
        c.setHex(pal[Math.floor(hash2(pr.pos[0], pr.pos[1]) * pal.length)]!);
        mesh.setColorAt(i, c);
      });
      mesh.castShadow = mesh.receiveShadow = true;
      group.add(mesh);
    }
  }

  // ---- mission markers (aliens are drawn by AlienView) ----
  const beacon = makeBeacon();
  beacon.group.position.set(level.spawns.objective[0], 0, level.spawns.objective[1]);
  const extraction = makeExtraction();
  extraction.group.position.set(level.spawns.extraction[0], 0, level.spawns.extraction[1]);
  group.add(beacon.group, extraction.group);

  let triangles = 0, drawCalls = 0;
  group.traverse((o) => {
    const m = o as Mesh;
    if (!m.isMesh && !(o as LineSegments).isLineSegments) return;
    drawCalls++;
    const g = m.geometry as BufferGeometry;
    const n = g.index ? g.index.count : g.attributes.position!.count;
    triangles += (n / 3) * ((o as InstancedMesh).isInstancedMesh ? (o as InstancedMesh).count : 1);
  });

  return {
    group, fade, outside,
    stats: { drawCalls, triangles: Math.round(triangles) },
    setMission(progress, working, disabled) {
      beacon.setState(progress, working, disabled);
      extraction.setActive(disabled);
    },
    update(t) {
      beacon.update(t);
      extraction.update(t);
    },
    dispose() {
      fade.dispose();
      for (const d of disposables) d.dispose();
      group.traverse((o) => {
        const m = o as Mesh;
        if (m.isMesh && !disposables.includes(m.geometry)) {
          m.geometry.dispose();
          (Array.isArray(m.material) ? m.material : [m.material]).forEach((x: Material) => x.dispose());
        }
      });
    },
  };
}

/** Keep only position/normal/uv so geometries from different generators can merge. */
function strip(g: BufferGeometry): BufferGeometry {
  for (const name of Object.keys(g.attributes)) if (!["position", "normal", "uv"].includes(name)) g.deleteAttribute(name);
  return g.index ? g.toNonIndexed() : g;
}

/** Flat, upward-facing triangles from a plain xyz array. */
function flatGeometry(verts: number[]): BufferGeometry {
  const g = new BufferGeometry();
  g.setAttribute("position", new Float32BufferAttribute(verts, 3));
  const normals = new Float32Array(verts.length);
  for (let i = 1; i < normals.length; i += 3) normals[i] = 1;
  g.setAttribute("normal", new BufferAttribute(normals, 3));
  return g;
}

/** Append triangles for a road ribbon: one quad per segment + a disc at every vertex to fill joints. */
function ribbon(out: number[], line: Vec2[], width: number, y: number) {
  const h = width / 2;
  for (let i = 0; i < line.length - 1; i++) {
    const [ax, az] = line[i]!, [bx, bz] = line[i + 1]!;
    const len = Math.hypot(bx - ax, bz - az);
    if (len === 0) continue;
    const nx = (-(bz - az) / len) * h, nz = ((bx - ax) / len) * h;
    // two triangles, counter-clockwise seen from above (+y)
    pushTri(out, [ax + nx, y, az + nz], [bx + nx, y, bz + nz], [bx - nx, y, bz - nz]);
    pushTri(out, [ax + nx, y, az + nz], [bx - nx, y, bz - nz], [ax - nx, y, az - nz]);
  }
  const SEG = 10;
  for (const [x, z] of line) {
    for (let k = 0; k < SEG; k++) {
      const a0 = (k / SEG) * Math.PI * 2, a1 = ((k + 1) / SEG) * Math.PI * 2;
      pushTri(out, [x, y, z], [x + Math.cos(a0) * h, y, z + Math.sin(a0) * h], [x + Math.cos(a1) * h, y, z + Math.sin(a1) * h]);
    }
  }
}

/** Centre-line dashes (3 m dash, 6 m period). */
function dashes(out: number[], line: Vec2[], y: number) {
  const w = 0.12;
  let carry = 0;
  for (let i = 0; i < line.length - 1; i++) {
    const [ax, az] = line[i]!, [bx, bz] = line[i + 1]!;
    const len = Math.hypot(bx - ax, bz - az);
    if (len === 0) continue;
    const ux = (bx - ax) / len, uz = (bz - az) / len;
    const nx = -uz * w, nz = ux * w;
    for (let d = carry; d < len; d += 6) {
      const e = Math.min(len, d + 3);
      const sx = ax + ux * d, sz = az + uz * d, ex = ax + ux * e, ez = az + uz * e;
      pushTri(out, [sx + nx, y, sz + nz], [ex + nx, y, ez + nz], [ex - nx, y, ez - nz]);
      pushTri(out, [sx + nx, y, sz + nz], [ex - nx, y, ez - nz], [sx - nx, y, sz - nz]);
      carry = d + 6 - len;
    }
  }
}

/** Push a triangle, flipping it if needed so it faces up (+y) – avoids back-face culling surprises. */
function pushTri(out: number[], a: number[], b: number[], c: number[]) {
  const cross = (b[2]! - a[2]!) * (c[0]! - a[0]!) - (b[0]! - a[0]!) * (c[2]! - a[2]!);
  if (cross >= 0) out.push(...a, ...b, ...c);
  else out.push(...a, ...c, ...b);
}


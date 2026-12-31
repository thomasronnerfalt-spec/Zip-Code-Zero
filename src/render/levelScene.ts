import {
  BoxGeometry, BufferAttribute, BufferGeometry, Color, ConeGeometry, CylinderGeometry, Euler, Float32BufferAttribute,
  Group, IcosahedronGeometry, InstancedMesh, LinearMipmapLinearFilter, Matrix4, Mesh,
  MeshToonMaterial, Object3D, OrthographicCamera, PlaneGeometry, Quaternion, Scene, Shape, ShapeGeometry, Vector2,
  Vector3, WebGLRenderTarget, type LineSegments, type Material, type WebGLRenderer,
} from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { isCarRoad } from "../mapgen/classify";
import { terrainHeight } from "../mapgen/elevation";
import type { Grid } from "../mapgen/grid";
import type { AreaKind, Level, PropKind, Ring, Road, Vec2 } from "../mapgen/types";
import { buildBridges } from "./bridges";
import { buildBuildings, hash2 } from "./buildings";
import { regionOf, type Region } from "../mapgen/region";
import { buildStyleDecor } from "./styleDecor";
import { buildGreenery, groundTint, lawnTint } from "./greenery";
import { makeBarrier } from "./barrier";
import { BuildingFade } from "./fade";
import { buildInfestation } from "./infestation";
import { makeBeacon, makeExtraction } from "./models";
import { PALETTE } from "./palette";
import { buildWater, holeMaterial, NOISE_GLSL, patternMaterial, waterUniforms, type Pattern } from "./groundPaint";
import { buildEdgeFill, buildGulls, buildLightPools } from "./ambience";
import { lampMaterial, moodUniforms } from "./mood";
import { STYLE_PACKS } from "./styles";
import { FACADES } from "./palette";

export const COLORS = {
  ground: 0xd8dcb8,
  outside: 0xbfc3a6,
  skirt: 0xb59a76,
  area: { grass: 0xb5d38c, park: 0xa3cb84, forest: 0x86b674, water: PALETTE.water, parking: 0xc3c4c6, plaza: 0xe8dfcc, garden: 0x9fc77e, driveway: 0xc8c0ae } as Record<AreaKind, number>,
  shore: 0xe9dcb8,
  road: PALETTE.asphalt,
  sidewalk: PALETTE.pavement,
  curb: PALETTE.curb,
  footway: 0xe2d8c2,
  rail: 0x8f7c6a,
  track: PALETTE.gravel,
  lane: 0xf2eee2,
  tree: [0x86b86a, 0x93c477, 0x77a961, 0xa2c97f, 0x6f9f5c],
  trunk: 0x8a6a4e,
  car: [0xe07a6a, 0x6e9fd6, 0xf0c96a, 0xf6f3ea, 0x515866, 0x8cc49a, 0xd99ccc],
};

export interface LevelView {
  group: Group;
  fade: BuildingFade;
  /** The plain ground around the level (hidden during the dive so the real map shows there). */
  outside: Mesh;
  /** Objects that should bloom (alien glow). */
  glow: Object3D[];
  /** Ground height at a point (0 on flat levels). */
  ground(x: number, z: number): number;
  update(t: number, dt: number): void;
  /** Beacon progress / shutdown and the extraction pulse. */
  setMission(progress: number, working: boolean, disabled: boolean): void;
  /** The beacon model is only used by "Disable the Beacon" (other missions bring their own objects). */
  showBeacon(on: boolean): void;
  dispose(): void;
  stats: { drawCalls: number; triangles: number };
  /** Regional style pack id per building (null = default look). */
  stylePacks: (string | null)[];
}

const toShape = (outer: Ring, holes: Ring[] = []) => {
  // Shape lives in (x, y) with y = -z; rotateX(-90°) later maps it back to world (x, ·, z).
  const s = new Shape(outer.map(([x, z]) => new Vector2(x, -z)));
  for (const h of holes) s.holes.push(new Shape(h.map(([x, z]) => new Vector2(x, -z))));
  return s;
};

export function buildLevelView(level: Level, grid: Grid, renderer?: WebGLRenderer): LevelView {
  const group = new Group();
  group.name = "level";
  const disposables: { dispose(): void }[] = [];
  const keep = <T extends { dispose(): void }>(x: T) => (disposables.push(x), x);
  const size = level.meta.sizeM, half = size / 2;
  const ground = (x: number, z: number) => terrainHeight(level.terrain, size, x, z);

  // ---- ground: one draped mesh, painted with a top-down render of areas + streets ----
  const seg = level.terrain ? Math.round(size / 3) : 1;
  const groundGeo = keep(new PlaneGeometry(size, size, seg, seg));
  groundGeo.rotateX(-Math.PI / 2);
  if (level.terrain) {
    const p = groundGeo.attributes.position!;
    for (let i = 0; i < p.count; i++) p.setY(i, ground(p.getX(i), p.getZ(i)));
    groundGeo.computeVertexNormals();
  }
  const mapTex = renderer ? paintGround(renderer, level, keep) : null;
  const groundMat = keep(new MeshToonMaterial({ color: mapTex ? 0xffffff : groundTint(COLORS.ground, level.enrichment?.green), ...(mapTex ? { map: mapTex } : {}) }));
  // AA pass: cloud shadows drifting over the ground (strength from the mood)
  groundMat.onBeforeCompile = (sh) => {
    sh.uniforms.uCloud = moodUniforms.uCloud;
    sh.uniforms.uTime = moodUniforms.uTime;
    sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nvarying vec2 vGP;").replace("#include <begin_vertex>", "#include <begin_vertex>\nvGP = position.xz;");
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying vec2 vGP;\nuniform float uCloud;\nuniform float uTime;\n" + NOISE_GLSL)
      .replace("#include <map_fragment>", "#include <map_fragment>\ndiffuseColor.rgb *= 1.0 - uCloud * smoothstep(0.42, 0.68, fbm(vGP * 0.006 + vec2(uTime * 0.012, uTime * 0.005)));");
  };
  groundMat.customProgramCacheKey = () => "aa-ground";
  const groundMesh = new Mesh(groundGeo, groundMat);
  groundMesh.receiveShadow = true;
  groundMesh.name = "ground";
  group.add(groundMesh);
  if (!mapTex) addFlatOverlays(group, level, keep); // fallback (no renderer): areas + roads as flat meshes
  else {
    // AA pass: the painted ground has holes where water is; the water surface sits below the bank, with quay walls
    groundMat.alphaTest = 0.5;
    const quays = (level.profile?.buildingShare ?? 0) >= 0.15;
    const water = buildWater(level.areas, ground, half, quays, 0x5f9fb8);
    if (water) { disposables.push(water); for (const m of water.meshes) group.add(m); }
  }

  // ---- outside: a frame around the level, plus earth "skirts" when the level has height (diorama edge) ----
  let edgeMin = 0;
  for (let k = 0; k <= 40; k++) {
    const t = -half + (size * k) / 40;
    edgeMin = Math.min(edgeMin, ground(t, -half), ground(t, half), ground(-half, t), ground(half, t));
  }
  const outsideY = level.terrain ? edgeMin - 0.6 : -0.05;
  const frame = new Shape([new Vector2(-size * 2, -size * 2), new Vector2(size * 2, -size * 2), new Vector2(size * 2, size * 2), new Vector2(-size * 2, size * 2)]);
  frame.holes.push(new Shape([new Vector2(-half, -half), new Vector2(-half, half), new Vector2(half, half), new Vector2(half, -half)]));
  const outsideGeo = keep(new ShapeGeometry(frame));
  outsideGeo.rotateX(-Math.PI / 2);
  const outside = new Mesh(outsideGeo, keep(new MeshToonMaterial({ color: COLORS.outside })));
  outside.position.y = outsideY;
  outside.receiveShadow = true;
  if (level.terrain) {
    const verts: number[] = [];
    const N = Math.round(size / 3);
    const edgesDef: [number, number, number, number][] = [[-half, -half, 1, 0], [half, -half, 0, 1], [half, half, -1, 0], [-half, half, 0, -1]];
    for (const [x0, z0, dx, dz] of edgesDef) {
      for (let k = 0; k < N; k++) {
        const ax = x0 + (dx * size * k) / N, az = z0 + (dz * size * k) / N, bx = ax + (dx * size) / N, bz = az + (dz * size) / N;
        const ha = ground(ax, az), hb = ground(bx, bz);
        verts.push(ax, ha, az, bx, outsideY, bz, bx, hb, bz, ax, ha, az, ax, outsideY, az, bx, outsideY, bz);
      }
    }
    const sg = keep(new BufferGeometry());
    sg.setAttribute("position", new Float32BufferAttribute(verts, 3));
    sg.computeVertexNormals();
    const skirt = new Mesh(sg, keep(new MeshToonMaterial({ color: COLORS.skirt, side: 2 })));
    skirt.receiveShadow = true;
    group.add(skirt);
  }
  group.add(outside);
  // AA pass: the city goes on past the barrier (low detail, into the fog); hides with "outside" during the dive
  {
    const reg = level.meta.region ?? regionOf(level.meta.lat, level.meta.lon);
    const kind = level.profile?.kind;
    const urban = kind === "dense" || kind === "mixed";
    const pk = STYLE_PACKS.find((p) => reg && p.regions.includes(reg) && p.context === (urban ? "city" : "villa"));
    const fac = pk ? pk.facades.map((c) => new Color(c).getHex()) : FACADES.residential;
    const rf = pk ? (urban ? pk.roofsFlat : pk.roofsPitched).map((c) => new Color(c).getHex()) : [PALETTE.roofDark, PALETTE.terracotta];
    const fill = buildEdgeFill(size, kind, fac, rf, 0);
    disposables.push(fill);
    outside.add(fill.group);
  }

  // ---- bridges (raised decks) ----
  const bridges = buildBridges(level.roads, grid, ground);
  if (bridges) { keep(bridges.geometry); keep(bridges.material as Material); group.add(bridges); }

  // ---- buildings ----
  const fade = new BuildingFade(grid, level.buildings.map(() => 0));
  const region = level.meta.region ?? regionOf(level.meta.lat, level.meta.lon); // older cached levels lack meta.region
  const fronts = new Map<number, [number, number]>((level.plots ?? []).filter((p) => p.front).map((p) => [p.building, p.front as [number, number]]));
  const bv = buildBuildings(level.buildings, fade, ground, region, fronts, level.enrichment?.buildings);
  fade.setHeights(bv.tops);
  disposables.push(bv);
  for (const m of bv.meshes) group.add(m);
  // M11: alien energy barrier around the level
  const barrier = makeBarrier(level.meta.sizeM);
  disposables.push(barrier);
  group.add(barrier.mesh);
  // regional street details (render only)
  const decor = buildStyleDecor(level, grid, ground, bv.packs);
  disposables.push(decor);
  group.add(decor.group);
  // realism enrichment: measured greenery (render only)
  const greenery = buildGreenery(grid, ground, level.enrichment?.green);
  disposables.push(greenery);
  group.add(greenery.group);

  // ---- trees: three crown shapes ----
  if (level.trees.length) {
    const trunkGeo = keep(new CylinderGeometry(0.14, 0.22, 1.8, 6));
    trunkGeo.translate(0, 0.9, 0);
    const shapes = [keep(new IcosahedronGeometry(1.6, 0)), keep(new ConeGeometry(1.5, 3.6, 7)), keep(new IcosahedronGeometry(1.2, 1))];
    const byShape: number[][] = [[], [], []];
    level.trees.forEach(([x, z], i) => byShape[Math.floor(hash2(z * 3, x) * 3)]!.push(i));
    const trunks = new InstancedMesh(trunkGeo, keep(new MeshToonMaterial({ color: COLORS.trunk })), level.trees.length);
    const m = new Matrix4(), q = new Quaternion(), s = new Vector3(), p = new Vector3(), c = new Color();
    level.trees.forEach(([x, z], i) => {
      const h = hash2(x, z), k = 0.75 + h * 0.55;
      q.setFromEuler(new Euler(0, h * 6.28, 0));
      trunks.setMatrixAt(i, m.compose(p.set(x, ground(x, z) - 0.1, z), q, s.set(k, k, k)));
    });
    trunks.castShadow = true;
    group.add(trunks);
    byShape.forEach((ids, shape) => {
      if (!ids.length) return;
      const crowns = new InstancedMesh(shapes[shape]!, keep(new MeshToonMaterial({ color: 0xffffff })), ids.length);
      ids.forEach((i, j) => {
        const [x, z] = level.trees[i]!;
        const h = hash2(x, z), k = 0.75 + h * 0.55;
        q.setFromEuler(new Euler(0, h * 6.28, 0));
        const y = ground(x, z) + (shape === 1 ? 3.2 : shape === 2 ? 2.8 : 3.0) * k;
        s.set(k, k * (shape === 1 ? 1 : 0.9 + hash2(z, x) * 0.35), k);
        crowns.setMatrixAt(j, m.compose(p.set(x, y, z), q, s));
        c.setHex(COLORS.tree[Math.floor(hash2(z, h) * COLORS.tree.length)]!);
        crowns.setColorAt(j, c);
      });
      crowns.castShadow = crowns.receiveShadow = true;
      group.add(crowns);
    });
  }

  // ---- street lamps along car roads (decoration only) ----
  const lamps: Matrix4[] = [];
  for (const r of level.roads) {
    if (!isCarRoad(r.kind) || r.bridge || r.widthM < 5) continue;
    let side = 1, carry = 8 + hash2(r.line[0]![0], r.line[0]![1]) * 10;
    for (let i = 0; i < r.line.length - 1; i++) {
      const [ax, az] = r.line[i]!, [bx, bz] = r.line[i + 1]!, len = Math.hypot(bx - ax, bz - az);
      if (len < 0.1) continue;
      const ux = (bx - ax) / len, uz = (bz - az) / len;
      let d = carry;
      for (; d < len; d += 26) {
        const off = r.widthM / 2 + 1.3;
        const x = ax + ux * d - uz * off * side, z = az + uz * d + ux * off * side;
        const ix = grid.cellX(x), iz = grid.cellZ(z);
        const ok = grid.inBounds(ix, iz) && grid.buildingId[grid.idx(ix, iz)] === -1 && !(grid.flags[grid.idx(ix, iz)]! & 1);
        if (ok) lamps.push(new Matrix4().compose(new Vector3(x, ground(x, z), z), new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), Math.atan2(-uz * side, ux * side) + Math.PI / 2), new Vector3(1, 1, 1)));
        side = -side;
      }
      carry = d - len;
    }
  }
  const lampSpots: { x: number; y: number; z: number }[] = [...decor.lampSpots];
  if (lamps.length) {
    const bulbGeo = keep(new BoxGeometry(0.36, 0.06, 0.22));
    bulbGeo.translate(0.8, 4.34, 0);
    const bulbs = new InstancedMesh(bulbGeo, keep(lampMaterial(0xfff1c8)), lamps.length);
    const v = new Vector3();
    lamps.forEach((x, k) => { bulbs.setMatrixAt(k, x); v.set(0.8, 0, 0).applyMatrix4(x); lampSpots.push({ x: v.x, y: v.y, z: v.z }); });
    group.add(bulbs);
    const pole = new CylinderGeometry(0.07, 0.1, 4.6, 6);
    pole.translate(0, 2.3, 0);
    const arm = new BoxGeometry(0.9, 0.12, 0.12);
    arm.translate(0.4, 4.55, 0);
    const head = new BoxGeometry(0.5, 0.18, 0.32);
    head.translate(0.8, 4.45, 0);
    const lampGeo = keep(mergeGeometries([pole.toNonIndexed(), arm.toNonIndexed(), head.toNonIndexed()])!);
    [pole, arm, head].forEach((g) => g.dispose());
    const mesh = new InstancedMesh(lampGeo, keep(new MeshToonMaterial({ color: PALETTE.slateDark })), lamps.length);
    lamps.forEach((x, k) => mesh.setMatrixAt(k, x));
    mesh.castShadow = true;
    group.add(mesh);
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
      { geo: new BoxGeometry(2.1, 0.6, 1.6), color: 0xcfe2ee, offset: [-0.25, 1.28, 0] },
      { geo: new BoxGeometry(3.2, 0.42, 1.95), color: 0x3a3f4a, offset: [0, 0.25, 0] },
    ],
    dumpster: [{ geo: new BoxGeometry(2.0, 1.25, 1.3), color: PALETTE.sageDark, offset: [0, 0.62, 0] }],
    crates: [
      { geo: new BoxGeometry(1.3, 1.1, 1.3), color: 0xc9985f, offset: [0, 0.55, 0] },
      { geo: new BoxGeometry(0.9, 0.8, 0.9), color: 0xdcae72, offset: [0.1, 1.5, -0.05] },
    ],
    busstop: [
      { geo: new BoxGeometry(3.3, 0.15, 1.5), color: PALETTE.slate, offset: [0, 2.45, 0] },
      { geo: new BoxGeometry(3.2, 1.8, 0.08), color: 0xd3e6f0, offset: [0, 1.4, -0.65] },
      { geo: new BoxGeometry(0.1, 2.4, 0.1), color: PALETTE.slate, offset: [1.55, 1.2, -0.65] },
      { geo: new BoxGeometry(0.1, 2.4, 0.1), color: PALETTE.slate, offset: [-1.55, 1.2, -0.65] },
    ],
    fence: [{ geo: new BoxGeometry(2.5, region === "na" ? 1.7 : 1.1, 0.12), color: FENCE_COLORS[region ?? "default"], offset: [0, region === "na" ? 0.85 : 0.55, 0] }],
    wall: [
      { geo: new BoxGeometry(2.5, 1.0, 0.3), color: WALL_COLORS[region ?? "default"], offset: [0, 0.5, 0] },
      { geo: new BoxGeometry(2.56, 0.09, 0.38), color: region === "uk" ? 0x8a8780 : 0xe9e4d8, offset: [0, 1.04, 0] },
    ],
    hedge: [
      { geo: new BoxGeometry(2.55, 1.0, 0.8), color: [0x6f9f5c, 0x77a961, 0x6a9757], offset: [0, 0.5, 0] },
      { geo: new BoxGeometry(2.35, 0.3, 0.62), color: [0x86b86a, 0x7fae63], offset: [0, 1.12, 0] },
    ],
  };
  const tmp = new Object3D(), local = new Vector3(), c = new Color();
  for (const [kind, list] of byProp) {
    for (const part of PARTS[kind]) {
      const mesh = new InstancedMesh(keep(part.geo), keep(new MeshToonMaterial({ color: 0xffffff })), list.length);
      list.forEach((pr, i) => {
        tmp.position.set(pr.pos[0], ground(pr.pos[0], pr.pos[1]), pr.pos[1]);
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

  // ---- ambience: light pools under lamps (dark moods), gulls ----
  const pools = buildLightPools(lampSpots);
  if (pools) { disposables.push(pools); group.add(pools.mesh); }
  const gulls = buildGulls(size);
  disposables.push(gulls);
  group.add(gulls.mesh);

  // ---- mission markers (aliens are drawn by AlienView) ----
  const beacon = makeBeacon();
  const [ox, oz] = level.spawns.objective, [ex, ez] = level.spawns.extraction;
  beacon.group.position.set(ox, ground(ox, oz), oz);
  const extraction = makeExtraction();
  extraction.group.position.set(ex, ground(ex, ez), ez);
  group.add(beacon.group, extraction.group);
  const infest = buildInfestation(level, ground, fade);
  group.add(infest.group);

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
    stylePacks: bv.packs.map((p) => p?.id ?? null),
    group, fade, outside, ground, glow: [beacon.group, ...infest.glow],
    stats: { drawCalls, triangles: Math.round(triangles) },
    setMission(progress, working, disabled) {
      beacon.setState(progress, working, disabled);
      extraction.setActive(disabled);
      infest.setDisabled(disabled);
    },
    showBeacon(on) { beacon.group.visible = on; },
    update(t) {
      waterUniforms.uTime.value = t;
      moodUniforms.uTime.value = t;
      gulls.update(t);
      barrier.update(t);
      beacon.update(t);
      extraction.update(t);
      infest.update(t);
    },
    dispose() {
      fade.dispose();
      infest.dispose();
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

// ------------------------------------------------------------ ground painting

const roadClass = (r: Road) => (isCarRoad(r.kind) ? "car" : r.kind === "rail" ? "rail" : r.kind === "track" ? "track" : "foot");

/** Flat meshes for areas, sidewalks, curbs, roads, lanes – used for the ground texture (or directly as a fallback). */
// Garden boundaries per region: picket/panel fences and low garden walls in the local materials.
const FENCE_COLORS: Record<Region | "default", number[]> = {
  nordic: [PALETTE.offWhite, 0xb59474, PALETTE.sageDark], na: [0xb58a62, 0xa47a55, 0xc49a70, PALETTE.offWhite],
  uk: [0x8a6a4c, 0x7d5f44, 0x6f7a5a], med: [0x3d4248, 0x5a5f55, PALETTE.offWhite], eu: [PALETTE.offWhite, 0xb59474, PALETTE.sageDark],
  dk: [PALETTE.offWhite, 0xb59474, 0x6f6a62], nl: [0x7d5f44, 0x6e6a5f, 0x8a6a4c], de: [0xb59474, 0xa47a55, PALETTE.offWhite], default: [PALETTE.offWhite, 0xb59474, PALETTE.sageDark],
};
const WALL_COLORS: Record<Region | "default", number[]> = {
  nordic: [0xb9b4aa, 0xa9a49b], na: [0xc9c2b4, 0xb8a58c], uk: [0x9c4f3c, 0xa85a44, 0x8f4a3a, 0xb06450],
  med: [0xf3eee4, 0xefe4c8, 0xe8d3ab, 0xf0dccb], eu: [0xb9b4aa, 0xa9a49b, 0xc8beab],
  dk: [0xa4523d, 0xd9b77a], nl: [0x8a4a36, 0x7a3f2e], de: [0xd8d2c6, 0xb9b4aa], default: [0xb9b4aa, 0xa9a49b, 0xc8beab],
};

type Layer = { geo: BufferGeometry; color: number; y: number; pattern?: Pattern; water?: boolean };
const AREA_PATTERN: Record<AreaKind, Pattern> = { grass: "grass", park: "grass", garden: "grass", forest: "forest", water: "none", parking: "asphalt", plaza: "cobble", driveway: "gravel" };

function groundLayers(level: Level): Layer[] {
  const out: Layer[] = [];
  const AREA_Y: Record<AreaKind, number> = { grass: 0.01, park: 0.02, forest: 0.03, garden: 0.035, plaza: 0.04, driveway: 0.045, parking: 0.05, water: 0.07 };
  const byKind = new Map<AreaKind, BufferGeometry[]>();
  const shore: number[] = [];
  for (const a of level.areas) {
    const g = new ShapeGeometry(toShape(a.polygon, a.holes));
    g.rotateX(-Math.PI / 2);
    // soft shoreline: a sandy rim drawn just under the water (only along real lakes/sea, not river quads)
    if (a.kind === "water" && !/_\d+_\d+$|_\d+$/.test(a.id)) ribbon(shore, [...a.polygon, a.polygon[0]!], 2.4, 0);
    if (!byKind.has(a.kind)) byKind.set(a.kind, []);
    byKind.get(a.kind)!.push(g);
  }
  for (const [kind, geoms] of byKind) {
    const lawn = kind === "grass" || kind === "garden" || kind === "park";
    out.push({ geo: mergeGeometries(geoms.map(strip))!, color: lawn ? lawnTint(COLORS.area[kind], level.enrichment?.green) : COLORS.area[kind], y: AREA_Y[kind], pattern: AREA_PATTERN[kind], water: kind === "water" });
    geoms.forEach((g) => g.dispose());
  }
  if (shore.length) out.push({ geo: flatGeometry(shore), color: COLORS.shore, y: 0.065 });

  const sidewalk: number[] = [], curb: number[] = [], lanes: number[] = [], shoulder: number[] = [], verge: number[] = [], klinker: number[] = [];
  // Villa streets by region: no centre line anywhere; nordic = gravel shoulder, no pavement; North America = grass
  // verge between curb and sidewalk; Mediterranean = narrow pavements; UK = ordinary pavements.
  const region = level.meta.region ?? regionOf(level.meta.lat, level.meta.lon);
  const villaStreet = (r: Road) => !!region && (r.kind === "residential" || r.kind === "service") && level.profile?.kind !== "dense"
    && nearPlots(r);
  const plotPts = (level.plots ?? []).map((p) => p.polygon[0]!);
  function nearPlots(r: Road) {
    let n = 0;
    for (const q of r.line) for (const p of plotPts) if (Math.hypot(p[0] - q[0], p[1] - q[1]) < 30) { n++; break; }
    return n >= Math.max(1, r.line.length * 0.4);
  }
  const classes = { car: [] as number[], rail: [] as number[], track: [] as number[], foot: [] as number[] };
  const cobbles: number[] = [];
  for (const r of level.roads) {
    if (r.bridge) continue; // drawn raised by buildBridges
    const c = roadClass(r);
    const calm = c === "car" && villaStreet(r);
    // Dutch residential streets: red brick pavers; pedestrian streets (old towns): cobbles
    ribbon(calm && region === "nl" ? klinker : r.kind === "pedestrian" ? cobbles : classes[c], r.line, r.widthM, 0);
    if (calm && region === "nordic") ribbon(shoulder, r.line, r.widthM + 1.4, 0);
    else if (c === "car" && r.kind !== "motorway") {
      ribbon(sidewalk, r.line, r.widthM + (calm && region === "na" ? 6.2 : calm && region === "med" ? 2.6 : 4.2), 0);
      if (calm && region === "na") ribbon(verge, r.line, r.widthM + 3.0, 0);
      ribbon(curb, r.line, r.widthM + 0.5, 0);
    }
    if (isCarRoad(r.kind) && r.widthM >= 6 && !calm) dashes(lanes, r.line, 0);
  }
  const add = (verts: number[], color: number, y: number, pattern: Pattern = "none") => { if (verts.length) out.push({ geo: flatGeometry(verts), color, y, pattern }); };
  add(sidewalk, COLORS.sidewalk, 0.08, "paving");
  add(shoulder, PALETTE.gravel, 0.082, "gravel");
  add(verge, COLORS.area.garden, 0.083, "grass");
  add(classes.track, COLORS.track, 0.085, "gravel");
  add(classes.foot, COLORS.footway, 0.09, "paving");
  add(cobbles, 0xcbbfa8, 0.092, "cobble");
  add(curb, COLORS.curb, 0.095);
  add(classes.car, COLORS.road, 0.1, "asphalt");
  add(klinker, 0x9b6f5e, 0.1);
  add(classes.rail, COLORS.rail, 0.105);
  add(lanes, region === "na" ? 0xe8c14a : COLORS.lane, 0.11); // North America: yellow centre lines
  return out;
}

/** Render the ground layers top-down into a texture (sharp lines, no z-fighting, drapes over terrain). */
function paintGround(renderer: WebGLRenderer, level: Level, keep: <T extends { dispose(): void }>(x: T) => T) {
  const size = level.meta.sizeM, half = size / 2;
  const max = renderer.capabilities.maxTextureSize;
  const mobile = typeof navigator !== "undefined" && /Mobi|Android/i.test(navigator.userAgent);
  const px = Math.min(max, mobile ? 2048 : 4096);
  const rt = keep(new WebGLRenderTarget(px, px, { generateMipmaps: true, minFilter: LinearMipmapLinearFilter, samples: 4 }));
  rt.texture.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  const scene = new Scene();
  scene.background = new Color(groundTint(COLORS.ground, level.enrichment?.green));
  const mats: Material[] = [];
  // open ground under everything: worn yards with grass patches (more grass where the level is greener)
  const green = level.enrichment?.green ?? 0.3;
  const base = new PlaneGeometry(size, size);
  base.rotateX(-Math.PI / 2);
  const baseMat = patternMaterial(groundTint(COLORS.ground, level.enrichment?.green), "yard", lawnTint(0xb9cf8e, level.enrichment?.green), green);
  mats.push(baseMat);
  scene.add(new Mesh(base, baseMat));
  for (const l of groundLayers(level)) {
    const mat = l.water ? holeMaterial() : patternMaterial(l.color, l.pattern ?? "none");
    mats.push(mat);
    const m = new Mesh(l.geo, mat);
    m.position.y = l.y;
    scene.add(m);
  }
  const cam = new OrthographicCamera(-half, half, half, -half, 0.1, 100);
  cam.position.set(0, 50, 0);
  cam.up.set(0, 0, -1);
  cam.lookAt(0, 0, 0);
  const prevTarget = renderer.getRenderTarget();
  renderer.setRenderTarget(rt);
  renderer.clear();
  renderer.render(scene, cam);
  renderer.setRenderTarget(prevTarget);
  scene.traverse((o) => { if ((o as Mesh).isMesh) (o as Mesh).geometry.dispose(); });
  mats.forEach((m) => m.dispose());
  return rt.texture;
}

/** Fallback without a renderer: the same layers as flat meshes just above the ground. */
function addFlatOverlays(group: Group, level: Level, keep: <T extends { dispose(): void }>(x: T) => T) {
  for (const l of groundLayers(level)) {
    const m = new Mesh(keep(l.geo), keep(new MeshToonMaterial({ color: l.color, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -l.y * 100 })));
    m.position.y = l.y;
    m.receiveShadow = true;
    group.add(m);
  }
}

/** Keep only position/normal so geometries from different generators can merge. */
function strip(g: BufferGeometry): BufferGeometry {
  for (const name of Object.keys(g.attributes)) if (!["position", "normal"].includes(name)) g.deleteAttribute(name);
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

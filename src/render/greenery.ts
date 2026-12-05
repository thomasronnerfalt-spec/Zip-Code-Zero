// Greenery from the realism enrichment (share of open ground that is vegetation in aerial photos, per ~400 m tile).
// Render only: a ground tint (dusty paved city ↔ lush suburb) and low grass tufts / flowers that are clearly not
// cover, on free cells only. Trees stay as generated (they are gameplay cover).
import { Color, ConeGeometry, Group, IcosahedronGeometry, InstancedMesh, Matrix4, MeshToonMaterial, Quaternion, Vector3 } from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { Grid } from "../mapgen/grid";
import { hash2 } from "./buildings";

const DRY = new Color(0xdcd8c6), LUSH = new Color(0xbfd897);
const LAWN_DRY = new Color(0xc4c98f), LAWN_LUSH = new Color(0x84bb5f);

/** Base ground colour shifted by the measured green share (undefined → unchanged). */
export function groundTint(base: number, green?: number): number {
  if (green === undefined) return base;
  const c = new Color(base);
  if (green < 0.3) c.lerp(DRY, ((0.3 - green) / 0.3) * 0.6);
  else c.lerp(LUSH, Math.min(1, (green - 0.3) / 0.4) * 0.65);
  return c.getHex();
}

/** Lawns (grass/garden/park areas): browner in grey city centres, deeper green in leafy suburbs. */
export function lawnTint(base: number, green?: number): number {
  if (green === undefined) return base;
  const c = new Color(base);
  if (green < 0.25) c.lerp(LAWN_DRY, ((0.25 - green) / 0.25) * 0.45);
  else if (green > 0.4) c.lerp(LAWN_LUSH, Math.min(1, (green - 0.4) / 0.4) * 0.5);
  return c.getHex();
}

/** How many tufts a level gets for a green share (0 below 0.15). */
export const tuftCount = (green: number | undefined, cells: number) =>
  green === undefined ? 0 : Math.round(Math.min(1, Math.max(0, (green - 0.15) / 0.6)) * Math.min(700, cells / 120));

export function buildGreenery(grid: Grid, ground: (x: number, z: number) => number, green: number | undefined): { group: Group; dispose(): void } {
  const group = new Group();
  group.name = "greenery";
  const want = tuftCount(green, grid.size * grid.size);
  const disposables: { dispose(): void }[] = [];
  if (!want) return { group, dispose: () => {} };
  const spots: [number, number, number][] = [];
  for (let k = 0; k < want * 6 && spots.length < want; k++) {
    const ix = Math.floor(hash2(k * 1.37, 11.3) * grid.size), iz = Math.floor(hash2(7.1, k * 0.91) * grid.size);
    if (grid.flags[grid.idx(ix, iz)] !== 0 || grid.buildingId[grid.idx(ix, iz)] !== -1) continue;
    const [x, z] = grid.center(ix, iz);
    spots.push([x + (hash2(x, k) - 0.5) * 0.8, z + (hash2(k, z) - 0.5) * 0.8, hash2(x * 0.3, z * 0.7)]);
  }
  const blade = (r: number, h: number, x: number, z: number, t: number) => { const g = new ConeGeometry(r, h, 4); g.rotateZ(t); g.translate(x, h / 2, z); return g; };
  const tuftGeo = mergeGeometries([blade(0.12, 0.45, 0, 0, 0), blade(0.1, 0.38, 0.14, 0.05, 0.35), blade(0.1, 0.34, -0.12, -0.06, -0.35), blade(0.09, 0.3, 0.02, -0.15, 0.2)])!;
  const flowerGeo = new IcosahedronGeometry(0.09, 0);
  flowerGeo.translate(0, 0.32, 0);
  disposables.push(tuftGeo, flowerGeo);
  const tuftMat = new MeshToonMaterial({ color: 0xffffff }), flowerMat = new MeshToonMaterial({ color: 0xffffff });
  disposables.push(tuftMat, flowerMat);
  const flowers = spots.filter((s) => s[2] < 0.3);
  const tufts = new InstancedMesh(tuftGeo, tuftMat, spots.length), fl = new InstancedMesh(flowerGeo, flowerMat, Math.max(1, flowers.length));
  const m = new Matrix4(), q = new Quaternion(), p = new Vector3(), s = new Vector3(), c = new Color();
  const GREENS = [0x8fbf6a, 0x7fb25e, 0x9cc874], FLOWERS = [0xf2e27a, 0xf4f1ea, 0xe89ab0, 0xb9a6e8];
  spots.forEach(([x, z, h], i) => {
    const k = 1.3 + h * 0.8; // readable from the default camera, still ankle-high (not cover)
    q.setFromAxisAngle(new Vector3(0, 1, 0), h * 6.28);
    tufts.setMatrixAt(i, m.compose(p.set(x, ground(x, z), z), q, s.set(k, k, k)));
    tufts.setColorAt(i, c.setHex(GREENS[Math.floor(hash2(z, x) * GREENS.length)]!));
  });
  flowers.forEach(([x, z, h], i) => {
    fl.setMatrixAt(i, m.compose(p.set(x + 0.1, ground(x, z), z - 0.05), q.identity(), s.set(1, 1, 1)));
    fl.setColorAt(i, c.setHex(FLOWERS[Math.floor(h * 13.7) % FLOWERS.length]!));
  });
  fl.count = flowers.length;
  tufts.receiveShadow = fl.receiveShadow = true;
  group.add(tufts, fl);
  return { group, dispose: () => disposables.forEach((d) => d.dispose()) };
}

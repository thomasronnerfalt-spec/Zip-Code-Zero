// AA art pass, step 5 (docs/aa-art-plan.md): life and context around the playfield, render only.
// - The city continues past the alien barrier: low-detail blocks / houses / trees on a ring outside the level,
//   fading into the fog (parented to the level's "outside" mesh, so it hides with it during the dive).
// - Gulls circling over the level.
// - Warm light pools under street lamps that show when the mood is dark.
import {
  AdditiveBlending, BoxGeometry, Color, ConeGeometry, Group, IcosahedronGeometry, InstancedMesh, Matrix4, Mesh,
  MeshToonMaterial, Object3D, PlaneGeometry, Quaternion, ShaderMaterial, Vector3,
} from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { ProfileKind } from "../mapgen/profile";
import { hash2 } from "./buildings";
import { moodUniforms } from "./mood";

type Disposable = { dispose(): void };

/** Filler city outside the level edge. `facades`: the region's wall colours (muted toward the fog here). */
export function buildEdgeFill(sizeM: number, kind: ProfileKind | undefined, facades: number[], roofs: number[], y: number): { group: Group; dispose(): void } {
  const group = new Group();
  group.name = "edgeFill";
  const half = sizeM / 2, cell = kind === "dense" || kind === "mixed" ? 38 : 30, reach = half + 190;
  const ds: Disposable[] = [];
  const blocks: Matrix4[] = [], roofsM: Matrix4[] = [], trees: Matrix4[] = [], bc: Color[] = [], rc: Color[] = [], tc: Color[] = [];
  const fogMix = new Color(0xcfd6d2);
  const urban = kind === "dense" || kind === "mixed";
  for (let cx = -reach; cx <= reach; cx += cell) {
    for (let cz = -reach; cz <= reach; cz += cell) {
      const ex = Math.max(Math.abs(cx), Math.abs(cz));
      if (ex < half + 30) continue;
      const v = hash2(cx, cz), far = Math.min(1, (ex - half) / 190);
      if (urban || (kind === "residential" && v < 0.75)) {
        const w = urban ? cell - 10 - v * 4 : 9 + v * 3, d = urban ? cell - 10 - hash2(cz, cx) * 6 : 8 + hash2(cz, cx) * 2;
        const h = urban ? 10 + hash2(v, cx) * 9 : 5.5 + v * 2;
        const rot = urban ? 0 : hash2(cx, v) * Math.PI;
        const q = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), rot);
        blocks.push(new Matrix4().compose(new Vector3(cx, y + h / 2, cz), q, new Vector3(w, h, d)));
        roofsM.push(new Matrix4().compose(new Vector3(cx, y + h + (urban ? 0.9 : 1.4), cz), q, new Vector3(w * (urban ? 0.82 : 1.05), urban ? 1.8 : 2.8, d * (urban ? 0.82 : 1.05))));
        bc.push(new Color(facades[Math.floor(v * facades.length)]!).lerp(fogMix, 0.35 + far * 0.4));
        rc.push(new Color(roofs[Math.floor(hash2(v, 2) * roofs.length)]!).lerp(fogMix, 0.3 + far * 0.35));
      }
      // trees: in yards between houses, along urban streets now and then, thick in open country
      const nt = urban ? (v < 0.3 ? 2 : 0) : kind === "residential" ? 3 : 6;
      for (let k = 0; k < nt; k++) {
        const tx = cx + (hash2(cx + k, cz) - 0.5) * cell, tz = cz + (hash2(cz, cx + k) - 0.5) * cell;
        if (Math.max(Math.abs(tx), Math.abs(tz)) < half + 12) continue;
        const s = 0.9 + hash2(tx, tz) * 0.7;
        trees.push(new Matrix4().compose(new Vector3(tx, y + 3.2 * s, tz), new Quaternion(), new Vector3(s * 1.6, s * 1.9, s * 1.6)));
        tc.push(new Color([0x86b86a, 0x77a961, 0x93c477, 0x6f9f5c][Math.floor(hash2(tz, tx) * 4)]!).lerp(fogMix, far * 0.3));
      }
    }
  }
  const inst = (geo: import("three").BufferGeometry, list: Matrix4[], cols: Color[]) => {
    if (!list.length) { geo.dispose(); return; }
    const mat = new MeshToonMaterial({ color: 0xffffff });
    const m = new InstancedMesh(geo, mat, list.length);
    list.forEach((x, i) => { m.setMatrixAt(i, x); m.setColorAt(i, cols[i]!); });
    m.receiveShadow = true;
    group.add(m);
    ds.push(geo, mat);
  };
  inst(new BoxGeometry(1, 1, 1), blocks, bc);
  const roofGeo = urban ? new BoxGeometry(1, 1, 1) : new ConeGeometry(0.75, 1, 4).rotateY(Math.PI / 4);
  inst(roofGeo, roofsM, rc);
  inst(new IcosahedronGeometry(1, 0), trees, tc);
  return { group, dispose: () => ds.forEach((d) => d.dispose()) };
}

/** A few gulls gliding in wide circles over the level (wings flap now and then). */
export function buildGulls(sizeM: number, count = 7): { mesh: InstancedMesh; update(t: number): void; dispose(): void } {
  const wingL = new BoxGeometry(0.9, 0.05, 0.28).translate(-0.45, 0, 0);
  const wingR = new BoxGeometry(0.9, 0.05, 0.28).translate(0.45, 0, 0);
  const body = new BoxGeometry(0.18, 0.16, 0.6);
  const geo = mergeGeometries([wingL.toNonIndexed(), wingR.toNonIndexed(), body.toNonIndexed()])!;
  [wingL, wingR, body].forEach((g) => g.dispose());
  const mat = new MeshToonMaterial({ color: 0xf6f6f2 });
  const mesh = new InstancedMesh(geo, mat, count);
  mesh.castShadow = true;
  mesh.name = "gulls";
  const birds = Array.from({ length: count }, (_, i) => ({
    cx: (hash2(i, 1) - 0.5) * sizeM * 0.7, cz: (hash2(1, i) - 0.5) * sizeM * 0.7, r: 25 + hash2(i, 3) * 45,
    h: 30 + hash2(i, 4) * 14, w: (0.1 + hash2(i, 5) * 0.08) * (hash2(i, 6) < 0.5 ? 1 : -1), p: hash2(i, 7) * 6.28,
  }));
  const o = new Object3D();
  const update = (t: number) => {
    birds.forEach((b, i) => {
      const a = b.p + t * b.w;
      o.position.set(b.cx + Math.cos(a) * b.r, b.h + Math.sin(t * 0.4 + i) * 1.5, b.cz + Math.sin(a) * b.r);
      o.rotation.set(0, -a + (b.w > 0 ? 0 : Math.PI), Math.sign(b.w) * 0.25);
      const flap = Math.max(0, Math.sin(t * 9 + i * 2)) * (Math.sin(t * 0.7 + i) > 0.4 ? 0.35 : 0.04);
      o.scale.set(1, 1 + flap * 3, 1);
      o.updateMatrix();
      mesh.setMatrixAt(i, o.matrix);
    });
    mesh.instanceMatrix.needsUpdate = true;
  };
  update(0);
  return { mesh, update, dispose: () => { geo.dispose(); mat.dispose(); } };
}

/** Warm light pools on the ground under lamps; invisible by day (strength follows the mood's lamp glow). */
export function buildLightPools(spots: { x: number; y: number; z: number }[]): { mesh: InstancedMesh; dispose(): void } | null {
  if (!spots.length) return null;
  const geo = new PlaneGeometry(9, 9).rotateX(-Math.PI / 2);
  const mat = new ShaderMaterial({
    uniforms: { uLamp: moodUniforms.uLamp },
    vertexShader: "varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0); }",
    fragmentShader: "uniform float uLamp; varying vec2 vUv; void main() { float d = length(vUv - 0.5) * 2.0; float a = pow(max(0.0, 1.0 - d), 2.0) * 0.55 * uLamp; gl_FragColor = vec4(vec3(1.0, 0.8, 0.5) * a, 1.0); }",
    transparent: true, blending: AdditiveBlending, depthWrite: false,
  });
  const mesh = new InstancedMesh(geo, mat, spots.length);
  const m = new Matrix4();
  spots.forEach((s, i) => mesh.setMatrixAt(i, m.makeTranslation(s.x, s.y + 0.14, s.z)));
  mesh.name = "lightPools";
  mesh.renderOrder = 2;
  return { mesh, dispose: () => { geo.dispose(); mat.dispose(); } };
}

export type { Mesh };

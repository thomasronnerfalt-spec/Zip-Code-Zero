import { BufferAttribute, BufferGeometry, Group, Mesh, MeshBasicMaterial } from "three";
import type { Alien } from "../game/aliens";
import { alienDef } from "../game/aliens";
import { tuning } from "../game/tuning";
import { BLOCK_SIGHT, type Grid } from "../mapgen/grid";
import { raycast } from "../mapgen/pathfind";

const RAYS = 24;
const COLOR = { patrol: 0xffffff, suspicious: 0xffd23f, search: 0xffb13b, alert: 0xff4a3d } as const;

/**
 * Vision cones on the ground for the aliens you can see, cut off by buildings (one grid raycast per fan edge).
 * Toggle with V. The fan matches what the AI uses (alienAi.detectionRate) except for the small all-round radius.
 */
export class VisionCones {
  readonly group = new Group();
  enabled = true;
  private readonly meshes: Mesh[];

  constructor(private readonly grid: Grid, private readonly aliens: Alien[], private readonly ground: (x: number, z: number) => number = () => 0) {
    const index: number[] = [];
    for (let k = 0; k < RAYS - 1; k++) index.push(0, k + 1, k + 2);
    this.meshes = aliens.map(() => {
      const geo = new BufferGeometry();
      geo.setAttribute("position", new BufferAttribute(new Float32Array((RAYS + 1) * 3), 3));
      geo.setIndex(index);
      const mesh = new Mesh(geo, new MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.2, depthWrite: false }));
      mesh.frustumCulled = false;
      mesh.renderOrder = 1;
      this.group.add(mesh);
      return mesh;
    });
  }

  update() {
    const S = tuning.stealth;
    this.aliens.forEach((a, i) => {
      const mesh = this.meshes[i]!;
      mesh.visible = this.enabled && a.alive && a.visible;
      if (!mesh.visible) return;
      const def = alienDef(a.kind);
      const alerted = a.state === "alert";
      const range = def.visionRange * a.visionFactor * (alerted ? S.alertedVisionFactor : 1);
      const half = (def.visionHalfAngleDeg * Math.PI / 180) * (alerted ? S.alertedVisionFactor : 1);
      const pos = mesh.geometry.getAttribute("position") as BufferAttribute;
      const y = 0.16;
      pos.setXYZ(0, a.pos.x, y + this.ground(a.pos.x, a.pos.z), a.pos.z);
      for (let k = 0; k < RAYS; k++) {
        const ang = a.facing - half + (2 * half * k) / (RAYS - 1);
        const dx = Math.sin(ang), dz = Math.cos(ang);
        const d = raycast(this.grid, [a.pos.x, a.pos.z], dx, dz, range, BLOCK_SIGHT).dist;
        const px = a.pos.x + dx * d, pz = a.pos.z + dz * d;
        pos.setXYZ(k + 1, px, y + this.ground(px, pz), pz);
      }
      pos.needsUpdate = true;
      mesh.geometry.computeBoundingSphere();
      const mat = mesh.material as MeshBasicMaterial;
      mat.color.setHex(COLOR[a.state]);
      mat.opacity = a.state === "patrol" ? 0.16 : 0.26;
    });
  }

  dispose() {
    for (const m of this.meshes) { m.geometry.dispose(); (m.material as MeshBasicMaterial).dispose(); }
  }
}

import { Group, Mesh, MeshBasicMaterial, MeshToonMaterial, RingGeometry, type Object3D } from "three";
import type { Squad } from "../game/squad";
import type { Grid } from "../mapgen/grid";
import { makeChibiSoldier } from "./chibi";
import { Stand } from "./stand";

const damp = (k: number, dt: number) => 1 - Math.exp(-k * dt);

/** Three.js view of the squad: one model per soldier, a ring under the active one, crouch/walk/downed poses. */
export class SquadView {
  readonly group = new Group();
  private readonly models: Group[];
  private readonly rings: Mesh[];
  private readonly bob: number[];
  private readonly recoil: number[];

  readonly stand: Stand;

  constructor(private readonly squad: Squad, grid: Grid | null = null, ground: (x: number, z: number) => number = () => 0) {
    this.stand = new Stand(grid, ground);
    this.models = squad.members.map((m) => {
      const g = makeChibiSoldier(m.id, m.color);
      g.position.set(m.pos.x, 0, m.pos.z);
      g.rotation.y = m.facing;
      this.group.add(g);
      return g;
    });
    this.rings = squad.members.map((m) => {
      const ring = new Mesh(new RingGeometry(0.5, 0.64, 32), new MeshBasicMaterial({ color: m.color, transparent: true, opacity: 0.9, depthWrite: false }));
      ring.rotation.x = -Math.PI / 2;
      ring.position.y = 0.2;
      this.group.add(ring);
      return ring;
    });
    this.bob = squad.members.map(() => 0);
    this.recoil = squad.members.map(() => 0);
  }

  /** Kick the gun back (call when that soldier fires). */
  kick(i: number) { this.recoil[i] = 1; }

  update(dt: number, time: number) {
    this.squad.members.forEach((m, i) => {
      const g = this.models[i]!, ring = this.rings[i]!;
      g.position.x = m.pos.x;
      g.position.z = m.pos.z;
      ring.position.x = m.pos.x;
      ring.position.z = m.pos.z;
      const base = this.stand.y(m, m.pos.x, m.pos.z, dt);
      ring.position.y = base + 0.2;
      const active = i === this.squad.active;
      const ringMat = ring.material as MeshBasicMaterial;
      if (!m.alive) {
        // Downed: lie on the side, greyed out, red cross ring.
        g.rotation.set(0, m.facing, Math.PI / 2);
        g.position.y = base + 0.28;
        g.getObjectByName("blob-shadow")!.visible = false;
        ringMat.color.setHex(0xd64545);
        ringMat.opacity = 0.7;
        ring.scale.setScalar(1.2);
        if (!g.userData.greyed) { greyOut(g); g.userData.greyed = true; }
        return;
      }
      g.rotation.y = m.facing;
      this.bob[i] = m.moving ? this.bob[i]! + dt * (m.crouched ? 7 : 12) : 0;
      g.position.y = base + (m.moving ? Math.abs(Math.sin(this.bob[i]!)) * (m.crouched ? 0.03 : 0.07) : 0);
      const sy = m.crouched ? 0.72 : 1;
      g.scale.y += (sy - g.scale.y) * damp(12, dt);
      // Gun: recoil kick, tilted down while reloading.
      const gun = g.userData.gun as Object3D;
      this.recoil[i] = Math.max(0, this.recoil[i]! - dt * 8);
      gun.rotation.x += ((m.reloadLeft > 0 ? 0.9 : -this.recoil[i]! * 0.35) - gun.rotation.x) * damp(18, dt);
      // Ring: solid + pulsing for the active soldier, faint for the others (dashed look for holders).
      ringMat.color.setHex(m.color);
      ringMat.opacity = active ? 0.95 : this.squad.mode === "hold" ? 0.25 + 0.1 * Math.sin(time * 3) : 0.35;
      ring.scale.setScalar(active ? 1 + Math.sin(time * 4) * 0.05 : 0.8);
    });
  }

  dispose() {
    this.group.traverse((o) => {
      const m = o as Mesh;
      if (m.isMesh) { m.geometry.dispose(); (m.material as MeshBasicMaterial).dispose(); }
    });
  }
}

function greyOut(g: Group) {
  g.traverse((o) => {
    const m = o as Mesh;
    if (m.isMesh && (m.material as MeshToonMaterial).isMeshToonMaterial) (m.material as MeshToonMaterial).color.lerp({ r: 0.55, g: 0.55, b: 0.58 } as never, 0.6);
  });
}

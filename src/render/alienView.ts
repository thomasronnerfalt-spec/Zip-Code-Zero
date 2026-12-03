import { Group, Mesh, MeshToonMaterial, type Material } from "three";
import type { Alien } from "../game/aliens";
import { tuning } from "../game/tuning";
import { makeAlienDrone } from "./models";

/** Three.js view of the aliens: idle bob, white hit flash, shrink-and-sink dissolve on death. */
export class AlienView {
  readonly group = new Group();
  private readonly models: Group[];
  private readonly mats: MeshToonMaterial[][];

  constructor(private readonly aliens: Alien[]) {
    this.models = aliens.map((a) => {
      const g = makeAlienDrone();
      g.position.set(a.pos.x, 0, a.pos.z);
      g.rotation.y = a.facing;
      this.group.add(g);
      return g;
    });
    this.mats = this.models.map((g) => {
      const list: MeshToonMaterial[] = [];
      g.traverse((o) => {
        const m = o as Mesh;
        if (m.isMesh) list.push(m.material as MeshToonMaterial);
      });
      return list;
    });
  }

  update(time: number) {
    const D = tuning.aliens.dissolveSeconds;
    this.aliens.forEach((a, i) => {
      const g = this.models[i]!;
      if (!a.alive) {
        const k = Math.min(1, a.deadFor / D);
        g.visible = k < 1;
        g.scale.set(1 + k * 0.4, Math.max(0.01, 1 - k), 1 + k * 0.4);
        g.position.y = -k * 0.3;
        for (const m of this.mats[i]!) { m.transparent = true; m.opacity = 1 - k; m.emissive.setHex(0x9bff6a); m.emissiveIntensity = 1 - k; }
        return;
      }
      g.position.set(a.pos.x, Math.abs(Math.sin(time * 2.2 + i * 0.7)) * 0.15, a.pos.z);
      g.rotation.y = a.facing;
      const flash = Math.max(0, 1 - a.hitFor / 0.12);
      for (const m of this.mats[i]!) { m.emissive.setHex(0xffffff); m.emissiveIntensity = flash; }
      g.scale.setScalar(1 + flash * 0.12);
    });
  }

  dispose() {
    this.group.traverse((o) => {
      const m = o as Mesh;
      if (m.isMesh) { m.geometry.dispose(); (m.material as Material).dispose(); }
    });
  }
}

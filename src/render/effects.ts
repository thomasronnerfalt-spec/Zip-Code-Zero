import { BoxGeometry, Group, Mesh, MeshBasicMaterial, SphereGeometry } from "three";
import type { Tracer } from "../game/combat";
import { tuning } from "../game/tuning";

interface Fx { mesh: Mesh; mat: MeshBasicMaterial; life: number; max: number; grow: number }

const TRACER_COLOR = 0xfff3a0;
const IMPACT: Record<Tracer["hit"], number> = { alien: 0x9bff6a, wall: 0xc9c2b4, cover: 0xc9c2b4, none: 0xffffff };

/** Short-lived shot effects from pooled meshes: tracers, muzzle flashes, impact puffs. */
export class Effects {
  readonly group = new Group();
  private readonly box = new BoxGeometry(1, 1, 1);
  private readonly ball = new SphereGeometry(1, 10, 8);
  private readonly pool: Fx[] = [];
  private readonly live: Fx[] = [];

  private take(geom: BoxGeometry | SphereGeometry, color: number, life: number, grow = 0): Fx {
    let fx = this.pool.pop();
    if (!fx) {
      const mat = new MeshBasicMaterial({ transparent: true, depthWrite: false });
      fx = { mesh: new Mesh(geom, mat), mat, life: 0, max: 0, grow: 0 };
      this.group.add(fx.mesh);
    }
    fx.mesh.geometry = geom;
    fx.mesh.visible = true;
    fx.mesh.rotation.set(0, 0, 0);
    fx.mat.color.setHex(color);
    fx.mat.opacity = 1;
    fx.life = fx.max = life;
    fx.grow = grow;
    this.live.push(fx);
    return fx;
  }

  shot(tracers: Tracer[]) {
    const y = tuning.combat.muzzleHeight;
    const first = tracers[0];
    if (first) {
      const flash = this.take(this.ball, 0xffe066, 0.06, 3);
      flash.mesh.position.set(first.from.x, y, first.from.z);
      flash.mesh.scale.setScalar(0.25);
    }
    for (const t of tracers) {
      const dx = t.to.x - t.from.x, dz = t.to.z - t.from.z, len = Math.hypot(dx, dz);
      if (len < 0.3) continue;
      const tr = this.take(this.box, TRACER_COLOR, 0.09);
      tr.mesh.position.set((t.from.x + t.to.x) / 2, y, (t.from.z + t.to.z) / 2);
      tr.mesh.rotation.y = Math.atan2(dx, dz);
      tr.mesh.scale.set(0.07, 0.07, len);
      if (t.hit !== "none") {
        const puff = this.take(this.ball, IMPACT[t.hit], t.hit === "alien" ? 0.3 : 0.22, t.hit === "alien" ? 2.5 : 1.5);
        puff.mesh.position.set(t.to.x, y, t.to.z);
        puff.mesh.scale.setScalar(t.hit === "alien" ? 0.3 : 0.18);
      }
    }
  }

  update(dt: number) {
    for (let i = this.live.length - 1; i >= 0; i--) {
      const fx = this.live[i]!;
      fx.life -= dt;
      if (fx.life <= 0) {
        fx.mesh.visible = false;
        this.live.splice(i, 1);
        this.pool.push(fx);
        continue;
      }
      fx.mat.opacity = fx.life / fx.max;
      if (fx.grow) fx.mesh.scale.multiplyScalar(1 + fx.grow * dt);
    }
  }

  dispose() {
    this.box.dispose();
    this.ball.dispose();
    for (const fx of [...this.pool, ...this.live]) fx.mat.dispose();
  }
}

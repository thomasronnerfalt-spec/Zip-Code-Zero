import { BufferAttribute, BufferGeometry, Group, Line, LineBasicMaterial, Mesh, MeshBasicMaterial, RingGeometry } from "three";
import type { Alien } from "../game/aliens";
import type { Squad } from "../game/squad";
import { tuning } from "../game/tuning";
import { standHeight, type Grid } from "../mapgen/grid";

const Y = 0.22;

/**
 * Tactical-pause orders on the ground: a line from each soldier through its queued waypoints (rings), and a ring
 * around the alien it was told to focus. Brighter while paused.
 */
export class OrderView {
  readonly group = new Group();
  private readonly lines: Line[] = [];
  private readonly marks: Mesh[][] = [];
  private readonly targets: Mesh[] = [];
  private readonly ringGeo = new RingGeometry(0.35, 0.55, 24);
  private readonly targetGeo = new RingGeometry(1.25, 1.45, 32);

  /** Order markers sit on a bridge deck where there is one. */
  private up(p: { x: number; z: number }) { return this.ground(p.x, p.z) + (this.grid ? standHeight(this.grid, p.x, p.z, true).y : 0); }

  constructor(private readonly squad: Squad, private readonly aliens: Alien[], private readonly grid: Grid | null = null, private readonly ground: (x: number, z: number) => number = () => 0) {
    const max = tuning.pause.orderMaxQueue;
    for (const m of squad.members) {
      const geo = new BufferGeometry();
      geo.setAttribute("position", new BufferAttribute(new Float32Array((max + 1) * 3), 3));
      const line = new Line(geo, new LineBasicMaterial({ color: m.color, transparent: true, depthWrite: false }));
      line.frustumCulled = false;
      line.renderOrder = 2;
      this.lines.push(line);
      const marks: Mesh[] = [];
      for (let k = 0; k < max; k++) {
        const r = new Mesh(this.ringGeo, new MeshBasicMaterial({ color: m.color, transparent: true, depthWrite: false }));
        r.rotation.x = -Math.PI / 2;
        r.renderOrder = 2;
        marks.push(r);
        this.group.add(r);
      }
      this.marks.push(marks);
      const t = new Mesh(this.targetGeo, new MeshBasicMaterial({ color: m.color, transparent: true, depthWrite: false }));
      t.rotation.x = -Math.PI / 2;
      t.renderOrder = 2;
      this.targets.push(t);
      this.group.add(line, t);
    }
  }

  update(time: number, paused: boolean) {
    const op = paused ? 0.95 : 0.5;
    this.squad.members.forEach((m, i) => {
      const line = this.lines[i]!, marks = this.marks[i]!, tgt = this.targets[i]!;
      const n = m.alive ? m.orders.length : 0;
      line.visible = n > 0;
      if (n) {
        const pos = line.geometry.getAttribute("position") as BufferAttribute;
        pos.setXYZ(0, m.pos.x, Y + this.up(m.pos), m.pos.z);
        m.orders.forEach((o, k) => pos.setXYZ(k + 1, o.x, Y + this.up(o), o.z));
        pos.needsUpdate = true;
        line.geometry.setDrawRange(0, n + 1);
        (line.material as LineBasicMaterial).opacity = op;
      }
      marks.forEach((r, k) => {
        r.visible = k < n;
        if (!r.visible) return;
        const o = m.orders[k]!;
        r.position.set(o.x, Y + this.up(o), o.z);
        r.scale.setScalar(k === n - 1 ? 1.3 : 1);
        (r.material as MeshBasicMaterial).opacity = op;
      });
      const a = m.alive && m.targetId !== null ? this.aliens[m.targetId] : undefined;
      tgt.visible = !!a && a.alive && (a.visible || paused);
      if (a && tgt.visible) {
        const p = a.visible ? a.pos : a.lastSeenPos ?? a.pos;
        tgt.position.set(p.x, Y + 0.01 * i, p.z);
        tgt.scale.setScalar(1 + 0.15 * i + 0.05 * Math.sin(time * 6));
        (tgt.material as MeshBasicMaterial).opacity = op;
      }
    });
  }

  dispose() {
    this.ringGeo.dispose();
    this.targetGeo.dispose();
    this.group.traverse((o) => {
      const l = o as Line;
      if ((l as unknown as Line).isLine) l.geometry.dispose();
      const mat = (o as Mesh).material as MeshBasicMaterial | undefined;
      mat?.dispose();
    });
  }
}

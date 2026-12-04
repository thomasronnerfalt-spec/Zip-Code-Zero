import { BoxGeometry, CircleGeometry, Group, Mesh, MeshBasicMaterial, RingGeometry, SphereGeometry, type BufferGeometry } from "three";
import type { Tracer } from "../game/combat";
import { tuning } from "../game/tuning";

type P = { x: number; z: number };

interface Fx {
  mesh: Mesh;
  mat: MeshBasicMaterial;
  life: number;
  max: number;
  grow: number; // scale multiplier per second (exponential)
  growTo: number; // or: linear grow to this scale over the life (0 = off)
  fadeIn: boolean;
  vx: number; vy: number; vz: number; gravity: number;
  blink: number; // Hz, 0 = steady
  arc: { from: P; to: P; h: number; flight: number; t: number } | null;
  baseOpacity: number;
}

const TRACER_COLOR = 0xfff3a0;
const ALIEN_TRACER = 0xd66bff;
const IMPACT: Record<Tracer["hit"], number> = { alien: 0x9bff6a, wall: 0xc9c2b4, cover: 0xc9c2b4, none: 0xffffff };
const GOO = [0x9bff6a, 0x6fe03a, 0xc06bff, 0x9b4fe0];

/** Short-lived effects from pooled meshes: tracers, flashes, goo, noise rings, throwables, explosions. */
export class Effects {
  readonly group = new Group();
  /** Ground height (terrain); set by the level. */
  ground: (x: number, z: number) => number = () => 0;
  private gh = (p: P) => this.ground(p.x, p.z);
  private readonly box = new BoxGeometry(1, 1, 1);
  private readonly ball = new SphereGeometry(1, 10, 8);
  private readonly disc = new CircleGeometry(1, 24);
  private readonly ring = new RingGeometry(0.92, 1, 48);
  private readonly pool: Fx[] = [];
  private readonly live: Fx[] = [];
  private seed = 1;

  private rnd() {
    this.seed = (this.seed * 16807) % 2147483647;
    return this.seed / 2147483647;
  }

  private take(geom: BufferGeometry, color: number, life: number, opacity = 1): Fx {
    let fx = this.pool.pop();
    if (!fx) {
      const mat = new MeshBasicMaterial({ transparent: true, depthWrite: false });
      fx = { mesh: new Mesh(geom, mat), mat, life: 0, max: 0, grow: 0, growTo: 0, fadeIn: false, vx: 0, vy: 0, vz: 0, gravity: 0, blink: 0, arc: null, baseOpacity: 1 };
      this.group.add(fx.mesh);
    }
    fx.mesh.geometry = geom;
    fx.mesh.visible = true;
    fx.mesh.rotation.set(0, 0, 0);
    fx.mesh.scale.setScalar(1);
    fx.mat.color.setHex(color);
    fx.mat.opacity = opacity;
    fx.baseOpacity = opacity;
    fx.life = fx.max = life;
    fx.grow = fx.growTo = fx.vx = fx.vy = fx.vz = fx.gravity = fx.blink = 0;
    fx.fadeIn = false;
    fx.arc = null;
    this.live.push(fx);
    return fx;
  }

  private flat(fx: Fx, at: P, y: number, scale: number) {
    fx.mesh.rotation.x = -Math.PI / 2;
    fx.mesh.position.set(at.x, y + this.gh(at), at.z);
    fx.mesh.scale.setScalar(scale);
  }

  // ------------------------------------------------------------ squad
  shot(tracers: Tracer[]) {
    const y = tuning.combat.muzzleHeight;
    const first = tracers[0];
    if (first) {
      const flash = this.take(this.ball, 0xffe066, 0.06);
      flash.grow = 3;
      flash.mesh.position.set(first.from.x, y + this.gh(first.from), first.from.z);
      flash.mesh.scale.setScalar(0.25);
    }
    for (const t of tracers) {
      this.tracer(t.from, t.to, TRACER_COLOR, y);
      if (t.hit === "wall" || t.hit === "cover") {
        const puff = this.take(this.ball, IMPACT[t.hit], 0.22);
        puff.grow = 1.5;
        puff.mesh.position.set(t.to.x, y + this.gh(t.to), t.to.z);
        puff.mesh.scale.setScalar(0.18);
      }
    }
  }

  private tracer(from: P, to: P, color: number, y: number) {
    const dx = to.x - from.x, dz = to.z - from.z, len = Math.hypot(dx, dz);
    if (len < 0.3) return;
    const tr = this.take(this.box, color, 0.09);
    tr.mesh.position.set((from.x + to.x) / 2, y + (this.gh(from) + this.gh(to)) / 2, (from.z + to.z) / 2);
    tr.mesh.rotation.y = Math.atan2(dx, dz);
    tr.mesh.scale.set(0.07, 0.07, len);
  }

  // ------------------------------------------------------------ aliens
  alienShot(from: P, to: P) {
    const y = tuning.combat.muzzleHeight + 0.1;
    this.tracer(from, to, ALIEN_TRACER, y);
    const flash = this.take(this.ball, ALIEN_TRACER, 0.1);
    flash.grow = 3;
    flash.mesh.position.set(from.x, y + this.gh(from), from.z);
    flash.mesh.scale.setScalar(0.3);
  }

  /** Colourful alien goo: a burst of droplets plus a splat on the ground. No blood, ever. */
  goo(at: P, amount = 8, big = false) {
    for (let i = 0; i < amount; i++) {
      const c = GOO[Math.floor(this.rnd() * GOO.length)]!;
      const d = this.take(this.ball, c, 0.5 + this.rnd() * 0.4);
      const ang = this.rnd() * Math.PI * 2, sp = (big ? 3.5 : 2) + this.rnd() * 2.5;
      d.vx = Math.sin(ang) * sp;
      d.vz = Math.cos(ang) * sp;
      d.vy = 2.5 + this.rnd() * 3;
      d.gravity = 14;
      d.mesh.position.set(at.x, 1.2 + this.gh(at), at.z);
      d.mesh.scale.setScalar(0.1 + this.rnd() * 0.12);
    }
    const splat = this.take(this.disc, GOO[Math.floor(this.rnd() * 2)]!, big ? 10 : 7, 0.75);
    this.flat(splat, { x: at.x + (this.rnd() - 0.5), z: at.z + (this.rnd() - 0.5) }, 0.17, big ? 1.4 : 0.6 + this.rnd() * 0.5);
  }

  smash(at: P) {
    const r = this.take(this.ring, 0xc06bff, 0.35, 0.9);
    this.flat(r, at, 0.19, 0.5);
    r.growTo = 2.8;
  }

  takedown(at: P) {
    const r = this.take(this.ring, 0x9bff6a, 0.4, 0.9);
    this.flat(r, at, 0.19, 0.3);
    r.growTo = 1.6;
  }

  // ------------------------------------------------------------ stealth
  /** Expanding ring that shows how far a noise you made carries. */
  noise(at: P, radius: number, kind: string) {
    const step = kind === "step";
    const r = this.take(this.ring, step ? 0xffffff : kind === "distraction" ? 0xffd23f : 0xff8a5b, step ? 0.45 : 0.8, step ? 0.25 : 0.55);
    this.flat(r, at, 0.19, 0.3);
    r.growTo = radius;
  }

  throwable(kind: "distraction" | "charge", from: P, to: P, flight: number, lifeAfter: number) {
    const fx = this.take(this.ball, kind === "charge" ? 0xff4d3d : 0xffd23f, flight + lifeAfter);
    fx.mesh.scale.setScalar(kind === "charge" ? 0.26 : 0.2);
    fx.arc = { from, to, h: 2.5 + Math.hypot(to.x - from.x, to.z - from.z) * 0.12, flight, t: 0 };
    fx.blink = kind === "charge" ? 6 : 2;
  }

  explosion(at: P, radius: number) {
    const core = this.take(this.ball, 0xffb13b, 0.45);
    core.mesh.position.set(at.x, 1 + this.gh(at), at.z);
    core.mesh.scale.setScalar(0.5);
    core.growTo = radius * 0.8;
    const ring = this.take(this.ring, 0xff6a2b, 0.5, 0.9);
    this.flat(ring, at, 0.19, 0.5);
    ring.growTo = radius * 1.2;
    for (let i = 0; i < 14; i++) {
      const d = this.take(this.ball, this.rnd() < 0.5 ? 0xffd23f : 0xff6a2b, 0.6 + this.rnd() * 0.4);
      const ang = this.rnd() * Math.PI * 2, sp = 4 + this.rnd() * 6;
      d.vx = Math.sin(ang) * sp;
      d.vz = Math.cos(ang) * sp;
      d.vy = 4 + this.rnd() * 5;
      d.gravity = 12;
      d.mesh.position.set(at.x, 0.8 + this.gh(at), at.z);
      d.mesh.scale.setScalar(0.15 + this.rnd() * 0.2);
    }
    const scorch = this.take(this.disc, 0x3a3530, 12, 0.5);
    this.flat(scorch, at, 0.17, radius * 0.6);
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
      const k = fx.life / fx.max; // 1 → 0
      if (fx.arc) {
        const a = fx.arc;
        a.t = Math.min(a.flight, a.t + dt);
        const u = a.t / a.flight;
        { const ax = a.from.x + (a.to.x - a.from.x) * u, az = a.from.z + (a.to.z - a.from.z) * u; fx.mesh.position.set(ax, this.ground(ax, az) + 0.25 + 1.2 * (1 - u) + 4 * a.h * u * (1 - u) * 0.25, az); }
        fx.mat.opacity = u < 1 || !fx.blink ? 1 : 0.35 + 0.65 * (Math.sin(fx.life * fx.blink * Math.PI * 2) > 0 ? 1 : 0);
        continue;
      }
      if (fx.gravity) {
        fx.vy -= fx.gravity * dt;
        fx.mesh.position.x += fx.vx * dt;
        const floor = this.ground(fx.mesh.position.x, fx.mesh.position.z) + 0.12;
        fx.mesh.position.y = Math.max(floor, fx.mesh.position.y + fx.vy * dt);
        fx.mesh.position.z += fx.vz * dt;
        if (fx.mesh.position.y <= floor) { fx.vx *= 0.5; fx.vz *= 0.5; fx.vy = 0; }
      }
      if (fx.growTo) {
        const s = fx.growTo * (1 - k * k) + 0.2 * k; // ease-out
        fx.mesh.scale.setScalar(Math.max(0.05, s));
      } else if (fx.grow) {
        fx.mesh.scale.multiplyScalar(1 + fx.grow * dt);
      }
      // Long-lived decals stay solid and fade over their last 30 %.
      fx.mat.opacity = fx.baseOpacity * (fx.max > 3 ? Math.min(1, k / 0.3) : k);
    }
  }

  dispose() {
    for (const g of [this.box, this.ball, this.disc, this.ring]) g.dispose();
    for (const fx of [...this.pool, ...this.live]) fx.mat.dispose();
  }
}

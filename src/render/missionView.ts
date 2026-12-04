// The objects of the non-beacon missions (M10): rescue pods with a trapped neighbor, the freed neighbors following the
// squad, the alien spire (+ blinking charges), the hold-the-line position and the alien device. Reads Mission state.
import {
  CircleGeometry, ConeGeometry, CylinderGeometry, Group, IcosahedronGeometry, Mesh, MeshBasicMaterial, MeshToonMaterial,
  OctahedronGeometry, RingGeometry, SphereGeometry, BoxGeometry, type Object3D,
} from "three";
import type { Mission } from "../game/mission";
import type { Squad } from "../game/squad";
import { tuning } from "../game/tuning";
import { outlined } from "./models";
import { PALETTE } from "./palette";

const toon = (color: number, emissive = 0, ei = 0) => new MeshToonMaterial({ color, emissive, emissiveIntensity: ei });

/** A neighbor: small, plain, friendly – the only humans in the game, and never something you can shoot. */
function makeNeighbor(i: number): Group {
  const g = new Group();
  const shirts = [0x6e9fd6, 0xf0c96a, 0xd99ccc, 0x8cc49a];
  const body = new Mesh(new CylinderGeometry(0.22, 0.27, 0.75, 10), toon(shirts[i % shirts.length]!));
  body.position.y = 0.72;
  const legs = new Mesh(new CylinderGeometry(0.2, 0.18, 0.4, 8), toon(0x515866));
  legs.position.y = 0.2;
  const head = new Mesh(new SphereGeometry(0.27, 14, 10), toon([0xf1c9a5, 0xd9a57e, 0x9c6b4e][i % 3]!));
  head.position.y = 1.36;
  const hair = new Mesh(new SphereGeometry(0.28, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2), toon([0x4a3426, 0xd9b36a, 0x2a2a30][i % 3]!));
  hair.position.y = 1.4;
  g.add(legs, body, head, hair);
  outlined(g, 0.018);
  g.traverse((o) => { o.castShadow = true; });
  return g;
}

export class MissionView {
  readonly group = new Group();
  readonly glow: Object3D[] = [];
  private readonly pods: { shell: Mesh; base: Mesh; who: Group; mat: MeshToonMaterial }[] = [];
  private readonly followers: Group[] = [];
  private spire: Group | null = null;
  private charge: Mesh | null = null;
  private device: Mesh | null = null;
  private carried: Mesh | null = null;
  private holdRing: Mesh | null = null;
  private readonly owned: { dispose(): void }[] = [];

  constructor(private readonly mission: Mission, private readonly squad: Squad, private readonly ground: (x: number, z: number) => number) {
    const M = mission, o = M.objective, gy = ground(o.x, o.z);
    if (M.type === "rescue") {
      M.pods.forEach((p, i) => {
        const y = ground(p.pos.x, p.pos.z);
        const base = new Mesh(new CylinderGeometry(0.9, 1.2, 0.35, 12), toon(0x4b2f7a));
        base.position.set(p.pos.x, y + 0.17, p.pos.z);
        const mat = new MeshToonMaterial({ color: 0xc8ff8a, emissive: PALETTE.acid, emissiveIntensity: 0.4, transparent: true, opacity: 0.55, depthWrite: false });
        const shell = new Mesh(new SphereGeometry(1, 18, 14), mat);
        shell.scale.set(0.95, 1.25, 0.95);
        shell.position.set(p.pos.x, y + 1.25, p.pos.z);
        const who = makeNeighbor(i);
        who.position.set(p.pos.x, y + 0.3, p.pos.z);
        who.scale.setScalar(0.95);
        this.group.add(base, who, shell);
        this.glow.push(shell);
        this.pods.push({ shell, base, who, mat });
      });
    }
    if (M.type === "spire") {
      const g = new Group();
      const parts: [number, number, number, number][] = [[2.6, 3.4, 3, 1.5], [1.8, 2.6, 4, 5], [1.1, 1.8, 4, 9], [0.4, 1.1, 4, 13]];
      for (const [r0, r1, h, y] of parts) {
        const m = new Mesh(new CylinderGeometry(r0, r1, h, 7), toon(PALETTE.alienPurple, 0x3a1a7a, 0.3));
        m.position.y = y;
        m.rotation.y = y * 0.4;
        g.add(m);
      }
      const tip = new Mesh(new ConeGeometry(0.5, 3, 7), toon(PALETTE.magenta, PALETTE.magenta, 0.6));
      tip.position.y = 16.5;
      g.add(tip);
      for (let k = 0; k < 6; k++) {
        const n = new Mesh(new IcosahedronGeometry(0.45, 0), toon(PALETTE.acid, PALETTE.acid, 0.9));
        const a = (k / 6) * Math.PI * 2;
        n.position.set(Math.cos(a) * 2.0, 4 + (k % 3) * 3, Math.sin(a) * 2.0);
        g.add(n);
        this.glow.push(n);
      }
      outlined(g, 0.03);
      g.traverse((x) => { x.castShadow = true; });
      g.position.set(o.x, gy, o.z);
      const charge = new Mesh(new BoxGeometry(0.7, 0.45, 0.4), toon(PALETTE.teamOrange, 0xff4020, 0));
      charge.position.set(o.x + 2.9, gy + 0.9, o.z);
      charge.visible = false;
      this.group.add(g, charge);
      this.spire = g;
      this.charge = charge;
    }
    if (M.type === "steal") {
      const ped = new Mesh(new CylinderGeometry(0.7, 0.9, 1.0, 8), toon(0x4b3d6e));
      ped.position.set(o.x, gy + 0.5, o.z);
      const dev = new Mesh(new OctahedronGeometry(0.45), toon(PALETTE.acid, PALETTE.acid, 1.0));
      dev.position.set(o.x, gy + 1.6, o.z);
      const carried = new Mesh(new OctahedronGeometry(0.25), toon(PALETTE.acid, PALETTE.acid, 1.0));
      carried.visible = false;
      this.group.add(ped, dev, carried);
      this.glow.push(dev, carried);
      this.device = dev;
      this.carried = carried;
    }
    if (M.type === "hold") {
      const R = tuning.missions.hold.radiusM;
      const ring = new Mesh(new RingGeometry(R - 0.35, R, 64), new MeshBasicMaterial({ color: PALETTE.teamTeal, transparent: true, opacity: 0.8, depthWrite: false }));
      ring.rotation.x = -Math.PI / 2;
      ring.position.set(o.x, gy + 0.1, o.z);
      const disc = new Mesh(new CircleGeometry(R, 48), new MeshBasicMaterial({ color: PALETTE.teamTeal, transparent: true, opacity: 0.1, depthWrite: false }));
      disc.rotation.x = -Math.PI / 2;
      disc.position.set(o.x, gy + 0.08, o.z);
      for (let k = 0; k < 4; k++) {
        const a = (k / 4) * Math.PI * 2 + Math.PI / 4;
        const post = new Mesh(new CylinderGeometry(0.12, 0.12, 2.2, 6), toon(PALETTE.teamOrange));
        post.position.set(o.x + Math.cos(a) * R, gy + 1.1, o.z + Math.sin(a) * R);
        post.castShadow = true;
        this.group.add(post);
      }
      this.group.add(ring, disc);
      this.holdRing = ring;
    }
    this.group.traverse((x) => {
      const m = x as Mesh;
      if (m.isMesh) { this.owned.push(m.geometry); if (m.name !== "outline") this.owned.push(m.material as MeshToonMaterial); }
    });
  }

  update(t: number) {
    const M = this.mission;
    // pods: bob and pulse; opened ones go dark and the neighbor steps out (it then follows the squad)
    M.pods.forEach((p, i) => {
      const v = this.pods[i];
      if (!v) return;
      v.who.visible = !p.freed;
      v.shell.visible = !p.freed;
      v.mat.emissiveIntensity = 0.35 + 0.25 * Math.sin(t * 2 + i) + p.progress * 0.8;
      v.shell.scale.y = 1.25 + 0.05 * Math.sin(t * 1.7 + i);
      (v.base.material as MeshToonMaterial).color.setHex(p.freed ? 0x55606a : 0x4b2f7a);
    });
    // freed neighbors
    while (this.followers.length < M.rescued.length) {
      const g = makeNeighbor(M.rescued[this.followers.length]!.podIndex);
      this.group.add(g);
      this.followers.push(g);
    }
    M.rescued.forEach((r, i) => {
      const g = this.followers[i]!;
      g.position.set(r.pos.x, this.ground(r.pos.x, r.pos.z) + (r.moving ? Math.abs(Math.sin(t * 10 + i)) * 0.1 : 0), r.pos.z);
      g.rotation.y = r.facing;
      g.visible = !(M.phase === "success");
    });
    if (this.spire) {
      const gone = M.type === "spire" && M.phase !== "objective";
      this.spire.visible = !gone;
      this.spire.rotation.y = Math.sin(t * 0.3) * 0.05;
      if (this.charge) {
        this.charge.visible = M.planted && !gone;
        (this.charge.material as MeshToonMaterial).emissiveIntensity = Math.sin(t * (6 + (10 - M.fuse) * 2)) > 0 ? 1 : 0;
      }
    }
    if (this.device && this.carried) {
      this.device.visible = !M.carrying;
      this.device.rotation.y = t * 1.5;
      this.device.position.y = this.ground(M.objective.x, M.objective.z) + 1.6 + Math.sin(t * 2) * 0.12;
      const L = this.squad.leader;
      this.carried.visible = M.carrying && L.alive && !M.over;
      this.carried.position.set(L.pos.x, this.ground(L.pos.x, L.pos.z) + 2.35, L.pos.z);
      this.carried.rotation.y = t * 3;
    }
    if (this.holdRing) {
      const mat = this.holdRing.material as MeshBasicMaterial;
      const held = M.wave > 0 && M.phase === "objective";
      mat.color.setHex(held && !M.holding(this.squad) ? PALETTE.magenta : PALETTE.teamTeal);
      mat.opacity = M.phase === "objective" ? 0.6 + 0.3 * Math.sin(t * (held ? 5 : 2)) : 0.25;
    }
  }

  dispose() { for (const o of this.owned) o.dispose(); }
}

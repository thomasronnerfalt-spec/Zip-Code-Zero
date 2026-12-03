import {
  BackSide, DataTexture, NearestFilter, RedFormat,
  BoxGeometry, CircleGeometry, ConeGeometry, CylinderGeometry, Group, Mesh, MeshBasicMaterial, MeshToonMaterial,
  OctahedronGeometry, RingGeometry, SphereGeometry, type ColorRepresentation, type MeshToonMaterialParameters,
} from "three";

/** Three crisp light bands for the cartoon look (shared by all character/prop toon materials). */
const gradient = (() => {
  const t = new DataTexture(new Uint8Array([110, 185, 255]), 3, 1, RedFormat);
  t.minFilter = t.magFilter = NearestFilter;
  t.needsUpdate = true;
  return t;
})();
const toon = (color: ColorRepresentation, extra: MeshToonMaterialParameters = {}) => new MeshToonMaterial({ color, gradientMap: gradient, ...extra });

const OUTLINE = new MeshBasicMaterial({ color: 0x1d1d26, side: BackSide });
/**
 * Cartoon outline ("inverted hull"): every mesh gets a slightly larger, black, back-face-only twin. Same thickness
 * (≈3.5 cm) for big and small parts. Outline meshes are named "outline" so views can skip/hide them.
 */
export function outlined<T extends Group>(g: T, thickness = 0.035): T {
  const meshes: Mesh[] = [];
  g.traverse((o) => { if ((o as Mesh).isMesh && o.name !== "outline") meshes.push(o as Mesh); });
  for (const m of meshes) {
    m.geometry.computeBoundingSphere();
    const r = Math.max(0.05, m.geometry.boundingSphere!.radius);
    const o = new Mesh(m.geometry, OUTLINE);
    o.name = "outline";
    o.scale.setScalar((r + thickness) / r);
    o.castShadow = false;
    m.add(o);
  }
  return g;
}

function shadowed<T extends Group>(g: T): T {
  g.traverse((o) => { if ((o as Mesh).isMesh) { (o as Mesh).castShadow = true; } });
  return g;
}

export type SoldierLook = "hawk" | "brick" | "ghost";

/**
 * Chunky placeholder soldier: body, head, helmet, backpack, gun. Faces +Z. Each squad role gets its own silhouette:
 * Hawk = slim with a long scoped rifle, Brick = wide with a stubby shotgun and big pack, Ghost = hooded with a pistol.
 * userData.gun is the gun mesh (for reload/recoil animation).
 */
export function makeSoldier(teamColor: ColorRepresentation, look: SoldierLook = "hawk"): Group {
  const g = new Group();
  const wide = look === "brick" ? 1.25 : look === "ghost" ? 0.9 : 1;
  const body = new Mesh(new CylinderGeometry(0.42, 0.5, 1.1, 10), toon(look === "ghost" ? 0x3a3550 : teamColor));
  body.scale.set(wide, 1, wide);
  body.position.y = 0.85;
  const belt = new Mesh(new CylinderGeometry(0.47, 0.47, 0.14, 10), toon(teamColor));
  belt.scale.set(wide, 1, wide);
  belt.position.y = 0.55;
  const legs = new Mesh(new CylinderGeometry(0.4, 0.36, 0.45, 10), toon(0x2b3445));
  legs.scale.set(wide, 1, wide);
  legs.position.y = 0.25;
  const head = new Mesh(new SphereGeometry(0.34, 14, 10), toon(0xf2c9a0));
  head.position.y = 1.68;
  g.add(body, belt, legs, head);
  if (look === "ghost") {
    const hood = new Mesh(new ConeGeometry(0.46, 0.75, 12), toon(teamColor));
    hood.position.y = 1.9;
    const visor = new Mesh(new BoxGeometry(0.5, 0.12, 0.1), toon(0x9bff6a, { emissive: 0x3fae1e, emissiveIntensity: 0.6 }));
    visor.position.set(0, 1.72, 0.3);
    g.add(hood, visor);
  } else {
    const helmet = new Mesh(new SphereGeometry(look === "brick" ? 0.42 : 0.38, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2), toon(teamColor));
    helmet.position.y = 1.74;
    g.add(helmet);
  }
  const pack = new Mesh(new BoxGeometry(look === "brick" ? 0.85 : 0.6, look === "brick" ? 0.75 : 0.6, 0.32), toon(0x3d4a35));
  pack.position.set(0, 0.95, -0.48 * wide);
  g.add(pack);
  let gun: Mesh;
  if (look === "hawk") {
    gun = new Mesh(new BoxGeometry(0.12, 0.14, 1.7), toon(0x1f232b));
    gun.position.set(0.32, 1.1, 0.75);
    const scope = new Mesh(new CylinderGeometry(0.07, 0.07, 0.4, 8), toon(0x2f80ed));
    scope.rotation.x = Math.PI / 2;
    scope.position.set(0, 0.13, -0.1);
    gun.add(scope);
  } else if (look === "brick") {
    gun = new Mesh(new BoxGeometry(0.24, 0.24, 1.0), toon(0x1f232b));
    gun.position.set(0.42, 1.0, 0.5);
  } else {
    gun = new Mesh(new BoxGeometry(0.1, 0.16, 0.5), toon(0x1f232b));
    gun.position.set(0.3, 1.05, 0.38);
  }
  g.add(gun);
  g.userData.gun = gun;
  return outlined(shadowed(g));
}

/** Placeholder alien drone: green blob with one big eye. Faces +Z. */
export function makeAlienDrone(): Group {
  const g = new Group();
  const body = new Mesh(new SphereGeometry(0.65, 14, 10), toon(0x8be04e));
  body.scale.set(1, 0.85, 1);
  body.position.y = 1.1;
  const eye = new Mesh(new SphereGeometry(0.28, 12, 8), toon(0xffffff));
  eye.position.set(0, 1.2, 0.52);
  const pupil = new Mesh(new SphereGeometry(0.13, 10, 6), toon(0x111111));
  pupil.position.set(0, 1.2, 0.76);
  const foot = new Mesh(new ConeGeometry(0.45, 0.6, 10), toon(0x5fae2e));
  foot.position.y = 0.3;
  foot.rotation.x = Math.PI;
  const antL = new Mesh(new CylinderGeometry(0.04, 0.04, 0.5, 5), toon(0x5fae2e));
  antL.position.set(-0.25, 1.75, 0);
  antL.rotation.z = 0.4;
  const antR = antL.clone();
  antR.position.x = 0.25;
  antR.rotation.z = -0.4;
  g.add(body, eye, pupil, foot, antL, antR);
  return outlined(shadowed(g));
}

/** Placeholder alien brute: hulking purple body, small head with glowing eyes, long arms, spiky back. Faces +Z. */
export function makeAlienBrute(): Group {
  const g = new Group();
  const body = new Mesh(new SphereGeometry(1.0, 14, 10), toon(0x8a4fd1));
  body.scale.set(1.1, 1.05, 0.9);
  body.position.y = 1.45;
  const belly = new Mesh(new SphereGeometry(0.75, 12, 8), toon(0xc59cf0));
  belly.scale.set(1, 0.9, 0.6);
  belly.position.set(0, 1.25, 0.45);
  const head = new Mesh(new SphereGeometry(0.42, 12, 8), toon(0x6b37ad));
  head.position.set(0, 2.45, 0.35);
  const eyeL = new Mesh(new SphereGeometry(0.1, 8, 6), toon(0xff5a3c, { emissive: 0xff3a1c, emissiveIntensity: 0.9 }));
  eyeL.position.set(-0.16, 2.52, 0.72);
  const eyeR = eyeL.clone();
  eyeR.position.x = 0.16;
  const armGeo = new CylinderGeometry(0.22, 0.32, 1.5, 8);
  const armL = new Mesh(armGeo, toon(0x6b37ad));
  armL.position.set(-1.05, 1.05, 0.25);
  armL.rotation.z = 0.25;
  const armR = new Mesh(armGeo, toon(0x6b37ad));
  armR.position.set(1.05, 1.05, 0.25);
  armR.rotation.z = -0.25;
  const fistL = new Mesh(new SphereGeometry(0.36, 10, 8), toon(0x4f2685));
  fistL.position.set(-1.2, 0.3, 0.3);
  const fistR = fistL.clone();
  fistR.position.x = 1.2;
  const legL = new Mesh(new CylinderGeometry(0.3, 0.36, 0.7, 8), toon(0x4f2685));
  legL.position.set(-0.45, 0.35, 0);
  const legR = legL.clone();
  legR.position.x = 0.45;
  g.add(body, belly, head, eyeL, eyeR, armL, armR, fistL, fistR, legL, legR);
  for (let k = 0; k < 3; k++) {
    const spike = new Mesh(new ConeGeometry(0.18, 0.6, 6), toon(0x9bff6a));
    spike.position.set(0, 2.0 - k * 0.45, -0.75 + k * 0.05);
    spike.rotation.x = -0.9;
    g.add(spike);
  }
  return outlined(shadowed(g));
}

/** Alien beacon (mission objective): base + floating crystal + pulsing ground ring. */
export interface BeaconModel {
  group: Group;
  update: (t: number) => void;
  /** progress 0..1 while being disabled, working = E held right now, disabled = done. */
  setState: (progress: number, working: boolean, disabled: boolean) => void;
}
export function makeBeacon(): BeaconModel {
  const g = new Group();
  const base = new Mesh(new CylinderGeometry(1.4, 1.8, 0.6, 8), toon(0x4b3d6e));
  base.position.y = 0.3;
  const crystal = new Mesh(new OctahedronGeometry(1.0), toon(0x9bff6a, { emissive: 0x3fae1e, emissiveIntensity: 0.8 }));
  crystal.scale.set(0.8, 1.6, 0.8);
  const ring = new Mesh(new RingGeometry(2.6, 3.0, 40), new MeshBasicMaterial({ color: 0x9bff6a, transparent: true, opacity: 0.6, depthWrite: false }));
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.09;
  // Progress arc on the ground (grows while the squad works on it).
  const arcMat = new MeshBasicMaterial({ color: 0xffd23f, transparent: true, opacity: 0.9, depthWrite: false });
  const arc = new Mesh(new RingGeometry(2.0, 2.45, 48, 1, 0, 0.001), arcMat);
  arc.rotation.x = -Math.PI / 2;
  arc.position.y = 0.21;
  g.add(base, crystal, ring, arc);
  shadowed(g);
  const cMat = crystal.material as MeshToonMaterial;
  let progress = 0, working = false, disabled = false, fall = 0;
  return {
    group: g,
    update(t) {
      if (disabled) {
        // Shut down: the crystal drops onto the base, goes dark and stops pulsing.
        fall = Math.min(1, fall + 0.03);
        crystal.position.y = 2.6 - fall * 1.6;
        crystal.rotation.z = fall * 0.6;
        cMat.emissiveIntensity = 0.8 * (1 - fall);
        cMat.color.setHex(0x55606a);
        ring.visible = false;
        arc.visible = false;
        return;
      }
      const speed = working ? 6 : 1.2;
      crystal.position.y = 2.6 + Math.sin(t * 2) * 0.25 + (working ? Math.sin(t * 40) * 0.05 : 0);
      crystal.rotation.y = t * speed;
      cMat.emissiveIntensity = 0.8 + (working ? 0.6 + Math.sin(t * 20) * 0.4 : 0);
      const rate = working ? 1.8 : 0.6;
      const s = 1 + ((t * rate) % 1) * 0.8;
      ring.scale.setScalar(s);
      (ring.material as MeshBasicMaterial).opacity = 0.7 * (1 - ((t * rate) % 1));
      arc.visible = progress > 0;
    },
    setState(p, w, d) {
      working = w;
      disabled = d;
      if (Math.abs(p - progress) > 0.004) {
        progress = p;
        arc.geometry.dispose();
        const len = Math.max(0.001, p) * Math.PI * 2; // fills clockwise from the top (as seen from above)
        arc.geometry = new RingGeometry(2.0, 2.45, 48, 1, Math.PI / 2 - len, len);
      }
    },
  };
}

/** Extraction zone: yellow ring + pole with a flag. */
export function makeExtraction(): { group: Group; update: (t: number) => void; setActive: (on: boolean) => void } {
  const g = new Group();
  const disc = new Mesh(new CircleGeometry(4, 40), new MeshBasicMaterial({ color: 0xffd23f, transparent: true, opacity: 0.22, depthWrite: false }));
  disc.rotation.x = -Math.PI / 2;
  disc.position.y = 0.08;
  const ring = new Mesh(new RingGeometry(3.7, 4.0, 40), new MeshBasicMaterial({ color: 0xffd23f }));
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.09;
  const pole = new Mesh(new CylinderGeometry(0.07, 0.07, 4.5, 6), toon(0xdddddd));
  pole.position.y = 2.25;
  const flag = new Mesh(new BoxGeometry(1.4, 0.8, 0.05), toon(0xffd23f));
  flag.position.set(0.72, 4.0, 0);
  g.add(disc, ring, pole, flag);
  pole.castShadow = flag.castShadow = true;
  let active = false;
  const discMat = disc.material as MeshBasicMaterial;
  return {
    group: g,
    update(t) {
      flag.rotation.y = Math.sin(t * 3) * 0.25;
      // Once the beacon is down the zone pulses so it's easy to find.
      discMat.opacity = active ? 0.25 + 0.15 * (0.5 + 0.5 * Math.sin(t * 4)) : 0.22;
      ring.scale.setScalar(active ? 1 + 0.04 * Math.sin(t * 4) : 1);
    },
    setActive: (on) => { active = on; },
  };
}

import {
  BoxGeometry, CircleGeometry, ConeGeometry, CylinderGeometry, Group, Mesh, MeshBasicMaterial, MeshToonMaterial,
  OctahedronGeometry, RingGeometry, SphereGeometry, type ColorRepresentation, type MeshToonMaterialParameters,
} from "three";

const toon = (color: ColorRepresentation, extra: MeshToonMaterialParameters = {}) => new MeshToonMaterial({ color, ...extra });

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
  return shadowed(g);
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
  return shadowed(g);
}

/** Alien beacon (mission objective): base + floating crystal + pulsing ground ring. */
export function makeBeacon(): { group: Group; update: (t: number) => void } {
  const g = new Group();
  const base = new Mesh(new CylinderGeometry(1.4, 1.8, 0.6, 8), toon(0x4b3d6e));
  base.position.y = 0.3;
  const crystal = new Mesh(new OctahedronGeometry(1.0), toon(0x9bff6a, { emissive: 0x3fae1e, emissiveIntensity: 0.8 }));
  crystal.scale.set(0.8, 1.6, 0.8);
  const ring = new Mesh(new RingGeometry(2.6, 3.0, 40), new MeshBasicMaterial({ color: 0x9bff6a, transparent: true, opacity: 0.6, depthWrite: false }));
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.09;
  g.add(base, crystal, ring);
  shadowed(g);
  return {
    group: g,
    update(t) {
      crystal.position.y = 2.6 + Math.sin(t * 2) * 0.25;
      crystal.rotation.y = t * 1.2;
      const s = 1 + ((t * 0.6) % 1) * 0.8;
      ring.scale.setScalar(s);
      (ring.material as MeshBasicMaterial).opacity = 0.7 * (1 - ((t * 0.6) % 1));
    },
  };
}

/** Extraction zone: yellow ring + pole with a flag. */
export function makeExtraction(): { group: Group; update: (t: number) => void } {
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
  return { group: g, update(t) { flag.rotation.y = Math.sin(t * 3) * 0.25; } };
}

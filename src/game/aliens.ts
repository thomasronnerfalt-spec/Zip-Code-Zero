import type { Level } from "../mapgen/types";
import { tuning } from "./tuning";

export type AlienKind = "drone";

/** Alien state. In M4 aliens just stand at their spawns and can be shot; AI arrives in M5. */
export interface Alien {
  id: number;
  kind: AlienKind;
  pos: { x: number; z: number };
  facing: number; // radians about +Y (Three.js rotation.y)
  hp: number;
  maxHp: number;
  radius: number;
  alive: boolean;
  /** Seconds since death (drives the dissolve), -1 while alive. */
  deadFor: number;
  /** Seconds since last hit (drives the hit flash). */
  hitFor: number;
}

export function spawnAliens(level: Level): Alien[] {
  return level.spawns.aliens.map(([x, z], i) => ({
    id: i, kind: "drone" as const, pos: { x, z },
    facing: ((Math.sin(x * 12.9898 + z * 78.233) * 43758.5453) % 1) * Math.PI * 2,
    hp: tuning.aliens.droneHp, maxHp: tuning.aliens.droneHp, radius: tuning.aliens.droneRadius,
    alive: true, deadFor: -1, hitFor: 99,
  }));
}

export function damageAlien(a: Alien, dmg: number): boolean {
  if (!a.alive) return false;
  a.hp = Math.max(0, a.hp - dmg);
  a.hitFor = 0;
  if (a.hp === 0) { a.alive = false; a.deadFor = 0; return true; }
  return false;
}

export function updateAliens(aliens: Alien[], dt: number) {
  for (const a of aliens) {
    a.hitFor += dt;
    if (!a.alive) a.deadFor += dt;
  }
}

// Weapon definitions. All names are fictional. Numbers are tuning – tweak freely.

export type WeaponId = "longbow" | "rk7" | "breacher" | "hush";

export interface WeaponDef {
  id: WeaponId;
  name: string;
  damage: number; // per pellet
  pellets: number;
  spreadRad: number; // half-angle of the random cone, standing still
  rangeM: number;
  fireInterval: number; // seconds between shots (holding the trigger repeats at this rate)
  magSize: number;
  reloadSeconds: number;
  /** Noise radius of a shot in meters (used by alien hearing in M5). */
  noiseM: number;
}

export const WEAPONS: Record<WeaponId, WeaponDef> = {
  longbow: {
    id: "longbow", name: "LB-9 Longbow rifle",
    damage: 95, pellets: 1, spreadRad: 0.004, rangeM: 70,
    fireInterval: 1.25, magSize: 5, reloadSeconds: 2.6, noiseM: 45,
  },
  rk7: {
    // Brick's assault rifle (user request 2026-12-04): automatic, mid range – hold the trigger.
    id: "rk7", name: "RK-7 Rowhouse rifle",
    damage: 15, pellets: 1, spreadRad: 0.04, rangeM: 34,
    fireInterval: 0.12, magSize: 30, reloadSeconds: 2.3, noiseM: 40,
  },
  // Brick's old shotgun – not issued any more, kept for a future pickup/loadout.
  breacher: {
    id: "breacher", name: "Breacher shotgun",
    damage: 14, pellets: 8, spreadRad: 0.13, rangeM: 16,
    fireInterval: 0.85, magSize: 6, reloadSeconds: 2.8, noiseM: 35,
  },
  hush: {
    id: "hush", name: "Hush pistol",
    damage: 30, pellets: 1, spreadRad: 0.025, rangeM: 28,
    fireInterval: 0.3, magSize: 12, reloadSeconds: 1.4, noiseM: 4,
  },
};

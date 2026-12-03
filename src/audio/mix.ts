// Pure mixing logic: where a world sound sits in the stereo field, and which music layers play.

type P = { x: number; z: number };

/**
 * Distance falloff + stereo pan for a sound at `src`, heard by the active soldier at `listener`, with the camera
 * turned by `yaw` (screen-right in world x/z is (cos yaw, -sin yaw)). Gain is 0 beyond `range`.
 */
export function spatial(listener: P, yaw: number, src: P, range: number): { gain: number; pan: number; dist: number } {
  const dx = src.x - listener.x, dz = src.z - listener.z, dist = Math.hypot(dx, dz);
  if (dist >= range) return { gain: 0, pan: 0, dist };
  const near = Math.min(1, 6 / Math.max(6, dist)); // full volume within 6 m, then ~1/d
  const edge = 1 - Math.max(0, (dist - range * 0.6) / (range * 0.4)); // fade out over the last 40 % of the range
  const pan = dist < 1 ? 0 : Math.max(-1, Math.min(1, ((dx * Math.cos(yaw) - dz * Math.sin(yaw)) / dist) * 0.8));
  return { gain: Math.max(0, near * edge), pan, dist };
}

export type Threat = "hidden" | "suspicious" | "alert";
export type MusicScene = "off" | "menu" | "game";
export interface LayerGains { menu: number; explore: number; tension: number; combat: number }

/**
 * Adaptive music: explore always under the game; tension joins when anything is suspicious; combat on alert.
 * After the last alert, combat drops at once but tension lingers `cooldownSeconds` (the "cooldown" layer).
 */
export class MusicDirector {
  private sinceAlert = 1e9;
  constructor(private readonly cooldownSeconds = 10) {}

  update(dt: number, scene: MusicScene, threat: Threat): LayerGains {
    if (scene !== "game") {
      this.sinceAlert = 1e9;
      return { menu: scene === "menu" ? 1 : 0, explore: 0, tension: 0, combat: 0 };
    }
    this.sinceAlert = threat === "alert" ? 0 : this.sinceAlert + dt;
    const combat = threat === "alert" ? 1 : 0;
    const tension = threat !== "hidden" || this.sinceAlert < this.cooldownSeconds ? 1 : 0;
    return { menu: 0, explore: combat ? 0.6 : 1, tension, combat };
  }
}

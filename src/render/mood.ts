// AA art pass, step 5 (docs/aa-art-plan.md): lighting moods. Render only – the sim never sees the mood, so replays
// and bots are unchanged; a level's mood follows from its seed and place (same link → same mood), `?mood=` overrides.
import { Color, MeshToonMaterial } from "three";

export type MoodId = "day" | "golden" | "overcast" | "dusk";

export interface Mood {
  id: MoodId;
  /** Sun colour, intensity and offset from the view point (x, height, z) – lower height = longer shadows. */
  sun: number; sunI: number; sunOff: [number, number, number];
  hemiSky: number; hemiGround: number; hemiI: number;
  amb: number; ambI: number;
  /** Sky at the zenith and at the horizon (also the fog colour). */
  zenith: number; horizon: number; fogNear: number; fogFar: number;
  /** 0 day … 1 night: lit windows, lamp glow. */
  night: number;
  /** Cloud shadows drifting over the ground (0 = none). */
  clouds: number;
  shadowStrength: number;
}

export const MOODS: Record<MoodId, Mood> = {
  day: {
    id: "day", sun: 0xfff4e0, sunI: 1.7, sunOff: [60, 120, 35], hemiSky: 0xffffff, hemiGround: 0x8a9a6a, hemiI: 0.95, amb: 0xffffff, ambI: 0.25,
    zenith: 0x8ec9e8, horizon: 0xcfe9f3, fogNear: 220, fogFar: 700, night: 0, clouds: 0.13, shadowStrength: 1,
  },
  golden: {
    id: "golden", sun: 0xffd29a, sunI: 2.1, sunOff: [70, 70, 85], hemiSky: 0xfff0dc, hemiGround: 0x9a9070, hemiI: 1.05, amb: 0xfff0dc, ambI: 0.3,
    zenith: 0x9fbfdc, horizon: 0xf6d6ae, fogNear: 200, fogFar: 650, night: 0.08, clouds: 0.1, shadowStrength: 1,
  },
  overcast: {
    id: "overcast", sun: 0xeef2f6, sunI: 0.75, sunOff: [40, 140, 25], hemiSky: 0xf2f5f8, hemiGround: 0x9aa08e, hemiI: 1.45, amb: 0xffffff, ambI: 0.35,
    zenith: 0xb8c4cf, horizon: 0xdfe4e8, fogNear: 160, fogFar: 560, night: 0.12, clouds: 0, shadowStrength: 0.5,
  },
  dusk: {
    id: "dusk", sun: 0xffa36e, sunI: 0.9, sunOff: [-90, 45, 60], hemiSky: 0x8fa3d8, hemiGround: 0x4a4658, hemiI: 1.0, amb: 0x9aa6d6, ambI: 0.35,
    zenith: 0x3b4a7a, horizon: 0xe8a07a, fogNear: 170, fogFar: 600, night: 1, clouds: 0, shadowStrength: 0.8,
  },
};

const WEIGHTS: [MoodId, number][] = [["day", 0.4], ["golden", 0.3], ["overcast", 0.15], ["dusk", 0.15]];

/** Mood for a level: `?mood=` wins, else a stable pick from the seed and place. */
export function pickMood(seed: number, lat: number, lon: number, override?: string | null): Mood {
  if (override && override in MOODS) return MOODS[override as MoodId];
  let h = Math.imul(Math.round(lat * 1000) ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(Math.round(lon * 1000) + seed * 7919, 0xc2b2ae35);
  h ^= h >>> 15; h = Math.imul(h, 0x2c1b3c6d); h ^= h >>> 13;
  let r = (h >>> 0) / 4294967296;
  for (const [id, w] of WEIGHTS) { if (r < w) return MOODS[id]; r -= w; }
  return MOODS.day;
}

/** Shared uniforms the level materials read (lamp glow strength, cloud shadows, time). */
export const moodUniforms = { uLamp: { value: 0 }, uCloud: { value: 0 }, uTime: { value: 0 } };

/** Lamp bulbs / lamp discs: glow warm when the mood is dark (no bloom – that stays for the alien glow). */
export function lampMaterial(color: number): MeshToonMaterial {
  const m = new MeshToonMaterial({ color, emissive: new Color(0xffd28a) });
  m.onBeforeCompile = (s) => {
    s.uniforms.uLamp = moodUniforms.uLamp;
    s.fragmentShader = s.fragmentShader
      .replace("#include <common>", "#include <common>\nuniform float uLamp;")
      .replace("vec3 totalEmissiveRadiance = emissive;", "vec3 totalEmissiveRadiance = emissive * uLamp * 1.4;");
  };
  m.customProgramCacheKey = () => "aa-lamp";
  return m;
}

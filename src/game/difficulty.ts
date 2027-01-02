// Player-picked difficulty (start screen / ?diff=). Scales the aliens only – the squad, the map and the missions stay
// the same, so the same place and seed is the same puzzle on every level. Part of the sim (and of replays).
import { tuning } from "./tuning";

export const DIFFICULTIES = ["easy", "normal", "hard"] as const;
export type Difficulty = (typeof DIFFICULTIES)[number];
export interface DifficultyMods { alienHp: number; alienDamage: number; detect: number }

export const isDifficulty = (v: unknown): v is Difficulty => typeof v === "string" && (DIFFICULTIES as readonly string[]).includes(v);
export const difficultyMods = (d: Difficulty = "normal"): DifficultyMods => tuning.difficulty[d];
export const DIFFICULTY_LABEL: Record<Difficulty, string> = { easy: "Easy", normal: "Normal", hard: "Hard" };

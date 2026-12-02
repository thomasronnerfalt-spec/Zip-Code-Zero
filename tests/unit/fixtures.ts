import { readFileSync, readdirSync } from "node:fs";
import type { OverpassResponse } from "../../src/mapgen/types";

export type Fixture = OverpassResponse & { meta: { lat: number; lon: number; sizeM: number } };
export const fixtureNames = readdirSync("fixtures").filter((f) => f.endsWith(".json")).map((f) => f.replace(/\.json$/, ""));
export const loadFixture = (name: string): Fixture => JSON.parse(readFileSync(`fixtures/${name}.json`, "utf8"));

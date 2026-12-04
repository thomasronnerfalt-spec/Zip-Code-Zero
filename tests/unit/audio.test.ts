import { describe, expect, it } from "vitest";
import { MUSIC_LOOP_SECONDS, SOUNDS, type SoundDef } from "../../src/audio/manifest";
import { MusicDirector, spatial } from "../../src/audio/mix";

describe("sound manifest (synthesized placeholders)", () => {
  const sr = 22050;
  it("every sound renders to finite, non-silent, non-clipping samples", () => {
    for (const [id, def] of Object.entries(SOUNDS) as [string, SoundDef][]) {
      const ch = def.synth(sr);
      expect(ch.length, id).toBeGreaterThanOrEqual(1);
      let peak = 0;
      for (const c of ch) {
        expect(c.length, id).toBeGreaterThan(sr * 0.01);
        let finite = true;
        for (const v of c) { if (!Number.isFinite(v)) finite = false; else if (Math.abs(v) > peak) peak = Math.abs(v); }
        expect(finite, id).toBe(true);
      }
      expect(peak, id).toBeGreaterThan(0.05);
      expect(peak, id).toBeLessThanOrEqual(1);
    }
  });

  it("synthesis is fast enough to run in the browser (all sounds < 5 s at 48 kHz)", () => {
    const t0 = performance.now();
    for (const def of Object.values(SOUNDS) as SoundDef[]) def.synth(48000);
    expect(performance.now() - t0).toBeLessThan(5000); // wall-clock guard against big regressions; ~2–3.5 s here depending on machine load
  });

  it("music layers share one loop length (so they stay in sync)", () => {
    for (const id of ["mus.menu", "mus.explore", "mus.tension", "mus.combat"] as const) {
      const ch = SOUNDS[id].synth(sr);
      expect(ch).toHaveLength(2);
      expect(ch[0]!.length / sr).toBeCloseTo(MUSIC_LOOP_SECONDS, 3);
      expect(SOUNDS[id].loop).toBe(true);
    }
  });

  it("positional sounds have a range", () => {
    for (const id of ["wpn.longbow", "wpn.hush", "drone.shriek", "brute.step", "sq.explosion"] as const) expect(SOUNDS[id].range).toBeGreaterThan(0);
    expect(SOUNDS["wpn.longbow"].range).toBeGreaterThan(SOUNDS["wpn.hush"].range);
  });
});

describe("spatial mix", () => {
  it("full volume close by, silent out of range, fading in between", () => {
    const L = { x: 0, z: 0 };
    expect(spatial(L, 0, { x: 2, z: 0 }, 50).gain).toBe(1);
    expect(spatial(L, 0, { x: 60, z: 0 }, 50).gain).toBe(0);
    const mid = spatial(L, 0, { x: 25, z: 0 }, 50).gain, far = spatial(L, 0, { x: 45, z: 0 }, 50).gain;
    expect(mid).toBeGreaterThan(far);
    expect(far).toBeGreaterThan(0);
  });

  it("pans to the side the sound is on screen (follows the camera yaw)", () => {
    const L = { x: 0, z: 0 };
    expect(spatial(L, 0, { x: 10, z: 0 }, 50).pan).toBeGreaterThan(0.5); // east = right at yaw 0
    expect(spatial(L, 0, { x: -10, z: 0 }, 50).pan).toBeLessThan(-0.5);
    expect(Math.abs(spatial(L, 0, { x: 0, z: -10 }, 50).pan)).toBeLessThan(1e-9); // straight ahead
    expect(spatial(L, Math.PI, { x: 10, z: 0 }, 50).pan).toBeLessThan(-0.5); // camera turned around
  });
});

describe("adaptive music", () => {
  it("explore → tension → combat, then tension lingers 10 s after the alert", () => {
    const m = new MusicDirector(10);
    expect(m.update(0.1, "menu", "hidden")).toEqual({ menu: 1, explore: 0, tension: 0, combat: 0 });
    expect(m.update(0.1, "game", "hidden")).toMatchObject({ explore: 1, tension: 0, combat: 0 });
    expect(m.update(0.1, "game", "suspicious")).toMatchObject({ tension: 1, combat: 0 });
    expect(m.update(0.1, "game", "alert")).toMatchObject({ tension: 1, combat: 1 });
    expect(m.update(5, "game", "hidden")).toMatchObject({ tension: 1, combat: 0 });
    expect(m.update(6, "game", "hidden")).toMatchObject({ tension: 0, combat: 0, explore: 1 });
    expect(m.update(0.1, "off", "alert")).toEqual({ menu: 0, explore: 0, tension: 0, combat: 0 });
  });
});

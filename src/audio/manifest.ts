import { buf, declick, echo, lowpass, midi, noise, normalize, tone, type Channels } from "./synth";

// Every sound in the game, by id. Each entry is synthesized in code today (see synth.ts). To replace one with a
// real recording, add `url: "audio/<file>.ogg"` (file in public/audio/, licence in assets/audio/CREDITS.md) –
// the engine loads the file instead of the synth, no other code changes.

export type Bus = "music" | "sfx" | "ambience" | "ui";

export interface SoundDef {
  bus: Bus;
  /** Base volume 0..1. */
  gain?: number;
  /** Positional sounds: audible up to this many meters from the active soldier. */
  range?: number;
  loop?: boolean;
  url?: string;
  synth: (sr: number) => Channels;
}

const mono = (f: (x: Float32Array, sr: number) => void, seconds: number, peak = 0.9) => (sr: number): Channels => {
  const x = buf(sr, seconds);
  f(x, sr);
  return [declick(normalize(x, peak), sr)];
};

/** Seamless loop (no declick at the seam; sounds wrap around the end). */
const loopMono = (f: (x: Float32Array, sr: number) => void, seconds: number, peak = 0.8) => (sr: number): Channels => {
  const x = buf(sr, seconds);
  f(x, sr);
  return [normalize(x, peak)];
};

// ---------------------------------------------------------------- music (A minor, 90 BPM, 4 bars = 10.667 s)
export const BPM = 90;
const BEAT = 60 / BPM, BAR = BEAT * 4, LOOP = BAR * 4;
const CHORDS = [[57, 60, 64], [53, 57, 60], [50, 53, 57], [52, 56, 59]]; // Am F Dm E
const ROOTS = [45, 41, 38, 40];

const stereoLoop = (f: (x: Float32Array, sr: number, side: number) => void, peak: number) => (sr: number): Channels =>
  [-1, 1].map((side) => { const x = buf(sr, LOOP); f(x, sr, side); return normalize(x, peak); });

const pad = (octave: number, vol: number) => (x: Float32Array, sr: number, side: number) => {
  CHORDS.forEach((ch, b) => {
    for (const n of [...ch, ROOTS[b]! + 12]) {
      const f = midi(n + octave * 12) * Math.pow(2, (side * 5) / 1200); // ±5 cents for width
      tone(x, sr, { at: b * BAR, dur: BAR + 1.2, f0: f, wave: "tri", vol, attack: 0.9, decay: BAR * 3, wrap: true });
      tone(x, sr, { at: b * BAR, dur: BAR + 1.2, f0: f * 2, wave: "sine", vol: vol * 0.25, attack: 1.2, decay: BAR * 3, wrap: true });
    }
  });
  lowpass(x, sr, 1600);
};

const music = {
  "mus.explore": { bus: "music", gain: 0.55, loop: true, synth: stereoLoop((x, sr, s) => {
    pad(0, 0.16)(x, sr, s);
    // eerie high note now and then
    tone(x, sr, { at: BAR * 1.5, dur: 3, f0: midi(76), wave: "sine", vol: 0.05, attack: 1.2, decay: 2.5, wrap: true });
    noise(x, sr, { dur: LOOP, lp: 300, vol: 0.02, wrap: true, seed: 3 });
  }, 0.5) },
  "mus.menu": { bus: "music", gain: 0.5, loop: true, synth: stereoLoop((x, sr, s) => {
    pad(1, 0.12)(x, sr, s);
    let k = 0;
    for (let b = 0; b < 4; b++) for (let i = 0; i < 8; i++, k++) {
      const n = CHORDS[b]![(k * 7 + (s > 0 ? 1 : 0)) % 3]! + 24;
      if ((k * 5) % 3 === 0) continue;
      tone(x, sr, { at: b * BAR + i * BEAT / 2, dur: 1.6, f0: midi(n), wave: "sine", vol: 0.09, attack: 0.004, decay: 1.4, wrap: true });
    }
  }, 0.5) },
  "mus.tension": { bus: "music", gain: 0.6, loop: true, synth: stereoLoop((x, sr, s) => {
    for (let b = 0; b < 4; b++) for (let i = 0; i < 8; i++) {
      tone(x, sr, { at: b * BAR + i * BEAT / 2, dur: 0.28, f0: midi(ROOTS[b]!), wave: "square", vol: i % 2 ? 0.12 : 0.18, attack: 0.004, decay: 0.24, wrap: true });
    }
    lowpass(x, sr, 500);
    for (let i = 0; i < 64; i++) {
      if (s > 0 ? i % 2 === 0 : i % 4 === 1) noise(x, sr, { at: (i * BEAT) / 4, dur: 0.04, hp: 6000, vol: i % 4 === 2 ? 0.08 : 0.04, decay: 0.03, seed: i + 11, wrap: true });
    }
  }, 0.55) },
  "mus.combat": { bus: "music", gain: 0.6, loop: true, synth: stereoLoop((x, sr, s) => {
    for (let i = 0; i < 16; i++) {
      tone(x, sr, { at: i * BEAT, dur: 0.3, f0: 150, f1: 42, wave: "sine", vol: 0.7, attack: 0.002, decay: 0.28, wrap: true }); // kick
      if (i % 2 === 1) {
        noise(x, sr, { at: i * BEAT, dur: 0.2, hp: 1200, lp: 7000, vol: 0.35, decay: 0.18, seed: i, wrap: true }); // snare
        tone(x, sr, { at: i * BEAT, dur: 0.1, f0: 210, f1: 160, wave: "tri", vol: 0.2, decay: 0.09, wrap: true });
      }
    }
    const bass = buf(sr, LOOP);
    for (let b = 0; b < 4; b++) for (let i = 0; i < 16; i++) {
      const n = ROOTS[b]! + ([0, 12, 0, 7][i % 4]!);
      tone(bass, sr, { at: b * BAR + (i * BEAT) / 4, dur: 0.16, f0: midi(n), wave: "saw", vol: 0.22, attack: 0.003, decay: 0.15, wrap: true });
    }
    lowpass(bass, sr, 900);
    for (let i = 0; i < x.length; i++) x[i]! += bass[i]!;
    for (let i = 0; i < 32; i++) noise(x, sr, { at: (i * BEAT) / 2 + (s > 0 ? 0.01 : 0), dur: 0.05, hp: 7000, vol: 0.06, decay: 0.04, seed: 40 + i, wrap: true });
    CHORDS.forEach((ch, b) => ch.forEach((n) => tone(x, sr, { at: b * BAR, dur: 0.5, f0: midi(n + 12), wave: "saw", vol: 0.05, decay: 0.45, wrap: true })));
  }, 0.6) },
} satisfies Record<string, SoundDef>;

const stingers = {
  "sting.spotted": { bus: "music", gain: 0.6, synth: mono((x, sr) => {
    for (const n of [69, 70, 75]) tone(x, sr, { dur: 0.7, f0: midi(n), wave: "saw", vol: 0.3, attack: 0.003, decay: 0.6 });
    noise(x, sr, { dur: 0.25, lp: 3000, vol: 0.4, decay: 0.2 });
    lowpass(x, sr, 3500);
  }, 0.8) },
  "sting.objective": { bus: "music", gain: 0.6, synth: mono((x, sr) => {
    [69, 72, 76, 81].forEach((n, i) => tone(x, sr, { at: i * 0.11, dur: 0.9, f0: midi(n), wave: "tri", vol: 0.4, decay: 0.8 }));
  }, 0.8) },
  "sting.down": { bus: "music", gain: 0.6, synth: mono((x, sr) => {
    tone(x, sr, { dur: 1.4, f0: midi(57), f1: midi(45), wave: "tri", vol: 0.6, attack: 0.01, decay: 1.3 });
    tone(x, sr, { dur: 1.4, f0: midi(60), f1: midi(48), wave: "sine", vol: 0.3, attack: 0.01, decay: 1.3 });
  }, 0.8) },
  "sting.victory": { bus: "music", gain: 0.7, synth: mono((x, sr) => {
    [60, 64, 67, 72].forEach((n, i) => tone(x, sr, { at: i * 0.14, dur: 1.8, f0: midi(n), wave: "tri", vol: 0.35, decay: 1.6 }));
    [72, 76, 79].forEach((n) => tone(x, sr, { at: 0.6, dur: 1.8, f0: midi(n), wave: "sine", vol: 0.2, attack: 0.05, decay: 1.6 }));
  }, 0.85) },
  "sting.defeat": { bus: "music", gain: 0.7, synth: mono((x, sr) => {
    [64, 60, 57, 52].forEach((n, i) => tone(x, sr, { at: i * 0.3, dur: 1.4, f0: midi(n), wave: "tri", vol: 0.4, decay: 1.2 }));
    lowpass(x, sr, 1800);
  }, 0.85) },
} satisfies Record<string, SoundDef>;

// ---------------------------------------------------------------- globe intro
const globe = {
  "globe.space": { bus: "ambience", gain: 0.5, loop: true, synth: loopMono((x, sr) => {
    for (let i = 0; i < x.length; i++) {
      const t = i / sr;
      x[i] = (Math.sin(t * 55 * Math.PI * 2) * 0.5 + Math.sin(t * 82.5 * Math.PI * 2) * 0.3) * (0.7 + 0.3 * Math.sin(t * 0.25 * Math.PI * 2));
    }
    noise(x, sr, { dur: 8, lp: 250, vol: 0.15, wrap: true });
  }, 8, 0.5) },
  "globe.whoosh": { bus: "sfx", gain: 0.6, synth: mono((x, sr) => noise(x, sr, { dur: 3.6, lp: 250, lpEnd: 5000, attack: 2.6, decay: 1, vol: 1 }), 3.6, 0.8) },
  "globe.land": { bus: "sfx", gain: 0.8, synth: mono((x, sr) => {
    tone(x, sr, { dur: 0.9, f0: 95, f1: 32, vol: 1, decay: 0.85 });
    noise(x, sr, { dur: 0.7, lp: 500, vol: 0.6, decay: 0.6 });
  }, 0.9) },
  "globe.shipHum": { bus: "ambience", gain: 0.5, loop: true, synth: loopMono((x, sr) => {
    for (let i = 0; i < x.length; i++) {
      const t = i / sr;
      x[i] = (((t * 55) % 1) * 2 - 1) * 0.4 * (0.75 + 0.25 * Math.sin(t * 3 * Math.PI * 2)) + Math.sin(t * 110 * Math.PI * 2) * 0.3;
    }
    lowpass(x, sr, 600);
  }, 4) },
} satisfies Record<string, SoundDef>;

// ---------------------------------------------------------------- city ambience
const ambience = {
  "amb.wind": { bus: "ambience", gain: 0.45, loop: true, synth: loopMono((x, sr) => {
    noise(x, sr, { dur: 8, lp: 420, vol: 1, wrap: true, seed: 5 });
    for (let i = 0; i < x.length; i++) x[i]! *= 0.55 + 0.45 * Math.sin((i / sr) * 0.25 * Math.PI * 2) ** 2;
  }, 8) },
  "amb.water": { bus: "ambience", gain: 0.35, loop: true, synth: loopMono((x, sr) => {
    noise(x, sr, { dur: 6, lp: 900, hp: 150, vol: 1, wrap: true, seed: 9 });
    for (let i = 0; i < x.length; i++) x[i]! *= 0.5 + 0.5 * Math.abs(Math.sin((i / sr) * 0.5 * Math.PI * 2 + Math.sin((i / sr) * 1.5 * Math.PI * 2)));
  }, 6) },
  "amb.alarm": { bus: "ambience", gain: 0.25, synth: mono((x, sr) => {
    for (let i = 0; i < 12; i++) tone(x, sr, { at: i * 0.25, dur: 0.24, f0: i % 2 ? 700 : 920, wave: "square", vol: 0.5, attack: 0.01, decay: 1 });
    lowpass(x, sr, 1800);
    echo(x, sr, 0.21, 0.5);
  }, 3.6) },
  "amb.siren": { bus: "ambience", gain: 0.22, synth: mono((x, sr) => {
    let ph = 0;
    for (let i = 0; i < x.length; i++) {
      const t = i / sr, f = 850 + 250 * Math.sin(t * Math.PI * 2 / 1.6);
      ph += f / sr;
      x[i] = Math.sin(ph * Math.PI * 2) * Math.min(1, t / 1.5) * Math.min(1, (x.length / sr - t) / 1.5);
    }
    lowpass(x, sr, 1500);
    echo(x, sr, 0.33, 0.4);
  }, 6) },
  "amb.creak": { bus: "ambience", gain: 0.3, range: 60, synth: mono((x, sr) => {
    tone(x, sr, { dur: 1.0, f0: 240, f1: 420, wave: "saw", vol: 0.5, attack: 0.15, decay: 0.8 });
    lowpass(x, sr, 1200);
  }, 1.0) },
  "amb.birds": { bus: "ambience", gain: 0.3, synth: mono((x, sr) => {
    for (let i = 0; i < 6; i++) tone(x, sr, { at: i * 0.13 + (i > 2 ? 0.4 : 0), dur: 0.08, f0: 3000 + i * 150, f1: 4400, vol: 0.5, decay: 0.07 });
  }, 1.4) },
  "amb.radio": { bus: "ambience", gain: 0.15, range: 50, synth: mono((x, sr) => {
    noise(x, sr, { dur: 2.2, hp: 700, lp: 2600, vol: 0.4 });
    for (let i = 0; i < 10; i++) tone(x, sr, { at: i * 0.2, dur: 0.15, f0: 180 + (i * 37) % 120, wave: "square", vol: 0.25, decay: 0.14 });
    lowpass(x, sr, 2400);
  }, 2.2) },
} satisfies Record<string, SoundDef>;

// ---------------------------------------------------------------- aliens, mission
const aliens = {
  "alien.beaconHum": { bus: "sfx", gain: 0.5, range: 40, loop: true, synth: loopMono((x, sr) => {
    for (let i = 0; i < x.length; i++) {
      const t = i / sr;
      x[i] = (Math.sin(t * 110 * Math.PI * 2) + 0.6 * Math.sin(t * 165 * Math.PI * 2)) * (0.6 + 0.4 * Math.sin(t * 4 * Math.PI * 2));
    }
  }, 2) },
  "mission.work": { bus: "sfx", gain: 0.45, loop: true, synth: loopMono((x, sr) => {
    for (let i = 0; i < x.length; i++) {
      const t = i / sr;
      x[i] = ((t * 220) % 1 < 0.5 ? 0.5 : -0.5) * (0.6 + 0.4 * Math.sin(t * 8 * Math.PI * 2)) + Math.sin(t * 330 * Math.PI * 2) * 0.3;
    }
    lowpass(x, sr, 1400);
  }, 1) },
  "mission.beaconDown": { bus: "sfx", gain: 0.8, synth: mono((x, sr) => {
    tone(x, sr, { dur: 1.6, f0: 420, f1: 38, wave: "saw", vol: 0.6, decay: 1.5 });
    noise(x, sr, { dur: 1.2, lp: 2000, lpEnd: 200, vol: 0.5, decay: 1.1 });
    lowpass(x, sr, 2500);
  }, 1.6) },
  "mission.extract": { bus: "sfx", gain: 0.6, synth: mono((x, sr) => {
    [72, 76, 79].forEach((n, i) => tone(x, sr, { at: i * 0.08, dur: 0.6, f0: midi(n), wave: "sine", vol: 0.5, decay: 0.55 }));
  }, 0.8) },
  "drone.chirp": { bus: "sfx", gain: 0.5, range: 35, synth: mono((x, sr) => {
    tone(x, sr, { dur: 0.06, f0: 2300, f1: 3300, vol: 0.6, decay: 0.05 });
    tone(x, sr, { at: 0.1, dur: 0.06, f0: 2600, f1: 3100, vol: 0.5, decay: 0.05 });
  }, 0.2) },
  "drone.step": { bus: "sfx", gain: 0.25, range: 18, synth: mono((x, sr) => noise(x, sr, { dur: 0.04, hp: 2500, vol: 1, decay: 0.03 }), 0.05) },
  "drone.query": { bus: "sfx", gain: 0.6, range: 40, synth: mono((x, sr) => tone(x, sr, { dur: 0.3, f0: 850, f1: 1600, wave: "tri", vol: 0.7, attack: 0.02, decay: 0.28 }), 0.32) },
  "drone.shriek": { bus: "sfx", gain: 0.75, range: 70, synth: mono((x, sr) => {
    tone(x, sr, { dur: 0.7, f0: 1200, f1: 2700, wave: "saw", vol: 0.5, attack: 0.02, decay: 0.65 });
    tone(x, sr, { dur: 0.7, f0: 1260, f1: 2500, wave: "square", vol: 0.3, attack: 0.02, decay: 0.65 });
    lowpass(x, sr, 5000);
    echo(x, sr, 0.17, 0.45);
  }, 1.0) },
  "drone.shot": { bus: "sfx", gain: 0.55, range: 60, synth: mono((x, sr) => {
    tone(x, sr, { dur: 0.2, f0: 1500, f1: 260, wave: "square", vol: 0.6, decay: 0.18 });
    noise(x, sr, { dur: 0.08, hp: 2000, vol: 0.3, decay: 0.07 });
    lowpass(x, sr, 4000);
  }, 0.22) },
  "alien.hit": { bus: "sfx", gain: 0.5, range: 40, synth: mono((x, sr) => {
    noise(x, sr, { dur: 0.14, lp: 1200, vol: 0.8, decay: 0.12 });
    tone(x, sr, { dur: 0.14, f0: 320, f1: 110, vol: 0.5, decay: 0.12 });
  }, 0.15) },
  "alien.death": { bus: "sfx", gain: 0.6, range: 50, synth: mono((x, sr) => {
    noise(x, sr, { dur: 1.0, lp: 3500, lpEnd: 180, vol: 0.6, attack: 0.02, decay: 0.9 });
    tone(x, sr, { dur: 0.9, f0: 650, f1: 70, vol: 0.5, decay: 0.85 });
  }, 1.0) },
  "brute.growl": { bus: "sfx", gain: 0.55, range: 30, synth: mono((x, sr) => {
    let ph = 0;
    for (let i = 0; i < x.length; i++) { const t = i / sr; ph += (68 + 6 * Math.sin(t * 9 * Math.PI * 2)) / sr; x[i] = ((ph % 1) * 2 - 1) * Math.min(1, t / 0.2) * Math.min(1, (1.2 - t) / 0.4); }
    lowpass(x, sr, 380);
  }, 1.2) },
  "brute.step": { bus: "sfx", gain: 0.5, range: 30, synth: mono((x, sr) => {
    tone(x, sr, { dur: 0.2, f0: 85, f1: 38, vol: 1, decay: 0.18 });
    noise(x, sr, { dur: 0.12, lp: 250, vol: 0.5, decay: 0.1 });
  }, 0.2) },
  "brute.grunt": { bus: "sfx", gain: 0.6, range: 35, synth: mono((x, sr) => { tone(x, sr, { dur: 0.4, f0: 115, f1: 85, wave: "saw", vol: 1, attack: 0.03, decay: 0.35 }); lowpass(x, sr, 500); }, 0.4) },
  "brute.roar": { bus: "sfx", gain: 0.85, range: 70, synth: mono((x, sr) => {
    tone(x, sr, { dur: 1.4, f0: 95, f1: 60, wave: "saw", vol: 0.7, attack: 0.08, decay: 1.3 });
    tone(x, sr, { dur: 1.4, f0: 150, f1: 110, wave: "square", vol: 0.25, attack: 0.08, decay: 1.3 });
    noise(x, sr, { dur: 1.3, lp: 900, vol: 0.5, attack: 0.1, decay: 1.2 });
    lowpass(x, sr, 1100);
    echo(x, sr, 0.23, 0.35);
  }, 1.5) },
  "brute.smash": { bus: "sfx", gain: 0.8, range: 45, synth: mono((x, sr) => {
    noise(x, sr, { dur: 0.45, lp: 900, vol: 0.8, decay: 0.4 });
    tone(x, sr, { dur: 0.5, f0: 130, f1: 40, vol: 1, decay: 0.45 });
  }, 0.5) },
} satisfies Record<string, SoundDef>;

// ---------------------------------------------------------------- squad
const squad = {
  "wpn.longbow": { bus: "sfx", gain: 0.9, range: 140, synth: mono((x, sr) => {
    noise(x, sr, { dur: 0.07, hp: 400, vol: 1, decay: 0.06 });
    tone(x, sr, { dur: 0.14, f0: 900, f1: 110, wave: "saw", vol: 0.5, decay: 0.12 });
    noise(x, sr, { at: 0.04, dur: 0.9, lp: 700, vol: 0.25, decay: 0.85 });
    echo(x, sr, 0.19, 0.5);
  }, 1.2) },
  "wpn.breacher": { bus: "sfx", gain: 0.9, range: 110, synth: mono((x, sr) => {
    noise(x, sr, { dur: 0.5, lp: 2600, lpEnd: 280, vol: 1, decay: 0.45 });
    tone(x, sr, { dur: 0.32, f0: 130, f1: 42, vol: 0.9, decay: 0.3 });
  }, 0.55) },
  "wpn.rk7": { bus: "sfx", gain: 0.7, range: 100, synth: mono((x, sr) => {
    noise(x, sr, { dur: 0.09, hp: 300, lp: 4200, lpEnd: 900, vol: 1, decay: 0.08 });
    tone(x, sr, { dur: 0.07, f0: 220, f1: 70, vol: 0.8, decay: 0.065 });
  }, 0.12) },
  "wpn.hush": { bus: "sfx", gain: 0.55, range: 25, synth: mono((x, sr) => {
    noise(x, sr, { dur: 0.08, hp: 1200, lp: 5000, vol: 0.8, decay: 0.07 });
    tone(x, sr, { dur: 0.05, f0: 420, f1: 190, vol: 0.4, decay: 0.05 });
  }, 0.1) },
  "wpn.reload": { bus: "sfx", gain: 0.45, range: 20, synth: mono((x, sr) => {
    noise(x, sr, { dur: 0.03, hp: 2500, vol: 1, decay: 0.025 });
    noise(x, sr, { at: 0.28, dur: 0.04, hp: 1800, vol: 0.9, decay: 0.035, seed: 3 });
    tone(x, sr, { at: 0.55, dur: 0.03, f0: 2100, vol: 0.6, decay: 0.025 });
    noise(x, sr, { at: 0.56, dur: 0.03, hp: 3000, vol: 0.8, decay: 0.025, seed: 5 });
  }, 0.62) },
  "wpn.empty": { bus: "sfx", gain: 0.4, range: 15, synth: mono((x, sr) => { noise(x, sr, { dur: 0.015, hp: 4000, vol: 1 }); tone(x, sr, { dur: 0.012, f0: 3100, vol: 0.5 }); }, 0.03) },
  "sq.step": { bus: "sfx", gain: 0.28, range: 20, synth: mono((x, sr) => noise(x, sr, { dur: 0.06, hp: 200, lp: 1600, vol: 1, decay: 0.05 }), 0.07) },
  "sq.stepGrass": { bus: "sfx", gain: 0.22, range: 18, synth: mono((x, sr) => noise(x, sr, { dur: 0.09, hp: 400, lp: 950, vol: 1, decay: 0.08, seed: 13 }), 0.1) },
  "sq.stepCrouch": { bus: "sfx", gain: 0.1, range: 8, synth: mono((x, sr) => noise(x, sr, { dur: 0.05, lp: 600, vol: 1, decay: 0.045, seed: 17 }), 0.06) },
  "sq.takedown": { bus: "sfx", gain: 0.6, range: 25, synth: mono((x, sr) => { tone(x, sr, { dur: 0.16, f0: 160, f1: 60, vol: 1, decay: 0.15 }); noise(x, sr, { dur: 0.1, lp: 700, vol: 0.6, decay: 0.09 }); }, 0.18) },
  "sq.throw": { bus: "sfx", gain: 0.4, range: 25, synth: mono((x, sr) => noise(x, sr, { dur: 0.28, lp: 2200, lpEnd: 600, attack: 0.08, decay: 0.2, vol: 1 }), 0.3) },
  "sq.beep": { bus: "sfx", gain: 0.5, range: 40, synth: mono((x, sr) => { tone(x, sr, { dur: 0.1, f0: 1650, wave: "square", vol: 0.6, attack: 0.002, decay: 1 }); lowpass(x, sr, 4500); }, 0.11) },
  "sq.arm": { bus: "sfx", gain: 0.5, range: 30, synth: mono((x, sr) => { tone(x, sr, { dur: 0.06, f0: 1000, vol: 0.6 }); tone(x, sr, { at: 0.08, dur: 0.06, f0: 1450, vol: 0.6 }); }, 0.15) },
  "sq.explosion": { bus: "sfx", gain: 1, range: 200, synth: mono((x, sr) => {
    noise(x, sr, { dur: 1.8, lp: 3200, lpEnd: 140, vol: 1, decay: 1.6 });
    tone(x, sr, { dur: 1.1, f0: 85, f1: 28, vol: 1, decay: 1.0 });
    echo(x, sr, 0.27, 0.35);
  }, 2.0) },
  "sq.hurt": { bus: "sfx", gain: 0.55, range: 30, synth: mono((x, sr) => { tone(x, sr, { dur: 0.16, f0: 310, f1: 180, wave: "tri", vol: 0.8, decay: 0.15 }); noise(x, sr, { dur: 0.08, lp: 1100, vol: 0.5, decay: 0.07 }); }, 0.17) },
  "sq.downed": { bus: "sfx", gain: 0.6, range: 40, synth: mono((x, sr) => tone(x, sr, { dur: 0.9, f0: 270, f1: 85, wave: "tri", vol: 1, attack: 0.02, decay: 0.85 }), 0.9) },
} satisfies Record<string, SoundDef>;

// ---------------------------------------------------------------- UI
const ui = {
  "ui.click": { bus: "ui", gain: 0.35, synth: mono((x, sr) => tone(x, sr, { dur: 0.04, f0: 1800, f1: 1150, vol: 1, decay: 0.035 }), 0.045) },
  "ui.pauseOn": { bus: "ui", gain: 0.5, synth: mono((x, sr) => { noise(x, sr, { dur: 0.4, lp: 4500, lpEnd: 250, vol: 0.8, decay: 0.35 }); tone(x, sr, { dur: 0.4, f0: 700, f1: 180, vol: 0.4, decay: 0.38 }); }, 0.42) },
  "ui.pauseOff": { bus: "ui", gain: 0.5, synth: mono((x, sr) => { noise(x, sr, { dur: 0.35, lp: 250, lpEnd: 4500, attack: 0.25, decay: 0.1, vol: 0.8 }); tone(x, sr, { dur: 0.35, f0: 180, f1: 700, vol: 0.4, attack: 0.25, decay: 0.1 }); }, 0.37) },
  "ui.order": { bus: "ui", gain: 0.4, synth: mono((x, sr) => { tone(x, sr, { dur: 0.06, f0: 880, vol: 0.8, decay: 0.05 }); tone(x, sr, { at: 0.05, dur: 0.07, f0: 1320, vol: 0.8, decay: 0.06 }); }, 0.13) },
  "ui.objective": { bus: "ui", gain: 0.45, synth: mono((x, sr) => { tone(x, sr, { dur: 0.3, f0: 660, vol: 0.7, decay: 0.28 }); tone(x, sr, { at: 0.1, dur: 0.4, f0: 990, vol: 0.7, decay: 0.38 }); }, 0.5) },
  "ui.menu": { bus: "ui", gain: 0.35, synth: mono((x, sr) => tone(x, sr, { dur: 0.12, f0: 500, f1: 900, vol: 1, decay: 0.1 }), 0.13) },
} satisfies Record<string, SoundDef>;

export const SOUNDS = { ...music, ...stingers, ...globe, ...ambience, ...aliens, ...squad, ...ui };
export type SoundId = keyof typeof SOUNDS;
export const MUSIC_LOOP_SECONDS = LOOP;

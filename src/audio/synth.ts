// Tiny sample-level synthesizer: every placeholder sound and music loop is generated here in plain TS (no files,
// no licences to track). Pure functions: (sample rate) -> Float32Array channels. Deterministic (seeded noise).

export type Channels = Float32Array[]; // 1 = mono, 2 = stereo

const TAU = Math.PI * 2;

export function rng(seed: number) {
  let s = seed >>> 0 || 1;
  return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296) * 2 - 1;
}

export const buf = (sr: number, seconds: number) => new Float32Array(Math.max(1, Math.round(sr * seconds)));

/** Exponential-ish envelope: attack (linear) then decay to ~0 over `decay` seconds. */
export function env(t: number, attack: number, decay: number) {
  if (t < 0) return 0;
  if (t < attack) return t / Math.max(attack, 1e-6);
  return Math.exp(-((t - attack) / Math.max(decay, 1e-6)) * 5);
}

export type Wave = "sine" | "tri" | "saw" | "square";
export function osc(phase: number, w: Wave) {
  const p = phase - Math.floor(phase);
  switch (w) {
    case "sine": return Math.sin(p * TAU);
    case "tri": return 1 - 4 * Math.abs(p - 0.5);
    case "saw": return 2 * p - 1;
    case "square": return p < 0.5 ? 1 : -1;
  }
}

/** A tone with a frequency glide f0 -> f1 (exponential) and an attack/decay envelope. Added into `out` at `at` s. */
export function tone(out: Float32Array, sr: number, o: { at?: number; dur: number; f0: number; f1?: number; wave?: Wave; vol?: number; attack?: number; decay?: number; wrap?: boolean }) {
  const start = Math.round((o.at ?? 0) * sr), n = Math.round(o.dur * sr), f1 = o.f1 ?? o.f0;
  let phase = 0, f = o.f0;
  const mul = Math.pow(f1 / o.f0, 1 / Math.max(1, n)); // exponential glide, one multiply per sample
  for (let i = 0; i < n; i++) {
    const t = i / sr;
    f *= mul;
    phase += f / sr;
    const v = osc(phase, o.wave ?? "sine") * env(t, o.attack ?? 0.005, o.decay ?? o.dur) * (o.vol ?? 1);
    let j = start + i;
    if (o.wrap) j %= out.length; else if (j >= out.length) break;
    out[j]! += v;
  }
}

/** Filtered noise burst (one-pole low-pass / high-pass), added into `out`. */
export function noise(out: Float32Array, sr: number, o: { at?: number; dur: number; vol?: number; lp?: number; hp?: number; attack?: number; decay?: number; seed?: number; lpEnd?: number; wrap?: boolean }) {
  const r = rng(o.seed ?? 7);
  const start = Math.round((o.at ?? 0) * sr), n = Math.round(o.dur * sr);
  let lpState = 0, hpState = 0, hpPrev = 0;
  for (let i = 0; i < n; i++) {
    const t = i / sr, k = i / n;
    let x = r();
    const lpF = o.lp ? o.lp * Math.pow((o.lpEnd ?? o.lp) / o.lp, k) : 0;
    if (lpF) { const a = 1 - Math.exp(-TAU * lpF / sr); lpState += a * (x - lpState); x = lpState; }
    if (o.hp) { const a = Math.exp(-TAU * o.hp / sr); const y = a * (hpState + x - hpPrev); hpPrev = x; hpState = y; x = y; }
    const v = x * env(t, o.attack ?? 0.002, o.decay ?? o.dur) * (o.vol ?? 1);
    let j = start + i;
    if (o.wrap) j %= out.length; else if (j >= out.length) break;
    out[j]! += v;
  }
}

/** Feedback echo in place (for the rifle crack, the alien shriek…). */
export function echo(x: Float32Array, sr: number, delay: number, feedback: number, mix = 0.5) {
  const d = Math.round(delay * sr);
  for (let i = d; i < x.length; i++) x[i]! += x[i - d]! * feedback * mix;
  return x;
}

/** One-pole low-pass in place. */
export function lowpass(x: Float32Array, sr: number, f: number) {
  const a = 1 - Math.exp(-TAU * f / sr);
  let s = 0;
  for (let i = 0; i < x.length; i++) { s += a * (x[i]! - s); x[i] = s; }
  return x;
}

/** Scale so the loudest sample is `peak`, with a soft clip for safety. */
export function normalize(x: Float32Array, peak = 0.9) {
  let m = 0;
  for (const v of x) m = Math.max(m, Math.abs(v));
  const k = m > 0 ? peak / m : 0;
  for (let i = 0; i < x.length; i++) x[i] = Math.tanh(x[i]! * k * 1.2) / Math.tanh(1.2);
  return x;
}

/** Short fade in/out so one-shots never click. */
export function declick(x: Float32Array, sr: number, ms = 4) {
  const n = Math.min(x.length >> 1, Math.round((ms / 1000) * sr));
  for (let i = 0; i < n; i++) { const k = i / n; x[i]! *= k; x[x.length - 1 - i]! *= k; }
  return x;
}

export const midi = (n: number) => 440 * Math.pow(2, (n - 69) / 12);

import { SOUNDS, type Bus, type SoundDef, type SoundId } from "./manifest";
import type { LayerGains } from "./mix";

export interface AudioSettings { master: number; music: number; sfx: number; ambience: number; muted: boolean }
export type VolumeKey = "master" | "music" | "sfx" | "ambience";

export interface Voice {
  /** Change level / pan / muffling (smoothly). */
  set(o: { gain?: number; pan?: number; muffled?: boolean }): void;
  stop(fadeSeconds?: number): void;
}

export interface PlayOptions { gain?: number; pan?: number; muffled?: boolean; rate?: number }

const KEY = "nomst.audio";
const DEFAULTS: AudioSettings = { master: 0.8, music: 0.6, sfx: 0.9, ambience: 0.7, muted: false };
const MAX_VOICES = 40;
const MUFFLED_HZ = 900;
const MUSIC_LAYERS = ["menu", "explore", "tension", "combat"] as const;

/**
 * Web Audio wrapper: buses (master → music / sfx (+ui) / ambience), one-shots and loops with pan + distance gain +
 * "behind a building" low-pass, and the layered music. Sounds come from the manifest: synthesized on first use, or
 * loaded from `url` if one is set. Nothing makes a sound before unlock() (call it from a user gesture).
 */
export class AudioEngine {
  ctx: AudioContext | null = null;
  readonly settings: AudioSettings;
  readonly stats = { played: 0, voices: 0 };
  private buses: Record<"master" | Bus, GainNode> | null = null;
  private readonly buffers = new Map<SoundId, AudioBuffer | null>();
  private readonly voices: { src: AudioBufferSourceNode; out: GainNode }[] = [];
  private music: Partial<Record<(typeof MUSIC_LAYERS)[number], GainNode>> = {};
  private musicWanted: LayerGains = { menu: 0, explore: 0, tension: 0, combat: 0 };
  private musicBuilding = false;

  constructor() {
    let saved: Partial<AudioSettings> = {};
    try { saved = JSON.parse(localStorage.getItem(KEY) ?? "{}"); } catch { /* ignore */ }
    this.settings = { ...DEFAULTS, ...saved };
  }

  get ready() { return !!this.ctx && this.ctx.state === "running"; }

  /** Create/resume the AudioContext. Must run inside a user gesture (browser autoplay rules). */
  unlock() {
    if (!this.ctx) {
      const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctx) return;
      const ctx = new Ctx();
      this.ctx = ctx;
      const g = () => ctx.createGain();
      const b = { master: g(), music: g(), sfx: g(), ambience: g(), ui: g() };
      b.master.connect(ctx.destination);
      b.music.connect(b.master);
      b.sfx.connect(b.master);
      b.ambience.connect(b.master);
      b.ui.connect(b.sfx);
      this.buses = b;
      this.applySettings();
      this.buildMusic();
    }
    if (this.ctx.state === "suspended") void this.ctx.resume();
  }

  // ------------------------------------------------------------ settings
  setVolume(k: VolumeKey, v: number) {
    this.settings[k] = Math.max(0, Math.min(1, v));
    this.applySettings();
  }
  toggleMute() {
    this.settings.muted = !this.settings.muted;
    this.applySettings();
    return this.settings.muted;
  }
  private applySettings() {
    try { localStorage.setItem(KEY, JSON.stringify(this.settings)); } catch { /* ignore */ }
    if (!this.buses || !this.ctx) return;
    const s = this.settings, t = this.ctx.currentTime;
    this.buses.master.gain.setTargetAtTime(s.muted ? 0 : s.master, t, 0.03);
    this.buses.music.gain.setTargetAtTime(s.music, t, 0.03);
    this.buses.sfx.gain.setTargetAtTime(s.sfx, t, 0.03);
    this.buses.ambience.gain.setTargetAtTime(s.ambience, t, 0.03);
  }

  // ------------------------------------------------------------ sounds
  private buffer(id: SoundId): AudioBuffer | null {
    if (!this.ctx) return null;
    if (this.buffers.has(id)) return this.buffers.get(id)!;
    const def = SOUNDS[id] as SoundDef;
    if (def.url) {
      this.buffers.set(id, null); // loading
      fetch(def.url).then((r) => r.arrayBuffer()).then((a) => this.ctx!.decodeAudioData(a))
        .then((b) => this.buffers.set(id, b), () => this.buffers.set(id, this.synth(def)));
      return null;
    }
    const b = this.synth(def);
    this.buffers.set(id, b);
    return b;
  }

  private synth(def: SoundDef): AudioBuffer {
    const ctx = this.ctx!;
    const ch = def.synth(ctx.sampleRate);
    const b = ctx.createBuffer(ch.length, ch[0]!.length, ctx.sampleRate);
    ch.forEach((d, i) => b.copyToChannel(d as Float32Array<ArrayBuffer>, i));
    return b;
  }

  /** Warm the cache (synthesize now rather than on first play). */
  preload(ids: SoundId[]) { for (const id of ids) this.buffer(id); }

  play(id: SoundId, o: PlayOptions = {}): Voice | null { return this.start(id, o, false); }
  loop(id: SoundId, o: PlayOptions = {}): Voice | null { return this.start(id, o, true); }

  private start(id: SoundId, o: PlayOptions, loop: boolean): Voice | null {
    const ctx = this.ctx, buses = this.buses;
    if (!ctx || !buses || ctx.state !== "running") return null;
    const b = this.buffer(id);
    if (!b) return null;
    const def = SOUNDS[id] as SoundDef;
    const src = ctx.createBufferSource();
    src.buffer = b;
    src.loop = loop;
    src.playbackRate.value = o.rate ?? 1;
    const filter = ctx.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.value = o.muffled ? MUFFLED_HZ : 20000;
    const pan = ctx.createStereoPanner();
    pan.pan.value = o.pan ?? 0;
    const out = ctx.createGain();
    const base = def.gain ?? 1;
    out.gain.value = base * (o.gain ?? 1) * (o.muffled ? 0.6 : 1);
    src.connect(filter).connect(pan).connect(out).connect(buses[def.bus]);
    src.start(loop ? ctx.currentTime + 0.01 : ctx.currentTime);
    const v = { src, out };
    this.voices.push(v);
    this.stats.played++;
    src.onended = () => {
      const i = this.voices.indexOf(v);
      if (i >= 0) this.voices.splice(i, 1);
      out.disconnect();
    };
    // voice cap: drop the oldest one-shot
    if (this.voices.length > MAX_VOICES) {
      const old = this.voices.find((x) => !x.src.loop);
      if (old) { try { old.src.stop(); } catch { /* already stopped */ } }
    }
    this.stats.voices = this.voices.length;
    let muffled = !!o.muffled;
    return {
      set(p) {
        const t = ctx.currentTime;
        if (p.muffled !== undefined && p.muffled !== muffled) {
          muffled = p.muffled;
          filter.frequency.setTargetAtTime(muffled ? MUFFLED_HZ : 20000, t, 0.08);
        }
        if (p.pan !== undefined) pan.pan.setTargetAtTime(p.pan, t, 0.05);
        if (p.gain !== undefined) out.gain.setTargetAtTime(base * p.gain * (muffled ? 0.6 : 1), t, 0.08);
      },
      stop(fade = 0.15) {
        const t = ctx.currentTime;
        out.gain.setTargetAtTime(0, t, Math.max(0.01, fade / 4));
        try { src.stop(t + fade + 0.05); } catch { /* already stopped */ }
      },
    };
  }

  // ------------------------------------------------------------ music
  /** Target gain per music layer; crossfades smoothly. */
  setMusic(g: LayerGains) {
    this.musicWanted = g;
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    for (const k of MUSIC_LAYERS) this.music[k]?.gain.setTargetAtTime(g[k], t, g[k] > 0 ? 0.6 : 1.2);
  }

  /** Synthesize the loops one per tick (keeps the start screen smooth), then start them in sync. */
  private buildMusic() {
    if (this.musicBuilding) return;
    this.musicBuilding = true;
    const ids = { menu: "mus.menu", explore: "mus.explore", tension: "mus.tension", combat: "mus.combat" } as const;
    const order = [...MUSIC_LAYERS];
    const next = () => {
      const k = order.shift();
      if (!k) return this.startMusic(ids);
      this.buffer(ids[k]);
      setTimeout(next, 30);
    };
    setTimeout(next, 50);
  }

  private startMusic(ids: Record<(typeof MUSIC_LAYERS)[number], SoundId>) {
    const ctx = this.ctx!, buses = this.buses!;
    const at = ctx.currentTime + 0.1;
    for (const k of MUSIC_LAYERS) {
      const b = this.buffers.get(ids[k]);
      if (!b) continue;
      const src = ctx.createBufferSource();
      src.buffer = b;
      src.loop = true;
      const g = ctx.createGain();
      g.gain.value = 0;
      src.connect(g).connect(buses.music);
      src.start(at); // all layers share one clock, so they stay in sync
      this.music[k] = g;
    }
    this.setMusic(this.musicWanted);
  }

  /** One-line state for tests/debug. */
  debug() {
    return { state: this.ctx?.state ?? "none", played: this.stats.played, voices: this.voices.length, muted: this.settings.muted, musicLayers: Object.keys(this.music).length };
  }
}

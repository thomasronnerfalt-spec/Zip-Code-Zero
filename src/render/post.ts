import { Color, HalfFloatType, type Camera, type Object3D, type Scene, type WebGLRenderer } from "three";
import {
  BrightnessContrastEffect, EffectComposer, EffectPass, HueSaturationEffect, KernelSize, RenderPass,
  SelectiveBloomEffect, TiltShiftEffect, VignetteEffect,
} from "postprocessing";
import { N8AOPostPass } from "n8ao";

export type Quality = "high" | "low";
export interface GfxSettings { quality: Quality; tiltShift: boolean }

const KEY = "nomst.gfx";

export function loadGfx(): GfxSettings {
  const q = new URLSearchParams(location.search).get("fx");
  const mobile = /Mobi|Android/i.test(navigator.userAgent);
  let saved: Partial<GfxSettings> = {};
  try { saved = JSON.parse(localStorage.getItem(KEY) ?? "{}"); } catch { /* ignore */ }
  // headless test browsers (software GL) choke on the composer; tests opt in with ?fx=high
  const s: GfxSettings = { quality: mobile || navigator.webdriver ? "low" : "high", tiltShift: false, ...saved };
  if (q === "low" || q === "off") s.quality = "low";
  if (q === "high") s.quality = "high";
  return s;
}
export function saveGfx(s: GfxSettings) { try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* ignore */ } }

/**
 * Post-processing for the game view (section 6c): soft ambient occlusion (N8AO), bloom only on alien glow
 * (selective), a gentle grade (a touch more contrast and warmth), a soft vignette, optional tilt-shift for the
 * miniature look. "low" quality skips the composer entirely (phones / slow GPUs).
 */
export class Post {
  readonly composer: EffectComposer;
  private readonly ao: N8AOPostPass;
  private readonly bloom: SelectiveBloomEffect;
  private readonly tilt: TiltShiftEffect;
  private readonly gradePass: EffectPass;
  private readonly tiltPass: EffectPass;
  settings: GfxSettings;

  constructor(private readonly renderer: WebGLRenderer, scene: Scene, camera: Camera, settings: GfxSettings) {
    this.settings = settings;
    this.composer = new EffectComposer(renderer, { frameBufferType: HalfFloatType, multisampling: 4 });
    this.composer.addPass(new RenderPass(scene, camera));
    this.ao = new N8AOPostPass(scene, camera, 1, 1);
    Object.assign(this.ao.configuration, { aoRadius: 3.2, distanceFalloff: 1.2, intensity: 2.4, halfRes: true, gammaCorrection: false });
    this.ao.configuration.color = new Color(0x2a2440);
    this.ao.setQualityMode("Medium");
    this.composer.addPass(this.ao);
    this.bloom = new SelectiveBloomEffect(scene, camera, { intensity: 1.6, luminanceThreshold: 0.15, luminanceSmoothing: 0.3, mipmapBlur: true, radius: 0.6 });
    this.bloom.ignoreBackground = true;
    const grade = new BrightnessContrastEffect({ brightness: 0.01, contrast: 0.06 });
    const sat = new HueSaturationEffect({ saturation: 0.04, hue: 0 });
    const vignette = new VignetteEffect({ darkness: 0.32, offset: 0.32 });
    this.gradePass = new EffectPass(camera, this.bloom, grade, sat, vignette);
    this.composer.addPass(this.gradePass);
    this.tilt = new TiltShiftEffect({ offset: 0.08, rotation: 0, focusArea: 0.45, feather: 0.35, kernelSize: KernelSize.MEDIUM });
    this.tiltPass = new EffectPass(camera, this.tilt);
    this.composer.addPass(this.tiltPass);
    this.setTilt(settings.tiltShift);
  }

  /** Only one pass may draw to the screen: the last enabled one (postprocessing only marks the last added). */
  private setTilt(on: boolean) {
    this.tiltPass.enabled = on;
    this.tiltPass.renderToScreen = on;
    this.gradePass.renderToScreen = !on;
  }

  get enabled() { return this.settings.quality === "high"; }

  /** Things that should glow (alien eyes, beacon, goo). */
  glow(o: Object3D) { o.traverse((c) => { if ((c as { isMesh?: boolean }).isMesh) this.bloom.selection.add(c); }); }
  unglow(o: Object3D) { o.traverse((c) => this.bloom.selection.delete(c)); }
  clearGlow() { this.bloom.selection.clear(); }

  apply(s: GfxSettings) {
    this.settings = s;
    this.setTilt(s.tiltShift);
    saveGfx(s);
  }

  setSize(w: number, h: number) { this.composer.setSize(w, h); }

  render(dt: number) { this.composer.render(dt); }

  dispose() { this.composer.dispose(); void this.renderer; }
}

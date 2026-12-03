import { Vector2 } from "three";
import { tuning } from "../game/tuning";
import type { Earth } from "../render/earth";

const F = tuning.flight;

export interface GlobeHandlers {
  /** A featured pin was clicked. */
  pin(i: number): void;
  /** Empty globe was clicked (screen position for a popup). */
  point(lat: number, lon: number, clientX: number, clientY: number): void;
  /** Hovering a pin (null = none). */
  hover(i: number | null, clientX: number, clientY: number): void;
}

/** Start-screen globe: drag to spin, wheel to zoom, click a pin or any spot; slow spin when left alone. */
export class GlobeControls {
  lat = 25;
  lon = 12;
  altM: number = F.globeAltM;
  enabled = false;
  private idleFor = 99;
  private drag: { id: number; x: number; y: number; moved: number } | null = null;
  private readonly ndc = new Vector2();

  constructor(private readonly canvas: HTMLCanvasElement, private readonly earth: Earth, private readonly h: GlobeHandlers) {
    canvas.addEventListener("pointerdown", (e) => {
      if (!this.enabled || e.button !== 0) return;
      this.drag = { id: e.pointerId, x: e.clientX, y: e.clientY, moved: 0 };
      canvas.setPointerCapture(e.pointerId);
    });
    canvas.addEventListener("pointermove", (e) => {
      if (!this.enabled) return;
      if (this.drag && e.pointerId === this.drag.id) {
        const dx = e.clientX - this.drag.x, dy = e.clientY - this.drag.y;
        this.drag.moved += Math.abs(dx) + Math.abs(dy);
        // Degrees per pixel shrink as you zoom in, so the ground roughly follows the mouse.
        const k = (0.18 * this.altM) / F.globeAltM;
        this.lon -= dx * k;
        this.lat = Math.max(-75, Math.min(75, this.lat + dy * k));
        this.drag.x = e.clientX;
        this.drag.y = e.clientY;
        this.idleFor = 0;
        if (this.drag.moved > 5) canvas.style.cursor = "grabbing";
        return;
      }
      const hit = this.pickAt(e);
      this.h.hover(hit?.kind === "pin" ? hit.index : null, e.clientX, e.clientY);
      canvas.style.cursor = hit ? "pointer" : "";
    });
    canvas.addEventListener("pointerup", (e) => {
      if (!this.drag || e.pointerId !== this.drag.id) return;
      const click = this.drag.moved < 6;
      this.drag = null;
      canvas.style.cursor = "";
      if (!this.enabled || !click) return;
      const hit = this.pickAt(e);
      if (hit?.kind === "pin") this.h.pin(hit.index);
      else if (hit?.kind === "globe") this.h.point(hit.lat, hit.lon, e.clientX, e.clientY);
    });
    canvas.addEventListener("wheel", (e) => {
      if (!this.enabled) return;
      e.preventDefault();
      this.altM = Math.max(F.globeMinAltM, Math.min(F.globeMaxAltM, this.altM * Math.pow(1.12, Math.sign(e.deltaY))));
      this.idleFor = 0;
    }, { passive: false });
  }

  private pickAt(e: { clientX: number; clientY: number }) {
    const r = this.canvas.getBoundingClientRect();
    this.ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    return this.earth.pick(this.ndc);
  }

  /** Look at a place (e.g. where we just came back up from). */
  lookAt(lat: number, lon: number, altM: number = F.globeAltM) {
    this.lat = Math.max(-75, Math.min(75, lat));
    this.lon = lon;
    this.altM = altM;
    this.idleFor = 0;
  }

  update(dt: number) {
    this.idleFor += dt;
    if (!this.drag && this.idleFor > 4) this.lon += F.idleSpinDegPerSec * dt * Math.min(1, (this.idleFor - 4) / 2);
    this.earth.setView(this.lat, this.lon, this.altM, 1);
  }
}

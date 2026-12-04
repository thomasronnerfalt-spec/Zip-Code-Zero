import { CanvasTexture, Group, Mesh, Sprite, SpriteMaterial, type Material, type MeshToonMaterial } from "three";
import type { Alien } from "../game/aliens";
import { tuning } from "../game/tuning";
import { standHeight, type Grid } from "../mapgen/grid";
import { makeChibiBrute, makeChibiDrone } from "./chibi";
import { Stand } from "./stand";

function iconTexture(ch: string, color: string) {
  const c = document.createElement("canvas");
  c.width = c.height = 64;
  const g = c.getContext("2d")!;
  g.beginPath();
  g.arc(32, 32, 26, 0, Math.PI * 2);
  g.fillStyle = color;
  g.fill();
  g.lineWidth = 5;
  g.strokeStyle = "#1d1d26";
  g.stroke();
  g.font = "900 38px system-ui, sans-serif";
  g.fillStyle = "#1d1d26";
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillText(ch, 32, 34);
  return new CanvasTexture(c);
}

interface Rig {
  model: Group;
  mats: MeshToonMaterial[];
  outlines: Mesh[];
  icon: Sprite;
  barBg: Sprite;
  barFill: Sprite;
  head: number;
  ghost: boolean;
  base: number;
}

/**
 * Three.js view of the aliens, honouring fog of war:
 * - visible aliens are drawn normally, with a state icon (? / !) and a detection bar above the head;
 * - aliens you lost sight of leave a fading see-through silhouette at their last known position (~10 s);
 * - tagged aliens (Hawk) are drawn through walls;
 * - dead aliens dissolve (only if you saw them die).
 */
export class AlienView {
  readonly group = new Group();
  private readonly rigs: Rig[];
  private readonly texQ = iconTexture("?", "#ffd23f");
  private readonly texX = iconTexture("!", "#ff5a4a");

  private readonly stand: Stand;
  private lastTime = 0;
  private readonly grid: Grid | null;

  constructor(private readonly aliens: Alien[], grid: Grid | null = null, private readonly ground: (x: number, z: number) => number = () => 0) {
    this.stand = new Stand(grid, ground);
    this.grid = grid;
    this.rigs = aliens.map((a) => {
      const model = a.kind === "brute" ? makeChibiBrute() : makeChibiDrone();
      model.position.set(a.pos.x, 0, a.pos.z);
      model.visible = false;
      const mats: MeshToonMaterial[] = [];
      const outlines: Mesh[] = [];
      model.traverse((o) => {
        const m = o as Mesh;
        if (!m.isMesh) return;
        if (m.name === "outline" || m.name === "blob-shadow") { outlines.push(m); return; } // hidden together (ghosts, dissolving)
        // Every mesh gets its own material so the flash/ghost/tag effects stay per alien.
        m.material = (m.material as MeshToonMaterial).clone();
        mats.push(m.material as MeshToonMaterial);
      });
      const head = a.kind === "brute" ? 3.0 : 1.9;
      const icon = new Sprite(new SpriteMaterial({ map: this.texQ, depthTest: false }));
      icon.scale.setScalar(0.9);
      icon.renderOrder = 10;
      const barBg = new Sprite(new SpriteMaterial({ color: 0x1d1d26, depthTest: false, transparent: true, opacity: 0.6 }));
      barBg.scale.set(1.4, 0.16, 1);
      barBg.renderOrder = 10;
      const barFill = new Sprite(new SpriteMaterial({ color: 0xffd23f, depthTest: false }));
      barFill.center.set(0, 0.5);
      barFill.renderOrder = 11;
      this.group.add(model, icon, barBg, barFill);
      return { model, mats, outlines, icon, barBg, barFill, head, ghost: false, base: 0 };
    });
  }

  update(time: number) {
    const D = tuning.aliens.dissolveSeconds, LK = tuning.stealth.lastKnownSeconds;
    const dt = Math.min(0.1, Math.max(0, time - this.lastTime));
    this.lastTime = time;
    this.aliens.forEach((a, i) => {
      const r = this.rigs[i]!;
      const g = r.model;
      const base = this.stand.y(a, a.pos.x, a.pos.z, dt);
      r.base = base;
      r.icon.visible = r.barBg.visible = r.barFill.visible = false;
      const outline = a.alive && a.visible && a.taggedFor <= 0; // no outline on ghosts, dissolving or see-through aliens
      for (const o of r.outlines) o.visible = outline;

      if (!a.alive) {
        const k = Math.min(1, a.deadFor / D);
        g.visible = a.visible && k < 1;
        if (!g.visible) return;
        this.setGhost(r, false);
        g.position.set(a.pos.x, base - k * 0.4, a.pos.z);
        g.scale.set(1 + k * 0.5, Math.max(0.01, 1 - k), 1 + k * 0.5);
        for (const m of r.mats) { m.transparent = true; m.opacity = 1 - k; m.emissive.setHex(0x9bff6a); m.emissiveIntensity = 1 - k; }
        return;
      }

      if (a.visible) {
        this.setGhost(r, false);
        g.visible = true;
        const bob = a.kind === "brute" ? Math.abs(Math.sin(time * (a.moving ? 6 : 1.5))) * 0.08 : Math.abs(Math.sin(time * 2.2 + i * 0.7)) * 0.15;
        g.position.set(a.pos.x, base + bob, a.pos.z);
        g.rotation.y = a.facing;
        const flash = Math.max(0, 1 - a.hitFor / 0.12);
        const tagged = a.taggedFor > 0;
        for (const m of r.mats) {
          m.emissive.setHex(flash > 0 ? 0xffffff : 0x4fb4ff);
          m.emissiveIntensity = flash > 0 ? flash : tagged ? 0.35 + 0.15 * Math.sin(time * 6) : 0;
          m.depthTest = !tagged; // tagged aliens show through walls
        }
        g.renderOrder = tagged ? 5 : 0;
        g.scale.setScalar(1 + flash * 0.12);
        this.overlay(r, a);
        return;
      }

      // Not visible: silhouette at the last known position, fading out.
      if (a.lastSeenPos && a.lastSeenFor < LK) {
        this.setGhost(r, true);
        g.visible = true;
        const lx = a.lastSeenPos.x, lz = a.lastSeenPos.z;
        g.position.set(lx, this.ground(lx, lz) + (this.grid ? standHeight(this.grid, lx, lz, base - this.ground(a.pos.x, a.pos.z) > 0.5).y : 0), lz);
        g.scale.setScalar(1);
        const o = 0.4 * (1 - a.lastSeenFor / LK);
        for (const m of r.mats) m.opacity = o;
      } else {
        g.visible = false;
      }
    });
  }

  private overlay(r: Rig, a: Alien) {
    const y = r.head + r.base;
    if (a.state === "alert" || a.state === "suspicious" || a.state === "search") {
      r.icon.visible = true;
      (r.icon.material as SpriteMaterial).map = a.state === "alert" ? this.texX : this.texQ;
      r.icon.position.set(a.pos.x, y + 0.5, a.pos.z);
    }
    if (a.state !== "alert" && a.awareness > 0.02) {
      r.barBg.visible = r.barFill.visible = true;
      r.barBg.position.set(a.pos.x, y, a.pos.z);
      // Sprites can't be offset in world space reliably once the camera turns, so the fill grows from the centre.
      r.barFill.center.set(0.5, 0.5);
      r.barFill.position.set(a.pos.x, y, a.pos.z);
      r.barFill.scale.set(1.36 * a.awareness, 0.11, 1);
      (r.barFill.material as SpriteMaterial).color.setHex(a.awareness >= tuning.stealth.suspiciousAt ? 0xff8a3b : 0xffd23f);
    }
  }

  private setGhost(r: Rig, on: boolean) {
    if (r.ghost === on) return;
    r.ghost = on;
    for (const m of r.mats) {
      m.transparent = on;
      m.opacity = 1;
      m.depthWrite = !on;
      m.depthTest = true;
      m.emissive.setHex(on ? 0x8fa6ff : 0x000000);
      m.emissiveIntensity = on ? 0.6 : 0;
    }
  }

  dispose() {
    this.texQ.dispose();
    this.texX.dispose();
    this.group.traverse((o) => {
      const m = o as Mesh;
      if ((m as unknown as Sprite).isSprite) { ((m as unknown as Sprite).material as Material).dispose(); return; }
      if (m.isMesh) { m.geometry.dispose(); (m.material as Material).dispose(); }
    });
  }
}

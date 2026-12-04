import { standHeight, type Grid } from "../mapgen/grid";

/**
 * Drawn height of things walking around (soldiers, aliens): up on bridge decks, smoothed so stepping onto a ramp
 * or off a deck doesn't pop. Gameplay itself stays 2D; this only lifts the models.
 */
export class Stand {
  private readonly state = new WeakMap<object, { onDeck: boolean; y: number }>();
  constructor(private readonly grid: Grid | null, private readonly ground: (x: number, z: number) => number = () => 0) {}

  y(key: object, x: number, z: number, dt: number) {
    if (!this.grid) return this.ground(x, z);
    let s = this.state.get(key);
    const st = standHeight(this.grid, x, z, s?.onDeck ?? false);
    const t = { onDeck: st.onDeck, y: st.y + this.ground(x, z) };
    if (!s) { s = { onDeck: t.onDeck, y: t.y }; this.state.set(key, s); }
    s.onDeck = t.onDeck;
    s.y += (t.y - s.y) * (1 - Math.exp(-14 * dt));
    return s.y;
  }
  /** Last value without stepping (for things drawn relative to a walker). */
  last(key: object) { return this.state.get(key)?.y ?? 0; }
}

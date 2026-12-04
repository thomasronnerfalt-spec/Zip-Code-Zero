// The game's colour palette: a Nordic-urban pastel set for the city (slate blues, sage greens, warm sand,
// terracotta, off-white facades, copper-green roofs) and a toxic alien accent that only the invaders use.
// Everything in the city should come from here so the look stays harmonious.

export const PALETTE = {
  // city base
  offWhite: 0xf3eee3,
  cream: 0xf1e2c4,
  sand: 0xe4cfa6,
  warmSand: 0xd9b98a,
  terracotta: 0xd98a6a,
  brick: 0xc4775c,
  blush: 0xebc3b0,
  slate: 0x7f8ea3,
  slateLight: 0xb9c6d6,
  slateDark: 0x4d5868,
  sage: 0xa9c29a,
  sageDark: 0x7fa074,
  moss: 0x6f9a62,
  copper: 0x7fb5a0, // copper-green (patina) roofs
  zinc: 0x9aa3ad,
  roofDark: 0x6a6f7a,
  asphalt: 0x5d6470,
  pavement: 0xd6d0c4,
  curb: 0xe8e3d8,
  gravel: 0xcdb990,
  water: 0x7fc1d9,
  waterDeep: 0x5aa6c8,
  window: 0x4a5a70,
  windowLit: 0xf6dc9a,
  // alien accent (never used by the city itself)
  acid: 0x9cff4a,
  magenta: 0xff3fb4,
  alienPurple: 0x8a4fff,
  // team
  teamOrange: 0xff8a2a,
  teamTeal: 0x2ec4b6,
} as const;

/** Facade colours per building kind (picked per building with a stable hash). */
export const FACADES: Record<"residential" | "commercial" | "industrial" | "school" | "church" | "other", number[]> = {
  residential: [PALETTE.offWhite, PALETTE.cream, PALETTE.blush, PALETTE.sand, 0xe9d6c0, 0xdfe5e0],
  commercial: [PALETTE.slateLight, 0xcfd8e2, PALETTE.offWhite, 0xd8d2c6],
  industrial: [0xc9c4b8, 0xb7bfb3, PALETTE.zinc, 0xd2c8b4],
  school: [PALETTE.terracotta, PALETTE.blush, PALETTE.warmSand],
  church: [PALETTE.offWhite, PALETTE.cream],
  other: [PALETTE.cream, PALETTE.sand, 0xe6dccb, PALETTE.blush],
};

/** Roof colours: pitched roofs lean warm (tile) or copper, flat roofs are calm greys. */
export const ROOFS = {
  pitched: [PALETTE.terracotta, PALETTE.brick, PALETTE.roofDark, PALETTE.copper, 0xb8705a],
  flat: [0xa7aab0, 0x9da3a8, 0xb3b0a8],
  church: [PALETTE.copper],
};

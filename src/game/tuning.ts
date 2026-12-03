// All gameplay/feel numbers live here so they are easy to tweak.
export const tuning = {
  camera: {
    pitchDeg: 57, // start angle above the horizon
    pitchMinDeg: 30, // mouse tilt limits
    pitchMaxDeg: 82,
    fovDeg: 40,
    zoomMin: 14, // distance from target, meters
    zoomMax: 70,
    zoomStart: 32,
    zoomStep: 1.12, // multiplier per wheel notch
    followSharpness: 8, // higher = snappier follow
    rotateSharpness: 10,
    mouseYawPerPx: 0.006, // radians per pixel of right-drag
    mousePitchPerPx: 0.2, // degrees per pixel of right-drag
  },
  squad: {
    walkSpeed: 4.2, // m/s
    crouchSpeed: 2.0,
    turnSharpness: 14, // how fast a soldier turns to face the cursor
  },
  minimap: {
    sizePx: 190,
  },
} as const;

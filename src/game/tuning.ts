// All gameplay/feel numbers live here so they are easy to tweak.
export const tuning = {
  camera: {
    pitchDeg: 57, // angle above the horizon
    fovDeg: 40,
    zoomMin: 14, // distance from target, meters
    zoomMax: 70,
    zoomStart: 32,
    zoomStep: 1.12, // multiplier per wheel notch
    followSharpness: 8, // higher = snappier follow
    rotateSharpness: 10,
  },
  squad: {
    walkSpeed: 4.2, // m/s
    crouchSpeed: 2.0,
  },
} as const;

// All gameplay/feel numbers live here so they are easy to tweak. (Weapon stats: src/game/weapons.ts.)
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
    ghostCrouchSpeed: 3.0, // Ghost: fastest crouch speed
    radius: 0.45, // collision circle, meters
    maxHp: 100,
    turnSharpness: 14, // how fast a soldier turns toward the aim point
    // Followers
    followSlotBack: 2.2, // meters behind the leader
    followSlotSide: 1.5, // meters to the side
    followStartDist: 1.4, // start moving when this far from the slot
    catchUpSpeedFactor: 1.25, // followers may walk this much faster than the leader to catch up
    repathSeconds: 0.6, // how often a follower may ask A* for a new path
    separation: 1.0, // soldiers push apart when closer than this
    // Inactive members only open fire once the squad is in a fight (so they don't ruin stealth).
    combatMemorySeconds: 10,
    autoFireAimToleranceDeg: 12,
  },
  combat: {
    crouchSpreadFactor: 0.6, // crouching tightens spread
    moveSpreadFactor: 1.4, // walking widens it
    coverBlockChance: 0.5, // a shot passing low cover close to its target is stopped this often
    coverNearTargetM: 2.0,
    muzzleHeight: 1.1,
  },
  aliens: {
    droneHp: 60,
    droneRadius: 0.7,
    dissolveSeconds: 0.8,
  },
  minimap: {
    sizePx: 190,
  },
} as const;

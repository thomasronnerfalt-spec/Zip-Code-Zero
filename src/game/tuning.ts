// All gameplay/feel numbers live here so they are easy to tweak. (Weapon stats: src/game/weapons.ts.)
export const tuning = {
  camera: {
    pitchDeg: 57, // start angle above the horizon
    pitchMinDeg: 14, // mouse tilt limits (low = look far ahead, toward the horizon)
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
    lookAheadDeg: 40, // below this pitch the view shifts forward so the soldier sits low on screen…
    lookAhead: 0.55, // …by up to this fraction of the zoom distance at the lowest pitch
  },
  squad: {
    walkSpeed: 4.2, // m/s
    crouchSpeed: 2.0,
    sprintSpeed: 6.8, // hold Shift: run (upright, loud, wild aim); followers keep up
    sprintSpreadFactor: 2.2,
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
    followersFire: false, // following members hold fire – only the leader shoots (holding / ordered members still fire)
    reactionSeconds: 0.8, // followers wait this long on a new target before firing (M9: was instant)
    orderedReactionSeconds: 0.3, // ...shorter for a target you ordered in tactical pause
  },
  combat: {
    crouchSpreadFactor: 0.6, // crouching tightens spread
    moveSpreadFactor: 1.4, // walking widens it
    coverBlockChance: 0.5, // a shot passing low cover close to its target is stopped this often
    coverNearTargetM: 2.0,
    muzzleHeight: 1.0, // chibi soldiers (1.8 m) hold the gun at ~0.95 m
  },
  aliens: {
    dissolveSeconds: 0.9,
    countMin: 18, // aliens per level (8–15 → 12–20 on 2026-12-04 → 18–26 on 2026-12-05 "harder aliens", bot-tuned) ...
    countMax: 26, // ... small maps may get fewer, but never under countFloor
    countFloor: 8,
    bruteShare: 0.3, // fraction of aliens that are brutes (the ones nearest the objective)
    repathSeconds: 0.8,
    pathBudgetPerFrame: 3, // max A* searches per frame for everyone
    drone: {
      hp: 180, radius: 0.7, // ×3 on 2026-12-05 (was 60): with only the leader shooting, a drone is a real fight
      patrolSpeed: 1.6, investigateSpeed: 2.2, chaseSpeed: 3.6,
      visionRange: 18, visionHalfAngleDeg: 50,
      attackRange: 20, keepDistance: 9, damage: 36, attackInterval: 1.1, // damage 8 → 28 → 36 (2027-01-02: run-and-gun won too often)
      callRadius: 30, // alert shriek: alerts other aliens this close
    },
    brute: {
      hp: 480, radius: 0.95, // was 180
      patrolSpeed: 1.2, investigateSpeed: 1.8, chaseSpeed: 3.0,
      visionRange: 14, visionHalfAngleDeg: 40,
      attackRange: 2.0, keepDistance: 0, damage: 70, attackInterval: 1.4, // damage 26 → 55 → 70
      callRadius: 15, // roar
    },
    patrolPoints: 4, // waypoints per drone route
    patrolRadius: 28, // meters around the spawn
    patrolWaitSeconds: 2.5,
    guardTurnSeconds: 4, // brutes on guard look the other way this often
    hitChanceNear: 0.85, // alien shot hit chance at 0 m ... (was 0.75)
    hitChanceFar: 0.4, // ... and at attackRange (was 0.25)
    hitChanceCoverFactor: 0.5, // crouched behind low cover
  },
  stealth: {
    detectRate: 1.1, // detection meter per second at medium distance, standing, cone centre
    suspiciousAt: 0.35, // meter level that makes an alien investigate
    decayPerSecond: 0.2, // was 0.12: break line of sight and they calm down faster (helps the sneaky player)
    crouchFactor: 0.45,
    movingFactor: 1.25,
    stillFactor: 0.8,
    nearAllAroundM: 2.0, // within this distance aliens notice you even outside the cone (slowly)
    alertedVisionFactor: 1.35, // alerted aliens see farther and wider
    loseTargetSeconds: 2.5, // alert -> search after not seeing anyone this long
    searchSeconds: 10,
    suspiciousMaxSeconds: 12,
    lookAroundSeconds: 3,
    footstepNoiseM: 4, // walking upright; crouching is silent
    footstepEverySeconds: 0.5,
    sprintNoiseM: 11, // running footsteps carry this far ...
    sprintStepEverySeconds: 0.33, // ... this often
    shotAlertFraction: 0.6, // aliens within this fraction of a shot noise radius go straight to alert
    playerVisionM: 60, // squad sees aliens within this range with line of sight
    lastKnownSeconds: 10, // silhouette at last known position fades out after this
    takedownRangeM: 1.8,
    takedownBehindDeg: 110, // angle between alien facing and the attacker that counts as "behind"
    takedownNoiseM: 6, // Ghost takedowns are silent
    tagSeconds: 10, // Hawk: aliens he hits stay visible this long
  },
  throwables: {
    maxThrowM: 18,
    flightSeconds: 0.7,
    distractionsPerSoldier: 2,
    distractionNoiseM: 20,
    distractionBeeps: 4, // one noise pulse per second
    chargesBrick: 2,
    chargeFuseSeconds: 1.5,
    chargeRadiusM: 5,
    chargeDamage: 130, // at the centre, falls off to 30 % at the edge
    chargeNoiseM: 55,
  },
  mission: {
    beaconInteractM: 3.2, // stand this close to the beacon to work on it
    beaconHoldSeconds: 5, // hold E this long to disable it (progress is kept if you let go)
    beaconHumNoiseM: 14, // while you work on it, the beacon hums: aliens this close get suspicious
    beaconHumEverySeconds: 1.5,
    beaconAlarmRadiusM: 45, // when it goes down, every alien this close is alerted (the tense moment)
    extractRadiusM: 4, // extraction zone radius (matches the ring on the ground)
    extractHoldSeconds: 1.5, // hold E in the zone to leave without the others (all alive inside = automatic)
    bannerSeconds: 3.5, // mission start / objective banner
  },
  // M10: mission types (design update §5). The objective sits at level.spawns.objective for all of them.
  missions: {
    interactM: 3.2, // stand this close to a pod / spire / device to work on it
    rescue: { pods: 3, needed: 2, freeSeconds: 2.5, humNoiseM: 8, followSpeed: 4.6, followBackM: 3.2 },
    spire: { plantSeconds: 3, humNoiseM: 10, fuseSeconds: 10, blastRadiusM: 9, blastDamage: 110, blastNoiseM: 90, alarmRadiusM: 60 },
    hold: { radiusM: 10, waves: [4, 5, 6], waveSeconds: 45, breakSeconds: 8, bruteEvery: 3 },
    steal: { grabSeconds: 2 }, // silent: no hum, no alarm – stay unseen for the stealth bonus
  },
  // M10: place shapes gameplay (design update §6) – alien mix and drone eyesight per terrain profile, and which
  // missions "Auto" picks there (by seed).
  profiles: {
    dense: { bruteShare: 0.4, droneVision: 0.9, missions: ["steal", "beacon", "spire"] },
    residential: { bruteShare: 0.3, droneVision: 1.0, missions: ["rescue", "steal", "beacon"] },
    open: { bruteShare: 0.2, droneVision: 1.2, missions: ["hold", "beacon", "spire"] },
    water: { bruteShare: 0.3, droneVision: 1.1, missions: ["spire", "rescue", "beacon"] },
    mixed: { bruteShare: 0.3, droneVision: 1.0, missions: ["beacon", "rescue", "spire", "hold", "steal"] },
  },
  // Playtest bot balance targets (design update §6e) – the report shows pass/fail against these.
  playtest: {
    winRate: { novice: [0.2, 0.4], aggressive: [0.4, 0.6], stealth: [0.6, 0.8], tactical: [0.7, 0.9] },
    medianMinutes: [5, 10], // game time per mission
    stealthAlertsVsAggressive: 0.6, // Stealth runs should trigger at most this fraction of Aggressive's alerts
    maxMissionMinutes: 15, // a bot run that takes longer counts as a timeout (fail)
  },
  // Player-picked difficulty (src/game/difficulty.ts): multipliers on alien hp, alien damage and how fast aliens spot
  // the squad. Normal is what the bot targets above are tuned for.
  difficulty: {
    easy: { alienHp: 0.75, alienDamage: 0.6, detect: 0.75 },
    normal: { alienHp: 1, alienDamage: 1, detect: 1 },
    hard: { alienHp: 1.2, alienDamage: 1.3, detect: 1.25 },
  },
  pause: {
    orderMaxQueue: 6, // waypoints per soldier (Shift+right-click adds one)
    orderReachM: 0.8, // a waypoint counts as reached this close
    panSpeed: 22, // m/s camera pan with WASD while paused
  },
  flight: {
    // Globe start screen + the dive from orbit down onto the street (design update §2).
    globeAltM: 16_500_000, // start-screen camera altitude (globe fills ~1/3 of the screen height)
    globeMinAltM: 6_000_000, // wheel zoom limits on the start screen
    globeMaxAltM: 30_000_000,
    idleSpinDegPerSec: 3, // slow auto-rotation while nobody touches the globe
    turnSeconds: 1.0, // rotate the target to the front
    diveSeconds: 3.4, // orbit -> hover height (log-scale altitude, eased)
    hoverAltM: 900, // where the dive ends; "Scanning area…" here if the level isn't ready yet
    landSeconds: 1.6, // hover -> gameplay camera; the buildings rise out of the map meanwhile
    riseFrom: 0.15, // fraction of the landing when buildings start rising...
    riseTo: 0.8, // ...and when they're fully up
    shortStartAltM: 25_000, // shared links skip the globe and dive from city height
    shortDiveSeconds: 2.0,
    ascendSeconds: 2.6, // "New location": back up to the globe
    ascendLiftSeconds: 1.0, // gameplay camera -> hover height (buildings sink)
    mapFadeStartM: 1_600_000, // flat map tiles start fading in below this altitude ...
    mapFadeEndM: 600_000, // ... and are fully opaque below this
    mobileTimeFactor: 0.7, // shorter flight on phones
  },
  minimap: {
    sizePx: 190,
  },
} as const;

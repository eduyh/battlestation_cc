// WW2 single-engine piston fighter physics & armament constants
import { ZONE_BOUNDARY_RADIUS } from '../../shared/terrainMath.js';

export const GRAVITY = 9.81;
export const SEA_LEVEL_RHO = 1.225; // kg/m^3
export const SCALE_HEIGHT = 8500; // meters (atmospheric density falloff)

export const SIM_TICK_RATE = 60;
export const SIM_DT = 1 / SIM_TICK_RATE;

export const AIRCRAFT_CONFIG = {
  mass: 3200, // kg (Mustang/Zero/Fw190 mid-weight class)
  wingArea: 22.5, // m^2
  aspectRatio: 5.8,
  oswaldE: 0.75,
  cd0: 0.022, // parasitic drag coefficient
  // Lift curve parameters
  cl0: 0.14, // subtle wing incidence / camber lift for gentle level cruise
  clAlpha: 4.85, // per radian
  stallAlpha: 0.26, // ~14.9 deg critical AoA
  stallMaxDrop: 0.62, // lift loss fraction past critical AoA
  stallDragFactor: 1.45, // huge drag penalty in stall
  sideForceCoeff: 0.55, // fuselage side force from beta

  // Propeller / engine parameters
  // Tuned so Mustang cruises cleanly around 400-430 km/h, MIL ~ 520-550 km/h, WEP ~ 580-610 km/h
  maxStaticThrust: 13200, // N at low speed (high-efficiency prop pitch curve)
  propPeakSpeed: 72, // m/s peak thrust falloff reference
  maxPower: 1_220_000, // Watts (~1635 hp equivalent effective shaft power)
  propEfficiencyMax: 0.84,
  wepMultiplier: 1.38,
  propTorqueCoeff: 0.10, // toned down slightly for comfortable gamepad handling
  propWashSpeed: 18, // m/s minimum slipstream over tail surfaces at full throttle

  // Engine temperature & WEP (5-min total reserve per sortie, airflow-dependent radiator cooling,
  // 105°C warning, 120°C overheat power loss & eventual engine damage — no harsh lockout!)
  wepMaxSeconds: 300,
  tempAmbient: 42,
  tempCruise: 74,
  tempMilMax: 86,
  tempWepMax: 132,
  tempHotWarning: 105,
  tempOverheatThreshold: 120,
  tempCoolRateMin: 1.2, // deg/s cooling at low airspeed
  tempCoolRateMax: 2.6, // deg/s cooling at high airspeed

  // Control authority & stability (scaled by dynamic pressure q)
  controlRate: 5.5, // control surface deflection speed
  pitchAuthority: 4.2,
  rollAuthority: 7.4,
  yawAuthority: 2.3,

  // Natural aerodynamic stability (weathervane effect)
  pitchStability: 6.4,
  yawStability: 6.4,
  rollDihedral: 1.6,

  // Rotational damping (scaled by speed/density)
  pitchDamping: 5.4,
  rollDamping: 6.8,
  yawDamping: 4.4,

  // Stall wing drop & spin behavior (recoverable smoothly with stick forward)
  stallRollDropTorque: 1.65,
  stallNoseDropTorque: 2.1,

  // Compressibility & speed envelope
  compressibilityStart: 155, // m/s (~558 km/h)
  maxSafeSpeed: 240, // m/s (~864 km/h dive envelope)
  collisionRadius: 2.5, // terrain/sea contact offset above surface

  // Pilot G-load limits (WW2 unsuited baseline)
  blackoutStartG: 4.5,
  blackoutRate: 0.52, // per G above threshold per sec
  redoutStartG: -2.0,
  redoutRate: 0.65,
  gRecoverRate: 0.78,
  glocHoldSec: 0.60,
  glocDurationSec: 2.0,

  // Combat HP & respawn
  maxHp: 100,
  respawnDelay: 3.5,
  spawnAltitude: 800,
  spawnDistance: 1600,
  spawnSpeed: 115, // m/s (~414 km/h)
  spawnThrottle: 0.72,
  boundaryRadius: ZONE_BOUNDARY_RADIUS,
};

export const GUN_CONFIG = {
  id: 'wing_mg_127',
  kind: 'machine_gun',
  name: '12.7mm ×4 MG',
  muzzleSpeed: 820, // m/s
  fireRateHz: 11.5, // cycles per second (4 guns alternating pairs = 23 rounds/sec total)
  maxAmmo: 600,
  damagePerRound: 11,
  convergenceDistance: 300, // meters
  spreadRad: 0.0055, // realistic slight dispersion
  bulletLife: 3.0, // seconds
  bulletDrag: 0.00055, // quadratic air drag factor (1/m)
  tracerEvery: 3, // every Nth round is a visible tracer
  // Wing-mounted muzzle offsets in local aircraft coordinates (+X right, +Y up, -Z forward)
  muzzleOffsets: [
    { x: -2.25, y: -0.18, z: -1.1 },
    { x: 2.25, y: -0.18, z: -1.1 },
    { x: -2.85, y: -0.16, z: -1.05 },
    { x: 2.85, y: -0.16, z: -1.05 },
  ],
};

// Hitbox volumes in aircraft local coordinates for swept-segment bullet checks
export const HITBOXES = [
  { name: 'engine', offset: { x: 0, y: 0, z: -2.05 }, radius: 1.15, damageMul: 1.25 },
  { name: 'fuselage', offset: { x: 0, y: 0.05, z: 0.25 }, radius: 1.45, damageMul: 1.0 },
  { name: 'tail', offset: { x: 0, y: 0.35, z: 3.1 }, radius: 1.35, damageMul: 0.85 },
  { name: 'wing_left', offset: { x: -3.0, y: -0.08, z: -0.35 }, radius: 1.7, damageMul: 0.9 },
  { name: 'wing_right', offset: { x: 3.0, y: -0.08, z: -0.35 }, radius: 1.7, damageMul: 0.9 },
];

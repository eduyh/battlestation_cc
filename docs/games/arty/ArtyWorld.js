// Pure deterministic simulation for BATTLE STATION : ARTY
// 2.0km x 2.0km Combined-Arms Battlefield: WW2 Tanks + Field Artillery + 5-Man AI Spotter Squads.
// Reuses TANK pure helpers read-only (games/tank/* untouched).
// Right-handed Y-up (+X east, +Y up, -Z north). Blue starts South (+Z), Red starts North (-Z).

import {
  ARTY_BOUNDARY,
  ARTY_BUILDINGS,
  ARTY_CAP_ZONES,
  ARTY_CELL_SIZE,
  ARTY_CLICKS_PER_GRID,
  ARTY_COL_LABELS,
  ARTY_GRID_COLS,
  ARTY_GRID_ROWS,
  ARTY_MAP,
  ARTY_MAP_HALF,
  ARTY_NOTCH_METERS,
  ARTY_REPAIR_BASES,
  ARTY_TREES,
  findCoverBehindObstacle,
  getArtyTerrainHeight,
} from './artyMap.js';
import {
  getBuildingDestructionProfile,
  getBuildingEffectiveHeight,
  getBuildingStateLevel,
  hasTankLineOfSight,
  isBuildingPassable,
  raycastTankCover,
  resolveTankBuildingCollision,
} from '../tank/tankTerrain.js';
import { getTankSpec } from '../tank/tankTypes.js';
import {
  GEAR_THROTTLE,
  computeActiveGear,
  evaluateArmorHit,
  getForwardVec2,
  getGunDir,
  getRightVec2,
  raycastTankHit,
  wrapAngle,
} from '../tank/TankWorld.js';

export {
  ARTY_BOUNDARY,
  ARTY_BUILDINGS,
  ARTY_CAP_ZONES,
  ARTY_CELL_SIZE,
  ARTY_CLICKS_PER_GRID,
  ARTY_COL_LABELS,
  ARTY_GRID_COLS,
  ARTY_GRID_ROWS,
  ARTY_MAP,
  ARTY_MAP_HALF,
  ARTY_NOTCH_METERS,
  ARTY_REPAIR_BASES,
  ARTY_TREES,
  findCoverBehindObstacle,
  getArtyTerrainHeight,
};

export const ARTY_SIM_DT = 1 / 60;
export const ARTY_GRAVITY = 95; // Fast readable parabolic arc across 2km battlefield
export const ARTY_TANK_GRAVITY = 9.81;
export const ARTY_MAX_GUN_RANGE = 1950;
export const ARTY_DIRECT_MAX_RANGE = 520;
export const ARTY_CHARGES = Object.freeze([240, 340, 440]); // Charge 3 @45° ≈ 2038m
export const ARTY_DIRECT_SPEED = 560;
export const ARTY_WIND_DRIFT_COEFF = 0.85;
export const ARTY_DEPLOY_TRANSITION_SEC = 3.5;
export const ARTY_TOW_SPEED = 16; // m/s continuous WASD towing
export const ARTY_BATTERY_MAX_HP = 220;
export const ARTY_BATTERY_RESPAWN_SEC = 22.0;
export const ARTY_UNDEPLOYED_DMG_MULT = 1.35;
export const ARTY_SLEW_AZ_DEG_PER_SEC = 28.0;
export const ARTY_SLEW_EL_DEG_PER_SEC = 22.0;
export const ARTY_SLEW_TOLERANCE_DEG = 0.25;
export const ARTY_REVEAL_DURATION = 22.0;
export const ARTY_EXPOSURE_DECAY_PER_SEC = 0.4;
export const ARTY_MOVE_CLEAR_DIST = 120; // Moving >= 120m from lastFirePos clears reveal

export const ARTY_SQUAD_SIZE = 5;
export const ARTY_SQUAD_RESPAWN_SEC = 14.0;
export const ARTY_SOLDIER_MAX_HP = 55;
export const ARTY_TANK_RESPAWN_SEC = 14.0;
export const ARTY_TRACK_REPAIR_SEC = 10.0;
export const ARTY_SMOKE_RADIUS_TANK = 18;
export const ARTY_SMOKE_DURATION_TANK = 14.0;

export const ARTY_MATCH_DURATION = 600;
export const ARTY_TARGET_SCORE = 2000;

export const ARTY_FORMATION_SPECS = Object.freeze({
  compact: Object.freeze({
    id: 'compact',
    label: '密集',
    spreadM: 7.5,
    speed: 9.2,
    sight: 375,
    tankDetectDist: 145,
  }),
  dispersed: Object.freeze({
    id: 'dispersed',
    label: '散開',
    spreadM: 28.0,
    speed: 7.0,
    sight: 430,
    tankDetectDist: 225,
  }),
});

const SQUAD_SLOT_OFFSETS = Object.freeze([
  [0, 0],
  [-0.85, 0.35],
  [0.85, 0.35],
  [-0.55, 0.95],
  [0.55, 0.95],
]);

export const ARTY_WIND_PRESETS = Object.freeze([
  Object.freeze({ id: 'west_5', label: '西風 5.0m/s →', vx: 5, vz: 0, speed: 5 }),
  Object.freeze({ id: 'ne_4', label: '北東風 4.0m/s ↙', vx: -2.8, vz: 2.8, speed: 4 }),
  Object.freeze({ id: 'east_6', label: '東風 6.0m/s ←', vx: -6, vz: 0, speed: 6 }),
  Object.freeze({ id: 'sw_3', label: '南西風 3.5m/s ↗', vx: 2.5, vz: -2.5, speed: 3.5 }),
]);

export function generateRandomWind(rng = Math.random) {
  const angleRad = rng() * Math.PI * 2;
  const speed = Number((2.0 + Math.round(rng() * 10) * 0.5).toFixed(1));
  const vx = Number((Math.sin(angleRad) * speed).toFixed(2));
  const vz = Number((-Math.cos(angleRad) * speed).toFixed(2));
  const fromDeg = ((Math.atan2(-vx, vz) * 180) / Math.PI + 360) % 360;
  const fromNames = ['北風', '北東風', '東風', '南東風', '南風', '南西風', '西風', '北西風'];
  const arrows = ['↓', '↙', '←', '↖', '↑', '↗', '→', '↘'];
  const idx = Math.round(fromDeg / 45) % 8;
  return {
    id: `rnd_${idx}_${Math.round(speed * 10)}`,
    label: `${fromNames[idx]} ${speed.toFixed(1)}m/s ${arrows[idx]}`,
    vx,
    vz,
    speed,
  };
}

export const ARTY_NOTCH_PRESETS = Object.freeze([
  Object.freeze({ id: 'coarse', label: '粗 (1マス=200m)', meters: 200, clicks: 4, stepDeg: 1.5 }),
  Object.freeze({ id: 'std', label: '標準 (1/4マス=50m)', meters: 50, clicks: 1, stepDeg: 1.0 }),
  Object.freeze({ id: 'fine', label: '微 (1/8マス=25m)', meters: 25, clicks: 0.5, stepDeg: 0.5 }),
]);

export const ARTY_AMMO_TYPES = Object.freeze({
  airburst: Object.freeze({
    id: 'airburst',
    name: '散榴弾・曳火',
    short: '曳火散榴',
    desc: '上空22m炸裂・観測歩兵に特効',
    blastRadius: 44,
    baseDamage: 95,
    reloadSec: 4.8,
    burstHeight: 22,
    color: '#ffd166',
    direct: false,
    buildingDmg: 25,
    mult: Object.freeze({ infantry: 1.4, tank: 0.32, battery: 0.9 }),
  }),
  he: Object.freeze({
    id: 'he',
    name: '着発榴弾',
    short: '着発榴弾',
    desc: '汎用着発・建物崩壊＆戦車履帯＆密集歩兵に有効',
    blastRadius: 30,
    baseDamage: 165,
    reloadSec: 5.5,
    burstHeight: 0,
    color: '#ff8a47',
    direct: false,
    buildingDmg: 155,
    mult: Object.freeze({ infantry: 1.25, tank: 0.85, battery: 1.0 }),
  }),
  ap: Object.freeze({
    id: 'ap',
    name: '徹甲弾',
    short: '徹甲弾',
    desc: '高貫通（520m以内直射）・戦車＆敵砲撃破向け',
    blastRadius: 14,
    baseDamage: 240,
    reloadSec: 6.2,
    burstHeight: 0,
    color: '#7cc8ff',
    direct: false,
    directCapable: true,
    buildingDmg: 95,
    mult: Object.freeze({ infantry: 0.35, tank: 1.45, battery: 1.3 }),
  }),
  smoke: Object.freeze({
    id: 'smoke',
    name: '発煙弾',
    short: '発煙弾',
    desc: '半径68mの煙幕を26秒展開（視界・観測を遮断）',
    blastRadius: 68,
    baseDamage: 0,
    reloadSec: 4.2,
    burstHeight: 0,
    smokeDuration: 26,
    color: '#e6f0f8',
    direct: false,
    isSmoke: true,
    buildingDmg: 0,
    mult: Object.freeze({ infantry: 0, tank: 0, battery: 0 }),
  }),
});

export const ARTY_AMMO_ORDER = Object.freeze(['airburst', 'he', 'ap', 'smoke']);

export const ARTY_POWER_LEVELS = Object.freeze({
  1: Object.freeze({
    id: 1,
    name: '弱・観測',
    short: '弱:観測',
    dmgMult: 0.65,
    reloadMult: 0.72,
    exposure: 38,
    revealRadius: 190,
    revealDuration: 9.0,
    isSpotting: true,
    color: '#8ad8ff',
  }),
  2: Object.freeze({
    id: 2,
    name: '中・通常',
    short: '中:通常',
    dmgMult: 1.0,
    reloadMult: 1.0,
    exposure: 58,
    revealRadius: 120,
    revealDuration: 6.0,
    isSpotting: false,
    color: '#ffd166',
  }),
  3: Object.freeze({
    id: 3,
    name: '強・重撃',
    short: '強:重撃',
    dmgMult: 1.45,
    reloadMult: 1.35,
    exposure: 100,
    revealRadius: 95,
    revealDuration: 5.0,
    isSpotting: false,
    color: '#ff7a5c',
  }),
});

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

function detHash(n) {
  const s = Math.sin(n * 12.9898 + 78.233) * 43758.5453;
  return s - Math.floor(s);
}

export function wrapAzDeg(deg) {
  let d = ((deg + 180) % 360 + 360) % 360 - 180;
  if (Object.is(d, -0)) d = 0;
  return d;
}

export function shortestAzDiffDeg(fromDeg, toDeg) {
  return wrapAzDeg(toDeg - fromDeg);
}

export function worldToGrid(x, z) {
  const col = clamp(Math.floor((x + ARTY_MAP_HALF) / ARTY_CELL_SIZE), 0, ARTY_GRID_COLS - 1);
  const row = clamp(Math.floor((z + ARTY_MAP_HALF) / ARTY_CELL_SIZE), 0, ARTY_GRID_ROWS - 1);
  return { col, row, label: `${ARTY_COL_LABELS[col]}-${row + 1}` };
}

export function gridToWorld(col, row) {
  const c = clamp(Math.round(col), 0, ARTY_GRID_COLS - 1);
  const r = clamp(Math.round(row), 0, ARTY_GRID_ROWS - 1);
  const x = -ARTY_MAP_HALF + (c + 0.5) * ARTY_CELL_SIZE;
  const z = -ARTY_MAP_HALF + (r + 0.5) * ARTY_CELL_SIZE;
  return { x, z, y: getArtyTerrainHeight(x, z), col: c, row: r, label: `${ARTY_COL_LABELS[c]}-${r + 1}` };
}

export function parseGridLabel(label) {
  if (typeof label !== 'string') return null;
  const m = label.trim().toUpperCase().match(/^([A-J])\s*-?\s*(\d{1,2})$/);
  if (!m) return null;
  const col = ARTY_COL_LABELS.indexOf(m[1]);
  const row = Number.parseInt(m[2], 10) - 1;
  if (col < 0 || row < 0 || row >= ARTY_GRID_ROWS) return null;
  return gridToWorld(col, row);
}

export function getBatteryMuzzlePos(bat) {
  const baseH = bat.y ?? getArtyTerrainHeight(bat.x, bat.z);
  return { x: bat.x, y: baseH + 3.2, z: bat.z };
}

export function velocityFromAngles(azDeg, elDeg, speed) {
  const az = (azDeg * Math.PI) / 180;
  const el = (elDeg * Math.PI) / 180;
  const vh = speed * Math.cos(el);
  return {
    vx: vh * Math.sin(az),
    vy: speed * Math.sin(el),
    vz: -vh * Math.cos(az),
  };
}

export function getAmmoSpeed(ammoId, charge = 3, distHint = Infinity) {
  const spec = ARTY_AMMO_TYPES[ammoId] || ARTY_AMMO_TYPES.he;
  if (spec.directCapable && distHint < ARTY_DIRECT_MAX_RANGE) return ARTY_DIRECT_SPEED;
  return ARTY_CHARGES[clamp(Math.round(charge) - 1, 0, ARTY_CHARGES.length - 1)];
}

export function solveBallisticAngle(gunPos, targetPos, speed, preferHighArc = false) {
  const dx = targetPos.x - gunPos.x;
  const dz = targetPos.z - gunPos.z;
  const dy = (targetPos.y ?? getArtyTerrainHeight(targetPos.x, targetPos.z)) - gunPos.y;
  const d = Math.hypot(dx, dz);
  if (d < 4) return { valid: false, azimuthDeg: 0, elevationDeg: 0, flightTime: 0 };

  const azDeg = wrapAzDeg((Math.atan2(dx, -dz) * 180) / Math.PI);
  const v2 = speed * speed;
  const g = ARTY_GRAVITY;
  const disc = v2 * v2 - g * (g * d * d + 2 * dy * v2);
  if (disc < 0) return { valid: false, azimuthDeg: azDeg, elevationDeg: 45, flightTime: 0 };

  const sq = Math.sqrt(disc);
  const tanLow = (v2 - sq) / (g * d);
  const tanHigh = (v2 + sq) / (g * d);
  const elRad = Math.atan(preferHighArc ? tanHigh : tanLow);
  const elDeg = (elRad * 180) / Math.PI;
  const vh = speed * Math.cos(elRad);
  const flightTime = vh > 1e-4 ? d / vh : 0;
  return {
    valid: Number.isFinite(elDeg) && Number.isFinite(flightTime) && flightTime > 0,
    azimuthDeg: Number(azDeg.toFixed(2)),
    elevationDeg: Number(elDeg.toFixed(2)),
    flightTime: Number(flightTime.toFixed(2)),
  };
}

export function solveWindlessAimPoint(battery, worldX, worldZ, ammoId = null) {
  if (!battery) return { valid: false, outOfRange: true };
  const useAmmo = ammoId && ARTY_AMMO_TYPES[ammoId] ? ammoId : (battery.ammoId || 'he');
  const ammo = ARTY_AMMO_TYPES[useAmmo];
  const gunPos = getBatteryMuzzlePos(battery);
  const dist = Math.hypot(worldX - gunPos.x, worldZ - gunPos.z);
  const grid = worldToGrid(worldX, worldZ);

  if (dist > ARTY_MAX_GUN_RANGE) {
    const azDeg = wrapAzDeg((Math.atan2(worldX - gunPos.x, -(worldZ - gunPos.z)) * 180) / Math.PI);
    return {
      valid: false,
      outOfRange: true,
      azimuthDeg: Number(azDeg.toFixed(2)),
      elevationDeg: 45,
      charge: 3,
      ammoId: useAmmo,
      gridLabel: grid.label,
      dist: Math.round(dist),
      flightTime: 0,
    };
  }

  const isDirectAp = Boolean(ammo.directCapable && dist < ARTY_DIRECT_MAX_RANGE);
  const ty = getArtyTerrainHeight(worldX, worldZ) + (isDirectAp ? 2.0 : (ammo.burstHeight || 0));
  const targetPos = { x: worldX, y: ty, z: worldZ };

  if (isDirectAp) {
    const sol = solveBallisticAngle(gunPos, targetPos, ARTY_DIRECT_SPEED, false);
    return {
      ...sol,
      valid: sol.valid && sol.elevationDeg <= 24,
      outOfRange: false,
      directMode: true,
      charge: battery.charge || 3,
      speed: ARTY_DIRECT_SPEED,
      ammoId: useAmmo,
      gridLabel: grid.label,
      dist: Math.round(dist),
    };
  }

  const chargeOrder = dist < 520 ? [1, 2, 3] : (dist < 1100 ? [2, 3, 1] : [3, 2, 1]);
  for (const ch of chargeOrder) {
    const spd = ARTY_CHARGES[ch - 1];
    const sol = solveBallisticAngle(gunPos, targetPos, spd, false);
    if (sol.valid && sol.elevationDeg >= 3 && sol.elevationDeg <= 72) {
      return {
        ...sol,
        outOfRange: false,
        directMode: false,
        charge: ch,
        speed: spd,
        ammoId: useAmmo,
        gridLabel: grid.label,
        dist: Math.round(dist),
      };
    }
  }
  const fallback = solveBallisticAngle(gunPos, targetPos, ARTY_CHARGES[2], false);
  return {
    ...fallback,
    outOfRange: !fallback.valid,
    directMode: false,
    charge: 3,
    speed: ARTY_CHARGES[2],
    ammoId: useAmmo,
    gridLabel: grid.label,
    dist: Math.round(dist),
  };
}

export function computeGunRelativeAim(battery, basePoint, rangeClicks = 0, rightClicks = 0, ammoId = null) {
  if (!battery || !basePoint) return { valid: false, outOfRange: true };
  const dx = basePoint.x - battery.x;
  const dz = basePoint.z - battery.z;
  let dist = Math.hypot(dx, dz);
  let fwdX;
  let fwdZ;
  if (dist < 15) {
    const azRad = ((battery.azimuthDeg || 0) * Math.PI) / 180;
    fwdX = Math.sin(azRad);
    fwdZ = -Math.cos(azRad);
    dist = 600;
  } else {
    fwdX = dx / dist;
    fwdZ = dz / dist;
  }
  const rgtX = -fwdZ;
  const rgtZ = fwdX;

  const newDist = clamp(dist + rangeClicks * ARTY_NOTCH_METERS, 60, ARTY_MAX_GUN_RANGE);
  const latMeters = rightClicks * ARTY_NOTCH_METERS;
  const ax = clamp(battery.x + fwdX * newDist + rgtX * latMeters, -ARTY_MAP_HALF + 20, ARTY_MAP_HALF - 20);
  const az = clamp(battery.z + fwdZ * newDist + rgtZ * latMeters, -ARTY_MAP_HALF + 20, ARTY_MAP_HALF - 20);

  const sol = solveWindlessAimPoint(battery, ax, az, ammoId);
  return {
    ...sol,
    x: ax,
    z: az,
    y: getArtyTerrainHeight(ax, az),
    baseGrid: worldToGrid(basePoint.x, basePoint.z).label,
    rangeClicks,
    rightClicks,
    rangeOffsetM: Math.round(rangeClicks * ARTY_NOTCH_METERS),
    rightOffsetM: Math.round(rightClicks * ARTY_NOTCH_METERS),
  };
}

export function sampleBallisticArc(gunPos, azDeg, elDeg, speed, wind = null, maxTime = 16, stepDt = 0.08, burstHeight = 0) {
  const { vx, vy, vz } = velocityFromAngles(azDeg, elDeg, speed);
  const ax = wind ? wind.vx * ARTY_WIND_DRIFT_COEFF : 0;
  const az = wind ? wind.vz * ARTY_WIND_DRIFT_COEFF : 0;
  const points = [{ x: gunPos.x, y: gunPos.y, z: gunPos.z }];
  let impact = null;

  for (let t = stepDt; t <= maxTime; t += stepDt) {
    const x = gunPos.x + vx * t + 0.5 * ax * t * t;
    const z = gunPos.z + vz * t + 0.5 * az * t * t;
    const y = gunPos.y + vy * t - 0.5 * ARTY_GRAVITY * t * t;
    const curVy = vy - ARTY_GRAVITY * t;
    const groundY = getArtyTerrainHeight(x, z);
    const triggerH = (burstHeight > 0 && curVy <= 0) ? (groundY + burstHeight) : groundY;
    if (y <= triggerH && t > 0.15) {
      let lo = t - stepDt;
      let hi = t;
      for (let k = 0; k < 7; k++) {
        const mid = (lo + hi) * 0.5;
        const mx = gunPos.x + vx * mid + 0.5 * ax * mid * mid;
        const mz = gunPos.z + vz * mid + 0.5 * az * mid * mid;
        const my = gunPos.y + vy * mid - 0.5 * ARTY_GRAVITY * mid * mid;
        const mVy = vy - ARTY_GRAVITY * mid;
        const mg = getArtyTerrainHeight(mx, mz) + ((burstHeight > 0 && mVy <= 0) ? burstHeight : 0);
        if (my <= mg) hi = mid;
        else lo = mid;
      }
      const ix = gunPos.x + vx * hi + 0.5 * ax * hi * hi;
      const iz = gunPos.z + vz * hi + 0.5 * az * hi * hi;
      const iy = getArtyTerrainHeight(ix, iz) + (burstHeight > 0 ? burstHeight : 0);
      points.push({ x: ix, y: iy, z: iz });
      impact = { x: ix, y: iy, z: iz, time: hi, grid: worldToGrid(ix, iz).label };
      break;
    }
    if (Math.abs(x) > ARTY_MAP_HALF + 200 || Math.abs(z) > ARTY_MAP_HALF + 200) {
      points.push({ x, y, z });
      impact = { x, y: Math.max(groundY, y), z, time: t, grid: worldToGrid(x, z).label, outOfBounds: true };
      break;
    }
    points.push({ x, y, z });
  }
  if (!impact) {
    const last = points[points.length - 1];
    impact = { x: last.x, y: Math.max(getArtyTerrainHeight(last.x, last.z), last.y), z: last.z, time: maxTime, grid: worldToGrid(last.x, last.z).label };
  }
  return { points, impact };
}

export function computeSpotterCorrection(battery, impactPos, targetPos, notchMeters = ARTY_NOTCH_METERS, ammoId = null, charge = null) {
  if (!battery || !impactPos || !targetPos) return null;
  const gunPos = getBatteryMuzzlePos(battery);
  const useAmmo = ammoId || battery.ammoId || 'he';
  const useCharge = charge ?? battery.charge ?? 3;
  const distHint = Math.hypot(targetPos.x - gunPos.x, targetPos.z - gunPos.z);
  const speed = getAmmoSpeed(useAmmo, useCharge, distHint);

  const azRad = Math.atan2(targetPos.x - gunPos.x, -(targetPos.z - gunPos.z));
  const fwdX = Math.sin(azRad);
  const fwdZ = -Math.cos(azRad);
  const rgtX = -fwdZ;
  const rgtZ = fwdX;
  const dx = impactPos.x - targetPos.x;
  const dz = impactPos.z - targetPos.z;
  const rightMeters = Math.round(dx * rgtX + dz * rgtZ);
  const overMeters = Math.round(dx * fwdX + dz * fwdZ);

  const azTgt = wrapAzDeg((Math.atan2(targetPos.x - gunPos.x, -(targetPos.z - gunPos.z)) * 180) / Math.PI);
  const azImp = wrapAzDeg((Math.atan2(impactPos.x - gunPos.x, -(impactPos.z - gunPos.z)) * 180) / Math.PI);
  const corrAzDeg = Number(shortestAzDiffDeg(azImp, azTgt).toFixed(2));

  const solTgt = solveBallisticAngle(gunPos, targetPos, speed, false);
  const solImp = solveBallisticAngle(gunPos, impactPos, speed, false);
  const corrElDeg = (solTgt.valid && solImp.valid)
    ? Number((solTgt.elevationDeg - solImp.elevationDeg).toFixed(2))
    : Number(clamp((-overMeters / 100) * 1.6, -20, 20).toFixed(2));

  const mStep = (notchMeters >= 5) ? notchMeters : ARTY_NOTCH_METERS;
  const corrRightClicks = Math.round(-rightMeters / mStep);
  const corrRangeClicks = Math.round(-overMeters / mStep);

  const missParts = [];
  if (Math.abs(rightMeters) >= 12) missParts.push(`${rightMeters > 0 ? '右' : '左'}${Math.abs(rightMeters)}m`);
  if (Math.abs(overMeters) >= 12) missParts.push(`${overMeters > 0 ? '奥' : '手前'}${Math.abs(overMeters)}m`);

  const corrParts = [];
  if (corrRightClicks !== 0) corrParts.push(`${corrRightClicks > 0 ? '右' : '左'}${Math.abs(corrRightClicks)}クリック`);
  if (corrRangeClicks !== 0) corrParts.push(`${corrRangeClicks > 0 ? '奥' : '手前'}${Math.abs(corrRangeClicks)}クリック`);

  const summaryText = (corrRightClicks === 0 && corrRangeClicks === 0)
    ? '誤差内（直撃圏）！'
    : `着弾:${missParts.length ? missParts.join('・') : '付近'} → 修正: ${corrParts.join(' / ')}`;

  return {
    rightMeters,
    overMeters,
    corrAzDeg,
    corrElDeg,
    corrRightClicks,
    corrRangeClicks,
    notchMeters: mStep,
    summaryText,
    grid: worldToGrid(impactPos.x, impactPos.z).label,
  };
}

export function isLineBlockedBySmoke(smokeClouds, x1, z1, x2, z2) {
  if (!smokeClouds || !smokeClouds.length) return false;
  const dx = x2 - x1;
  const dz = z2 - z1;
  const lenSq = dx * dx + dz * dz;
  for (const sm of smokeClouds) {
    if ((sm.life ?? sm.timer ?? 0) <= 0) continue;
    let t = 0;
    if (lenSq > 1e-4) t = clamp(((sm.x - x1) * dx + (sm.z - z1) * dz) / lenSq, 0, 1);
    const cx = x1 + dx * t;
    const cz = z1 + dz * t;
    if (Math.hypot(cx - sm.x, cz - sm.z) <= sm.radius) return true;
  }
  return false;
}

/**
 * True "AI Infantry = Artillery's Eyes" rule:
 * Checks whether (x, z) is spotted for `team`'s artillery by:
 *   1. Fresh spotter-shell reveal pings
 *   2. Exposed enemy batteries (revealTimer > 0)
 *   3. Alive members of friendly 5-man spotter infantry squads (with LOS / peek over low cover)
 * NOTE: Tanks do NOT spot for artillery! Killing a spotter squad blinds artillery in that sector.
 */
export function isSpottedForArtillery(world, team, x, z) {
  if (!world) return true;
  if (team !== 'blue' && team !== 'red') return true;

  for (const p of world.revealPings || []) {
    if (p.team === team && p.timer > 0) {
      if (Math.hypot(x - p.x, z - p.z) <= p.radius) return true;
    }
  }

  for (const eb of world.batteries || []) {
    if (!eb.alive || eb.team === team || eb.revealTimer <= 0) continue;
    if (Math.hypot(x - eb.x, z - eb.z) <= 35) return true;
  }

  const targetPos = { x, y: getArtyTerrainHeight(x, z) + 2.4, z };
  for (const sq of world.squads || []) {
    if (sq.team !== team || sq.aliveCount <= 0) continue;
    const formSpec = ARTY_FORMATION_SPECS[sq.formation] || ARTY_FORMATION_SPECS.compact;
    for (const m of sq.members || []) {
      if (!m.alive) continue;
      if (Math.hypot(x - m.x, z - m.z) > formSpec.sight) continue;
      // Taking cover allows periscope/peek observation over low walls/around corners
      const eyeY = sq.state === 'taking_cover' ? m.y + 4.8 : m.y + 2.0;
      if (hasTankLineOfSight({ x: m.x, y: eyeY, z: m.z }, targetPos, world.smokeClouds, world.buildingStates, ARTY_MAP)) {
        return true;
      }
      if (sq.state === 'taking_cover' && !isLineBlockedBySmoke(world.smokeClouds, m.x, m.z, x, z)) {
        // Peek laterally around building edge to keep tracking an engaged tank behind cover
        if (Math.hypot(x - m.x, z - m.z) <= formSpec.sight * 0.72) return true;
      }
    }
  }
  return false;
}

export function isVisibleToTeam(world, team, x, z) {
  if (!world) return true;
  if (team !== 'blue' && team !== 'red') return true;
  if (isSpottedForArtillery(world, team, x, z)) return true;
  // Friendly tanks also have local direct sight for HUD/overview
  const tp = { x, y: getArtyTerrainHeight(x, z) + 2.2, z };
  for (const t of world.tanks || []) {
    if (!t.alive || t.team !== team) continue;
    if (Math.hypot(x - t.pos.x, z - t.pos.z) <= 240) {
      if (hasTankLineOfSight({ x: t.pos.x, y: t.pos.y + 2.8, z: t.pos.z }, tp, world.smokeClouds, world.buildingStates, ARTY_MAP)) {
        return true;
      }
    }
  }
  return false;
}

function getTankMuzzlePos(tank, spec) {
  const fwd = getForwardVec2(tank.turretYaw);
  const gdir = getGunDir(tank.turretYaw, tank.gunPitch);
  const turretBaseY = tank.pos.y + spec.size.h + spec.size.turretH * 0.48;
  const dist = spec.size.barrelL + 0.6;
  return {
    x: tank.pos.x + fwd.x * 0.4 + gdir.x * dist,
    y: turretBaseY + gdir.y * dist,
    z: tank.pos.z + fwd.z * 0.4 + gdir.z * dist,
    dir: gdir,
  };
}

function raySegmentDistSq2D(px, py, pz, x1, y1, z1, x2, y2, z2) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const dz = z2 - z1;
  const lenSq = dx * dx + dy * dy + dz * dz;
  if (lenSq < 1e-6) return (px - x1) ** 2 + (py - y1) ** 2 + (pz - z1) ** 2;
  const t = clamp(((px - x1) * dx + (py - y1) * dy + (pz - z1) * dz) / lenSq, 0, 1);
  return (px - (x1 + dx * t)) ** 2 + (py - (y1 + dy * t)) ** 2 + (pz - (z1 + dz * t)) ** 2;
}

export class ArtyWorld {
  constructor(opts = {}) {
    this.map = ARTY_MAP;
    this.matchDuration = opts.matchDuration ?? ARTY_MATCH_DURATION;
    this.targetScore = opts.targetScore ?? ARTY_TARGET_SCORE;
    this.windIdx = typeof opts.windIdx === 'number' ? opts.windIdx : null;
    this._fixedWind = opts.wind || null;
    this._nextId = 1;
    this.resetMatch(opts);
  }

  _id(prefix) {
    return `${prefix}_${this._nextId++}`;
  }

  resetMatch(opts = {}) {
    if (typeof opts.windIdx === 'number') this.windIdx = opts.windIdx;
    else if ('windIdx' in opts && opts.windIdx === null) this.windIdx = null;
    if (opts.wind) this._fixedWind = opts.wind;

    this._nextId = 1;
    this.elapsed = 0;
    this.tick = 0;
    this.ended = false;
    this.winnerTeam = null;
    this.endReason = '';
    this.events = [];
    this.shells = [];
    this.tankShells = [];
    this.craters = [];
    this.blasts = [];
    this.spotSmokes = [];
    this.smokeClouds = [];
    this.revealPings = [];
    this.fireTracers = [];
    this.supportRequests = [];
    this.teamScore = { blue: 0, red: 0 };

    if (opts.wind) {
      this.wind = { ...opts.wind };
    } else if (this._fixedWind && !opts.randomizeWind) {
      this.wind = { ...this._fixedWind };
    } else if (typeof this.windIdx === 'number' && !opts.randomizeWind) {
      this.wind = { ...ARTY_WIND_PRESETS[Math.abs(this.windIdx) % ARTY_WIND_PRESETS.length] };
    } else {
      this.wind = generateRandomWind();
    }

    // Building destruction state (0 intact, 1 damaged, 2 rubble)
    this.buildingStates = {};
    for (const b of ARTY_BUILDINGS) {
      const prof = getBuildingDestructionProfile(b);
      this.buildingStates[b.id] = { hp: prof.maxHp, maxHp: prof.maxHp, state: 0 };
    }

    // Cap zones A/B/C
    this.capZones = ARTY_CAP_ZONES.map((z) => ({
      ...z,
      owner: null, // 'blue' | 'red' | null
      progress: 0, // -1 (red) .. +1 (blue)
    }));

    // 2 Blue + 2 Red Field Artillery Batteries
    const makeBat = (id, team, name, x, z, isPlayer, colTag) => {
      const y = getArtyTerrainHeight(x, z);
      const facing = team === 'blue' ? 0 : 180;
      const g = worldToGrid(x, z);
      return {
        id,
        team,
        name,
        isPlayer,
        colTag,
        x,
        y,
        z,
        spawnX: x,
        spawnZ: z,
        col: g.col,
        row: g.row,
        grid: g.label,
        azimuthDeg: facing,
        elevationDeg: 22,
        targetAzimuthDeg: facing,
        targetElevationDeg: 22,
        slewing: false,
        slewRemainSec: 0,
        charge: 3,
        ammoId: 'he',
        powerLevel: 2,
        directMode: false,
        hp: ARTY_BATTERY_MAX_HP,
        maxHp: ARTY_BATTERY_MAX_HP,
        alive: true,
        respawnTimer: 0,
        stowed: false,
        deployTimer: 0,
        driveYaw: team === 'blue' ? 0 : Math.PI,
        lastFirePos: null,
        reloadTimer: 0,
        reloadMax: ARTY_AMMO_TYPES.he.reloadSec,
        manualBreech: false,
        breechState: 'loaded', // 'empty' | 'loading' | 'loaded'
        loadedAmmoId: 'he',
        loadedPowerLevel: 2,
        loadingAmmoId: null,
        loadingPowerLevel: null,
        loadTimer: 0,
        loadTotal: 0,
        exposure: 0,
        revealTimer: 0,
        recoil: 0,
        score: 0,
        kills: 0,
        shots: 0,
        hits: 0,
        lastImpact: null,
        aiTargetId: null,
        aiFireWait: 1.0 + detHash(x * 0.1 + z * 0.03) * 2.0,
        aiSpottedOnce: false,
      };
    };

    this.batteries = [
      makeBat('blue_1', 'blue', '青 第1砲隊', -260, 760, true, '#5eb0ff'),
      makeBat('blue_2', 'blue', '青 第2砲隊', 260, 760, false, '#7dffb2'),
      makeBat('red_1', 'red', '赤 第1砲隊', -260, -760, false, '#ff6b5c'),
      makeBat('red_2', 'red', '赤 第2砲隊', 260, -760, false, '#ff9d66'),
    ];

    // 4 x 5-Man AI Spotter Infantry Squads (one dedicated squad per battery)
    this.squads = this.batteries.map((bat, idx) => {
      const forwardZ = bat.team === 'blue' ? 320 : -320;
      const startX = bat.x * 0.85;
      const sq = this._createSquad(bat, startX, forwardZ, { x: idx % 2 === 0 ? -360 : 360, z: bat.team === 'blue' ? 140 : -140 });
      return sq;
    });

    // 5 Blue + 5 Red Real WW2 Tanks
    const makeTank = (id, team, tankType, x, z, isPlayer = false) => {
      const spec = getTankSpec(tankType);
      const yaw = team === 'blue' ? 0 : Math.PI;
      const y = getArtyTerrainHeight(x, z);
      return {
        id,
        team,
        name: `${team === 'blue' ? '青' : '赤'} ${spec.shortName}`,
        tankType: spec.id,
        isPlayer,
        pos: { x, y, z },
        spawnPos: { x, z },
        hullYaw: yaw,
        turretYaw: yaw,
        gunPitch: 0,
        speed: 0,
        gearNotch: 0,
        activeGear: 0,
        shiftTimer: 0,
        shifting: false,
        pivotTurning: false,
        hatchOpen: false,
        turretDamaged: false,
        engineDamaged: false,
        commanderInjured: false,
        repairing: false,
        repairProgress: 0,
        hp: spec.hp,
        maxHp: spec.hp,
        alive: true,
        respawnTimer: 0,
        trackTimer: 0,
        reloadTimer: 0,
        reloadMax: spec.reloadSec,
        clipSize: spec.clipSize || 0,
        clipLeft: spec.clipSize || 0,
        clipRemaining: spec.clipSize || 0,
        mgTimer: 0,
        smokeCharges: spec.smokeCharges || 2,
        smokeCd: 0,
        ammoType: 'ap',
        ammoAp: spec.ammoAp || 30,
        ammoHe: spec.ammoHe || 14,
        ammoMg: spec.ammoMg || 600,
        recoil: 0,
        kills: 0,
        deaths: 0,
        score: 0,
        fireFlashTimer: 0,
        aiState: { avoidSign: 1, laneIdx: 0 },
      };
    };

    this.tanks = [
      makeTank('blue_t1', 'blue', 'sherman', -80, 620, true),
      makeTank('blue_t2', 'blue', 'm4a1', -320, 620),
      makeTank('blue_t3', 'blue', 't34_85', 80, 620),
      makeTank('blue_t4', 'blue', 'sherman', 320, 620),
      makeTank('blue_t5', 'blue', 'kv2', 0, 680),
      makeTank('red_t1', 'red', 'pz4h', -80, -620),
      makeTank('red_t2', 'red', 'tiger1', -320, -620),
      makeTank('red_t3', 'red', 'panther', 80, -620),
      makeTank('red_t4', 'red', 'stug3g', 320, -620),
      makeTank('red_t5', 'red', 'pz2l', 0, -680),
    ];

    this._rebuildSupportRequests();
  }

  _createSquad(bat, x, z, initialOrder = null) {
    const facingYaw = bat.team === 'blue' ? 0 : Math.PI;
    const roles = ['officer', 'rifleman', 'rifleman', 'rifleman', 'gunner'];
    const formation = 'compact';
    const spread = ARTY_FORMATION_SPECS[formation].spreadM;
    const members = SQUAD_SLOT_OFFSETS.map(([ox, oz], idx) => {
      const mx = clamp(x + ox * spread, -ARTY_BOUNDARY + 20, ARTY_BOUNDARY - 20);
      const mz = clamp(z + oz * spread * (bat.team === 'blue' ? 1 : -1), -ARTY_BOUNDARY + 20, ARTY_BOUNDARY - 20);
      return {
        idx,
        role: roles[idx],
        alive: true,
        hp: ARTY_SOLDIER_MAX_HP,
        maxHp: ARTY_SOLDIER_MAX_HP,
        x: mx,
        y: getArtyTerrainHeight(mx, mz),
        z: mz,
        yaw: facingYaw,
        crouched: false,
        fireTimer: detHash((idx + 1) * 3.7 + x) * 0.8,
      };
    });
    return {
      id: `sq_${bat.id}`,
      batteryId: bat.id,
      team: bat.team,
      name: `${bat.name} 観測班`,
      x,
      z,
      facingYaw,
      formation,
      state: 'moving', // 'moving' | 'observing' | 'taking_cover' | 'fighting_infantry' | 'respawning'
      orderTarget: initialOrder ? { x: initialOrder.x, z: initialOrder.z } : null,
      coverTarget: null,
      members,
      aliveCount: ARTY_SQUAD_SIZE,
      respawnTimer: 0,
      spottedEnemyCount: 0,
      kills: 0,
    };
  }

  emitEvent(ev) { this.events.push(ev); }
  consumeEvents() {
    if (!this.events.length) return [];
    const out = this.events;
    this.events = [];
    return out;
  }

  getBattery(id) {
    return this.batteries.find((b) => b.id === id) || this.batteries[0];
  }

  getSquad(idOrBatteryId) {
    return this.squads.find((s) => s.id === idOrBatteryId || s.batteryId === idOrBatteryId) || null;
  }

  getTank(id) {
    return this.tanks.find((t) => t.id === id) || null;
  }

  orderSquad(batteryIdOrSquadId, wx, wz) {
    const sq = this.getSquad(batteryIdOrSquadId);
    if (!sq) return null;
    const tx = clamp(wx, -ARTY_BOUNDARY + 25, ARTY_BOUNDARY - 25);
    const tz = clamp(wz, -ARTY_BOUNDARY + 25, ARTY_BOUNDARY - 25);
    sq.orderTarget = { x: tx, z: tz };
    sq.coverTarget = null;
    if (sq.aliveCount > 0) sq.state = 'moving';
    this.emitEvent({
      type: 'squadOrdered',
      squadId: sq.id,
      batteryId: sq.batteryId,
      team: sq.team,
      x: tx,
      z: tz,
      grid: worldToGrid(tx, tz).label,
    });
    return sq;
  }

  setSquadFormation(batteryIdOrSquadId, formation) {
    const sq = this.getSquad(batteryIdOrSquadId);
    if (!sq) return false;
    const next = formation === 'dispersed' ? 'dispersed' : 'compact';
    if (sq.formation === next) return true;
    sq.formation = next;
    this.emitEvent({
      type: 'squadFormationChanged',
      squadId: sq.id,
      batteryId: sq.batteryId,
      team: sq.team,
      formation: next,
      label: ARTY_FORMATION_SPECS[next].label,
    });
    return true;
  }

  setBatteryManualBreech(batteryId, enabled) {
    const bat = this.getBattery(batteryId);
    if (!bat) return false;
    const next = Boolean(enabled);
    if (bat.manualBreech === next) return true;
    bat.manualBreech = next;
    if (next) {
      if (bat.reloadTimer > 0) {
        bat.breechState = 'loading';
        bat.loadingAmmoId = bat.ammoId;
        bat.loadingPowerLevel = bat.powerLevel;
        bat.loadTimer = bat.reloadTimer;
        bat.loadTotal = Math.max(bat.reloadTimer, bat.reloadMax || 1);
        bat.loadedAmmoId = null;
        bat.loadedPowerLevel = null;
        bat.reloadTimer = 0;
      } else {
        bat.breechState = 'empty';
        bat.loadedAmmoId = null;
        bat.loadedPowerLevel = null;
        bat.loadingAmmoId = null;
        bat.loadingPowerLevel = null;
        bat.loadTimer = 0;
        bat.loadTotal = 0;
      }
    } else {
      if (bat.breechState === 'loading' && bat.loadTimer > 0) {
        bat.reloadTimer = bat.loadTimer;
        bat.reloadMax = Math.max(bat.loadTimer, bat.loadTotal || 1);
      }
      bat.breechState = 'loaded';
      bat.loadedAmmoId = bat.ammoId;
      bat.loadedPowerLevel = bat.powerLevel;
      bat.loadingAmmoId = null;
      bat.loadingPowerLevel = null;
      bat.loadTimer = 0;
      bat.loadTotal = 0;
    }
    return true;
  }

  loadBattery(batteryId, ammoIdOverride = null, powerLevelOverride = null) {
    if (this.ended) return false;
    const bat = this.getBattery(batteryId);
    if (!bat || !bat.alive || bat.stowed || bat.deployTimer > 0) return false;
    const ammoId = (ammoIdOverride && ARTY_AMMO_TYPES[ammoIdOverride]) ? ammoIdOverride : (bat.ammoId || 'he');
    const pLvl = clamp(Math.round(powerLevelOverride ?? bat.powerLevel ?? 2), 1, 3);
    if (!bat.manualBreech) {
      bat.ammoId = ammoId;
      bat.powerLevel = pLvl;
      return true;
    }
    if (bat.breechState === 'loading' && bat.loadingAmmoId === ammoId && bat.loadingPowerLevel === pLvl) return false;
    if (bat.breechState === 'loaded' && bat.loadedAmmoId === ammoId && bat.loadedPowerLevel === pLvl) return false;

    const ammo = ARTY_AMMO_TYPES[ammoId];
    const power = ARTY_POWER_LEVELS[pLvl] || ARTY_POWER_LEVELS[2];
    const duration = ammo.reloadSec * power.reloadMult;
    bat.ammoId = ammoId;
    bat.powerLevel = pLvl;
    bat.breechState = 'loading';
    bat.loadedAmmoId = null;
    bat.loadedPowerLevel = null;
    bat.loadingAmmoId = ammoId;
    bat.loadingPowerLevel = pLvl;
    bat.loadTimer = duration;
    bat.loadTotal = duration;
    bat.reloadTimer = 0;
    bat.reloadMax = duration;
    this.emitEvent({
      type: 'batteryLoadStart',
      batteryId: bat.id,
      team: bat.team,
      isPlayer: bat.isPlayer,
      ammoId,
      powerLevel: pLvl,
      duration,
    });
    return true;
  }

  toggleBatteryDeploy(batteryId) {
    if (this.ended) return false;
    const bat = this.getBattery(batteryId);
    if (!bat || !bat.alive || bat.deployTimer > 0) return false;
    bat.stowed = !bat.stowed;
    bat.deployTimer = ARTY_DEPLOY_TRANSITION_SEC;
    let breechCleared = false;
    if (bat.stowed) {
      bat.driveYaw = -(bat.azimuthDeg * Math.PI) / 180;
      if (bat.manualBreech && bat.breechState !== 'empty') {
        bat.breechState = 'empty';
        bat.loadedAmmoId = null;
        bat.loadedPowerLevel = null;
        bat.loadingAmmoId = null;
        bat.loadingPowerLevel = null;
        bat.loadTimer = 0;
        bat.loadTotal = 0;
        breechCleared = true;
      }
    }
    this.emitEvent({
      type: 'batteryDeployChange',
      batteryId: bat.id,
      team: bat.team,
      stowed: bat.stowed,
      breechCleared,
      grid: bat.grid,
    });
    return true;
  }

  fireBattery(batteryId, powerLevelOverride = null, directSpeedOverride = null) {
    if (this.ended) return null;
    const bat = this.getBattery(batteryId);
    if (!bat || !bat.alive || bat.stowed || bat.deployTimer > 0 || bat.slewing) return null;

    let ammo;
    let pLvl;
    let power;
    if (bat.manualBreech) {
      if (bat.breechState !== 'loaded') return null;
      ammo = ARTY_AMMO_TYPES[bat.loadedAmmoId || bat.ammoId] || ARTY_AMMO_TYPES.he;
      pLvl = clamp(Math.round(bat.loadedPowerLevel ?? bat.powerLevel ?? 2), 1, 3);
      power = ARTY_POWER_LEVELS[pLvl] || ARTY_POWER_LEVELS[2];
      bat.breechState = 'empty';
      bat.loadedAmmoId = null;
      bat.loadedPowerLevel = null;
      bat.loadingAmmoId = null;
      bat.loadingPowerLevel = null;
      bat.loadTimer = 0;
      bat.loadTotal = 0;
      bat.reloadTimer = 0;
      bat.reloadMax = ammo.reloadSec * power.reloadMult;
    } else {
      if (bat.reloadTimer > 0) return null;
      ammo = ARTY_AMMO_TYPES[bat.ammoId] || ARTY_AMMO_TYPES.he;
      pLvl = clamp(Math.round(powerLevelOverride ?? bat.powerLevel ?? 2), 1, 3);
      power = ARTY_POWER_LEVELS[pLvl] || ARTY_POWER_LEVELS[2];
      const reloadSec = ammo.reloadSec * power.reloadMult;
      bat.reloadTimer = reloadSec;
      bat.reloadMax = reloadSec;
      bat.powerLevel = pLvl;
    }

    bat.lastFirePos = { x: bat.x, z: bat.z };
    bat.exposure = Math.min(100, bat.exposure + power.exposure);
    if (bat.exposure >= 100) {
      bat.revealTimer = ARTY_REVEAL_DURATION;
      this.emitEvent({
        type: 'batteryRevealed',
        batteryId: bat.id,
        batteryName: bat.name,
        team: bat.team,
        grid: bat.grid,
        duration: ARTY_REVEAL_DURATION,
      });
    }

    const useSpeed = Number.isFinite(directSpeedOverride) && directSpeedOverride > 0
      ? directSpeedOverride
      : (ammo.directCapable && bat.directMode ? ARTY_DIRECT_SPEED : ARTY_CHARGES[clamp(bat.charge - 1, 0, 2)]);

    const origin = getBatteryMuzzlePos(bat);
    const vel = velocityFromAngles(bat.azimuthDeg, bat.elevationDeg, useSpeed);
    const shell = {
      id: this._id('sh'),
      batteryId: bat.id,
      team: bat.team,
      isPlayer: Boolean(bat.isPlayer),
      ammoId: ammo.id,
      powerLevel: pLvl,
      isSpotting: Boolean(power.isSpotting),
      burstHeight: ammo.burstHeight || 0,
      speed: useSpeed,
      x: origin.x, y: origin.y, z: origin.z,
      vx: vel.vx, vy: vel.vy, vz: vel.vz,
      age: 0, maxAge: 18,
      trail: [{ x: origin.x, y: origin.y, z: origin.z }],
    };
    this.shells.push(shell);
    bat.shots++;
    bat.recoil = 1.0;

    this.emitEvent({
      type: 'fire',
      shellId: shell.id,
      batteryId: bat.id,
      team: bat.team,
      isPlayer: bat.isPlayer,
      ammoId: ammo.id,
      powerLevel: pLvl,
      isSpotting: shell.isSpotting,
      pos: [origin.x, origin.y, origin.z],
      direct: useSpeed >= ARTY_DIRECT_SPEED - 1,
    });
    return shell;
  }

  _damageBuilding(bId, dmg) {
    const b = ARTY_BUILDINGS.find((x) => x.id === bId);
    if (!b || dmg <= 0) return;
    const stObj = this.buildingStates[bId];
    if (!stObj || stObj.state >= 2) return;
    const prof = getBuildingDestructionProfile(b);
    if (!prof.destructible) return;
    stObj.hp = Math.max(0, stObj.hp - dmg);
    const prevState = stObj.state;
    if (stObj.hp <= 0) stObj.state = 2;
    else if (prof.hasHalfStage && stObj.hp <= stObj.maxHp * 0.52) stObj.state = 1;
    if (stObj.state !== prevState) {
      this.emitEvent({
        type: stObj.state >= 2 ? 'buildingCollapsed' : 'buildingDamaged',
        buildingId: bId,
        state: stObj.state,
        x: b.x,
        y: getArtyTerrainHeight(b.x, b.z) + b.h * 0.5,
        z: b.z,
      });
    }
  }

  _damageInfantryMember(sq, m, dmg, killerName, killerTeam, weaponLabel, shooterBat = null, shooterTank = null) {
    if (!m.alive || sq.aliveCount <= 0) return false;
    m.hp = Math.max(0, m.hp - dmg);
    if (m.hp > 0) return false;
    m.alive = false;
    sq.aliveCount = sq.members.filter((x) => x.alive).length;
    this.teamScore[killerTeam] = (this.teamScore[killerTeam] || 0) + 18;
    if (shooterBat) { shooterBat.score += 18; shooterBat.kills++; }
    if (shooterTank) { shooterTank.score += 18; shooterTank.kills++; }

    if (sq.aliveCount === 0) {
      sq.state = 'respawning';
      sq.respawnTimer = ARTY_SQUAD_RESPAWN_SEC;
      this.teamScore[killerTeam] = (this.teamScore[killerTeam] || 0) + 80;
      if (shooterBat) shooterBat.score += 80;
      if (shooterTank) shooterTank.score += 80;
      this.emitEvent({
        type: 'squadWiped',
        squadId: sq.id,
        batteryId: sq.batteryId,
        team: sq.team,
        killerTeam,
        killerName,
        weaponLabel,
        respawnSec: ARTY_SQUAD_RESPAWN_SEC,
        x: sq.x,
        y: getArtyTerrainHeight(sq.x, sq.z) + 3,
        z: sq.z,
      });
    }
    return true;
  }

  _detonateShell(sh, ix, iy, iz, airburst = false) {
    const ammo = ARTY_AMMO_TYPES[sh.ammoId] || ARTY_AMMO_TYPES.he;
    const power = ARTY_POWER_LEVELS[sh.powerLevel] || ARTY_POWER_LEVELS[2];
    const shooter = this.getBattery(sh.batteryId);
    const grid = worldToGrid(ix, iz).label;
    const groundY = getArtyTerrainHeight(ix, iz);

    this.blasts.push({
      id: this._id('bl'),
      x: ix, y: airburst ? iy : groundY, z: iz,
      groundY,
      ammoId: ammo.id,
      airburst,
      isSpotting: Boolean(sh.isSpotting),
      radius: ammo.blastRadius,
      timer: ammo.isSmoke ? 1.8 : 2.2,
      maxTimer: ammo.isSmoke ? 1.8 : 2.2,
    });

    this.revealPings.push({
      team: sh.team,
      x: ix,
      z: iz,
      radius: power.revealRadius,
      timer: power.revealDuration,
    });
    if (this.revealPings.length > 18) this.revealPings.shift();

    if (ammo.isSmoke) {
      const dur = ammo.smokeDuration || 26;
      this.smokeClouds.push({
        id: this._id('sc'),
        team: sh.team,
        x: ix, y: groundY, z: iz,
        radius: ammo.blastRadius,
        timer: dur,
        life: dur,
        maxTimer: dur,
      });
      if (this.smokeClouds.length > 10) this.smokeClouds.shift();
    } else {
      if (sh.isSpotting) {
        this.spotSmokes.push({
          id: this._id('sm'),
          team: sh.team,
          x: ix, y: groundY, z: iz,
          batteryId: sh.batteryId,
          timer: 12, maxTimer: 12,
        });
        if (this.spotSmokes.length > 10) this.spotSmokes.shift();
      }
      this.craters.push({ x: ix, y: groundY, z: iz, r: Math.max(4, ammo.blastRadius * 0.24) });
      if (this.craters.length > 48) this.craters.shift();
    }

    if (shooter) {
      shooter.lastImpact = {
        x: ix, y: groundY, z: iz,
        grid,
        ammoId: ammo.id,
        powerLevel: sh.powerLevel,
        charge: shooter.charge,
        time: this.elapsed,
      };
    }

    this.emitEvent({
      type: 'impact',
      shellId: sh.id,
      batteryId: sh.batteryId,
      team: sh.team,
      isPlayer: sh.isPlayer,
      ammoId: ammo.id,
      airburst,
      isSmoke: Boolean(ammo.isSmoke),
      x: ix, y: iy, z: iz,
      grid,
      radius: ammo.blastRadius,
    });

    if (ammo.isSmoke) return;

    // Damage nearby buildings!
    if (ammo.buildingDmg > 0) {
      for (const b of ARTY_BUILDINGS) {
        const stObj = this.buildingStates[b.id];
        if (!stObj || stObj.state >= 2) continue;
        const d = Math.hypot(b.x - ix, b.z - iz);
        const reach = ammo.blastRadius + Math.max(b.w, b.d) * 0.5;
        if (d <= reach) {
          const falloff = Math.max(0.35, 1 - d / (reach + 5));
          this._damageBuilding(b.id, ammo.buildingDmg * power.dmgMult * falloff);
        }
      }
    }

    let anyHit = false;

    // Damage enemy 5-man spotter infantry members (spread out = far fewer casualties!)
    for (const sq of this.squads) {
      if (sq.team === sh.team || sq.aliveCount <= 0) continue;
      for (const m of sq.members) {
        if (!m.alive) continue;
        const d = Math.hypot(m.x - ix, m.z - iz);
        if (d > ammo.blastRadius) continue;
        const falloff = d < 6 ? 1.0 : Math.max(0.3, 1 - d / ammo.blastRadius);
        const coverMult = (!airburst && m.crouched) ? 0.65 : 1.0;
        const dmg = ammo.baseDamage * power.dmgMult * falloff * (ammo.mult.infantry ?? 1.0) * coverMult;
        anyHit = true;
        this._damageInfantryMember(sq, m, dmg, shooter?.name || '砲兵', sh.team, ammo.short, shooter, null);
      }
    }

    // Damage enemy WW2 tanks
    for (const t of this.tanks) {
      if (!t.alive || t.team === sh.team) continue;
      const d = Math.hypot(t.pos.x - ix, t.pos.z - iz);
      const eff = ammo.blastRadius + 4.5;
      if (d > eff) continue;
      const falloff = d < 5.0 ? 1.0 : Math.max(0.28, 1 - d / eff);
      const dmg = Math.max(8, Math.round(ammo.baseDamage * power.dmgMult * falloff * (ammo.mult.tank ?? 0.8)));
      t.hp = Math.max(0, t.hp - dmg);
      if (ammo.id === 'he' || d < ammo.blastRadius * 0.65) {
        t.trackTimer = Math.max(t.trackTimer, 6.0);
      }
      anyHit = true;
      if (t.hp <= 0) this._destroyTank(t, sh.team, shooter?.name || '砲兵', ammo.short, shooter, null);
    }

    // Damage enemy artillery batteries
    for (const other of this.batteries) {
      if (!other.alive || other.team === sh.team) continue;
      const d = Math.hypot(other.x - ix, other.z - iz);
      const eff = Math.max(16, ammo.blastRadius + 6);
      if (d > eff) continue;
      const falloff = d < 6 ? 1.0 : Math.max(0.3, 1 - d / eff);
      const vuln = (other.stowed || other.deployTimer > 0) ? ARTY_UNDEPLOYED_DMG_MULT : 1.0;
      const dmg = Math.max(10, Math.round(ammo.baseDamage * power.dmgMult * falloff * (ammo.mult.battery ?? 1.0) * vuln));
      other.hp = Math.max(0, other.hp - dmg);
      other.revealTimer = Math.max(other.revealTimer, 10.0);
      anyHit = true;
      if (other.hp <= 0) this._destroyBattery(other, sh.team, shooter?.name || '砲兵', ammo.short, shooter, null);
    }

    if (anyHit && shooter) shooter.hits++;
    this._checkEnd();
  }

  _destroyTank(t, killerTeam, killerName, weaponLabel, shooterBat = null, shooterTank = null) {
    t.alive = false;
    t.deaths = (t.deaths || 0) + 1;
    t.respawnTimer = ARTY_TANK_RESPAWN_SEC;
    t.speed = 0;
    t.gearNotch = 0;
    t.activeGear = 0;
    t.pivotTurning = false;
    t.repairing = false;
    t.repairProgress = 0;
    this.teamScore[killerTeam] = (this.teamScore[killerTeam] || 0) + 150;
    if (shooterBat) { shooterBat.kills++; shooterBat.score += 150; }
    if (shooterTank) { shooterTank.kills++; shooterTank.score += 150; }
    this.emitEvent({
      type: 'tankKill',
      tankId: t.id,
      attackerId: shooterTank?.id || null,
      pos: [t.pos.x, t.pos.y, t.pos.z],
    });
    this.emitEvent({
      type: 'unitDestroyed',
      team: killerTeam,
      killerName,
      weaponLabel,
      unitId: t.id,
      unitKind: 'tank',
      unitName: t.name,
      score: 150,
      x: t.pos.x, y: t.pos.y + 3, z: t.pos.z,
    });
  }

  _destroyBattery(other, killerTeam, killerName, weaponLabel, shooterBat = null, shooterTank = null) {
    other.alive = false;
    other.respawnTimer = ARTY_BATTERY_RESPAWN_SEC;
    other.exposure = 0;
    other.revealTimer = 0;
    this.teamScore[killerTeam] = (this.teamScore[killerTeam] || 0) + 200;
    if (shooterBat) { shooterBat.kills++; shooterBat.score += 200; }
    if (shooterTank) { shooterTank.kills++; shooterTank.score += 200; }
    this.emitEvent({
      type: 'batteryDestroyed',
      team: killerTeam,
      killerName,
      weaponLabel,
      victimId: other.id,
      victimName: other.name,
      respawnSec: ARTY_BATTERY_RESPAWN_SEC,
      score: 200,
      x: other.x, y: other.y + 3, z: other.z,
    });
  }

  _stepSquads(dt) {
    for (const sq of this.squads) {
      const parentBat = this.getBattery(sq.batteryId);
      if (sq.aliveCount <= 0) {
        sq.state = 'respawning';
        sq.respawnTimer = Math.max(0, sq.respawnTimer - dt);
        if (sq.respawnTimer <= 0) {
          // Respawn directly at parent artillery battery's CURRENT location!
          const spawnX = parentBat && parentBat.alive ? parentBat.x : (ARTY_REPAIR_BASES.find((b) => b.team === sq.team)?.x || 0);
          const spawnZ = parentBat && parentBat.alive ? parentBat.z : (ARTY_REPAIR_BASES.find((b) => b.team === sq.team)?.z || 0);
          const formSpec = ARTY_FORMATION_SPECS[sq.formation] || ARTY_FORMATION_SPECS.compact;
          sq.x = spawnX;
          sq.z = spawnZ;
          sq.facingYaw = sq.team === 'blue' ? 0 : Math.PI;
          sq.coverTarget = null;
          sq.members.forEach((m, idx) => {
            const [ox, oz] = SQUAD_SLOT_OFFSETS[idx];
            m.alive = true;
            m.hp = ARTY_SOLDIER_MAX_HP;
            m.x = clamp(spawnX + ox * formSpec.spreadM, -ARTY_BOUNDARY + 20, ARTY_BOUNDARY - 20);
            m.z = clamp(spawnZ + oz * formSpec.spreadM * (sq.team === 'blue' ? 1 : -1), -ARTY_BOUNDARY + 20, ARTY_BOUNDARY - 20);
            m.y = getArtyTerrainHeight(m.x, m.z);
            m.crouched = false;
            m.fireTimer = 0.3;
          });
          sq.aliveCount = ARTY_SQUAD_SIZE;
          sq.state = sq.orderTarget ? 'moving' : 'observing';
          this.emitEvent({
            type: 'squadRespawned',
            squadId: sq.id,
            batteryId: sq.batteryId,
            team: sq.team,
            x: spawnX,
            z: spawnZ,
            grid: worldToGrid(spawnX, spawnZ).label,
          });
        }
        continue;
      }

      const formSpec = ARTY_FORMATION_SPECS[sq.formation] || ARTY_FORMATION_SPECS.compact;

      // 1. Check nearby hostile tank confrontation (NO AT weapons: hide & observe!)
      let nearTank = null;
      let nearTankDist = Infinity;
      for (const t of this.tanks) {
        if (!t.alive || t.team === sq.team) continue;
        const d = Math.hypot(t.pos.x - sq.x, t.pos.z - sq.z);
        if (d > 260) continue;
        const sqY = getArtyTerrainHeight(sq.x, sq.z) + 2.0;
        const hasLos = hasTankLineOfSight({ x: t.pos.x, y: t.pos.y + 2.8, z: t.pos.z }, { x: sq.x, y: sqY, z: sq.z }, this.smokeClouds, this.buildingStates, ARTY_MAP);
        if (hasLos || d < 135) {
          if (d < nearTankDist) {
            nearTankDist = d;
            nearTank = t;
          }
        }
      }

      let moveX = sq.x;
      let moveZ = sq.z;
      let shouldMove = false;
      let crouching = false;

      if (nearTank) {
        sq.state = 'taking_cover';
        crouching = true;
        const cov = findCoverBehindObstacle(sq.x, sq.z, nearTank.pos.x, nearTank.pos.z, this.buildingStates, 115);
        if (cov) {
          sq.coverTarget = { x: cov.x, z: cov.z, buildingId: cov.buildingId };
          moveX = cov.x;
          moveZ = cov.z;
          shouldMove = Math.hypot(cov.x - sq.x, cov.z - sq.z) > 4.0;
        } else if (nearTankDist < 120) {
          // No obstacle nearby: pull back away from the tank while staying low
          const dx = sq.x - nearTank.pos.x;
          const dz = sq.z - nearTank.pos.z;
          const dl = Math.max(1e-3, Math.hypot(dx, dz));
          moveX = clamp(sq.x + (dx / dl) * 24, -ARTY_BOUNDARY + 20, ARTY_BOUNDARY - 20);
          moveZ = clamp(sq.z + (dz / dl) * 24, -ARTY_BOUNDARY + 20, ARTY_BOUNDARY - 20);
          shouldMove = true;
        }
      } else {
        sq.coverTarget = null;
        if (sq.orderTarget) {
          const dOrd = Math.hypot(sq.orderTarget.x - sq.x, sq.orderTarget.z - sq.z);
          if (dOrd > 10) {
            sq.state = 'moving';
            moveX = sq.orderTarget.x;
            moveZ = sq.orderTarget.z;
            shouldMove = true;
          } else {
            sq.state = 'observing';
            crouching = true;
          }
        } else {
          sq.state = 'observing';
          crouching = true;
        }
      }

      if (shouldMove) {
        const dx = moveX - sq.x;
        const dz = moveZ - sq.z;
        const d = Math.hypot(dx, dz);
        const step = Math.min(d, formSpec.speed * dt);
        sq.x = clamp(sq.x + (dx / d) * step, -ARTY_BOUNDARY + 20, ARTY_BOUNDARY - 20);
        sq.z = clamp(sq.z + (dz / d) * step, -ARTY_BOUNDARY + 20, ARTY_BOUNDARY - 20);
        sq.facingYaw = Math.atan2(-dx, -dz);
      }

      // 2. Squad-vs-squad infantry combat & attrition (<= 210m clear LOS)
      const enemyMembers = [];
      for (const esq of this.squads) {
        if (esq.team === sq.team || esq.aliveCount <= 0) continue;
        for (const em of esq.members) {
          if (!em.alive) continue;
          const d = Math.hypot(em.x - sq.x, em.z - sq.z);
          if (d <= 210) enemyMembers.push({ sq: esq, m: em, d });
        }
      }
      let fightingInf = false;
      for (const m of sq.members) {
        if (!m.alive) continue;
        m.fireTimer = Math.max(0, m.fireTimer - dt);
        let bestEnemy = null;
        let bestDist = Infinity;
        for (const cand of enemyMembers) {
          if (!cand.m.alive) continue;
          const d = Math.hypot(cand.m.x - m.x, cand.m.z - m.z);
          if (d > 210 || d >= bestDist) continue;
          if (!hasTankLineOfSight({ x: m.x, y: m.y + 1.6, z: m.z }, { x: cand.m.x, y: cand.m.y + 1.4, z: cand.m.z }, this.smokeClouds, this.buildingStates, ARTY_MAP)) continue;
          bestDist = d;
          bestEnemy = cand;
        }
        if (bestEnemy) {
          fightingInf = true;
          m.yaw = Math.atan2(-(bestEnemy.m.x - m.x), -(bestEnemy.m.z - m.z));
          if (m.fireTimer <= 0) {
            m.fireTimer = 1.15;
            const dmg = bestEnemy.m.crouched ? 9 : 16;
            this.fireTracers.push({
              x1: m.x, y1: m.y + 1.3, z1: m.z,
              x2: bestEnemy.m.x, y2: bestEnemy.m.y + 1.2, z2: bestEnemy.m.z,
              team: sq.team,
              timer: 0.14,
              maxTimer: 0.14,
            });
            if (this.fireTracers.length > 48) this.fireTracers.shift();
            const killed = this._damageInfantryMember(bestEnemy.sq, bestEnemy.m, dmg, sq.name, sq.team, '小銃', null, null);
            if (killed) sq.kills++;
          }
        }
      }
      if (fightingInf && sq.state !== 'taking_cover') sq.state = 'fighting_infantry';

      // 3. Move individual members into their compact or dispersed formation slots
      const fwd = getForwardVec2(sq.facingYaw);
      const rgt = getRightVec2(sq.facingYaw);
      const spread = formSpec.spreadM;
      for (let i = 0; i < sq.members.length; i++) {
        const m = sq.members[i];
        if (!m.alive) continue;
        const [ox, oz] = SQUAD_SLOT_OFFSETS[i];
        const tx = clamp(sq.x + (rgt.x * ox - fwd.x * oz) * spread, -ARTY_BOUNDARY + 15, ARTY_BOUNDARY - 15);
        const tz = clamp(sq.z + (rgt.z * ox - fwd.z * oz) * spread, -ARTY_BOUNDARY + 15, ARTY_BOUNDARY - 15);
        const mdx = tx - m.x;
        const mdz = tz - m.z;
        const md = Math.hypot(mdx, mdz);
        if (md > 0.35) {
          const ms = Math.min(md, (formSpec.speed + 2.8) * dt);
          m.x += (mdx / md) * ms;
          m.z += (mdz / md) * ms;
          if (!fightingInf) m.yaw = Math.atan2(-mdx, -mdz);
        }
        const mPos = { x: m.x, z: m.z };
        resolveTankBuildingCollision(mPos, 1.4, this.buildingStates, null, ARTY_MAP);
        m.x = mPos.x;
        m.z = mPos.z;
        m.y = getArtyTerrainHeight(m.x, m.z);
        m.crouched = crouching || (fightingInf && md < 1.2);
      }

      // Count visible enemies for HUD
      let spotted = 0;
      for (const t of this.tanks) {
        if (!t.alive || t.team === sq.team) continue;
        if (Math.hypot(t.pos.x - sq.x, t.pos.z - sq.z) <= formSpec.sight) spotted++;
      }
      sq.spottedEnemyCount = spotted;
    }
  }

  _stepTanks(tankInputs, dt) {
    for (const t of this.tanks) {
      if (!t.alive) {
        t.respawnTimer = Math.max(0, t.respawnTimer - dt);
        if (t.respawnTimer <= 0) {
          const spec = getTankSpec(t.tankType);
          t.alive = true;
          t.hp = spec.hp;
          t.pos.x = t.spawnPos.x;
          t.pos.z = t.spawnPos.z;
          t.pos.y = getArtyTerrainHeight(t.spawnPos.x, t.spawnPos.z);
          t.hullYaw = t.team === 'blue' ? 0 : Math.PI;
          t.turretYaw = t.hullYaw;
          t.gunPitch = 0;
          t.speed = 0;
          t.gearNotch = 0;
          t.activeGear = 0;
          t.shiftTimer = 0;
          t.shifting = false;
          t.pivotTurning = false;
          t.hatchOpen = false;
          t.turretDamaged = false;
          t.engineDamaged = false;
          t.commanderInjured = false;
          t.repairing = false;
          t.repairProgress = 0;
          t.trackTimer = 0;
          t.reloadTimer = 0;
          t.clipSize = spec.clipSize || 0;
          t.clipLeft = spec.clipSize || 0;
          t.clipRemaining = spec.clipSize || 0;
          t.ammoAp = spec.ammoAp || 30;
          t.ammoHe = spec.ammoHe || 14;
          t.ammoMg = spec.ammoMg || 600;
          t.smokeCharges = spec.smokeCharges || 2;
        }
        continue;
      }

      const spec = getTankSpec(t.tankType);
      if (t.reloadTimer > 0) t.reloadTimer = Math.max(0, t.reloadTimer - dt);
      if (t.trackTimer > 0) t.trackTimer = Math.max(0, t.trackTimer - dt);
      if (t.mgTimer > 0) t.mgTimer = Math.max(0, t.mgTimer - dt);
      if (t.smokeCd > 0) t.smokeCd = Math.max(0, t.smokeCd - dt);
      if (t.recoil > 0) t.recoil = Math.max(0, t.recoil - 4.0 * dt);
      if (t.fireFlashTimer > 0) t.fireFlashTimer = Math.max(0, t.fireFlashTimer - dt);
      if (t.shiftTimer > 0) t.shiftTimer = Math.max(0, t.shiftTimer - dt);
      t.shifting = t.shiftTimer > 0;

      const inp = tankInputs[t.id] || {};
      if (inp.ammoType === 'he' || inp.ammoType === 'ap') t.ammoType = inp.ammoType;
      if (inp.toggleAmmo) t.ammoType = t.ammoType === 'ap' ? 'he' : 'ap';
      if (inp.toggleHatch && !t.commanderInjured) t.hatchOpen = !t.hatchOpen;
      if (inp.gearStepUp) {
        const nextGear = clamp((t.gearNotch || 0) + 1, -2, 4);
        if (nextGear !== t.gearNotch) { t.gearNotch = nextGear; t.shiftTimer = 0.28; t.shifting = true; }
      }
      if (inp.gearStepDown) {
        const nextGear = clamp((t.gearNotch || 0) - 1, -2, 4);
        if (nextGear !== t.gearNotch) { t.gearNotch = nextGear; t.shiftTimer = 0.28; t.shifting = true; }
      }
      if (inp.gearNeutral) t.gearNotch = 0;

      // Drivetrain (cruise gear notches, shift lag, pivot turn, engine/track damage)
      const gearThr = GEAR_THROTTLE[String(t.gearNotch || 0)] ?? 0;
      const effThrottle = inp.brake ? 0 : (t.gearNotch !== 0 ? gearThr : clamp(Number(inp.throttle) || 0, -1, 1));
      const steer = clamp(Number(inp.steer) || 0, -1, 1);
      const engMult = t.engineDamaged ? 0.55 : 1.0;

      if (t.trackTimer <= 0) {
        if (inp.brake) {
          const brk = spec.brakeDecel * 1.6 * dt;
          if (Math.abs(t.speed) <= brk) t.speed = 0;
          else t.speed -= Math.sign(t.speed) * brk;
        } else if (!t.shifting && Math.abs(effThrottle) > 0.05) {
          const targetSpd = (effThrottle > 0 ? effThrottle * spec.maxSpeedFwd : effThrottle * spec.maxSpeedRev) * engMult;
          const acc = Math.sign(targetSpd - t.speed) === Math.sign(t.speed) || Math.abs(t.speed) < 0.2
            ? spec.accel * engMult
            : spec.brakeDecel;
          t.speed += clamp(targetSpd - t.speed, -acc * dt, acc * dt);
        } else {
          const drag = spec.brakeDecel * (t.shifting ? 0.25 : 0.55) * dt;
          if (Math.abs(t.speed) <= drag) t.speed = 0;
          else t.speed -= Math.sign(t.speed) * drag;
        }
        t.pivotTurning = Math.abs(t.speed) < 0.35 && Math.abs(steer) > 0.12;
        if (Math.abs(steer) > 0.05) {
          t.hullYaw = wrapAngle(t.hullYaw - steer * spec.hullTurnRate * engMult * dt);
        }
      } else {
        t.speed = 0;
        t.pivotTurning = false;
      }
      t.activeGear = computeActiveGear(t, spec, effThrottle);

      const fwd = getForwardVec2(t.hullYaw);
      t.pos.x = clamp(t.pos.x + fwd.x * t.speed * dt, -ARTY_BOUNDARY + 10, ARTY_BOUNDARY - 10);
      t.pos.z = clamp(t.pos.z + fwd.z * t.speed * dt, -ARTY_BOUNDARY + 10, ARTY_BOUNDARY - 10);
      resolveTankBuildingCollision(t.pos, Math.max(spec.size.w, spec.size.l) * 0.44, this.buildingStates, null, ARTY_MAP);
      t.pos.y = getArtyTerrainHeight(t.pos.x, t.pos.z);

      // Base repair & resupply at friendly ARTY_REPAIR_BASES
      const ownBase = ARTY_REPAIR_BASES.find((b) => b.team === t.team);
      const needsRepair = t.hp < t.maxHp || t.turretDamaged || t.engineDamaged || t.commanderInjured ||
        t.ammoAp < (spec.ammoAp || 30) || t.ammoHe < (spec.ammoHe || 14) || t.smokeCharges < (spec.smokeCharges || 2);
      if (ownBase && needsRepair && Math.abs(t.speed) < 1.2 && Math.hypot(t.pos.x - ownBase.x, t.pos.z - ownBase.z) <= ownBase.radius) {
        t.repairing = true;
        t.repairProgress = Math.min(1, (t.repairProgress || 0) + dt / 3.5);
        if (t.repairProgress >= 1) {
          t.hp = t.maxHp;
          t.turretDamaged = false;
          t.engineDamaged = false;
          t.commanderInjured = false;
          t.trackTimer = 0;
          t.ammoAp = spec.ammoAp || 30;
          t.ammoHe = spec.ammoHe || 14;
          t.ammoMg = spec.ammoMg || 600;
          t.smokeCharges = spec.smokeCharges || 2;
          t.repairing = false;
          t.repairProgress = 0;
          this.emitEvent({ type: 'tankRepair', tankId: t.id, pos: [t.pos.x, t.pos.y, t.pos.z] });
        }
      } else {
        t.repairing = false;
        t.repairProgress = 0;
      }

      // Soft tank-tank separation
      for (const other of this.tanks) {
        if (!other.alive || other.id === t.id) continue;
        const dx = t.pos.x - other.pos.x;
        const dz = t.pos.z - other.pos.z;
        const d = Math.hypot(dx, dz);
        if (d > 0.05 && d < 6.5) {
          const push = (6.5 - d) * 0.35;
          t.pos.x += (dx / d) * push;
          t.pos.z += (dz / d) * push;
        }
      }

      // Turret / gun traverse (supports hull-coupled turretYawRate & casemate limit!)
      const turretMult = t.turretDamaged ? 0.4 : 1.0;
      if (typeof inp.turretYawRate === 'number' && Math.abs(inp.turretYawRate) > 1e-4) {
        let nextYaw = wrapAngle(t.turretYaw - inp.turretYawRate * spec.turretTurnRate * turretMult * dt);
        if (spec.casemateYawLimitDeg) {
          const lim = (spec.casemateYawLimitDeg * Math.PI) / 180;
          nextYaw = wrapAngle(t.hullYaw + clamp(wrapAngle(nextYaw - t.hullYaw), -lim, lim));
        }
        t.turretYaw = nextYaw;
      } else if (typeof inp.aimYaw === 'number') {
        const diff = wrapAngle(inp.aimYaw - t.turretYaw);
        const step = clamp(diff, -spec.turretTurnRate * turretMult * dt, spec.turretTurnRate * turretMult * dt);
        let nextYaw = wrapAngle(t.turretYaw + step);
        if (spec.casemateYawLimitDeg) {
          const lim = (spec.casemateYawLimitDeg * Math.PI) / 180;
          nextYaw = wrapAngle(t.hullYaw + clamp(wrapAngle(nextYaw - t.hullYaw), -lim, lim));
        }
        t.turretYaw = nextYaw;
      } else if (spec.casemateYawLimitDeg) {
        const lim = (spec.casemateYawLimitDeg * Math.PI) / 180;
        t.turretYaw = wrapAngle(t.hullYaw + clamp(wrapAngle(t.turretYaw - t.hullYaw), -lim, lim));
      }
      if (typeof inp.aimPitch === 'number') {
        const minP = (spec.gunDepDeg * Math.PI) / 180;
        const maxP = (spec.gunElevDeg * Math.PI) / 180;
        const clamped = clamp(inp.aimPitch, minP, maxP);
        t.gunPitch += clamp(clamped - t.gunPitch, -spec.gunTurnRate * dt, spec.gunTurnRate * dt);
      }

      // Smoke launcher
      if ((inp.deploySmoke || inp.smoke) && t.smokeCharges > 0 && t.smokeCd <= 0) {
        t.smokeCharges--;
        t.smokeCd = 16.0;
        const tf = getForwardVec2(t.turretYaw);
        const sx = t.pos.x + tf.x * 14;
        const sz = t.pos.z + tf.z * 14;
        const sy = getArtyTerrainHeight(sx, sz);
        this.smokeClouds.push({
          id: this._id('sc'),
          team: t.team,
          x: sx, y: sy, z: sz,
          radius: ARTY_SMOKE_RADIUS_TANK,
          timer: ARTY_SMOKE_DURATION_TANK,
          life: ARTY_SMOKE_DURATION_TANK,
          maxTimer: ARTY_SMOKE_DURATION_TANK,
        });
        this.emitEvent({ type: 'tankSmoke', tankId: t.id, pos: [sx, sy, sz] });
      }

      // Main gun fire
      if ((inp.fireMain || inp.fire) && t.reloadTimer <= 0) {
        const useAmmo = t.ammoType === 'he' && t.ammoHe > 0 ? 'he' : (t.ammoAp > 0 ? 'ap' : 'he');
        if (useAmmo === 'he' && t.ammoHe <= 0) continue;
        if (useAmmo === 'ap' && t.ammoAp <= 0) continue;
        if (useAmmo === 'he') t.ammoHe--; else t.ammoAp--;
        const muzzle = getTankMuzzlePos(t, spec);
        const vel = useAmmo === 'he' ? spec.heMuzzleVel : spec.apMuzzleVel;
        this.tankShells.push({
          id: this._id('ts'),
          tankId: t.id,
          team: t.team,
          tankType: t.tankType,
          ammoType: useAmmo,
          x: muzzle.x, y: muzzle.y, z: muzzle.z,
          vx: muzzle.dir.x * vel,
          vy: muzzle.dir.y * vel,
          vz: muzzle.dir.z * vel,
          originX: muzzle.x, originZ: muzzle.z,
          age: 0, maxAge: 3.5,
        });
        if (spec.clipSize && t.clipRemaining > 1) {
          t.clipRemaining--;
          t.reloadTimer = spec.intraClipSec || 0.2;
        } else {
          t.clipRemaining = spec.clipSize || 0;
          t.reloadTimer = spec.reloadSec;
        }
        t.clipLeft = t.clipRemaining;
        t.reloadMax = t.reloadTimer;
        t.recoil = 1.0;
        t.fireFlashTimer = 0.14;
        this.emitEvent({ type: 'tankFire', tankId: t.id, team: t.team, ammoType: useAmmo, x: muzzle.x, y: muzzle.y, z: muzzle.z });
      }

      // Coaxial MG fire (sweeps enemy spotter infantry!)
      if (inp.fireMg && t.mgTimer <= 0 && t.ammoMg > 0) {
        t.ammoMg--;
        t.mgTimer = 60 / Math.max(120, spec.coaxRpm || 500);
        const muzzle = getTankMuzzlePos(t, spec);
        const range = 260;
        const endPt = {
          x: muzzle.x + muzzle.dir.x * range,
          y: muzzle.y + muzzle.dir.y * range,
          z: muzzle.z + muzzle.dir.z * range,
        };
        const cov = raycastTankCover(muzzle, endPt, this.buildingStates, ARTY_MAP);
        const maxT = cov ? cov.t : 1;
        const tx = muzzle.x + (endPt.x - muzzle.x) * maxT;
        const ty = muzzle.y + (endPt.y - muzzle.y) * maxT;
        const tz = muzzle.z + (endPt.z - muzzle.z) * maxT;
        this.fireTracers.push({ x1: muzzle.x, y1: muzzle.y, z1: muzzle.z, x2: tx, y2: ty, z2: tz, team: t.team, timer: 0.08, maxTimer: 0.08 });
        if (this.fireTracers.length > 48) this.fireTracers.shift();

        // Hit closest enemy infantry soldier within 2.4m tube of MG ray
        for (const sq of this.squads) {
          if (sq.team === t.team || sq.aliveCount <= 0) continue;
          for (const m of sq.members) {
            if (!m.alive) continue;
            const dSq = raySegmentDistSq2D(m.x, m.y + 1.1, m.z, muzzle.x, muzzle.y, muzzle.z, tx, ty, tz);
            if (dSq <= 2.6 * 2.6) {
              this._damageInfantryMember(sq, m, 24, t.name, t.team, '同軸機銃', null, t);
              break;
            }
          }
        }
      }
    }

    // Cap zones A/B/C
    for (const cz of this.capZones) {
      let blueN = 0;
      let redN = 0;
      for (const t of this.tanks) {
        if (!t.alive) continue;
        if (Math.hypot(t.pos.x - cz.x, t.pos.z - cz.z) <= cz.radius) {
          if (t.team === 'blue') blueN++; else redN++;
        }
      }
      if (blueN > redN) cz.progress = Math.min(1, cz.progress + dt * 0.14);
      else if (redN > blueN) cz.progress = Math.max(-1, cz.progress - dt * 0.14);
      if (cz.progress >= 1) cz.owner = 'blue';
      else if (cz.progress <= -1) cz.owner = 'red';
      if (cz.owner === 'blue') this.teamScore.blue += 2.5 * dt;
      else if (cz.owner === 'red') this.teamScore.red += 2.5 * dt;
    }
  }

  _stepTankShells(dt) {
    for (let i = this.tankShells.length - 1; i >= 0; i--) {
      const s = this.tankShells[i];
      const p0 = { x: s.x, y: s.y, z: s.z };
      s.x += s.vx * dt;
      s.y += s.vy * dt - 0.5 * ARTY_TANK_GRAVITY * dt * dt;
      s.vy -= ARTY_TANK_GRAVITY * dt;
      s.z += s.vz * dt;
      s.age += dt;
      const p1 = { x: s.x, y: s.y, z: s.z };

      const spec = getTankSpec(s.tankType);
      const shooter = this.getTank(s.tankId);
      let hit = false;
      let hx = p1.x; let hy = p1.y; let hz = p1.z;

      // 1. Check tank-to-tank OBB swept hit
      for (const other of this.tanks) {
        if (!other.alive || other.team === s.team) continue;
        const rh = raycastTankHit(p0, p1, other);
        if (rh) {
          hit = true;
          hx = rh.impactPos.x; hy = rh.impactPos.y; hz = rh.impactPos.z;
          const distM = Math.hypot(hx - s.originX, hz - s.originZ);
          const ev = evaluateArmorHit({
            attackerSpec: spec,
            ammoType: s.ammoType,
            target: other,
            impactPos: rh.impactPos,
            incomingDir: { x: s.vx, y: s.vy, z: s.vz },
            distM,
            hitFace: rh.face,
            hitIsTurret: rh.isTurret,
          });
          this.emitEvent({
            type: 'tankHit',
            attackerId: s.tankId,
            targetId: other.id,
            outcome: ev.outcome,
            zone: ev.zone,
            damage: ev.damage,
            pos: [hx, hy, hz],
            attackerPos: shooter ? [shooter.pos.x, shooter.pos.y, shooter.pos.z] : null,
          });
          if (ev.damage > 0) {
            other.hp = Math.max(0, other.hp - ev.damage);
            if (ev.isTrackHit) other.trackTimer = Math.max(other.trackTimer, ARTY_TRACK_REPAIR_SEC * 0.65);
            if (ev.isTurret && other.hp < other.maxHp * 0.65) other.turretDamaged = true;
            if (ev.zone === 'rear' && other.hp < other.maxHp * 0.65) other.engineDamaged = true;
            if (ev.isTurret && other.hatchOpen) other.commanderInjured = true;
            if (other.hp <= 0) this._destroyTank(other, s.team, shooter?.name || '戦車', s.ammoType.toUpperCase(), null, shooter);
          }
          break;
        }
      }

      // 2. Check artillery battery direct hit
      if (!hit) {
        for (const bat of this.batteries) {
          if (!bat.alive || bat.team === s.team) continue;
          const dSq = raySegmentDistSq2D(bat.x, bat.y + 2.0, bat.z, p0.x, p0.y, p0.z, p1.x, p1.y, p1.z);
          if (dSq <= 5.5 * 5.5) {
            hit = true;
            hx = bat.x; hy = bat.y + 2.0; hz = bat.z;
            const vuln = (bat.stowed || bat.deployTimer > 0) ? ARTY_UNDEPLOYED_DMG_MULT : 1.0;
            const dmg = Math.round((s.ammoType === 'he' ? spec.heDamage * 1.4 : spec.apDamage) * vuln);
            bat.hp = Math.max(0, bat.hp - dmg);
            bat.revealTimer = Math.max(bat.revealTimer, 10.0);
            if (bat.hp <= 0) this._destroyBattery(bat, s.team, shooter?.name || '戦車', s.ammoType.toUpperCase(), null, shooter);
            break;
          }
        }
      }

      // 3. Check building / terrain cover hit
      if (!hit) {
        const cov = raycastTankCover(p0, p1, this.buildingStates, ARTY_MAP);
        if (cov) {
          hit = true;
          hx = p0.x + (p1.x - p0.x) * cov.t;
          hy = p0.y + (p1.y - p0.y) * cov.t;
          hz = p0.z + (p1.z - p0.z) * cov.t;
          if (cov.kind === 'building' && cov.building) {
            this._damageBuilding(cov.building.id, s.ammoType === 'he' ? spec.heDamage * 1.5 : spec.apDamage * 0.45);
          }
        }
      }

      if (hit) {
        if (s.ammoType === 'he') {
          const splash = Math.max(8, (spec.heSplashM || 6) * 2.2);
          this.blasts.push({ id: this._id('bl'), x: hx, y: hy, z: hz, groundY: getArtyTerrainHeight(hx, hz), ammoId: 'he', airburst: false, isSpotting: false, radius: splash * 0.7, timer: 0.7, maxTimer: 0.7 });
          for (const sq of this.squads) {
            if (sq.team === s.team || sq.aliveCount <= 0) continue;
            for (const m of sq.members) {
              if (!m.alive) continue;
              const d = Math.hypot(m.x - hx, m.z - hz);
              if (d <= splash) {
                const dmg = Math.max(18, spec.heDamage * (1 - d / (splash + 4)) * (m.crouched ? 0.7 : 1.0));
                this._damageInfantryMember(sq, m, dmg, shooter?.name || '戦車', s.team, 'HE榴弾', null, shooter);
              }
            }
          }
        }
        this.tankShells.splice(i, 1);
      } else if (s.age >= s.maxAge || Math.abs(s.x) > ARTY_MAP_HALF + 100 || Math.abs(s.z) > ARTY_MAP_HALF + 100) {
        this.tankShells.splice(i, 1);
      }
    }
  }

  _rebuildSupportRequests() {
    const reqs = [];
    for (const team of ['blue', 'red']) {
      const seen = new Set();
      const push = (tx, tz, tgtKind, tgtId, tgtName) => {
        if (!isSpottedForArtillery(this, team, tx, tz)) return;
        const key = `${team}:${tgtId}`;
        if (seen.has(key)) return;
        seen.add(key);
        const g = worldToGrid(tx, tz);
        const lbl = tgtKind === 'tank' ? '戦車' : (tgtKind === 'battery' ? '砲隊' : '観測班');
        reqs.push({
          id: `sr_${team}_${tgtId}`,
          team,
          col: g.col,
          row: g.row,
          grid: g.label,
          x: tx,
          z: tz,
          targetKind: tgtKind,
          targetId: tgtId,
          targetName: tgtName,
          radioText: `観測報告: ${g.label} に敵${lbl} (${tgtName})`,
        });
      };
      for (const t of this.tanks) {
        if (t.alive && t.team !== team) push(t.pos.x, t.pos.z, 'tank', t.id, t.name);
      }
      for (const b of this.batteries) {
        if (b.alive && b.team !== team) push(b.x, b.z, 'battery', b.id, b.name);
      }
      for (const sq of this.squads) {
        if (sq.aliveCount > 0 && sq.team !== team) push(sq.x, sq.z, 'infantry', sq.id, sq.name);
      }
    }
    this.supportRequests = reqs.slice(0, 12);
  }

  _checkEnd() {
    if (this.ended) return;
    if (this.teamScore.blue >= this.targetScore) {
      this.ended = true;
      this.winnerTeam = 'blue';
      this.endReason = `目標スコア ${this.targetScore}pt 到達！青軍の勝利`;
      this.emitEvent({ type: 'matchEnd', winnerTeam: 'blue', reason: this.endReason });
    } else if (this.teamScore.red >= this.targetScore) {
      this.ended = true;
      this.winnerTeam = 'red';
      this.endReason = `目標スコア ${this.targetScore}pt 到達！赤軍の勝利`;
      this.emitEvent({ type: 'matchEnd', winnerTeam: 'red', reason: this.endReason });
    } else if (this.elapsed >= this.matchDuration) {
      this.ended = true;
      this.winnerTeam = this.teamScore.blue >= this.teamScore.red ? 'blue' : 'red';
      this.endReason = '時間終了（スコア判定）';
      this.emitEvent({ type: 'matchEnd', winnerTeam: this.winnerTeam, reason: this.endReason });
    }
  }

  step(inputs = {}, dt = ARTY_SIM_DT, tankInputs = {}) {
    if (this.ended) return;
    this.tick++;
    this.elapsed += dt;

    // 1. Artillery batteries
    for (const bat of this.batteries) {
      if (!bat.alive) {
        bat.respawnTimer = Math.max(0, bat.respawnTimer - dt);
        if (bat.respawnTimer <= 0) {
          bat.alive = true;
          bat.hp = bat.maxHp;
          bat.x = bat.spawnX;
          bat.z = bat.spawnZ;
          bat.y = getArtyTerrainHeight(bat.x, bat.z);
          bat.grid = worldToGrid(bat.x, bat.z).label;
          bat.azimuthDeg = bat.team === 'blue' ? 0 : 180;
          bat.elevationDeg = 22;
          bat.targetAzimuthDeg = bat.azimuthDeg;
          bat.targetElevationDeg = bat.elevationDeg;
          bat.slewing = false;
          bat.stowed = false;
          bat.deployTimer = 0;
          bat.lastFirePos = null;
          bat.reloadTimer = 0;
          bat.breechState = bat.manualBreech ? 'empty' : 'loaded';
          bat.loadedAmmoId = bat.manualBreech ? null : bat.ammoId;
          bat.loadedPowerLevel = bat.manualBreech ? null : bat.powerLevel;
          bat.loadingAmmoId = null;
          bat.loadingPowerLevel = null;
          bat.loadTimer = 0;
          bat.loadTotal = 0;
          bat.exposure = 0;
          bat.revealTimer = 0;
          this.emitEvent({ type: 'batteryRespawned', batteryId: bat.id, batteryName: bat.name, team: bat.team, grid: bat.grid });
        }
        continue;
      }

      if (bat.reloadTimer > 0) bat.reloadTimer = Math.max(0, bat.reloadTimer - dt);
      if (bat.deployTimer > 0) bat.deployTimer = Math.max(0, bat.deployTimer - dt);
      if (bat.revealTimer > 0) bat.revealTimer = Math.max(0, bat.revealTimer - dt);
      if (bat.recoil > 0) bat.recoil = Math.max(0, bat.recoil - 2.6 * dt);
      if (bat.exposure > 0) bat.exposure = Math.max(0, bat.exposure - ARTY_EXPOSURE_DECAY_PER_SEC * dt);

      if (bat.manualBreech && bat.breechState === 'loading') {
        if (bat.stowed || bat.deployTimer > 0) {
          bat.breechState = 'empty';
          bat.loadingAmmoId = null;
          bat.loadingPowerLevel = null;
          bat.loadTimer = 0;
          bat.loadTotal = 0;
        } else {
          bat.loadTimer = Math.max(0, bat.loadTimer - dt);
          if (bat.loadTimer <= 0) {
            bat.breechState = 'loaded';
            bat.loadedAmmoId = bat.loadingAmmoId || bat.ammoId;
            bat.loadedPowerLevel = bat.loadingPowerLevel ?? bat.powerLevel;
            bat.loadingAmmoId = null;
            bat.loadingPowerLevel = null;
            bat.loadTotal = 0;
            this.emitEvent({
              type: 'batteryLoaded',
              batteryId: bat.id,
              team: bat.team,
              isPlayer: bat.isPlayer,
              ammoId: bat.loadedAmmoId,
              powerLevel: bat.loadedPowerLevel,
            });
          }
        }
      }

      const inp = inputs[bat.id];
      if (!inp) continue;
      if (inp.toggleDeploy) this.toggleBatteryDeploy(bat.id);
      if (typeof inp.ammoId === 'string' && ARTY_AMMO_TYPES[inp.ammoId]) bat.ammoId = inp.ammoId;
      if (typeof inp.powerLevel === 'number') bat.powerLevel = clamp(Math.round(inp.powerLevel), 1, 3);
      if (typeof inp.charge === 'number') bat.charge = clamp(Math.round(inp.charge), 1, 3);
      if (typeof inp.azimuthDeg === 'number') bat.targetAzimuthDeg = wrapAzDeg(inp.azimuthDeg);
      if (typeof inp.elevationDeg === 'number') bat.targetElevationDeg = clamp(inp.elevationDeg, -4, 72);
      if (typeof inp.directMode === 'boolean') bat.directMode = inp.directMode;

      if (!bat.stowed && bat.deployTimer <= 0) {
        const azDiff = shortestAzDiffDeg(bat.azimuthDeg, bat.targetAzimuthDeg);
        const elDiff = bat.targetElevationDeg - bat.elevationDeg;
        bat.azimuthDeg = wrapAzDeg(bat.azimuthDeg + clamp(azDiff, -ARTY_SLEW_AZ_DEG_PER_SEC * dt, ARTY_SLEW_AZ_DEG_PER_SEC * dt));
        bat.elevationDeg = clamp(bat.elevationDeg + clamp(elDiff, -ARTY_SLEW_EL_DEG_PER_SEC * dt, ARTY_SLEW_EL_DEG_PER_SEC * dt), -4, 72);
        const remAz = Math.abs(shortestAzDiffDeg(bat.azimuthDeg, bat.targetAzimuthDeg));
        const remEl = Math.abs(bat.targetElevationDeg - bat.elevationDeg);
        bat.slewing = remAz > ARTY_SLEW_TOLERANCE_DEG || remEl > ARTY_SLEW_TOLERANCE_DEG;
        bat.slewRemainSec = bat.slewing
          ? Number(Math.max(remAz / ARTY_SLEW_AZ_DEG_PER_SEC, remEl / ARTY_SLEW_EL_DEG_PER_SEC).toFixed(2))
          : 0;
      } else {
        bat.slewing = false;
        bat.slewRemainSec = 0;
      }

      if (bat.stowed && bat.deployTimer <= 0) {
        let dx = Number(inp.driveX) || 0;
        let dz = Number(inp.driveZ) || 0;
        const mag = Math.hypot(dx, dz);
        if (mag > 0.01) {
          if (mag > 1) { dx /= mag; dz /= mag; }
          const minZ = bat.team === 'blue' ? 140 : -ARTY_BOUNDARY + 40;
          const maxZ = bat.team === 'blue' ? ARTY_BOUNDARY - 40 : -140;
          bat.x = clamp(bat.x + dx * ARTY_TOW_SPEED * dt, -ARTY_BOUNDARY + 40, ARTY_BOUNDARY - 40);
          bat.z = clamp(bat.z + dz * ARTY_TOW_SPEED * dt, minZ, maxZ);
          resolveTankBuildingCollision(bat, 6.0, this.buildingStates, null, ARTY_MAP);
          bat.y = getArtyTerrainHeight(bat.x, bat.z);
          const g = worldToGrid(bat.x, bat.z);
          bat.col = g.col; bat.row = g.row; bat.grid = g.label;
          bat.driveYaw = Math.atan2(-dx, -dz);
          if (bat.lastFirePos && Math.hypot(bat.x - bat.lastFirePos.x, bat.z - bat.lastFirePos.z) >= ARTY_MOVE_CLEAR_DIST) {
            bat.exposure = 0;
            bat.revealTimer = 0;
            bat.lastFirePos = null;
          }
        }
      } else {
        if (inp.load) this.loadBattery(bat.id, inp.loadAmmoId ?? bat.ammoId, inp.loadPowerLevel ?? bat.powerLevel);
        if (inp.fire) this.fireBattery(bat.id, inp.powerLevel ?? bat.powerLevel, inp.directSpeed ?? null);
      }
    }

    // 2. Spotter infantry squads & Tanks
    this._stepSquads(dt);
    this._stepTanks(tankInputs, dt);
    this._stepTankShells(dt);

    // 3. Artillery shells (constant wind + gravity)
    const windAx = this.wind.vx * ARTY_WIND_DRIFT_COEFF;
    const windAz = this.wind.vz * ARTY_WIND_DRIFT_COEFF;
    for (let i = this.shells.length - 1; i >= 0; i--) {
      const sh = this.shells[i];
      const px = sh.x; const py = sh.y; const pz = sh.z;
      sh.x += sh.vx * dt + 0.5 * windAx * dt * dt;
      sh.vx += windAx * dt;
      sh.z += sh.vz * dt + 0.5 * windAz * dt * dt;
      sh.vz += windAz * dt;
      sh.y += sh.vy * dt - 0.5 * ARTY_GRAVITY * dt * dt;
      sh.vy -= ARTY_GRAVITY * dt;
      sh.age += dt;
      if (this.tick % 3 === 0) {
        sh.trail.push({ x: sh.x, y: sh.y, z: sh.z });
        if (sh.trail.length > 44) sh.trail.shift();
      }
      let hit = false; let isAirburst = false;
      let ix = sh.x; let iy = sh.y; let iz = sh.z;
      const groundY = getArtyTerrainHeight(sh.x, sh.z);
      if (sh.burstHeight > 0 && sh.vy <= 0 && sh.y <= groundY + sh.burstHeight && sh.age > 0.2) {
        hit = true; isAirburst = true; iy = groundY + sh.burstHeight;
      }
      if (!hit && sh.y <= groundY && sh.age > 0.15) {
        const prevG = getArtyTerrainHeight(px, pz);
        const dP = py - prevG;
        const dC = sh.y - groundY;
        const frac = (dP - dC) > 1e-5 ? clamp(dP / (dP - dC), 0, 1) : 1;
        ix = px + (sh.x - px) * frac;
        iz = pz + (sh.z - pz) * frac;
        iy = getArtyTerrainHeight(ix, iz);
        hit = true;
      }
      if (hit) {
        this._detonateShell(sh, ix, iy, iz, isAirburst);
        this.shells.splice(i, 1);
      } else if (sh.age >= sh.maxAge || Math.abs(sh.x) > ARTY_MAP_HALF + 250 || Math.abs(sh.z) > ARTY_MAP_HALF + 250) {
        this.shells.splice(i, 1);
      }
    }

    // 4. Decay FX & timers
    for (let i = this.blasts.length - 1; i >= 0; i--) {
      this.blasts[i].timer -= dt;
      if (this.blasts[i].timer <= 0) this.blasts.splice(i, 1);
    }
    for (let i = this.spotSmokes.length - 1; i >= 0; i--) {
      this.spotSmokes[i].timer -= dt;
      if (this.spotSmokes[i].timer <= 0) this.spotSmokes.splice(i, 1);
    }
    for (let i = this.smokeClouds.length - 1; i >= 0; i--) {
      this.smokeClouds[i].timer -= dt;
      this.smokeClouds[i].life = this.smokeClouds[i].timer;
      if (this.smokeClouds[i].timer <= 0) this.smokeClouds.splice(i, 1);
    }
    for (let i = this.revealPings.length - 1; i >= 0; i--) {
      this.revealPings[i].timer -= dt;
      if (this.revealPings[i].timer <= 0) this.revealPings.splice(i, 1);
    }
    for (let i = this.fireTracers.length - 1; i >= 0; i--) {
      this.fireTracers[i].timer -= dt;
      if (this.fireTracers[i].timer <= 0) this.fireTracers.splice(i, 1);
    }

    if (this.tick % 12 === 0) this._rebuildSupportRequests();
    this._checkEnd();
  }

  getSnapshot() {
    return {
      elapsed: this.elapsed,
      remaining: Math.max(0, this.matchDuration - this.elapsed),
      ended: this.ended,
      winnerTeam: this.winnerTeam,
      endReason: this.endReason,
      wind: { ...this.wind },
      teamScore: { blue: Math.round(this.teamScore.blue), red: Math.round(this.teamScore.red) },
      targetScore: this.targetScore,
      capZones: this.capZones.map((c) => ({ ...c })),
      buildingStates: { ...Object.fromEntries(Object.entries(this.buildingStates).map(([k, v]) => [k, { ...v }])) },
      batteries: this.batteries.map((b) => ({ ...b, lastImpact: b.lastImpact ? { ...b.lastImpact } : null })),
      squads: this.squads.map((s) => ({
        ...s,
        orderTarget: s.orderTarget ? { ...s.orderTarget } : null,
        coverTarget: s.coverTarget ? { ...s.coverTarget } : null,
        members: s.members.map((m) => ({ ...m })),
      })),
      tanks: this.tanks.map((t) => ({ ...t, pos: { ...t.pos } })),
      shells: this.shells.map((s) => ({ ...s, trail: [...s.trail] })),
      tankShells: this.tankShells.map((s) => ({ ...s })),
      blasts: this.blasts.map((b) => ({ ...b })),
      spotSmokes: this.spotSmokes.map((s) => ({ ...s })),
      smokeClouds: this.smokeClouds.map((s) => ({ ...s })),
      revealPings: this.revealPings.map((p) => ({ ...p })),
      fireTracers: this.fireTracers.map((t) => ({ ...t })),
      supportRequests: this.supportRequests.map((r) => ({ ...r })),
      craters: this.craters.map((c) => ({ ...c })),
      events: this.consumeEvents(),
    };
  }
}

/**
 * AI pilot for WW2 tanks in the 2km combined-arms ARTY battlefield.
 * Captures A/B/C, fights enemy tanks with AP/HE, and sweeps detected enemy spotter infantry with coax MG!
 */
export function computeTankUnitAiInput(tankId, world) {
  const tank = world.getTank(tankId);
  if (!tank || !tank.alive) return {};
  const spec = getTankSpec(tank.tankType);
  const vp = { x: tank.pos.x, y: tank.pos.y + 2.8, z: tank.pos.z };

  // 1. Closest hostile tank
  let enemyTank = null;
  let enemyTankDist = Infinity;
  let enemyTankLos = false;
  for (const e of world.tanks) {
    if (!e.alive || e.team === tank.team) continue;
    const d = Math.hypot(e.pos.x - tank.pos.x, e.pos.z - tank.pos.z);
    const los = hasTankLineOfSight(vp, { x: e.pos.x, y: e.pos.y + 2.0, z: e.pos.z }, world.smokeClouds, world.buildingStates, ARTY_MAP);
    const score = los ? d * 0.6 : d;
    if (score < enemyTankDist) {
      enemyTankDist = score;
      enemyTank = e;
      enemyTankLos = los;
    }
  }
  const actualTankDist = enemyTank ? Math.hypot(enemyTank.pos.x - tank.pos.x, enemyTank.pos.z - tank.pos.z) : Infinity;

  // 2. Detected enemy spotter infantry (respecting cover & compact/dispersed detection range!)
  let enemyInf = null;
  let enemyInfDist = Infinity;
  for (const sq of world.squads) {
    if (sq.team === tank.team || sq.aliveCount <= 0) continue;
    const formSpec = ARTY_FORMATION_SPECS[sq.formation] || ARTY_FORMATION_SPECS.compact;
    const detectRange = formSpec.tankDetectDist * (sq.state === 'taking_cover' ? 0.65 : 1.0);
    for (const m of sq.members) {
      if (!m.alive) continue;
      const d = Math.hypot(m.x - tank.pos.x, m.z - tank.pos.z);
      if (d > detectRange || d >= enemyInfDist) continue;
      if (!hasTankLineOfSight(vp, { x: m.x, y: m.y + 1.5, z: m.z }, world.smokeClouds, world.buildingStates, ARTY_MAP)) continue;
      enemyInfDist = d;
      enemyInf = m;
    }
  }

  // 3. Exposed enemy artillery battery
  let enemyBat = null;
  let enemyBatDist = Infinity;
  for (const eb of world.batteries) {
    if (!eb.alive || eb.team === tank.team) continue;
    const d = Math.hypot(eb.x - tank.pos.x, eb.z - tank.pos.z);
    if (d <= 380 && hasTankLineOfSight(vp, { x: eb.x, y: eb.y + 2.5, z: eb.z }, world.smokeClouds, world.buildingStates, ARTY_MAP) && d < enemyBatDist) {
      enemyBatDist = d;
      enemyBat = eb;
    }
  }

  // Tactical navigation toward unowned cap zone (A/B/C)
  let bestCap = world.capZones[1] || world.capZones[0];
  let bestScore = Infinity;
  for (const cz of world.capZones) {
    const d = Math.hypot(cz.x - tank.pos.x, cz.z - tank.pos.z);
    const pen = cz.owner === tank.team ? 380 : 0;
    if (d + pen < bestScore) { bestScore = d + pen; bestCap = cz; }
  }
  const goalX = bestCap.x;
  const goalZ = bestCap.z;
  let desiredYaw = Math.atan2(-(goalX - tank.pos.x), -(goalZ - tank.pos.z));

  // Simple obstacle probe avoidance
  const probeFwd = (yaw) => {
    const f = getForwardVec2(yaw);
    for (let d = 8; d <= 26; d += 6) {
      const px = tank.pos.x + f.x * d;
      const pz = tank.pos.z + f.z * d;
      for (const b of ARTY_BUILDINGS) {
        if (isBuildingPassable(b, getBuildingStateLevel(world.buildingStates, b.id))) continue;
        if (Math.abs(px - b.x) < b.w * 0.5 + 4.5 && Math.abs(pz - b.z) < b.d * 0.5 + 4.5) return false;
      }
    }
    return true;
  };
  if (!probeFwd(desiredYaw)) {
    const s = tank.aiState.avoidSign || 1;
    if (probeFwd(desiredYaw + 0.7 * s)) desiredYaw = wrapAngle(desiredYaw + 0.7 * s);
    else if (probeFwd(desiredYaw - 0.7 * s)) { desiredYaw = wrapAngle(desiredYaw - 0.7 * s); tank.aiState.avoidSign = -s; }
    else desiredYaw = wrapAngle(desiredYaw + 1.3 * s);
  }

  const yawDiffHull = wrapAngle(desiredYaw - tank.hullYaw);
  let throttle = Math.hypot(goalX - tank.pos.x, goalZ - tank.pos.z) > 25 ? (Math.abs(yawDiffHull) > 0.9 ? 0.2 : 0.85) : 0;
  let steer = clamp(-yawDiffHull * 1.8, -1, 1);

  // Aiming priority: nearby LOS tank -> detected spotter infantry (MG!) -> enemy battery
  let aimTarget = null;
  let aimType = 'none';
  if (enemyTank && enemyTankLos && actualTankDist <= 420) {
    aimTarget = { x: enemyTank.pos.x, y: enemyTank.pos.y + 1.5, z: enemyTank.pos.z };
    aimType = 'tank';
    if (actualTankDist < 220) throttle = 0.0;
  } else if (enemyInf && enemyInfDist <= 230) {
    aimTarget = { x: enemyInf.x, y: enemyInf.y + 1.1, z: enemyInf.z };
    aimType = 'infantry';
  } else if (enemyBat) {
    aimTarget = { x: enemyBat.x, y: enemyBat.y + 1.6, z: enemyBat.z };
    aimType = 'battery';
  }

  let aimYaw = tank.hullYaw;
  let aimPitch = 0;
  let fire = false;
  let fireMg = false;
  let ammoType = 'ap';

  if (aimTarget) {
    const dx = aimTarget.x - tank.pos.x;
    const dz = aimTarget.z - tank.pos.z;
    const dy = aimTarget.y - (tank.pos.y + spec.size.h + 0.5);
    const d = Math.max(1, Math.hypot(dx, dz));
    aimYaw = Math.atan2(-dx, -dz);
    const spd = aimType === 'infantry' ? spec.heMuzzleVel : spec.apMuzzleVel;
    const drop = 0.5 * ARTY_TANK_GRAVITY * (d / spd) * (d / spd);
    aimPitch = Math.atan2(dy + drop, d);

    const errYaw = Math.abs(wrapAngle(aimYaw - tank.turretYaw));
    if (spec.casemateYawLimitDeg && errYaw > 0.18) {
      steer = clamp(-wrapAngle(aimYaw - tank.hullYaw) * 2.2, -1, 1);
      throttle = 0;
    }
    if (aimType === 'tank') {
      ammoType = 'ap';
      if (errYaw < 0.06 && tank.reloadTimer <= 0) fire = true;
    } else if (aimType === 'infantry') {
      ammoType = 'he';
      if (errYaw < 0.08) fireMg = true;
      if (errYaw < 0.05 && tank.reloadTimer <= 0 && enemyInfDist < 190 && tank.ammoHe > 0) fire = true;
    } else if (aimType === 'battery') {
      ammoType = 'he';
      if (errYaw < 0.06 && tank.reloadTimer <= 0) fire = true;
    }
  }

  return { throttle, steer, aimYaw, aimPitch, fire, fireMg, ammoType };
}

/**
 * AI controller for Field Artillery + its dedicated 5-man spotter infantry squad!
 */
export function computeArtyAiInput(batteryId, world, dt = ARTY_SIM_DT) {
  if (world.ended) return {};
  const bat = world.getBattery(batteryId);
  if (!bat || !bat.alive) return {};

  // Manage dedicated 5-man spotter squad autonomously
  const sq = world.getSquad(bat.id);
  if (sq && sq.aliveCount > 0 && sq.state !== 'taking_cover') {
    const contested = world.capZones.filter((c) => c.owner !== bat.team);
    const targetZone = contested.length
      ? contested[bat.id.endsWith('_1') ? 0 : contested.length - 1]
      : world.capZones[1];
    const desiredZ = targetZone.z + (bat.team === 'blue' ? 140 : -140);
    if (!sq.orderTarget || Math.hypot(sq.orderTarget.x - targetZone.x, sq.orderTarget.z - desiredZ) > 90) {
      world.orderSquad(bat.id, targetZone.x, desiredZ);
    }
    const wantDispersed = sq.state === 'fighting_infantry' || Math.abs(sq.z) < 260;
    world.setSquadFormation(bat.id, wantDispersed ? 'dispersed' : 'compact');
  }

  if (bat.deployTimer > 0) return {};
  if (bat.stowed) return { toggleDeploy: true };

  // Only target enemies currently SPOTTED FOR ARTILLERY (by friendly spotter squads / pings / revealed batteries!)
  const candidates = [];
  for (const t of world.tanks) {
    if (!t.alive || t.team === bat.team) continue;
    if (!isSpottedForArtillery(world, bat.team, t.pos.x, t.pos.z)) continue;
    candidates.push({ id: t.id, kind: 'tank', x: t.pos.x, y: t.pos.y, z: t.pos.z, dist: Math.hypot(t.pos.x - bat.x, t.pos.z - bat.z) });
  }
  for (const esq of world.squads) {
    if (esq.aliveCount <= 0 || esq.team === bat.team) continue;
    if (!isSpottedForArtillery(world, bat.team, esq.x, esq.z)) continue;
    candidates.push({ id: esq.id, kind: 'infantry', x: esq.x, y: getArtyTerrainHeight(esq.x, esq.z), z: esq.z, dist: Math.hypot(esq.x - bat.x, esq.z - bat.z) });
  }
  for (const eb of world.batteries) {
    if (!eb.alive || eb.team === bat.team) continue;
    if (!isSpottedForArtillery(world, bat.team, eb.x, eb.z)) continue;
    candidates.push({ id: eb.id, kind: 'battery', x: eb.x, y: eb.y, z: eb.z, dist: Math.hypot(eb.x - bat.x, eb.z - bat.z) });
  }

  const inRange = candidates.filter((c) => c.dist <= ARTY_MAX_GUN_RANGE - 40);
  if (!inRange.length) return {};

  inRange.sort((a, b) => {
    const w = (k) => (k === 'tank' ? 0 : k === 'battery' ? 1 : 2);
    return (w(a.kind) - w(b.kind)) || (a.dist - b.dist);
  });
  const tgt = inRange[0];
  const ammoId = tgt.kind === 'infantry' ? 'airburst' : (tgt.kind === 'battery' ? 'he' : (bat.shots % 2 === 0 ? 'he' : 'ap'));
  const baseAim = solveWindlessAimPoint(bat, tgt.x, tgt.z, ammoId);
  if (!baseAim.valid) return {};

  const gunPos = getBatteryMuzzlePos(bat);
  const speed = baseAim.speed || getAmmoSpeed(ammoId, baseAim.charge, tgt.dist);
  const windShiftX = bat.aiSpottedOnce ? 0.5 * world.wind.vx * ARTY_WIND_DRIFT_COEFF * baseAim.flightTime * baseAim.flightTime : 0;
  const windShiftZ = bat.aiSpottedOnce ? 0.5 * world.wind.vz * ARTY_WIND_DRIFT_COEFF * baseAim.flightTime * baseAim.flightTime : 0;
  const sol = solveBallisticAngle(
    gunPos,
    { x: tgt.x - windShiftX, y: tgt.y + (ammoId === 'airburst' ? 22 : 0), z: tgt.z - windShiftZ },
    speed,
    false,
  );
  if (!sol.valid) return {};

  const azDiff = shortestAzDiffDeg(bat.azimuthDeg, sol.azimuthDeg);
  const elDiff = sol.elevationDeg - bat.elevationDeg;
  bat.aiFireWait = Math.max(0, (bat.aiFireWait || 0) - dt);
  const ready = bat.reloadTimer <= 0 && bat.aiFireWait <= 0 && !bat.slewing && Math.abs(azDiff) < 1.0 && Math.abs(elDiff) < 1.0;
  let fire = false;
  if (ready) {
    fire = true;
    bat.aiSpottedOnce = !bat.aiSpottedOnce;
    bat.aiFireWait = 1.2 + detHash(bat.shots * 4.3 + bat.col) * 1.8;
  }

  return {
    ammoId,
    charge: baseAim.charge || 3,
    powerLevel: bat.aiSpottedOnce ? 3 : 2,
    directMode: Boolean(baseAim.directMode),
    directSpeed: baseAim.directMode ? ARTY_DIRECT_SPEED : null,
    azimuthDeg: sol.azimuthDeg,
    elevationDeg: sol.elevationDeg,
    fire,
  };
}

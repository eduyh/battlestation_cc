// Pure deterministic simulation for BATTLE STATION : ARTY
// 10km x 10km (10x10 grid, 1km/cell) 3vs3 Combined-Arms Artillery Battle.
// Zero-RNG ballistic physics: exact analytical wind+gravity parabola matches discrete Verlet integration.
// Right-handed Y-up (+X east, +Y up, -Z north). Blue (Allies) starts South facing North (0 deg); Red (Axis) starts North facing South (180 deg).

export const ARTY_SIM_DT = 1 / 60;
export const ARTY_GRAVITY = 180;
export const ARTY_GRID_COLS = 10; // A..J
export const ARTY_GRID_ROWS = 10; // 1..10
export const ARTY_CELL_SIZE = 1000; // 1km per grid cell
export const ARTY_MAP_HALF = (ARTY_GRID_COLS * ARTY_CELL_SIZE) * 0.5; // 5000m (10km square)
export const ARTY_MAX_GUN_RANGE = 5000; // 5km max gun range forces batteries to advance!
export const ARTY_DIRECT_MAX_RANGE = 2600; // AP automatically switches to flat direct speed < 2.6km
export const ARTY_COL_LABELS = Object.freeze(['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J']);

export const ARTY_CHARGES = Object.freeze([480, 720, 960]); // Charge 1/2/3 muzzle speeds (m/s). Charge 3 @45° ≈ 5120m
export const ARTY_DIRECT_SPEED = 1150; // High-velocity direct anti-tank fire (< 2.6km)
export const ARTY_WIND_DRIFT_COEFF = 1.6; // Acceleration per m/s of steady wind
export const ARTY_MOVE_DURATION = 7.5; // Seconds to tow gun 1km to an adjacent cell
export const ARTY_MIN_BLUE_ROW = 2; // Blue can advance up to row index 2 ('3')
export const ARTY_MAX_RED_ROW = 7; // Red can advance down to row index 7 ('8')
export const ARTY_BATTERY_MAX_HP = 120;
export const ARTY_BATTERY_RESPAWN_SEC = 24.0;
export const ARTY_BATTERY_SIGHT = 1550;
export const ARTY_DEPLOY_TRANSITION_SEC = 3.0;
export const ARTY_TOW_SPEED = 115; // m/s smooth driving speed while stowed (~8.7s per 1km cell)
export const ARTY_REVEAL_DURATION = 28.0; // Seconds revealed to enemy when exposure reaches 100%
export const ARTY_EXPOSURE_DECAY_PER_SEC = 0.25;

export const ARTY_UNIT_RESPAWN_SEC = Object.freeze({
  infantry: 14.0,
  scout: 16.0,
  tank: 20.0,
});

export const ARTY_MATCH_DURATION = 600; // 10 minutes
export const ARTY_TARGET_SCORE = 2500;

export const ARTY_WIND_PRESETS = Object.freeze([
  Object.freeze({ id: 'west_6', label: '西風 6.0m/s →', vx: 6, vz: 0, speed: 6 }),
  Object.freeze({ id: 'ne_5', label: '北東風 5.0m/s ↙', vx: -3.5, vz: 3.5, speed: 5 }),
  Object.freeze({ id: 'east_7', label: '東風 7.0m/s ←', vx: -7, vz: 0, speed: 7 }),
  Object.freeze({ id: 'sw_4', label: '南西風 4.0m/s ↗', vx: 2.8, vz: -2.8, speed: 4 }),
]);

/**
 * Generates a fresh constant battlefield wind at match start (no mid-match shift).
 */
export function generateRandomWind(rng = Math.random) {
  const angleRad = rng() * Math.PI * 2;
  const speed = Number((3.0 + Math.round(rng() * 11) * 0.5).toFixed(1)); // 3.0..8.5 m/s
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
  Object.freeze({ id: 'coarse', label: '粗 (1.5°)', stepDeg: 1.5 }),
  Object.freeze({ id: 'std', label: '標準 (1.0°)', stepDeg: 1.0 }),
  Object.freeze({ id: 'fine', label: '精 (0.5°)', stepDeg: 0.5 }),
]);

export const ARTY_AMMO_TYPES = Object.freeze({
  airburst: Object.freeze({
    id: 'airburst',
    name: '散榴弾・曳火',
    short: '曳火散榴',
    desc: '上空95m炸裂・歩兵/露出目標に広域ダメージ',
    blastRadius: 240,
    baseDamage: 105,
    reloadSec: 15.0,
    burstHeight: 95,
    color: '#ffd166',
    direct: false,
    mult: Object.freeze({ infantry: 2.3, scout: 1.5, battery: 1.35, tank: 0.3, bunker: 0.15, hq: 0.3 }),
  }),
  he: Object.freeze({
    id: 'he',
    name: '着発榴弾',
    short: '着発榴弾',
    desc: '汎用着発・陣地/車列/砲隊に安定火力',
    blastRadius: 165,
    baseDamage: 115,
    reloadSec: 16.0,
    burstHeight: 0,
    color: '#ff8a47',
    direct: false,
    mult: Object.freeze({ infantry: 1.35, scout: 1.25, battery: 1.3, tank: 0.8, bunker: 1.1, hq: 1.15 }),
  }),
  ap: Object.freeze({
    id: 'ap',
    name: '徹甲弾',
    short: '徹甲弾',
    desc: '高貫通（2.6km以内は自動低伸直射）・戦車/掩蔽/司令部向け',
    blastRadius: 75,
    baseDamage: 145,
    reloadSec: 17.0,
    burstHeight: 0,
    color: '#7cc8ff',
    direct: false,
    directCapable: true,
    mult: Object.freeze({ bunker: 2.25, hq: 1.9, tank: 2.4, battery: 1.45, scout: 1.4, infantry: 0.3 }),
  }),
  smoke: Object.freeze({
    id: 'smoke',
    name: '発煙弾',
    short: '発煙弾',
    desc: '半径380mの煙幕を36秒展開（視界・直射を遮断）',
    blastRadius: 380,
    baseDamage: 0,
    reloadSec: 13.0,
    burstHeight: 0,
    smokeDuration: 36,
    color: '#e6f0f8',
    direct: false,
    isSmoke: true,
    mult: Object.freeze({ infantry: 0, scout: 0, battery: 0, tank: 0, bunker: 0, hq: 0 }),
  }),
});

export const ARTY_AMMO_ORDER = Object.freeze(['airburst', 'he', 'ap', 'smoke']);

export const ARTY_POWER_LEVELS = Object.freeze({
  1: Object.freeze({
    id: 1,
    name: '弱・観測',
    short: '弱:観測',
    dmgMult: 0.55,
    reloadMult: 0.56,
    exposure: 38,
    revealRadius: 1200,
    revealDuration: 12.0,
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
    revealRadius: 700,
    revealDuration: 8.0,
    isSpotting: false,
    color: '#ffd166',
  }),
  3: Object.freeze({
    id: 3,
    name: '強・重撃',
    short: '強:重撃',
    dmgMult: 1.65,
    reloadMult: 1.62,
    exposure: 100,
    revealRadius: 550,
    revealDuration: 6.0,
    isSpotting: false,
    color: '#ff7a5c',
  }),
});

export const ARTY_UNIT_TYPES = Object.freeze({
  hq: Object.freeze({ id: 'hq', name: '司令部', short: '司令部', maxHp: 480, score: 500, hitRadius: 110, sight: 1550, range: 0, speed: 0, fireCooldown: 99, dmg: 0 }),
  bunker: Object.freeze({ id: 'bunker', name: 'トーチカ', short: '掩蔽', maxHp: 300, score: 220, hitRadius: 85, sight: 1650, range: 1500, speed: 0, fireCooldown: 3.2, dmg: 10 }),
  tank: Object.freeze({ id: 'tank', name: '戦車', short: '戦車', maxHp: 260, score: 200, hitRadius: 72, sight: 1650, range: 1450, speed: 20, fireCooldown: 3.4, dmg: 14 }),
  scout: Object.freeze({ id: 'scout', name: '斥候車', short: '斥候', maxHp: 120, score: 140, hitRadius: 60, sight: 1800, range: 1050, speed: 34, fireCooldown: 2.4, dmg: 5 }),
  infantry: Object.freeze({ id: 'infantry', name: '歩兵分隊', short: '歩兵', maxHp: 150, score: 120, hitRadius: 82, sight: 1400, range: 950, speed: 12, fireCooldown: 2.2, dmg: 4 }),
});

export const ARTY_GROUND_DMG_MULT = Object.freeze({
  infantry: Object.freeze({ infantry: 0.05, scout: 0.25, tank: 0.03, bunker: 0.04, hq: 0.12 }),
  scout: Object.freeze({ infantry: 0.25, scout: 0.40, tank: 0.08, bunker: 0.08, hq: 0.18 }),
  tank: Object.freeze({ infantry: 0.28, scout: 0.60, tank: 0.42, bunker: 0.38, hq: 0.50 }),
  bunker: Object.freeze({ infantry: 0.20, scout: 0.45, tank: 0.32, bunker: 0.35, hq: 0.35 }),
});

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

function smoothstep(edge0, edge1, x) {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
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

/**
 * 10km x 10km rolling European front terrain heightfield:
 * - Southern Allied ridge (z ≈ +2400..+4800, y ≈ 45..72m)
 * - Northern Axis ridge (z ≈ -2400..-4800, y ≈ 45..72m)
 * - Three north-south valleys/roads with gentle flanking hills between them
 */
export function getArtyTerrainHeight(x, z) {
  const southRidge = smoothstep(1900, 4400, z) * 58.0;
  const northRidge = smoothstep(-1900, -4400, z) * 56.0;
  const centralCorridor = 1 - Math.exp(-(x * x) / (1300 * 1300));
  const westLane = 1 - Math.exp(-((x + 2600) * (x + 2600)) / (750 * 750));
  const eastLane = 1 - Math.exp(-((x - 2600) * (x - 2600)) / (750 * 750));
  const corridorMask = centralCorridor * westLane * eastLane;
  const hills = corridorMask * (
    Math.sin(x * 0.00095 + 0.4) * Math.cos(z * 0.0008) * 38.0 +
    smoothstep(2800, 4800, Math.abs(x)) * 46.0
  );
  const centerKnoll = Math.exp(-((x * x + z * z) / (1100 * 1100))) * 20.0;
  const ripples = (
    Math.sin(x * 0.0021 + z * 0.0017) * 5.5 +
    Math.cos(x * 0.0016 - z * 0.0024) * 4.2
  );
  const baseValley = 8.0 + Math.cos(z * 0.00065) * 4.5;
  return Math.max(0, baseValley + southRidge + northRidge + hills + centerKnoll + ripples);
}

export function worldToGrid(x, z) {
  const col = clamp(Math.floor((x + ARTY_MAP_HALF) / ARTY_CELL_SIZE), 0, ARTY_GRID_COLS - 1);
  const row = clamp(Math.floor((z + ARTY_MAP_HALF) / ARTY_CELL_SIZE), 0, ARTY_GRID_ROWS - 1);
  return { col, row, label: `${ARTY_COL_LABELS[col]}${row + 1}` };
}

export function gridToWorld(col, row) {
  const c = clamp(Math.round(col), 0, ARTY_GRID_COLS - 1);
  const r = clamp(Math.round(row), 0, ARTY_GRID_ROWS - 1);
  const x = -ARTY_MAP_HALF + (c + 0.5) * ARTY_CELL_SIZE;
  const z = -ARTY_MAP_HALF + (r + 0.5) * ARTY_CELL_SIZE;
  return { x, z, y: getArtyTerrainHeight(x, z), col: c, row: r, label: `${ARTY_COL_LABELS[c]}${r + 1}` };
}

export function getBatteryMuzzlePos(bat) {
  const baseH = bat.y ?? getArtyTerrainHeight(bat.x, bat.z);
  return { x: bat.x, y: baseH + 10.5, z: bat.z };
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
  if (spec.directCapable && distHint < ARTY_DIRECT_MAX_RANGE) {
    return ARTY_DIRECT_SPEED;
  }
  return ARTY_CHARGES[clamp(Math.round(charge) - 1, 0, ARTY_CHARGES.length - 1)];
}

/**
 * Exact windless analytical quadratic solver.
 * Returns { valid, azimuthDeg, elevationDeg, flightTime }.
 */
export function solveBallisticAngle(gunPos, targetPos, speed, preferHighArc = false) {
  const dx = targetPos.x - gunPos.x;
  const dz = targetPos.z - gunPos.z;
  const dy = (targetPos.y ?? getArtyTerrainHeight(targetPos.x, targetPos.z)) - gunPos.y;
  const d = Math.hypot(dx, dz);
  if (d < 10) return { valid: false, azimuthDeg: 0, elevationDeg: 0, flightTime: 0 };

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

/**
 * Solves windless basic firing settings for ANY tapped world (x, z) point.
 * Enforces ARTY_MAX_GUN_RANGE (5km). Auto-uses flat direct speed for AP < 2.6km.
 */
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
  const ty = getArtyTerrainHeight(worldX, worldZ) + (isDirectAp ? 6.0 : (ammo.burstHeight || 0));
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

  const chargeOrder = dist < 1250 ? [1, 2, 3] : (dist < 2800 ? [2, 3, 1] : [3, 2, 1]);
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

/**
 * Exact analytical trajectory preview (optionally including steady wind acceleration).
 */
export function sampleBallisticArc(gunPos, azDeg, elDeg, speed, wind = null, maxTime = 24, stepDt = 0.14, burstHeight = 0) {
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
    if (y <= triggerH && t > 0.25) {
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
    if (Math.abs(x) > ARTY_MAP_HALF + 600 || Math.abs(z) > ARTY_MAP_HALF + 600) {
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

/**
 * Computes spotter miss readout & exact notch adjustment from an observed impact back to target.
 */
export function computeSpotterCorrection(battery, impactPos, targetPos, notchStepDeg = 1.0, ammoId = null, charge = null) {
  if (!battery || !impactPos || !targetPos) return null;
  const gunPos = getBatteryMuzzlePos(battery);
  const useAmmo = ammoId || battery.ammoId || 'he';
  const useCharge = charge ?? battery.charge ?? 3;
  const distHint = Math.hypot(targetPos.x - gunPos.x, targetPos.z - gunPos.z);
  const speed = getAmmoSpeed(useAmmo, useCharge, distHint);

  const azRad = Math.atan2(targetPos.x - gunPos.x, -(targetPos.z - gunPos.z));
  const fwdX = Math.sin(azRad);
  const fwdZ = -Math.cos(azRad);
  const rgtX = Math.cos(azRad);
  const rgtZ = Math.sin(azRad);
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
    : Number(clamp((-overMeters / 300) * 1.6, -20, 20).toFixed(2));

  const step = Math.max(0.1, notchStepDeg || 1.0);
  const corrAzNotches = Math.round(corrAzDeg / step);
  const corrElNotches = Math.round(corrElDeg / step);

  const missParts = [];
  if (Math.abs(rightMeters) >= 35) missParts.push(`${rightMeters > 0 ? '右' : '左'}${Math.abs(rightMeters)}m`);
  if (Math.abs(overMeters) >= 35) missParts.push(`${overMeters > 0 ? '奥' : '手前'}${Math.abs(overMeters)}m`);

  const corrParts = [];
  if (corrAzNotches !== 0) corrParts.push(`${corrAzNotches > 0 ? '右' : '左'}${Math.abs(corrAzNotches)}`);
  if (corrElNotches !== 0) corrParts.push(`${corrElNotches > 0 ? '奥' : '手前'}${Math.abs(corrElNotches)}`);

  const summaryText = missParts.length === 0
    ? '直撃誤差内！火力「強:重撃」で撃破推奨'
    : `着弾:${missParts.join('・')} → 修正:${corrParts.length ? corrParts.join(' ') : '微調整'}`;

  return {
    rightMeters,
    overMeters,
    corrAzDeg,
    corrElDeg,
    corrAzNotches,
    corrElNotches,
    summaryText,
    notchStepDeg: step,
    grid: worldToGrid(impactPos.x, impactPos.z).label,
  };
}

/**
 * Returns true if the 2D line segment (x1,z1)-(x2,z2) intersects any active smoke cloud circle.
 */
export function isLineBlockedBySmoke(smokeClouds, x1, z1, x2, z2) {
  if (!smokeClouds || !smokeClouds.length) return false;
  const dx = x2 - x1;
  const dz = z2 - z1;
  const lenSq = dx * dx + dz * dz;
  for (const sm of smokeClouds) {
    if (sm.timer <= 0) continue;
    let t = 0;
    if (lenSq > 1e-4) {
      t = clamp(((sm.x - x1) * dx + (sm.z - z1) * dz) / lenSq, 0, 1);
    }
    const cx = x1 + dx * t;
    const cz = z1 + dz * t;
    if (Math.hypot(cx - sm.x, cz - sm.z) <= sm.radius) {
      return true;
    }
  }
  return false;
}

/**
 * Checks if world point (x, z) is currently visible to `team` through Fog of War & smoke clouds.
 */
export function isVisibleToTeam(world, team, x, z) {
  if (!world) return true;
  if (team !== 'blue' && team !== 'red') return true;

  // Fresh shell impact spotting reveals
  for (const p of world.revealPings || []) {
    if (p.team === team && p.timer > 0) {
      if (Math.hypot(x - p.x, z - p.z) <= p.radius) return true;
    }
  }

  // Friendly batteries have local sight
  for (const bat of world.batteries || []) {
    if (!bat.alive || bat.team !== team) continue;
    const d = Math.hypot(x - bat.x, z - bat.z);
    if (d <= ARTY_BATTERY_SIGHT && !isLineBlockedBySmoke(world.smokeClouds, bat.x, bat.z, x, z)) {
      return true;
    }
  }

  // Friendly ground units have sight (blocked by smoke!)
  for (const u of world.units || []) {
    if (!u.alive || u.team !== team) continue;
    const d = Math.hypot(x - u.x, z - u.z);
    if (d <= u.sight && !isLineBlockedBySmoke(world.smokeClouds, u.x, u.z, x, z)) {
      return true;
    }
  }

  // Enemy battery brief muzzle-flash reveal after high-power firing
  for (const bat of world.batteries || []) {
    if (!bat.alive || bat.team === team || bat.revealTimer <= 0) continue;
    if (Math.hypot(x - bat.x, z - bat.z) <= 220) return true;
  }

  return false;
}

function isRowAllowedForTeam(team, row) {
  if (team === 'blue') return row >= ARTY_MIN_BLUE_ROW && row <= ARTY_GRID_ROWS - 1;
  return row >= 0 && row <= ARTY_MAX_RED_ROW;
}

export class ArtyWorld {
  constructor(opts = {}) {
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
    this.craters = [];
    this.blasts = [];
    this.spotSmokes = [];
    this.smokeClouds = [];
    this.revealPings = [];
    this.fireTracers = [];
    this.supportRequests = [];
    this.teamScore = { blue: 0, red: 0 };
    this.reinforceQueue = [];

    // 0 = fogged, 0.5 = explored memory, 1 = live visible
    this.fogBlue = new Float32Array(ARTY_GRID_COLS * ARTY_GRID_ROWS);
    this.fogRed = new Float32Array(ARTY_GRID_COLS * ARTY_GRID_ROWS);

    if (opts.wind) {
      this.wind = { ...opts.wind };
    } else if (this._fixedWind && !opts.randomizeWind) {
      this.wind = { ...this._fixedWind };
    } else if (typeof this.windIdx === 'number' && !opts.randomizeWind) {
      const preset = ARTY_WIND_PRESETS[Math.abs(this.windIdx) % ARTY_WIND_PRESETS.length];
      this.wind = { ...preset };
    } else {
      this.wind = generateRandomWind();
    }

    const makeBat = (id, team, name, col, row, isPlayer, colTag) => {
      const pos = gridToWorld(col, row);
      const facing = team === 'blue' ? 0 : 180;
      return {
        id,
        team,
        name,
        isPlayer,
        colTag,
        col,
        row,
        x: pos.x,
        z: pos.z,
        y: pos.y,
        grid: pos.label,
        azimuthDeg: facing,
        elevationDeg: 28,
        charge: 3,
        ammoId: 'he',
        powerLevel: 2,
        hp: ARTY_BATTERY_MAX_HP,
        maxHp: ARTY_BATTERY_MAX_HP,
        alive: true,
        respawnTimer: 0,
        hqPref: col < 5 ? 0 : 1,
        stowed: false,
        deployTimer: 0,
        driveYaw: (facing * Math.PI) / 180,
        lastFirePos: null,
        reloadTimer: 0,
        reloadMax: ARTY_AMMO_TYPES.he.reloadSec,
        exposure: 0,
        revealTimer: 0,
        moveTimer: 0,
        moveTotal: ARTY_MOVE_DURATION,
        moveFrom: null,
        moveTo: null,
        targetCol: col,
        targetRow: row,
        recoil: 0,
        score: 0,
        kills: 0,
        shots: 0,
        hits: 0,
        lastImpact: null,
        aiTargetId: null,
        aiFireWait: id === 'blue_1' ? 1.5 : (0.8 + detHash(col * 3 + row * 7) * 3.2),
        aiSpottedOnce: false,
        aiLastShotPos: null,
      };
    };

    // 3vs3 Batteries
    this.batteries = [
      makeBat('blue_1', 'blue', '青 第1砲隊', 2, 8, true, '#5eb0ff'),
      makeBat('blue_2', 'blue', '青 第2砲隊', 4, 8, false, '#7dffb2'),
      makeBat('blue_3', 'blue', '青 第3砲隊', 7, 8, false, '#98d6ff'),
      makeBat('red_1', 'red', '赤 第1砲隊', 2, 1, false, '#ff6b5c'),
      makeBat('red_2', 'red', '赤 第2砲隊', 5, 1, false, '#ff9d66'),
      makeBat('red_3', 'red', '赤 第3砲隊', 7, 1, false, '#ff5a8a'),
    ];

    this.units = [];
    // HQs: Blue D10, G10 | Red D1, G1
    this._spawnUnit('blue', 'hq', 3, 9, { name: '青軍司令部 西' });
    this._spawnUnit('blue', 'hq', 6, 9, { name: '青軍司令部 東' });
    this._spawnUnit('red', 'hq', 3, 0, { name: '赤軍司令部 西' });
    this._spawnUnit('red', 'hq', 6, 0, { name: '赤軍司令部 東' });

    // Bunkers: Blue C7, H7 | Red C4, H4
    this._spawnUnit('blue', 'bunker', 2, 6, { name: '青トーチカ 西' });
    this._spawnUnit('blue', 'bunker', 7, 6, { name: '青トーチカ 東' });
    this._spawnUnit('red', 'bunker', 2, 3, { name: '赤トーチカ 西' });
    this._spawnUnit('red', 'bunker', 7, 3, { name: '赤トーチカ 東' });

    // Tanks (using real TANK mesh IDs!)
    this._spawnUnit('blue', 'tank', 2, 7, { tankType: 'sherman', laneX: -2400 });
    this._spawnUnit('blue', 'tank', 4, 7, { tankType: 'sherman', laneX: -100 });
    this._spawnUnit('blue', 'tank', 7, 7, { tankType: 'sherman', laneX: 2500 });
    this._spawnUnit('red', 'tank', 2, 2, { tankType: 'pz4h', laneX: -2400 });
    this._spawnUnit('red', 'tank', 5, 2, { tankType: 'tiger1', laneX: 200 });
    this._spawnUnit('red', 'tank', 7, 2, { tankType: 'pz4h', laneX: 2500 });

    // Scouts (using pz2l light tank chassis!)
    this._spawnUnit('blue', 'scout', 3, 6, { tankType: 'pz2l', laneX: -1300 });
    this._spawnUnit('blue', 'scout', 6, 6, { tankType: 'pz2l', laneX: 1400 });
    this._spawnUnit('red', 'scout', 3, 3, { tankType: 'pz2l', laneX: -1300 });
    this._spawnUnit('red', 'scout', 6, 3, { tankType: 'pz2l', laneX: 1400 });

    // Infantry squads (rendered as 3-soldier ARMY squads!)
    this._spawnUnit('blue', 'infantry', 4, 6, { laneX: -350 });
    this._spawnUnit('blue', 'infantry', 6, 6, { laneX: 1100 });
    this._spawnUnit('red', 'infantry', 4, 3, { laneX: -350 });
    this._spawnUnit('red', 'infantry', 6, 3, { laneX: 1100 });

    this._updateFog();
  }

  _spawnUnit(team, kind, col, row, extra = {}) {
    const spec = ARTY_UNIT_TYPES[kind] || ARTY_UNIT_TYPES.infantry;
    const pos = gridToWorld(col, row);
    const id = this._id(kind);
    const seed = detHash(this._nextId * 7.13);
    const offX = extra.x !== undefined ? 0 : (seed * 2 - 1) * 140;
    const offZ = extra.z !== undefined ? 0 : (detHash(this._nextId * 11.7) * 2 - 1) * 120;
    const x = extra.x ?? clamp(pos.x + offX, -ARTY_MAP_HALF + 250, ARTY_MAP_HALF - 250);
    const z = extra.z ?? clamp(pos.z + offZ, -ARTY_MAP_HALF + 250, ARTY_MAP_HALF - 250);
    const yaw = team === 'blue' ? 0 : Math.PI; // -Z north = yaw 0, +Z south = yaw PI
    const unit = {
      id,
      team,
      kind,
      name: extra.name || `${team === 'blue' ? '青' : '赤'}${spec.name}`,
      tankType: extra.tankType || (kind === 'scout' ? 'pz2l' : (team === 'blue' ? 'sherman' : 'pz4h')),
      x,
      y: getArtyTerrainHeight(x, z),
      z,
      vx: 0,
      vz: 0,
      yaw,
      turretYaw: yaw,
      hp: spec.maxHp,
      maxHp: spec.maxHp,
      hitRadius: spec.hitRadius,
      sight: spec.sight,
      range: spec.range,
      speed: spec.speed,
      fireCooldown: spec.fireCooldown,
      fireTimer: detHash(this._nextId * 3.1) * spec.fireCooldown,
      dmg: spec.dmg,
      score: spec.score,
      alive: true,
      grid: worldToGrid(x, z).label,
      laneX: extra.laneX ?? x,
      orderTarget: null, // { x, z } for scouts
      engaged: false,
      engagedPos: null,
      wreckTimer: 0,
    };
    this.units.push(unit);
    return unit;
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

  orderScout(team, wx, wz) {
    const scouts = this.units.filter((u) => u.alive && u.team === team && u.kind === 'scout');
    if (!scouts.length) return null;
    const tx = clamp(wx, -ARTY_MAP_HALF + 200, ARTY_MAP_HALF - 200);
    const tz = clamp(wz, -ARTY_MAP_HALF + 200, ARTY_MAP_HALF - 200);
    scouts.sort((a, b) => Math.hypot(a.x - tx, a.z - tz) - Math.hypot(b.x - tx, b.z - tz));
    const s = scouts[0];
    s.orderTarget = { x: tx, z: tz };
    this.emitEvent({
      type: 'scoutOrdered',
      team,
      unitId: s.id,
      grid: worldToGrid(tx, tz).label,
      x: tx,
      z: tz,
    });
    return s;
  }

  toggleBatteryDeploy(batteryId) {
    if (this.ended) return false;
    const bat = this.getBattery(batteryId);
    if (!bat || !bat.alive || bat.deployTimer > 0 || bat.moveTimer > 0) return false;
    bat.stowed = !bat.stowed;
    bat.deployTimer = ARTY_DEPLOY_TRANSITION_SEC;
    if (bat.stowed) {
      bat.driveYaw = -(bat.azimuthDeg * Math.PI) / 180;
    }
    this.emitEvent({
      type: 'batteryDeployChange',
      batteryId: bat.id,
      team: bat.team,
      stowed: bat.stowed,
      grid: bat.grid,
    });
    return true;
  }

  moveBattery(batteryId, dCol, dRow) {
    if (this.ended) return false;
    const bat = this.getBattery(batteryId);
    if (!bat || !bat.alive || bat.moveTimer > 0 || bat.deployTimer > 0) return false;
    const nc = clamp(bat.col + Math.sign(dCol || 0), 0, ARTY_GRID_COLS - 1);
    const nr = clamp(bat.row + Math.sign(dRow || 0), 0, ARTY_GRID_ROWS - 1);
    if (!isRowAllowedForTeam(bat.team, nr)) return false;
    if (nc === bat.col && nr === bat.row) return false;
    for (const other of this.batteries) {
      if (other.id === bat.id || !other.alive) continue;
      if ((other.col === nc && other.row === nr) || (other.targetCol === nc && other.targetRow === nr)) {
        return false;
      }
    }
    const dest = gridToWorld(nc, nr);
    bat.moveFrom = { x: bat.x, z: bat.z };
    bat.moveTo = { x: dest.x, z: dest.z };
    bat.targetCol = nc;
    bat.targetRow = nr;
    bat.moveTimer = ARTY_MOVE_DURATION;
    bat.moveTotal = ARTY_MOVE_DURATION;
    this.emitEvent({ type: 'batteryMoveStart', batteryId: bat.id, team: bat.team, from: bat.grid, to: dest.label });
    return true;
  }

  fireBattery(batteryId, powerLevelOverride = null, directSpeedOverride = null) {
    if (this.ended) return null;
    const bat = this.getBattery(batteryId);
    if (!bat || !bat.alive || bat.stowed || bat.deployTimer > 0 || bat.reloadTimer > 0 || bat.moveTimer > 0) return null;
    const ammo = ARTY_AMMO_TYPES[bat.ammoId] || ARTY_AMMO_TYPES.he;
    const pLvl = clamp(Math.round(powerLevelOverride ?? bat.powerLevel ?? 2), 1, 3);
    const power = ARTY_POWER_LEVELS[pLvl] || ARTY_POWER_LEVELS[2];

    const reloadSec = ammo.reloadSec * power.reloadMult;
    bat.reloadTimer = reloadSec;
    bat.reloadMax = reloadSec;
    bat.powerLevel = pLvl;
    bat.lastFirePos = { x: bat.x, z: bat.z };
    bat.exposure = Math.min(100, bat.exposure + power.exposure);
    // Exact 1/2/3-shot reveal rule: Strong (100) = 1 shot, Medium (58) = 2 shots, Weak (38) = 3 shots!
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
      originX: origin.x, originZ: origin.z,
      age: 0, maxAge: 28,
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
      timer: ammo.isSmoke ? 2.2 : (airburst ? 2.6 : 2.9),
      maxTimer: ammo.isSmoke ? 2.2 : (airburst ? 2.6 : 2.9),
    });

    // Fog reveal ping for shooter's team
    this.revealPings.push({
      team: sh.team,
      x: ix,
      z: iz,
      radius: power.revealRadius,
      timer: power.revealDuration,
    });
    if (this.revealPings.length > 24) this.revealPings.shift();

    if (ammo.isSmoke) {
      this.smokeClouds.push({
        id: this._id('sc'),
        team: sh.team,
        x: ix,
        y: groundY,
        z: iz,
        radius: ammo.blastRadius,
        timer: ammo.smokeDuration || 24,
        maxTimer: ammo.smokeDuration || 24,
      });
      if (this.smokeClouds.length > 10) this.smokeClouds.shift();
    } else {
      if (sh.isSpotting) {
        this.spotSmokes.push({
          id: this._id('sm'),
          team: sh.team,
          x: ix, y: groundY, z: iz,
          batteryId: sh.batteryId,
          timer: 16, maxTimer: 16,
        });
        if (this.spotSmokes.length > 10) this.spotSmokes.shift();
      }
      this.craters.push({ x: ix, y: groundY, z: iz, r: Math.max(24, ammo.blastRadius * 0.28) });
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

    let anyHit = false;
    // Damage enemy ground units (no friendly fire on own units? Let's keep enemy-only so AI smoke/barrage feels clean)
    for (const u of this.units) {
      if (!u.alive || u.team === sh.team) continue;
      const dist = Math.hypot(u.x - ix, u.z - iz);
      const effRange = ammo.blastRadius + u.hitRadius;
      if (dist > effRange) continue;
      const falloff = dist <= u.hitRadius + 25 ? 1.0 : Math.max(0.28, 1 - dist / effRange);
      const mult = ammo.mult[u.kind] ?? 1.0;
      const dmg = Math.max(1, Math.round(ammo.baseDamage * power.dmgMult * falloff * mult));
      u.hp = Math.max(0, u.hp - dmg);
      anyHit = true;

      this.emitEvent({
        type: 'unitHit',
        team: sh.team,
        isPlayer: sh.isPlayer,
        unitId: u.id,
        unitKind: u.kind,
        unitName: u.name,
        dmg,
        directHit: dist <= u.hitRadius + 30,
        x: u.x, y: u.y + 20, z: u.z,
      });

      if (u.hp <= 0) {
        u.alive = false;
        u.wreckTimer = u.kind === 'hq' ? 999 : (u.kind === 'bunker' ? 45 : 22);
        this.teamScore[sh.team] = (this.teamScore[sh.team] || 0) + u.score;
        if (shooter) {
          shooter.kills++;
          shooter.score += u.score;
        }
        this._scheduleUnitReinforcement(u);
        this.emitEvent({
          type: 'unitDestroyed',
          team: sh.team,
          isPlayer: sh.isPlayer,
          unitId: u.id,
          unitKind: u.kind,
          unitName: u.name,
          score: u.score,
          x: u.x, y: u.y + 22, z: u.z,
        });
      }
    }

    // Damage enemy batteries!
    for (const other of this.batteries) {
      if (!other.alive || other.team === sh.team) continue;
      const dist = Math.hypot(other.x - ix, other.z - iz);
      const effRange = Math.max(120, ammo.blastRadius + 55);
      if (dist > effRange) continue;
      const falloff = dist <= 65 ? 1.0 : Math.max(0.3, 1 - dist / effRange);
      const mult = ammo.mult.battery ?? 1.0;
      const dmg = Math.max(1, Math.round(ammo.baseDamage * power.dmgMult * falloff * mult));
      other.hp = Math.max(0, other.hp - dmg);
      other.revealTimer = Math.max(other.revealTimer, 8.0);
      anyHit = true;

      if (other.hp <= 0) {
        other.alive = false;
        other.respawnTimer = ARTY_BATTERY_RESPAWN_SEC;
        other.moveTimer = 0;
        other.moveFrom = null;
        other.moveTo = null;
        other.exposure = 0;
        other.revealTimer = 0;
        this.teamScore[sh.team] = (this.teamScore[sh.team] || 0) + 180;
        if (shooter) {
          shooter.kills++;
          shooter.score += 180;
        }
        this.emitEvent({
          type: 'batteryDestroyed',
          team: sh.team,
          attackerId: sh.batteryId,
          victimId: other.id,
          victimName: other.name,
          respawnSec: ARTY_BATTERY_RESPAWN_SEC,
          score: 180,
          x: other.x, y: other.y + 18, z: other.z,
        });
      }
    }

    if (anyHit && shooter) shooter.hits++;
    this._checkEnd();
  }

  _updateFog() {
    for (let i = 0; i < this.fogBlue.length; i++) {
      if (this.fogBlue[i] > 0.5) this.fogBlue[i] = 0.5;
      if (this.fogRed[i] > 0.5) this.fogRed[i] = 0.5;
    }
    const markCircle = (arr, x, z, radius) => {
      const minC = clamp(Math.floor((x - radius + ARTY_MAP_HALF) / ARTY_CELL_SIZE), 0, ARTY_GRID_COLS - 1);
      const maxC = clamp(Math.floor((x + radius + ARTY_MAP_HALF) / ARTY_CELL_SIZE), 0, ARTY_GRID_COLS - 1);
      const minR = clamp(Math.floor((z - radius + ARTY_MAP_HALF) / ARTY_CELL_SIZE), 0, ARTY_GRID_ROWS - 1);
      const maxR = clamp(Math.floor((z + radius + ARTY_MAP_HALF) / ARTY_CELL_SIZE), 0, ARTY_GRID_ROWS - 1);
      for (let r = minR; r <= maxR; r++) {
        for (let c = minC; c <= maxC; c++) {
          const center = gridToWorld(c, r);
          if (Math.hypot(center.x - x, center.z - z) <= radius + ARTY_CELL_SIZE * 0.45) {
            arr[r * ARTY_GRID_COLS + c] = 1.0;
          }
        }
      }
    };

    for (const bat of this.batteries) {
      if (!bat.alive) continue;
      markCircle(bat.team === 'blue' ? this.fogBlue : this.fogRed, bat.x, bat.z, ARTY_BATTERY_SIGHT);
    }
    for (const u of this.units) {
      if (!u.alive) continue;
      markCircle(u.team === 'blue' ? this.fogBlue : this.fogRed, u.x, u.z, u.sight);
    }
    for (const p of this.revealPings) {
      if (p.timer <= 0) continue;
      markCircle(p.team === 'blue' ? this.fogBlue : this.fogRed, p.x, p.z, p.radius);
    }
  }

  _pickBatteryHqSpawnCell(bat) {
    const hqs = this.units
      .filter((u) => u.alive && u.team === bat.team && u.kind === 'hq')
      .sort((a, b) => a.x - b.x);
    if (!hqs.length) return null;
    const hq = hqs[bat.hqPref] || hqs[0];
    const hqGrid = worldToGrid(hq.x, hq.z);
    const rows = bat.team === 'blue' ? [9, 8] : [0, 1];
    const isFree = (c, r) => {
      if (c < 0 || c >= ARTY_GRID_COLS || !isRowAllowedForTeam(bat.team, r)) return false;
      for (const other of this.batteries) {
        if (other.id === bat.id || !other.alive) continue;
        if ((other.col === c && other.row === r) || (other.targetCol === c && other.targetRow === r)) return false;
      }
      return true;
    };

    const candidates = [];
    for (const r of rows) {
      for (const dc of [0, -1, 1]) candidates.push([hqGrid.col + dc, r]);
    }
    for (const r of rows) {
      for (let c = 0; c < ARTY_GRID_COLS; c++) candidates.push([c, r]);
    }
    for (const [c, r] of candidates) {
      if (isFree(c, r)) return { col: c, row: r, hqName: hq.name };
    }
    return null;
  }

  _scheduleUnitReinforcement(u) {
    const delay = ARTY_UNIT_RESPAWN_SEC[u.kind];
    if (!delay) return;
    this.reinforceQueue.push({
      team: u.team,
      kind: u.kind,
      tankType: u.tankType,
      laneX: u.laneX,
      timer: delay,
    });
  }

  _pickUnitReinforceSource(team, kind, laneX) {
    const pickClosest = (list) => {
      if (!list.length) return null;
      return [...list].sort((a, b) => Math.abs(a.x - laneX) - Math.abs(b.x - laneX))[0];
    };
    if (kind === 'infantry' || kind === 'scout') {
      const bunkers = this.units.filter((u) => u.alive && u.team === team && u.kind === 'bunker');
      if (bunkers.length > 0) return pickClosest(bunkers);
    }
    const hqs = this.units.filter((u) => u.alive && u.team === team && u.kind === 'hq');
    return pickClosest(hqs);
  }

  _stepUnits(dt) {
    // Process 10-20s destroyed unit reinforcement queue (from forward bunker or HQ)
    for (let i = this.reinforceQueue.length - 1; i >= 0; i--) {
      const entry = this.reinforceQueue[i];
      entry.timer -= dt;
      if (entry.timer > 0) continue;
      this.reinforceQueue.splice(i, 1);
      const source = this._pickUnitReinforceSource(entry.team, entry.kind, entry.laneX);
      if (!source) continue;
      const zOffset = entry.team === 'blue' ? -220 : 220;
      const xOffset = (detHash(this._nextId * 9.7) * 2 - 1) * 180;
      const sx = clamp(source.x + xOffset, -ARTY_MAP_HALF + 250, ARTY_MAP_HALF - 250);
      const sz = clamp(source.z + zOffset, -ARTY_MAP_HALF + 250, ARTY_MAP_HALF - 250);
      const g = worldToGrid(sx, sz);
      const spawned = this._spawnUnit(entry.team, entry.kind, g.col, g.row, {
        x: sx,
        z: sz,
        tankType: entry.tankType,
        laneX: entry.laneX,
      });
      this.emitEvent({
        type: 'unitReinforced',
        team: entry.team,
        kind: entry.kind,
        fromKind: source.kind,
        grid: spawned.grid,
        unitName: spawned.name,
      });
    }

    for (let i = this.units.length - 1; i >= 0; i--) {
      const u = this.units[i];
      if (!u.alive) {
        u.wreckTimer -= dt;
        if (u.wreckTimer <= 0 && u.kind !== 'hq') this.units.splice(i, 1);
        continue;
      }

      if (u.fireTimer > 0) u.fireTimer = Math.max(0, u.fireTimer - dt);

      // Find nearest visible enemy unit within sight (smoke blocks LOS!)
      let target = null;
      let targetDist = Infinity;
      for (const e of this.units) {
        if (!e.alive || e.team === u.team) continue;
        const d = Math.hypot(e.x - u.x, e.z - u.z);
        if (d > u.sight) continue;
        if (isLineBlockedBySmoke(this.smokeClouds, u.x, u.z, e.x, e.z)) continue;
        if (d < targetDist) {
          targetDist = d;
          target = e;
        }
      }

      // Engage if in range (stalemate floating-point multipliers keep infantry-vs-infantry pinning!)
      u.engaged = false;
      u.engagedPos = null;
      if (target && u.range > 0 && targetDist <= u.range) {
        if (u.kind === 'infantry' || u.kind === 'tank' || u.kind === 'scout') {
          u.engaged = true;
          u.engagedPos = { x: target.x, z: target.z, kind: target.kind };
        }
        u.turretYaw = Math.atan2(-(target.x - u.x), -(target.z - u.z));
        if (u.fireTimer <= 0) {
          u.fireTimer = u.fireCooldown;
          const mult = ARTY_GROUND_DMG_MULT[u.kind]?.[target.kind] ?? 0.5;
          target.hp = Math.max(0, target.hp - u.dmg * mult);
          this.fireTracers.push({
            x1: u.x, y1: u.y + 18, z1: u.z,
            x2: target.x, y2: target.y + 16, z2: target.z,
            team: u.team,
            timer: 0.22,
            maxTimer: 0.22,
          });
          if (this.fireTracers.length > 36) this.fireTracers.shift();
          if (target.hp <= 0) {
            target.alive = false;
            target.wreckTimer = target.kind === 'hq' ? 999 : (target.kind === 'bunker' ? 45 : 22);
            this.teamScore[u.team] = (this.teamScore[u.team] || 0) + target.score;
            this._scheduleUnitReinforcement(target);
            this.emitEvent({
              type: 'unitDestroyed',
              team: u.team,
              isPlayer: false,
              unitId: target.id,
              unitKind: target.kind,
              unitName: target.name,
              score: target.score,
              x: target.x, y: target.y + 22, z: target.z,
            });
          }
        }
      }

      // Movement
      if (u.speed > 0) {
        let destX = u.laneX;
        let destZ = u.team === 'blue' ? -4400 : 4400;

        if (u.orderTarget) {
          destX = u.orderTarget.x;
          destZ = u.orderTarget.z;
          if (Math.hypot(destX - u.x, destZ - u.z) < 120) {
            u.orderTarget = null;
          }
        } else if (target && targetDist <= u.range * 0.85) {
          // Hold firing position when cleanly engaging enemy
          destX = u.x;
          destZ = u.z;
        } else {
          // Pick closest alive enemy bunker or HQ
          const priority = this.units.filter((e) => e.alive && e.team !== u.team && (e.kind === 'bunker' || e.kind === 'hq'));
          if (priority.length > 0) {
            priority.sort((a, b) => Math.hypot(a.x - u.x, a.z - u.z) - Math.hypot(b.x - u.x, b.z - u.z));
            destX = priority[0].x;
            destZ = priority[0].z;
          }
        }

        const dx = destX - u.x;
        const dz = destZ - u.z;
        const d = Math.hypot(dx, dz);
        if (d > 25) {
          const step = Math.min(d, u.speed * dt);
          u.vx = (dx / d) * u.speed;
          u.vz = (dz / d) * u.speed;
          u.x = clamp(u.x + (dx / d) * step, -ARTY_MAP_HALF + 160, ARTY_MAP_HALF - 160);
          u.z = clamp(u.z + (dz / d) * step, -ARTY_MAP_HALF + 160, ARTY_MAP_HALF - 160);
          u.yaw = Math.atan2(-u.vx, -u.vz);
          if (!target || targetDist > u.range) u.turretYaw = u.yaw;
        } else {
          u.vx = 0;
          u.vz = 0;
        }
        u.y = getArtyTerrainHeight(u.x, u.z);
        u.grid = worldToGrid(u.x, u.z).label;
      }
    }

    // Rebuild deduplicated artillery support request markers per team
    const reqs = [];
    for (const u of this.units) {
      if (!u.alive || !u.engaged || !u.engagedPos) continue;
      const ex = u.engagedPos.x;
      const ez = u.engagedPos.z;
      if (reqs.some((r) => r.team === u.team && Math.hypot(r.x - ex, r.z - ez) < 550)) continue;
      reqs.push({
        id: `sr_${u.team}_${reqs.length + 1}`,
        team: u.team,
        x: ex,
        z: ez,
        grid: worldToGrid(ex, ez).label,
        targetKind: u.engagedPos.kind,
        requesterKind: u.kind,
      });
    }
    this.supportRequests = reqs;
  }

  _checkEnd() {
    if (this.ended) return;
    const blueHq = this.units.filter((u) => u.alive && u.team === 'blue' && u.kind === 'hq').length;
    const redHq = this.units.filter((u) => u.alive && u.team === 'red' && u.kind === 'hq').length;
    if (redHq === 0) {
      this.ended = true;
      this.winnerTeam = 'blue';
      this.endReason = '赤軍司令部を全滅！青軍の勝利';
      this.emitEvent({ type: 'matchEnd', winnerTeam: 'blue', reason: this.endReason });
    } else if (blueHq === 0) {
      this.ended = true;
      this.winnerTeam = 'red';
      this.endReason = '青軍司令部を全滅！赤軍の勝利';
      this.emitEvent({ type: 'matchEnd', winnerTeam: 'red', reason: this.endReason });
    } else if (this.elapsed >= this.matchDuration) {
      this.ended = true;
      this.winnerTeam = this.teamScore.blue >= this.teamScore.red ? 'blue' : 'red';
      this.endReason = '時間終了（スコア判定）';
      this.emitEvent({ type: 'matchEnd', winnerTeam: this.winnerTeam, reason: this.endReason });
    }
  }

  step(inputs = {}, dt = ARTY_SIM_DT) {
    if (this.ended) return;
    this.tick++;
    this.elapsed += dt;

    for (const bat of this.batteries) {
      if (!bat.alive) {
        bat.respawnTimer = Math.max(0, bat.respawnTimer - dt);
        if (bat.respawnTimer <= 0) {
          const spawn = this._pickBatteryHqSpawnCell(bat);
          if (spawn) {
            const pos = gridToWorld(spawn.col, spawn.row);
            bat.alive = true;
            bat.hp = bat.maxHp;
            bat.col = spawn.col;
            bat.row = spawn.row;
            bat.targetCol = spawn.col;
            bat.targetRow = spawn.row;
            bat.x = pos.x;
            bat.z = pos.z;
            bat.y = pos.y;
            bat.grid = pos.label;
            bat.azimuthDeg = bat.team === 'blue' ? 0 : 180;
            bat.elevationDeg = 28;
            bat.stowed = false;
            bat.deployTimer = 0;
            bat.lastFirePos = null;
            bat.reloadTimer = 0;
            bat.exposure = 0;
            bat.revealTimer = 0;
            bat.aiTargetId = null;
            bat.aiSpottedOnce = false;
            this.emitEvent({
              type: 'batteryRespawned',
              batteryId: bat.id,
              batteryName: bat.name,
              team: bat.team,
              grid: bat.grid,
              hqName: spawn.hqName,
            });
          }
        }
        continue;
      }

      if (bat.reloadTimer > 0) bat.reloadTimer = Math.max(0, bat.reloadTimer - dt);
      if (bat.deployTimer > 0) bat.deployTimer = Math.max(0, bat.deployTimer - dt);
      if (bat.revealTimer > 0) bat.revealTimer = Math.max(0, bat.revealTimer - dt);
      if (bat.recoil > 0) bat.recoil = Math.max(0, bat.recoil - 2.4 * dt);
      if (bat.exposure > 0) bat.exposure = Math.max(0, bat.exposure - ARTY_EXPOSURE_DECAY_PER_SEC * dt);

      if (bat.moveTimer > 0) {
        bat.moveTimer = Math.max(0, bat.moveTimer - dt);
        const frac = 1 - bat.moveTimer / Math.max(0.1, bat.moveTotal);
        bat.x = bat.moveFrom.x + (bat.moveTo.x - bat.moveFrom.x) * frac;
        bat.z = bat.moveFrom.z + (bat.moveTo.z - bat.moveFrom.z) * frac;
        bat.y = getArtyTerrainHeight(bat.x, bat.z);
        if (bat.moveTimer <= 0) {
          bat.col = bat.targetCol;
          bat.row = bat.targetRow;
          bat.grid = worldToGrid(bat.x, bat.z).label;
          bat.exposure = 0;
          bat.revealTimer = 0;
          bat.lastFirePos = null;
          bat.moveFrom = null;
          bat.moveTo = null;
          this.emitEvent({ type: 'batteryMoved', batteryId: bat.id, team: bat.team, grid: bat.grid });
        }
      }

      const inp = inputs[bat.id];
      if (!inp) continue;
      if (inp.toggleDeploy) this.toggleBatteryDeploy(bat.id);
      if (typeof inp.ammoId === 'string' && ARTY_AMMO_TYPES[inp.ammoId]) bat.ammoId = inp.ammoId;
      if (typeof inp.powerLevel === 'number') bat.powerLevel = clamp(Math.round(inp.powerLevel), 1, 3);
      if (typeof inp.charge === 'number') bat.charge = clamp(Math.round(inp.charge), 1, 3);
      if (typeof inp.azimuthDeg === 'number') bat.azimuthDeg = wrapAzDeg(inp.azimuthDeg);
      if (typeof inp.elevationDeg === 'number') bat.elevationDeg = clamp(inp.elevationDeg, -4, 72);
      if (typeof inp.directMode === 'boolean') bat.directMode = inp.directMode;

      // Continuous WASD driving when stowed & not transitioning
      if (bat.stowed && bat.deployTimer <= 0 && bat.moveTimer <= 0) {
        let dx = Number(inp.driveX) || 0;
        let dz = Number(inp.driveZ) || 0;
        const mag = Math.hypot(dx, dz);
        if (mag > 0.01) {
          if (mag > 1) { dx /= mag; dz /= mag; }
          const vx = dx * ARTY_TOW_SPEED;
          const vz = dz * ARTY_TOW_SPEED;
          const minZ = bat.team === 'blue'
            ? (-ARTY_MAP_HALF + ARTY_MIN_BLUE_ROW * ARTY_CELL_SIZE + 120)
            : (-ARTY_MAP_HALF + 200);
          const maxZ = bat.team === 'blue'
            ? (ARTY_MAP_HALF - 200)
            : (-ARTY_MAP_HALF + (ARTY_MAX_RED_ROW + 1) * ARTY_CELL_SIZE - 120);
          bat.x = clamp(bat.x + vx * dt, -ARTY_MAP_HALF + 200, ARTY_MAP_HALF - 200);
          bat.z = clamp(bat.z + vz * dt, minZ, maxZ);

          // Separate softly from other alive batteries
          for (const other of this.batteries) {
            if (other.id === bat.id || !other.alive) continue;
            const sx = bat.x - other.x;
            const sz = bat.z - other.z;
            const sd = Math.hypot(sx, sz);
            if (sd > 0.1 && sd < 180) {
              const push = (180 - sd) * 0.5;
              bat.x = clamp(bat.x + (sx / sd) * push, -ARTY_MAP_HALF + 200, ARTY_MAP_HALF - 200);
              bat.z = clamp(bat.z + (sz / sd) * push, minZ, maxZ);
            }
          }

          bat.y = getArtyTerrainHeight(bat.x, bat.z);
          const g = worldToGrid(bat.x, bat.z);
          bat.col = g.col;
          bat.row = g.row;
          bat.targetCol = g.col;
          bat.targetRow = g.row;
          bat.grid = g.label;
          bat.driveYaw = Math.atan2(-vx, -vz);

          if (bat.lastFirePos && Math.hypot(bat.x - bat.lastFirePos.x, bat.z - bat.lastFirePos.z) >= 450) {
            bat.exposure = 0;
            bat.revealTimer = 0;
            bat.lastFirePos = null;
          }
        }
      } else {
        if (inp.moveCol || inp.moveRow) this.moveBattery(bat.id, inp.moveCol || 0, inp.moveRow || 0);
        if (inp.fire) this.fireBattery(bat.id, inp.powerLevel ?? bat.powerLevel, inp.directSpeed ?? null);
      }
    }

    this._stepUnits(dt);

    // Step shells with exact constant-wind Verlet integration
    const windAx = this.wind.vx * ARTY_WIND_DRIFT_COEFF;
    const windAz = this.wind.vz * ARTY_WIND_DRIFT_COEFF;
    for (let i = this.shells.length - 1; i >= 0; i--) {
      const sh = this.shells[i];
      const px = sh.x;
      const py = sh.y;
      const pz = sh.z;
      sh.x += sh.vx * dt + 0.5 * windAx * dt * dt;
      sh.vx += windAx * dt;
      sh.z += sh.vz * dt + 0.5 * windAz * dt * dt;
      sh.vz += windAz * dt;
      sh.y += sh.vy * dt - 0.5 * ARTY_GRAVITY * dt * dt;
      sh.vy -= ARTY_GRAVITY * dt;
      sh.age += dt;
      if (this.tick % 3 === 0) {
        sh.trail.push({ x: sh.x, y: sh.y, z: sh.z });
        if (sh.trail.length > 56) sh.trail.shift();
      }

      let hit = false;
      let isAirburst = false;
      let ix = sh.x;
      let iy = sh.y;
      let iz = sh.z;

      const groundY = getArtyTerrainHeight(sh.x, sh.z);

      // Mid-air timed fuse detonation for airburst (曳火散榴)
      if (sh.burstHeight > 0 && sh.vy <= 0 && sh.y <= groundY + sh.burstHeight && sh.age > 0.35) {
        hit = true;
        isAirburst = true;
        iy = groundY + sh.burstHeight;
      }

      // Direct hit check against armored enemy units when flying low/flat
      if (!hit && !isAirburst && sh.age > 0.25 && sh.ammoId === 'ap') {
        for (const u of this.units) {
          if (!u.alive || u.team === sh.team || u.kind === 'infantry') continue;
          const dist = Math.hypot(sh.x - u.x, sh.z - u.z);
          if (dist <= u.hitRadius && sh.y <= u.y + 38 && sh.y >= u.y - 6) {
            hit = true;
            iy = Math.max(u.y, sh.y);
            break;
          }
        }
      }

      if (!hit && sh.y <= groundY && sh.age > 0.2) {
        const prevGroundY = getArtyTerrainHeight(px, pz);
        const dPrev = py - prevGroundY;
        const dCur = sh.y - groundY;
        const frac = (dPrev - dCur) > 1e-5 ? clamp(dPrev / (dPrev - dCur), 0, 1) : 1;
        ix = px + (sh.x - px) * frac;
        iz = pz + (sh.z - pz) * frac;
        iy = getArtyTerrainHeight(ix, iz);
        hit = true;
      }

      if (hit) {
        this._detonateShell(sh, ix, iy, iz, isAirburst);
        this.shells.splice(i, 1);
      } else if (sh.age >= sh.maxAge || Math.abs(sh.x) > ARTY_MAP_HALF + 800 || Math.abs(sh.z) > ARTY_MAP_HALF + 800) {
        this.shells.splice(i, 1);
      }
    }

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

    if (this.tick % 10 === 0) this._updateFog();
    this._checkEnd();
  }

  getSnapshot() {
    const blueHqAlive = this.units.filter((u) => u.alive && u.team === 'blue' && u.kind === 'hq').length;
    const redHqAlive = this.units.filter((u) => u.alive && u.team === 'red' && u.kind === 'hq').length;
    return {
      elapsed: this.elapsed,
      remaining: Math.max(0, this.matchDuration - this.elapsed),
      ended: this.ended,
      winnerTeam: this.winnerTeam,
      endReason: this.endReason,
      wind: { ...this.wind },
      teamScore: { ...this.teamScore },
      hqAlive: { blue: blueHqAlive, red: redHqAlive },
      fogBlue: this.fogBlue,
      fogRed: this.fogRed,
      batteries: this.batteries.map((b) => ({
        ...b,
        lastImpact: b.lastImpact ? { ...b.lastImpact } : null,
      })),
      units: this.units.map((u) => ({
        ...u,
        orderTarget: u.orderTarget ? { ...u.orderTarget } : null,
      })),
      shells: this.shells.map((s) => ({ ...s, trail: [...s.trail] })),
      blasts: this.blasts.map((b) => ({ ...b })),
      spotSmokes: this.spotSmokes.map((s) => ({ ...s })),
      smokeClouds: this.smokeClouds.map((s) => ({ ...s })),
      revealPings: this.revealPings.map((p) => ({ ...p })),
      fireTracers: this.fireTracers.map((t) => ({ ...t })),
      supportRequests: this.supportRequests.map((r) => ({ ...r })),
      craters: this.craters.map((c) => ({ ...c })),
      reinforceQueue: this.reinforceQueue.map((r) => ({ ...r })),
      events: this.consumeEvents(),
    };
  }
}

/**
 * Symmetric AI controller for any of the 6 batteries (blue_1..3, red_1..3).
 * Advances toward the front when no visible enemy is within 4.7km, fires smoke/airburst/ap/he,
 * brackets with power 1 -> 3, and repositions when heavily exposed!
 */
export function computeArtyAiInput(batteryId, world, dt = ARTY_SIM_DT) {
  if (world.ended) return {};
  const bat = world.getBattery(batteryId);
  if (!bat || !bat.alive) return {};
  if (bat.moveTimer > 0 || bat.deployTimer > 0) return {};
  if (bat.stowed) return { toggleDeploy: true };

  // Dodge / relocate when revealed or heavily exposed
  if (bat.revealTimer > 0 || bat.exposure >= 95) {
    const dCol = bat.col < 5 ? 1 : -1;
    const targetRow = bat.team === 'blue' ? Math.min(9, bat.row + 1) : Math.max(0, bat.row - 1);
    return { moveCol: dCol, moveRow: targetRow !== bat.row ? (targetRow - bat.row) : 0 };
  }

  const enemyTeam = bat.team === 'blue' ? 'red' : 'blue';
  // Gather visible enemy targets (units + revealed enemy batteries)
  const candidates = [];
  for (const u of world.units) {
    if (!u.alive || u.team !== enemyTeam) continue;
    if (!isVisibleToTeam(world, bat.team, u.x, u.z)) continue;
    const dist = Math.hypot(u.x - bat.x, u.z - bat.z);
    candidates.push({ id: u.id, kind: u.kind, x: u.x, y: u.y, z: u.z, vx: u.vx || 0, vz: u.vz || 0, dist });
  }
  for (const eb of world.batteries) {
    if (!eb.alive || eb.team !== enemyTeam) continue;
    if (!isVisibleToTeam(world, bat.team, eb.x, eb.z)) continue;
    const dist = Math.hypot(eb.x - bat.x, eb.z - bat.z);
    candidates.push({ id: eb.id, kind: 'battery', x: eb.x, y: eb.y, z: eb.z, vx: 0, vz: 0, dist });
  }

  // If no visible enemy within 4.7km, advance toward enemy side so 5km guns stay in the battle!
  const inRange = candidates.filter((c) => c.dist <= ARTY_MAX_GUN_RANGE - 300);
  if (!inRange.length) {
    const stepRow = bat.team === 'blue' ? -1 : 1;
    if (isRowAllowedForTeam(bat.team, bat.row + stepRow)) {
      return { moveRow: stepRow };
    }
    // At frontline row cap, slowly probe laterally
    const altCol = (bat.col + (Math.floor(world.elapsed / 15) % 2 === 0 ? 1 : -1));
    if (altCol >= 0 && altCol < ARTY_GRID_COLS) {
      return { moveCol: Math.sign(altCol - bat.col) };
    }
    return {};
  }

  // Prefer nearest high-value threat
  let tgt = inRange.find((c) => c.id === bat.aiTargetId);
  if (!tgt) {
    inRange.sort((a, b) => {
      const w = (k) => (k === 'tank' ? 0 : k === 'battery' ? 1 : k === 'bunker' ? 2 : k === 'hq' ? 2.5 : 3);
      return (w(a.kind) - w(b.kind)) || (a.dist - b.dist);
    });
    tgt = inRange[0];
    bat.aiTargetId = tgt.id;
    bat.aiSpottedOnce = false;
  }

  // Choose shell type smartly
  let ammoId = 'he';
  if (tgt.kind === 'infantry' || tgt.kind === 'scout') ammoId = 'airburst';
  else if (tgt.kind === 'tank' || tgt.kind === 'bunker' || tgt.kind === 'hq') ammoId = 'ap';
  else if (tgt.kind === 'battery') ammoId = (bat.shots % 2 === 0) ? 'airburst' : 'he';

  // Periodically fire tactical smoke ahead of friendly advancing tanks!
  if (bat.id.endsWith('_2') && bat.shots % 6 === 3 && world.smokeClouds.length < 4) {
    const friendlyTanks = world.units.filter((u) => u.alive && u.team === bat.team && u.kind === 'tank');
    if (friendlyTanks.length > 0) {
      const ft = friendlyTanks[0];
      const smokeZ = clamp(ft.z + (bat.team === 'blue' ? -450 : 450), -ARTY_MAP_HALF + 300, ARTY_MAP_HALF - 300);
      const sd = Math.hypot(ft.x - bat.x, smokeZ - bat.z);
      if (sd > 600 && sd < ARTY_MAX_GUN_RANGE - 300) {
        ammoId = 'smoke';
        tgt = { id: 'smoke_screen', kind: 'smoke', x: ft.x, y: getArtyTerrainHeight(ft.x, smokeZ), z: smokeZ, vx: 0, vz: 0, dist: sd };
      }
    }
  }

  const baseAim = solveWindlessAimPoint(bat, tgt.x, tgt.z, ammoId);
  if (!baseAim.valid) return {};

  const gunPos = getBatteryMuzzlePos(bat);
  const speed = baseAim.speed || getAmmoSpeed(ammoId, baseAim.charge, tgt.dist);
  const leadX = tgt.x + (tgt.vx || 0) * baseAim.flightTime;
  const leadZ = tgt.z + (tgt.vz || 0) * baseAim.flightTime;
  const windShiftX = bat.aiSpottedOnce ? 0.5 * world.wind.vx * ARTY_WIND_DRIFT_COEFF * baseAim.flightTime * baseAim.flightTime : 0;
  const windShiftZ = bat.aiSpottedOnce ? 0.5 * world.wind.vz * ARTY_WIND_DRIFT_COEFF * baseAim.flightTime * baseAim.flightTime : 0;
  const aimPos = {
    x: leadX - windShiftX,
    y: getArtyTerrainHeight(leadX, leadZ) + (ammoId === 'airburst' ? 95 : (baseAim.directMode ? 6 : 0)),
    z: leadZ - windShiftZ,
  };
  const sol = solveBallisticAngle(gunPos, aimPos, speed, false);
  if (!sol.valid) return {};

  // Slight human-like deterministic jitter
  const seed = bat.shots * 2.17 + world.elapsed * 0.35 + (bat.team === 'blue' ? 0 : 3.1);
  const targetAz = wrapAzDeg(sol.azimuthDeg + Math.sin(seed) * (bat.aiSpottedOnce ? 0.6 : 1.3));
  const targetEl = clamp(sol.elevationDeg + Math.cos(seed * 1.3) * (bat.aiSpottedOnce ? 0.5 : 1.0), -4, 72);

  const azDiff = shortestAzDiffDeg(bat.azimuthDeg, targetAz);
  const elDiff = targetEl - bat.elevationDeg;
  const slewAz = clamp(azDiff, -24 * dt, 24 * dt);
  const slewEl = clamp(elDiff, -18 * dt, 18 * dt);

  bat.aiFireWait = Math.max(0, (bat.aiFireWait || 0) - dt);
  const ready = bat.reloadTimer <= 0 && bat.aiFireWait <= 0 && Math.abs(azDiff) < 1.6 && Math.abs(elDiff) < 1.6;
  let fire = false;
  let powerLevel = bat.aiSpottedOnce ? 3 : 1;
  if (ammoId === 'smoke') powerLevel = 2;

  if (ready) {
    fire = true;
    bat.aiSpottedOnce = !bat.aiSpottedOnce;
    bat.aiFireWait = 1.5 + detHash(bat.shots * 4.3 + bat.col) * 3.0;
  }

  return {
    ammoId,
    charge: baseAim.charge || 3,
    powerLevel,
    directMode: Boolean(baseAim.directMode),
    directSpeed: baseAim.directMode ? ARTY_DIRECT_SPEED : null,
    azimuthDeg: wrapAzDeg(bat.azimuthDeg + slewAz),
    elevationDeg: bat.elevationDeg + slewEl,
    fire,
  };
}

// Shared 2.0km x 2.0km Combined-Arms Battlefield for BATTLE STATION : ARTY
// Compatible with TANK terrain/building/LOS helpers without modifying games/tank/*.
// Right-handed Y-up (+X east, +Y up, -Z north). Blue starts South (+Z), Red starts North (-Z).
import { getBuildingStateLevel, isBuildingPassable } from '../tank/tankTerrain.js';

export const ARTY_MAP_HALF = 1000;
export const ARTY_BOUNDARY = 960;
export const ARTY_GRID_COLS = 10; // A..J
export const ARTY_GRID_ROWS = 10; // 1..10
export const ARTY_CELL_SIZE = 200; // 200m per grid cell
export const ARTY_CLICKS_PER_GRID = 4;
export const ARTY_NOTCH_METERS = ARTY_CELL_SIZE / ARTY_CLICKS_PER_GRID; // 50m per click
export const ARTY_COL_LABELS = Object.freeze(['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J']);

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

function smoothstep(edge0, edge1, x) {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

/**
 * 2.0km x 2.0km rolling European theater heightfield:
 * - Southern Blue ridge (z ≈ +560..+960, y ≈ 15..26m)
 * - Northern Red ridge (z ≈ -960..-560, y ≈ 15..26m)
 * - Central rolling valley (z ≈ -420..+420, y ≈ 3..11m) with west hill (A), town plateau (B), east hamlet (C)
 */
export function artyGroundHeight(x, z) {
  const southRidge = smoothstep(500, 920, z) * 16.5;
  const northRidge = smoothstep(-500, -920, z) * 16.0;
  const westHill = Math.exp(-(((x + 420) * (x + 420) + z * z) / (230 * 230))) * 9.5;
  const centerPlateau = Math.exp(-(((x * x + z * z) / (200 * 200)))) * 4.8;
  const eastHill = Math.exp(-(((x - 420) * (x - 420) + z * z) / (230 * 230))) * 8.0;
  const outerRim = smoothstep(820, 1080, Math.hypot(x, z)) * 12.0;
  const ripples =
    Math.sin(x * 0.0085 + 0.3) * Math.cos(z * 0.0078) * 2.2 +
    Math.cos(x * 0.0052 - z * 0.0061) * 1.6;
  const baseValley = 5.2 + Math.cos(z * 0.004) * 1.4;
  return Math.max(0.5, baseValley + southRidge + northRidge + westHill + centerPlateau + eastHill + outerRim + ripples);
}

export function getArtyTerrainHeight(x, z) {
  return artyGroundHeight(x, z);
}

export const ARTY_CAP_ZONES = Object.freeze([
  Object.freeze({ id: 'A', name: '西の農村（A）', x: -420, z: 0, radius: 52 }),
  Object.freeze({ id: 'B', name: '中央の街（B）', x: 0, z: 0, radius: 56 }),
  Object.freeze({ id: 'C', name: '東の集落（C）', x: 420, z: 0, radius: 52 }),
]);

export const ARTY_REPAIR_BASES = Object.freeze([
  Object.freeze({ id: 'blue_base', team: 'blue', name: '青軍 基地', x: 0, z: 860, radius: 60 }),
  Object.freeze({ id: 'red_base', team: 'red', name: '赤軍 基地', x: 0, z: -860, radius: 60 }),
]);

// 36 destructible structures compatible with games/tank/tankTerrain.js
export const ARTY_BUILDINGS = Object.freeze([
  // Central town around B (0, 0)
  { id: 'b_church', kind: 'church', x: 26, z: -38, w: 12, d: 12, h: 20.5, color: 0x9b5342, roofColor: 0x464c52 },
  { id: 'b_h1', kind: 'house', x: -56, z: -46, w: 20, d: 14, h: 8.5, color: 0x934c3d, roofColor: 0x8c3b29 },
  { id: 'b_h2', kind: 'house', x: 64, z: -52, w: 18, d: 15, h: 9.0, color: 0xb5a387, roofColor: 0x753224 },
  { id: 'b_h3', kind: 'house', x: -62, z: 44, w: 20, d: 14, h: 7.8, color: 0x8b4638, roofColor: 0x464c52 },
  { id: 'b_h4', kind: 'house', x: 62, z: 48, w: 18, d: 16, h: 9.2, color: 0xa69478, roofColor: 0x8c3b29 },
  { id: 'b_h5', kind: 'house', x: -108, z: -18, w: 16, d: 22, h: 7.6, color: 0x9c5545, roofColor: 0x753224 },
  { id: 'b_h6', kind: 'house', x: 108, z: 16, w: 16, d: 22, h: 7.6, color: 0x8a7f70, roofColor: 0x464c52 },
  { id: 'b_h7', kind: 'house', x: -24, z: -98, w: 20, d: 14, h: 8.2, color: 0x964f3f, roofColor: 0x753224 },
  { id: 'b_h8', kind: 'house', x: 32, z: 102, w: 20, d: 14, h: 8.0, color: 0xb2a084, roofColor: 0x8c3b29 },
  { id: 'b_h9', kind: 'house', x: -96, z: 86, w: 18, d: 14, h: 7.8, color: 0x934c3d, roofColor: 0x8c3b29 },
  { id: 'b_h10', kind: 'house', x: 96, z: -88, w: 18, d: 14, h: 8.0, color: 0xa8967a, roofColor: 0x464c52 },
  { id: 'b_r1', kind: 'ruin', x: -22, z: -56, w: 16, d: 12, h: 5.8, color: 0x8c5345 },
  { id: 'b_r2', kind: 'ruin', x: 24, z: 62, w: 18, d: 12, h: 6.2, color: 0x8a7f70 },
  { id: 'b_r3', kind: 'ruin', x: -116, z: -78, w: 16, d: 12, h: 6.0, color: 0x84796a },
  { id: 'b_r4', kind: 'ruin', x: 118, z: 76, w: 16, d: 12, h: 5.8, color: 0x8c5345 },
  { id: 'b_w1', kind: 'wall', x: -26, z: -18, w: 14, d: 3.4, h: 2.3, color: 0x6f685c },
  { id: 'b_w2', kind: 'wall', x: 26, z: 18, w: 14, d: 3.4, h: 2.3, color: 0x6f685c },
  { id: 'b_w3', kind: 'wall', x: -42, z: 12, w: 3.6, d: 14, h: 2.2, color: 0x736a5c },
  { id: 'b_w4', kind: 'wall', x: 42, z: -12, w: 3.6, d: 14, h: 2.2, color: 0x736a5c },
  { id: 'b_bc1', kind: 'barricade', x: -8, z: -34, w: 14, d: 4.0, h: 2.2, color: 0x9c8b6d },
  { id: 'b_bc2', kind: 'barricade', x: 8, z: 34, w: 14, d: 4.0, h: 2.2, color: 0x9c8b6d },

  // West village around A (-420, 0)
  { id: 'a_h1', kind: 'house', x: -468, z: -56, w: 18, d: 14, h: 7.8, color: 0x934c3d, roofColor: 0x753224 },
  { id: 'a_h2', kind: 'house', x: -372, z: -62, w: 18, d: 14, h: 8.2, color: 0xb09e83, roofColor: 0x8c3b29 },
  { id: 'a_h3', kind: 'house', x: -472, z: 58, w: 18, d: 14, h: 7.6, color: 0x8e4839, roofColor: 0x464c52 },
  { id: 'a_h4', kind: 'house', x: -368, z: 56, w: 18, d: 14, h: 8.0, color: 0x964f3f, roofColor: 0x8c3b29 },
  { id: 'a_r1', kind: 'ruin', x: -420, z: -76, w: 16, d: 12, h: 5.5, color: 0x8a7f70 },
  { id: 'a_r2', kind: 'ruin', x: -420, z: 76, w: 16, d: 12, h: 5.5, color: 0x8c5345 },
  { id: 'a_w1', kind: 'wall', x: -396, z: -18, w: 14, d: 3.4, h: 2.2, color: 0x6f685c },
  { id: 'a_w2', kind: 'wall', x: -444, z: 18, w: 14, d: 3.4, h: 2.2, color: 0x6f685c },

  // East hamlet around C (+420, 0)
  { id: 'c_h1', kind: 'house', x: 372, z: -58, w: 18, d: 14, h: 8.0, color: 0xb2a084, roofColor: 0x8c3b29 },
  { id: 'c_h2', kind: 'house', x: 468, z: -54, w: 18, d: 14, h: 7.8, color: 0x934c3d, roofColor: 0x464c52 },
  { id: 'c_h3', kind: 'house', x: 368, z: 58, w: 18, d: 14, h: 7.6, color: 0x8b4638, roofColor: 0x753224 },
  { id: 'c_h4', kind: 'house', x: 472, z: 56, w: 18, d: 14, h: 8.2, color: 0xa69478, roofColor: 0x8c3b29 },
  { id: 'c_r1', kind: 'ruin', x: 420, z: -76, w: 16, d: 12, h: 5.6, color: 0x8c5345 },
  { id: 'c_r2', kind: 'ruin', x: 420, z: 76, w: 16, d: 12, h: 5.6, color: 0x8a7f70 },
  { id: 'c_w1', kind: 'wall', x: 396, z: 18, w: 14, d: 3.4, h: 2.2, color: 0x6f685c },
  { id: 'c_w2', kind: 'wall', x: 444, z: -18, w: 14, d: 3.4, h: 2.2, color: 0x6f685c },

  // Forward ridge observation outposts (spotter infantry cover!)
  { id: 'op_n1', kind: 'ruin', x: -240, z: -310, w: 16, d: 12, h: 4.8, color: 0x7f776a },
  { id: 'op_n2', kind: 'wall', x: 0, z: -310, w: 18, d: 3.8, h: 2.4, color: 0x736c60 },
  { id: 'op_n3', kind: 'ruin', x: 240, z: -310, w: 16, d: 12, h: 4.8, color: 0x7f776a },
  { id: 'op_s1', kind: 'ruin', x: -240, z: 310, w: 16, d: 12, h: 4.8, color: 0x7f776a },
  { id: 'op_s2', kind: 'wall', x: 0, z: 310, w: 18, d: 3.8, h: 2.4, color: 0x736c60 },
  { id: 'op_s3', kind: 'ruin', x: 240, z: 310, w: 16, d: 12, h: 4.8, color: 0x7f776a },
]);

function seededRand(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function buildArtyTrees() {
  const rng = seededRand(19440815);
  const out = [];
  const tryPush = (x, z, s = 1.0, kind = 'pine') => {
    if (Math.abs(x) > 940 || Math.abs(z) > 940) return;
    if (ARTY_CAP_ZONES.some((c) => Math.hypot(x - c.x, z - c.z) < c.radius + 14)) return;
    if (ARTY_REPAIR_BASES.some((b) => Math.hypot(x - b.x, z - b.z) < b.radius + 35)) return;
    // Keep main roads and artillery starting sites clear
    if (Math.abs(x) < 16 || Math.abs(z) < 16) return;
    if (Math.abs(Math.abs(x) - 260) < 42 && Math.abs(Math.abs(z) - 760) < 42) return;
    if (ARTY_BUILDINGS.some((b) => Math.abs(x - b.x) < b.w * 0.5 + 11 && Math.abs(z - b.z) < b.d * 0.5 + 11)) return;
    out.push({
      x: Math.round(x * 10) / 10,
      z: Math.round(z * 10) / 10,
      s: Number(s.toFixed(2)),
      kind,
    });
  };

  // Scattered copses between lanes
  const groves = [
    [-640, -180, 12], [640, -180, 12],
    [-640, 200, 12], [640, 200, 12],
    [-220, -190, 9], [220, -190, 9],
    [-220, 190, 9], [220, 190, 9],
    [-580, -480, 10], [580, -480, 10],
    [-580, 480, 10], [580, 480, 10],
  ];
  for (const [gx, gz, count] of groves) {
    for (let i = 0; i < count && out.length < 84; i++) {
      const a = rng() * Math.PI * 2;
      const r = 18 + rng() * 95;
      tryPush(gx + Math.cos(a) * r, gz + Math.sin(a) * r, 0.9 + rng() * 0.75, rng() < 0.42 ? 'deciduous' : 'pine');
    }
  }
  return Object.freeze(out);
}

export const ARTY_TREES = buildArtyTrees();

export const ARTY_MAP = Object.freeze({
  id: 'arty_combined',
  name: '2km 諸兵科連合戦線',
  theme: 'eastern',
  capZones: ARTY_CAP_ZONES,
  repairBases: ARTY_REPAIR_BASES,
  bridges: Object.freeze([]),
  buildings: ARTY_BUILDINGS,
  trees: ARTY_TREES,
  river: null,
  groundHeight: artyGroundHeight,
});

/**
 * Finds the closest non-passable building/wall within `maxDist` of (x, z) and
 * returns a sheltered anchor point directly on its opposite side from `(threatX, threatZ)`.
 */
export function findCoverBehindObstacle(x, z, threatX, threatZ, buildingStates = null, maxDist = 115) {
  let best = null;
  let bestDist = Infinity;

  for (const b of ARTY_BUILDINGS) {
    const st = getBuildingStateLevel(buildingStates, b.id);
    if (isBuildingPassable(b, st)) continue;
    const dToBldg = Math.hypot(b.x - x, b.z - z);
    if (dToBldg > maxDist) continue;

    // Direction away from threat through building center
    let ax = b.x - threatX;
    let az = b.z - threatZ;
    const alen = Math.hypot(ax, az);
    if (alen < 1e-3) {
      ax = 0;
      az = 1;
    } else {
      ax /= alen;
      az /= alen;
    }

    // Project box half-extents along escape vector + 4.5m clearance
    const projHalf = Math.abs(ax) * (b.w * 0.5) + Math.abs(az) * (b.d * 0.5);
    const cx = clamp(b.x + ax * (projHalf + 4.5), -ARTY_BOUNDARY + 15, ARTY_BOUNDARY - 15);
    const cz = clamp(b.z + az * (projHalf + 4.5), -ARTY_BOUNDARY + 15, ARTY_BOUNDARY - 15);
    const distToCover = Math.hypot(cx - x, cz - z);
    if (distToCover < bestDist) {
      bestDist = distToCover;
      best = { x: cx, z: cz, buildingId: b.id, dist: distToCover };
    }
  }
  return best;
}

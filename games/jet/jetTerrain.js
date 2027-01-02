// 36km x 36km Alpine Mountain & Coastal Bay terrain heightfield + terrain-masking LOS
// for BATTLE STATION : JET. Pure ES module with zero DOM/Three.js dependencies.

export const JET_MAP_HALF = 18000; // 36km square (-18000..+18000)
export const JET_CEILING = 12000;
export const JET_SEA_LEVEL = 0;

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

function smoothstep(edge0, edge1, x) {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

/**
 * Deterministic alpine & coastal heightfield (meters):
 * - Wide central valley corridor running North-South (allows sweeping BVR merges)
 * - Dramatic flanking mountain ridges up to ~1,600m east/west and north-central peaks (radar masking!)
 * - Coastal ocean bay in the south-west quadrant (y = 0)
 */
export function getJetTerrainHeight(x, z) {
  // Coastal bay carving out south-west corner (x < -4000, z > 2000)
  const bayDist = Math.hypot((x + 12500) / 9500, (z - 11500) / 10500);
  const landMask = smoothstep(0.55, 1.15, bayDist);

  // Flanking alpine ridges (east & west) + central mountain notch ridge
  const westRidge = smoothstep(2600, 14500, -x) * (680 + 540 * Math.abs(Math.sin(z * 0.00024 + 0.6)));
  const eastRidge = smoothstep(2800, 15000, x) * (760 + 620 * Math.abs(Math.cos(z * 0.00021 - 0.3)));
  const centerPeak = Math.exp(-(((x - 1800) ** 2) / (3200 ** 2) + ((z + 1600) ** 2) / (3000 ** 2))) * 1450;
  const northPeak = Math.exp(-(((x + 4200) ** 2) / (4000 ** 2) + ((z + 7200) ** 2) / (3400 ** 2))) * 1380;

  // Multi-octave rocky ridges
  const detail =
    Math.sin(x * 0.00045 + z * 0.00032) * 140 +
    Math.cos(x * 0.00088 - z * 0.00072) * 75 +
    Math.sin(x * 0.0017 + z * 0.0019) * 32;

  const baseValley = 135 + Math.cos(z * 0.00018) * 65;
  const raw = baseValley + westRidge + eastRidge + centerPeak + northPeak + detail;
  return Math.max(JET_SEA_LEVEL, raw * landMask);
}

/**
 * Returns false if terrain blocks the radar/IR line of sight between two 3D points.
 */
export function hasJetLineOfSight(x1, y1, z1, x2, y2, z2) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const dz = z2 - z1;
  const dist = Math.hypot(dx, dy, dz);
  if (dist < 40) return true;
  const steps = Math.max(8, Math.min(40, Math.ceil(dist / 350)));
  for (let i = 1; i < steps; i++) {
    const t = i / steps;
    const sx = x1 + dx * t;
    const sy = y1 + dy * t;
    const sz = z1 + dz * t;
    if (getJetTerrainHeight(sx, sz) + 15 > sy) {
      return false;
    }
  }
  return true;
}

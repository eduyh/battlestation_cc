// Pure deterministic field layout, cover collision, and raycast helpers
// for BATTLE STATION : SAVG (54m x 74m Outdoor Plywood CQB Airsoft Field).
// Right-handed Y-up (+X east, +Y up, -Z north). Zero DOM/Three.js dependencies.

export const SAVG_HALF_X = 27; // 54m wide (-27..+27)
export const SAVG_HALF_Z = 37; // 74m long (-37..+37)
export const SAVG_SAFETY_X = 30.5; // East safety zone walk-off line
export const SAVG_EXIT_GATE_HALF_Z = 8; // Safety gate opening z in [-8, +8]

export const SAVG_FLAGS = Object.freeze({
  red: Object.freeze({ x: 0, z: 31 }),
  yellow: Object.freeze({ x: 0, z: -31 }),
});

export const SAVG_SPAWNS = Object.freeze({
  red: Object.freeze([
    Object.freeze({ x: -10, z: 33.5 }),
    Object.freeze({ x: -6, z: 33.5 }),
    Object.freeze({ x: -2, z: 33.5 }),
    Object.freeze({ x: 2, z: 33.5 }),
    Object.freeze({ x: 6, z: 33.5 }),
    Object.freeze({ x: 10, z: 33.5 }),
  ]),
  yellow: Object.freeze([
    Object.freeze({ x: -10, z: -33.5 }),
    Object.freeze({ x: -6, z: -33.5 }),
    Object.freeze({ x: -2, z: -33.5 }),
    Object.freeze({ x: 2, z: -33.5 }),
    Object.freeze({ x: 6, z: -33.5 }),
    Object.freeze({ x: 10, z: -33.5 }),
  ]),
});

// Window geometry for 'plywood_window' barricades (shooting window open between 1.05m and 1.88m)
export const SAVG_WINDOW_SILL = 1.05;
export const SAVG_WINDOW_LINTEL = 1.88;

const THICK = 0.24;

// Helper to build symmetric outdoor plywood CQB field cover list
function buildCovers() {
  const list = [];
  let seq = 1;
  const add = (kind, x, z, w, d, h, surface = 'wood') => {
    list.push({
      id: `c_${seq++}`,
      kind,
      x: Number(x.toFixed(2)),
      z: Number(z.toFixed(2)),
      w: Number(w.toFixed(2)),
      d: Number(d.toFixed(2)),
      h: Number(h.toFixed(2)),
      surface,
    });
  };

  // === Central Plywood Killhouse (centered at 0, 0 with doorways & window walls) ===
  // North & South window walls (leaving 2.6m side openings to corridors)
  add('plywood_window', 0, -5.2, 6.2, THICK, 2.28, 'wood');
  add('plywood_window', 0, 5.2, 6.2, THICK, 2.28, 'wood');
  // West & East doorway wing walls (leaving 2.4m central doorway z in [-1.2, +1.2])
  add('plywood', -5.6, -3.2, THICK, 4.0, 2.18, 'wood');
  add('plywood', -5.6, 3.2, THICK, 4.0, 2.18, 'wood');
  add('plywood', 5.6, -3.2, THICK, 4.0, 2.18, 'wood');
  add('plywood', 5.6, 3.2, THICK, 4.0, 2.18, 'wood');
  // Interior waist-high pallet & drum cover inside killhouse
  add('pallet', 0, 0, 2.2, 1.05, 1.12, 'wood');
  add('drum', -3.0, -2.5, 0.72, 0.72, 1.06, 'metal');
  add('drum', 3.0, 2.5, 0.72, 0.72, 1.06, 'metal');
  add('tire', 3.0, -2.4, 1.1, 1.1, 1.05, 'rubber');
  add('tire', -3.0, 2.4, 1.1, 1.1, 1.05, 'rubber');

  // === Symmetric North / South Field Quarters (mirror sign s = +1 Red/South, -1 Yellow/North) ===
  for (const s of [1, -1]) {
    // Flag-guard L-bunkers (z = ±23..±26)
    add('plywood', 0, s * 24.5, 4.4, THICK, 2.15, 'wood');
    add('plywood_low', -4.2, s * 26.2, 2.6, THICK, 1.08, 'wood');
    add('plywood_low', 4.2, s * 26.2, 2.6, THICK, 1.08, 'wood');
    add('drum', -2.6, s * 24.5, 0.72, 0.72, 1.06, 'metal');
    add('drum', 2.6, s * 24.5, 0.72, 0.72, 1.06, 'metal');

    // Mid-approach staggered plywood baffles (z = ±17..±19)
    add('plywood', -8.8, s * 18.2, 4.6, THICK, 2.15, 'wood');
    add('plywood', 8.8, s * 18.2, 4.6, THICK, 2.15, 'wood');
    add('plywood_window', 0, s * 15.8, 3.8, THICK, 2.28, 'wood');
    add('tire', -3.2, s * 18.5, 1.1, 1.1, 1.05, 'rubber');
    add('tire', 3.2, s * 18.5, 1.1, 1.1, 1.05, 'rubber');

    // Forward CQB cross-walls & peek barriers (z = ±10.5..±12)
    add('plywood_low', -7.2, s * 11.4, 3.2, THICK, 1.08, 'wood');
    add('plywood_low', 7.2, s * 11.4, 3.2, THICK, 1.08, 'wood');
    add('plywood', -11.5, s * 10.6, THICK, 3.8, 2.15, 'wood');
    add('plywood', 11.5, s * 10.6, THICK, 3.8, 2.15, 'wood');
    add('pallet', -1.8, s * 10.8, 2.0, 0.9, 1.10, 'wood');
    add('pallet', 1.8, s * 10.8, 2.0, 0.9, 1.10, 'wood');

    // West & East Flanking Corridors (x = ±16..±23)
    add('plywood', -18.5, s * 14.5, 4.2, THICK, 2.15, 'wood');
    add('plywood', 18.5, s * 14.5, 4.2, THICK, 2.15, 'wood');
    add('plywood_low', -21.5, s * 22.0, 3.6, THICK, 1.08, 'wood');
    add('plywood_low', 21.5, s * 22.0, 3.6, THICK, 1.08, 'wood');
    add('drum', -15.4, s * 22.2, 0.72, 0.72, 1.06, 'metal');
    add('drum', -14.6, s * 22.2, 0.72, 0.72, 1.06, 'metal');
    add('drum', 15.4, s * 22.2, 0.72, 0.72, 1.06, 'metal');
    add('drum', 14.6, s * 22.2, 0.72, 0.72, 1.06, 'metal');
    add('tire', -22.2, s * 8.2, 1.1, 1.1, 1.05, 'rubber');
    add('tire', 22.2, s * 8.2, 1.1, 1.1, 1.05, 'rubber');
    add('plywood', -17.0, s * 6.8, THICK, 4.2, 2.15, 'wood');
    add('plywood', 17.0, s * 6.8, THICK, 4.2, 2.15, 'wood');
    add('plywood_low', -11.2, s * 25.0, THICK, 3.6, 1.08, 'wood');
    add('plywood_low', 11.2, s * 25.0, THICK, 3.6, 1.08, 'wood');
  }

  // Center West/East flank low cover at z = 0
  add('plywood_low', -13.0, 0, 3.6, THICK, 1.08, 'wood');
  add('plywood_low', 13.0, 0, 3.6, THICK, 1.08, 'wood');
  add('drum', -20.5, 0, 0.72, 0.72, 1.06, 'metal');
  add('drum', 20.5, 0, 0.72, 0.72, 1.06, 'metal');
  add('pallet', -18.0, 0, 2.1, 1.0, 1.12, 'wood');
  add('pallet', 18.0, 0, 2.1, 1.0, 1.12, 'wood');

  return Object.freeze(list.map((c) => Object.freeze(c)));
}

export const SAVG_COVERS = buildCovers();

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

function getCoverSolidBoxes(c) {
  const hw = c.w * 0.5;
  const hd = c.d * 0.5;
  if (c.kind === 'plywood_window') {
    return [
      { minX: c.x - hw, maxX: c.x + hw, minY: 0, maxY: SAVG_WINDOW_SILL, minZ: c.z - hd, maxZ: c.z + hd },
      { minX: c.x - hw, maxX: c.x + hw, minY: SAVG_WINDOW_LINTEL, maxY: c.h, minZ: c.z - hd, maxZ: c.z + hd },
    ];
  }
  return [
    { minX: c.x - hw, maxX: c.x + hw, minY: 0, maxY: c.h, minZ: c.z - hd, maxZ: c.z + hd },
  ];
}

/**
 * Slides a circular entity (player) cleanly out of cover AABBs and clamps inside the netted field.
 * Eliminated players exiting to the east safety zone may pass through the exit gate (z in [-8, +8]).
 */
export function resolveSavgMovement(x, z, radius = 0.38, allowSafetyExit = false) {
  let nx = x;
  let nz = z;

  const minX = -SAVG_HALF_X + radius + 0.15;
  const maxZ = SAVG_HALF_Z - radius - 0.15;
  const inGateZ = allowSafetyExit && Math.abs(nz) <= SAVG_EXIT_GATE_HALF_Z - 0.4;
  const maxX = inGateZ || (allowSafetyExit && nx > SAVG_HALF_X - 0.2)
    ? SAVG_SAFETY_X + 1.5
    : (SAVG_HALF_X - radius - 0.15);

  nx = clamp(nx, minX, maxX);
  nz = clamp(nz, -maxZ, maxZ);

  // Two relaxation passes keep corners crisp without jitter
  for (let pass = 0; pass < 2; pass++) {
    for (const c of SAVG_COVERS) {
      const hw = c.w * 0.5;
      const hd = c.d * 0.5;
      const cx = clamp(nx, c.x - hw, c.x + hw);
      const cz = clamp(nz, c.z - hd, c.z + hd);
      const dx = nx - cx;
      const dz = nz - cz;
      const dSq = dx * dx + dz * dz;
      if (dSq >= radius * radius) continue;

      if (dSq > 1e-8) {
        const d = Math.sqrt(dSq);
        const push = radius - d;
        nx += (dx / d) * push;
        nz += (dz / d) * push;
      } else {
        // Center landed inside box: push out along shallowest axis
        const penX = (hw + radius) - Math.abs(nx - c.x);
        const penZ = (hd + radius) - Math.abs(nz - c.z);
        if (penX < penZ) nx += (nx >= c.x ? 1 : -1) * penX;
        else nz += (nz >= c.z ? 1 : -1) * penZ;
      }
    }
  }

  nx = clamp(nx, minX, maxX);
  nz = clamp(nz, -maxZ, maxZ);
  return { x: nx, z: nz };
}

function intersectRayAabb(ox, oy, oz, dx, dy, dz, box, maxDist) {
  let tMin = 0;
  let tMax = maxDist;

  if (Math.abs(dx) < 1e-8) {
    if (ox < box.minX || ox > box.maxX) return null;
  } else {
    let t1 = (box.minX - ox) / dx;
    let t2 = (box.maxX - ox) / dx;
    if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; }
    tMin = Math.max(tMin, t1);
    tMax = Math.min(tMax, t2);
    if (tMin > tMax) return null;
  }

  if (Math.abs(dy) < 1e-8) {
    if (oy < box.minY || oy > box.maxY) return null;
  } else {
    let t1 = (box.minY - oy) / dy;
    let t2 = (box.maxY - oy) / dy;
    if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; }
    tMin = Math.max(tMin, t1);
    tMax = Math.min(tMax, t2);
    if (tMin > tMax) return null;
  }

  if (Math.abs(dz) < 1e-8) {
    if (oz < box.minZ || oz > box.maxZ) return null;
  } else {
    let t1 = (box.minZ - oz) / dz;
    let t2 = (box.maxZ - oz) / dz;
    if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; }
    tMin = Math.max(tMin, t1);
    tMax = Math.min(tMax, t2);
    if (tMin > tMax) return null;
  }

  if (tMin < 0 || tMin > maxDist) return null;
  return tMin;
}

/**
 * Exact ray-vs-cover intersection (handles window cutouts on 'plywood_window').
 * Direction (dx, dy, dz) should be normalized.
 */
export function raycastSavgCovers(ox, oy, oz, dx, dy, dz, maxDist = 80) {
  let bestT = Infinity;
  let bestCover = null;
  for (const c of SAVG_COVERS) {
    const boxes = getCoverSolidBoxes(c);
    for (const box of boxes) {
      const t = intersectRayAabb(ox, oy, oz, dx, dy, dz, box, Math.min(maxDist, bestT));
      if (t !== null && t < bestT) {
        bestT = t;
        bestCover = c;
      }
    }
  }
  if (!bestCover) return null;
  return {
    dist: bestT,
    x: ox + dx * bestT,
    y: oy + dy * bestT,
    z: oz + dz * bestT,
    cover: bestCover,
    surface: bestCover.surface || 'wood',
  };
}

export function hasSavgLineOfSight(x1, y1, z1, x2, y2, z2) {
  const vx = x2 - x1;
  const vy = y2 - y1;
  const vz = z2 - z1;
  const dist = Math.hypot(vx, vy, vz);
  if (dist < 1e-4) return true;
  const hit = raycastSavgCovers(x1, y1, z1, vx / dist, vy / dist, vz / dist, dist - 0.05);
  return hit === null;
}

/**
 * Detects nearby waist-high cover directly in front of a crouching player for smooth auto-peek.
 */
export function getNearbyLowCover(x, z, yaw) {
  const fx = -Math.sin(yaw);
  const fz = -Math.cos(yaw);
  let best = null;
  let bestScore = Infinity;
  for (const c of SAVG_COVERS) {
    const isPeekable = c.h >= 0.9 && c.h <= 1.25;
    const isWindow = c.kind === 'plywood_window';
    if (!isPeekable && !isWindow) continue;
    const hw = c.w * 0.5;
    const hd = c.d * 0.5;
    const cx = clamp(x, c.x - hw, c.x + hw);
    const cz = clamp(z, c.z - hd, c.z + hd);
    const dx = cx - x;
    const dz = cz - z;
    const d = Math.hypot(dx, dz);
    if (d > 1.25) continue;
    const dot = d > 0.05 ? (dx * fx + dz * fz) / d : 1;
    if (dot < 0.35) continue;
    const score = d - dot * 0.2;
    if (score < bestScore) {
      bestScore = score;
      best = c;
    }
  }
  return best;
}

/**
 * Returns true if (x, z) overlaps a solid cover box (with optional player radius inflation).
 */
export function isPointBlockedByCover(x, z, inflate = 0.45) {
  for (const c of SAVG_COVERS) {
    if (
      x >= c.x - c.w * 0.5 - inflate &&
      x <= c.x + c.w * 0.5 + inflate &&
      z >= c.z - c.d * 0.5 - inflate &&
      z <= c.z + c.d * 0.5 + inflate
    ) {
      return true;
    }
  }
  return false;
}

// Shared terrain height and island definitions (pure functions, safe for Node & browser)
// Coordinate system: Three.js right-handed (+Y up, -Z north/forward, +X east/right), units in meters.

export const MAP_VERSION = 2;
export const WORLD_RADIUS = 7000;
export const ZONE_BOUNDARY_RADIUS = 6800;
export const SEA_LEVEL = 0;

export function normalizeStartMode(mode, fallback = 'air') {
  if (mode === 'runway' || mode === 'runway_grid' || mode === 'air') return mode;
  return fallback;
}

export function isRunwayStartMode(mode) {
  return mode === 'runway' || mode === 'runway_grid';
}

export const ISLANDS = [
  {
    id: 'volcano_center',
    name: 'Mt. Kurogane',
    x: 0,
    z: 0,
    radius: 1350,
    height: 460,
    crater: true,
    craterRadius: 310,
    craterDepth: 125,
    peakOffset: { x: 0, z: 0 },
    roughness: 0.22,
    seed: 11,
  },
  // 4 compact completely-flat runway islands evenly spaced at R=2800m (N, E, S, W)
  {
    id: 'airfield_north',
    name: 'North Airbase',
    x: 0,
    z: -2800,
    radius: 640,
    height: 14,
    shape: 'flat_airstrip',
    flatHalfW: 115,
    flatHalfL: 520,
    slopeW: 85,
    runway: { x: 0, z: -2800, width: 52, length: 900, heading: -Math.PI / 2, elevation: 14 },
    roughness: 0.0,
    seed: 23,
  },
  {
    id: 'airfield_east',
    name: 'East Airbase',
    x: 2800,
    z: 0,
    radius: 640,
    height: 14,
    shape: 'flat_airstrip',
    flatHalfW: 115,
    flatHalfL: 520,
    slopeW: 85,
    runway: { x: 2800, z: 0, width: 52, length: 900, heading: Math.PI, elevation: 14 },
    roughness: 0.0,
    seed: 29,
  },
  {
    id: 'airfield_south',
    name: 'South Airbase',
    x: 0,
    z: 2800,
    radius: 640,
    height: 14,
    shape: 'flat_airstrip',
    flatHalfW: 115,
    flatHalfL: 520,
    slopeW: 85,
    runway: { x: 0, z: 2800, width: 52, length: 900, heading: Math.PI / 2, elevation: 14 },
    roughness: 0.0,
    seed: 31,
  },
  {
    id: 'airfield_west',
    name: 'West Airbase',
    x: -2800,
    z: 0,
    radius: 640,
    height: 14,
    shape: 'flat_airstrip',
    flatHalfW: 115,
    flatHalfL: 520,
    slopeW: 85,
    runway: { x: -2800, z: 0, width: 52, length: 900, heading: 0, elevation: 14 },
    roughness: 0.0,
    seed: 37,
  },
  // 4 diagonal scenic islets
  {
    id: 'isle_ne',
    name: 'Crimson Spire',
    x: 1650,
    z: -1650,
    radius: 400,
    height: 245,
    roughness: 0.28,
    seed: 41,
  },
  {
    id: 'isle_se',
    name: 'Emerald Mesa',
    x: 1650,
    z: 1650,
    radius: 430,
    height: 155,
    flatTop: true,
    lighthouse: true,
    roughness: 0.16,
    seed: 53,
  },
  {
    id: 'isle_sw',
    name: 'Twin Crag',
    x: -1650,
    z: 1650,
    radius: 410,
    height: 275,
    peakOffset: { x: 75, z: -55 },
    roughness: 0.26,
    seed: 71,
  },
  {
    id: 'isle_nw',
    name: 'Horizon Cay',
    x: -1650,
    z: -1650,
    radius: 380,
    height: 175,
    roughness: 0.2,
    seed: 97,
  },
];

function smoothstep(edge0, edge1, x) {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

function pseudoNoise(x, z, seed) {
  // Deterministic trigonometric ridge noise for consistent terrain across server and client
  const s = seed * 1.371;
  const n1 = Math.sin(x * 0.0042 + s) * Math.cos(z * 0.0039 - s * 0.7);
  const n2 = Math.sin((x + z) * 0.0085 - s * 1.3) * 0.5;
  const n3 = Math.cos((x * 0.013 - z * 0.011) + s * 2.1) * 0.28;
  return (n1 + n2 + n3) / 1.78;
}

function islandContribution(x, z, island) {
  if (island.shape === 'flat_airstrip' && island.runway) {
    const rw = island.runway;
    const rdx = x - rw.x;
    const rdz = z - rw.z;
    const cosH = Math.cos(rw.heading);
    const sinH = Math.sin(rw.heading);
    const localX = rdx * cosH - rdz * sinH;
    const localZ = rdx * sinH + rdz * cosH;

    const flatHalfW = island.flatHalfW ?? 115;
    const flatHalfL = island.flatHalfL ?? 520;
    const cornerR = 45;
    const qx = Math.max(0, Math.abs(localX) - (flatHalfW - cornerR));
    const qz = Math.max(0, Math.abs(localZ) - (flatHalfL - cornerR));
    const distFromFlat = Math.max(0, Math.hypot(qx, qz) - cornerR);
    if (distFromFlat <= 0) return rw.elevation;

    const ang = Math.atan2(localZ, localX);
    const shoreRipple = Math.sin(ang * 5 + island.seed) * 6 + Math.cos(ang * 9 - island.seed) * 4;
    const effSlope = Math.max(45, (island.slopeW ?? 85) + shoreRipple);
    if (distFromFlat >= effSlope) return -10;

    const blend = 1 - smoothstep(0, 1, distFromFlat / effSlope);
    return rw.elevation * blend - 10 * (1 - blend);
  }

  const dx = x - island.x;
  const dz = z - island.z;
  const distSq = dx * dx + dz * dz;
  const r = island.radius;
  if (distSq > r * r * 1.25) return -12;

  const dist = Math.sqrt(distSq);
  const angle = Math.atan2(dz, dx);
  const coastWarp =
    1 +
    0.11 * Math.sin(angle * 3 + island.seed) +
    0.07 * Math.cos(angle * 5 - island.seed * 0.6);
  const effectiveR = r * coastWarp;
  if (dist >= effectiveR) return -12;

  const t = dist / effectiveR; // 0 center .. 1 shore
  let profile = Math.pow(1 - t * t, island.flatTop ? 1.15 : 1.55);

  if (island.peakOffset) {
    const pdx = x - (island.x + island.peakOffset.x);
    const pdz = z - (island.z + island.peakOffset.z);
    const pDist = Math.sqrt(pdx * pdx + pdz * pdz) / (effectiveR * 0.85);
    const peak = Math.max(0, 1 - pDist * pDist);
    profile = profile * 0.65 + peak * peak * 0.52;
  }

  let h = island.height * profile;

  const n = pseudoNoise(x, z, island.seed);
  h += island.height * island.roughness * n * smoothstep(0.05, 0.35, 1 - t) * (1 - smoothstep(0.85, 1.0, t));

  if (island.crater) {
    const cDist = Math.sqrt(
      (x - (island.x + (island.peakOffset?.x || 0))) ** 2 +
      (z - (island.z + (island.peakOffset?.z || 0))) ** 2
    );
    if (cDist < island.craterRadius) {
      const ct = cDist / island.craterRadius;
      const bowl = Math.cos(ct * Math.PI * 0.5) ** 2;
      h -= island.craterDepth * bowl;
    }
  }

  // Smooth runway plateau if defined
  if (island.runway) {
    const rw = island.runway;
    const rdx = x - rw.x;
    const rdz = z - rw.z;
    const cosH = Math.cos(rw.heading);
    const sinH = Math.sin(rw.heading);
    const localX = rdx * cosH - rdz * sinH;
    const localZ = rdx * sinH + rdz * cosH;
    const halfW = rw.width * 1.45;
    const halfL = rw.length * 0.56;
    const ex = Math.max(0, Math.abs(localX) - halfW);
    const ez = Math.max(0, Math.abs(localZ) - halfL);
    const edgeDist = Math.sqrt(ex * ex + ez * ez);
    if (edgeDist < 120) {
      const blend = 1 - smoothstep(0, 120, edgeDist);
      h = h * (1 - blend) + rw.elevation * blend;
    }
  }

  // Slight shoreline taper
  if (t > 0.88) {
    const shoreBlend = (t - 0.88) / 0.12;
    h = h * (1 - shoreBlend) - 6 * shoreBlend;
  }

  return h;
}

/**
 * Pure terrain elevation function in meters above sea level (0).
 * Returns 0 over open water.
 */
export function getTerrainHeight(x, z) {
  let maxH = SEA_LEVEL;
  for (let i = 0; i < ISLANDS.length; i++) {
    const h = islandContribution(x, z, ISLANDS[i]);
    if (h > maxH) maxH = h;
  }
  return maxH;
}

/**
 * Returns raw height including shallow submerged slopes (for mesh generation).
 */
export function getTerrainMeshHeight(x, z) {
  let maxH = -10;
  for (let i = 0; i < ISLANDS.length; i++) {
    const h = islandContribution(x, z, ISLANDS[i]);
    if (h > maxH) maxH = h;
  }
  return maxH;
}

/**
 * Check whether (x, z) is on a paved runway deck.
 * Returns { island, runway, elevation } or null.
 * Runway top surface elevation matches createRunwayMesh() in terrain.js (elevation + 0.6).
 */
export function getRunwaySurfaceAt(x, z) {
  for (let i = 0; i < ISLANDS.length; i++) {
    const island = ISLANDS[i];
    const rw = island.runway;
    if (!rw) continue;

    const rdx = x - rw.x;
    const rdz = z - rw.z;
    const cosH = Math.cos(rw.heading);
    const sinH = Math.sin(rw.heading);
    const localX = rdx * cosH - rdz * sinH;
    const localZ = rdx * sinH + rdz * cosH;

    if (Math.abs(localX) <= rw.width * 0.5 + 6 && Math.abs(localZ) <= rw.length * 0.5 + 10) {
      return {
        island,
        runway: rw,
        elevation: rw.elevation + 0.6,
      };
    }
  }
  return null;
}

/**
 * Combined ground elevation including paved runways.
 */
export function getGroundHeight(x, z) {
  const rw = getRunwaySurfaceAt(x, z);
  if (rw) return rw.elevation;
  return getTerrainHeight(x, z);
}

/**
 * Return all islands that have a paved runway.
 */
export function getRunwayIslands() {
  return ISLANDS.filter((it) => Boolean(it.runway));
}

/**
 * Spawn pose on a specific runway island (taildraggers lined up in column).
 * `slotIndex` = 0..3 spaced 36m apart from the lead position back toward runway threshold.
 */
export function getRunwaySpawnAt(islandId, slotIndex = 0, reverse = false) {
  const island = ISLANDS.find((it) => it.id === islandId && it.runway)
    || ISLANDS.find((it) => it.id === 'airfield_north')
    || getRunwayIslands()[0];
  const rw = island.runway;
  const headingRad = reverse ? rw.heading + Math.PI : rw.heading;
  const fx = -Math.sin(headingRad);
  const fz = -Math.cos(headingRad);
  // Lead plane (idx 0) has ~72% of runway ahead; trailing planes line up 36m behind each other
  const startOffset = rw.length * 0.28 + slotIndex * 36;
  const maxOffset = rw.length * 0.45;
  const clampedOffset = Math.min(startOffset, maxOffset);
  return {
    pos: {
      x: rw.x - fx * clampedOffset,
      y: rw.elevation + 0.6 + 1.95,
      z: rw.z - fz * clampedOffset,
    },
    headingRad,
    runway: rw,
    island,
  };
}

/**
 * Spawn pose for team runway takeoff start.
 * Slots 0-1 use primary base (BLUE: North, RED: South); slots 2-3 use flank base (BLUE: East, RED: West)
 * so 3v3 / 4v4 dogfights split 2-2-2-2 across all 4 runways with minimal queue delay.
 */
export function getTeamRunwaySpawn(team, slotIndexInTeam = 0) {
  const idx = Math.max(0, Math.floor(slotIndexInTeam));
  const useFlank = idx >= 2;
  const islandId = team === 'blue'
    ? (useFlank ? 'airfield_east' : 'airfield_north')
    : (useFlank ? 'airfield_west' : 'airfield_south');
  return getRunwaySpawnAt(islandId, idx % 2, false);
}

/**
 * 2-column starting-grid spawn pose on a single paved runway (supports up to 8 planes inside 52m width).
 * `colSide`: -1 (left column) or +1 (right column); `rowIndex`: 0..3 spaced 38m apart.
 */
export function getRunwayGridSpawnAt(islandId, rowIndex = 0, colSide = -1, reverse = false) {
  const island = ISLANDS.find((it) => it.id === islandId && it.runway)
    || ISLANDS.find((it) => it.id === 'airfield_north')
    || getRunwayIslands()[0];
  const rw = island.runway;
  const headingRad = reverse ? rw.heading + Math.PI : rw.heading;
  const fx = -Math.sin(headingRad);
  const fz = -Math.cos(headingRad);
  const rx = Math.cos(headingRad);
  const rz = -Math.sin(headingRad);
  const lateralOffset = (colSide < 0 ? -1 : 1) * 13;
  const startOffset = Math.min(rw.length * 0.25 + Math.max(0, rowIndex) * 38, rw.length * 0.46);
  return {
    pos: {
      x: rw.x - fx * startOffset + rx * lateralOffset,
      y: rw.elevation + 0.6 + 1.95,
      z: rw.z - fz * startOffset + rz * lateralOffset,
    },
    headingRad,
    runway: rw,
    island,
  };
}

/**
 * Backward-compatible helper returning lead runway spawn for player 1 (blue) or 2 (red).
 */
export function getRunwaySpawn(playerId) {
  return getTeamRunwaySpawn(playerId === 1 ? 'blue' : 'red', 0);
}

/**
 * Find the nearest neutral paved runway to (x, z), choosing the approach heading whose FAF is closer.
 */
export function getNearestRunway(x, z) {
  let best = null;
  let bestDist = Infinity;
  for (let i = 0; i < ISLANDS.length; i++) {
    const island = ISLANDS[i];
    const rw = island.runway;
    if (!rw) continue;
    const dist = Math.hypot(x - rw.x, z - rw.z);
    if (dist < bestDist) {
      bestDist = dist;
      const hA = rw.heading;
      const hB = rw.heading + Math.PI;
      const fafAx = rw.x - (-Math.sin(hA)) * 1250;
      const fafAz = rw.z - (-Math.cos(hA)) * 1250;
      const fafBx = rw.x - (-Math.sin(hB)) * 1250;
      const fafBz = rw.z - (-Math.cos(hB)) * 1250;
      const headingRad = Math.hypot(x - fafAx, z - fafAz) <= Math.hypot(x - fafBx, z - fafBz) ? hA : hB;
      best = { island, runway: rw, distance: dist, headingRad };
    }
  }
  return best;
}

/**
 * Dedicated neutral open-water seaplane takeoff / landing lanes parallel to each runway island.
 */
export const SEAPLANE_ZONES = [
  {
    id: 'seaplane_north',
    airfieldId: 'airfield_north',
    name: 'North Sea Lane',
    x: 0,
    z: -2440,
    width: 110,
    length: 980,
    heading: -Math.PI / 2,
    takeoffHeading: -Math.PI / 2,
  },
  {
    id: 'seaplane_east',
    airfieldId: 'airfield_east',
    name: 'East Sea Lane',
    x: 2440,
    z: 0,
    width: 110,
    length: 980,
    heading: Math.PI,
    takeoffHeading: Math.PI,
  },
  {
    id: 'seaplane_south',
    airfieldId: 'airfield_south',
    name: 'South Sea Lane',
    x: 0,
    z: 2440,
    width: 110,
    length: 980,
    heading: Math.PI / 2,
    takeoffHeading: Math.PI / 2,
  },
  {
    id: 'seaplane_west',
    airfieldId: 'airfield_west',
    name: 'West Sea Lane',
    x: -2440,
    z: 0,
    width: 110,
    length: 980,
    heading: 0,
    takeoffHeading: 0,
  },
];

/**
 * Check whether (x, z) is inside a designated seaplane water lane.
 * Returns the zone object or null.
 */
export function getSeaplaneZoneAt(x, z) {
  for (let i = 0; i < SEAPLANE_ZONES.length; i++) {
    const zone = SEAPLANE_ZONES[i];
    const rdx = x - zone.x;
    const rdz = z - zone.z;
    const cosH = Math.cos(zone.heading || 0);
    const sinH = Math.sin(zone.heading || 0);
    const localX = rdx * cosH - rdz * sinH;
    const localZ = rdx * sinH + rdz * cosH;

    if (Math.abs(localX) <= zone.width * 0.5 + 15 && Math.abs(localZ) <= zone.length * 0.5 + 25) {
      return zone;
    }
  }
  return null;
}

/**
 * Spawn pose on a specific seaplane water lane.
 */
export function getSeaplaneSpawnAt(zoneId, slotIndex = 0, reverse = false, waterHeight = 1.65) {
  const zone = SEAPLANE_ZONES.find((z) => z.id === zoneId)
    || SEAPLANE_ZONES.find((z) => z.id === 'seaplane_north')
    || SEAPLANE_ZONES[0];
  const headingRad = reverse ? zone.takeoffHeading + Math.PI : zone.takeoffHeading;
  const fx = -Math.sin(headingRad);
  const fz = -Math.cos(headingRad);
  const startOffset = zone.length * 0.28 + slotIndex * 40;
  const clampedOffset = Math.min(startOffset, zone.length * 0.45);
  return {
    pos: {
      x: zone.x - fx * clampedOffset,
      y: waterHeight,
      z: zone.z - fz * clampedOffset,
    },
    headingRad,
    zone,
  };
}

/**
 * Spawn pose for team seaplane water takeoff start.
 * Slots 0-1 use primary lane (BLUE: North, RED: South); slots 2-3 use flank lane (BLUE: East, RED: West).
 */
export function getTeamSeaplaneSpawn(team, slotIndexInTeam = 0, waterHeight = 1.65) {
  const idx = Math.max(0, Math.floor(slotIndexInTeam));
  const useFlank = idx >= 2;
  const zoneId = team === 'blue'
    ? (useFlank ? 'seaplane_east' : 'seaplane_north')
    : (useFlank ? 'seaplane_west' : 'seaplane_south');
  return getSeaplaneSpawnAt(zoneId, idx % 2, false, waterHeight);
}

/**
 * 2-column starting-grid spawn pose on a single seaplane water lane (110m wide).
 */
export function getSeaplaneGridSpawnAt(zoneId, rowIndex = 0, colSide = -1, reverse = false, waterHeight = 1.65) {
  const zone = SEAPLANE_ZONES.find((z) => z.id === zoneId)
    || SEAPLANE_ZONES.find((z) => z.id === 'seaplane_north')
    || SEAPLANE_ZONES[0];
  const headingRad = reverse ? zone.takeoffHeading + Math.PI : zone.takeoffHeading;
  const fx = -Math.sin(headingRad);
  const fz = -Math.cos(headingRad);
  const rx = Math.cos(headingRad);
  const rz = -Math.sin(headingRad);
  const lateralOffset = (colSide < 0 ? -1 : 1) * 22;
  const startOffset = Math.min(zone.length * 0.25 + Math.max(0, rowIndex) * 42, zone.length * 0.46);
  return {
    pos: {
      x: zone.x - fx * startOffset + rx * lateralOffset,
      y: waterHeight,
      z: zone.z - fz * startOffset + rz * lateralOffset,
    },
    headingRad,
    zone,
  };
}

/**
 * Find the nearest neutral seaplane water lane to (x, z), choosing the approach heading whose FAF is closer.
 */
export function getNearestSeaplaneZone(x, z) {
  let best = null;
  let bestDist = Infinity;
  for (let i = 0; i < SEAPLANE_ZONES.length; i++) {
    const zone = SEAPLANE_ZONES[i];
    const dist = Math.hypot(x - zone.x, z - zone.z);
    if (dist < bestDist) {
      bestDist = dist;
      const hA = zone.takeoffHeading;
      const hB = zone.takeoffHeading + Math.PI;
      const fafAx = zone.x - (-Math.sin(hA)) * 1250;
      const fafAz = zone.z - (-Math.cos(hA)) * 1250;
      const fafBx = zone.x - (-Math.sin(hB)) * 1250;
      const fafBz = zone.z - (-Math.cos(hB)) * 1250;
      const headingRad = Math.hypot(x - fafAx, z - fafAz) <= Math.hypot(x - fafBx, z - fafBz) ? hA : hB;
      best = { zone, distance: dist, headingRad };
    }
  }
  return best;
}

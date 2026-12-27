// Ramelle Bridge battlefield layout, collision, and raycast helpers for BATTLE STATION : ARMY
// Inspired by Saving Private Ryan / A Bridge Too Far (European stone town + canal + 3 bridges + half-open pillboxes)

export const ARMY_MAP_ID = 'ramelle_bridge';
export const ARMY_MAP_NAME = '運河にかかる橋';
export const ARMY_MAP_HALF = 140;
export const ARMY_BOUNDARY = 132;
export const ARMY_WATER_LEVEL = -1.0;

// Field trench / foxhole constants (WW2 shallow pit + excavated earthen front berm)
export const ARMY_TRENCH_WIDTH = 3.2;
export const ARMY_TRENCH_DEPTH = 1.65;
export const ARMY_TRENCH_PIT_DROP = 0.28;
export const ARMY_TRENCH_PARAPET_H = 0.88;
export const ARMY_TRENCH_WALL_THICK = 0.72;
export const ARMY_TRENCH_MAX_HP = 180;
export const ARMY_TRENCH_DIG_SEC = 1.4;
export const ARMY_TRENCH_COOLDOWN_SEC = 18;
export const ARMY_TRENCH_AI_COOLDOWN_SEC = 28;
export const ARMY_TRENCH_MAX_PER_SOLDIER = 1;
export const ARMY_TRENCH_MAX_PER_TEAM = 3;

// Deployable sandbag barricade constants (usable on bridges, streets & grass)
export const ARMY_SANDBAG_WIDTH = 3.0;
export const ARMY_SANDBAG_THICK = 0.86;
export const ARMY_SANDBAG_HEIGHT = 1.12;
export const ARMY_SANDBAG_MAX_HP = 200;
export const ARMY_SANDBAG_PLACE_OFFSET = 1.35;
export const ARMY_SANDBAG_BUILD_SEC = 0.85;
export const ARMY_SANDBAG_COOLDOWN_SEC = 8;
export const ARMY_SANDBAG_AI_COOLDOWN_SEC = 14;
export const ARMY_SANDBAG_MAX_PER_SOLDIER = 4;
export const ARMY_SANDBAG_MAX_PER_TEAM = 24;

// Gunner tactical smoke grenade constants (mobile-friendly sphere occlusion, capped pool)
export const ARMY_SMOKE_RADIUS = 7.0;
export const ARMY_SMOKE_DURATION_SEC = 12.0;
export const ARMY_SMOKE_COOLDOWN_SEC = 28;
export const ARMY_SMOKE_AI_COOLDOWN_SEC = 34;
export const ARMY_SMOKE_MAX_PER_TEAM = 3;
export const ARMY_SMOKE_THROW_MIN_DIST = 6;
export const ARMY_SMOKE_THROW_MAX_DIST = 26;
export const ARMY_SMOKE_POP_DELAY_SEC = 0.75;

export function isLineBlockedByArmySmoke(p0, p1, smokeClouds = null) {
  if (!Array.isArray(smokeClouds) || smokeClouds.length === 0) return false;
  const dx = p1.x - p0.x;
  const dy = p1.y - p0.y;
  const dz = p1.z - p0.z;
  const lenSq = dx * dx + dy * dy + dz * dz;
  for (const c of smokeClouds) {
    if (!c || c.active === false || !(c.density > 0.28)) continue;
    const baseR = c.radius || ARMY_SMOKE_RADIUS;
    const r = baseR * Math.min(1, 0.45 + 0.55 * c.density);
    const cx = c.x;
    const cy = (c.y ?? 0) + baseR * 0.42;
    const cz = c.z;
    const t = lenSq > 1e-6
      ? Math.max(0, Math.min(1, ((cx - p0.x) * dx + (cy - p0.y) * dy + (cz - p0.z) * dz) / lenSq))
      : 0;
    const qx = p0.x + dx * t - cx;
    const qy = p0.y + dy * t - cy;
    const qz = p0.z + dz * t - cz;
    if (qx * qx + qy * qy + qz * qz < r * r) return true;
  }
  return false;
}

export function getArmySmokeDensityAt(pos, smokeClouds = null) {
  if (!pos || !Array.isArray(smokeClouds) || smokeClouds.length === 0) return 0;
  let best = 0;
  for (const c of smokeClouds) {
    if (!c || c.active === false || !(c.density > 0.02)) continue;
    const r = c.radius || ARMY_SMOKE_RADIUS;
    const d = Math.hypot((pos.x - c.x) / r, (pos.y - ((c.y ?? 0) + r * 0.42)) / (r * 0.72), (pos.z - c.z) / r);
    if (d < 1.05) {
      const v = Math.max(0, Math.min(1, (1.05 - d) / 0.55)) * c.density;
      if (v > best) best = v;
    }
  }
  return best;
}

export function getArmySandbagBox(sb) {
  const isX = sb.fx !== 0;
  const w = isX ? ARMY_SANDBAG_THICK : ARMY_SANDBAG_WIDTH;
  const d = isX ? ARMY_SANDBAG_WIDTH : ARMY_SANDBAG_THICK;
  const baseY = sb.y != null ? sb.y : getArmyGroundHeight(sb.x, sb.z);
  return {
    x: sb.x,
    z: sb.z,
    w,
    d,
    hw: w * 0.5,
    hd: d * 0.5,
    minX: sb.x - w * 0.5,
    maxX: sb.x + w * 0.5,
    minZ: sb.z - d * 0.5,
    maxZ: sb.z + d * 0.5,
    minY: baseY - 0.25,
    maxY: baseY + ARMY_SANDBAG_HEIGHT,
  };
}

export function validateArmySandbagSite(pos, yaw = 0, coverStates = null, trenches = null, sandbags = null, mapId = ARMY_MAP_ID) {
  const map = getArmyMap(mapId);
  const facing = snapArmyTrenchFacing(yaw);
  const sx = pos.x + facing.fx * ARMY_SANDBAG_PLACE_OFFSET;
  const sz = pos.z + facing.fz * ARMY_SANDBAG_PLACE_OFFSET;
  const baseY = getArmyGroundHeight(sx, sz, trenches, map);
  const candidate = { x: sx, y: baseY, z: sz, fx: facing.fx, fz: facing.fz, yaw: facing.yaw };
  const box = getArmySandbagBox(candidate);

  const bound = map.boundary ?? ARMY_BOUNDARY;
  if (Math.abs(sx) > bound - 5 || Math.abs(sz) > bound - 5) {
    return { valid: false, reason: 'bounds' };
  }
  if (map.seawallCranks?.length && (Math.abs(sx) < 7.5 || (map.seaEdgeX != null && sx < map.seaEdgeX + 4))) {
    return { valid: false, reason: 'blocked' };
  }
  const br = map.hasCanal ? getBridgeAt(sx, sz, 0.2, map) : null;
  if (map.hasCanal && Math.abs(sx - ARMY_CANAL.centerX) < ARMY_CANAL.halfWidth + 1.2 && !isOnArmyBridge(sx, sz, -0.4, map)) {
    return { valid: false, reason: 'water' };
  }
  if (br) {
    if (Math.abs(sz - br.z) + box.hd > br.width * 0.5 - 0.55) {
      return { valid: false, reason: 'bridge_edge' };
    }
    if (br.id !== 'br_main' && Array.isArray(sandbags)) {
      for (const o of sandbags) {
        if (o.hp != null && o.hp <= 0) continue;
        if (getBridgeAt(o.x, o.z, 0.2, map)?.id === br.id && Math.abs(o.x - sx) < 5.5) {
          return { valid: false, reason: 'blocked' };
        }
      }
    }
  }
  for (const hq of Object.values(map.hqs)) {
    if (Math.hypot(sx - hq.x, sz - hq.z) < 9) {
      return { valid: false, reason: 'hq' };
    }
  }
  for (const c of map.covers) {
    if (!isArmyCoverAlive(c, coverStates, map)) continue;
    if (Math.abs(sx - c.x) < (box.hw + c.w * 0.5 + 0.45)
      && Math.abs(sz - c.z) < (box.hd + c.d * 0.5 + 0.45)) {
      return { valid: false, reason: 'blocked' };
    }
  }
  for (const trTree of map.trees) {
    if (Math.hypot(sx - trTree.x, sz - trTree.z) < 1.3) {
      return { valid: false, reason: 'blocked' };
    }
  }
  if (Array.isArray(sandbags)) {
    for (const o of sandbags) {
      if (o.hp != null && o.hp <= 0) continue;
      const ob = getArmySandbagBox(o);
      if (Math.abs(sx - o.x) < (box.hw + ob.hw + 0.35)
        && Math.abs(sz - o.z) < (box.hd + ob.hd + 0.35)) {
        return { valid: false, reason: 'overlap' };
      }
    }
  }
  if (Array.isArray(trenches)) {
    for (const tr of trenches) {
      if (tr.hp != null && tr.hp <= 0) continue;
      if (Math.hypot(sx - tr.x, sz - tr.z) < 2.2) {
        return { valid: false, reason: 'overlap' };
      }
    }
  }
  return { valid: true, reason: 'ok', x: sx, y: baseY, z: sz, fx: facing.fx, fz: facing.fz, yaw: facing.yaw };
}

export function snapArmyTrenchFacing(yaw = 0) {
  const fwdX = -Math.sin(yaw);
  const fwdZ = -Math.cos(yaw);
  if (Math.abs(fwdX) >= Math.abs(fwdZ)) {
    return fwdX >= 0
      ? { fx: 1, fz: 0, yaw: -Math.PI / 2 }
      : { fx: -1, fz: 0, yaw: Math.PI / 2 };
  }
  return fwdZ >= 0
    ? { fx: 0, fz: 1, yaw: Math.PI }
    : { fx: 0, fz: -1, yaw: 0 };
}

export function getArmyTrenchPitBox(tr) {
  const isX = tr.fx !== 0;
  const hw = (isX ? ARMY_TRENCH_DEPTH : ARMY_TRENCH_WIDTH) * 0.5;
  const hd = (isX ? ARMY_TRENCH_WIDTH : ARMY_TRENCH_DEPTH) * 0.5;
  return {
    x: tr.x,
    z: tr.z,
    hw,
    hd,
    minX: tr.x - hw,
    maxX: tr.x + hw,
    minZ: tr.z - hd,
    maxZ: tr.z + hd,
  };
}

export function getArmyTrenchParapetBox(tr) {
  const isX = tr.fx !== 0;
  const offset = ARMY_TRENCH_DEPTH * 0.5 + ARMY_TRENCH_WALL_THICK * 0.5;
  const px = tr.x + tr.fx * offset;
  const pz = tr.z + tr.fz * offset;
  const w = isX ? ARMY_TRENCH_WALL_THICK : (ARMY_TRENCH_WIDTH + 0.25);
  const d = isX ? (ARMY_TRENCH_WIDTH + 0.25) : ARMY_TRENCH_WALL_THICK;
  const baseY = tr.y != null ? tr.y : getArmyTerrainBaseHeight(tr.x, tr.z);
  return {
    x: px,
    z: pz,
    w,
    d,
    hw: w * 0.5,
    hd: d * 0.5,
    minX: px - w * 0.5,
    maxX: px + w * 0.5,
    minZ: pz - d * 0.5,
    maxZ: pz + d * 0.5,
    minY: baseY - 0.35,
    maxY: baseY + ARMY_TRENCH_PARAPET_H,
  };
}

export function getArmyTrenchPitOffset(x, z, trenches = null) {
  if (!Array.isArray(trenches) || trenches.length === 0) return 0;
  let drop = 0;
  for (const tr of trenches) {
    if (tr.hp != null && tr.hp <= 0) continue;
    const pit = getArmyTrenchPitBox(tr);
    if (x < pit.minX || x > pit.maxX || z < pit.minZ || z > pit.maxZ) continue;
    const dxEdge = Math.min(x - pit.minX, pit.maxX - x);
    const dzEdge = Math.min(z - pit.minZ, pit.maxZ - z);
    const edgeDist = Math.min(dxEdge, dzEdge);
    const blend = Math.max(0, Math.min(1, edgeDist / 0.30));
    const s = blend * blend * (3 - 2 * blend);
    const d = -ARMY_TRENCH_PIT_DROP * s;
    if (d < drop) drop = d;
  }
  return drop;
}

export function validateArmyTrenchSite(pos, yaw = 0, coverStates = null, trenches = null, mapId = ARMY_MAP_ID) {
  const map = getArmyMap(mapId);
  const facing = snapArmyTrenchFacing(yaw);
  const tx = pos.x;
  const tz = pos.z;
  const baseY = getArmyTerrainBaseHeight(tx, tz, map);
  const candidate = { x: tx, y: baseY, z: tz, fx: facing.fx, fz: facing.fz, yaw: facing.yaw };
  const pit = getArmyTrenchPitBox(candidate);
  const parapet = getArmyTrenchParapetBox(candidate);

  const bound = map.boundary ?? ARMY_BOUNDARY;
  if (Math.abs(tx) > bound - 6 || Math.abs(tz) > bound - 6) {
    return { valid: false, reason: 'bounds' };
  }
  if (map.concreteCoreHalf && Math.abs(tx) < map.concreteCoreHalf && Math.abs(tz) < map.concreteCoreHalf) {
    return { valid: false, reason: 'blocked' };
  }
  if (map.seawallCranks?.length && (Math.abs(tx) < 7.5 || Math.abs(parapet.x) < 7.5 || (map.seaEdgeX != null && tx < map.seaEdgeX + 4))) {
    return { valid: false, reason: 'blocked' };
  }
  if (map.hasCanal) {
    if (isOnArmyBridge(tx, tz, 2.2, map) || isOnArmyBridge(parapet.x, parapet.z, 1.6, map)) {
      return { valid: false, reason: 'bridge' };
    }
    if (Math.abs(tx - ARMY_CANAL.centerX) < ARMY_CANAL.halfWidth + 3.2
      || Math.abs(parapet.x - ARMY_CANAL.centerX) < ARMY_CANAL.halfWidth + 2.4) {
      return { valid: false, reason: 'water' };
    }
  } else {
    if (baseY < -0.15) {
      return { valid: false, reason: 'overlap' };
    }
    if (Array.isArray(map.railTracks) && map.railTracks.some((rz) => Math.abs(tz - rz) < 2.2 || Math.abs(parapet.z - rz) < 2.0)) {
      return { valid: false, reason: 'blocked' };
    }
  }
  for (const hq of Object.values(map.hqs)) {
    if (Math.hypot(tx - hq.x, tz - hq.z) < 10) {
      return { valid: false, reason: 'hq' };
    }
  }
  for (const c of map.covers) {
    if (!isArmyCoverAlive(c, coverStates, map)) continue;
    const chW = c.w * 0.5;
    const chD = c.d * 0.5;
    const hitParapet = Math.abs(parapet.x - c.x) < (parapet.hw + chW + 0.85)
      && Math.abs(parapet.z - c.z) < (parapet.hd + chD + 0.85);
    const hitPit = Math.abs(pit.x - c.x) < (pit.hw + chW + 0.40)
      && Math.abs(pit.z - c.z) < (pit.hd + chD + 0.40);
    if (hitParapet || hitPit) {
      return { valid: false, reason: 'blocked' };
    }
  }
  for (const trTree of map.trees) {
    if (Math.hypot(tx - trTree.x, tz - trTree.z) < 1.7
      || Math.hypot(parapet.x - trTree.x, parapet.z - trTree.z) < 1.7) {
      return { valid: false, reason: 'blocked' };
    }
  }
  if (Array.isArray(trenches)) {
    for (const other of trenches) {
      if (other.hp != null && other.hp <= 0) continue;
      if (Math.hypot(tx - other.x, tz - other.z) < 2.65) {
        return { valid: false, reason: 'overlap' };
      }
    }
  }
  return { valid: true, reason: 'ok', x: tx, y: baseY, z: tz, fx: facing.fx, fz: facing.fz, yaw: facing.yaw };
}

export const ARMY_CANAL = Object.freeze({
  centerX: 0,
  halfWidth: 11,
  bedY: -2.4,
});

export const ARMY_BRIDGES = Object.freeze([
  Object.freeze({ id: 'br_north', name: '北歩道橋', x: 0, z: -68, width: 7.4, length: 28, flatHalfL: 8.5, deckY: 1.15 }),
  Object.freeze({ id: 'br_main', name: '石造りの橋', x: 0, z: 0, width: 14.5, length: 30, flatHalfL: 8.2, deckY: 1.35 }),
  Object.freeze({ id: 'br_south', name: '南歩道橋', x: 0, z: 68, width: 7.4, length: 28, flatHalfL: 8.5, deckY: 1.15 }),
]);

export const ARMY_FLAGS = Object.freeze([
  Object.freeze({ id: 'A', name: '教会広場', x: -66, z: -8, radius: 11 }),
  Object.freeze({ id: 'B', name: '石造りの橋', x: 0, z: 0, radius: 12 }),
  Object.freeze({ id: 'C', name: 'レンガ街路', x: 66, z: 8, radius: 11 }),
  Object.freeze({ id: 'D', name: '北歩道橋', x: 0, z: -68, radius: 10 }),
  Object.freeze({ id: 'E', name: '南歩道橋', x: 0, z: 68, radius: 10 }),
]);

export const ARMY_HQS = Object.freeze({
  blue: Object.freeze({ team: 'blue', name: 'Allies 拠点', x: -112, z: 0, radius: 12 }),
  red: Object.freeze({ team: 'red', name: 'Axis 拠点', x: 112, z: 0, radius: 12 }),
});

// Helper to build a U-shaped half-open concrete pillbox facing east (+1) or west (-1).
// Soldiers and AI enter freely through the wide-open rear; front lip (h=1.18) blocks crouch & lets standing fire over.
function makePillbox(prefix, cx, cz, facingX, baseY = 0) {
  const halfD = 3.2;
  const frontX = cx + facingX * 2.55;
  const wallT = 0.72;
  return {
    roof: Object.freeze({ id: `${prefix}_roof`, x: cx, z: cz, w: 5.8, d: 7.1, y: baseY + 2.55, h: 0.45 }),
    segments: [
      // Front low firing lip (blocks crouch y=1.00, clear for standing y=1.58)
      { id: `${prefix}_front`, kind: 'pillbox_wall', x: frontX, z: cz, w: wallT, d: halfD * 2 + wallT, h: 1.18 },
      // North side wall (full cover)
      { id: `${prefix}_n`, kind: 'pillbox_wall', x: cx, z: cz - halfD, w: 5.8, d: wallT, h: 2.55 },
      // South side wall (full cover)
      { id: `${prefix}_s`, kind: 'pillbox_wall', x: cx, z: cz + halfD, w: 5.8, d: wallT, h: 2.55 },
    ],
  };
}

const PB_WEST = makePillbox('pb_w', -23, -18, 1);
const PB_EAST = makePillbox('pb_e', 23, 18, -1);

export const ARMY_PILLBOX_ROOFS = Object.freeze([PB_WEST.roof, PB_EAST.roof]);

// All solid cover boxes (axis-aligned for rock-solid collision, fast raycasts, and zero AI snagging)
export const ARMY_COVERS = Object.freeze([
  // Half-open concrete pillboxes flanking the main stone bridge
  ...PB_WEST.segments,
  ...PB_EAST.segments,

  // West town (US side — limestone townhouses & church landmark)
  { id: 'w_church', kind: 'church', x: -78, z: -34, w: 15, d: 22, h: 11.5 },
  { id: 'w_h1', kind: 'house_stone', x: -46, z: -42, w: 16, d: 12, h: 7.4 },
  { id: 'w_h2', kind: 'house_stone', x: -50, z: 36, w: 15, d: 12, h: 6.8 },
  { id: 'w_h3', kind: 'house_stone', x: -88, z: 32, w: 14, d: 14, h: 7.2 },
  { id: 'w_ruin1', kind: 'ruin', x: -34, z: 24, w: 9, d: 9, h: 3.1 },
  { id: 'w_ruin2', kind: 'ruin', x: -48, z: -12, w: 8, d: 8, h: 2.8 },

  // East town (German side — Arnhem red brick townhouses)
  { id: 'e_h1', kind: 'house_brick', x: 46, z: 42, w: 16, d: 12, h: 7.6 },
  { id: 'e_h2', kind: 'house_brick', x: 52, z: -36, w: 15, d: 12, h: 7.0 },
  { id: 'e_h3', kind: 'house_brick', x: 88, z: -30, w: 14, d: 14, h: 7.4 },
  { id: 'e_h4', kind: 'house_brick', x: 88, z: 36, w: 15, d: 12, h: 6.6 },
  { id: 'e_ruin1', kind: 'ruin', x: 34, z: -24, w: 9, d: 9, h: 3.1 },
  { id: 'e_ruin2', kind: 'ruin', x: 48, z: 12, w: 8, d: 8, h: 2.8 },

  // Low stone walls (waist-high: crouch hides completely, standing fires over)
  { id: 'wl_a1', kind: 'wall_low', x: -57, z: -10, w: 1.0, d: 8.5, h: 1.18 },
  { id: 'wl_a2', kind: 'wall_low', x: -72, z: 8, w: 9.0, d: 1.0, h: 1.18 },
  { id: 'wl_c1', kind: 'wall_low', x: 57, z: 10, w: 1.0, d: 8.5, h: 1.18 },
  { id: 'wl_c2', kind: 'wall_low', x: 72, z: -8, w: 9.0, d: 1.0, h: 1.18 },
  { id: 'wl_n1', kind: 'wall_low', x: -20, z: -60, w: 1.0, d: 10.0, h: 1.18 },
  { id: 'wl_n2', kind: 'wall_low', x: 20, z: -60, w: 1.0, d: 10.0, h: 1.18 },
  { id: 'wl_s1', kind: 'wall_low', x: -20, z: 60, w: 1.0, d: 10.0, h: 1.18 },
  { id: 'wl_s2', kind: 'wall_low', x: 20, z: 60, w: 1.0, d: 10.0, h: 1.18 },

  // Bridge approaches & middle cover (burnt-out wrecks + destructible sandbags)
  { id: 'brk_w1', kind: 'wreck', x: -24, z: 9, w: 5.4, d: 2.8, h: 1.95 },
  { id: 'brk_e1', kind: 'wreck', x: 24, z: -9, w: 5.4, d: 2.8, h: 1.95 },
  { id: 'sb_b1', kind: 'sandbag', x: -3.2, z: -4.8, w: 4.2, d: 1.1, h: 1.12, destructible: true, maxHp: 140 },
  { id: 'sb_b2', kind: 'sandbag', x: 3.2, z: 4.8, w: 4.2, d: 1.1, h: 1.12, destructible: true, maxHp: 140 },
  { id: 'sb_w1', kind: 'sandbag', x: -16, z: -2.5, w: 1.1, d: 4.5, h: 1.12, destructible: true, maxHp: 140 },
  { id: 'sb_e1', kind: 'sandbag', x: 16, z: 2.5, w: 1.1, d: 4.5, h: 1.12, destructible: true, maxHp: 140 },
  { id: 'sb_a1', kind: 'sandbag', x: -64, z: -18, w: 5.0, d: 1.1, h: 1.12, destructible: true, maxHp: 140 },
  { id: 'sb_c1', kind: 'sandbag', x: 64, z: 18, w: 5.0, d: 1.1, h: 1.12, destructible: true, maxHp: 140 },
  { id: 'sb_n1', kind: 'sandbag', x: -15, z: -74, w: 1.1, d: 4.2, h: 1.12, destructible: true, maxHp: 140 },
  { id: 'sb_n2', kind: 'sandbag', x: 15, z: -74, w: 1.1, d: 4.2, h: 1.12, destructible: true, maxHp: 140 },
  { id: 'sb_s1', kind: 'sandbag', x: -15, z: 74, w: 1.1, d: 4.2, h: 1.12, destructible: true, maxHp: 140 },
  { id: 'sb_s2', kind: 'sandbag', x: 15, z: 74, w: 1.1, d: 4.2, h: 1.12, destructible: true, maxHp: 140 },

  // Destructible supply crates around streets & HQs
  { id: 'cr_1', kind: 'crate', x: -38, z: -2, w: 2.2, d: 2.2, h: 1.15, destructible: true, maxHp: 90 },
  { id: 'cr_2', kind: 'crate', x: 38, z: 2, w: 2.2, d: 2.2, h: 1.15, destructible: true, maxHp: 90 },
  { id: 'cr_3', kind: 'crate', x: -78, z: 4, w: 2.2, d: 2.2, h: 1.15, destructible: true, maxHp: 90 },
  { id: 'cr_4', kind: 'crate', x: 78, z: -4, w: 2.2, d: 2.2, h: 1.15, destructible: true, maxHp: 90 },
  { id: 'cr_5', kind: 'crate', x: -94, z: -12, w: 2.6, d: 1.8, h: 1.15, destructible: true, maxHp: 90 },
  { id: 'cr_6', kind: 'crate', x: 94, z: 12, w: 2.6, d: 1.8, h: 1.15, destructible: true, maxHp: 90 },

  // Normandy hedgerows framing the flank lanes
  { id: 'hd_nw', kind: 'hedge', x: -58, z: -84, w: 26, d: 3.0, h: 2.3 },
  { id: 'hd_ne', kind: 'hedge', x: 58, z: -84, w: 26, d: 3.0, h: 2.3 },
  { id: 'hd_sw', kind: 'hedge', x: -58, z: 84, w: 26, d: 3.0, h: 2.3 },
  { id: 'hd_se', kind: 'hedge', x: 58, z: 84, w: 26, d: 3.0, h: 2.3 },
  { id: 'hd_w1', kind: 'hedge', x: -100, z: -56, w: 3.0, d: 22, h: 2.3 },
  { id: 'hd_e1', kind: 'hedge', x: 100, z: 56, w: 3.0, d: 22, h: 2.3 },

  // Indestructible WW2 tactical cover: staggered bridge barricades, riverbank walls, flank ruins & wrecks
  { id: 'bar_b_nw', kind: 'barricade', x: -7.8, z: -3.2, w: 1.4, d: 3.4, h: 1.18 },
  { id: 'bar_b_se', kind: 'barricade', x: 7.8, z: 3.2, w: 1.4, d: 3.4, h: 1.18 },
  { id: 'wl_rw_n', kind: 'wall_low', x: -20, z: -36, w: 1.0, d: 9.0, h: 1.18 },
  { id: 'wl_re_n', kind: 'wall_low', x: 20, z: -36, w: 1.0, d: 9.0, h: 1.18 },
  { id: 'wl_rw_s', kind: 'wall_low', x: -20, z: 36, w: 1.0, d: 9.0, h: 1.18 },
  { id: 'wl_re_s', kind: 'wall_low', x: 20, z: 36, w: 1.0, d: 9.0, h: 1.18 },
  { id: 'bar_nw', kind: 'barricade', x: -28, z: -72, w: 1.4, d: 4.0, h: 1.18 },
  { id: 'bar_ne', kind: 'barricade', x: 28, z: -64, w: 1.4, d: 4.0, h: 1.18 },
  { id: 'bar_sw', kind: 'barricade', x: -28, z: 64, w: 1.4, d: 4.0, h: 1.18 },
  { id: 'bar_se', kind: 'barricade', x: 28, z: 72, w: 1.4, d: 4.0, h: 1.18 },
  { id: 'ruin_nw', kind: 'ruin', x: -44, z: -78, w: 8, d: 7, h: 3.0 },
  { id: 'ruin_ne', kind: 'ruin', x: 44, z: -78, w: 8, d: 7, h: 3.0 },
  { id: 'ruin_sw', kind: 'ruin', x: -44, z: 78, w: 8, d: 7, h: 3.0 },
  { id: 'ruin_se', kind: 'ruin', x: 44, z: 78, w: 8, d: 7, h: 3.0 },
  { id: 'wl_mid_w', kind: 'wall_low', x: -32, z: -10, w: 1.1, d: 6.5, h: 1.18 },
  { id: 'wl_mid_e', kind: 'wall_low', x: 32, z: 10, w: 1.1, d: 6.5, h: 1.18 },
  { id: 'brk_nw', kind: 'wreck', x: -64, z: -48, w: 5.2, d: 2.6, h: 1.90 },
  { id: 'brk_se', kind: 'wreck', x: 64, z: 48, w: 5.2, d: 2.6, h: 1.90 },
]);

export const ARMY_COVER_BY_ID = Object.freeze(Object.fromEntries(ARMY_COVERS.map((c) => [c.id, c])));

// Decorative outer Normandy trees (kept outside tight street corridors so AI flows cleanly)
export const ARMY_TREES = Object.freeze((() => {
  const list = [];
  let s = 19440606;
  const rnd = () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
  for (let i = 0; i < 64; i++) {
    const x = (rnd() * 2 - 1) * 126;
    const z = (rnd() * 2 - 1) * 124;
    if (Math.abs(x) < 18) continue; // keep canal clear
    if (Math.abs(z) < 16 && Math.abs(x) < 105) continue; // keep main road clear
    if (Math.abs(z) > 56 && Math.abs(z) < 80 && Math.abs(x) < 28) continue; // keep footbridges clear
    const inTownCore = Math.abs(x) > 36 && Math.abs(x) < 82 && Math.abs(z) < 46;
    if (inTownCore) continue;
    let blocked = false;
    for (const c of ARMY_COVERS) {
      if (Math.abs(x - c.x) < c.w * 0.5 + 3.5 && Math.abs(z - c.z) < c.d * 0.5 + 3.5) {
        blocked = true;
        break;
      }
    }
    if (blocked) continue;
    list.push({ x: Number(x.toFixed(1)), z: Number(z.toFixed(1)), scale: Number((0.85 + rnd() * 0.55).toFixed(2)) });
  }
  return list;
})());

export const ARNHEM_FLAGS = Object.freeze([
  Object.freeze({ id: 'A', name: '西商店街', x: -68, z: -10, radius: 11 }),
  Object.freeze({ id: 'B', name: '中央駅前広場', x: 0, z: 0, radius: 13 }),
  Object.freeze({ id: 'C', name: '東操車場', x: 68, z: 10, radius: 11 }),
  Object.freeze({ id: 'D', name: '廃墟駅舎', x: 0, z: -64, radius: 11 }),
  Object.freeze({ id: 'E', name: '貨物ヤード', x: 0, z: 64, radius: 11 }),
]);

export const ARNHEM_HQS = Object.freeze({
  blue: Object.freeze({ team: 'blue', name: 'Allies 拠点', x: -112, z: 0, radius: 12 }),
  red: Object.freeze({ team: 'red', name: 'Axis 拠点', x: 112, z: 0, radius: 12 }),
});

// Jump-free shallow walk-over defense ditches: crouching inside hides behind side rim, standing shoots over
export const ARNHEM_DITCH_LINES = Object.freeze([
  Object.freeze({ x0: -24, z0: -16, x1: -24, z1: -4, halfW: 1.95, depth: 0.68, rimH: 0.50, rimW: 1.65 }),
  Object.freeze({ x0: -24, z0: 4, x1: -24, z1: 16, halfW: 1.95, depth: 0.68, rimH: 0.50, rimW: 1.65 }),
  Object.freeze({ x0: 24, z0: -16, x1: 24, z1: -4, halfW: 1.95, depth: 0.68, rimH: 0.50, rimW: 1.65 }),
  Object.freeze({ x0: 24, z0: 4, x1: 24, z1: 16, halfW: 1.95, depth: 0.68, rimH: 0.50, rimW: 1.65 }),
  Object.freeze({ x0: -12, z0: -43, x1: -3, z1: -43, halfW: 1.95, depth: 0.68, rimH: 0.50, rimW: 1.65 }),
  Object.freeze({ x0: 3, z0: -43, x1: 12, z1: -43, halfW: 1.95, depth: 0.68, rimH: 0.50, rimW: 1.65 }),
  Object.freeze({ x0: -12, z0: 43, x1: -3, z1: 43, halfW: 1.95, depth: 0.68, rimH: 0.50, rimW: 1.65 }),
  Object.freeze({ x0: 3, z0: 43, x1: 12, z1: 43, halfW: 1.95, depth: 0.68, rimH: 0.50, rimW: 1.65 }),
]);

// Bold artillery shell craters across plaza and flanks (walkable without jump)
export const ARNHEM_CRATERS = Object.freeze([
  Object.freeze({ x: -10, z: -11, r: 5.2, depth: 0.72, rimH: 0.40 }),
  Object.freeze({ x: 10, z: 11, r: 5.2, depth: 0.72, rimH: 0.40 }),
  Object.freeze({ x: -12, z: 11, r: 5.0, depth: 0.72, rimH: 0.40 }),
  Object.freeze({ x: 12, z: -11, r: 5.0, depth: 0.72, rimH: 0.40 }),
  Object.freeze({ x: -40, z: -34, r: 5.8, depth: 0.72, rimH: 0.40 }),
  Object.freeze({ x: 40, z: 34, r: 5.8, depth: 0.72, rimH: 0.40 }),
  Object.freeze({ x: -40, z: 32, r: 5.6, depth: 0.72, rimH: 0.40 }),
  Object.freeze({ x: 40, z: -32, r: 5.6, depth: 0.72, rimH: 0.40 }),
]);

export const ARNHEM_RAIL_TRACKS = Object.freeze([-74, 56, 72]);

export const ARNHEM_COVERS = Object.freeze([
  // 4 large corner townhouse blocks directly framing Central Plaza B (0, 0) + ruined corner shopfronts
  { id: 'a_plaza_nw', kind: 'house_brick', x: -28, z: -26, w: 14, d: 11, h: 8.4 },
  { id: 'a_plaza_ne', kind: 'house_stone', x: 28, z: -26, w: 14, d: 11, h: 8.2 },
  { id: 'a_plaza_sw', kind: 'house_stone', x: -28, z: 26, w: 14, d: 11, h: 8.0 },
  { id: 'a_plaza_se', kind: 'house_brick', x: 28, z: 26, w: 14, d: 11, h: 8.6 },
  { id: 'a_plaza_nw2', kind: 'ruin', x: -16, z: -36, w: 8, d: 5.5, h: 4.6 },
  { id: 'a_plaza_ne2', kind: 'ruin', x: 16, z: -36, w: 8, d: 5.5, h: 4.6 },
  { id: 'a_plaza_sw2', kind: 'ruin', x: -16, z: 36, w: 8, d: 5.5, h: 4.4 },
  { id: 'a_plaza_se2', kind: 'ruin', x: 16, z: 36, w: 8, d: 5.5, h: 4.4 },
  // Sightline-blocking buildings between B (0, 0) and D (0, -64) / E (0, 64)
  { id: 'a_bd_mid', kind: 'house_stone', x: 0, z: -28, w: 15, d: 7.5, h: 7.8 },
  { id: 'a_be_mid', kind: 'house_brick', x: 0, z: 28, w: 15, d: 7.5, h: 7.8 },

  // Mid-avenue buildings framing West & East streets into plaza (21m wide central avenue)
  { id: 'a_mid_wn', kind: 'house_stone', x: -44, z: -15, w: 11, d: 9, h: 7.2 },
  { id: 'a_mid_ws', kind: 'house_brick', x: -44, z: 15, w: 11, d: 9, h: 7.0 },
  { id: 'a_mid_en', kind: 'house_brick', x: 44, z: -15, w: 11, d: 9, h: 7.2 },
  { id: 'a_mid_es', kind: 'house_stone', x: 44, z: 15, w: 11, d: 9, h: 7.0 },

  // North Ruined Railway Station (Flag D: 0, -64) + grand terminal facade + flank townhouses
  { id: 'a_station_main', kind: 'station_wall', x: 0, z: -82, w: 28, d: 7, h: 9.8 },
  { id: 'st_nw', kind: 'station_wall', x: -16, z: -69, w: 11, d: 2.4, h: 6.8 },
  { id: 'st_ne', kind: 'station_wall', x: 16, z: -69, w: 11, d: 2.4, h: 6.8 },
  { id: 'st_w', kind: 'station_wall', x: -24, z: -56, w: 2.4, d: 14, h: 6.0 },
  { id: 'st_e', kind: 'station_wall', x: 24, z: -56, w: 2.4, d: 14, h: 6.0 },
  { id: 'st_gate_w', kind: 'station_wall', x: -9.5, z: -53, w: 7.5, d: 2.2, h: 4.8 },
  { id: 'st_gate_e', kind: 'station_wall', x: 9.5, z: -53, w: 7.5, d: 2.2, h: 4.8 },
  { id: 'a_north_w', kind: 'house_brick', x: -42, z: -56, w: 12, d: 10, h: 7.4 },
  { id: 'a_north_e', kind: 'house_stone', x: 42, z: -56, w: 12, d: 10, h: 7.4 },

  // South Freight Yard (Flag E: 0, 64) — 6 boxcars + 3 freight depots
  { id: 'bx_nw', kind: 'boxcar', x: -11.5, z: 56, w: 11.5, d: 3.1, h: 3.4 },
  { id: 'bx_ne', kind: 'boxcar', x: 11.5, z: 56, w: 11.5, d: 3.1, h: 3.4 },
  { id: 'bx_sw', kind: 'boxcar', x: -16, z: 72, w: 11.5, d: 3.1, h: 3.4 },
  { id: 'bx_se', kind: 'boxcar', x: 16, z: 72, w: 11.5, d: 3.1, h: 3.4 },
  { id: 'bx_far_w', kind: 'boxcar', x: -52, z: 56, w: 11.5, d: 3.1, h: 3.4 },
  { id: 'bx_far_e', kind: 'boxcar', x: 52, z: 72, w: 11.5, d: 3.1, h: 3.4 },
  { id: 'a_depot_w', kind: 'house_brick', x: -40, z: 65, w: 13, d: 10, h: 7.4 },
  { id: 'a_depot_e', kind: 'house_brick', x: 40, z: 65, w: 13, d: 10, h: 7.4 },
  { id: 'a_depot_s', kind: 'house_stone', x: 0, z: 84, w: 24, d: 9, h: 7.6 },

  // West & East Town Blocks around Flags A (-68, -10) and C (68, 10)
  { id: 'a_h1', kind: 'house_brick', x: -56, z: -38, w: 15, d: 12, h: 7.8 },
  { id: 'a_h2', kind: 'house_stone', x: -58, z: 28, w: 14, d: 12, h: 7.2 },
  { id: 'a_h3', kind: 'house_brick', x: -84, z: -32, w: 14, d: 14, h: 7.6 },
  { id: 'a_h4', kind: 'house_stone', x: -84, z: 24, w: 14, d: 12, h: 7.2 },
  { id: 'a_ruin_w', kind: 'ruin', x: -92, z: -6, w: 9, d: 11, h: 4.2 },
  { id: 'a_h5', kind: 'house_brick', x: 56, z: 38, w: 15, d: 12, h: 7.8 },
  { id: 'a_h6', kind: 'house_stone', x: 58, z: -28, w: 14, d: 12, h: 7.2 },
  { id: 'a_h7', kind: 'house_brick', x: 84, z: 32, w: 14, d: 14, h: 7.6 },
  { id: 'a_h8', kind: 'house_stone', x: 84, z: -24, w: 14, d: 12, h: 7.2 },
  { id: 'a_ruin_e', kind: 'ruin', x: 92, z: 6, w: 9, d: 11, h: 4.2 },

  // Central Plaza Wrecks & Barricades (keeping Flag B center clear)
  { id: 'a_brk_w', kind: 'wreck', x: -9, z: 2.5, w: 5.4, d: 2.8, h: 1.95 },
  { id: 'a_brk_e', kind: 'wreck', x: 9, z: -2.5, w: 5.4, d: 2.8, h: 1.95 },
  { id: 'a_brk_n', kind: 'wreck', x: -44, z: -70, w: 5.2, d: 2.6, h: 1.9 },
  { id: 'a_brk_s', kind: 'wreck', x: 44, z: 78, w: 5.2, d: 2.6, h: 1.9 },
  { id: 'a_bar_w', kind: 'barricade', x: -17, z: 0, w: 1.4, d: 4.2, h: 1.18 },
  { id: 'a_bar_e', kind: 'barricade', x: 17, z: 0, w: 1.4, d: 4.2, h: 1.18 },
  { id: 'a_bar_n', kind: 'barricade', x: 0, z: -20.5, w: 4.4, d: 1.4, h: 1.18 },
  { id: 'a_bar_s', kind: 'barricade', x: 0, z: 20.5, w: 4.4, d: 1.4, h: 1.18 },

  // Low stone walls around A, C, and avenues
  { id: 'a_wl_a1', kind: 'wall_low', x: -58, z: -12, w: 1.0, d: 8.0, h: 1.18 },
  { id: 'a_wl_a2', kind: 'wall_low', x: -74, z: 4, w: 8.0, d: 1.0, h: 1.18 },
  { id: 'a_wl_c1', kind: 'wall_low', x: 58, z: 12, w: 1.0, d: 8.0, h: 1.18 },
  { id: 'a_wl_c2', kind: 'wall_low', x: 74, z: -4, w: 8.0, d: 1.0, h: 1.18 },
  { id: 'a_wl_nw', kind: 'wall_low', x: -30, z: -56, w: 1.0, d: 8.0, h: 1.18 },
  { id: 'a_wl_ne', kind: 'wall_low', x: 30, z: -56, w: 1.0, d: 8.0, h: 1.18 },
  { id: 'a_wl_sw', kind: 'wall_low', x: -30, z: 48, w: 1.0, d: 8.0, h: 1.18 },
  { id: 'a_wl_se', kind: 'wall_low', x: 30, z: 48, w: 1.0, d: 8.0, h: 1.18 },

  // Destructible sandbags
  { id: 'a_sb_1', kind: 'sandbag', x: -5, z: -16, w: 4.2, d: 1.1, h: 1.12, destructible: true, maxHp: 140 },
  { id: 'a_sb_2', kind: 'sandbag', x: 5, z: 16, w: 4.2, d: 1.1, h: 1.12, destructible: true, maxHp: 140 },
  { id: 'a_sb_3', kind: 'sandbag', x: -60, z: -20, w: 4.5, d: 1.1, h: 1.12, destructible: true, maxHp: 140 },
  { id: 'a_sb_4', kind: 'sandbag', x: 60, z: 20, w: 4.5, d: 1.1, h: 1.12, destructible: true, maxHp: 140 },
  { id: 'a_sb_5', kind: 'sandbag', x: 0, z: -49, w: 4.6, d: 1.1, h: 1.12, destructible: true, maxHp: 140 },
  { id: 'a_sb_6', kind: 'sandbag', x: 0, z: 49, w: 4.6, d: 1.1, h: 1.12, destructible: true, maxHp: 140 },

  // Destructible supply crates
  { id: 'a_cr_1', kind: 'crate', x: -4, z: 6, w: 2.2, d: 2.2, h: 1.15, destructible: true, maxHp: 90 },
  { id: 'a_cr_2', kind: 'crate', x: 4, z: -6, w: 2.2, d: 2.2, h: 1.15, destructible: true, maxHp: 90 },
  { id: 'a_cr_3', kind: 'crate', x: -10, z: 64, w: 2.4, d: 2.0, h: 1.15, destructible: true, maxHp: 90 },
  { id: 'a_cr_4', kind: 'crate', x: 10, z: 64, w: 2.4, d: 2.0, h: 1.15, destructible: true, maxHp: 90 },
  { id: 'a_cr_5', kind: 'crate', x: -82, z: -4, w: 2.4, d: 2.0, h: 1.15, destructible: true, maxHp: 90 },
  { id: 'a_cr_6', kind: 'crate', x: 82, z: 4, w: 2.4, d: 2.0, h: 1.15, destructible: true, maxHp: 90 },

  // Extra ruined-alley obstacles to tighten urban CQB & break long avenues
  { id: 'a_alley_w1', kind: 'ruin', x: -34, z: -2, w: 6.5, d: 5.0, h: 3.4 },
  { id: 'a_alley_e1', kind: 'ruin', x: 34, z: 2, w: 6.5, d: 5.0, h: 3.4 },
  { id: 'a_alley_w2', kind: 'ruin', x: -56, z: 6, w: 7.0, d: 6.0, h: 3.8 },
  { id: 'a_alley_e2', kind: 'ruin', x: 56, z: -6, w: 7.0, d: 6.0, h: 3.8 },
  { id: 'a_flank_nw', kind: 'ruin', x: -64, z: -58, w: 9.0, d: 7.0, h: 4.4 },
  { id: 'a_flank_ne', kind: 'ruin', x: 64, z: -58, w: 9.0, d: 7.0, h: 4.4 },
  { id: 'a_flank_sw', kind: 'ruin', x: -72, z: 46, w: 9.0, d: 7.0, h: 4.4 },
  { id: 'a_flank_se', kind: 'ruin', x: 72, z: 46, w: 9.0, d: 7.0, h: 4.4 },
  { id: 'a_alley_nw', kind: 'station_wall', x: -26, z: -42, w: 6.5, d: 2.2, h: 4.2 },
  { id: 'a_alley_ne', kind: 'station_wall', x: 26, z: -42, w: 6.5, d: 2.2, h: 4.2 },
  { id: 'a_alley_sw', kind: 'station_wall', x: -26, z: 42, w: 6.5, d: 2.2, h: 4.2 },
  { id: 'a_alley_se', kind: 'station_wall', x: 26, z: 42, w: 6.5, d: 2.2, h: 4.2 },
  { id: 'a_bar_aw', kind: 'barricade', x: -50, z: -2, w: 1.4, d: 4.2, h: 1.18 },
  { id: 'a_bar_ae', kind: 'barricade', x: 50, z: 2, w: 1.4, d: 4.2, h: 1.18 },
  { id: 'a_bar_nw2', kind: 'barricade', x: -34, z: -64, w: 4.2, d: 1.4, h: 1.18 },
  { id: 'a_bar_ne2', kind: 'barricade', x: 34, z: -64, w: 4.2, d: 1.4, h: 1.18 },
  { id: 'a_bar_sw2', kind: 'barricade', x: -28, z: 64, w: 4.2, d: 1.4, h: 1.18 },
  { id: 'a_bar_se2', kind: 'barricade', x: 28, z: 64, w: 4.2, d: 1.4, h: 1.18 },
]);

export const ARNHEM_TREES = Object.freeze((() => {
  const list = [];
  let s = 19440917;
  const rnd = () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
  let guard = 0;
  while (list.length < 36 && guard < 400) {
    guard++;
    const x = (rnd() * 2 - 1) * 126;
    const z = (rnd() * 2 - 1) * 124;
    if (Math.max(Math.abs(x), Math.abs(z)) <= 76) continue;
    if (Math.abs(z) < 18 && Math.abs(x) < 120) continue;
    if (ARNHEM_RAIL_TRACKS.some((rz) => Math.abs(z - rz) < 6.5)) continue;
    let blocked = false;
    for (const c of ARNHEM_COVERS) {
      if (Math.abs(x - c.x) < c.w * 0.5 + 4 && Math.abs(z - c.z) < c.d * 0.5 + 4) {
        blocked = true;
        break;
      }
    }
    if (blocked) continue;
    if (ARNHEM_CRATERS.some((cr) => Math.hypot(x - cr.x, z - cr.z) < cr.r + 3.5)) continue;
    if (ARNHEM_DITCH_LINES.some((ln) => {
      const vx = ln.x1 - ln.x0;
      const vz = ln.z1 - ln.z0;
      const lenSq = vx * vx + vz * vz;
      const t = lenSq > 1e-6 ? Math.max(0, Math.min(1, ((x - ln.x0) * vx + (z - ln.z0) * vz) / lenSq)) : 0;
      return Math.hypot(x - (ln.x0 + vx * t), z - (ln.z0 + vz * t)) < ln.halfW + ln.rimW + 2.5;
    })) continue;
    list.push({ x: Number(x.toFixed(1)), z: Number(z.toFixed(1)), scale: Number((0.85 + rnd() * 0.55).toFixed(2)) });
  }
  return list;
})());

export function getBridgeAt(x, z, pad = 0, mapId = ARMY_MAP_ID) {
  const map = getArmyMap(mapId);
  for (const b of map.bridges) {
    if (Math.abs(x - b.x) <= b.length * 0.5 + pad && Math.abs(z - b.z) <= b.width * 0.5 + pad) {
      return b;
    }
  }
  return null;
}

export function isOnArmyBridge(x, z, pad = 0, mapId = ARMY_MAP_ID) {
  return Boolean(getBridgeAt(x, z, pad, mapId));
}

export function getBridgeRailHalfL(b) {
  return b?.id === 'br_main' ? 12.4 : 11.4;
}

function sampleArnhemTerrainHeight(x, z) {
  let h = 0;
  // Subtle perimeter park undulation outside paved town/rail core
  const edge = Math.max(0, Math.min(1, (Math.max(Math.abs(x), Math.abs(z)) - 85) / 38));
  if (edge > 0) {
    h += (Math.sin(x * 0.036) * Math.cos(z * 0.030) * 0.55 + Math.sin(z * 0.05) * 0.22) * edge;
  }
  // Shallow circular artillery shell craters
  for (const cr of ARNHEM_CRATERS) {
    const d = Math.hypot(x - cr.x, z - cr.z);
    if (d >= cr.r + 2.2) continue;
    if (d < cr.r) {
      const u = 1 - (d / cr.r);
      const s = u * u * (3 - 2 * u);
      const dep = -cr.depth * s;
      if (dep < h) h = dep;
    } else {
      const u = (d - cr.r) / 2.2;
      const rim = cr.rimH * Math.sin(u * Math.PI);
      if (rim > h) h = rim;
    }
  }
  // Jump-free shallow walk-over defense ditches with low raised side lips
  for (const ln of ARNHEM_DITCH_LINES) {
    const vx = ln.x1 - ln.x0;
    const vz = ln.z1 - ln.z0;
    const lenSq = vx * vx + vz * vz;
    const t = lenSq > 1e-6 ? Math.max(0, Math.min(1, ((x - ln.x0) * vx + (z - ln.z0) * vz) / lenSq)) : 0;
    const px = ln.x0 + vx * t;
    const pz = ln.z0 + vz * t;
    const d = Math.hypot(x - px, z - pz);
    const outer = ln.halfW + ln.rimW;
    if (d >= outer) continue;
    if (d < ln.halfW) {
      const u = 1 - (d / ln.halfW);
      const s = Math.sin(u * Math.PI * 0.5);
      const dep = -ln.depth * s;
      if (dep < h) h = dep;
    } else {
      const u = (d - ln.halfW) / ln.rimW;
      const rim = ln.rimH * Math.sin(u * Math.PI);
      if (rim > h) h = rim;
    }
  }
  return h;
}

function sampleRamelleTerrainHeight(x, z) {
  const ax = Math.abs(x);
  if (ax < ARMY_CANAL.halfWidth) {
    const t = ax / ARMY_CANAL.halfWidth;
    return ARMY_CANAL.bedY * (1 - t * t * t);
  }
  // Very subtle European meadow undulation outside the town center
  const flatMask = Math.max(0, Math.min(1, (Math.max(ax, Math.abs(z)) - 60) / 50));
  const roll = (Math.sin(x * 0.032) * Math.cos(z * 0.028) * 0.9 + Math.sin(z * 0.055) * 0.35) * flatMask;
  return Math.max(0, roll);
}

export const NORMANDY_FLAGS = Object.freeze([
  Object.freeze({ id: 'A', name: '上陸浜橋頭堡', x: -60, z: 0, radius: 11 }),
  Object.freeze({ id: 'B', name: '中央突破口', x: 0, z: 0, radius: 11 }),
  Object.freeze({ id: 'C', name: '内陸ボカージュ', x: 64, z: 0, radius: 11 }),
  Object.freeze({ id: 'D', name: '北突破口', x: 0, z: -64, radius: 10 }),
  Object.freeze({ id: 'E', name: '南突破口', x: 0, z: 64, radius: 10 }),
]);

export const NORMANDY_HQS = Object.freeze({
  blue: Object.freeze({ team: 'blue', name: 'Allies 上陸地点', x: -106, z: 0, radius: 12 }),
  red: Object.freeze({ team: 'red', name: 'Axis 内陸拠点', x: 112, z: 0, radius: 12 }),
});

export const NORMANDY_SEAWALL_CRANKS = Object.freeze([
  Object.freeze({ id: 'crank_n', flagId: 'D', x: 0, z: -64, dir: 1 }),
  Object.freeze({ id: 'crank_c', flagId: 'B', x: 0, z: 0, dir: -1 }),
  Object.freeze({ id: 'crank_s', flagId: 'E', x: 0, z: 64, dir: 1 }),
]);

// Walkable beach artillery shell craters
export const NORMANDY_CRATERS = Object.freeze([
  Object.freeze({ x: -78, z: -28, r: 5.0, depth: 0.62, rimH: 0.32 }),
  Object.freeze({ x: -78, z: 28, r: 5.0, depth: 0.62, rimH: 0.32 }),
  Object.freeze({ x: -42, z: -34, r: 5.2, depth: 0.65, rimH: 0.34 }),
  Object.freeze({ x: -42, z: 34, r: 5.2, depth: 0.65, rimH: 0.34 }),
  Object.freeze({ x: -34, z: -8, r: 4.6, depth: 0.62, rimH: 0.32 }),
  Object.freeze({ x: -34, z: 10, r: 4.6, depth: 0.62, rimH: 0.32 }),
]);

// Jump-free shallow inland communication ditches behind the Atlantic Wall (elevated plateau baseY=1.25)
export const NORMANDY_DITCH_LINES = Object.freeze([
  Object.freeze({ x0: 26, z0: -50, x1: 26, z1: -38, halfW: 1.95, depth: 0.68, rimH: 0.50, rimW: 1.65, baseY: 1.25 }),
  Object.freeze({ x0: 26, z0: -24, x1: 26, z1: -12, halfW: 1.95, depth: 0.68, rimH: 0.50, rimW: 1.65, baseY: 1.25 }),
  Object.freeze({ x0: 26, z0: 12, x1: 26, z1: 24, halfW: 1.95, depth: 0.68, rimH: 0.50, rimW: 1.65, baseY: 1.25 }),
  Object.freeze({ x0: 26, z0: 38, x1: 26, z1: 50, halfW: 1.95, depth: 0.68, rimH: 0.50, rimW: 1.65, baseY: 1.25 }),
]);

// Narrow Z-crank concrete seawall breach: 5.2m entry/exit throats, 6.4m N-S interior corridor, zero beach-to-inland LOS
function makeSeawallCrank(prefix, cz, dir) {
  return [
    { id: `${prefix}_cw`, kind: 'seawall', x: -4.7, z: cz - dir * 2.6, w: 3.0, d: 16.8, h: 3.0 },
    { id: `${prefix}_ce`, kind: 'seawall', x: 4.7, z: cz + dir * 2.6, w: 3.0, d: 16.8, h: 3.0 },
    { id: `${prefix}_cap_n`, kind: 'seawall', x: -2.35, z: cz - dir * 10.0, w: 1.7, d: 2.0, h: 3.0 },
    { id: `${prefix}_cap_s`, kind: 'seawall', x: 2.35, z: cz + dir * 10.0, w: 1.7, d: 2.0, h: 3.0 },
    { id: `${prefix}_chk_w`, kind: 'seawall', x: -2.35, z: cz + dir * 12.1, w: 7.7, d: 2.2, h: 3.0 },
    { id: `${prefix}_chk_e`, kind: 'seawall', x: 2.35, z: cz - dir * 12.1, w: 7.7, d: 2.2, h: 3.0 },
  ];
}

const NPB_N = makePillbox('npb_n', 16, -32, -1, 1.25);
const NPB_S = makePillbox('npb_s', 16, 32, -1, 1.25);

export const NORMANDY_PILLBOX_ROOFS = Object.freeze([NPB_N.roof, NPB_S.roof]);

export const NORMANDY_COVERS = Object.freeze([
  // Continuous Atlantic Wall seawall segments flanking the 3 crank breaches (flush boundaries, zero overlap)
  { id: 'sw_fn', kind: 'seawall', x: 0, z: -105.6, w: 3.0, d: 56.8, h: 3.2 },
  { id: 'sw_nm', kind: 'seawall', x: 0, z: -32.0, w: 3.0, d: 37.6, h: 3.2 },
  { id: 'sw_sm', kind: 'seawall', x: 0, z: 32.0, w: 3.0, d: 37.6, h: 3.2 },
  { id: 'sw_fs', kind: 'seawall', x: 0, z: 105.6, w: 3.0, d: 56.8, h: 3.2 },

  // 3 narrow crank breaches (D: -64, B: 0, E: +64)
  ...makeSeawallCrank('cr_n', -64, 1),
  ...makeSeawallCrank('cr_c', 0, -1),
  ...makeSeawallCrank('cr_s', 64, 1),

  // 2 inland concrete pillboxes covering the seawall approaches
  ...NPB_N.segments,
  ...NPB_S.segments,

  // 4 beached Higgins LCVP landing craft along the shoreline
  { id: 'lcvp_1', kind: 'lcvp', x: -116, z: -72, w: 9.2, d: 3.4, h: 2.0 },
  { id: 'lcvp_2', kind: 'lcvp', x: -116, z: -34, w: 9.2, d: 3.4, h: 2.0 },
  { id: 'lcvp_3', kind: 'lcvp', x: -116, z: 34, w: 9.2, d: 3.4, h: 2.0 },
  { id: 'lcvp_4', kind: 'lcvp', x: -116, z: 72, w: 9.2, d: 3.4, h: 2.0 },

  // 12 staggered Czech hedgehogs across Omaha-style sandy beach
  { id: 'hh_1', kind: 'hedgehog', x: -88, z: -48, w: 2.3, d: 2.3, h: 1.28 },
  { id: 'hh_2', kind: 'hedgehog', x: -88, z: -12, w: 2.3, d: 2.3, h: 1.28 },
  { id: 'hh_3', kind: 'hedgehog', x: -88, z: 14, w: 2.3, d: 2.3, h: 1.28 },
  { id: 'hh_4', kind: 'hedgehog', x: -88, z: 50, w: 2.3, d: 2.3, h: 1.28 },
  { id: 'hh_5', kind: 'hedgehog', x: -68, z: -60, w: 2.3, d: 2.3, h: 1.28 },
  { id: 'hh_6', kind: 'hedgehog', x: -68, z: 60, w: 2.3, d: 2.3, h: 1.28 },
  { id: 'hh_7', kind: 'hedgehog', x: -48, z: -66, w: 2.3, d: 2.3, h: 1.28 },
  { id: 'hh_8', kind: 'hedgehog', x: -48, z: -20, w: 2.3, d: 2.3, h: 1.28 },
  { id: 'hh_9', kind: 'hedgehog', x: -48, z: 22, w: 2.3, d: 2.3, h: 1.28 },
  { id: 'hh_10', kind: 'hedgehog', x: -48, z: 66, w: 2.3, d: 2.3, h: 1.28 },
  { id: 'hh_11', kind: 'hedgehog', x: -24, z: -38, w: 2.3, d: 2.3, h: 1.28 },
  { id: 'hh_12', kind: 'hedgehog', x: -24, z: 38, w: 2.3, d: 2.3, h: 1.28 },

  // Burnt-out tank wrecks (2 beach, 2 inland)
  { id: 'n_brk_b1', kind: 'wreck', x: -72, z: -12, w: 5.4, d: 2.8, h: 1.95 },
  { id: 'n_brk_b2', kind: 'wreck', x: -48, z: 12, w: 5.4, d: 2.8, h: 1.95 },
  { id: 'n_brk_i1', kind: 'wreck', x: 40, z: -24, w: 5.4, d: 2.8, h: 1.95 },
  { id: 'n_brk_i2', kind: 'wreck', x: 40, z: 24, w: 5.4, d: 2.8, h: 1.95 },

  // Beach staging barricades, sandbags & supply crates (clear of Flag A center & crank throats)
  { id: 'n_bar_n', kind: 'barricade', x: -20, z: -56, w: 1.4, d: 4.2, h: 1.18 },
  { id: 'n_bar_c', kind: 'barricade', x: -20, z: -8, w: 1.4, d: 4.2, h: 1.18 },
  { id: 'n_bar_s', kind: 'barricade', x: -20, z: 72, w: 1.4, d: 4.2, h: 1.18 },
  { id: 'n_bar_a1', kind: 'barricade', x: -56, z: -12, w: 1.4, d: 4.0, h: 1.18 },
  { id: 'n_bar_a2', kind: 'barricade', x: -64, z: 12, w: 1.4, d: 4.0, h: 1.18 },
  { id: 'n_sb_b1', kind: 'sandbag', x: -18, z: -64, w: 1.1, d: 4.2, h: 1.12, destructible: true, maxHp: 140 },
  { id: 'n_sb_b2', kind: 'sandbag', x: -18, z: 10, w: 1.1, d: 4.2, h: 1.12, destructible: true, maxHp: 140 },
  { id: 'n_sb_b3', kind: 'sandbag', x: -18, z: 62, w: 1.1, d: 4.2, h: 1.12, destructible: true, maxHp: 140 },
  { id: 'n_sb_a1', kind: 'sandbag', x: -53, z: 3, w: 1.1, d: 4.6, h: 1.12, destructible: true, maxHp: 140 },
  { id: 'n_sb_c1', kind: 'sandbag', x: 56, z: -3, w: 1.1, d: 4.6, h: 1.12, destructible: true, maxHp: 140 },
  { id: 'n_sb_c2', kind: 'sandbag', x: 72, z: 4, w: 1.1, d: 4.6, h: 1.12, destructible: true, maxHp: 140 },
  { id: 'n_cr_1', kind: 'crate', x: -102, z: -22, w: 2.4, d: 2.0, h: 1.15, destructible: true, maxHp: 90 },
  { id: 'n_cr_2', kind: 'crate', x: -102, z: 22, w: 2.4, d: 2.0, h: 1.15, destructible: true, maxHp: 90 },
  { id: 'n_cr_3', kind: 'crate', x: -62, z: -18, w: 2.2, d: 2.2, h: 1.15, destructible: true, maxHp: 90 },
  { id: 'n_cr_4', kind: 'crate', x: 58, z: 8, w: 2.2, d: 2.2, h: 1.15, destructible: true, maxHp: 90 },
  { id: 'n_cr_5', kind: 'crate', x: 74, z: -8, w: 2.2, d: 2.2, h: 1.15, destructible: true, maxHp: 90 },
  { id: 'n_cr_6', kind: 'crate', x: 92, z: 0, w: 2.4, d: 2.0, h: 1.15, destructible: true, maxHp: 90 },

  // Inland Normandy village farmhouses, ruins, hedgerows & low walls (x > 34)
  { id: 'n_h1', kind: 'house_stone', x: 54, z: -26, w: 13, d: 10, h: 7.4 },
  { id: 'n_h2', kind: 'house_brick', x: 54, z: 26, w: 13, d: 10, h: 7.2 },
  { id: 'n_h3', kind: 'house_brick', x: 86, z: -28, w: 14, d: 12, h: 7.6 },
  { id: 'n_h4', kind: 'house_stone', x: 86, z: 28, w: 14, d: 12, h: 7.4 },
  { id: 'n_h5', kind: 'house_stone', x: 46, z: -68, w: 13, d: 11, h: 7.2 },
  { id: 'n_h6', kind: 'house_brick', x: 46, z: 68, w: 13, d: 11, h: 7.2 },
  { id: 'n_h7', kind: 'house_brick', x: 84, z: -64, w: 14, d: 12, h: 7.4 },
  { id: 'n_h8', kind: 'house_stone', x: 84, z: 64, w: 14, d: 12, h: 7.4 },
  { id: 'n_ruin_1', kind: 'ruin', x: 42, z: -10, w: 8, d: 7, h: 3.6 },
  { id: 'n_ruin_2', kind: 'ruin', x: 42, z: 10, w: 8, d: 7, h: 3.6 },
  { id: 'n_ruin_3', kind: 'ruin', x: 80, z: -8, w: 8, d: 7, h: 3.8 },
  { id: 'n_ruin_4', kind: 'ruin', x: 80, z: 8, w: 8, d: 7, h: 3.8 },
  { id: 'n_hd_1', kind: 'hedge', x: 38, z: -46, w: 16, d: 2.8, h: 2.2 },
  { id: 'n_hd_2', kind: 'hedge', x: 38, z: 46, w: 16, d: 2.8, h: 2.2 },
  { id: 'n_hd_3', kind: 'hedge', x: 66, z: -48, w: 18, d: 2.8, h: 2.2 },
  { id: 'n_hd_4', kind: 'hedge', x: 66, z: 48, w: 18, d: 2.8, h: 2.2 },
  { id: 'n_hd_5', kind: 'hedge', x: 96, z: -18, w: 2.8, d: 16, h: 2.2 },
  { id: 'n_hd_6', kind: 'hedge', x: 96, z: 18, w: 2.8, d: 16, h: 2.2 },
  { id: 'n_wl_1', kind: 'wall_low', x: 52, z: -6, w: 1.0, d: 7.5, h: 1.18 },
  { id: 'n_wl_2', kind: 'wall_low', x: 52, z: 6, w: 1.0, d: 7.5, h: 1.18 },
  { id: 'n_wl_3', kind: 'wall_low', x: 74, z: -16, w: 7.5, d: 1.0, h: 1.18 },
  { id: 'n_wl_4', kind: 'wall_low', x: 74, z: 16, w: 7.5, d: 1.0, h: 1.18 },
]);

export const NORMANDY_TREES = Object.freeze((() => {
  const list = [];
  let s = 19440607;
  const rnd = () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
  let guard = 0;
  while (list.length < 34 && guard < 400) {
    guard++;
    const x = 32 + rnd() * 94;
    const z = (rnd() * 2 - 1) * 120;
    if (Math.hypot(x - 64, z) < 15) continue;
    if (Math.hypot(x - 112, z) < 16) continue;
    if (Math.abs(z) < 9 && x < 105) continue;
    let blocked = false;
    for (const c of NORMANDY_COVERS) {
      if (Math.abs(x - c.x) < c.w * 0.5 + 3.8 && Math.abs(z - c.z) < c.d * 0.5 + 3.8) {
        blocked = true;
        break;
      }
    }
    if (blocked) continue;
    if (NORMANDY_DITCH_LINES.some((ln) => {
      const vx = ln.x1 - ln.x0;
      const vz = ln.z1 - ln.z0;
      const lenSq = vx * vx + vz * vz;
      const t = lenSq > 1e-6 ? Math.max(0, Math.min(1, ((x - ln.x0) * vx + (z - ln.z0) * vz) / lenSq)) : 0;
      return Math.hypot(x - (ln.x0 + vx * t), z - (ln.z0 + vz * t)) < ln.halfW + ln.rimW + 2.5;
    })) continue;
    list.push({ x: Number(x.toFixed(1)), z: Number(z.toFixed(1)), scale: Number((0.85 + rnd() * 0.55).toFixed(2)) });
  }
  return list;
})());

export function sampleNormandyTerrainHeight(x, z) {
  let shelfY = 0;
  if (x <= -122) {
    shelfY = -0.25 - Math.min(1.0, (-122 - x) / 18) * 0.95;
  } else if (x < -24) {
    const u = (x + 122) / 98;
    shelfY = -0.25 * (1 - u);
  } else if (x <= 16) {
    const u = (x + 24) / 40;
    shelfY = 1.25 * (u * u * (3 - 2 * u));
  } else {
    shelfY = 1.25;
  }
  let h = shelfY;
  // Gentle inland perimeter roll
  if (x > 20) {
    const edge = Math.max(0, Math.min(1, (Math.max(Math.abs(x), Math.abs(z)) - 92) / 36));
    if (edge > 0) {
      h += (Math.sin(x * 0.036) * Math.cos(z * 0.030) * 0.35 + Math.sin(z * 0.05) * 0.14) * edge;
    }
  }
  // Beach artillery shell craters
  for (const cr of NORMANDY_CRATERS) {
    const d = Math.hypot(x - cr.x, z - cr.z);
    if (d >= cr.r + 2.2) continue;
    if (d < cr.r) {
      const u = 1 - (d / cr.r);
      const s = u * u * (3 - 2 * u);
      const dep = shelfY - cr.depth * s;
      if (dep < h) h = dep;
    } else {
      const u = (d - cr.r) / 2.2;
      const rim = shelfY + cr.rimH * Math.sin(u * Math.PI);
      if (rim > h) h = rim;
    }
  }
  // Jump-free shallow inland communication ditches
  for (const ln of NORMANDY_DITCH_LINES) {
    const vx = ln.x1 - ln.x0;
    const vz = ln.z1 - ln.z0;
    const lenSq = vx * vx + vz * vz;
    const t = lenSq > 1e-6 ? Math.max(0, Math.min(1, ((x - ln.x0) * vx + (z - ln.z0) * vz) / lenSq)) : 0;
    const px = ln.x0 + vx * t;
    const pz = ln.z0 + vz * t;
    const d = Math.hypot(x - px, z - pz);
    const outer = ln.halfW + ln.rimW;
    if (d >= outer) continue;
    if (d < ln.halfW) {
      const u = 1 - (d / ln.halfW);
      const s = Math.sin(u * Math.PI * 0.5);
      const dep = shelfY - ln.depth * s;
      if (dep < h) h = dep;
    } else {
      const u = (d - ln.halfW) / ln.rimW;
      const rim = shelfY + ln.rimH * Math.sin(u * Math.PI);
      if (rim > h) h = rim;
    }
  }
  return h;
}

export const MAZE_FLAGS = Object.freeze([
  Object.freeze({ id: 'A', name: '西要塞中庭', x: -60, z: 0, radius: 10 }),
  Object.freeze({ id: 'B', name: '中央指令中庭', x: 0, z: 0, radius: 11 }),
  Object.freeze({ id: 'C', name: '東要塞中庭', x: 60, z: 0, radius: 10 }),
  Object.freeze({ id: 'D', name: '北弾薬庫中庭', x: 0, z: -60, radius: 10 }),
  Object.freeze({ id: 'E', name: '南格納庫中庭', x: 0, z: 60, radius: 10 }),
]);

export const MAZE_HQS = Object.freeze({
  blue: Object.freeze({ team: 'blue', name: 'Allies 西入口', x: -114, z: 0, radius: 12 }),
  red: Object.freeze({ team: 'red', name: 'Axis 東入口', x: 114, z: 0, radius: 12 }),
});

function buildBunkerMaze() {
  const cols = 19;
  const rows = 19;
  const cellSize = 10;
  const halfSpan = (cols * cellSize) * 0.5; // 95
  const T = 2.4;
  const H = 3.4;
  const nCells = cols * rows;
  const idx = (c, r) => r * cols + c;
  const cellCenter = (c, r) => ({
    x: (c - 9) * cellSize,
    z: (r - 9) * cellSize,
  });

  // 180-degree symmetric seedable PRNG
  let seed = 19441227;
  const rnd = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  // Adjacency bitmask: 1=N(-z), 2=E(+x), 4=S(+z), 8=W(-x)
  const adj = new Uint8Array(nCells);
  const openEdge = (c1, r1, c2, r2) => {
    const i1 = idx(c1, r1);
    const i2 = idx(c2, r2);
    if (c2 === c1 + 1 && r2 === r1) {
      adj[i1] |= 2;
      adj[i2] |= 8;
    } else if (c2 === c1 - 1 && r2 === r1) {
      adj[i1] |= 8;
      adj[i2] |= 2;
    } else if (r2 === r1 + 1 && c2 === c1) {
      adj[i1] |= 4;
      adj[i2] |= 1;
    } else if (r2 === r1 - 1 && c2 === c1) {
      adj[i1] |= 1;
      adj[i2] |= 4;
    }
  };

  // Union-Find for guaranteed 100% connectivity
  const parent = Int16Array.from({ length: nCells }, (_, i) => i);
  const find = (x) => {
    let r = x;
    while (parent[r] !== r) r = parent[r];
    while (parent[x] !== r) {
      const p = parent[x];
      parent[x] = r;
      x = p;
    }
    return r;
  };
  const unite = (a, b) => {
    const ra = find(a);
    const rb = find(b);
    if (ra === rb) return false;
    parent[rb] = ra;
    return true;
  };

  // 5 open 3x3 flag courtyards
  const courtyardCenters = [
    [3, 9],  // A
    [9, 9],  // B
    [15, 9], // C
    [9, 3],  // D
    [9, 15], // E
  ];
  const inCourtyard = (c, r) =>
    courtyardCenters.some(([cc, cr]) => Math.abs(c - cc) <= 1 && Math.abs(r - cr) <= 1);

  for (const [cc, cr] of courtyardCenters) {
    for (let r = cr - 1; r <= cr + 1; r++) {
      for (let c = cc - 1; c <= cc + 1; c++) {
        if (c < cc + 1) {
          openEdge(c, r, c + 1, r);
          unite(idx(c, r), idx(c + 1, r));
        }
        if (r < cr + 1) {
          openEdge(c, r, c, r + 1);
          unite(idx(c, r), idx(c, r + 1));
        }
      }
    }
  }

  // Protected direct flag-to-flag center edges (always stay closed to block straight sightlines)
  const edgeKey = (c1, r1, c2, r2) => {
    const a = idx(c1, r1);
    const b = idx(c2, r2);
    return a < b ? `${a}_${b}` : `${b}_${a}`;
  };
  const protectedEdges = new Set([
    edgeKey(6, 9, 7, 9),   // A <-> B
    edgeKey(11, 9, 12, 9), // B <-> C
    edgeKey(9, 6, 9, 7),   // B <-> D
    edgeKey(9, 11, 9, 12), // B <-> E
  ]);

  // Enumerate all internal edges with 180° mirror partner
  const edges = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      if (c + 1 < cols) edges.push([c, r, c + 1, r]);
      if (r + 1 < rows) edges.push([c, r, c, r + 1]);
    }
  }
  const shuffle = (arr) => {
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(rnd() * (i + 1));
      const tmp = arr[i];
      arr[i] = arr[j];
      arr[j] = tmp;
    }
  };
  shuffle(edges);

  const isOpen = (c1, r1, c2, r2) => {
    const i1 = idx(c1, r1);
    if (c2 === c1 + 1 && r2 === r1) return (adj[i1] & 2) !== 0;
    if (c2 === c1 - 1 && r2 === r1) return (adj[i1] & 8) !== 0;
    if (r2 === r1 + 1 && c2 === c1) return (adj[i1] & 4) !== 0;
    if (r2 === r1 - 1 && c2 === c1) return (adj[i1] & 1) !== 0;
    return false;
  };
  const openPair = (c1, r1, c2, r2) => {
    openEdge(c1, r1, c2, r2);
    unite(idx(c1, r1), idx(c2, r2));
    const mc1 = cols - 1 - c1;
    const mr1 = rows - 1 - r1;
    const mc2 = cols - 1 - c2;
    const mr2 = rows - 1 - r2;
    openEdge(mc1, mr1, mc2, mr2);
    unite(idx(mc1, mr1), idx(mc2, mr2));
  };

  // Phase 1: 180-degree symmetric spanning tree (connects 361/361 cells)
  for (const [c1, r1, c2, r2] of edges) {
    if (protectedEdges.has(edgeKey(c1, r1, c2, r2))) continue;
    const mc1 = cols - 1 - c1;
    const mr1 = rows - 1 - r1;
    const mc2 = cols - 1 - c2;
    const mr2 = rows - 1 - r2;
    if (protectedEdges.has(edgeKey(mc1, mr1, mc2, mr2))) continue;
    if (find(idx(c1, r1)) !== find(idx(c2, r2))) {
      openPair(c1, r1, c2, r2);
    }
  }
  // Safety pass in case any mirrored edge remained disconnected
  for (const [c1, r1, c2, r2] of edges) {
    if (protectedEdges.has(edgeKey(c1, r1, c2, r2))) continue;
    if (find(idx(c1, r1)) !== find(idx(c2, r2))) {
      openEdge(c1, r1, c2, r2);
      unite(idx(c1, r1), idx(c2, r2));
    }
  }

  // Helper: degree count of a cell
  const degree = (i) => {
    const m = adj[i];
    return ((m & 1) ? 1 : 0) + ((m & 2) ? 1 : 0) + ((m & 4) ? 1 : 0) + ((m & 8) ? 1 : 0);
  };

  // Helper: avoid creating 2x2 empty plazas outside courtyards during extra braiding
  const creates2x2 = (c1, r1, c2, r2) => {
    const horiz = c1 !== c2;
    const minC = Math.min(c1, c2);
    const minR = Math.min(r1, r2);
    const checks = horiz
      ? [[minC, minR - 1], [minC, minR]]
      : [[minC - 1, minR], [minC, minR]];
    for (const [sc, sr] of checks) {
      if (sc < 0 || sr < 0 || sc + 1 >= cols || sr + 1 >= rows) continue;
      if (inCourtyard(sc, sr) || inCourtyard(sc + 1, sr) || inCourtyard(sc, sr + 1) || inCourtyard(sc + 1, sr + 1)) continue;
      const top = isOpen(sc, sr, sc + 1, sr) || (minC === sc && minR === sr && horiz);
      const bot = isOpen(sc, sr + 1, sc + 1, sr + 1) || (minC === sc && minR === sr + 1 && horiz);
      const lft = isOpen(sc, sr, sc, sr + 1) || (minC === sc && minR === sr && !horiz);
      const rgt = isOpen(sc + 1, sr, sc + 1, sr + 1) || (minC === sc + 1 && minR === sr && !horiz);
      if (top && bot && lft && rgt) return true;
    }
    return false;
  };

  // Phase 2: Braid Pass 1 — eliminate every dead-end cell (degree 1) outside courtyards
  const dirs = [[0, -1], [1, 0], [0, 1], [-1, 0]];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      if (inCourtyard(c, r) || degree(idx(c, r)) > 1) continue;
      const cands = [];
      for (const [dc, dr] of dirs) {
        const nc = c + dc;
        const nr = r + dr;
        if (nc < 0 || nr < 0 || nc >= cols || nr >= rows) continue;
        if (isOpen(c, r, nc, nr)) continue;
        if (protectedEdges.has(edgeKey(c, r, nc, nr))) continue;
        const mc = cols - 1 - c;
        const mr = rows - 1 - r;
        const mnc = cols - 1 - nc;
        const mnr = rows - 1 - nr;
        if (protectedEdges.has(edgeKey(mc, mr, mnc, mnr))) continue;
        cands.push([nc, nr]);
      }
      if (cands.length > 0) {
        const pick = cands[Math.floor(rnd() * cands.length)];
        openPair(c, r, pick[0], pick[1]);
      }
    }
  }

  // Phase 3: Braid Pass 2 — open ~14% of remaining non-protected internal walls for flanking loops
  const closedRem = edges.filter(([c1, r1, c2, r2]) => !isOpen(c1, r1, c2, r2) && !protectedEdges.has(edgeKey(c1, r1, c2, r2)));
  const extraTarget = Math.floor(closedRem.length * 0.14);
  let opened = 0;
  for (const [c1, r1, c2, r2] of closedRem) {
    if (opened >= extraTarget) break;
    if (isOpen(c1, r1, c2, r2)) continue;
    const mc1 = cols - 1 - c1;
    const mr1 = rows - 1 - r1;
    const mc2 = cols - 1 - c2;
    const mr2 = rows - 1 - r2;
    if (protectedEdges.has(edgeKey(mc1, mr1, mc2, mr2))) continue;
    if (creates2x2(c1, r1, c2, r2) || creates2x2(mc1, mr1, mc2, mr2)) continue;
    openPair(c1, r1, c2, r2);
    opened += 2;
  }

  // Build wall segment matrices (1 = solid wall)
  const hWall = Array.from({ length: rows + 1 }, () => new Uint8Array(cols));
  const vWall = Array.from({ length: rows }, () => new Uint8Array(cols + 1));
  for (let c = 0; c < cols; c++) {
    hWall[0][c] = 1;
    hWall[rows][c] = 1;
  }
  for (let r = 0; r < rows; r++) {
    vWall[r][0] = 1;
    vWall[r][cols] = 1;
  }
  // Carve 6 HQ gates (West & East at rows 3, 9, 15 -> z = -60, 0, +60)
  const gateRows = [3, 9, 15];
  const gates = [];
  for (const gr of gateRows) {
    vWall[gr][0] = 0;
    vWall[gr][cols] = 0;
    const z = (gr - 9) * cellSize;
    gates.push({ side: -1, col: 0, row: gr, x: -halfSpan - 6, z, innerX: -90, innerZ: z });
    gates.push({ side: 1, col: cols - 1, row: gr, x: halfSpan + 6, z, innerX: 90, innerZ: z });
  }
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const i = idx(c, r);
      if (c + 1 < cols && (adj[i] & 2) === 0) vWall[r][c + 1] = 1;
      if (r + 1 < rows && (adj[i] & 4) === 0) hWall[r + 1][c] = 1;
    }
  }

  // Zero-overlap AABB wall merger: horizontal runs own corner vertices, vertical runs stop flush
  const hTouchesVertex = (vx, vz) =>
    (vx > 0 && hWall[vz][vx - 1] === 1) || (vx < cols && hWall[vz][vx] === 1);

  const covers = [];
  let wallIdx = 0;
  for (let r = 0; r <= rows; r++) {
    let c = 0;
    while (c < cols) {
      if (hWall[r][c] === 0) { c++; continue; }
      const cStart = c;
      while (c < cols && hWall[r][c] === 1) c++;
      const cEnd = c;
      const xMin = cStart * cellSize - halfSpan - T * 0.5;
      const xMax = cEnd * cellSize - halfSpan + T * 0.5;
      covers.push({
        id: `mz_h_${wallIdx++}`,
        kind: 'maze_wall',
        x: Number(((xMin + xMax) * 0.5).toFixed(2)),
        z: Number((r * cellSize - halfSpan).toFixed(2)),
        w: Number((xMax - xMin).toFixed(2)),
        d: T,
        h: H,
      });
    }
  }
  for (let c = 0; c <= cols; c++) {
    let r = 0;
    while (r < rows) {
      if (vWall[r][c] === 0) { r++; continue; }
      const rStart = r;
      r++;
      while (r < rows && vWall[r][c] === 1 && !hTouchesVertex(c, r)) r++;
      const rEnd = r;
      const zMin = rStart * cellSize - halfSpan + (hTouchesVertex(c, rStart) ? T * 0.5 : -T * 0.5);
      const zMax = rEnd * cellSize - halfSpan - (hTouchesVertex(c, rEnd) ? T * 0.5 : -T * 0.5);
      const d = Number((zMax - zMin).toFixed(2));
      if (d <= 0.05) continue;
      covers.push({
        id: `mz_v_${wallIdx++}`,
        kind: 'maze_wall',
        x: Number((c * cellSize - halfSpan).toFixed(2)),
        z: Number(((zMin + zMax) * 0.5).toFixed(2)),
        w: T,
        d,
        h: H,
      });
    }
  }

  // Central courtyard B tactical barricades
  for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
    covers.push({
      id: `mz_b_bar_${sx < 0 ? 'w' : 'e'}${sz < 0 ? 'n' : 's'}`,
      kind: 'barricade',
      x: sx * 6.5,
      z: sz * 6.5,
      w: 1.4,
      d: 3.4,
      h: 1.18,
    });
  }
  // Courtyards A, C, D, E destructible sandbags & crates
  for (const f of MAZE_FLAGS) {
    if (f.id === 'B') continue;
    covers.push(
      { id: `mz_sb_${f.id}_1`, kind: 'sandbag', x: f.x - 6.0, z: f.z - 6.0, w: 3.6, d: 1.0, h: 1.12, destructible: true, maxHp: 140 },
      { id: `mz_sb_${f.id}_2`, kind: 'sandbag', x: f.x + 6.0, z: f.z + 6.0, w: 3.6, d: 1.0, h: 1.12, destructible: true, maxHp: 140 },
      { id: `mz_cr_${f.id}_1`, kind: 'crate', x: f.x + 6.0, z: f.z - 6.0, w: 2.2, d: 2.2, h: 1.15, destructible: true, maxHp: 90 },
      { id: `mz_cr_${f.id}_2`, kind: 'crate', x: f.x - 6.0, z: f.z + 6.0, w: 2.2, d: 2.2, h: 1.15, destructible: true, maxHp: 90 },
    );
  }
  // Outer HQ staging yard cover (never blocks the 6 gates)
  for (const side of [-1, 1]) {
    const tag = side < 0 ? 'w' : 'e';
    covers.push(
      { id: `mz_hq_bar_${tag}n`, kind: 'barricade', x: side * 105, z: -30, w: 1.4, d: 4.4, h: 1.18 },
      { id: `mz_hq_bar_${tag}s`, kind: 'barricade', x: side * 105, z: 30, w: 1.4, d: 4.4, h: 1.18 },
      { id: `mz_hq_sb_${tag}n`, kind: 'sandbag', x: side * 103, z: -12, w: 1.1, d: 4.2, h: 1.12, destructible: true, maxHp: 140 },
      { id: `mz_hq_sb_${tag}s`, kind: 'sandbag', x: side * 103, z: 12, w: 1.1, d: 4.2, h: 1.12, destructible: true, maxHp: 140 },
    );
  }

  return {
    covers: Object.freeze(covers),
    nav: {
      cols,
      rows,
      cellSize,
      halfSpan,
      adj,
      gates: Object.freeze(gates),
      bfsCache: new Map(),
      idx,
      cellCenter,
    },
  };
}

const BUNKER_MAZE_DATA = buildBunkerMaze();
export const MAZE_COVERS = BUNKER_MAZE_DATA.covers;
export const MAZE_NAV = BUNKER_MAZE_DATA.nav;

export const MAZE_TREES = Object.freeze((() => {
  const list = [];
  let s = 19441228;
  const rnd = () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
  let guard = 0;
  while (list.length < 28 && guard < 400) {
    guard++;
    const x = (rnd() * 2 - 1) * 126;
    const z = (rnd() * 2 - 1) * 126;
    if (Math.max(Math.abs(x), Math.abs(z)) <= 104) continue;
    if (Math.hypot(x - (-114), z) < 16 || Math.hypot(x - 114, z) < 16) continue;
    if (Math.abs(z) < 8) continue;
    let blocked = false;
    for (const c of MAZE_COVERS) {
      if (Math.abs(x - c.x) < c.w * 0.5 + 3.8 && Math.abs(z - c.z) < c.d * 0.5 + 3.8) {
        blocked = true;
        break;
      }
    }
    if (blocked) continue;
    list.push({ x: Number(x.toFixed(1)), z: Number(z.toFixed(1)), scale: Number((0.85 + rnd() * 0.55).toFixed(2)) });
  }
  return list;
})());

export function getMazeNextWaypoint(fromX, fromZ, toX, toZ, soldierId = 0, mapId = ARMY_MAP_ID) {
  const map = getArmyMap(mapId);
  const nav = map.mazeNav;
  if (!nav) return { x: toX, z: toZ };
  const { cols, rows, cellSize, halfSpan, adj, gates, bfsCache, idx, cellCenter } = nav;
  const fromInside = Math.abs(fromX) < halfSpan && Math.abs(fromZ) < halfSpan;
  const toInside = Math.abs(toX) < halfSpan && Math.abs(toZ) < halfSpan;

  const pickGate = (px, pz, sidePref) => {
    let best = gates[0];
    let bestCost = Infinity;
    for (let i = 0; i < gates.length; i++) {
      const g = gates[i];
      if (sidePref !== 0 && g.side !== sidePref) continue;
      const spread = ((soldierId % 3) === (i % 3)) ? -18 : 0;
      const cost = Math.hypot(px - g.x, pz - g.z) + spread;
      if (cost < bestCost) { bestCost = cost; best = g; }
    }
    return best;
  };

  if (!fromInside && !toInside) return { x: toX, z: toZ };

  let dstC;
  let dstR;
  if (!fromInside && toInside) {
    const sidePref = fromX < -halfSpan ? -1 : (fromX > halfSpan ? 1 : 0);
    const g = pickGate(fromX, fromZ, sidePref);
    if (Math.abs(fromZ - g.z) > 2.8 || Math.abs(fromX - g.x) > 8.0) {
      return { x: g.x, z: g.z };
    }
    return { x: g.innerX, z: g.innerZ };
  }

  const srcC = Math.max(0, Math.min(cols - 1, Math.floor((fromX + halfSpan) / cellSize)));
  const srcR = Math.max(0, Math.min(rows - 1, Math.floor((fromZ + halfSpan) / cellSize)));
  const srcIdx = idx(srcC, srcR);

  if (fromInside && !toInside) {
    const sidePref = toX < -halfSpan ? -1 : (toX > halfSpan ? 1 : 0);
    const g = pickGate(toX, toZ, sidePref);
    if (srcC === g.col && srcR === g.row) return { x: toX, z: toZ };
    dstC = g.col;
    dstR = g.row;
  } else {
    dstC = Math.max(0, Math.min(cols - 1, Math.floor((toX + halfSpan) / cellSize)));
    dstR = Math.max(0, Math.min(rows - 1, Math.floor((toZ + halfSpan) / cellSize)));
    if (srcIdx === idx(dstC, dstR)) return { x: toX, z: toZ };
  }

  const dstIdx = idx(dstC, dstR);
  let nextHop = bfsCache.get(dstIdx);
  if (!nextHop) {
    nextHop = new Int16Array(cols * rows).fill(-1);
    nextHop[dstIdx] = dstIdx;
    const queue = [dstIdx];
    let qh = 0;
    while (qh < queue.length) {
      const cur = queue[qh++];
      const cc = cur % cols;
      const cr = (cur - cc) / cols;
      const mask = adj[cur];
      if ((mask & 1) && cr > 0) {
        const nb = cur - cols;
        if (nextHop[nb] === -1) { nextHop[nb] = cur; queue.push(nb); }
      }
      if ((mask & 2) && cc + 1 < cols) {
        const nb = cur + 1;
        if (nextHop[nb] === -1) { nextHop[nb] = cur; queue.push(nb); }
      }
      if ((mask & 4) && cr + 1 < rows) {
        const nb = cur + cols;
        if (nextHop[nb] === -1) { nextHop[nb] = cur; queue.push(nb); }
      }
      if ((mask & 8) && cc > 0) {
        const nb = cur - 1;
        if (nextHop[nb] === -1) { nextHop[nb] = cur; queue.push(nb); }
      }
    }
    bfsCache.set(dstIdx, nextHop);
  }

  const hop1 = nextHop[srcIdx];
  if (hop1 === -1) return { x: toX, z: toZ };
  let targetIdx = hop1;
  // 1-step collinear lookahead for smooth sprinting down straight corridors
  const h1c = hop1 % cols;
  const h1r = (hop1 - h1c) / cols;
  const hop2 = nextHop[hop1];
  if (hop2 !== -1 && hop2 !== hop1) {
    const h2c = hop2 % cols;
    const h2r = (hop2 - h2c) / cols;
    if ((h1c - srcC === h2c - h1c) && (h1r - srcR === h2r - h1r)) {
      targetIdx = hop2;
    }
  }
  const tc = targetIdx % cols;
  const tr = (targetIdx - tc) / cols;
  return cellCenter(tc, tr);
}

export function sampleMazeTerrainHeight(x, z) {
  const edge = Math.max(0, Math.min(1, (Math.max(Math.abs(x), Math.abs(z)) - 102) / 30));
  if (edge <= 0) return 0;
  return (Math.sin(x * 0.036) * Math.cos(z * 0.032) * 0.42 + Math.sin(z * 0.05) * 0.16) * edge;
}

// --- Compact 6v6 Map 1: 修道院の中庭 (abbey_courtyard) ---
export const ABBEY_FLAGS = Object.freeze([
  Object.freeze({ id: 'A', name: '北礼拝堂', x: 0, z: -38, radius: 9 }),
  Object.freeze({ id: 'B', name: '修道院の中庭', x: 0, z: 0, radius: 10 }),
  Object.freeze({ id: 'C', name: '南墓地', x: 0, z: 38, radius: 9 }),
]);
export const ABBEY_HQS = Object.freeze({
  blue: Object.freeze({ team: 'blue', name: 'Allies 西門', x: -62, z: 0, radius: 10 }),
  red: Object.freeze({ team: 'red', name: 'Axis 東門', x: 62, z: 0, radius: 10 }),
});
export const ABBEY_COVERS = Object.freeze([
  // Abbey church (north) & stone crypt (south)
  { id: 'ab_church', kind: 'church', x: 0, z: -58, w: 15, d: 14, h: 10.5 },
  { id: 'ab_crypt', kind: 'house_stone', x: 0, z: 58, w: 16, d: 9, h: 6.4 },
  // West & East abbey wings blocking direct HQ<->B spawn sniping
  { id: 'ab_wing_w', kind: 'house_stone', x: -34, z: 0, w: 9, d: 16, h: 7.4 },
  { id: 'ab_wing_e', kind: 'house_stone', x: 34, z: 0, w: 9, d: 16, h: 7.4 },
  // Mid ruins breaking straight A<->B<->C sightlines
  { id: 'ab_mid_n', kind: 'ruin', x: 0, z: -22, w: 12, d: 5.5, h: 4.6 },
  { id: 'ab_mid_s', kind: 'ruin', x: 0, z: 22, w: 12, d: 5.5, h: 4.6 },
  // 4 cloister corner ruins framing Central B
  { id: 'ab_cl_nw', kind: 'ruin', x: -18, z: -16, w: 7, d: 6, h: 4.8 },
  { id: 'ab_cl_ne', kind: 'ruin', x: 18, z: -16, w: 7, d: 6, h: 4.8 },
  { id: 'ab_cl_sw', kind: 'ruin', x: -18, z: 16, w: 7, d: 6, h: 4.8 },
  { id: 'ab_cl_se', kind: 'ruin', x: 18, z: 16, w: 7, d: 6, h: 4.8 },
  // 4 outer corner ruins & 4 flank gatehouses
  { id: 'ab_out_nw', kind: 'ruin', x: -28, z: -42, w: 8, d: 7, h: 4.2 },
  { id: 'ab_out_ne', kind: 'ruin', x: 28, z: -42, w: 8, d: 7, h: 4.2 },
  { id: 'ab_out_sw', kind: 'ruin', x: -28, z: 42, w: 8, d: 7, h: 4.2 },
  { id: 'ab_out_se', kind: 'ruin', x: 28, z: 42, w: 8, d: 7, h: 4.2 },
  { id: 'ab_gh_nw', kind: 'house_stone', x: -46, z: -26, w: 10, d: 9, h: 7.0 },
  { id: 'ab_gh_ne', kind: 'house_stone', x: 46, z: -26, w: 10, d: 9, h: 7.0 },
  { id: 'ab_gh_sw', kind: 'house_stone', x: -46, z: 26, w: 10, d: 9, h: 7.0 },
  { id: 'ab_gh_se', kind: 'house_stone', x: 46, z: 26, w: 10, d: 9, h: 7.0 },
  // Waist-high cloister stone walls & barricades
  { id: 'ab_wl_bn', kind: 'wall_low', x: 0, z: -11, w: 6.5, d: 1.0, h: 1.18 },
  { id: 'ab_wl_bs', kind: 'wall_low', x: 0, z: 11, w: 6.5, d: 1.0, h: 1.18 },
  { id: 'ab_wl_an', kind: 'wall_low', x: -12, z: -38, w: 1.0, d: 7.0, h: 1.18 },
  { id: 'ab_wl_ae', kind: 'wall_low', x: 12, z: -38, w: 1.0, d: 7.0, h: 1.18 },
  { id: 'ab_wl_cw', kind: 'wall_low', x: -12, z: 38, w: 1.0, d: 7.0, h: 1.18 },
  { id: 'ab_wl_ce', kind: 'wall_low', x: 12, z: 38, w: 1.0, d: 7.0, h: 1.18 },
  { id: 'ab_wl_ow', kind: 'wall_low', x: -20, z: -32, w: 5.5, d: 1.0, h: 1.18 },
  { id: 'ab_wl_oe', kind: 'wall_low', x: 20, z: 32, w: 5.5, d: 1.0, h: 1.18 },
  { id: 'ab_bar_w', kind: 'barricade', x: -46, z: 0, w: 1.4, d: 4.2, h: 1.18 },
  { id: 'ab_bar_e', kind: 'barricade', x: 46, z: 0, w: 1.4, d: 4.2, h: 1.18 },
  // Destructible sandbags & supply crates around A/B/C
  { id: 'ab_sb_b1', kind: 'sandbag', x: -9, z: 0, w: 1.1, d: 4.4, h: 1.12, destructible: true, maxHp: 140 },
  { id: 'ab_sb_b2', kind: 'sandbag', x: 9, z: 0, w: 1.1, d: 4.4, h: 1.12, destructible: true, maxHp: 140 },
  { id: 'ab_sb_a1', kind: 'sandbag', x: 0, z: -45, w: 4.4, d: 1.1, h: 1.12, destructible: true, maxHp: 140 },
  { id: 'ab_sb_c1', kind: 'sandbag', x: 0, z: 45, w: 4.4, d: 1.1, h: 1.12, destructible: true, maxHp: 140 },
  { id: 'ab_cr_1', kind: 'crate', x: -6, z: -6, w: 2.2, d: 2.2, h: 1.15, destructible: true, maxHp: 90 },
  { id: 'ab_cr_2', kind: 'crate', x: 6, z: 6, w: 2.2, d: 2.2, h: 1.15, destructible: true, maxHp: 90 },
  { id: 'ab_cr_3', kind: 'crate', x: -6, z: -33, w: 2.2, d: 2.2, h: 1.15, destructible: true, maxHp: 90 },
  { id: 'ab_cr_4', kind: 'crate', x: 6, z: 33, w: 2.2, d: 2.2, h: 1.15, destructible: true, maxHp: 90 },
]);
export const ABBEY_TREES = Object.freeze((() => {
  const list = [];
  let s = 19440801;
  const rnd = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
  let guard = 0;
  while (list.length < 22 && guard < 300) {
    guard++;
    const x = (rnd() * 2 - 1) * 70;
    const z = (rnd() * 2 - 1) * 70;
    if (Math.max(Math.abs(x), Math.abs(z)) <= 56) continue;
    if (Math.hypot(x + 62, z) < 12 || Math.hypot(x - 62, z) < 12) continue;
    if (ABBEY_COVERS.some((c) => Math.abs(x - c.x) < c.w * 0.5 + 3.2 && Math.abs(z - c.z) < c.d * 0.5 + 3.2)) continue;
    list.push({ x: Number(x.toFixed(1)), z: Number(z.toFixed(1)), scale: Number((0.85 + rnd() * 0.45).toFixed(2)) });
  }
  return list;
})());
function sampleAbbeyTerrainHeight(x, z) {
  const edge = Math.max(0, Math.min(1, (Math.max(Math.abs(x), Math.abs(z)) - 60) / 20));
  if (edge <= 0) return 0;
  return (Math.sin(x * 0.05) * Math.cos(z * 0.045) * 0.36 + Math.sin(z * 0.07) * 0.14) * edge;
}

// --- Compact 6v6 Map 2: ボカージュの交差点 (bocage_crossroads) ---
export const BOCAGE_FLAGS = Object.freeze([
  Object.freeze({ id: 'A', name: '北の納屋', x: 0, z: -40, radius: 9 }),
  Object.freeze({ id: 'B', name: '十字路', x: 0, z: 0, radius: 10 }),
  Object.freeze({ id: 'C', name: '南の果樹園', x: 0, z: 40, radius: 9 }),
]);
export const BOCAGE_HQS = Object.freeze({
  blue: Object.freeze({ team: 'blue', name: 'Allies 西農道', x: -64, z: 0, radius: 10 }),
  red: Object.freeze({ team: 'red', name: 'Axis 東農道', x: 64, z: 0, radius: 10 }),
});
export const BOCAGE_DITCH_LINES = Object.freeze([
  Object.freeze({ x0: -16, z0: -24, x1: -16, z1: -10, halfW: 1.95, depth: 0.68, rimH: 0.50, rimW: 1.65 }),
  Object.freeze({ x0: 16, z0: -24, x1: 16, z1: -10, halfW: 1.95, depth: 0.68, rimH: 0.50, rimW: 1.65 }),
  Object.freeze({ x0: -16, z0: 10, x1: -16, z1: 24, halfW: 1.95, depth: 0.68, rimH: 0.50, rimW: 1.65 }),
  Object.freeze({ x0: 16, z0: 10, x1: 16, z1: 24, halfW: 1.95, depth: 0.68, rimH: 0.50, rimW: 1.65 }),
]);
export const BOCAGE_CRATERS = Object.freeze([
  Object.freeze({ x: -28, z: -26, r: 4.8, depth: 0.66, rimH: 0.36 }),
  Object.freeze({ x: 28, z: -26, r: 4.8, depth: 0.66, rimH: 0.36 }),
  Object.freeze({ x: -28, z: 26, r: 4.8, depth: 0.66, rimH: 0.36 }),
  Object.freeze({ x: 28, z: 26, r: 4.8, depth: 0.66, rimH: 0.36 }),
]);
export const BOCAGE_COVERS = Object.freeze([
  // Crossroads wrecks, barricades & sandbags around Flag B (0,0)
  { id: 'bc_brk_w', kind: 'wreck', x: -7, z: 5, w: 5.2, d: 2.7, h: 1.95 },
  { id: 'bc_brk_e', kind: 'wreck', x: 7, z: -5, w: 5.2, d: 2.7, h: 1.95 },
  { id: 'bc_bar_n', kind: 'barricade', x: 0, z: -13, w: 4.2, d: 1.4, h: 1.18 },
  { id: 'bc_bar_s', kind: 'barricade', x: 0, z: 13, w: 4.2, d: 1.4, h: 1.18 },
  { id: 'bc_sb_w', kind: 'sandbag', x: -11, z: -5, w: 1.1, d: 4.2, h: 1.12, destructible: true, maxHp: 140 },
  { id: 'bc_sb_e', kind: 'sandbag', x: 11, z: 5, w: 1.1, d: 4.2, h: 1.12, destructible: true, maxHp: 140 },
  // Staggered Normandy bocage hedgerows breaking direct A<->B<->C and HQ<->B sightlines
  { id: 'bc_hd_bn', kind: 'hedge', x: -3, z: -24, w: 14, d: 2.8, h: 2.3 },
  { id: 'bc_hd_bs', kind: 'hedge', x: 3, z: 24, w: 14, d: 2.8, h: 2.3 },
  { id: 'bc_hd_nw', kind: 'hedge', x: -36, z: -14, w: 14, d: 2.8, h: 2.3 },
  { id: 'bc_hd_ne', kind: 'hedge', x: 36, z: -14, w: 14, d: 2.8, h: 2.3 },
  { id: 'bc_hd_sw', kind: 'hedge', x: -36, z: 14, w: 14, d: 2.8, h: 2.3 },
  { id: 'bc_hd_se', kind: 'hedge', x: 36, z: 14, w: 14, d: 2.8, h: 2.3 },
  { id: 'bc_hd_nw2', kind: 'hedge', x: -36, z: -42, w: 14, d: 2.8, h: 2.3 },
  { id: 'bc_hd_ne2', kind: 'hedge', x: 36, z: -42, w: 14, d: 2.8, h: 2.3 },
  { id: 'bc_hd_sw2', kind: 'hedge', x: -36, z: 42, w: 14, d: 2.8, h: 2.3 },
  { id: 'bc_hd_se2', kind: 'hedge', x: 36, z: 42, w: 14, d: 2.8, h: 2.3 },
  { id: 'bc_hd_hqw', kind: 'hedge', x: -46, z: 0, w: 3.0, d: 14, h: 2.3 },
  { id: 'bc_hd_hqe', kind: 'hedge', x: 46, z: 0, w: 3.0, d: 14, h: 2.3 },
  // North barns, south farmhouses & outer ruins
  { id: 'bc_barn_nw', kind: 'house_brick', x: -14, z: -52, w: 11, d: 8.5, h: 6.8 },
  { id: 'bc_barn_ne', kind: 'house_stone', x: 14, z: -52, w: 11, d: 8.5, h: 6.8 },
  { id: 'bc_farm_sw', kind: 'house_stone', x: -14, z: 52, w: 11, d: 8.5, h: 6.8 },
  { id: 'bc_farm_se', kind: 'house_brick', x: 14, z: 52, w: 11, d: 8.5, h: 6.8 },
  { id: 'bc_rn_nw', kind: 'ruin', x: -30, z: -54, w: 7, d: 6, h: 3.6 },
  { id: 'bc_rn_ne', kind: 'ruin', x: 30, z: -54, w: 7, d: 6, h: 3.6 },
  { id: 'bc_rn_sw', kind: 'ruin', x: -30, z: 54, w: 7, d: 6, h: 3.6 },
  { id: 'bc_rn_se', kind: 'ruin', x: 30, z: 54, w: 7, d: 6, h: 3.6 },
  { id: 'bc_rn_mw', kind: 'ruin', x: -48, z: -28, w: 7, d: 6, h: 3.8 },
  { id: 'bc_rn_me', kind: 'ruin', x: 48, z: 28, w: 7, d: 6, h: 3.8 },
  // Low stone pasture walls & destructible crates/sandbags
  { id: 'bc_wl_aw', kind: 'wall_low', x: -9, z: -38, w: 1.0, d: 7.0, h: 1.18 },
  { id: 'bc_wl_ae', kind: 'wall_low', x: 9, z: -38, w: 1.0, d: 7.0, h: 1.18 },
  { id: 'bc_wl_cw', kind: 'wall_low', x: -9, z: 38, w: 1.0, d: 7.0, h: 1.18 },
  { id: 'bc_wl_ce', kind: 'wall_low', x: 9, z: 38, w: 1.0, d: 7.0, h: 1.18 },
  { id: 'bc_sb_a', kind: 'sandbag', x: 0, z: -47, w: 4.4, d: 1.1, h: 1.12, destructible: true, maxHp: 140 },
  { id: 'bc_sb_c', kind: 'sandbag', x: 0, z: 47, w: 4.4, d: 1.1, h: 1.12, destructible: true, maxHp: 140 },
  { id: 'bc_cr_1', kind: 'crate', x: -5, z: -35, w: 2.2, d: 2.2, h: 1.15, destructible: true, maxHp: 90 },
  { id: 'bc_cr_2', kind: 'crate', x: 5, z: 35, w: 2.2, d: 2.2, h: 1.15, destructible: true, maxHp: 90 },
]);
export const BOCAGE_TREES = Object.freeze((() => {
  const list = [];
  let s = 19440802;
  const rnd = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
  let guard = 0;
  while (list.length < 28 && guard < 360) {
    guard++;
    const x = (rnd() * 2 - 1) * 72;
    const z = (rnd() * 2 - 1) * 72;
    if (Math.abs(x) < 7 || Math.abs(z) < 7) continue;
    if (Math.hypot(x + 64, z) < 12 || Math.hypot(x - 64, z) < 12) continue;
    if (BOCAGE_FLAGS.some((f) => Math.hypot(x - f.x, z - f.z) < 11)) continue;
    if (BOCAGE_CRATERS.some((cr) => Math.hypot(x - cr.x, z - cr.z) < cr.r + 3.0)) continue;
    if (BOCAGE_DITCH_LINES.some((ln) => {
      const vx = ln.x1 - ln.x0; const vz = ln.z1 - ln.z0;
      const t = Math.max(0, Math.min(1, ((x - ln.x0) * vx + (z - ln.z0) * vz) / (vx * vx + vz * vz)));
      return Math.hypot(x - (ln.x0 + vx * t), z - (ln.z0 + vz * t)) < ln.halfW + ln.rimW + 2.2;
    })) continue;
    if (BOCAGE_COVERS.some((c) => Math.abs(x - c.x) < c.w * 0.5 + 3.2 && Math.abs(z - c.z) < c.d * 0.5 + 3.2)) continue;
    list.push({ x: Number(x.toFixed(1)), z: Number(z.toFixed(1)), scale: Number((0.85 + rnd() * 0.45).toFixed(2)) });
  }
  return list;
})());
function sampleBocageTerrainHeight(x, z) {
  let h = 0;
  const edge = Math.max(0, Math.min(1, (Math.max(Math.abs(x), Math.abs(z)) - 60) / 22));
  if (edge > 0) {
    h += (Math.sin(x * 0.048) * Math.cos(z * 0.042) * 0.42 + Math.sin(z * 0.07) * 0.16) * edge;
  }
  for (const cr of BOCAGE_CRATERS) {
    const d = Math.hypot(x - cr.x, z - cr.z);
    if (d >= cr.r + 2.2) continue;
    if (d < cr.r) {
      const u = 1 - (d / cr.r);
      const dep = -cr.depth * (u * u * (3 - 2 * u));
      if (dep < h) h = dep;
    } else {
      const rim = cr.rimH * Math.sin(((d - cr.r) / 2.2) * Math.PI);
      if (rim > h) h = rim;
    }
  }
  for (const ln of BOCAGE_DITCH_LINES) {
    const vx = ln.x1 - ln.x0; const vz = ln.z1 - ln.z0;
    const t = Math.max(0, Math.min(1, ((x - ln.x0) * vx + (z - ln.z0) * vz) / (vx * vx + vz * vz)));
    const d = Math.hypot(x - (ln.x0 + vx * t), z - (ln.z0 + vz * t));
    const outer = ln.halfW + ln.rimW;
    if (d >= outer) continue;
    if (d < ln.halfW) {
      const dep = -ln.depth * Math.sin((1 - d / ln.halfW) * Math.PI * 0.5);
      if (dep < h) h = dep;
    } else {
      const rim = ln.rimH * Math.sin(((d - ln.halfW) / ln.rimW) * Math.PI);
      if (rim > h) h = rim;
    }
  }
  return h;
}

// --- Compact 6v6 Map 3: 箱庭の砂場 (toy_sandbox) ---
export const SANDBOX_FLAGS = Object.freeze([
  Object.freeze({ id: 'A', name: '北の砂山', x: 0, z: -34, radius: 9 }),
  Object.freeze({ id: 'B', name: '積み木の砦', x: 0, z: 0, radius: 10 }),
  Object.freeze({ id: 'C', name: '南のバケツ跡', x: 0, z: 34, radius: 9 }),
]);
export const SANDBOX_HQS = Object.freeze({
  blue: Object.freeze({ team: 'blue', name: 'Allies 西枠', x: -56, z: 0, radius: 9 }),
  red: Object.freeze({ team: 'red', name: 'Axis 東枠', x: 56, z: 0, radius: 9 }),
});
export const SANDBOX_CRATERS = Object.freeze([
  Object.freeze({ x: -22, z: -18, r: 4.4, depth: 0.56, rimH: 0.28 }),
  Object.freeze({ x: 22, z: -18, r: 4.4, depth: 0.56, rimH: 0.28 }),
  Object.freeze({ x: -22, z: 18, r: 4.4, depth: 0.56, rimH: 0.28 }),
  Object.freeze({ x: 22, z: 18, r: 4.4, depth: 0.56, rimH: 0.28 }),
]);
export const SANDBOX_COVERS = Object.freeze([
  // Timber sandbox frame perimeter (flush corners, zero overlap)
  { id: 'sbx_f_n', kind: 'sandbox_frame', x: 0, z: -68, w: 139, d: 3.0, h: 3.2 },
  { id: 'sbx_f_s', kind: 'sandbox_frame', x: 0, z: 68, w: 139, d: 3.0, h: 3.2 },
  { id: 'sbx_f_w', kind: 'sandbox_frame', x: -68, z: 0, w: 3.0, d: 133, h: 3.2 },
  { id: 'sbx_f_e', kind: 'sandbox_frame', x: 68, z: 0, w: 3.0, d: 133, h: 3.2 },
  // Central wooden toy-block fort framing B (0,0) + sightline-blocking bridge blocks
  { id: 'sbx_bk_nw', kind: 'toy_block', x: -11, z: -11, w: 5.5, d: 5.5, h: 4.6, color: 0xb94d3b },
  { id: 'sbx_bk_ne', kind: 'toy_block', x: 11, z: -11, w: 5.5, d: 5.5, h: 4.6, color: 0x3b6ea0 },
  { id: 'sbx_bk_sw', kind: 'toy_block', x: -11, z: 11, w: 5.5, d: 5.5, h: 4.6, color: 0xc29c3d },
  { id: 'sbx_bk_se', kind: 'toy_block', x: 11, z: 11, w: 5.5, d: 5.5, h: 4.6, color: 0x4d7a4a },
  { id: 'sbx_bk_bn', kind: 'toy_block', x: 0, z: -19, w: 11, d: 4.5, h: 3.6, color: 0xd0a76a },
  { id: 'sbx_bk_bs', kind: 'toy_block', x: 0, z: 19, w: 11, d: 4.5, h: 3.6, color: 0xd0a76a },
  // West & East toy-block towers blocking HQ<->B spawn sniping
  { id: 'sbx_bk_w', kind: 'toy_block', x: -42, z: 0, w: 6.5, d: 11, h: 4.6, color: 0x3b6ea0 },
  { id: 'sbx_bk_e', kind: 'toy_block', x: 42, z: 0, w: 6.5, d: 11, h: 4.6, color: 0xb94d3b },
  { id: 'sbx_bk_mw1', kind: 'toy_block', x: -30, z: -10, w: 6.5, d: 6.0, h: 4.4, color: 0xc29c3d },
  { id: 'sbx_bk_mw2', kind: 'toy_block', x: -30, z: 10, w: 6.5, d: 6.0, h: 4.4, color: 0x4d7a4a },
  { id: 'sbx_bk_me1', kind: 'toy_block', x: 30, z: -10, w: 6.5, d: 6.0, h: 4.4, color: 0x4d7a4a },
  { id: 'sbx_bk_me2', kind: 'toy_block', x: 30, z: 10, w: 6.5, d: 6.0, h: 4.4, color: 0xc29c3d },
  { id: 'sbx_bk_cnw', kind: 'toy_block', x: -28, z: -36, w: 7.0, d: 6.0, h: 4.2, color: 0xd0a76a },
  { id: 'sbx_bk_cne', kind: 'toy_block', x: 28, z: -36, w: 7.0, d: 6.0, h: 4.2, color: 0xb94d3b },
  { id: 'sbx_bk_csw', kind: 'toy_block', x: -28, z: 36, w: 7.0, d: 6.0, h: 4.2, color: 0x3b6ea0 },
  { id: 'sbx_bk_cse', kind: 'toy_block', x: 28, z: 36, w: 7.0, d: 6.0, h: 4.2, color: 0xd0a76a },
  { id: 'sbx_bk_onw', kind: 'toy_block', x: -46, z: -32, w: 7.5, d: 6.5, h: 4.6, color: 0x4d7a4a },
  { id: 'sbx_bk_one', kind: 'toy_block', x: 46, z: -32, w: 7.5, d: 6.5, h: 4.6, color: 0xc29c3d },
  { id: 'sbx_bk_osw', kind: 'toy_block', x: -46, z: 32, w: 7.5, d: 6.5, h: 4.6, color: 0xc29c3d },
  { id: 'sbx_bk_ose', kind: 'toy_block', x: 46, z: 32, w: 7.5, d: 6.5, h: 4.6, color: 0x4d7a4a },
  // 4 overturned giant vintage sand-castle buckets
  { id: 'sbx_buc_nw', kind: 'toy_bucket', x: -16, z: -42, w: 5.2, d: 5.2, h: 4.2, color: 0xb94d3b },
  { id: 'sbx_buc_ne', kind: 'toy_bucket', x: 16, z: -42, w: 5.2, d: 5.2, h: 4.2, color: 0x3b6ea0 },
  { id: 'sbx_buc_sw', kind: 'toy_bucket', x: -16, z: 42, w: 5.2, d: 5.2, h: 4.2, color: 0xc29c3d },
  { id: 'sbx_buc_se', kind: 'toy_bucket', x: 16, z: 42, w: 5.2, d: 5.2, h: 4.2, color: 0x4d7a4a },
  // Waist-high wooden domino walls
  { id: 'sbx_dom_w', kind: 'toy_domino', x: -16, z: 0, w: 1.2, d: 5.2, h: 1.22 },
  { id: 'sbx_dom_e', kind: 'toy_domino', x: 16, z: 0, w: 1.2, d: 5.2, h: 1.22 },
  { id: 'sbx_dom_n', kind: 'toy_domino', x: -8, z: -28, w: 5.0, d: 1.2, h: 1.22 },
  { id: 'sbx_dom_s', kind: 'toy_domino', x: 8, z: 28, w: 5.0, d: 1.2, h: 1.22 },
  // Destructible sandbags & supply crates
  { id: 'sbx_sb_b1', kind: 'sandbag', x: -4, z: -7, w: 4.0, d: 1.1, h: 1.12, destructible: true, maxHp: 140 },
  { id: 'sbx_sb_b2', kind: 'sandbag', x: 4, z: 7, w: 4.0, d: 1.1, h: 1.12, destructible: true, maxHp: 140 },
  { id: 'sbx_sb_a', kind: 'sandbag', x: 0, z: -41, w: 4.4, d: 1.1, h: 1.12, destructible: true, maxHp: 140 },
  { id: 'sbx_sb_c', kind: 'sandbag', x: 0, z: 41, w: 4.4, d: 1.1, h: 1.12, destructible: true, maxHp: 140 },
  { id: 'sbx_cr_1', kind: 'crate', x: -6, z: -36, w: 2.2, d: 2.2, h: 1.15, destructible: true, maxHp: 90 },
  { id: 'sbx_cr_2', kind: 'crate', x: 6, z: 36, w: 2.2, d: 2.2, h: 1.15, destructible: true, maxHp: 90 },
]);
export const SANDBOX_TREES = Object.freeze((() => {
  const list = [];
  let s = 19440805;
  const rnd = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
  let guard = 0;
  while (list.length < 22 && guard < 300) {
    guard++;
    const x = (rnd() * 2 - 1) * 116;
    const z = (rnd() * 2 - 1) * 116;
    if (Math.max(Math.abs(x), Math.abs(z)) <= 78) continue;
    list.push({ x: Number(x.toFixed(1)), z: Number(z.toFixed(1)), scale: Number((1.15 + rnd() * 0.55).toFixed(2)) });
  }
  return list;
})());
function sampleSandboxTerrainHeight(x, z) {
  let h = 0;
  // Gentle sculpted play-sand mounds under North A (0,-34) & South C (0,34)
  for (const mz of [-34, 34]) {
    const d = Math.hypot(x, z - mz);
    if (d < 15) {
      const u = 1 - d / 15;
      h = Math.max(h, 0.90 * (u * u * (3 - 2 * u)));
    }
  }
  // Scooped sand craters
  for (const cr of SANDBOX_CRATERS) {
    const d = Math.hypot(x - cr.x, z - cr.z);
    if (d >= cr.r + 2.0) continue;
    if (d < cr.r) {
      const u = 1 - d / cr.r;
      const dep = -cr.depth * (u * u * (3 - 2 * u));
      if (dep < h) h = dep;
    } else {
      const rim = cr.rimH * Math.sin(((d - cr.r) / 2.0) * Math.PI);
      if (rim > h) h = rim;
    }
  }
  return h;
}

export function getArmyTerrainBaseHeight(x, z, mapId = ARMY_MAP_ID) {
  const id = mapId && typeof mapId === 'object' ? mapId.id : mapId;
  if (id === 'arnhem_station') {
    return sampleArnhemTerrainHeight(x, z);
  }
  if (id === 'normandy_beach') {
    return sampleNormandyTerrainHeight(x, z);
  }
  if (id === 'bunker_maze') {
    return sampleMazeTerrainHeight(x, z);
  }
  if (id === 'abbey_courtyard') {
    return sampleAbbeyTerrainHeight(x, z);
  }
  if (id === 'bocage_crossroads') {
    return sampleBocageTerrainHeight(x, z);
  }
  if (id === 'toy_sandbox') {
    return sampleSandboxTerrainHeight(x, z);
  }
  return sampleRamelleTerrainHeight(x, z);
}

export function getBridgeDeckY(b, x) {
  const ax = Math.abs(x - b.x);
  const halfL = b.length * 0.5;
  if (ax >= halfL) return 0;
  const flatHalf = b.flatHalfL ?? (halfL * 0.62);
  if (ax <= flatHalf) return b.deckY;
  const u = (halfL - ax) / Math.max(0.01, halfL - flatHalf);
  const s = u * u * (3 - 2 * u);
  return b.deckY * s;
}

export function getArmyGroundHeight(x, z, trenches = null, mapId = ARMY_MAP_ID) {
  const map = getArmyMap(mapId);
  const br = map.hasCanal ? getBridgeAt(x, z, 0.1, map) : null;
  if (br) {
    return Math.max(getArmyTerrainBaseHeight(x, z, map), getBridgeDeckY(br, x));
  }
  return getArmyTerrainBaseHeight(x, z, map) + getArmyTrenchPitOffset(x, z, trenches);
}

export function getArmyCoverHp(coverStates, id, mapId = ARMY_MAP_ID) {
  const map = getArmyMap(mapId);
  const c = map.coverById[id] || ARMY_COVER_BY_ID[id];
  if (!c || !c.destructible) return Infinity;
  if (!coverStates) return c.maxHp;
  if (coverStates instanceof Map) {
    const v = coverStates.get(id);
    return v != null ? v : c.maxHp;
  }
  return coverStates[id] != null ? coverStates[id] : c.maxHp;
}

export function isArmyCoverAlive(cover, coverStates, mapId = ARMY_MAP_ID) {
  if (!cover?.destructible) return true;
  return getArmyCoverHp(coverStates, cover.id, mapId) > 0;
}

export function resolveSoldierCollision(pos, radius = 0.45, coverStates = null, trenches = null, sandbags = null, mapId = ARMY_MAP_ID) {
  const map = getArmyMap(mapId);
  // 1. Clamp inside circular/square boundary
  const maxCoord = map.boundary ?? ARMY_BOUNDARY;
  const minX = map.minX ?? -maxCoord;
  if (pos.x < minX) pos.x = minX;
  if (pos.x > maxCoord) pos.x = maxCoord;
  if (pos.z < -maxCoord) pos.z = -maxCoord;
  if (pos.z > maxCoord) pos.z = maxCoord;

  // 2. Canal water bank & bridge parapet push-out (canal maps only)
  if (map.hasCanal) {
    if (!isOnArmyBridge(pos.x, pos.z, 0.15, map)) {
      const minBankX = ARMY_CANAL.halfWidth + radius;
      if (Math.abs(pos.x - ARMY_CANAL.centerX) < minBankX) {
        const sign = pos.x >= ARMY_CANAL.centerX ? 1 : -1;
        pos.x = ARMY_CANAL.centerX + sign * minBankX;
      }
    }
    for (const b of map.bridges) {
      const isMain = b.id === 'br_main';
      const halfW = b.width * 0.5;
      const railHalfL = getBridgeRailHalfL(b);
      const railInset = isMain ? 0.28 : 0.18;
      const railHalfD = (isMain ? 0.30 : 0.16) + radius;
      const railHalfX = railHalfL + radius;
      for (const s of [-1, 1]) {
        const rz = b.z + s * (halfW - railInset);
        const dx = pos.x - b.x;
        const dz = pos.z - rz;
        if (Math.abs(dx) < railHalfX && Math.abs(dz) < railHalfD) {
          const px = railHalfX - Math.abs(dx);
          const pz = railHalfD - Math.abs(dz);
          if (px < pz) pos.x = b.x + (dx >= 0 ? railHalfX : -railHalfX);
          else pos.z = rz + (dz >= 0 ? railHalfD : -railHalfD);
        }
      }
    }
  }

  // 3. Axis-aligned solid cover push-out
  for (const c of map.covers) {
    if (!isArmyCoverAlive(c, coverStates, map)) continue;
    const hw = c.w * 0.5 + radius;
    const hd = c.d * 0.5 + radius;
    const dx = pos.x - c.x;
    const dz = pos.z - c.z;
    if (Math.abs(dx) < hw && Math.abs(dz) < hd) {
      const px = hw - Math.abs(dx);
      const pz = hd - Math.abs(dz);
      if (px < pz) pos.x = c.x + (dx >= 0 ? hw : -hw);
      else pos.z = c.z + (dz >= 0 ? hd : -hd);
    }
  }

  // 3b. Dug-in field trench front earthen berm push-out (pit interior stays freely enterable)
  if (Array.isArray(trenches)) {
    for (const tr of trenches) {
      if (tr.hp != null && tr.hp <= 0) continue;
      const p = getArmyTrenchParapetBox(tr);
      const hw = p.hw + radius;
      const hd = p.hd + radius;
      const dx = pos.x - p.x;
      const dz = pos.z - p.z;
      if (Math.abs(dx) < hw && Math.abs(dz) < hd) {
        const px = hw - Math.abs(dx);
        const pz = hd - Math.abs(dz);
        if (px < pz) pos.x = p.x + (dx >= 0 ? hw : -hw);
        else pos.z = p.z + (dz >= 0 ? hd : -hd);
      }
    }
  }

  // 3c. Deployable sandbag barricade push-out
  if (Array.isArray(sandbags)) {
    for (const sb of sandbags) {
      if (sb.hp != null && sb.hp <= 0) continue;
      const b = getArmySandbagBox(sb);
      const hw = b.hw + radius;
      const hd = b.hd + radius;
      const dx = pos.x - b.x;
      const dz = pos.z - b.z;
      if (Math.abs(dx) < hw && Math.abs(dz) < hd) {
        const px = hw - Math.abs(dx);
        const pz = hd - Math.abs(dz);
        if (px < pz) pos.x = b.x + (dx >= 0 ? hw : -hw);
        else pos.z = b.z + (dz >= 0 ? hd : -hd);
      }
    }
  }

  pos.y = getArmyGroundHeight(pos.x, pos.z, trenches, map);
  return pos;
}

function rayAabbIntersect(p0, p1, minX, maxX, minY, maxY, minZ, maxZ) {
  const dx = p1.x - p0.x;
  const dy = p1.y - p0.y;
  const dz = p1.z - p0.z;
  let tMin = 0;
  let tMax = 1;

  if (Math.abs(dx) < 1e-8) {
    if (p0.x < minX || p0.x > maxX) return null;
  } else {
    let t1 = (minX - p0.x) / dx;
    let t2 = (maxX - p0.x) / dx;
    if (t1 > t2) [t1, t2] = [t2, t1];
    tMin = Math.max(tMin, t1);
    tMax = Math.min(tMax, t2);
    if (tMin > tMax) return null;
  }

  if (Math.abs(dy) < 1e-8) {
    if (p0.y < minY || p0.y > maxY) return null;
  } else {
    let t1 = (minY - p0.y) / dy;
    let t2 = (maxY - p0.y) / dy;
    if (t1 > t2) [t1, t2] = [t2, t1];
    tMin = Math.max(tMin, t1);
    tMax = Math.min(tMax, t2);
    if (tMin > tMax) return null;
  }

  if (Math.abs(dz) < 1e-8) {
    if (p0.z < minZ || p0.z > maxZ) return null;
  } else {
    let t1 = (minZ - p0.z) / dz;
    let t2 = (maxZ - p0.z) / dz;
    if (t1 > t2) [t1, t2] = [t2, t1];
    tMin = Math.max(tMin, t1);
    tMax = Math.min(tMax, t2);
    if (tMin > tMax) return null;
  }

  return tMin >= 0 && tMin <= 1 ? tMin : null;
}

// Precomputed solid static raycast colliders matching contoured rendered geometry in armyRenderer.js
export const ARMY_BRIDGE_COLLIDERS = Object.freeze((() => {
  const list = [];
  for (const b of ARMY_BRIDGES) {
    const isMain = b.id === 'br_main';
    const halfL = b.length * 0.5;
    const flatHalf = b.flatHalfL ?? (halfL * 0.62);
    const halfW = b.width * 0.5;
    const deckThick = isMain ? 0.72 : 0.36;

    // Central flat bridge deck
    list.push(Object.freeze({
      id: `${b.id}_deck_flat`,
      minX: b.x - flatHalf, maxX: b.x + flatHalf,
      minY: b.deckY - deckThick, maxY: b.deckY,
      minZ: b.z - halfW, maxZ: b.z + halfW,
    }));

    // Sloped approach ramp deck colliders (stay flush/below the contoured surface)
    const rampSteps = 4;
    const rampLen = halfL - flatHalf;
    for (const side of [-1, 1]) {
      for (let i = 0; i < rampSteps; i++) {
        const innerDist = flatHalf + (i / rampSteps) * rampLen;
        const outerDist = flatHalf + ((i + 1) / rampSteps) * rampLen;
        const maxY = getBridgeDeckY(b, b.x + side * outerDist);
        if (maxY <= 0.08) continue;
        const xA = b.x + side * innerDist;
        const xB = b.x + side * outerDist;
        list.push(Object.freeze({
          id: `${b.id}_ramp_${side < 0 ? 'w' : 'e'}_${i}`,
          minX: Math.min(xA, xB), maxX: Math.max(xA, xB),
          minY: -0.35, maxY,
          minZ: b.z - halfW, maxZ: b.z + halfW,
        }));
      }
    }

    if (isMain) {
      // Central flat stone side parapet walls + coping
      for (const s of [-1, 1]) {
        const zCenter = b.z + s * (halfW - 0.28);
        list.push(Object.freeze({
          id: `${b.id}_rail_${s < 0 ? 'n' : 's'}`,
          minX: b.x - flatHalf, maxX: b.x + flatHalf,
          minY: b.deckY, maxY: b.deckY + 0.90,
          minZ: zCenter - 0.35, maxZ: zCenter + 0.35,
        }));
        // Tapered wing-wall parapet colliders along both approaches
        const wallSteps = 3;
        const wallEnd = getBridgeRailHalfL(b);
        const wallSpan = wallEnd - flatHalf;
        for (const side of [-1, 1]) {
          for (let i = 0; i < wallSteps; i++) {
            const innerDist = flatHalf + (i / wallSteps) * wallSpan;
            const outerDist = flatHalf + ((i + 1) / wallSteps) * wallSpan;
            const yOuter = getBridgeDeckY(b, b.x + side * outerDist);
            const xA = b.x + side * innerDist;
            const xB = b.x + side * outerDist;
            list.push(Object.freeze({
              id: `${b.id}_wing_${side < 0 ? 'w' : 'e'}_${s < 0 ? 'n' : 's'}_${i}`,
              minX: Math.min(xA, xB), maxX: Math.max(xA, xB),
              minY: yOuter - 0.1, maxY: yOuter + 0.65,
              minZ: zCenter - 0.35, maxZ: zCenter + 0.35,
            }));
          }
        }
      }
      // Stone bridge piers
      for (const px of [-6.8, 6.8]) {
        list.push(Object.freeze({
          id: `${b.id}_pier_${px < 0 ? 'w' : 'e'}`,
          minX: b.x + px - 1.1, maxX: b.x + px + 1.1,
          minY: -2.4, maxY: b.deckY,
          minZ: b.z - halfW - 0.3, maxZ: b.z + halfW + 0.3,
        }));
      }
    }
  }
  return list;
})());

export const ARMY_TREE_COLLIDERS = Object.freeze(ARMY_TREES.map((tr, i) => {
  const baseY = sampleRamelleTerrainHeight(tr.x, tr.z);
  const halfR = 0.40 * tr.scale;
  return Object.freeze({
    id: `tree_${i}`,
    minX: tr.x - halfR, maxX: tr.x + halfR,
    minY: baseY - 0.2, maxY: baseY + 5.2 * tr.scale,
    minZ: tr.z - halfR, maxZ: tr.z + halfR,
  });
}));

export const ARNHEM_TREE_COLLIDERS = Object.freeze(ARNHEM_TREES.map((tr, i) => {
  const baseY = sampleArnhemTerrainHeight(tr.x, tr.z);
  const halfR = 0.40 * tr.scale;
  return Object.freeze({
    id: `a_tree_${i}`,
    minX: tr.x - halfR, maxX: tr.x + halfR,
    minY: baseY - 0.2, maxY: baseY + 5.2 * tr.scale,
    minZ: tr.z - halfR, maxZ: tr.z + halfR,
  });
}));

export const NORMANDY_TREE_COLLIDERS = Object.freeze(NORMANDY_TREES.map((tr, i) => {
  const baseY = sampleNormandyTerrainHeight(tr.x, tr.z);
  const halfR = 0.40 * tr.scale;
  return Object.freeze({
    id: `n_tree_${i}`,
    minX: tr.x - halfR, maxX: tr.x + halfR,
    minY: baseY - 0.2, maxY: baseY + 5.2 * tr.scale,
    minZ: tr.z - halfR, maxZ: tr.z + halfR,
  });
}));

export const MAZE_TREE_COLLIDERS = Object.freeze(MAZE_TREES.map((tr, i) => {
  const baseY = sampleMazeTerrainHeight(tr.x, tr.z);
  const halfR = 0.40 * tr.scale;
  return Object.freeze({
    id: `m_tree_${i}`,
    minX: tr.x - halfR, maxX: tr.x + halfR,
    minY: baseY - 0.2, maxY: baseY + 5.2 * tr.scale,
    minZ: tr.z - halfR, maxZ: tr.z + halfR,
  });
}));

export const ABBEY_TREE_COLLIDERS = Object.freeze(ABBEY_TREES.map((tr, i) => {
  const baseY = sampleAbbeyTerrainHeight(tr.x, tr.z);
  const halfR = 0.40 * tr.scale;
  return Object.freeze({ id: `ab_tree_${i}`, minX: tr.x - halfR, maxX: tr.x + halfR, minY: baseY - 0.2, maxY: baseY + 5.2 * tr.scale, minZ: tr.z - halfR, maxZ: tr.z + halfR });
}));

export const BOCAGE_TREE_COLLIDERS = Object.freeze(BOCAGE_TREES.map((tr, i) => {
  const baseY = sampleBocageTerrainHeight(tr.x, tr.z);
  const halfR = 0.40 * tr.scale;
  return Object.freeze({ id: `bc_tree_${i}`, minX: tr.x - halfR, maxX: tr.x + halfR, minY: baseY - 0.2, maxY: baseY + 5.2 * tr.scale, minZ: tr.z - halfR, maxZ: tr.z + halfR });
}));

export const SANDBOX_TREE_COLLIDERS = Object.freeze(SANDBOX_TREES.map((tr, i) => {
  const baseY = sampleSandboxTerrainHeight(tr.x, tr.z);
  const halfR = 0.40 * tr.scale;
  return Object.freeze({ id: `sbx_tree_${i}`, minX: tr.x - halfR, maxX: tr.x + halfR, minY: baseY - 0.2, maxY: baseY + 5.2 * tr.scale, minZ: tr.z - halfR, maxZ: tr.z + halfR });
}));

export const ARMY_MAPS = Object.freeze({
  ramelle_bridge: Object.freeze({
    id: 'ramelle_bridge',
    name: ARMY_MAP_NAME,
    shortName: '運河にかかる橋',
    hasCanal: true,
    canal: ARMY_CANAL,
    bridges: ARMY_BRIDGES,
    bridgeColliders: ARMY_BRIDGE_COLLIDERS,
    flags: ARMY_FLAGS,
    hqs: ARMY_HQS,
    pillboxRoofs: ARMY_PILLBOX_ROOFS,
    covers: ARMY_COVERS,
    coverById: ARMY_COVER_BY_ID,
    trees: ARMY_TREES,
    treeColliders: ARMY_TREE_COLLIDERS,
    craters: Object.freeze([]),
    ditchLines: Object.freeze([]),
    railTracks: Object.freeze([]),
    seawallCranks: Object.freeze([]),
    smokeWrecks: Object.freeze([{ x: -24, z: 9 }, { x: 24, z: -9 }]),
    fogHex: 0xa5b0b4,
  }),
  arnhem_station: Object.freeze({
    id: 'arnhem_station',
    name: '廃墟の駅前広場',
    shortName: '廃墟の駅前広場',
    hasCanal: false,
    canal: null,
    bridges: Object.freeze([]),
    bridgeColliders: Object.freeze([]),
    flags: ARNHEM_FLAGS,
    hqs: ARNHEM_HQS,
    pillboxRoofs: Object.freeze([]),
    covers: ARNHEM_COVERS,
    coverById: Object.freeze(Object.fromEntries(ARNHEM_COVERS.map((c) => [c.id, c]))),
    trees: ARNHEM_TREES,
    treeColliders: ARNHEM_TREE_COLLIDERS,
    craters: ARNHEM_CRATERS,
    ditchLines: ARNHEM_DITCH_LINES,
    railTracks: ARNHEM_RAIL_TRACKS,
    seawallCranks: Object.freeze([]),
    smokeWrecks: Object.freeze([{ x: -9, z: 2.5 }, { x: 9, z: -2.5 }, { x: -44, z: -70 }, { x: 44, z: 78 }]),
    fogHex: 0xa3adb0,
  }),
  normandy_beach: Object.freeze({
    id: 'normandy_beach',
    name: '上陸戦',
    shortName: '上陸戦',
    hasCanal: false,
    canal: null,
    beachLineX: 0,
    seaEdgeX: -122,
    minX: -121,
    bridges: Object.freeze([]),
    bridgeColliders: Object.freeze([]),
    flags: NORMANDY_FLAGS,
    hqs: NORMANDY_HQS,
    pillboxRoofs: NORMANDY_PILLBOX_ROOFS,
    covers: NORMANDY_COVERS,
    coverById: Object.freeze(Object.fromEntries(NORMANDY_COVERS.map((c) => [c.id, c]))),
    trees: NORMANDY_TREES,
    treeColliders: NORMANDY_TREE_COLLIDERS,
    craters: NORMANDY_CRATERS,
    ditchLines: NORMANDY_DITCH_LINES,
    railTracks: Object.freeze([]),
    seawallCranks: NORMANDY_SEAWALL_CRANKS,
    smokeWrecks: Object.freeze([{ x: -72, z: -12 }, { x: -48, z: 12 }, { x: 40, z: -24 }, { x: 40, z: 24 }]),
    fogHex: 0xadb8bc,
  }),
  bunker_maze: Object.freeze({
    id: 'bunker_maze',
    name: '要塞の迷宮',
    shortName: '要塞の迷宮',
    hasCanal: false,
    canal: null,
    concreteCoreHalf: 96,
    mazeNav: MAZE_NAV,
    bridges: Object.freeze([]),
    bridgeColliders: Object.freeze([]),
    flags: MAZE_FLAGS,
    hqs: MAZE_HQS,
    pillboxRoofs: Object.freeze([]),
    covers: MAZE_COVERS,
    coverById: Object.freeze(Object.fromEntries(MAZE_COVERS.map((c) => [c.id, c]))),
    trees: MAZE_TREES,
    treeColliders: MAZE_TREE_COLLIDERS,
    craters: Object.freeze([]),
    ditchLines: Object.freeze([]),
    railTracks: Object.freeze([]),
    seawallCranks: Object.freeze([]),
    smokeWrecks: Object.freeze([]),
    fogHex: 0x9aa4a9,
  }),
  abbey_courtyard: Object.freeze({
    id: 'abbey_courtyard',
    name: '修道院の中庭',
    shortName: '修道院の中庭',
    boundary: 72,
    mapHalf: 78,
    hasCanal: false,
    canal: null,
    bridges: Object.freeze([]),
    bridgeColliders: Object.freeze([]),
    flags: ABBEY_FLAGS,
    hqs: ABBEY_HQS,
    pillboxRoofs: Object.freeze([]),
    covers: ABBEY_COVERS,
    coverById: Object.freeze(Object.fromEntries(ABBEY_COVERS.map((c) => [c.id, c]))),
    trees: ABBEY_TREES,
    treeColliders: ABBEY_TREE_COLLIDERS,
    craters: Object.freeze([]),
    ditchLines: Object.freeze([]),
    railTracks: Object.freeze([]),
    seawallCranks: Object.freeze([]),
    smokeWrecks: Object.freeze([]),
    fogHex: 0xa4adb0,
  }),
  bocage_crossroads: Object.freeze({
    id: 'bocage_crossroads',
    name: 'ボカージュの交差点',
    shortName: 'ボカージュの交差点',
    boundary: 74,
    mapHalf: 80,
    hasCanal: false,
    canal: null,
    bridges: Object.freeze([]),
    bridgeColliders: Object.freeze([]),
    flags: BOCAGE_FLAGS,
    hqs: BOCAGE_HQS,
    pillboxRoofs: Object.freeze([]),
    covers: BOCAGE_COVERS,
    coverById: Object.freeze(Object.fromEntries(BOCAGE_COVERS.map((c) => [c.id, c]))),
    trees: BOCAGE_TREES,
    treeColliders: BOCAGE_TREE_COLLIDERS,
    craters: BOCAGE_CRATERS,
    ditchLines: BOCAGE_DITCH_LINES,
    railTracks: Object.freeze([]),
    seawallCranks: Object.freeze([]),
    smokeWrecks: Object.freeze([{ x: -7, z: 5 }, { x: 7, z: -5 }]),
    fogHex: 0xa6b2ad,
  }),
  toy_sandbox: Object.freeze({
    id: 'toy_sandbox',
    name: '箱庭の砂場',
    shortName: '箱庭の砂場',
    boundary: 66,
    mapHalf: 74,
    sandboxHalf: 68,
    hasCanal: false,
    canal: null,
    bridges: Object.freeze([]),
    bridgeColliders: Object.freeze([]),
    flags: SANDBOX_FLAGS,
    hqs: SANDBOX_HQS,
    pillboxRoofs: Object.freeze([]),
    covers: SANDBOX_COVERS,
    coverById: Object.freeze(Object.fromEntries(SANDBOX_COVERS.map((c) => [c.id, c]))),
    trees: SANDBOX_TREES,
    treeColliders: SANDBOX_TREE_COLLIDERS,
    craters: SANDBOX_CRATERS,
    ditchLines: Object.freeze([]),
    railTracks: Object.freeze([]),
    seawallCranks: Object.freeze([]),
    smokeWrecks: Object.freeze([]),
    fogHex: 0xb7c4c9,
  }),
});

export const ARMY_MAP_LIST = Object.freeze([
  ARMY_MAPS.ramelle_bridge,
  ARMY_MAPS.arnhem_station,
  ARMY_MAPS.normandy_beach,
  ARMY_MAPS.bunker_maze,
  ARMY_MAPS.abbey_courtyard,
  ARMY_MAPS.bocage_crossroads,
  ARMY_MAPS.toy_sandbox,
]);

export function normalizeArmyMapId(mapId) {
  return typeof mapId === 'string' && Object.prototype.hasOwnProperty.call(ARMY_MAPS, mapId)
    ? mapId
    : 'ramelle_bridge';
}

export function getArmyMap(mapId) {
  if (mapId && typeof mapId === 'object' && mapId.id && ARMY_MAPS[mapId.id]) return mapId;
  return ARMY_MAPS[normalizeArmyMapId(mapId)];
}

function raycastArmyTerrain(p0, p1, maxT = 1.0, mapId = ARMY_MAP_ID) {
  const map = getArmyMap(mapId);
  // Fast exit: max meadow/inland ditch rim terrain height is < 2.6m
  if (Math.min(p0.y, p1.y) > 2.6) return null;
  const dx = p1.x - p0.x;
  const dy = p1.y - p0.y;
  const dz = p1.z - p0.z;
  const segLen = Math.hypot(dx, dy, dz);
  if (segLen < 0.2) return null;

  const hasFineRelief = map.ditchLines.length > 0 || map.craters.length > 0;
  const stepSize = hasFineRelief ? 0.40 : 3.0;
  const steps = Math.max(4, Math.min(96, Math.ceil((segLen * maxT) / stepSize)));
  let prevT = 0.02;
  for (let i = 1; i <= steps; i++) {
    const t = Math.min(maxT, (i / steps) * maxT);
    if (t <= prevT) continue;
    const x = p0.x + dx * t;
    const y = p0.y + dy * t;
    const z = p0.z + dz * t;
    const groundY = getArmyTerrainBaseHeight(x, z, map);
    if (y <= groundY - 0.02) {
      let lo = prevT;
      let hi = t;
      for (let it = 0; it < 4; it++) {
        const mid = (lo + hi) * 0.5;
        const mx = p0.x + dx * mid;
        const my = p0.y + dy * mid;
        const mz = p0.z + dz * mid;
        if (my <= getArmyTerrainBaseHeight(mx, mz, map) - 0.02) hi = mid;
        else lo = mid;
      }
      return { t: hi, cover: null, kind: 'terrain' };
    }
    prevT = t;
  }
  return null;
}

export function raycastArmyCover(p0, p1, coverStates = null, trenches = null, sandbags = null, mapId = ARMY_MAP_ID) {
  const map = getArmyMap(mapId);
  const segMinX = Math.min(p0.x, p1.x);
  const segMaxX = Math.max(p0.x, p1.x);
  const segMinZ = Math.min(p0.z, p1.z);
  const segMaxZ = Math.max(p0.z, p1.z);
  let best = null;

  for (const c of map.covers) {
    if (!isArmyCoverAlive(c, coverStates, map)) continue;
    const minX = c.x - c.w * 0.5;
    const maxX = c.x + c.w * 0.5;
    if (segMaxX < minX || segMinX > maxX) continue;
    const minZ = c.z - c.d * 0.5;
    const maxZ = c.z + c.d * 0.5;
    if (segMaxZ < minZ || segMinZ > maxZ) continue;

    const baseY = getArmyTerrainBaseHeight(c.x, c.z, map);
    // Low sandbags on bridges sit on top of the bridge deck
    const br = map.hasCanal ? getBridgeAt(c.x, c.z, 0.5, map) : null;
    const groundY = br ? br.deckY : baseY;
    const minY = groundY - 0.2;
    const extraH = c.kind === 'wreck' ? 0.20 : (c.kind === 'hedge' ? 0.25 : 0);
    const t = rayAabbIntersect(p0, p1, minX, maxX, minY, groundY + c.h + extraH, minZ, maxZ);
    if (t !== null && (!best || t < best.t)) {
      best = { t, cover: c, kind: 'cover' };
    }
  }
  // Pillbox roofs also block plunging shots from above
  for (const rf of map.pillboxRoofs) {
    const minX = rf.x - rf.w * 0.5;
    const maxX = rf.x + rf.w * 0.5;
    if (segMaxX < minX || segMinX > maxX) continue;
    const minZ = rf.z - rf.d * 0.5;
    const maxZ = rf.z + rf.d * 0.5;
    if (segMaxZ < minZ || segMinZ > maxZ) continue;
    const t = rayAabbIntersect(p0, p1, minX, maxX, rf.y, rf.y + rf.h, minZ, maxZ);
    if (t !== null && (!best || t < best.t)) {
      best = { t, cover: rf, kind: 'roof' };
    }
  }
  // Bridges (decks, stone parapets & piers)
  for (const bc of map.bridgeColliders) {
    if (segMaxX < bc.minX || segMinX > bc.maxX || segMaxZ < bc.minZ || segMinZ > bc.maxZ) continue;
    const t = rayAabbIntersect(p0, p1, bc.minX, bc.maxX, bc.minY, bc.maxY, bc.minZ, bc.maxZ);
    if (t !== null && (!best || t < best.t)) {
      best = { t, cover: bc, kind: 'bridge' };
    }
  }
  // Solid tree trunks
  for (const tc of map.treeColliders) {
    if (segMaxX < tc.minX || segMinX > tc.maxX || segMaxZ < tc.minZ || segMinZ > tc.maxZ) continue;
    const t = rayAabbIntersect(p0, p1, tc.minX, tc.maxX, tc.minY, tc.maxY, tc.minZ, tc.maxZ);
    if (t !== null && (!best || t < best.t)) {
      best = { t, cover: tc, kind: 'tree' };
    }
  }
  // Field trench front earthen berms
  if (Array.isArray(trenches)) {
    for (const tr of trenches) {
      if (tr.hp != null && tr.hp <= 0) continue;
      const p = getArmyTrenchParapetBox(tr);
      if (segMaxX < p.minX || segMinX > p.maxX || segMaxZ < p.minZ || segMinZ > p.maxZ) continue;
      const t = rayAabbIntersect(p0, p1, p.minX, p.maxX, p.minY, p.maxY, p.minZ, p.maxZ);
      if (t !== null && (!best || t < best.t)) {
        best = { t, cover: tr, kind: 'trench' };
      }
    }
  }
  // Deployable sandbag barricades
  if (Array.isArray(sandbags)) {
    for (const sb of sandbags) {
      if (sb.hp != null && sb.hp <= 0) continue;
      const b = getArmySandbagBox(sb);
      if (segMaxX < b.minX || segMinX > b.maxX || segMaxZ < b.minZ || segMinZ > b.maxZ) continue;
      const t = rayAabbIntersect(p0, p1, b.minX, b.maxX, b.minY, b.maxY, b.minZ, b.maxZ);
      if (t !== null && (!best || t < best.t)) {
        best = { t, cover: sb, kind: 'sandbag' };
      }
    }
  }
  // Terrain ground elevation occlusion
  const terrHit = raycastArmyTerrain(p0, p1, best ? best.t : 1.0, map);
  if (terrHit && (!best || terrHit.t < best.t)) {
    best = terrHit;
  }
  return best;
}

export function hasArmyLineOfSight(p0, p1, coverStates = null, trenches = null, sandbags = null, mapId = ARMY_MAP_ID) {
  return raycastArmyCover(p0, p1, coverStates, trenches, sandbags, mapId) === null;
}

export const ARMY_MORTAR_MIN_RANGE = 15;
export const ARMY_MORTAR_MAX_RANGE = 160;

export function raycastArmyMortarTarget(origin, dir, coverStates = null, trenches = null, sandbags = null, mapId = ARMY_MAP_ID) {
  const map = getArmyMap(mapId);
  const p1 = {
    x: origin.x + dir.x * ARMY_MORTAR_MAX_RANGE,
    y: origin.y + dir.y * ARMY_MORTAR_MAX_RANGE,
    z: origin.z + dir.z * ARMY_MORTAR_MAX_RANGE,
  };
  let t = null;
  const hit = raycastArmyCover(origin, p1, coverStates, trenches, sandbags, map);
  if (hit) {
    t = hit.t;
  } else if (dir.y < -0.015) {
    const tPlane = (0 - origin.y) / (dir.y * ARMY_MORTAR_MAX_RANGE);
    if (tPlane > 0 && tPlane <= 1) t = tPlane;
  }
  if (t === null) {
    return { valid: false, reason: 'sky', dist: 0, x: 0, y: 0, z: 0 };
  }
  const hx = origin.x + (p1.x - origin.x) * t;
  const hz = origin.z + (p1.z - origin.z) * t;
  const dist = Math.hypot(hx - origin.x, hz - origin.z);
  const gy = getArmyGroundHeight(hx, hz, trenches, map);
  const bound = map.boundary ?? ARMY_BOUNDARY;
  if (Math.abs(hx) > bound || Math.abs(hz) > bound) {
    return { valid: false, reason: 'out_of_bounds', dist, x: hx, y: gy, z: hz };
  }
  if (dist < ARMY_MORTAR_MIN_RANGE) {
    return { valid: false, reason: 'too_close', dist, x: hx, y: gy, z: hz };
  }
  return { valid: true, reason: 'ok', dist, x: hx, y: gy, z: hz };
}

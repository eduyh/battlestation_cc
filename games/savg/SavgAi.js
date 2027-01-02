// Deterministic BFS-routed tactical CQB AI for BATTLE STATION : SAVG.
// Pure ES module with zero DOM/Three.js dependencies.
import {
  SAVG_FLAGS,
  SAVG_HALF_X,
  SAVG_HALF_Z,
  hasSavgLineOfSight,
  isPointBlockedByCover,
} from './savgField.js';
import { SAVG_SIM_DT, SAVG_WEAPONS, getSavgEyeHeight, wrapYaw } from './SavgWorld.js';

const CELL = 2.0;
const GRID_W = Math.ceil((SAVG_HALF_X * 2) / CELL);
const GRID_H = Math.ceil((SAVG_HALF_Z * 2) / CELL);

let walkGrid = null;
const aiMemory = new Map();

function buildWalkGrid() {
  if (walkGrid) return walkGrid;
  walkGrid = new Uint8Array(GRID_W * GRID_H);
  for (let gz = 0; gz < GRID_H; gz++) {
    const wz = -SAVG_HALF_Z + (gz + 0.5) * CELL;
    for (let gx = 0; gx < GRID_W; gx++) {
      const wx = -SAVG_HALF_X + (gx + 0.5) * CELL;
      walkGrid[gz * GRID_W + gx] = isPointBlockedByCover(wx, wz, 0.52) ? 0 : 1;
    }
  }
  return walkGrid;
}

function worldToCell(x, z) {
  const gx = Math.max(0, Math.min(GRID_W - 1, Math.floor((x + SAVG_HALF_X) / CELL)));
  const gz = Math.max(0, Math.min(GRID_H - 1, Math.floor((z + SAVG_HALF_Z) / CELL)));
  return { gx, gz };
}

function cellToWorld(gx, gz) {
  return {
    x: -SAVG_HALF_X + (gx + 0.5) * CELL,
    z: -SAVG_HALF_Z + (gz + 0.5) * CELL,
  };
}

function findNearestWalkable(gx, gz) {
  const g = buildWalkGrid();
  if (g[gz * GRID_W + gx]) return { gx, gz };
  for (let r = 1; r <= 4; r++) {
    for (let dz = -r; dz <= r; dz++) {
      for (let dx = -r; dx <= r; dx++) {
        const nx = gx + dx;
        const nz = gz + dz;
        if (nx >= 0 && nx < GRID_W && nz >= 0 && nz < GRID_H && g[nz * GRID_W + nx]) {
          return { gx: nx, gz: nz };
        }
      }
    }
  }
  return { gx, gz };
}

function bfsPath(sx, sz, tx, tz) {
  const g = buildWalkGrid();
  const s = findNearestWalkable(worldToCell(sx, sz).gx, worldToCell(sx, sz).gz);
  const t = findNearestWalkable(worldToCell(tx, tz).gx, worldToCell(tx, tz).gz);
  const startIdx = s.gz * GRID_W + s.gx;
  const endIdx = t.gz * GRID_W + t.gx;
  if (startIdx === endIdx) return [{ x: tx, z: tz }];

  const parent = new Int32Array(GRID_W * GRID_H).fill(-1);
  const queue = [startIdx];
  parent[startIdx] = startIdx;
  let found = false;
  let qi = 0;

  while (qi < queue.length) {
    const cur = queue[qi++];
    if (cur === endIdx) { found = true; break; }
    const cx = cur % GRID_W;
    const cz = (cur - cx) / GRID_W;
    const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
    for (const [dx, dz] of dirs) {
      const nx = cx + dx;
      const nz = cz + dz;
      if (nx < 0 || nx >= GRID_W || nz < 0 || nz >= GRID_H) continue;
      const nIdx = nz * GRID_W + nx;
      if (parent[nIdx] !== -1 || !g[nIdx]) continue;
      parent[nIdx] = cur;
      queue.push(nIdx);
    }
  }

  if (!found) return [{ x: tx, z: tz }];
  const path = [];
  let cur = endIdx;
  while (cur !== startIdx && cur !== -1) {
    const cx = cur % GRID_W;
    const cz = (cur - cx) / GRID_W;
    path.push(cellToWorld(cx, cz));
    cur = parent[cur];
  }
  path.reverse();
  return path;
}

function angleDiff(from, to) {
  return wrapYaw(to - from);
}

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

function pickLaneGoal(p, roundNum) {
  const enemyFlag = p.team === 'red' ? SAVG_FLAGS.yellow : SAVG_FLAGS.red;
  const laneIdx = (p.slotIndex + roundNum) % 3;
  if (p.weaponId === 'vsr10') {
    const zSign = p.team === 'red' ? 1 : -1;
    return { x: laneIdx === 0 ? -19 : (laneIdx === 1 ? 19 : 0), z: zSign * 17 };
  }
  if (laneIdx === 0) return { x: -19, z: enemyFlag.z * 0.6 };
  if (laneIdx === 2) return { x: 19, z: enemyFlag.z * 0.6 };
  return { x: enemyFlag.x, z: enemyFlag.z };
}

export function resetSavgAiMemory() {
  aiMemory.clear();
}

export function computeSavgAiInput(playerId, world, dt = SAVG_SIM_DT) {
  const p = world.getPlayer(playerId);
  if (!p || p.state !== 'alive') return {};

  let mem = aiMemory.get(playerId);
  if (!mem || mem.round !== world.roundNumber) {
    mem = {
      round: world.roundNumber,
      path: [],
      repathTimer: 0,
      strafeDir: (p.slotIndex % 2 === 0 ? 1 : -1),
      strafeTimer: 1.5 + (p.slotIndex * 0.35),
      burstTimer: 0,
      reactionTimer: 0,
      lastEnemyId: null,
    };
    aiMemory.set(playerId, mem);
  }

  mem.repathTimer = Math.max(0, mem.repathTimer - dt);
  mem.strafeTimer -= dt;
  if (mem.strafeTimer <= 0) {
    mem.strafeDir *= -1;
    mem.strafeTimer = 1.4 + ((world.tick + p.slotIndex * 17) % 10) * 0.12;
  }

  const eyeY = getSavgEyeHeight(p);
  const spec = SAVG_WEAPONS[p.weaponId] || SAVG_WEAPONS.m4;
  const maxDetect = Math.min(46, spec.maxRange + 4);

  // 1. Scan visible alive enemies
  let enemy = null;
  let enemyDist = Infinity;
  for (const e of world.players) {
    if (e.state !== 'alive' || e.team === p.team) continue;
    const d = Math.hypot(e.x - p.x, e.z - p.z);
    if (d > maxDetect) continue;
    const ey = e.crouchBlend > 0.5 ? 0.85 : 1.25;
    if (!hasSavgLineOfSight(p.x, eyeY, p.z, e.x, ey, e.z)) continue;
    if (d < enemyDist) {
      enemyDist = d;
      enemy = e;
    }
  }

  if (enemy) {
    if (mem.lastEnemyId !== enemy.id) {
      mem.lastEnemyId = enemy.id;
      mem.reactionTimer = 0.24;
    }
    mem.reactionTimer = Math.max(0, mem.reactionTimer - dt);

    const ey = enemy.crouchBlend > 0.5 ? 0.82 : 1.22;
    const dx = enemy.x - p.x;
    const dz = enemy.z - p.z;
    const dy = ey - eyeY;
    const hDist = Math.hypot(dx, dz);
    const targetYaw = Math.atan2(-dx, -dz);
    const targetPitch = clamp(Math.atan2(dy, Math.max(0.1, hDist)), -0.9, 0.9);

    const maxYawSlew = 4.2 * dt;
    const maxPitchSlew = 3.2 * dt;
    const dyaw = angleDiff(p.yaw, targetYaw);
    const dpitch = targetPitch - p.pitch;
    const nextYaw = wrapYaw(p.yaw + clamp(dyaw, -maxYawSlew, maxYawSlew));
    const nextPitch = clamp(p.pitch + clamp(dpitch, -maxPitchSlew, maxPitchSlew), -1.2, 1.2);

    const aligned = Math.abs(dyaw) < 0.14 && Math.abs(dpitch) < 0.14;
    const fire = aligned && mem.reactionTimer <= 0 && enemyDist <= spec.maxRange && p.reloadTimer <= 0;

    return {
      yaw: nextYaw,
      pitch: nextPitch,
      forward: enemyDist > 16 ? 0.35 : (enemyDist < 6 ? -0.3 : 0),
      right: mem.strafeDir * 0.55,
      crouch: enemyDist > 10 && (p.slotIndex % 2 === 1),
      ads: true,
      fire,
      reload: p.ammo <= 0,
    };
  }

  mem.lastEnemyId = null;

  // 2. No visible enemy: route via BFS toward lane waypoint or enemy flag
  const enemyFlag = p.team === 'red' ? SAVG_FLAGS.yellow : SAVG_FLAGS.red;
  if (mem.repathTimer <= 0 || mem.path.length === 0) {
    const laneGoal = pickLaneGoal(p, world.roundNumber);
    const distLane = Math.hypot(laneGoal.x - p.x, laneGoal.z - p.z);
    const dest = distLane < 4.5 ? enemyFlag : laneGoal;
    mem.path = bfsPath(p.x, p.z, dest.x, dest.z);
    mem.repathTimer = 2.6 + (p.slotIndex % 3) * 0.4;
  }

  let wp = mem.path[0];
  while (wp && Math.hypot(wp.x - p.x, wp.z - p.z) < 1.35) {
    mem.path.shift();
    wp = mem.path[0];
  }
  if (!wp) wp = enemyFlag;

  const dx = wp.x - p.x;
  const dz = wp.z - p.z;
  const goalYaw = Math.atan2(-dx, -dz);
  const dyaw = angleDiff(p.yaw, goalYaw);
  const nextYaw = wrapYaw(p.yaw + clamp(dyaw, -4.5 * dt, 4.5 * dt));

  return {
    yaw: nextYaw,
    pitch: p.pitch * 0.9,
    forward: Math.abs(dyaw) < 1.1 ? 1.0 : 0.25,
    right: 0,
    crouch: false,
    sprint: Math.hypot(dx, dz) > 8,
    ads: false,
    fire: false,
    reload: p.ammo < Math.max(4, Math.floor(p.magSize * 0.35)),
  };
}

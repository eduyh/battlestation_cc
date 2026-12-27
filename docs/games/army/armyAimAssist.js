// 2-Stage Progressive Auto-Aim for BATTLE STATION : ARMY (Mobile / Casual assist)
// Locks onto the enemy's BODY first, then smoothly climbs to a HEADSHOT as aim is held on target.
// Strictly uses ADS-origin LOS occlusion so it never locks onto enemies behind walls, parapets, or terrain.
import { getArmyWeaponSpec } from './armyClasses.js';
import { hasArmyLineOfSight, isLineBlockedByArmySmoke } from './armyTerrain.js';
import { getSoldierAdsOrigin, wrapAngle } from './ArmyWorld.js';

export const ARMY_AIM_ASSIST_CONFIG = Object.freeze({
  bodyHoldSec: 0.90,      // hold on body before climbing toward head
  headClimbSec: 1.10,     // smooth transition duration body -> head (full HS at ~2.00s)
  headOnlyRampSec: 0.75,  // smooth ramp when only enemy's head is peeking above cover
  acquireErrorRad: 0.075, // angular error within which lock timer progresses
  adsConeRad: 0.23,       // ~13 deg iron-sight ADS acquisition cone
  scopeConeRad: 0.115,    // ~6.5 deg sniper scope acquisition cone
  adsPullRate: 11.0,
  scopePullRate: 9.0,
  flickBreakRad: 0.16,    // sharp manual flick breaks current lock
});

export function createAutoAimState() {
  return {
    targetId: null,
    lockTime: 0,
    headProgress: 0,
    stage: 'none', // 'none' | 'body' | 'climbing' | 'head'
    mode: 'off',   // 'off' | 'ads' | 'scope'
    dist: 0,
  };
}

export function resetAutoAimState(state) {
  if (!state) return;
  state.targetId = null;
  state.lockTime = 0;
  state.headProgress = 0;
  state.stage = 'none';
  state.mode = 'off';
  state.dist = 0;
}

function readPos(s) {
  const p = s?.pos;
  if (Array.isArray(p)) return { x: p[0], y: p[1], z: p[2] };
  return { x: p?.x ?? 0, y: p?.y ?? 0, z: p?.z ?? 0 };
}

export function stepArmyAutoAim({
  self,
  soldiers,
  coverStates = null,
  trenches = null,
  sandbags = null,
  smokeClouds = null,
  mapId = undefined,
  aimYaw = 0,
  aimPitch = 0,
  ads = false,
  isFps = false,
  dt = 1 / 60,
  state = null,
  manualLookDelta = 0,
} = {}) {
  const st = state || createAutoAimState();
  // Strictly ADS-only in both FPS and TPS
  if (!self?.alive || !ads || !Array.isArray(soldiers) || manualLookDelta > ARMY_AIM_ASSIST_CONFIG.flickBreakRad) {
    resetAutoAimState(st);
    return { yaw: aimYaw, pitch: aimPitch, state: st };
  }

  const cfg = ARMY_AIM_ASSIST_CONFIG;
  const wp = getArmyWeaponSpec(self.team, self.classId);
  const maxRange = self.classId === 'sniper' ? 165 : (self.classId === 'gunner' ? 110 : (self.classId === 'officer' ? 68 : 105));
  const maxRangeSq = maxRange * maxRange;
  const coneRad = wp.scope ? cfg.scopeConeRad : cfg.adsConeRad;
  const mode = wp.scope ? 'scope' : 'ads';
  const origin = getSoldierAdsOrigin(self);

  let best = null;
  let bestScore = Infinity;

  for (const other of soldiers) {
    if (!other?.alive || other.team === self.team || other.id === self.id) continue;
    const op = readPos(other);
    const dx = op.x - origin.x;
    const dz = op.z - origin.z;
    const horizSq = dx * dx + dz * dz;
    if (horizSq > maxRangeSq || horizSq < 0.25) continue;

    const horiz = Math.sqrt(horizSq);
    const bodyY = op.y + (other.crouching ? 0.72 : 1.16);
    const headY = op.y + (other.crouching ? 0.96 : 1.56);
    const exactYaw = Math.atan2(-dx, -dz);
    const bodyPitch = Math.atan2(bodyY - origin.y, horiz);
    const dYaw = wrapAngle(exactYaw - aimYaw);
    const dPitch = bodyPitch - aimPitch;
    const angErr = Math.hypot(dYaw, dPitch);

    const allowedCone = other.id === st.targetId ? coneRad * 1.25 : coneRad;
    if (angErr > allowedCone) continue;

    // Slight stickiness hysteresis so lock doesn't hop between adjacent enemies
    const score = angErr * (other.id === st.targetId ? 0.72 : 1.0);
    if (score >= bestScore) continue;

    // Strict LOS check against unified cover/bridge/parapet/tree/terrain occlusion
    const bodyPt = { x: op.x, y: bodyY, z: op.z };
    const headPt = { x: op.x, y: headY, z: op.z };
    const bodyClear = hasArmyLineOfSight(origin, bodyPt, coverStates, trenches, sandbags, mapId)
      && !isLineBlockedByArmySmoke(origin, bodyPt, smokeClouds);
    const headClear = hasArmyLineOfSight(origin, headPt, coverStates, trenches, sandbags, mapId)
      && !isLineBlockedByArmySmoke(origin, headPt, smokeClouds);
    if (!bodyClear && !headClear) continue;

    bestScore = score;
    best = {
      id: other.id,
      x: op.x,
      z: op.z,
      bodyY,
      headY,
      bodyClear,
      headClear,
      horiz,
      exactYaw,
      angErr,
    };
  }

  if (!best) {
    resetAutoAimState(st);
    return { yaw: aimYaw, pitch: aimPitch, state: st };
  }

  if (best.id !== st.targetId) {
    st.targetId = best.id;
    st.lockTime = 0;
    st.headProgress = 0;
  }
  st.mode = mode;
  st.dist = best.horiz;

  // Stage 1 (body) -> Stage 2 (smooth climb to headshot)
  let headProgress = 0;
  let pullScale = 1.0;
  if (!best.bodyClear && best.headClear) {
    // Only enemy's head is peeking above low cover: ramp convergence over headOnlyRampSec instead of instant snap
    const headPitch = Math.atan2(best.headY - origin.y, best.horiz);
    const headErr = Math.hypot(wrapAngle(best.exactYaw - aimYaw), headPitch - aimPitch);
    if (headErr <= cfg.acquireErrorRad) {
      st.lockTime += dt;
    }
    const rawP = Math.max(0, Math.min(1, st.lockTime / cfg.headOnlyRampSec));
    headProgress = rawP * rawP * (3 - 2 * rawP);
    pullScale = 0.25 + 0.75 * headProgress;
    st.stage = headProgress >= 0.92 ? 'head' : 'climbing';
  } else {
    if (best.angErr <= cfg.acquireErrorRad) {
      st.lockTime += dt;
    }
    const rawP = Math.max(0, Math.min(1, (st.lockTime - cfg.bodyHoldSec) / cfg.headClimbSec));
    headProgress = best.headClear ? (rawP * rawP * (3 - 2 * rawP)) : 0;
    st.stage = headProgress >= 0.92 ? 'head' : (headProgress > 0.02 ? 'climbing' : 'body');
  }
  st.headProgress = headProgress;

  const targetY = (!best.bodyClear && best.headClear)
    ? best.headY
    : (best.bodyY + (best.headY - best.bodyY) * headProgress);
  const targetPitch = Math.atan2(targetY - origin.y, best.horiz);

  const baseRate = (wp.scope ? cfg.scopePullRate : cfg.adsPullRate) * pullScale;
  const manualFactor = Math.max(0.25, 1.0 - manualLookDelta * 4.5);
  const k = 1 - Math.exp(-baseRate * manualFactor * Math.max(0.001, dt));

  const nextYaw = wrapAngle(aimYaw + wrapAngle(best.exactYaw - aimYaw) * k);
  const nextPitch = Math.max(-1.2, Math.min(1.2, aimPitch + (targetPitch - aimPitch) * k));

  return { yaw: nextYaw, pitch: nextPitch, state: st };
}

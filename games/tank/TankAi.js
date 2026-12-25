// Tactical AI pilot for BATTLE STATION : TANK
import { getTankModeSpec } from './tankModes.js';
import { BUILDINGS, REPAIR_BASES, TANK_BOUNDARY, hasTankLineOfSight } from './tankTerrain.js';
import { getTankSpec } from './tankTypes.js';
import { GRAVITY, TANK_SIM_DT, getForwardVec2, wrapAngle } from './TankWorld.js';

function clearanceAlongYaw(tank, world, yaw, maxDist = 26) {
  const fwd = getForwardVec2(yaw);
  const pad = 5.2;
  const bound = TANK_BOUNDARY - 15;
  const step = 3.5;
  for (let d = step; d <= maxDist; d += step) {
    const px = tank.pos.x + fwd.x * d;
    const pz = tank.pos.z + fwd.z * d;
    if (Math.abs(px) > bound || Math.abs(pz) > bound) return d;
    for (const b of BUILDINGS) {
      if (Math.abs(px - b.x) < b.w * 0.5 + pad && Math.abs(pz - b.z) < b.d * 0.5 + pad) {
        return d;
      }
    }
    for (const other of world.tanks) {
      if (!other.alive || other.id === tank.id) continue;
      if (Math.hypot(px - other.pos.x, pz - other.pos.z) < 6.2) {
        return d;
      }
    }
  }
  return Infinity;
}

function pickAvoidanceYaw(tank, world, desiredYaw) {
  const desiredClr = clearanceAlongYaw(tank, world, desiredYaw, 28);
  const hullClr = clearanceAlongYaw(tank, world, tank.hullYaw, 22);
  if (desiredClr >= 24 && hullClr >= 16) return desiredYaw;

  const pref = tank.aiState.avoidSign || tank.aiState.strafeSign || 1;
  const offsets = [0.45, 0.85, 1.3, 1.8];
  let bestYaw = desiredYaw;
  let bestScore = Math.min(desiredClr, 28) - 2.0;

  for (const off of offsets) {
    for (const sign of [pref, -pref]) {
      const candYaw = wrapAngle(desiredYaw + off * sign);
      const clr = clearanceAlongYaw(tank, world, candYaw, 30);
      const score = Math.min(clr, 30) - off * 3.2 + (sign === pref ? 1.2 : 0);
      if (score > bestScore) {
        bestScore = score;
        bestYaw = candYaw;
        if (clr >= 26) {
          tank.aiState.avoidSign = sign;
          return candYaw;
        }
      }
    }
  }
  const delta = wrapAngle(bestYaw - desiredYaw);
  if (Math.abs(delta) > 0.1) tank.aiState.avoidSign = Math.sign(delta);
  return bestYaw;
}

export function computeTankAiInput(tank, world) {
  if (!tank.alive) return {};
  const spec = getTankSpec(tank.tankType);
  const mode = getTankModeSpec(world.rules.gameMode);
  const skill = tank.aiSkill || 'normal';
  const skillAcc = skill === 'ace' ? 0.004 : skill === 'rookie' ? 0.025 : 0.011;
  const maxEngageDist = skill === 'ace' ? 540 : skill === 'rookie' ? 320 : 440;

  // Choose nearest hostile tank
  let target = null;
  let targetDist = Infinity;
  let targetLos = false;
  const vp = { x: tank.pos.x, y: tank.pos.y + 2.8, z: tank.pos.z };
  for (const other of world.tanks) {
    if (!other.alive || !world.isHostile(tank, other)) continue;
    const d = Math.hypot(other.pos.x - tank.pos.x, other.pos.z - tank.pos.z);
    const los = hasTankLineOfSight(vp, { x: other.pos.x, y: other.pos.y + 2.0, z: other.pos.z }, world.smokeClouds);
    const weight = los ? d * 0.65 : d;
    if (weight < targetDist) {
      targetDist = weight;
      target = other;
      targetLos = los;
    }
  }
  const actualDist = target ? Math.hypot(target.pos.x - tank.pos.x, target.pos.z - tank.pos.z) : Infinity;

  // Decide tactical destination
  let goalX = 0;
  let goalZ = 0;
  const needsBase = (tank.hp < tank.maxHp * 0.35 || tank.engineDamaged || tank.turretDamaged || tank.commanderInjured);
  const friendlyBase = !mode.isTeamMode ? REPAIR_BASES[0] : (tank.team === 'blue' ? REPAIR_BASES[0] : REPAIR_BASES[1]);
  const distToBase = Math.hypot(friendlyBase.x - tank.pos.x, friendlyBase.z - tank.pos.z);

  if (needsBase && distToBase < 280) {
    goalX = friendlyBase.x;
    goalZ = friendlyBase.z;
  } else if (mode.hasCapZones && world.capZones.length > 0) {
    let bestCap = world.capZones[0];
    let bestScore = Infinity;
    for (const cz of world.capZones) {
      const d = Math.hypot(cz.x - tank.pos.x, cz.z - tank.pos.z);
      const ownedPenalty = cz.owner === tank.team ? 320 : 0;
      if (d + ownedPenalty < bestScore) {
        bestScore = d + ownedPenalty;
        bestCap = cz;
      }
    }
    goalX = bestCap.x;
    goalZ = bestCap.z;
  } else if (target) {
    goalX = target.pos.x;
    goalZ = target.pos.z;
  }

  let throttle = 0;
  let steer = 0;
  const ai = tank.aiState;
  if (ai.avoidSign == null) ai.avoidSign = ai.strafeSign || 1;
  if (ai.unstickTimer == null) ai.unstickTimer = 0;
  if (ai.stuckTimer == null) ai.stuckTimer = 0;
  if (!ai.lastCheckPos) ai.lastCheckPos = { x: tank.pos.x, z: tank.pos.z };

  if (ai.unstickTimer > 0) {
    ai.unstickTimer = Math.max(0, ai.unstickTimer - TANK_SIM_DT);
    const dir = ai.unstickDir || ai.avoidSign || 1;
    if (ai.unstickTimer > 0.75) {
      // Phase 1: reverse-turn clear of obstacle
      throttle = -0.85;
      steer = dir;
    } else {
      // Phase 2: pull forward around the corner
      throttle = 0.75;
      steer = -dir;
    }
  } else if (needsBase && distToBase < 38) {
    // Stop inside base to repair
    throttle = 0;
    steer = 0;
  } else if (target && targetLos && actualDist < 240 && !needsBase) {
    // Angle hull ~25 deg toward threat (classic WW2 diamond angling)
    const threatYaw = Math.atan2(-(target.pos.x - tank.pos.x), -(target.pos.z - tank.pos.z));
    const angleGoal = wrapAngle(threatYaw + 0.42 * ai.strafeSign);
    const diff = wrapAngle(angleGoal - tank.hullYaw);
    steer = Math.max(-1, Math.min(1, -diff * 2.2));
    throttle = actualDist < 95 ? -0.45 : (actualDist > 180 ? 0.55 : 0);
    if (throttle > 0.1 && clearanceAlongYaw(tank, world, tank.hullYaw, 14) < 12) {
      throttle = -0.35;
    }
  } else {
    const gx = goalX - tank.pos.x;
    const gz = goalZ - tank.pos.z;
    const gd = Math.hypot(gx, gz);
    if (gd > 14) {
      const rawWantYaw = Math.atan2(-gx, -gz);
      const wantYaw = pickAvoidanceYaw(tank, world, rawWantYaw);
      const diff = wrapAngle(wantYaw - tank.hullYaw);
      steer = Math.max(-1, Math.min(1, -diff * 2.6));
      const blockedClose = clearanceAlongYaw(tank, world, tank.hullYaw, 12) < 9.5;
      throttle = blockedClose ? 0.15 : (Math.abs(diff) > 1.15 ? 0.35 : 0.92);
    }
  }

  // Stuck detection: if trying to drive but barely moved over 0.75s, trigger unstick maneuver
  if (ai.unstickTimer <= 0 && Math.abs(throttle) > 0.25 && tank.trackTimer <= 0) {
    ai.stuckTimer += TANK_SIM_DT;
    if (ai.stuckTimer >= 0.75) {
      const moved = Math.hypot(tank.pos.x - ai.lastCheckPos.x, tank.pos.z - ai.lastCheckPos.z);
      ai.lastCheckPos = { x: tank.pos.x, z: tank.pos.z };
      ai.stuckTimer = 0;
      if (moved < 0.8) {
        ai.unstickTimer = 1.7;
        ai.unstickDir = ai.avoidSign || (tank.id % 2 === 0 ? 1 : -1);
        ai.avoidSign = -ai.unstickDir;
      }
    }
  } else {
    ai.stuckTimer = 0;
    ai.lastCheckPos = { x: tank.pos.x, z: tank.pos.z };
  }

  // Aiming & weapon choice
  let aimYaw = tank.turretYaw;
  let aimPitch = 0;
  let fireMain = false;
  let fireMg = false;
  let toggleAmmo = false;
  let deploySmoke = false;

  if (tank.hp < tank.maxHp * 0.42 && tank.smokeCharges > 0 && targetLos && actualDist < 360) {
    deploySmoke = true;
  }

  if (target) {
    const tSpec = getTankSpec(target.tankType);
    const useHe = actualDist < 280 && (tSpec.armor.front >= 100 || target.hatchOpen) && tank.ammoHe > 0 && tank.id % 3 === 0;
    if ((useHe && tank.ammoType === 'ap') || (!useHe && tank.ammoType === 'he' && tank.ammoAp > 0)) {
      toggleAmmo = true;
    }
    const muzzleVel = tank.ammoType === 'he' ? spec.heMuzzleVel : spec.apMuzzleVel;
    const tof = actualDist / Math.max(200, muzzleVel);
    const drop = 0.5 * GRAVITY * tof * tof;
    const dx = target.pos.x - tank.pos.x;
    const dy = (target.pos.y + 1.8 + drop) - (tank.pos.y + spec.size.h + spec.size.turretH * 0.45);
    const dz = target.pos.z - tank.pos.z;
    // Refresh aim error offset slowly (~1.6s) instead of every 60Hz tick so gunner view never jitters
    if (ai.aimErrTimer == null) ai.aimErrTimer = 0;
    ai.aimErrTimer -= TANK_SIM_DT;
    if (ai.aimErrTimer <= 0 || ai.aimErrYaw == null) {
      ai.aimErrTimer = 1.6;
      ai.aimErrYaw = (Math.random() - 0.5) * skillAcc;
      ai.aimErrPitch = (Math.random() - 0.5) * skillAcc * 0.6;
    }
    aimYaw = Math.atan2(-dx, -dz) + ai.aimErrYaw;
    aimPitch = Math.atan2(dy, Math.hypot(dx, dz)) + ai.aimErrPitch;

    const aimErr = Math.abs(wrapAngle(aimYaw - tank.turretYaw));
    if (targetLos && actualDist <= maxEngageDist && aimErr < 0.09) {
      fireMain = true;
    }
    // 同軸機銃は効果がなかったため廃止（歩兵戦流用向けに保持）
    // if (ai.mgBurstTimer == null) ai.mgBurstTimer = 0;
    // if (ai.mgPauseTimer == null) ai.mgPauseTimer = 1.5;
    // if (ai.mgBurstTimer > 0) {
    //   ai.mgBurstTimer = Math.max(0, ai.mgBurstTimer - TANK_SIM_DT);
    //   if (targetLos && actualDist <= 210 && aimErr < 0.12 && target.hatchOpen) {
    //     fireMg = true;
    //   }
    //   if (ai.mgBurstTimer <= 0) ai.mgPauseTimer = 2.8;
    // } else if (ai.mgPauseTimer > 0) {
    //   ai.mgPauseTimer = Math.max(0, ai.mgPauseTimer - TANK_SIM_DT);
    // } else if (targetLos && actualDist <= 210 && aimErr < 0.12 && target.hatchOpen) {
    //   ai.mgBurstTimer = 0.4;
    //   fireMg = true;
    // }
  }

  return {
    throttle,
    steer,
    aimYaw,
    aimPitch,
    fireMain,
    fireMg,
    toggleAmmo,
    deploySmoke,
    isGunnerZoomed: true,
  };
}

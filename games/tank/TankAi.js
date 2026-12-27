// Tactical AI pilot for BATTLE STATION : TANK
import { getTankModeSpec } from './tankModes.js';
import {
  TANK_BOUNDARY,
  getBuildingStateLevel,
  getRiverCenter,
  getTankMap,
  hasTankLineOfSight,
  isBuildingPassable,
  isOnBridgeDeck,
} from './tankTerrain.js';
import { getTankSpec } from './tankTypes.js';
import { GRAVITY, TANK_SIM_DT, getForwardVec2, wrapAngle } from './TankWorld.js';

function clearanceAlongYaw(tank, world, yaw, maxDist = 26) {
  const map = world.map || getTankMap('eastern_front');
  const fwd = getForwardVec2(yaw);
  const pad = 5.2;
  const bound = TANK_BOUNDARY - 15;
  const step = 3.5;
  for (let d = step; d <= maxDist; d += step) {
    const px = tank.pos.x + fwd.x * d;
    const pz = tank.pos.z + fwd.z * d;
    if (Math.hypot(px, pz) > bound) return d;
    if (map.river && !map.river.passable && map.river.axis === 'ns') {
      const rx = getRiverCenter(map.river, pz);
      if (Math.abs(px - rx) < map.river.halfWidth + 4 && !isOnBridgeDeck(px, pz, map, 1)) {
        return d;
      }
    }
    for (const b of map.buildings) {
      if (isBuildingPassable(b, getBuildingStateLevel(world.buildingStates, b.id))) continue;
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
    const los = hasTankLineOfSight(vp, { x: other.pos.x, y: other.pos.y + 2.0, z: other.pos.z }, world.smokeClouds, world.buildingStates, world.map);
    const weight = los ? d * 0.65 : d;
    if (weight < targetDist) {
      targetDist = weight;
      target = other;
      targetLos = los;
    }
  }
  const actualDist = target ? Math.hypot(target.pos.x - tank.pos.x, target.pos.z - tank.pos.z) : Infinity;

  // Decide tactical destination
  const map = world.map || getTankMap('eastern_front');
  let goalX = 0;
  let goalZ = 0;
  const needsBase = (tank.hp < tank.maxHp * 0.35 || tank.engineDamaged || tank.turretDamaged || tank.commanderInjured);
  const friendlyBase = !mode.isTeamMode ? map.repairBases[0] : (tank.team === 'blue' ? map.repairBases[0] : map.repairBases[1]);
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

  const ai = tank.aiState;
  if (ai.avoidSign == null) ai.avoidSign = ai.strafeSign || 1;
  if (ai.unstickTimer == null) ai.unstickTimer = 0;
  if (ai.stuckTimer == null) ai.stuckTimer = 0;
  if (!ai.lastCheckPos) ai.lastCheckPos = { x: tank.pos.x, z: tank.pos.z };
  if (ai.lastCheckYaw == null) ai.lastCheckYaw = tank.hullYaw;
  if (ai.fireSettleTimer == null) ai.fireSettleTimer = 0;
  if (ai.postShotHold == null) ai.postShotHold = 0;
  if (ai.hatchCooldown == null) ai.hatchCooldown = 0;
  if (ai.haltTimer == null) ai.haltTimer = 0;
  if (ai.haltBreakTimer == null) ai.haltBreakTimer = 0;
  if (ai.unstickReverse == null) ai.unstickReverse = true;
  if (ai.turretAssisting == null) ai.turretAssisting = false;
  if (ai.viewMode == null) ai.viewMode = world.rules.allowExternalView !== false ? 'external' : 'commander';
  if (ai.viewHoldTimer == null) ai.viewHoldTimer = 0;
  if (ai.viewZoom == null) ai.viewZoom = false;
  if (ai.lookYaw == null) ai.lookYaw = tank.turretYaw;
  if (ai.lookPitch == null) ai.lookPitch = 0;
  if (ai.scanPhase == null) ai.scanPhase = (tank.id || 1) * 1.3;
  ai.postShotHold = Math.max(0, ai.postShotHold - TANK_SIM_DT);
  ai.hatchCooldown = Math.max(0, ai.hatchCooldown - TANK_SIM_DT);
  ai.haltBreakTimer = Math.max(0, ai.haltBreakTimer - TANK_SIM_DT);
  ai.viewHoldTimer = Math.max(0, ai.viewHoldTimer - TANK_SIM_DT);

  // Aiming & weapon choice (computed before movement so AI can halt to fire)
  let aimYaw = tank.turretYaw;
  let aimPitch = 0;
  let aimErr = Infinity;
  let fireMain = false;
  let fireMg = false;
  let toggleAmmo = false;
  let deploySmoke = false;

  if (tank.hp < tank.maxHp * 0.42 && tank.smokeCharges > 0 && targetLos && actualDist < 360) {
    deploySmoke = true;
  }

  if (target) {
    const tSpec = getTankSpec(target.tankType);
    if (tank.ammoType === 'ap' && tank.ammoAp <= 0 && tank.ammoHe > 0) {
      toggleAmmo = true;
    } else if (tank.ammoType === 'he' && tank.ammoHe <= 0 && tank.ammoAp > 0) {
      toggleAmmo = true;
    } else {
      const useHe = (spec.id === 'kv2' && tank.ammoHe > 0)
        || (actualDist < 280 && (tSpec.armor.front >= 100 || target.hatchOpen) && tank.ammoHe > 0 && tank.id % 3 === 0);
      if ((useHe && tank.ammoType === 'ap' && tank.ammoHe > 0) || (!useHe && tank.ammoType === 'he' && tank.ammoAp > 0)) {
        toggleAmmo = true;
      }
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
    aimErr = Math.abs(wrapAngle(aimYaw - tank.turretYaw));
  }

  // Short-halt firing (短停止射撃): brake to a stop when ready to shoot with clear LOS
  const hasAmmo = (tank.ammoType === 'he' ? tank.ammoHe : tank.ammoAp) > 0;
  const isAuto = (spec.clipSize || 1) > 1;
  const midBurst = isAuto && (tank.clipLeft || 0) > 0 && (tank.clipLeft || 0) < spec.clipSize;
  const casemateLimitRad = spec.casemateYawLimitDeg > 0 ? (spec.casemateYawLimitDeg * Math.PI) / 180 : 0;
  const hullToTargetDiff = target ? wrapAngle(aimYaw - tank.hullYaw) : 0;
  const turretToTargetDiff = target ? wrapAngle(aimYaw - tank.turretYaw) : 0;
  const needsCasemateTurn = Boolean(
    casemateLimitRad > 0 && target && targetLos && actualDist <= maxEngageDist && hasAmmo
    && (tank.reloadTimer <= 1.2 || midBurst) && Math.abs(hullToTargetDiff) > casemateLimitRad * 0.72
  );
  const canTurretAssist = Boolean(
    casemateLimitRad === 0 && target && targetLos && hasAmmo
    && actualDist < 180
    && (tank.reloadTimer <= 1.6 || midBurst || actualDist < 95)
  );
  if (!canTurretAssist || ai.unstickTimer > 0) {
    ai.turretAssisting = false;
  } else if (aimErr >= 0.18) {
    ai.turretAssisting = true;
  } else if (aimErr < 0.045) {
    ai.turretAssisting = false;
  }
  const needsTurretAssist = ai.turretAssisting;
  const wantShot = Boolean(
    target && targetLos && actualDist <= maxEngageDist && hasAmmo
    && (midBurst || tank.reloadTimer <= 1.2)
    && (casemateLimitRad > 0 ? Math.abs(hullToTargetDiff) <= casemateLimitRad * 1.15 : aimErr < 0.18)
  );
  const firingHalt = ai.unstickTimer <= 0 && ai.haltBreakTimer <= 0 && (wantShot || ai.postShotHold > 0) && !needsCasemateTurn && !needsTurretAssist;
  if (firingHalt && !midBurst) {
    ai.haltTimer += TANK_SIM_DT;
    if (ai.haltTimer >= 2.2) {
      ai.haltBreakTimer = 1.2;
      ai.haltTimer = 0;
    }
  } else if (!target || !targetLos) {
    ai.haltTimer = 0;
  } else {
    ai.haltTimer = Math.max(0, ai.haltTimer - TANK_SIM_DT * 0.5);
  }

  let throttle = 0;
  let steer = 0;
  let brake = false;
  let blockedClose = false;

  if (ai.unstickTimer <= 0 && needsCasemateTurn) {
    // Casemate TD: stop forward momentum and pivot hull onto the target
    throttle = 0;
    if (Math.abs(tank.speed) > 0.45) {
      brake = true;
      steer = 0;
    } else {
      steer = Math.max(-1, Math.min(1, -hullToTargetDiff * 2.4));
    }
  } else if (firingHalt) {
    throttle = 0;
    steer = 0;
    brake = true;
  } else if (ai.unstickTimer > 0) {
    ai.unstickTimer = Math.max(0, ai.unstickTimer - TANK_SIM_DT);
    const dir = ai.unstickDir || ai.avoidSign || 1;
    if (ai.unstickTimer > 0.75) {
      // Phase 1: reverse (or pull forward if rear blocked) clear of obstacle
      throttle = ai.unstickReverse ? -0.85 : 0.85;
      steer = dir;
    } else {
      // Phase 2: pull around the corner
      throttle = ai.unstickReverse ? 0.75 : -0.75;
      steer = -dir;
    }
  } else if (ai.unstickTimer <= 0 && needsTurretAssist && !firingHalt) {
    // Slow turret hull-assist: pivot hull cleanly at zero speed to help gun catch up
    throttle = 0;
    if (Math.abs(tank.speed) > 0.45) {
      brake = true;
      steer = 0;
    } else {
      steer = Math.max(-1, Math.min(1, -turretToTargetDiff * 4.0));
    }
  } else if (needsBase && distToBase < 38 && !(target && targetLos && actualDist < 120)) {
    // Stop inside base to repair
    throttle = 0;
    steer = 0;
  } else if (target && targetLos && actualDist < 240 && !needsBase) {
    // Angle hull ~25 deg toward threat (classic WW2 diamond angling)
    const threatYaw = Math.atan2(-(target.pos.x - tank.pos.x), -(target.pos.z - tank.pos.z));
    const angleGoal = wrapAngle(threatYaw + 0.42 * ai.strafeSign);
    const diff = wrapAngle(angleGoal - tank.hullYaw);
    steer = Math.max(-1, Math.min(1, -diff * 2.2));
    if (actualDist < 95) {
      const rearClr = clearanceAlongYaw(tank, world, wrapAngle(tank.hullYaw + Math.PI), 12);
      if (rearClr >= 9.5) {
        throttle = -0.45;
      } else {
        throttle = clearanceAlongYaw(tank, world, tank.hullYaw, 12) >= 10 ? 0.45 : 0;
      }
    } else if (actualDist > 180) {
      throttle = clearanceAlongYaw(tank, world, tank.hullYaw, 12) < 8.5 ? -0.35 : 0.55;
    } else {
      throttle = 0;
    }
  } else {
    // If an enemy is very close behind cover/smoke, maneuver toward it instead of idling on a cap
    let navX = (target && !targetLos && actualDist < 85) ? target.pos.x : goalX;
    let navZ = (target && !targetLos && actualDist < 85) ? target.pos.z : goalZ;
    // Uncrossable river bridge routing (e.g. Western Front)
    if (map.river && !map.river.passable && map.river.axis === 'ns' && map.bridges.length > 0) {
      const rcTank = getRiverCenter(map.river, tank.pos.z);
      const rcGoal = getRiverCenter(map.river, navZ);
      const tankBank = tank.pos.x - rcTank;
      const goalBank = navX - rcGoal;
      if (tankBank * goalBank < 0) {
        let bestBr = map.bridges[0];
        let bestCost = Infinity;
        for (const br of map.bridges) {
          const cost = Math.hypot(br.x - tank.pos.x, br.z - tank.pos.z) + Math.hypot(navX - br.x, navZ - br.z) * 0.45;
          if (cost < bestCost) {
            bestCost = cost;
            bestBr = br;
          }
        }
        const sideSign = tankBank >= 0 ? 1 : -1;
        if (Math.abs(tank.pos.z - bestBr.z) > bestBr.l * 0.35) {
          navX = bestBr.x + sideSign * (bestBr.w * 0.5 + 16);
          navZ = bestBr.z;
        } else {
          navX = bestBr.x - sideSign * (bestBr.w * 0.5 + 18);
          navZ = bestBr.z;
        }
      }
    }
    const gx = navX - tank.pos.x;
    const gz = navZ - tank.pos.z;
    const gd = Math.hypot(gx, gz);
    if (gd > 14) {
      const rawWantYaw = Math.atan2(-gx, -gz);
      const wantYaw = pickAvoidanceYaw(tank, world, rawWantYaw);
      const diff = wrapAngle(wantYaw - tank.hullYaw);
      steer = Math.max(-1, Math.min(1, -diff * 2.6));
      blockedClose = clearanceAlongYaw(tank, world, tank.hullYaw, 12) < 9.5;
      throttle = blockedClose
        ? (Math.abs(diff) > 0.35 ? 0 : 0.35)
        : (Math.abs(diff) > 1.15 ? 0.35 : 0.92);
    } else if (target) {
      steer = Math.max(-1, Math.min(1, -hullToTargetDiff * 2.2));
      const rearClr = clearanceAlongYaw(tank, world, wrapAngle(tank.hullYaw + Math.PI), 12);
      throttle = (actualDist < 14 && rearClr >= 9) ? -0.4 : 0;
    }
  }

  // Stuck detection: if trying to drive/pivot out of close blockage but barely moved over 0.75s, trigger unstick
  const tryingToMove = Math.abs(throttle) > 0.12 || (blockedClose && Math.abs(steer) > 0.15);
  if (ai.unstickTimer <= 0 && !firingHalt && !needsTurretAssist && !needsCasemateTurn && tryingToMove && tank.trackTimer <= 0) {
    ai.stuckTimer += TANK_SIM_DT;
    if (ai.stuckTimer >= 0.75) {
      const moved = Math.hypot(tank.pos.x - ai.lastCheckPos.x, tank.pos.z - ai.lastCheckPos.z);
      const yawed = Math.abs(wrapAngle(tank.hullYaw - ai.lastCheckYaw));
      ai.lastCheckPos = { x: tank.pos.x, z: tank.pos.z };
      ai.lastCheckYaw = tank.hullYaw;
      ai.stuckTimer = 0;
      if (moved < 0.8 && (Math.abs(throttle) > 0.20 || yawed < 0.18)) {
        const fwdClr = clearanceAlongYaw(tank, world, tank.hullYaw, 14);
        const rearClr = clearanceAlongYaw(tank, world, wrapAngle(tank.hullYaw + Math.PI), 14);
        ai.unstickReverse = rearClr >= fwdClr - 1.0;
        ai.unstickTimer = 1.7;
        ai.unstickDir = ai.avoidSign || (tank.id % 2 === 0 ? 1 : -1);
        ai.avoidSign = -ai.unstickDir;
      }
    }
  } else {
    ai.stuckTimer = 0;
    ai.lastCheckPos = { x: tank.pos.x, z: tank.pos.z };
    ai.lastCheckYaw = tank.hullYaw;
  }

  // Enforce halted-only firing with skill-based settling time
  const isHalted = Math.abs(tank.speed) <= 0.35 && !tank.pivotTurning;
  if (wantShot && isHalted) {
    ai.fireSettleTimer += TANK_SIM_DT;
  } else {
    ai.fireSettleTimer = 0;
  }
  const settleRequired = skill === 'ace' ? 0.40 : skill === 'rookie' ? 0.90 : 0.60;
  const reqSettle = midBurst ? 0 : settleRequired;
  if (wantShot && isHalted && ai.fireSettleTimer >= reqSettle && tank.reloadTimer <= 0 && aimErr < 0.07) {
    fireMain = true;
    ai.postShotHold = (isAuto && (tank.clipLeft || 0) > 1) ? 0.25 : 0.35;
    ai.fireSettleTimer = 0;
    ai.haltTimer = 0;
  }

  // Commander hatch discipline: button up before firing, under fire, or in close combat
  const wantHatchClosed = Boolean(
    (tank.underFireTimer || 0) > 0
    || firingHalt
    || needsCasemateTurn
    || (target && targetLos && actualDist < 280)
    || tank.hp < tank.maxHp * 0.65
  );
  let toggleHatch = false;
  if (!tank.commanderInjured) {
    if (wantHatchClosed && tank.hatchOpen) {
      toggleHatch = true;
      ai.hatchCooldown = 2.0;
    } else if (!wantHatchClosed && !tank.hatchOpen && ai.hatchCooldown <= 0) {
      toggleHatch = true;
      ai.hatchCooldown = 2.0;
    }
  }

  // AI auto-view & commander look-around (reflected in AI spectate & split-screen panes)
  const allowExt = world.rules.allowExternalView !== false;
  let wantView = allowExt ? 'external' : 'commander';
  let wantZoom = false;
  if (firingHalt || wantShot || needsTurretAssist || needsCasemateTurn || ai.postShotHold > 0) {
    wantView = 'gunner';
    wantZoom = actualDist > 210;
  } else if (tank.commanderInjured) {
    wantView = allowExt ? 'external' : 'gunner';
    wantZoom = false;
  } else if (target && targetLos && actualDist < 460) {
    if (tank.hatchOpen && actualDist >= 170) {
      wantView = 'commander';
      wantZoom = actualDist >= 260;
    } else if (!tank.hatchOpen) {
      wantView = actualDist < 140 ? 'gunner' : (allowExt ? 'external' : 'commander');
      wantZoom = false;
    }
  }
  const urgentView = wantView === 'gunner' || (tank.commanderInjured && ai.viewMode === 'commander');
  if (wantView !== ai.viewMode && (urgentView || ai.viewHoldTimer <= 0)) {
    ai.viewMode = wantView;
    ai.viewHoldTimer = wantView === 'gunner' ? 2.0 : 1.8;
  }
  ai.viewZoom = wantView === ai.viewMode ? wantZoom : ai.viewZoom;

  let targetLookYaw = tank.turretYaw;
  let targetLookPitch = 0;
  if (target && (targetLos || actualDist < 260)) {
    targetLookYaw = aimYaw;
    targetLookPitch = Math.max(-0.35, Math.min(0.45, aimPitch));
  } else {
    ai.scanPhase += TANK_SIM_DT * 0.55;
    targetLookYaw = wrapAngle(tank.turretYaw + Math.sin(ai.scanPhase) * 0.60);
    targetLookPitch = 0;
  }
  const lookDiff = wrapAngle(targetLookYaw - ai.lookYaw);
  const maxLookStep = 2.6 * TANK_SIM_DT;
  ai.lookYaw = wrapAngle(ai.lookYaw + Math.max(-maxLookStep, Math.min(maxLookStep, lookDiff)));
  ai.lookPitch += (targetLookPitch - ai.lookPitch) * Math.min(1, TANK_SIM_DT * 4.5);

  return {
    throttle,
    steer,
    brake,
    aimYaw,
    aimPitch,
    fireMain,
    fireMg,
    toggleAmmo,
    toggleHatch,
    deploySmoke,
    isGunnerZoomed: Boolean(wantShot && isHalted),
    aiViewMode: ai.viewMode,
    aiViewZoom: ai.viewZoom,
    aiLookYaw: ai.lookYaw,
    aiLookPitch: ai.lookPitch,
  };
}

import { getAircraftSpec } from '../../shared/aircraftTypes.js';
import { getGameModeSpec } from '../../shared/gameModes.js';
import { getTerrainHeight } from '../../shared/terrainMath.js';
import { AIRCRAFT_CONFIG as CFG, GRAVITY, GUN_CONFIG } from './constants.js';
import { Quat, Vec3, clamp } from './math.js';

const SKILL_PROFILES = {
  rookie: { leadScale: 0.68, wobbleAmp: 20, fireDot: -0.994, maxRange: 480, turnScale: 0.78, useWep: false, staleSec: 5.5, burstGate: true },
  normal: { leadScale: 0.94, wobbleAmp: 3, fireDot: -0.993, maxRange: 720, turnScale: 1.00, useWep: true, staleSec: 4.2, burstGate: false },
  veteran: { leadScale: 0.98, wobbleAmp: 0, fireDot: -0.995, maxRange: 760, turnScale: 1.05, useWep: true, staleSec: 3.6, burstGate: false },
  ace: { leadScale: 1.00, wobbleAmp: 0, fireDot: -0.995, maxRange: 800, turnScale: 1.12, useWep: true, staleSec: 3.2, burstGate: false },
};

function computeBallisticLead(shooterPos, shooterVel, targetPos, targetVel, muzzleSpeed, drag = GUN_CONFIG.bulletDrag, leadScale = 1.0) {
  const dist0 = Math.hypot(targetPos.x - shooterPos.x, targetPos.y - shooterPos.y, targetPos.z - shooterPos.z);
  let t = clamp(dist0 / Math.max(200, muzzleSpeed), 0, 2.0);
  for (let iter = 0; iter < 2; iter++) {
    const effSpd = muzzleSpeed / (1 + 0.5 * drag * muzzleSpeed * t);
    const px = targetPos.x + (targetVel.x - shooterVel.x) * t;
    const py = targetPos.y + (targetVel.y - shooterVel.y) * t + 0.5 * GRAVITY * t * t;
    const pz = targetPos.z + (targetVel.z - shooterVel.z) * t;
    const d = Math.hypot(px - shooterPos.x, py - shooterPos.y, pz - shooterPos.z);
    t = clamp(d / Math.max(200, effSpd), 0, 2.0);
  }
  const ts = t * leadScale;
  return {
    x: targetPos.x + (targetVel.x - shooterVel.x) * ts,
    y: targetPos.y + (targetVel.y - shooterVel.y) * ts + 0.5 * GRAVITY * ts * ts,
    z: targetPos.z + (targetVel.z - shooterVel.z) * ts,
    tHit: ts,
  };
}

function resolveEffectiveTactic(ac, spec) {
  if (ac.passiveTarget || ac.aiTactic === 'passive') return 'passive';
  if (ac.aiTactic === 'dogfight' || ac.aiTactic === 'bnz' || ac.aiTactic === 'aggressive' || ac.aiTactic === 'wingman' || ac.aiTactic === 'evasive') {
    return ac.aiTactic;
  }
  // 'auto': match aircraft historical strength
  return spec.aiDefaultTactic || 'bnz';
}

/**
 * Select the formation leader for a wingman AI on the same team.
 * Priority: lowest-id human teammate > lowest-id non-wingman AI > lowest-id earlier wingman AI.
 */
export function selectWingmanLeader(ac, world) {
  if (!ac?.team || !Array.isArray(world?.aircraft)) return null;
  const mates = world.aircraft.filter(
    (other) => other.id !== ac.id && other.team === ac.team && other.alive && !other.rtbMode
  );
  if (mates.length === 0) return null;

  const humans = mates.filter((m) => m.controller === 'human').sort((a, b) => a.id - b.id);
  if (humans.length > 0) return humans[0];

  const combatAis = mates.filter((m) => m.aiTactic !== 'wingman' && m.aiTactic !== 'passive' && m.aiTactic !== 'evasive').sort((a, b) => a.id - b.id);
  if (combatAis.length > 0) return combatAis[0];

  const earlierWingmen = mates.filter((m) => m.id < ac.id).sort((a, b) => a.id - b.id);
  return earlierWingmen[0] || null;
}

function wrapAngle(a) {
  let r = a;
  while (r > Math.PI) r -= Math.PI * 2;
  while (r <= -Math.PI) r += Math.PI * 2;
  return r;
}

function getHorizontalBasis(quat) {
  const fwdRaw = Quat.rotateVec({ x: 0, y: 0, z: -1 }, quat);
  const fLen = Math.hypot(fwdRaw.x, fwdRaw.z);
  const fwd = fLen > 0.01 ? { x: fwdRaw.x / fLen, y: 0, z: fwdRaw.z / fLen } : { x: 0, y: 0, z: -1 };
  const right = { x: -fwd.z, y: 0, z: fwd.x };
  return { fwd, right };
}

function computeWingmanPlan(ac, leader, world, sideBias) {
  const enemies = world.aircraft.filter(
    (e) => e.alive && !e.rtbMode && e.team && e.team !== ac.team && e.id !== ac.id
  );
  const { fwd: lFwd, right: lRight } = getHorizontalBasis(leader.quat);
  const leaderFwd3 = Quat.rotateVec({ x: 0, y: 0, z: -1 }, leader.quat);

  // Collision guard if wingman drifts too close to leader
  const toLeader = Vec3.sub(leader.pos, ac.pos);
  const leaderDist = Vec3.length(toLeader);
  if (leaderDist < 60) {
    const breakPos = {
      x: leader.pos.x + lRight.x * sideBias * 120,
      y: Math.max(leader.pos.y + 35, getTerrainHeight(leader.pos.x, leader.pos.z) + 220),
      z: leader.pos.z + lRight.z * sideBias * 120,
    };
    return { role: 'formation', targetEnemy: null, aimPos: breakPos, desiredSpeed: leader.airspeed, suppressFire: true };
  }

  // State A: Leader-Six Rescue — peel off enemies close behind leader pointing toward them
  let threat = null;
  let threatDist = 650;
  for (const e of enemies) {
    const toL = Vec3.sub(leader.pos, e.pos);
    const d = Vec3.length(toL);
    if (d > threatDist || d < 1) continue;
    const eFwd = Quat.rotateVec({ x: 0, y: 0, z: -1 }, e.quat);
    const dotToLeader = Vec3.dot(eFwd, Vec3.scale(toL, 1 / d));
    if (dotToLeader > 0.65) {
      threat = e;
      threatDist = d;
    }
  }
  if (threat) {
    return { role: 'rescue', targetEnemy: threat, aimPos: null, desiredSpeed: null, suppressFire: false };
  }

  // State B: Target Split / High Cover — avoid dogpiling the leader's current target
  let leaderTarget = null;
  let leaderTargetDist = 900;
  for (const e of enemies) {
    const toE = Vec3.sub(e.pos, leader.pos);
    const d = Vec3.length(toE);
    if (d > leaderTargetDist || d < 1) continue;
    const dotFromLeader = Vec3.dot(leaderFwd3, Vec3.scale(toE, 1 / d));
    if (dotFromLeader > 0.60) {
      leaderTarget = e;
      leaderTargetDist = d;
    }
  }
  if (leaderTarget) {
    let otherEnemy = null;
    let otherDist = 1600;
    for (const e of enemies) {
      if (e === leaderTarget) continue;
      const d = Vec3.length(Vec3.sub(e.pos, ac.pos));
      if (d < otherDist) {
        otherEnemy = e;
        otherDist = d;
      }
    }
    if (otherEnemy) {
      return { role: 'split', targetEnemy: otherEnemy, aimPos: null, desiredSpeed: null, suppressFire: false };
    }
    if (leaderTargetDist < 650) {
      const cx = leaderTarget.pos.x + lRight.x * sideBias * 220;
      const cz = leaderTarget.pos.z + lRight.z * sideBias * 220;
      const cy = clamp(leaderTarget.pos.y + 190, getTerrainHeight(cx, cz) + 220, 1900);
      return {
        role: 'high_cover',
        targetEnemy: leaderTarget,
        aimPos: { x: cx, y: cy, z: cz },
        desiredSpeed: null,
        suppressFire: true,
      };
    }
  }

  // State C: Rotte Formation Escort when no enemies are close
  const anyNearLeader = enemies.some((e) => Vec3.length(Vec3.sub(e.pos, leader.pos)) < 1150);
  const anyNearSelf = enemies.some((e) => Vec3.length(Vec3.sub(e.pos, ac.pos)) < 850);
  if (!anyNearLeader && !anyNearSelf) {
    const sx = leader.pos.x + lRight.x * sideBias * 115 - lFwd.x * 85 + leader.vel.x * 0.65;
    const sz = leader.pos.z + lRight.z * sideBias * 115 - lFwd.z * 85 + leader.vel.z * 0.65;
    const sy = Math.max(leader.pos.y + 45 + leader.vel.y * 0.4, getTerrainHeight(sx, sz) + 220);
    const slotErr = Vec3.dot(Vec3.sub({ x: sx, y: sy, z: sz }, ac.pos), lFwd);
    const desiredSpeed = clamp(leader.airspeed + slotErr * 0.25, 65, 220);
    return {
      role: 'formation',
      targetEnemy: null,
      aimPos: { x: sx, y: sy, z: sz },
      desiredSpeed,
      suppressFire: true,
    };
  }

  return null;
}

function emptyAiInput(name) {
  return {
    source: 'ai',
    deviceName: name,
    roll: 0,
    pitch: 0,
    yaw: 0,
    lookX: 0,
    lookY: 0,
    firePrimary: false,
    fireSecondary: false,
    zoom: false,
    throttleUp: false,
    throttleDown: false,
    throttleTarget: 0.9,
    toggleView: false,
    respawn: false,
    toggleGear: false,
    cycleFlaps: false,
    brake: false,
  };
}

/**
 * Select nearest alive opposing-team aircraft for multi-aircraft dogfights.
 */
export function selectBestTarget(ac, world) {
  const modeId = world.rules?.gameMode || 'dogfight';
  const modeSpec = getGameModeSpec(modeId);
  const isFfa = !modeSpec.isTeamMode && Boolean(modeSpec.pvpDamage);

  let kingAc = null;
  if (modeId === 'king_hunt' && world.modeManager?.kingId != null && ac.id !== world.modeManager.kingId) {
    const k = world.getAircraft(world.modeManager.kingId);
    if (k && k.alive && !k.rtbMode && k.id !== ac.id) kingAc = k;
  }

  let best = null;
  let bestDistSq = Infinity;
  for (const other of world.aircraft) {
    if (!other.alive || other.rtbMode || other.id === ac.id) continue;
    if (!isFfa && ac.team && other.team === ac.team) continue;
    const dx = other.pos.x - ac.pos.x;
    const dy = other.pos.y - ac.pos.y;
    const dz = other.pos.z - ac.pos.z;
    const dSq = dx * dx + dy * dy + dz * dz;
    if (dSq < bestDistSq) {
      bestDistSq = dSq;
      best = other;
    }
  }
  if (kingAc && bestDistSq > 220 * 220) {
    return kingAc;
  }
  return best;
}

/**
 * Autonomous WW2 dogfight AI pilot operating directly on the 6DoF realistic flight model.
 * Uses bank-and-pull pursuit, lead prediction, stall/energy recovery, terrain avoidance,
 * and anti-collision merge breaks so multi-aircraft teams fight dynamically over the island chain.
 */
export function computeAiInput(ac, enemyArg, world, dt = 1 / 60) {
  const input = emptyAiInput(`AI Pilot (${ac.name})`);
  if (!ac.alive || ac.rtbMode) return input;

  const activeModeId = world.rules?.gameMode || 'dogfight';
  const modeSpec = getGameModeSpec(activeModeId);
  const isFfa = !modeSpec.isTeamMode && Boolean(modeSpec.pvpDamage);
  let enemy = enemyArg && enemyArg.alive && (isFfa || enemyArg.team !== ac.team)
    ? enemyArg
    : selectBestTarget(ac, world);

  const sideBias = ac.id % 2 === 1 ? 1 : -1;
  const distFromCenter = Math.hypot(ac.pos.x, ac.pos.z);
  const euler = Quat.toEulerYawPitchRoll(ac.quat);

  const spec = getAircraftSpec(ac.aircraftType);
  const stallMs = (spec.vStallLandKmh || 115) / 3.6;
  const takeoffMs = (spec.vTakeoffKmh || 175) / 3.6;
  const lowSpeedThresh = spec.isSeaplane
    ? Math.max(30, stallMs * 1.32)
    : Math.max(54, stallMs * 1.55);
  const safeClimbSpeed = spec.isSeaplane
    ? Math.max(44, takeoffMs * 1.28)
    : Math.max(66, takeoffMs * 1.25);
  const climbPitchTarget = spec.aiClimbPitchRad ?? (spec.isSeaplane ? 0.16 : 0.28);
  const climbPitchGain = spec.isSeaplane ? 1.8 : 2.2;
  const skill = SKILL_PROFILES[ac.aiSkill] || SKILL_PROFILES.normal;
  const tactic = resolveEffectiveTactic(ac, spec);
  const isPassive = tactic === 'passive';
  const isEvasive = tactic === 'evasive';
  const modeObj = world.modeManager?.getAiObjective?.(ac) || null;

  // --- 0. Automated Runway / Water Takeoff & Climb-Out Sequence ---
  if (ac.onGround) {
    // Hold brakes during the initial runway countdown (allow mild run-up) and lock straight takeoff heading/lane
    if ((world.startHoldTimer || 0) > 0) {
      ac.aiTakeoffHeading = -euler.yaw;
      ac.aiTakeoffOrigin = { x: ac.pos.x, y: ac.pos.y, z: ac.pos.z };
      ac.aiTakeoffWaitSec = 0;
      input.throttleTarget = 0.45;
      input.brake = true;
      input.roll = 0;
      input.yaw = 0;
      input.pitch = 0;
      input.firePrimary = false;
      return input;
    }

    if (ac.aiTakeoffHeading == null || !ac.aiTakeoffOrigin) {
      ac.aiTakeoffHeading = -euler.yaw;
      ac.aiTakeoffOrigin = { x: ac.pos.x, y: ac.pos.y, z: ac.pos.z };
      ac.aiTakeoffWaitSec = 0;
    }

    // Yield briefly if another aircraft is ahead in the same column, with bounded wait
    // so an idle/stationary aircraft (e.g. human player at row 0) never deadlocks the AI behind it
    const myFwd = Quat.rotateVec({ x: 0, y: 0, z: -1 }, ac.quat);
    const myRight = Quat.rotateVec({ x: 1, y: 0, z: 0 }, ac.quat);
    let waitAhead = false;
    if (ac.airspeed < 4.0) {
      const waited = ac.aiTakeoffWaitSec || 0;
      let blockedByRolling = false;
      let blockedByStationary = false;
      for (const mate of world.aircraft) {
        if (!mate.alive || mate.id === ac.id || !mate.onGround) continue;
        const toMate = Vec3.sub(mate.pos, ac.pos);
        const dist = Vec3.length(toMate);
        const latDist = Math.abs(Vec3.dot(toMate, myRight));
        if (dist > 1 && dist < 52 && latDist < 11 && Vec3.dot(toMate, myFwd) > 5) {
          if (mate.airspeed >= 2.5) blockedByRolling = true;
          else blockedByStationary = true;
        }
      }
      if (blockedByRolling && waited < 5.0) {
        waitAhead = true;
      } else if (blockedByStationary && waited < 1.0) {
        waitAhead = true;
      }
      if (waitAhead) {
        ac.aiTakeoffWaitSec = waited + dt;
      }
    }

    const torqueFactor = spec.propTorqueFactor ?? 1.0;
    const rotSpeed = spec.isSeaplane
      ? Math.max(26, ((spec.vTakeoffKmh || 120) / 3.6) * 0.78)
      : Math.max(38, ((spec.vTakeoffKmh || 180) / 3.6) * 0.78);
    input.throttleTarget = waitAhead ? 0.0 : 1.0;
    input.brake = waitAhead;
    input.roll = 0;
    if (waitAhead) {
      input.yaw = 0;
    } else {
      // Feedforward P-factor cancellation + closed-loop heading & lateral lane hold
      const curHdg = -euler.yaw;
      const hdgErr = wrapAngle(curHdg - ac.aiTakeoffHeading);
      const laneRight = { x: Math.cos(ac.aiTakeoffHeading), y: 0, z: -Math.sin(ac.aiTakeoffHeading) };
      const latErr = (ac.pos.x - ac.aiTakeoffOrigin.x) * laneRight.x + (ac.pos.z - ac.aiTakeoffOrigin.z) * laneRight.z;
      const steerAuth = Math.max(0.25, (0.35 + 0.65 * clamp(ac.airspeed / 38, 0, 1)) * (ac.airspeed > 1.5 ? 1 : 0.25));
      const pFactorFF = ac.airspeed > 1.5
        ? (0.045 * torqueFactor * clamp(ac.throttle || 1, 0, 1.12) * clamp(1 - ac.airspeed / 50, 0, 1)) / (0.95 * steerAuth)
        : 0;
      input.yaw = clamp(pFactorFF + hdgErr * 4.5 - latErr * 0.08, -0.85, 0.85);
    }
    input.pitch = ac.airspeed >= rotSpeed ? 0.95 : (spec.gearLayout === 'tricycle' ? 0 : spec.isSeaplane ? 0.08 : -0.15);
    return input;
  }
  ac.aiTakeoffHeading = null;
  ac.aiTakeoffOrigin = null;
  ac.aiTakeoffWaitSec = 0;

  // Right after takeoff, retract gear (for landplanes) while climbing straight to safe altitude
  if (!spec.isSeaplane && ac.agl < 160 && ac.gearTarget > 0.5) {
    input.toggleGear = true;
  }
  if (ac.agl < 135 && ac.pos.y < 165 && (!modeObj?.lowAltFloor || ac.agl < 24 || ac.gearPos > 0.5 || ac.airspeed < 55)) {
    const speedMargin = clamp((ac.airspeed - lowSpeedThresh) / Math.max(10, safeClimbSpeed - lowSpeedThresh), 0, 1);
    const targetPitch = climbPitchTarget * (0.35 + 0.65 * speedMargin);
    input.roll = clamp(-euler.roll * 1.6, -1, 1);
    input.pitch = clamp((targetPitch - euler.pitch) * climbPitchGain - ac.omega.x * 0.25, -0.35, 0.65);
    input.throttleTarget = spec.hasWep !== false ? CFG.wepMultiplier : 1.0;
    return input;
  }
  // Ensure gear stays retracted once airborne in combat
  if (!spec.isSeaplane && ac.agl > 150 && ac.gearTarget > 0.5) {
    input.toggleGear = true;
  }

  // --- 1. Terrain / Sea avoidance (highest priority, checks 1.6s and 3.0s ahead) ---
  const p1X = ac.pos.x + ac.vel.x * 1.6;
  const p1Y = ac.pos.y + ac.vel.y * 1.6;
  const p1Z = ac.pos.z + ac.vel.z * 1.6;
  const p2X = ac.pos.x + ac.vel.x * 3.0;
  const p2Y = ac.pos.y + ac.vel.y * 3.0;
  const p2Z = ac.pos.z + ac.vel.z * 3.0;
  const currentTerrain = getTerrainHeight(ac.pos.x, ac.pos.z);
  const agl = ac.pos.y - currentTerrain;
  const predAgl1 = p1Y - getTerrainHeight(p1X, p1Z);
  const predAgl2 = p2Y - getTerrainHeight(p2X, p2Z);

  const terrainFloor = modeObj?.lowAltFloor ? 34 : 240;
  const aglFloor = modeObj?.lowAltFloor ? 34 : 280;
  const pred1Floor = modeObj?.lowAltFloor ? 28 : 230;
  const pred2Floor = modeObj?.lowAltFloor ? 24 : 200;
  if (ac.pos.y < terrainFloor || agl < aglFloor || predAgl1 < pred1Floor || predAgl2 < pred2Floor) {
    // Roll wings level and climb at a speed-aware target pitch (avoids stall porpoising on lower-powered planes)
    const urgentClear = agl < 110 || predAgl1 < 90 || ac.vel.y < -15;
    const speedMargin = clamp((ac.airspeed - lowSpeedThresh) / Math.max(10, safeClimbSpeed - lowSpeedThresh), 0, 1);
    const avoidPitch = urgentClear
      ? (spec.isSeaplane ? 0.24 : 0.36)
      : (ac.airspeed < lowSpeedThresh + 5 && agl > 60 ? 0.05 : climbPitchTarget * (0.35 + 0.65 * speedMargin));
    input.roll = clamp(-euler.roll * 1.8, -1, 1);
    input.pitch = clamp((avoidPitch - euler.pitch) * climbPitchGain - ac.omega.x * 0.25, -0.35, 0.85);
    input.yaw = 0;
    input.throttleTarget = spec.hasWep === false || ac.engineTemp > 102 ? 1.0 : CFG.wepMultiplier;
    return input;
  }

  // --- 2. Stall / Low-energy recovery ---
  if (ac.stallFactor > 0.08 || ac.airspeed < lowSpeedThresh || ac.alpha > 0.21) {
    input.roll = clamp(-euler.roll * 1.2, -0.75, 0.75);
    input.pitch = clamp((-0.14 - euler.pitch) * 1.8 - ac.omega.x * 0.2, -0.55, 0.15);
    input.yaw = clamp(-ac.beta * 1.8, -0.8, 0.8);
    input.throttleTarget = spec.hasWep === false || ac.engineTemp > 103 ? 1.0 : CFG.wepMultiplier;
    return input;
  }

  // --- 3. Select tactical aim point ---
  let aimPos;
  let distToEnemy = Infinity;
  let breakAway = false;

  let modeTargetPos = null;
  if (modeObj && activeModeId !== 'dogfight') {
    aimPos = { ...modeObj.pos };
    distToEnemy = Vec3.length(Vec3.sub(aimPos, ac.pos));
    modeTargetPos = aimPos;
  }

  let wingmanPlan = null;
  if (tactic === 'wingman' && !modeTargetPos && modeSpec.isTeamMode) {
    const leader = selectWingmanLeader(ac, world);
    if (leader) {
      wingmanPlan = computeWingmanPlan(ac, leader, world, sideBias);
      if (wingmanPlan?.targetEnemy) enemy = wingmanPlan.targetEnemy;
    }
  }
  ac.aiWingmanRole = wingmanPlan?.role || null;

  if (modeTargetPos) {
    // Guided toward active game mode objective (balloon / race gate / landing / low-alt orbit)
  } else if (wingmanPlan?.aimPos) {
    aimPos = wingmanPlan.aimPos;
    distToEnemy = enemy ? Vec3.length(Vec3.sub(enemy.pos, ac.pos)) : Vec3.length(Vec3.sub(aimPos, ac.pos));
  } else if (isPassive) {
    // Harmless test-flight target drone: smooth steady orbit around central island, never fires
    const orbitAngle = world.simTime * 0.08 + ac.id * 1.3;
    aimPos = {
      x: Math.cos(orbitAngle) * 1200,
      y: 850,
      z: Math.sin(orbitAngle) * 1200,
    };
  } else if (isEvasive) {
    // Unarmed evasive target: patrols smoothly until approached, then breaks & weaves defensively
    if (distFromCenter > 3800) {
      aimPos = { x: 0, y: 900 + sideBias * 60, z: 0 };
    } else if (enemy && enemy.alive) {
      const toEnemy = Vec3.sub(enemy.pos, ac.pos);
      distToEnemy = Vec3.length(toEnemy);
      if (distToEnemy < 1100) {
        const breakSign = Math.sin(world.simTime * 0.7 + ac.id * 1.9) >= 0 ? 1 : -1;
        const hLen = Math.hypot(toEnemy.x, toEnemy.z);
        const horiz = hLen > 1 ? { x: toEnemy.x / hLen, y: 0, z: toEnemy.z / hLen } : { x: 0, y: 0, z: -1 };
        const perp = { x: -horiz.z * breakSign, y: 0, z: horiz.x * breakSign };
        const latDist = distToEnemy < 520 ? 420 : 450;
        const awayDist = distToEnemy < 520 ? 180 : 220;
        const weaveAlt = Math.cos(world.simTime * 1.1 + ac.id) * (distToEnemy < 520 ? 140 : 80);
        const tx = ac.pos.x + perp.x * latDist - horiz.x * awayDist;
        const tz = ac.pos.z + perp.z * latDist - horiz.z * awayDist;
        const minAlt = getTerrainHeight(tx, tz) + 240;
        aimPos = { x: tx, y: clamp(ac.pos.y + weaveAlt, minAlt, 1650), z: tz };
      } else {
        const orbitAngle = world.simTime * 0.10 + ac.id * 1.3;
        aimPos = {
          x: Math.cos(orbitAngle) * 1300,
          y: 880,
          z: Math.sin(orbitAngle) * 1300,
        };
      }
    } else {
      const orbitAngle = world.simTime * 0.10 + ac.id * 1.3;
      aimPos = {
        x: Math.cos(orbitAngle) * 1300,
        y: 880,
        z: Math.sin(orbitAngle) * 1300,
      };
    }
  } else if (distFromCenter > 4600) {
    // Turn back toward central volcano island
    aimPos = { x: 0, y: 920 + sideBias * 60, z: 0 };
  } else if (!enemy || !enemy.alive) {
    // Orbit patrol around central island while waiting for respawn
    const orbitAngle = world.simTime * 0.28 + (ac.id === 1 ? 0 : Math.PI);
    aimPos = {
      x: Math.cos(orbitAngle) * 1100,
      y: 950 + sideBias * 80,
      z: Math.sin(orbitAngle) * 1100,
    };
  } else {
    const toEnemy = Vec3.sub(enemy.pos, ac.pos);
    distToEnemy = Vec3.length(toEnemy);
    const relVel = Vec3.sub(enemy.vel, ac.vel);
    const closingSpeed = -Vec3.dot(relVel, Vec3.scale(toEnemy, 1 / Math.max(1, distToEnemy)));

    if (typeof ac.aiBnzClimbTimer !== 'number') ac.aiBnzClimbTimer = 0;
    if (ac.aiBnzClimbTimer > 0) ac.aiBnzClimbTimer = Math.max(0, ac.aiBnzClimbTimer - dt);

    const mergeDist = tactic === 'aggressive' ? 95 : 135;
    // Prevent mid-air collision on tight head-on merge and create asymmetric dogfight break
    if (distToEnemy < mergeDist && closingSpeed > 15) {
      breakAway = true;
      if (tactic === 'bnz' && ac.airspeed > 120) ac.aiBnzClimbTimer = 2.2;
      const right = Quat.rotateVec({ x: 1, y: 0, z: 0 }, ac.quat);
      const up = Quat.rotateVec({ x: 0, y: 1, z: 0 }, ac.quat);
      aimPos = Vec3.add(
        ac.pos,
        Vec3.addScaled(
          Vec3.addScaled(Vec3.scale(Quat.rotateVec({ x: 0, y: 0, z: -1 }, ac.quat), 260), right, sideBias * 180),
          up,
          sideBias * 70
        )
      );
    } else if (
      tactic === 'bnz' &&
      (ac.aiBnzClimbTimer > 0 || (distToEnemy > 700 && ac.pos.y < enemy.pos.y - 120 && ac.pos.y < 1650))
    ) {
      // Boom & Zoom: gain altitude advantage before diving in for a firing pass
      const targetAlt = Math.min(1800, enemy.pos.y + 340);
      if (ac.pos.y >= enemy.pos.y + 220 && ac.aiBnzClimbTimer <= 0) {
        const muzzleSpd = spec.gun?.muzzleSpeed || GUN_CONFIG.muzzleSpeed;
        const bulletDrag = spec.gun?.bulletDrag ?? GUN_CONFIG.bulletDrag;
        const lead = computeBallisticLead(ac.pos, ac.vel, enemy.pos, enemy.vel, muzzleSpd, bulletDrag, skill.leadScale);
        aimPos = { x: lead.x, y: lead.y, z: lead.z };
      } else {
        const offsetDir = Vec3.normalize({ x: ac.pos.x - enemy.pos.x, y: 0, z: ac.pos.z - enemy.pos.z });
        aimPos = {
          x: enemy.pos.x + offsetDir.x * 650,
          y: targetAlt,
          z: enemy.pos.z + offsetDir.z * 650,
        };
      }
      const aimTerrain = getTerrainHeight(aimPos.x, aimPos.z);
      if (aimPos.y < aimTerrain + 210) aimPos.y = aimTerrain + 210;
    } else {
      // Exact iterative ballistic lead prediction (1.0x shooter velocity + drag)
      const muzzleSpd = spec.gun?.muzzleSpeed || GUN_CONFIG.muzzleSpeed;
      const bulletDrag = spec.gun?.bulletDrag ?? GUN_CONFIG.bulletDrag;
      const lead = computeBallisticLead(ac.pos, ac.vel, enemy.pos, enemy.vel, muzzleSpd, bulletDrag, skill.leadScale);
      const mergeWobble = distToEnemy > 900 ? Math.sin(world.simTime * 0.8 + ac.id * 2.1) * 45 : 0;
      const skillWobble = Math.sin(world.simTime * 1.1 + ac.id * 2.1) * skill.wobbleAmp;
      aimPos = {
        x: lead.x + (mergeWobble + skillWobble) * sideBias,
        y: lead.y,
        z: lead.z,
      };
      // Clamp target altitude above local terrain
      const aimTerrain = getTerrainHeight(aimPos.x, aimPos.z);
      if (aimPos.y < aimTerrain + 210) aimPos.y = aimTerrain + 210;
    }
  }

  // Transform aim direction into aircraft local coordinates (+X right, +Y up, -Z nose)
  const dirWorld = Vec3.normalize(Vec3.sub(aimPos, ac.pos));
  const dLead = Quat.inverseRotateVec(dirWorld, ac.quat);
  let d = dLead;

  // --- 4. Bank-and-pull steering (with cooldown-gated High Yo-Yo stalemate breaker) ---
  if (typeof ac.aiStaleTurnTime !== 'number') ac.aiStaleTurnTime = 0;
  if (typeof ac.aiYoYoTimer !== 'number') ac.aiYoYoTimer = 0;
  ac.aiYoYoCooldown = Math.max(0, (ac.aiYoYoCooldown || 0) - dt);

  if (enemy && enemy.alive && distToEnemy < 520 && Math.abs(euler.roll) > 0.65 && dLead.z > -0.97) {
    ac.aiStaleTurnTime += dt;
  } else {
    ac.aiStaleTurnTime = Math.max(0, ac.aiStaleTurnTime - dt * (tactic === 'aggressive' ? 2.2 : 1.5));
  }
  if (
    ac.aiStaleTurnTime > skill.staleSec &&
    ac.aiYoYoTimer <= 0 &&
    ac.aiYoYoCooldown <= 0 &&
    ac.airspeed > lowSpeedThresh + 14 &&
    ac.pos.y < 1350 &&
    !isPassive && !isEvasive && !modeTargetPos
  ) {
    ac.aiYoYoTimer = 2.0;
    ac.aiYoYoCooldown = 8.0;
    ac.aiStaleTurnTime = 0;
  }

  let rollCmd = 0;
  let pitchCmd = 0;
  let yawCmd = 0;
  let yoYoClimbActive = false;

  if (ac.aiYoYoTimer > 0 && enemy && enemy.alive && !breakAway && !isPassive && !isEvasive && !modeTargetPos) {
    ac.aiYoYoTimer = Math.max(0, ac.aiYoYoTimer - dt);
    if (ac.aiYoYoTimer > 0.7) {
      // Phase 1: modest oblique climb over the enemy turn circle to shrink turn radius
      const yoApex = {
        x: enemy.pos.x + enemy.vel.x * 0.45,
        y: Math.min(1450, enemy.pos.y + 120),
        z: enemy.pos.z + enemy.vel.z * 0.45,
      };
      d = Quat.inverseRotateVec(Vec3.normalize(Vec3.sub(yoApex, ac.pos)), ac.quat);
      yoYoClimbActive = true;
    }
    // Phase 2 (<= 0.7s): d stays equal to dLead so AI dives back onto the true lead point!
  }

  const fineAim = d.z < -0.95 && !breakAway && !yoYoClimbActive;
  if (fineAim) {
    // Bank-preserving fine tracking (overcome prop torque & weathervane stability onto lead)
    const bankAbs = Math.abs(euler.roll);
    const levelTerm = bankAbs < 0.40 ? -euler.roll * 0.14 : 0;
    rollCmd = clamp(d.x * 7.5 + levelTerm, -0.88, 0.88);
    // Feedforward turn-rate elevator bias when banked so nose crosses & stays on lead point
    const bankFF = bankAbs > 0.55 && d.y > -0.02 ? 0.32 * clamp((bankAbs - 0.45) / 0.8, 0, 1) : 0;
    pitchCmd = clamp(d.y * 16.0 * skill.turnScale + bankFF, -0.95, 1.0);
    yawCmd = clamp(d.x * 12.0 * skill.turnScale, -0.95, 0.95);
  } else {
    // Aggressive pursuit turn: roll lift vector toward target, then pull hard
    const desiredBank = Math.atan2(d.x, Math.max(0.08, d.y));
    const rollScale = d.z > 0.25 ? 0.95 : 1.25;
    rollCmd = clamp(desiredBank * rollScale, -1, 1);

    // Preserve corner energy scaled to each aircraft's speed band
    const cornerFloor = spec.isSeaplane ? 38 : 60;
    const cornerSpan = spec.isSeaplane ? 18 : 30;
    const energyFactor = clamp((ac.airspeed - cornerFloor) / cornerSpan, 0.35, 1.0);
    const dmgAgility = (ac.smokeLevel || 0) > 0.35 ? 0.85 : 1.0;
    const pullAlignment = clamp((d.y + 0.30) / 0.72, 0, 1);
    const turnDemand = (d.z > 0 ? 0.92 : Math.max(pullAlignment, 0.28)) * dmgAgility * skill.turnScale;
    pitchCmd = clamp(turnDemand * energyFactor * (d.y >= -0.05 || d.z > 0 ? 0.96 : -0.45), -0.65, 1.0);

    // Coordinated rudder to reduce sideslip during banked turns
    yawCmd = clamp(d.x * 0.75 - ac.beta * 1.4, -0.75, 0.75);
  }

  // Respect per-aircraft AoA margin and pilot G-load limits
  const aoaLimit = (spec.stallAlpha || CFG.stallAlpha) * 0.86;
  if (ac.alpha > aoaLimit && pitchCmd > 0) {
    pitchCmd *= clamp(1 - (ac.alpha - aoaLimit) / 0.06, 0.12, 1);
  }
  if (world.rules?.enableGloc !== false && pitchCmd > 0) {
    const glocEaseThresh = (ac.aiSkill === 'ace' || ac.aiSkill === 'veteran') ? 0.78 : (ac.aiSkill === 'rookie' ? 0.94 : 0.86);
    if (ac.blackout > glocEaseThresh) {
      pitchCmd *= clamp(1 - (ac.blackout - glocEaseThresh) * 2.2, 0.35, 1);
    }
  }

  // Also avoid diving too steeply below 380m
  if (ac.pos.y < 380 && euler.pitch < -0.25 && pitchCmd < 0.2) {
    pitchCmd = 0.45;
  }

  // Add subtle roll damping so AI doesn't twitch
  input.roll = clamp(rollCmd + ac.omega.z * 0.08, -1, 1);
  input.pitch = clamp(pitchCmd - ac.omega.x * 0.08, -1, 1);
  input.yaw = clamp(yawCmd + ac.omega.y * 0.06, -1, 1);

  if (isPassive && !modeTargetPos) {
    input.throttleTarget = 0.72;
    input.firePrimary = false;
    input.zoom = false;
    return input;
  }

  // --- 5. Natural Throttle & WEP Decision (minimum 2.5s hold + wide hysteresis, NO spamming!) ---
  if (typeof ac.aiThrottleTimer !== 'number') ac.aiThrottleTimer = 0;
  if (typeof ac.aiDesiredThrottle !== 'number') ac.aiDesiredThrottle = 1.0;
  ac.aiThrottleTimer -= dt;

  const isRocket = spec.propulsion === 'rocket';
  const canUseWep = skill.useWep && (isRocket ? !ac.rocketFuelEmpty : (spec.hasWep !== false && !ac.wepEmpty));
  if (isRocket && ac.rocketFuelEmpty) {
    ac.aiDesiredThrottle = 0;
    ac.aiThrottleTimer = 2.0;
  } else if ((!canUseWep || (!isRocket && ac.engineTemp >= 112)) && ac.aiDesiredThrottle > 1.0) {
    ac.aiDesiredThrottle = 1.0; // ease off to MIL before 120°C engine damage!
    ac.aiThrottleTimer = 2.5;
  } else if (ac.aiThrottleTimer <= 0) {
    let nextThr = isRocket ? 0.65 : 1.0;
    const wepDist = tactic === 'aggressive' ? 500 : 720;
    if (isRocket) {
      if (distToEnemy < 260 && enemy && ac.airspeed > enemy.airspeed + 45) {
        nextThr = 0.0; // glide to avoid massive overshoot
      } else if (canUseWep && (ac.rocketFuel ?? 0) > 75 && (distToEnemy > 1100 || ac.airspeed < 120)) {
        nextThr = spec.wepMultiplier || 1.35; // brief dual-chamber boost to climb/intercept
      } else if (ac.airspeed > 220) {
        nextThr = 0.45; // cruise chamber to conserve fuel
      } else {
        nextThr = 0.78;
      }
    } else if (distToEnemy < 220 && enemy && ac.airspeed > enemy.airspeed + 28) {
      nextThr = 0.40; // throttle back cleanly to avoid overshooting enemy six
    } else if (canUseWep && ac.engineTemp < 98 && (distToEnemy > wepDist || ac.airspeed < 82)) {
      nextThr = spec.wepMultiplier || CFG.wepMultiplier; // commit to WEP for chase or energy recovery
    } else if (distToEnemy < 420 && ac.airspeed > 138) {
      nextThr = 0.70; // comfortable turning cruise
    } else {
      nextThr = 1.0; // standard combat MIL power (never overheats)
    }
    if (nextThr !== ac.aiDesiredThrottle) {
      ac.aiDesiredThrottle = nextThr;
      ac.aiThrottleTimer = 2.5; // commit for at least 2.5 seconds before reconsidering
    } else {
      ac.aiThrottleTimer = 1.0;
    }
  }
  if (isEvasive && !modeTargetPos) {
    const canEvasiveWep =
      skill.useWep && (spec.propulsion === 'rocket' ? !ac.rocketFuelEmpty : (spec.hasWep !== false && !ac.wepEmpty && ac.engineTemp < 102));
    input.throttleTarget = distToEnemy < 1100 ? (canEvasiveWep ? (spec.wepMultiplier || CFG.wepMultiplier) : 1.0) : 0.78;
  } else if (modeTargetPos && modeObj?.throttleBoost) {
    input.throttleTarget = ac.engineTemp > 106 ? 1.0 : (spec.wepMultiplier || CFG.wepMultiplier);
  } else if (wingmanPlan?.desiredSpeed != null && !isRocket) {
    const spdErr = wingmanPlan.desiredSpeed - ac.airspeed;
    input.throttleTarget = clamp(0.76 + spdErr * 0.015, 0.35, canUseWep && ac.engineTemp < 98 ? (spec.wepMultiplier || CFG.wepMultiplier) : 1.0);
  } else {
    input.throttleTarget = ac.aiDesiredThrottle;
  }

  // --- 6. Guns firing solution ---
  if (isEvasive || wingmanPlan?.suppressFire || world.isCombatSafeActive?.()) {
    input.firePrimary = false;
    input.zoom = false;
  } else if (modeTargetPos) {
    const hasAmmo = (ac.weapons?.[0]?.ammo ?? 0) > 0;
    input.firePrimary = Boolean(modeObj?.shouldFire) && hasAmmo && distToEnemy >= 60 && distToEnemy <= 720 && d.z < -0.985;
    input.zoom = Boolean(modeObj?.shouldFire) && distToEnemy < 520 && d.z < -0.95;
  } else if (enemy && enemy.alive && !breakAway) {
    const maxFireRange = skill.maxRange + (tactic === 'aggressive' ? 80 : 0);
    const inRange = distToEnemy >= 55 && distToEnemy <= maxFireRange;
    const effFireDot = distToEnemy < 260 ? Math.max(skill.fireDot, -0.990) : skill.fireDot;
    const onTarget = dLead.z < effFireDot;
    const hasAmmo = (ac.weapons?.[0]?.ammo ?? 0) > 0;
    const burstOk = !skill.burstGate || (world.simTime % 2.4) < 0.9;
    input.firePrimary = inRange && onTarget && hasAmmo && burstOk;
    input.zoom = distToEnemy < 540 && dLead.z < -0.94;
  }

  return input;
}

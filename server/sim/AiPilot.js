import { getAircraftSpec } from '../../shared/aircraftTypes.js';
import { getGameModeSpec } from '../../shared/gameModes.js';
import { getTerrainHeight } from '../../shared/terrainMath.js';
import { AIRCRAFT_CONFIG as CFG, GRAVITY, GUN_CONFIG } from './constants.js';
import { Quat, Vec3, clamp } from './math.js';

const SKILL_PROFILES = {
  rookie: { leadScale: 0.65, wobbleAmp: 22, fireDot: -0.994, maxRange: 480, turnScale: 0.78, useWep: false, staleSec: 4.5, burstGate: true },
  normal: { leadScale: 1.00, wobbleAmp: 0, fireDot: -0.988, maxRange: 760, turnScale: 1.00, useWep: true, staleSec: 6.0, burstGate: false },
  veteran: { leadScale: 1.00, wobbleAmp: 0, fireDot: -0.984, maxRange: 800, turnScale: 1.04, useWep: true, staleSec: 7.5, burstGate: false },
  ace: { leadScale: 1.00, wobbleAmp: 0, fireDot: -0.980, maxRange: 840, turnScale: 1.08, useWep: true, staleSec: 9.0, burstGate: false },
};

function resolveEffectiveTactic(ac, spec) {
  if (ac.passiveTarget || ac.aiTactic === 'passive') return 'passive';
  if (ac.aiTactic === 'dogfight' || ac.aiTactic === 'bnz' || ac.aiTactic === 'aggressive') {
    return ac.aiTactic;
  }
  // 'auto': match aircraft historical strength
  if (spec.id === 'zero' || spec.id === 'savoia' || spec.id === 'spitfire') return 'dogfight';
  return 'bnz';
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
  const enemy = enemyArg && enemyArg.alive && (isFfa || enemyArg.team !== ac.team)
    ? enemyArg
    : selectBestTarget(ac, world);

  const sideBias = ac.id % 2 === 1 ? 1 : -1;
  const distFromCenter = Math.hypot(ac.pos.x, ac.pos.z);
  const euler = Quat.toEulerYawPitchRoll(ac.quat);

  const spec = getAircraftSpec(ac.aircraftType);
  const skill = SKILL_PROFILES[ac.aiSkill] || SKILL_PROFILES.normal;
  const tactic = resolveEffectiveTactic(ac, spec);
  const isPassive = tactic === 'passive';
  const modeObj = world.modeManager?.getAiObjective?.(ac) || null;

  // --- 0. Automated Runway / Water Takeoff & Climb-Out Sequence ---
  if (ac.onGround) {
    // Yield briefly if a teammate is rolling directly ahead on the same runway/lane
    const myFwd = Quat.rotateVec({ x: 0, y: 0, z: -1 }, ac.quat);
    let waitAhead = false;
    for (const mate of world.aircraft) {
      if (!mate.alive || mate.id === ac.id || mate.team !== ac.team || !mate.onGround) continue;
      const toMate = Vec3.sub(mate.pos, ac.pos);
      const dist = Vec3.length(toMate);
      if (dist > 1 && dist < 52 && Vec3.dot(toMate, myFwd) > 5) {
        waitAhead = true;
        break;
      }
    }

    const torqueFactor = spec.propTorqueFactor ?? 1.0;
    const rotSpeed = spec.isSeaplane
      ? Math.max(26, ((spec.vTakeoffKmh || 120) / 3.6) * 0.78)
      : Math.max(38, ((spec.vTakeoffKmh || 180) / 3.6) * 0.78);
    input.throttleTarget = waitAhead ? 0.0 : 1.0;
    input.brake = waitAhead;
    input.roll = 0;
    input.yaw = waitAhead ? 0 : clamp(0.055 * torqueFactor * (1 - clamp(ac.airspeed / 45, 0, 1)), -0.12, 0.12);
    input.pitch = ac.airspeed >= rotSpeed ? 0.95 : (spec.gearLayout === 'tricycle' ? 0 : spec.isSeaplane ? 0.08 : -0.15);
    return input;
  }

  // Right after takeoff, retract gear (for landplanes) while climbing straight to safe altitude
  if (!spec.isSeaplane && ac.agl < 160 && ac.gearTarget > 0.5) {
    input.toggleGear = true;
  }
  if (ac.agl < 135 && ac.pos.y < 165 && (!modeObj?.lowAltFloor || ac.agl < 24 || ac.gearPos > 0.5 || ac.airspeed < 55)) {
    input.roll = clamp(-euler.roll * 1.6, -1, 1);
    input.pitch = clamp(0.45 - euler.pitch * 0.6, 0.15, 0.75);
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
    // Roll wings level and pull firmly upward with full power to clear terrain ridges
    input.roll = clamp(-euler.roll * 1.8, -1, 1);
    input.pitch = clamp(0.8 - euler.pitch * 0.65, 0.35, 1.0);
    input.yaw = 0;
    input.throttleTarget = ac.engineTemp > 102 ? 1.0 : CFG.wepMultiplier;
    return input;
  }

  // --- 2. Stall / Low-energy recovery ---
  const lowSpeedThresh = spec.isSeaplane ? 40 : 56;
  if (ac.stallFactor > 0.08 || ac.airspeed < lowSpeedThresh || ac.alpha > 0.21) {
    input.roll = clamp(-euler.roll * 1.2, -0.75, 0.75);
    input.pitch = -0.35;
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

  if (modeTargetPos) {
    // Guided toward active game mode objective (balloon / race gate / landing / low-alt orbit)
  } else if (isPassive) {
    // Harmless test-flight target drone: smooth steady orbit around central island, never fires
    const orbitAngle = world.simTime * 0.08 + ac.id * 1.3;
    aimPos = {
      x: Math.cos(orbitAngle) * 1200,
      y: 850,
      z: Math.sin(orbitAngle) * 1200,
    };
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

    const mergeDist = tactic === 'aggressive' ? 95 : 165;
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
        const tHit = clamp(distToEnemy / muzzleSpd, 0, 1.8) * skill.leadScale;
        aimPos = {
          x: enemy.pos.x + (enemy.vel.x - ac.vel.x * 0.18) * tHit,
          y: enemy.pos.y + (enemy.vel.y - ac.vel.y * 0.18) * tHit + 0.5 * GRAVITY * tHit * tHit,
          z: enemy.pos.z + (enemy.vel.z - ac.vel.z * 0.18) * tHit,
        };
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
      // Ballistic lead prediction scaled by AI skill level
      const muzzleSpd = spec.gun?.muzzleSpeed || GUN_CONFIG.muzzleSpeed;
      const tHit = clamp(distToEnemy / muzzleSpd, 0, 1.8) * skill.leadScale;
      const mergeWobble = distToEnemy > 900 ? Math.sin(world.simTime * 0.8 + ac.id * 2.1) * 45 : 0;
      const skillWobble = Math.sin(world.simTime * 1.1 + ac.id * 2.1) * skill.wobbleAmp;
      aimPos = {
        x: enemy.pos.x + (enemy.vel.x - ac.vel.x * 0.18) * tHit + (mergeWobble + skillWobble) * sideBias,
        y: enemy.pos.y + (enemy.vel.y - ac.vel.y * 0.18) * tHit + 0.5 * GRAVITY * tHit * tHit,
        z: enemy.pos.z + (enemy.vel.z - ac.vel.z * 0.18) * tHit,
      };
      // Clamp target altitude above local terrain
      const aimTerrain = getTerrainHeight(aimPos.x, aimPos.z);
      if (aimPos.y < aimTerrain + 210) aimPos.y = aimTerrain + 210;
    }
  }

  // Transform aim direction into aircraft local coordinates (+X right, +Y up, -Z nose)
  const dirWorld = Vec3.normalize(Vec3.sub(aimPos, ac.pos));
  const d = Quat.inverseRotateVec(dirWorld, ac.quat);

  // --- 4. Bank-and-pull steering (with stalemate breakaway after prolonged tight turning) ---
  if (typeof ac.aiStaleTurnTime !== 'number') ac.aiStaleTurnTime = 0;
  if (typeof ac.aiExtendTimer !== 'number') ac.aiExtendTimer = 0;

  const inFrontCone = d.z < -0.94;
  if (enemy && enemy.alive && distToEnemy < 460 && Math.abs(euler.roll) > 0.7 && !inFrontCone) {
    ac.aiStaleTurnTime += dt;
  } else {
    ac.aiStaleTurnTime = Math.max(0, ac.aiStaleTurnTime - dt * (tactic === 'aggressive' ? 2.2 : 1.5));
  }
  if (ac.aiStaleTurnTime > skill.staleSec && ac.aiExtendTimer <= 0) {
    ac.aiExtendTimer = 3.5;
    ac.aiStaleTurnTime = 0;
  }

  let rollCmd = 0;
  let pitchCmd = 0;
  let yawCmd = 0;

  if (ac.aiExtendTimer > 0 && !breakAway) {
    ac.aiExtendTimer -= dt;
    // Brief straight climb/extend to break endless circle stalemates
    rollCmd = clamp(-euler.roll * 1.2, -0.5, 0.5);
    pitchCmd = clamp(0.18 - euler.pitch * 0.6, -0.15, 0.35);
    yawCmd = clamp(-ac.beta * 1.2, -0.4, 0.4);
  } else if (inFrontCone && !breakAway) {
    // Fine gunsight tracking: gentle wing leveling + direct pitch/rudder lead
    rollCmd = clamp(d.x * 3.0 - euler.roll * 0.14, -0.85, 0.85);
    pitchCmd = clamp(d.y * 7.5 * skill.turnScale, -0.95, 0.95);
    yawCmd = clamp(d.x * 5.2 * skill.turnScale, -0.92, 0.92);
  } else {
    // Aggressive pursuit turn: roll lift vector toward target, then pull
    const desiredBank = Math.atan2(d.x, Math.max(0.08, d.y));
    // Damp roll when target is nearly inverted behind us to avoid oscillatory roll reversals
    const rollScale = d.z > 0.2 ? 0.95 : 1.15;
    rollCmd = clamp(desiredBank * rollScale, -1, 1);

    // Preserve corner energy: ease off hard pull if speed drops below ~260 km/h
    const energyFactor = clamp((ac.airspeed - 60) / 30, 0.35, 1.0);
    const dmgAgility = (ac.smokeLevel || 0) > 0.35 ? 0.85 : 1.0;
    const pullAlignment = clamp((d.y + 0.35) / 0.85, 0, 1);
    const turnDemand = (d.z > 0 ? 0.9 : Math.max(pullAlignment, 0.25)) * dmgAgility * skill.turnScale;
    pitchCmd = clamp(turnDemand * energyFactor * (d.y >= -0.05 || d.z > 0 ? 0.9 : -0.4), -0.65, 0.92);

    // Coordinated rudder to reduce sideslip during banked turns
    yawCmd = clamp(d.x * 0.75 - ac.beta * 1.4, -0.75, 0.75);
  }

  // Respect AoA and pilot G-load limits like an experienced fighter pilot
  if (ac.alpha > 0.19 && pitchCmd > 0) {
    pitchCmd *= clamp(1 - (ac.alpha - 0.19) / 0.08, 0.1, 1);
  }
  if (ac.blackout > 0.45 && pitchCmd > 0) {
    pitchCmd *= clamp(1 - (ac.blackout - 0.45) * 1.2, 0.25, 1);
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
  if (modeTargetPos && modeObj?.throttleBoost) {
    input.throttleTarget = ac.engineTemp > 106 ? 1.0 : (spec.wepMultiplier || CFG.wepMultiplier);
  } else {
    input.throttleTarget = ac.aiDesiredThrottle;
  }

  // --- 6. Guns firing solution ---
  if (modeTargetPos) {
    const hasAmmo = (ac.weapons?.[0]?.ammo ?? 0) > 0;
    input.firePrimary = Boolean(modeObj?.shouldFire) && hasAmmo && distToEnemy >= 60 && distToEnemy <= 720 && d.z < -0.985;
    input.zoom = Boolean(modeObj?.shouldFire) && distToEnemy < 520 && d.z < -0.95;
  } else if (enemy && enemy.alive && !breakAway) {
    const maxFireRange = skill.maxRange + (tactic === 'aggressive' ? 80 : 0);
    const inRange = distToEnemy >= 55 && distToEnemy <= maxFireRange;
    const onTarget = d.z < skill.fireDot;
    const hasAmmo = (ac.weapons?.[0]?.ammo ?? 0) > 0;
    const burstOk = !skill.burstGate || (world.simTime % 2.4) < 0.9;
    input.firePrimary = inRange && onTarget && hasAmmo && burstOk;
    input.zoom = distToEnemy < 540 && d.z < -0.94;
  }

  return input;
}

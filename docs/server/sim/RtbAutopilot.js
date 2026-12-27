import { getAircraftSpec } from '../../shared/aircraftTypes.js';
import {
  ISLANDS,
  SEAPLANE_ZONES,
  getNearestRunway,
  getNearestSeaplaneZone,
  getTerrainHeight,
} from '../../shared/terrainMath.js';
import { AIRCRAFT_CONFIG as CFG } from './constants.js';
import { Quat, Vec3, clamp, lerp, moveToward } from './math.js';

function wrapAngle(a) {
  let r = a;
  while (r > Math.PI) r -= Math.PI * 2;
  while (r < -Math.PI) r += Math.PI * 2;
  return r;
}

function getHomeBase(ac, spec) {
  const isSeaplane = Boolean(spec.isSeaplane);
  if (isSeaplane) {
    const waterHeight = spec.waterHeight || 1.65;
    let zone = ac.rtbBaseId ? SEAPLANE_ZONES.find((z) => z.id === ac.rtbBaseId) : null;
    let headingRad = ac.rtbHeadingRad;
    if (!zone || typeof headingRad !== 'number') {
      const nearest = getNearestSeaplaneZone(ac.pos.x, ac.pos.z);
      zone = nearest.zone;
      headingRad = nearest.headingRad;
      ac.rtbBaseId = zone.id;
      ac.rtbHeadingRad = headingRad;
    }
    return {
      isSeaplane: true,
      centerX: zone.x,
      centerZ: zone.z,
      surfaceY: waterHeight,
      headingRad,
      length: zone.length,
    };
  }
  let island = ac.rtbBaseId ? ISLANDS.find((it) => it.id === ac.rtbBaseId && it.runway) : null;
  let headingRad = ac.rtbHeadingRad;
  if (!island || typeof headingRad !== 'number') {
    const nearest = getNearestRunway(ac.pos.x, ac.pos.z);
    island = nearest.island;
    headingRad = nearest.headingRad;
    ac.rtbBaseId = island.id;
    ac.rtbHeadingRad = headingRad;
  }
  return {
    isSeaplane: false,
    centerX: island.runway.x,
    centerZ: island.runway.z,
    surfaceY: island.runway.elevation + 0.6 + 1.95,
    headingRad,
    length: island.runway.length,
  };
}

/**
 * Deterministic 4-phase forced auto-landing (RTB) autopilot.
 * Phases: 'approach' -> 'final' -> 'rollout' -> 'repairing' -> exit RTB.
 */
export function stepRtbAutopilot(ac, world, dt) {
  const spec = getAircraftSpec(ac.aircraftType);
  const base = getHomeBase(ac, spec);
  const { isSeaplane, centerX, centerZ, surfaceY, headingRad, length } = base;

  const fx = -Math.sin(headingRad);
  const fz = -Math.cos(headingRad);
  const rx = Math.cos(headingRad);
  const rz = -Math.sin(headingRad);

  const tdOffset = length * 0.28;
  const tdX = centerX - fx * tdOffset;
  const tdZ = centerZ - fz * tdOffset;

  const fafX = centerX - fx * 1250;
  const fafZ = centerZ - fz * 1250;
  const fafY = isSeaplane ? 160 : Math.max(surfaceY + 230, 260);

  ac.rtbTimer = (ac.rtbTimer || 0) + dt;
  ac.outOfBounds = false;
  ac.firing = false;
  ac.repairing = false;
  ac.braking = false;
  ac.airbrake = false;
  ac.stallFactor = 0;
  ac.buffet = 0;
  ac.blackout = 0;
  ac.redout = 0;
  ac.glocTimer = 0;
  ac.glocHoldTimer = 0;
  ac.gLoad = 1.0;

  if (!ac.rtbPhase) ac.rtbPhase = 'approach';

  const restPitch = isSeaplane ? 0.04 : (spec.gearLayout === 'tricycle' ? 0 : 0.14);

  // Safety timeout so RTB can never hang indefinitely
  if (ac.rtbTimer > 45 && ac.rtbPhase !== 'rollout' && ac.rtbPhase !== 'repairing') {
    const startSpd = 25;
    ac.pos = { x: tdX, y: surfaceY, z: tdZ };
    ac.vel = { x: fx * startSpd, y: 0, z: fz * startSpd };
    ac.airspeed = startSpd;
    const qYaw = Quat.fromAxisAngle({ x: 0, y: 1, z: 0 }, headingRad);
    const qPitch = Quat.fromAxisAngle({ x: 1, y: 0, z: 0 }, restPitch);
    ac.quat = Quat.normalize(Quat.multiply(qYaw, qPitch));
    ac.omega = { x: 0, y: 0, z: 0 };
    ac.onGround = true;
    ac.onRunway = !isSeaplane;
    ac.onWater = isSeaplane;
    ac.inWaterZone = isSeaplane;
    ac.gearTarget = isSeaplane ? 0 : 1;
    ac.gearPos = ac.gearTarget;
    ac.flapStage = 2;
    ac.flapPos = 1.0;
    ac.rtbPhase = 'rollout';
  }

  const currentEuler = Quat.toEulerYawPitchRoll(ac.quat);
  let curHeading = -currentEuler.yaw;
  let curPitch = currentEuler.pitch;
  let curRoll = currentEuler.roll;

  if (ac.rtbPhase === 'approach') {
    ac.onGround = false;
    ac.onRunway = false;
    ac.onWater = false;
    ac.throttle = 0.55;
    ac.throttleCmd = 0.55;
    ac.smokeLevel = Math.max(ac.smokeLevel || 0, 0.75);
    if (ac.smokeType === 'none') ac.smokeType = 'dark';

    const dxFaf = fafX - ac.pos.x;
    const dzFaf = fafZ - ac.pos.z;
    const distFaf = Math.hypot(dxFaf, dzFaf);

    // Check if already lined up behind touchdown point on approach corridor
    const relX = ac.pos.x - centerX;
    const relZ = ac.pos.z - centerZ;
    const along = relX * fx + relZ * fz;
    const lateral = Math.abs(relX * rx + relZ * rz);
    const hdgDiffToRunway = Math.abs(wrapAngle(curHeading - headingRad));

    if (distFaf < 240 || (along >= -1600 && along <= -550 && lateral < 260 && hdgDiffToRunway < 0.6)) {
      ac.rtbPhase = 'final';
    } else {
      const targetSpd = Math.max((spec.vLandKmh || 145) * 1.25, 175) / 3.6;
      const curSpd = moveToward(Math.max(ac.airspeed || targetSpd, 40), targetSpd, 16 * dt);
      const desiredHeading = Math.atan2(-dxFaf, -dzFaf);
      const hdgErr = wrapAngle(desiredHeading - curHeading);
      const maxTurnRate = 1.15;
      const turnDelta = clamp(hdgErr, -maxTurnRate * dt, maxTurnRate * dt);
      curHeading = wrapAngle(curHeading + turnDelta);
      const targetBank = clamp(-(hdgErr * 0.9), -0.68, 0.68);
      curRoll = lerp(curRoll, targetBank, Math.min(1, dt * 3.5));

      const terrainFloor = getTerrainHeight(ac.pos.x, ac.pos.z) + 95;
      const targetAlt = Math.max(fafY, terrainFloor);
      const altErr = targetAlt - ac.pos.y;
      const desiredPitch = clamp(altErr * 0.015, -0.24, 0.28);
      curPitch = lerp(curPitch, desiredPitch, Math.min(1, dt * 3.0));

      const qYaw = Quat.fromAxisAngle({ x: 0, y: 1, z: 0 }, curHeading);
      const qPitch = Quat.fromAxisAngle({ x: 1, y: 0, z: 0 }, curPitch);
      const qRoll = Quat.fromAxisAngle({ x: 0, y: 0, z: 1 }, curRoll);
      ac.quat = Quat.normalize(Quat.multiply(Quat.multiply(qYaw, qPitch), qRoll));

      const fwd = Quat.rotateVec({ x: 0, y: 0, z: -1 }, ac.quat);
      ac.vel = Vec3.scale(fwd, curSpd);
      ac.pos = Vec3.addScaled(ac.pos, ac.vel, dt);
      const floorNow = getTerrainHeight(ac.pos.x, ac.pos.z) + 35;
      if (ac.pos.y < floorNow) ac.pos.y = floorNow;
      ac.airspeed = curSpd;
      ac.climbRate = ac.vel.y;
      ac.agl = Math.max(0, ac.pos.y - getTerrainHeight(ac.pos.x, ac.pos.z));
      ac.omega = { x: 0, y: 0, z: 0 };
    }
  }

  if (ac.rtbPhase === 'final') {
    ac.onGround = false;
    ac.onRunway = false;
    ac.onWater = false;
    ac.gearTarget = isSeaplane ? 0 : 1;
    ac.gearPos = moveToward(ac.gearPos ?? 0, ac.gearTarget, dt / 2.0);
    ac.flapStage = 2;
    ac.flapPos = moveToward(ac.flapPos ?? 0, 1.0, dt / 1.4);
    ac.throttle = 0.28;
    ac.throttleCmd = 0.28;
    ac.smokeLevel = Math.max(ac.smokeLevel || 0, 0.65);

    const dxTd = tdX - ac.pos.x;
    const dzTd = tdZ - ac.pos.z;
    const distToTd = Math.hypot(dxTd, dzTd);

    const landSpd = Math.max(30, (spec.vLandKmh || 145) / 3.6);
    const curSpd = moveToward(Math.max(ac.airspeed || landSpd, 30), landSpd, 14 * dt);

    // Blend heading toward touchdown point and runway centerline alignment
    const aimHeading = distToTd > 60 ? Math.atan2(-dxTd, -dzTd) : headingRad;
    const hdgErr = wrapAngle(aimHeading - curHeading);
    curHeading = wrapAngle(curHeading + clamp(hdgErr, -1.25 * dt, 1.25 * dt));
    const targetBank = clamp(-(hdgErr * 0.8), -0.45, 0.45);
    curRoll = lerp(curRoll, targetBank, Math.min(1, dt * 4.0));

    let slopeY = surfaceY + clamp(distToTd * 0.14, 0, 260);
    if (distToTd > 220) {
      slopeY = Math.max(slopeY, getTerrainHeight(ac.pos.x, ac.pos.z) + 24);
    } else {
      const flareT = clamp(distToTd / 220, 0, 1);
      slopeY = lerp(surfaceY, slopeY, flareT);
    }
    const altErr = slopeY - ac.pos.y;
    const desiredPitch = clamp(altErr * 0.03, -0.26, 0.20);
    curPitch = lerp(curPitch, desiredPitch, Math.min(1, dt * 3.5));

    const qYaw = Quat.fromAxisAngle({ x: 0, y: 1, z: 0 }, curHeading);
    const qPitch = Quat.fromAxisAngle({ x: 1, y: 0, z: 0 }, curPitch);
    const qRoll = Quat.fromAxisAngle({ x: 0, y: 0, z: 1 }, curRoll);
    ac.quat = Quat.normalize(Quat.multiply(Quat.multiply(qYaw, qPitch), qRoll));

    const fwd = Quat.rotateVec({ x: 0, y: 0, z: -1 }, ac.quat);
    ac.vel = Vec3.scale(fwd, curSpd);
    ac.pos = Vec3.addScaled(ac.pos, ac.vel, dt);

    const newDistTd = Math.hypot(tdX - ac.pos.x, tdZ - ac.pos.z);
    if (newDistTd < 95 || (newDistTd < 220 && ac.pos.y <= surfaceY + 1.2)) {
      if (newDistTd < 45 || ac.pos.y <= surfaceY + 4) {
        ac.pos.x = tdX;
        ac.pos.z = tdZ;
        ac.pos.y = surfaceY;
        ac.vel = { x: fx * curSpd, y: 0, z: fz * curSpd };
        ac.airspeed = curSpd;
        ac.climbRate = 0;
        ac.onGround = true;
        ac.onRunway = !isSeaplane;
        ac.onWater = isSeaplane;
        ac.inWaterZone = isSeaplane;
        ac.gearPos = ac.gearTarget;
        ac.omega = { x: 0, y: 0, z: 0 };
        ac.rtbPhase = 'rollout';
      }
    }
    ac.airspeed = Vec3.length(ac.vel);
    ac.climbRate = ac.vel.y;
    ac.agl = Math.max(0, ac.pos.y - getTerrainHeight(ac.pos.x, ac.pos.z));
  }

  if (ac.rtbPhase === 'rollout') {
    ac.onGround = true;
    ac.onRunway = !isSeaplane;
    ac.onWater = isSeaplane;
    ac.inWaterZone = isSeaplane;
    ac.braking = true;
    ac.throttle = 0;
    ac.throttleCmd = 0;
    ac.gearTarget = isSeaplane ? 0 : 1;
    ac.gearPos = ac.gearTarget;
    ac.flapStage = 2;
    ac.flapPos = 1.0;

    curHeading = wrapAngle(curHeading + clamp(wrapAngle(headingRad - curHeading), -2.5 * dt, 2.5 * dt));
    curPitch = lerp(curPitch, restPitch, Math.min(1, dt * 6));
    curRoll = lerp(curRoll, 0, Math.min(1, dt * 6));

    const qYaw = Quat.fromAxisAngle({ x: 0, y: 1, z: 0 }, curHeading);
    const qPitch = Quat.fromAxisAngle({ x: 1, y: 0, z: 0 }, curPitch);
    const qRoll = Quat.fromAxisAngle({ x: 0, y: 0, z: 1 }, curRoll);
    ac.quat = Quat.normalize(Quat.multiply(Quat.multiply(qYaw, qPitch), qRoll));

    const nextSpd = Math.max(0, (ac.airspeed || 0) - 9.5 * dt);
    ac.vel = { x: fx * nextSpd, y: 0, z: fz * nextSpd };
    ac.pos.x += ac.vel.x * dt;
    ac.pos.z += ac.vel.z * dt;
    ac.pos.y = surfaceY;

    // Keep aircraft strictly within runway/sea lane bounds during rollout
    const relX = ac.pos.x - centerX;
    const relZ = ac.pos.z - centerZ;
    const along = relX * fx + relZ * fz;
    const maxAlong = length * 0.44;
    if (Math.abs(along) > maxAlong) {
      const clampedAlong = clamp(along, -maxAlong, maxAlong);
      ac.pos.x = centerX + fx * clampedAlong;
      ac.pos.z = centerZ + fz * clampedAlong;
    }

    ac.airspeed = nextSpd;
    ac.climbRate = 0;
    ac.agl = isSeaplane ? surfaceY : 1.95;
    ac.omega = { x: 0, y: 0, z: 0 };

    if (nextSpd <= 1.5) {
      ac.vel = Vec3.create(0, 0, 0);
      ac.airspeed = 0;
      ac.rtbPhase = 'repairing';
    }
  }

  if (ac.rtbPhase === 'repairing') {
    ac.onGround = true;
    ac.onRunway = !isSeaplane;
    ac.onWater = isSeaplane;
    ac.inWaterZone = isSeaplane;
    ac.repairing = true;
    ac.braking = true;
    ac.throttle = 0;
    ac.throttleCmd = 0;
    ac.vel = Vec3.create(0, 0, 0);
    ac.airspeed = 0;
    ac.climbRate = 0;
    ac.pos.y = surfaceY;

    ac.hp = Math.min(ac.maxHp, ac.hp + (ac.maxHp / 2.5) * dt);
    ac.smokeLevel = Math.max(0, (ac.smokeLevel || 0) - 0.6 * dt);

    if (ac.isRocket) {
      ac.rocketFuel = Math.min(ac.rocketFuelMax, ac.rocketFuel + 160 * dt);
      ac.rocketFuelEmpty = false;
    } else if (ac.hasWep) {
      ac.wepFuel = Math.min(CFG.wepMaxSeconds, ac.wepFuel + 120 * dt);
      ac.wepEmpty = false;
    }
    for (const w of ac.weapons) {
      if (w.ammo < w.maxAmmo) {
        w.ammo = Math.min(w.maxAmmo, w.ammo + Math.max(2, Math.round(240 * dt)));
      }
    }

    const ammoFull = ac.weapons.every((w) => w.ammo >= w.maxAmmo);
    const fuelFull = ac.isRocket ? ac.rocketFuel >= ac.rocketFuelMax : (!ac.hasWep || ac.wepFuel >= CFG.wepMaxSeconds);
    if (ac.hp >= ac.maxHp && ammoFull && fuelFull) {
      ac.partDamage = { engine: 0, tail: 0, wingLeft: 0, wingRight: 0, fuselage: 0 };
      ac.engineDamaged = false;
      ac.engineFailed = false;
      ac.overheatWear = 0;
      ac.overheated = false;
      ac.engineHot = false;
      ac.engineTemp = CFG.tempAmbient + 12;
      ac.smokeLevel = 0;
      ac.smokeType = 'none';
      ac.rtbMode = false;
      ac.downedState = 'none';
      ac.rtbPhase = null;
      ac.rtbBaseId = null;
      ac.rtbHeadingRad = null;
      ac.rtbTimer = 0;
      ac.repairing = false;
      ac.braking = false;
      world.emitEvent({ type: 'rtbComplete', playerId: ac.id });
    }
  }

  // Update visual prop/turbine spin during RTB
  if (ac.isRocket) {
    ac.rpm = Math.round(clamp(ac.throttle, 0, 1.35) * 1000);
    ac.propAngle = (ac.propAngle + Math.max(0, ac.airspeed) * 0.45 * dt) % (Math.PI * 2);
  } else {
    ac.rpm = 700 + 1800 * clamp(ac.throttle, 0, 1);
    ac.propAngle = (ac.propAngle + (ac.rpm / 60) * Math.PI * 2 * dt * 0.18) % (Math.PI * 2);
  }
  ac.flightTime += dt;
}

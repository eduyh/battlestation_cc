import { getAircraftSpec } from '../../shared/aircraftTypes.js';
import { getRunwaySurfaceAt, getSeaplaneZoneAt, getTerrainHeight } from '../../shared/terrainMath.js';
import {
  AIRCRAFT_CONFIG as CFG,
  GRAVITY,
  SCALE_HEIGHT,
  SEA_LEVEL_RHO,
} from './constants.js';
import { Quat, Vec3, clamp, lerp, moveToward } from './math.js';

const GEAR_HEIGHT = 1.95; // meters from wheel contact to aircraft CG origin
const FLAP_TARGETS = [0, 0.43, 1.0]; // 0 = UP, 1 = COMBAT (15°), 2 = LANDING (35°)
const TAILDAGGER_PITCH = 0.14; // ~8 deg nose-up resting on tailwheel

/**
 * Compute propeller thrust (N) given throttle (0..1.12), airspeed (m/s),
 * atmospheric density ratio (rho / rho0), engine power factor, and aircraft spec.
 */
function computeThrust(throttle, airspeed, densityRatio, powerFactor, spec) {
  const effectiveThrottle = Math.max(0, throttle) * powerFactor;
  if (effectiveThrottle <= 0.001) return 0;

  const altPowerFactor = Math.pow(Math.max(0.25, densityRatio), 0.72);
  const shaftPower = spec.maxPower * effectiveThrottle * altPowerFactor;

  const v = Math.max(0, airspeed);
  const propEff =
    CFG.propEfficiencyMax *
    (0.55 + 0.45 * clamp(v / CFG.propPeakSpeed, 0, 1)) *
    (1 - 0.12 * clamp((v - 160) / 100, 0, 1));

  const powerThrust = (shaftPower * propEff) / Math.max(v, 38);
  const staticBlend = Math.exp(-v / 45);
  const staticThrust = spec.maxStaticThrust * effectiveThrottle * altPowerFactor;

  return staticThrust * staticBlend + powerThrust * (1 - staticBlend);
}

/**
 * Advance a single WW2 propeller aircraft by dt seconds using 6DoF aerodynamics,
 * per-aircraft-type specs, gear/flaps (no break limits), and taildragger ground roll physics.
 */
export function stepAircraft(ac, input, dt, options = {}) {
  if (!ac.alive) {
    ac.propAngle = (ac.propAngle + 8 * dt) % (Math.PI * 2);
    return { crashed: false, outOfBounds: false };
  }

  const spec = getAircraftSpec(ac.aircraftType);
  const isRocket = spec.propulsion === 'rocket';
  const rocketFuelMax = spec.rocketFuelMax || 360;
  const isSeaplane = Boolean(spec.isSeaplane);
  const waterHeight = spec.waterHeight || 1.65;
  const isTricycle = spec.gearLayout === 'tricycle';
  const torqueFactor = spec.propTorqueFactor ?? 1.0;

  if (isRocket && typeof ac.rocketFuel !== 'number') {
    ac.rocketFuel = rocketFuelMax;
  }

  // --- Landing Gear (fixed hull/floats for seaplanes, retractable wheels otherwise) & Auto-Flaps ---
  if (isSeaplane) {
    ac.gearTarget = 0;
    ac.gearPos = 0;
  } else {
    if (input.toggleGear) {
      ac.gearTarget = ac.gearTarget > 0.5 ? 0 : 1;
    }
    ac.gearPos = moveToward(ac.gearPos ?? 0, ac.gearTarget ?? 0, dt / 2.2);
  }
  ac.braking = Boolean(input.brake);
  ac.airbrake = !ac.onGround && Boolean(spec.hasAirbrake) && Boolean(input.brake);
  ac.inWaterZone = Boolean(getSeaplaneZoneAt(ac.pos.x, ac.pos.z));

  // --- Continuous Throttle with 100% MIL detent + re-press WEP & 5-Min WEP Reserve ---
  const hasWep = spec.hasWep !== false;
  const wepMul = hasWep ? (spec.wepMultiplier || CFG.wepMultiplier) : 1.0;
  if (typeof ac.throttleCmd !== 'number') ac.throttleCmd = ac.throttle ?? 0.75;
  if (typeof ac.wepFuel !== 'number') ac.wepFuel = hasWep && !isRocket ? CFG.wepMaxSeconds : 0;
  const wepEmpty = isRocket ? (ac.rocketFuel <= 0) : (hasWep && ac.wepFuel <= 0);
  const canUseWep = hasWep && !wepEmpty;
  ac.wepEmpty = wepEmpty;

  if (typeof input.throttleTarget === 'number') {
    const maxAllowed = canUseWep ? wepMul : 1.0;
    ac.throttleCmd = clamp(input.throttleTarget, 0, maxAllowed);
  } else {
    // Smooth hold-to-adjust with crisp 100% MIL detent + re-press for WEP (if equipped)
    const holdUp = Boolean(input.throttleHoldUp);
    const holdDown = Boolean(input.throttleHoldDown);
    if (input.throttleStepUp) {
      if (ac.throttleCmd >= 0.995) {
        if (canUseWep) ac.throttleCmd = wepMul;
      } else {
        ac.throttleCmd = Math.min(1.0, ac.throttleCmd + 0.05);
      }
    } else if (holdUp && ac.throttleCmd < 1.0) {
      ac.throttleCmd = Math.min(1.0, ac.throttleCmd + 0.62 * dt);
    }

    if (input.throttleStepDown) {
      if (ac.throttleCmd > 1.0) {
        ac.throttleCmd = 1.0;
      } else {
        ac.throttleCmd = Math.max(0.0, ac.throttleCmd - 0.05);
      }
    } else if (holdDown) {
      if (ac.throttleCmd > 1.0) {
        ac.throttleCmd = 1.0;
      } else {
        ac.throttleCmd = Math.max(0.0, ac.throttleCmd - 0.65 * dt);
      }
    }
    if (!canUseWep && ac.throttleCmd > 1.0) {
      ac.throttleCmd = 1.0;
    }
  }

  // Smooth spool response (instant shutoff on rocket flame-out)
  if (isRocket && ac.rocketFuel <= 0) {
    ac.rocketFuel = 0;
    ac.rocketFuelEmpty = true;
    ac.throttleCmd = 0;
    ac.throttle = moveToward(ac.throttle, 0, 4.0 * dt);
  } else {
    ac.throttle = moveToward(ac.throttle, ac.throttleCmd, 1.8 * dt);
  }

  // --- Local airflow & atmosphere (used by both aerodynamics and radiator cooling) ---
  const vLocal = Quat.inverseRotateVec(ac.vel, ac.quat);
  const airspeed = Vec3.length(vLocal);
  const forwardSpeed = Math.max(1.0, -vLocal.z);

  if (isRocket) {
    if (ac.rocketFuel > 0) {
      ac.rocketFuelEmpty = false;
      if (ac.throttle > 0.01) {
        const burnRate = ac.throttle > 1.0 ? ac.throttle * 1.15 : ac.throttle;
        ac.rocketFuel = Math.max(0, ac.rocketFuel - burnRate * dt);
        if (ac.rocketFuel <= 0) {
          ac.rocketFuel = 0;
          ac.rocketFuelEmpty = true;
          ac.throttleCmd = 0;
        }
      }
    }
    const targetTemp = 45 + clamp(ac.throttle, 0, 1.3) * 42;
    ac.engineTemp = moveToward(ac.engineTemp, targetTemp, 8 * dt);
    ac.engineHot = false;
    ac.overheated = false;
    ac.overheatWear = 0;
  } else {
    // Consume 5-min WEP reserve & apply airflow-dependent radiator cooling
    const inWep = hasWep && ac.throttle > 1.005;
    const airflowNorm = clamp((airspeed - 60) / 90, 0, 1);
    if (inWep) {
      ac.wepFuel = Math.max(0, ac.wepFuel - dt);
      if (ac.wepFuel <= 0) {
        ac.wepEmpty = true;
        ac.throttleCmd = Math.min(1.0, ac.throttleCmd);
        if (ac.throttleNotch > 3) ac.throttleNotch = 3;
      }
      // Low-speed / dogfight (~60-85 m/s): ~94-115s to 120°C; high-speed (~145 m/s): ~4-5 min
      const heatRate = 0.36 - 0.24 * airflowNorm;
      ac.engineTemp = Math.min(CFG.tempWepMax, ac.engineTemp + heatRate * dt);
    } else {
      const targetTemp =
        CFG.tempAmbient + (CFG.tempMilMax - CFG.tempAmbient) * clamp(ac.throttle, 0, 1) - 4 * airflowNorm;
      const coolRate = CFG.tempCoolRateMin + (CFG.tempCoolRateMax - CFG.tempCoolRateMin) * airflowNorm;
      if (ac.engineTemp > targetTemp) {
        ac.engineTemp = Math.max(targetTemp, ac.engineTemp - coolRate * dt);
      } else {
        ac.engineTemp = Math.min(targetTemp, ac.engineTemp + coolRate * 0.55 * dt);
      }
    }

    // 105°C warning, 120°C overheat power sag & eventual engine malfunction (no hard lockout!)
    ac.engineHot = ac.engineTemp >= CFG.tempHotWarning && ac.engineTemp < CFG.tempOverheatThreshold;
    ac.overheated = ac.engineTemp >= CFG.tempOverheatThreshold;
    if (ac.overheated) {
      ac.overheatWear = Math.min(1, (ac.overheatWear ?? 0) + ((ac.engineTemp - 118) / 16) * dt);
      if (ac.overheatWear >= 1) {
        ac.engineDamaged = true;
      }
    } else if (ac.engineTemp < 115) {
      ac.overheatWear = Math.max(0, (ac.overheatWear ?? 0) - 0.08 * dt);
    }
  }

  const damageMode = options.damageMode || (options.enablePartDamage === false ? 'smoke' : 'part');
  const partDamageEnabled = damageMode === 'part' && !ac.rtbMode;
  const uniformDamageEnabled = damageMode === 'uniform' && !ac.rtbMode;
  const hpRatio = clamp((ac.hp ?? ac.maxHp ?? 100) / Math.max(1, ac.maxHp || 100), 0, 1);
  const uniformLoss = uniformDamageEnabled ? clamp((0.80 - hpRatio) / 0.80, 0, 1) : 0;
  const pd = partDamageEnabled && ac.partDamage
    ? ac.partDamage
    : { engine: 0, tail: 0, wingLeft: 0, wingRight: 0, fuselage: 0 };

  const overheatPowerFactor = ac.overheated
    ? clamp(1 - (ac.engineTemp - 119) * 0.035, 0.72, 1.0)
    : 1.0;
  let engineDamageFactor = 1.0;
  if (partDamageEnabled && ac.engineFailed) {
    engineDamageFactor = 0.0;
  } else if (ac.engineDamaged) {
    engineDamageFactor = partDamageEnabled
      ? clamp(0.74 - pd.engine * 0.40, 0.35, 0.74)
      : 0.72;
  }
  if (uniformDamageEnabled) {
    engineDamageFactor *= 1 - 0.25 * uniformLoss;
  }
  const powerFactor = overheatPowerFactor * engineDamageFactor;

  // --- Control surface deflection (precision aim sensitivity drop during LT zoom & Assist sticky aim) ---
  const stickyAim = !ac.onGround && !ac.rtbMode && options.stickyAim && options.stickyAim.strength > 0
    ? options.stickyAim
    : null;
  const stickyScale = stickyAim
    ? 1 - stickyAim.strength * (input.zoom ? 0.45 : 0.30)
    : 1.0;
  const aimScale = (input.zoom && !ac.onGround && ac.controller !== 'ai' ? 0.52 : 1.0) * stickyScale;
  const maxDeflectDt = CFG.controlRate * dt;
  const glocEnabled = options.enableGloc !== false;
  const glocActive = (ac.glocTimer || 0) > 0;
  const gStrain = Math.max(ac.blackout || 0, ac.redout || 0);

  let targetPitch = (input.pitch || 0) * aimScale;
  let targetRoll = (input.roll || 0) * aimScale;
  let targetYaw = (input.yaw || 0) * stickyScale;
  if (glocActive && !ac.onGround) {
    // G-LOC ON unconsciousness: pilot releases controls completely
    targetPitch = 0;
    targetRoll = 0;
    targetYaw = 0;
  } else if (!glocEnabled && !ac.onGround) {
    // G-LOC OFF soft turn easing: sustained high-G naturally relaxes turn pull
    if ((ac.blackout || 0) > 0.15 && targetPitch > 0) {
      targetPitch *= clamp(1 - (((ac.blackout || 0) - 0.15) / 0.85) * 0.54, 0.46, 1.0);
    } else if ((ac.redout || 0) > 0.15 && targetPitch < 0) {
      targetPitch *= clamp(1 - (((ac.redout || 0) - 0.15) / 0.85) * 0.54, 0.46, 1.0);
    }
  } else if (glocEnabled && !ac.onGround && gStrain > 0.35) {
    // G-LOC ON Stage 1 greyout/redout: progressive control heaviness
    const gEase = clamp(1 - ((gStrain - 0.35) / 0.57) * 0.45, 0.55, 1.0);
    targetPitch *= gEase;
    targetRoll *= gEase;
  }
  ac.elevator = moveToward(ac.elevator, clamp(targetPitch, -1, 1), maxDeflectDt);
  ac.aileron = moveToward(ac.aileron, clamp(targetRoll, -1, 1), maxDeflectDt);
  ac.rudder = moveToward(ac.rudder, clamp(targetYaw, -1, 1), maxDeflectDt);

  const altitude = Math.max(0, ac.pos.y);
  const rho = SEA_LEVEL_RHO * Math.exp(-altitude / SCALE_HEIGHT);
  const densityRatio = rho / SEA_LEVEL_RHO;
  const qDyn = 0.5 * rho * airspeed * airspeed;

  const alpha = airspeed > 2 ? Math.atan2(-vLocal.y, forwardSpeed) : 0;
  const beta = airspeed > 2 ? Math.atan2(vLocal.x, forwardSpeed) : 0;

  // --- Fully Automatic Flaps (Shiden-Kai style combat & landing auto-flaps) ---
  if (ac.onGround) {
    ac.flapStage = 1; // Takeoff / Combat
  } else if (((ac.gearTarget ?? 0) > 0.5 || (ac.gearPos ?? 0) > 0.5) && airspeed < 65) {
    ac.flapStage = 2; // Landing
  } else if (spec.hasCombatFlaps !== false && airspeed < 88 && (Math.abs(alpha) > 0.11 || ac.elevator > 0.45)) {
    ac.flapStage = 1; // Combat turn assist
  } else {
    ac.flapStage = 0; // Retracted for cruise / high speed
  }
  const flapTarget = FLAP_TARGETS[ac.flapStage] ?? 0;
  ac.flapPos = moveToward(ac.flapPos ?? 0, flapTarget, dt / 1.4);

  // --- Lift, Drag, Stall Curve (with Flap & Gear effects) ---
  const flapPos = ac.flapPos ?? 0;
  const gearPos = ac.gearPos ?? 0;
  const cl0 = CFG.cl0 + 0.48 * flapPos;
  const critAlpha = spec.stallAlpha + 0.04 * flapPos;
  const absAlpha = Math.abs(alpha);
  let cl;
  let stallFactor = 0;

  if (absAlpha <= critAlpha) {
    cl = cl0 + CFG.clAlpha * alpha;
  } else {
    stallFactor = clamp((absAlpha - critAlpha) / 0.28, 0, 1);
    const clPeak = cl0 + CFG.clAlpha * critAlpha * Math.sign(alpha);
    const postStallSin = Math.sin(2 * absAlpha) * 0.95 * Math.sign(alpha);
    const smoothDrop = clPeak * (1 - CFG.stallMaxDrop * stallFactor);
    cl = smoothDrop * (1 - stallFactor * 0.45) + postStallSin * (stallFactor * 0.45);
  }

  const stallBuffet = airspeed > 20 ? clamp((absAlpha - (critAlpha - 0.06)) / 0.22, 0, 1) : 0;
  const gBuffet = !ac.onGround && gStrain > 0.30
    ? clamp((gStrain - 0.30) * (glocEnabled ? 0.70 : 0.55), 0, glocEnabled ? 0.65 : 0.45)
    : 0;
  const buffetIntensity = Math.max(stallBuffet, gBuffet);

  const inducedDrag = (cl * cl) / (Math.PI * spec.aspectRatio * CFG.oswaldE);
  const stallDrag = CFG.stallDragFactor * stallFactor * stallFactor;
  const flapDrag = 0.060 * flapPos;
  const gearDrag = 0.038 * gearPos;
  const airbrakeDrag = ac.airbrake ? 0.085 : 0;
  // Windmilling propeller braking drag (skipped for clean-gliding rockets!)
  const propBrakeDrag =
    !isRocket && !ac.onGround && ac.throttle < 0.40 && airspeed > 32
      ? 0.062 * Math.pow((0.40 - ac.throttle) / 0.40, 1.4)
      : 0;
  // Transonic compressibility wave drag rise above 252 m/s (~907 km/h) for rockets
  const waveDrag =
    isRocket && airspeed > 252
      ? 0.024 * Math.pow((airspeed - 252) / 26, 2)
      : 0;
  const damageDrag = partDamageEnabled
    ? 0.007 * (pd.wingLeft + pd.wingRight + pd.fuselage + pd.tail)
    : (uniformDamageEnabled ? 0.004 * uniformLoss : 0);
  const baseCd0 = spec.cd0 ?? CFG.cd0;
  const cd = baseCd0 + damageDrag + propBrakeDrag + waveDrag + flapDrag + gearDrag + airbrakeDrag + inducedDrag + stallDrag + 0.35 * beta * beta;

  const liftMag = qDyn * spec.wingArea * cl;
  const dragMag = qDyn * spec.wingArea * cd;
  const sideMag = -qDyn * spec.wingArea * CFG.sideForceCoeff * beta;

  let localForce = { x: 0, y: 0, z: 0 };
  if (airspeed > 0.5) {
    const vHatLocal = Vec3.scale(vLocal, 1 / airspeed);
    localForce = Vec3.addScaled(localForce, vHatLocal, -dragMag);
    const liftDir = Vec3.normalize(Vec3.cross({ x: 1, y: 0, z: 0 }, vHatLocal));
    if (Vec3.lengthSq(liftDir) > 0.01) {
      localForce = Vec3.addScaled(localForce, liftDir, liftMag);
    } else {
      localForce.y += liftMag;
    }
    localForce.x += sideMag;
  }

  const thrust = isRocket
    ? (ac.rocketFuel > 0 ? (spec.maxRocketThrust || 12800) * Math.max(0, ac.throttle) * engineDamageFactor : 0)
    : computeThrust(ac.throttle, airspeed, densityRatio, powerFactor, spec);
  localForce.z -= thrust;

  const worldAeroForce = Quat.rotateVec(localForce, ac.quat);
  const runwayInfo = getRunwaySurfaceAt(ac.pos.x, ac.pos.z);
  const groundY = runwayInfo ? runwayInfo.elevation : getTerrainHeight(ac.pos.x, ac.pos.z);
  ac.onRunway = Boolean(runwayInfo);

  // --- Felt G-load & pilot blackout/redout (visuals & fatigue active in both ON and OFF) ---
  const rawG = ac.onGround ? 1.0 : localForce.y / (spec.mass * GRAVITY);
  ac.gLoad = ac.gLoad * 0.8 + rawG * 0.2;

  const strainCap = glocEnabled ? 1.0 : 0.78;
  if (ac.gLoad > CFG.blackoutStartG) {
    ac.blackout = clamp(
      ac.blackout + (ac.gLoad - CFG.blackoutStartG) * CFG.blackoutRate * dt,
      0,
      strainCap
    );
    ac.redout = Math.max(0, ac.redout - CFG.gRecoverRate * dt);
  } else if (ac.gLoad < CFG.redoutStartG) {
    ac.redout = clamp(
      ac.redout + (CFG.redoutStartG - ac.gLoad) * CFG.redoutRate * dt,
      0,
      strainCap
    );
    ac.blackout = Math.max(0, ac.blackout - CFG.gRecoverRate * dt);
  } else {
    ac.blackout = Math.max(0, ac.blackout - CFG.gRecoverRate * dt);
    ac.redout = Math.max(0, ac.redout - CFG.gRecoverRate * dt);
  }

  if (!glocEnabled) {
    ac.glocTimer = 0;
    ac.glocHoldTimer = 0;
  } else if ((ac.glocTimer || 0) > 0) {
    ac.glocTimer = Math.max(0, ac.glocTimer - dt);
    if (ac.glocTimer > 0.35) {
      if (ac.redout >= ac.blackout) ac.redout = Math.max(ac.redout, 0.88);
      else ac.blackout = Math.max(ac.blackout, 0.88);
    }
  } else {
    const peakStrain = Math.max(ac.blackout, ac.redout);
    if (peakStrain >= 0.92) {
      ac.glocHoldTimer = (ac.glocHoldTimer || 0) + dt;
      if (ac.glocHoldTimer >= CFG.glocHoldSec) {
        ac.glocTimer = CFG.glocDurationSec;
        ac.glocHoldTimer = 0;
        ac.glocRollSign = ac.omega.z >= 0 ? 1 : -1;
      }
    } else if (peakStrain < 0.85) {
      ac.glocHoldTimer = Math.max(0, (ac.glocHoldTimer || 0) - dt * 2.0);
    }
  }

  // --- Integrate ground roll OR 6DoF free flight ---
  let crashed = false;
  const euler = Quat.toEulerYawPitchRoll(ac.quat);

  if (ac.onGround) {
    // Check if wings generate enough lift to break ground/water cleanly
    const minLiftSpeed = isSeaplane ? 25 : 32;
    const minTaxiSpeed = isSeaplane ? 35 : 45;
    const liftOff =
      worldAeroForce.y > spec.mass * GRAVITY * 1.02 &&
      airspeed > minLiftSpeed &&
      !ac.braking &&
      (ac.throttle > 0.35 || airspeed > minTaxiSpeed);

    if (liftOff) {
      ac.onGround = false;
      ac.onWater = false;
      ac.pos.y += 0.35;
      ac.vel.y = Math.max(ac.vel.y, 3.0);
      ac.omega.x = 0.06;
    } else {
      // Ground / water rolling dynamics
      const accel = {
        x: worldAeroForce.x / spec.mass,
        y: 0,
        z: worldAeroForce.z / spec.mass,
      };
      ac.vel = Vec3.addScaled(ac.vel, accel, dt);
      ac.vel.y = 0;

      // Wheel/hull friction + lateral grip strictly in horizontal world plane
      const fwdWorld = Quat.rotateVec({ x: 0, y: 0, z: -1 }, ac.quat);
      const fwdH = Vec3.normalize({ x: fwdWorld.x, y: 0, z: fwdWorld.z });
      const rightH = { x: -fwdH.z, y: 0, z: fwdH.x };

      let vFwd = Vec3.dot(ac.vel, fwdH);
      let vLat = Vec3.dot(ac.vel, rightH);
      vLat *= Math.exp(-10 * dt);

      const idleAutoBrake = ac.throttle <= 0.05 ? (isSeaplane ? 0.22 : 0.24) : 0;
      const muRoll = isSeaplane
        ? 0.030 + idleAutoBrake + (ac.braking ? 0.55 : 0)
        : (ac.onRunway ? 0.022 : 0.085) + idleAutoBrake + (ac.braking ? 0.80 : 0);
      const decel = muRoll * GRAVITY * dt;
      if (Math.abs(vFwd) <= decel && ac.throttle < 0.08) {
        vFwd = 0;
        vLat = 0;
      } else if (vFwd > 0) {
        vFwd = Math.max(0, vFwd - decel);
      } else if (vFwd < 0) {
        vFwd = Math.min(0, vFwd + decel);
      }

      ac.vel.x = fwdH.x * vFwd + rightH.x * vLat;
      ac.vel.z = fwdH.z * vFwd + rightH.z * vLat;
      ac.vel.y = 0;
      const speedH = Math.hypot(vFwd, vLat);

      ac.pos = Vec3.addScaled(ac.pos, ac.vel, dt);
      const nextRw = getRunwaySurfaceAt(ac.pos.x, ac.pos.z);
      const nextGroundY = nextRw ? nextRw.elevation : getTerrainHeight(ac.pos.x, ac.pos.z);
      ac.onRunway = Boolean(nextRw);
      if (isSeaplane) {
        if (nextGroundY <= 0.1) {
          ac.onWater = true;
          ac.onRunway = false;
          ac.pos.y = waterHeight;
          ac.inWaterZone = Boolean(getSeaplaneZoneAt(ac.pos.x, ac.pos.z));
        } else {
          crashed = true; // ran onto island land
        }
      } else {
        ac.onWater = false;
        if (nextGroundY <= 0.1) {
          crashed = true; // ran off island into sea
        } else {
          ac.pos.y = nextGroundY + GEAR_HEIGHT;
        }
      }

      // Ground heading steering (nose/tailwheel/water rudder + prop P-factor pull scaled by torqueFactor)
      let headingRad = -euler.yaw;
      const steerAuth = (0.35 + 0.65 * clamp(speedH / 38, 0, 1)) * (speedH > 1.5 ? 1 : 0.25);
      const pFactorYaw = speedH > 1.5
        ? 0.045 * torqueFactor * clamp(ac.throttle, 0, 1.12) * clamp(1 - speedH / 50, 0, 1)
        : 0;
      headingRad += (-ac.rudder * 0.95 * steerAuth + pFactorYaw) * dt;

      // Ground/water pitch attitude
      let targetPitch = isSeaplane ? 0.04 : (isTricycle ? 0 : TAILDAGGER_PITCH);
      if (isSeaplane) {
        if (speedH >= 20) {
          const stepAuth = clamp((speedH - 20) / 10, 0, 1);
          targetPitch = lerp(0.04, 0.24, stepAuth * clamp(ac.elevator, 0, 1.0));
        }
      } else if (isTricycle) {
        if (speedH >= 28) {
          const rotAuth = clamp((speedH - 28) / 14, 0, 1);
          targetPitch = 0.24 * rotAuth * clamp(ac.elevator, 0, 1.0);
        }
      } else if (speedH >= 24) {
        const tailLift = clamp((speedH - 24) / 12, 0, 1);
        const noseCmd = clamp(ac.elevator, -0.8, 1.0);
        targetPitch = lerp(TAILDAGGER_PITCH * (1 - tailLift * 0.92), 0.27, Math.max(0, noseCmd * 0.92));
        if (noseCmd < 0) targetPitch = lerp(targetPitch, 0.015, -noseCmd * 0.85);
      }
      const nextPitch = lerp(euler.pitch, targetPitch, Math.min(1, dt * 6));
      const qYaw = Quat.fromAxisAngle({ x: 0, y: 1, z: 0 }, headingRad);
      const qPitch = Quat.fromAxisAngle({ x: 1, y: 0, z: 0 }, nextPitch);
      ac.quat = Quat.normalize(Quat.multiply(qYaw, qPitch));
      ac.omega = { x: 0, y: 0, z: 0 };
    }
  }

  if (!ac.onGround) {
    // --- Standard 6DoF free flight ---
    const accel = {
      x: worldAeroForce.x / spec.mass,
      y: worldAeroForce.y / spec.mass - GRAVITY,
      z: worldAeroForce.z / spec.mass,
    };

    ac.vel = Vec3.addScaled(ac.vel, accel, dt);
    const newSpeed = Vec3.length(ac.vel);
    const maxSafeSpeed = spec.maxSafeSpeed || CFG.maxSafeSpeed;
    if (newSpeed > maxSafeSpeed) {
      ac.vel = Vec3.scale(ac.vel, maxSafeSpeed / newSpeed);
    }
    ac.pos = Vec3.addScaled(ac.pos, ac.vel, dt);

    const tailEffSpeed = Math.max(airspeed, CFG.propWashSpeed * clamp(ac.throttle, 0, 1.1));
    const controlQNorm = clamp(
      (0.5 * rho * tailEffSpeed * tailEffSpeed) / (0.5 * SEA_LEVEL_RHO * 85 * 85),
      0.08,
      2.4
    );
    const compStart = spec.compressibilityStart ?? CFG.compressibilityStart;
    const compFactor =
      airspeed > compStart
        ? clamp(1 - (airspeed - compStart) / 140, 0.45, 1)
        : 1;

    const uniformCtrl = 1 - 0.20 * uniformLoss;
    const tailFactor = (partDamageEnabled ? 1 - clamp(pd.tail, 0, 1) * 0.88 : 1) * uniformCtrl;
    const wingDmgMax = partDamageEnabled
      ? Math.max(clamp(pd.wingLeft, 0, 1), clamp(pd.wingRight, 0, 1))
      : 0;
    const aileronFactor = (1 - wingDmgMax * 0.82) * uniformCtrl;
    const trimAlpha = 0.012 - 0.02 * flapPos - (partDamageEnabled && pd.tail >= 0.65 ? 0.045 * pd.tail : 0);
    const pitchStab = -CFG.pitchStability * (alpha - trimAlpha) * clamp(controlQNorm, 0.2, 2.0);
    const pitchControl =
      spec.pitchAuthority * ac.elevator * tailFactor * controlQNorm * compFactor * (1 - 0.35 * stallFactor);
    const stallNoseDrop =
      stallFactor > 0.05 ? -CFG.stallNoseDropTorque * stallFactor * Math.sign(alpha || 1) : 0;
    const dampBoost = stickyAim ? 1 + stickyAim.strength * 0.55 : 1;
    const pitchDamp = -CFG.pitchDamping * dampBoost * ac.omega.x * clamp(controlQNorm, 0.3, 2.2);

    const rollControl =
      -spec.rollAuthority * ac.aileron * aileronFactor * controlQNorm * compFactor * (1 - 0.45 * stallFactor);
    const wingAsymTorque = partDamageEnabled
      ? (clamp(pd.wingLeft, 0, 1) - clamp(pd.wingRight, 0, 1)) * 1.8 * clamp(controlQNorm, 0.2, 1.5)
      : 0;
    const propTorque =
      CFG.propTorqueCoeff * torqueFactor * clamp(ac.throttle, 0, 1.12) * powerFactor * (1 - 0.35 * clamp(airspeed / 140, 0, 1));
    const dihedral = CFG.rollDihedral * beta * clamp(controlQNorm, 0.1, 1.5);
    let stallWingDrop = 0;
    if (stallFactor > 0.15) {
      const dropDir = Math.abs(beta) > 0.025 ? -Math.sign(beta) : 1;
      stallWingDrop =
        dropDir *
        CFG.stallRollDropTorque *
        (stallFactor - 0.15) *
        (0.7 + 0.3 * Math.sin(ac.flightTime * 5.3));
    }
    const rollDamp = -CFG.rollDamping * ac.omega.z * clamp(controlQNorm, 0.3, 2.2);

    const yawControl = -spec.yawAuthority * ac.rudder * tailFactor * controlQNorm;
    const yawStab = -CFG.yawStability * beta * clamp(controlQNorm, 0.2, 2.0);
    // Gentle coordinated-turn assist so gamepad players don't fight adverse yaw constantly
    const adverseYaw = -0.10 * ac.aileron * clamp(controlQNorm, 0.1, 1.5);
    const yawDamp = -CFG.yawDamping * dampBoost * ac.omega.y * clamp(controlQNorm, 0.3, 2.2);

    const stickyCatch = stickyAim && (input.zoom || input.firePrimary || input.fireGun) && stickyAim.strength > 0.25;
    const stickyPitchNudge = stickyCatch && stickyAim.leadLocal
      ? clamp(stickyAim.leadLocal.y * 1.4, -0.35, 0.35) * stickyAim.strength * controlQNorm
      : 0;
    const stickyYawNudge = stickyCatch && stickyAim.leadLocal
      ? clamp(stickyAim.leadLocal.x * 1.2, -0.30, 0.30) * stickyAim.strength * controlQNorm
      : 0;

    const glocRollDrift = glocActive ? (ac.glocRollSign || 1) * 0.42 * clamp(controlQNorm, 0.25, 1.2) : 0;
    const glocPitchRelax = glocActive ? -0.18 * clamp(controlQNorm, 0.25, 1.2) : 0;

    const angAccel = {
      x: pitchControl + pitchStab + stallNoseDrop + pitchDamp + stickyPitchNudge + glocPitchRelax,
      y: yawControl + yawStab + adverseYaw + yawDamp + stickyYawNudge,
      z: rollControl + propTorque + wingAsymTorque + dihedral + stallWingDrop + rollDamp + glocRollDrift,
    };

    ac.omega.x = clamp(ac.omega.x + angAccel.x * dt, -3.5, 3.5);
    ac.omega.y = clamp(ac.omega.y + angAccel.y * dt, -2.5, 2.5);
    ac.omega.z = clamp(ac.omega.z + angAccel.z * dt, -5.0, 5.0);
    ac.quat = Quat.integrateAngularVelocity(ac.quat, ac.omega, dt);

    // Check ground / sea contact & safe landing
    const landRw = getRunwaySurfaceAt(ac.pos.x, ac.pos.z);
    const landY = landRw ? landRw.elevation : getTerrainHeight(ac.pos.x, ac.pos.z);
    ac.onRunway = Boolean(landRw);

    if (isSeaplane) {
      if (landY <= 0.1) {
        if (ac.pos.y <= waterHeight + 0.25 && ac.vel.y < -0.3) {
          const postEuler = Quat.toEulerYawPitchRoll(ac.quat);
          const safeTouchdown =
            ac.vel.y >= -11.5 &&
            Math.abs(postEuler.roll) <= 0.65 &&
            postEuler.pitch >= -0.42;
          if (safeTouchdown) {
            ac.onGround = true;
            ac.onWater = true;
            ac.onRunway = false;
            ac.pos.y = waterHeight;
            ac.vel.y = 0;
            ac.omega = { x: 0, y: 0, z: 0 };
          } else {
            crashed = true;
          }
        }
      } else if (ac.pos.y <= landY + waterHeight + 0.15) {
        crashed = true; // seaplane hit island land
      }
    } else if (landY <= 0.1) {
      if (ac.pos.y <= 2.2) crashed = true;
    } else if (ac.pos.y <= landY + GEAR_HEIGHT + 0.15 && ac.vel.y < -0.4) {
      const postEuler = Quat.toEulerYawPitchRoll(ac.quat);
      const safeTouchdown =
        (ac.gearPos ?? 0) >= 0.85 &&
        ac.vel.y >= -10.5 &&
        Math.abs(postEuler.roll) <= 0.68 &&
        postEuler.pitch >= -0.45;
      if (safeTouchdown) {
        ac.onGround = true;
        ac.onWater = false;
        ac.pos.y = landY + GEAR_HEIGHT;
        ac.vel.y = 0;
        ac.omega = { x: 0, y: 0, z: 0 };
      } else {
        crashed = true;
      }
    }
  }

  // --- Telemetry & visual state ---
  ac.airspeed = Vec3.length(ac.vel);
  ac.alpha = alpha;
  ac.beta = beta;
  ac.stallFactor = ac.onGround ? 0 : stallFactor;
  ac.buffet = ac.onGround ? 0 : buffetIntensity;
  ac.climbRate = ac.vel.y;
  if (isRocket) {
    ac.rpm = partDamageEnabled && ac.engineFailed ? 0 : Math.round(clamp(ac.throttle, 0, 1.35) * 1000);
    ac.propAngle = (ac.propAngle + Math.max(0, ac.airspeed) * 0.45 * dt) % (Math.PI * 2);
  } else if (partDamageEnabled && ac.engineFailed) {
    ac.rpm = Math.min(450, Math.round(airspeed * 3));
    ac.propAngle = (ac.propAngle + (ac.rpm / 60) * Math.PI * 2 * dt * 0.18) % (Math.PI * 2);
  } else {
    ac.rpm = 700 + 2100 * clamp(ac.throttle, 0, CFG.wepMultiplier) * powerFactor + Math.min(250, ac.airspeed * 1.4);
    ac.propAngle = (ac.propAngle + (ac.rpm / 60) * Math.PI * 2 * dt * 0.18) % (Math.PI * 2);
  }
  ac.flightTime += dt;
  ac.agl = Math.max(0, ac.pos.y - groundY);

  // --- Map boundary check ---
  const distFromCenter = Math.hypot(ac.pos.x, ac.pos.z);
  const outOfBounds = distFromCenter > CFG.boundaryRadius;
  if (distFromCenter > CFG.boundaryRadius + 600) {
    const pullDir = Vec3.normalize({ x: -ac.pos.x, y: 0, z: -ac.pos.z });
    ac.vel = Vec3.addScaled(ac.vel, pullDir, 18 * dt);
    ac.pos.x = (ac.pos.x / distFromCenter) * (CFG.boundaryRadius + 590);
    ac.pos.z = (ac.pos.z / distFromCenter) * (CFG.boundaryRadius + 590);
  }

  return { crashed, outOfBounds };
}

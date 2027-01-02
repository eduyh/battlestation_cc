// Autonomous 6-DoF modern fighter AI for BATTLE STATION : JET.
// Handles energy management, stall recovery, terrain avoidance, RWR missile defense, and BVR/IR/Gun tactics.
import { JET_MAP_HALF, getJetTerrainHeight } from './jetTerrain.js';
import { getJetBasis } from './JetWorld.js';

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

const aiCooldown = new Map();

export function computeJetAiInput(aircraftId, world, dt = 1 / 60) {
  const ac = world.getAircraft(aircraftId);
  if (!ac || !ac.alive || world.ended) return {};
  const basis = getJetBasis(ac.q);

  let cd = aiCooldown.get(aircraftId) || 0;
  cd = Math.max(0, cd - dt);
  aiCooldown.set(aircraftId, cd);

  // 1. Stall / Low-energy recovery
  if (ac.stallFactor > 0.15 || ac.speed < 135) {
    return {
      pitch: -0.22,
      roll: clamp(basis.right.y * 2.5, -0.7, 0.7),
      throttle: 1.0,
      weaponMode: ac.weaponMode,
    };
  }

  // 2. Terrain avoidance (looks ahead along velocity vector)
  const groundH = getJetTerrainHeight(ac.x, ac.z);
  const lookX = ac.x + ac.vx * 3.2;
  const lookZ = ac.z + ac.vz * 3.2;
  const lookAheadH = getJetTerrainHeight(lookX, lookZ);
  if (ac.y < Math.max(groundH, lookAheadH) + 520 || (ac.vy < -65 && ac.y < groundH + 900)) {
    return {
      pitch: 0.92,
      roll: clamp(basis.right.y * 3.2, -1, 1),
      throttle: 0.96,
      weaponMode: ac.weaponMode,
    };
  }

  // 3. RWR Missile Defense (deterministic Chaff+Notch vs BVR, Flare+Cut-AB vs IR)
  const inbound = ac.rwrContacts
    .filter((c) => c.threat === 'missile' && c.dist < 4200)
    .sort((a, b) => a.dist - b.dist)[0];
  if (inbound) {
    const rollGoal = inbound.bearingDeg >= 0 ? -0.92 : 0.92;
    const isIr = inbound.kind === 'ir';
    return {
      pitch: 0.88,
      roll: rollGoal,
      throttle: isIr ? 0.68 : 0.95,
      deployFlare: isIr && ac.flare > 0,
      deployChaff: !isIr && ac.chaff > 0,
      weaponMode: ac.weaponMode,
    };
  }

  // 4. Soft boundary return
  if (Math.abs(ac.x) > JET_MAP_HALF - 2600 || Math.abs(ac.z) > JET_MAP_HALF - 2600) {
    const tx = -ac.x; const ty = 2200 - ac.y; const tz = -ac.z;
    const len = Math.hypot(tx, ty, tz) || 1;
    const dx = tx / len; const dy = ty / len; const dz = tz / len;
    const lRight = dx * basis.right.x + dy * basis.right.y + dz * basis.right.z;
    const lUp = dx * basis.up.x + dy * basis.up.y + dz * basis.up.z;
    return {
      pitch: clamp(lUp * 2.0, -0.35, 0.85),
      roll: clamp(lRight * 2.8, -1, 1),
      throttle: 0.86,
      weaponMode: ac.weaponMode,
    };
  }

  // 5. Offense: energy-aware intercept & dogfight steering
  const enemies = world.aircraft
    .filter((e) => e.alive && e.team !== ac.team)
    .sort((a, b) => Math.hypot(a.x - ac.x, a.y - ac.y, a.z - ac.z) - Math.hypot(b.x - ac.x, b.y - ac.y, b.z - ac.z));
  const tgt = enemies[0];
  if (!tgt) return { throttle: 0.80, pitch: 0, roll: 0 };

  const dx = tgt.x - ac.x;
  const dy = tgt.y - ac.y;
  const dz = tgt.z - ac.z;
  const dist = Math.hypot(dx, dy, dz) || 1;

  let weaponMode = 'gun';
  if (dist > 4000 && ac.bvrAmmo > 0) weaponMode = 'bvr';
  else if (dist > 1050 && ac.irAmmo > 0) weaponMode = 'ir';
  else if (ac.gunAmmo > 0) weaponMode = 'gun';
  else if (ac.irAmmo > 0) weaponMode = 'ir';
  else if (ac.bvrAmmo > 0) weaponMode = 'bvr';

  const leadT = weaponMode === 'gun' ? Math.min(1.5, dist / 1050) : 0;
  const ldx = tgt.x + tgt.vx * leadT - ac.x;
  const ldy = tgt.y + tgt.vy * leadT - ac.y;
  const ldz = tgt.z + tgt.vz * leadT - ac.z;
  const lLen = Math.hypot(ldx, ldy, ldz) || 1;
  const nx = ldx / lLen; const ny = ldy / lLen; const nz = ldz / lLen;

  const lFwd = nx * basis.fwd.x + ny * basis.fwd.y + nz * basis.fwd.z;
  const lUp = nx * basis.up.x + ny * basis.up.y + nz * basis.up.z;
  const lRight = nx * basis.right.x + ny * basis.right.y + nz * basis.right.z;

  // Roll lift vector smoothly onto target, then pull pitch (exact WING dogfight feel!)
  const rollAngleErr = Math.atan2(lRight, Math.max(0.05, Math.abs(lUp) + (lFwd > 0.7 ? 0.35 : 0)));
  const rollCmd = clamp(rollAngleErr * 1.45 - (ac.rollRate || 0) * 0.25, -1, 1);
  const pitchCmd = lUp >= -0.04
    ? clamp(lUp * 2.1 + (lFwd < 0.2 ? 0.72 : 0) - (ac.pitchRate || 0) * 0.18, -0.35, 0.92)
    : clamp(lUp * 1.4 - (ac.pitchRate || 0) * 0.15, -0.55, 0.35);

  let fire = false;
  if (weaponMode === 'gun') {
    fire = dist < 1350 && lFwd > 0.985;
  } else if (ac.lockedTargetId && cd <= 0) {
    fire = true;
    aiCooldown.set(aircraftId, weaponMode === 'bvr' ? 5.5 : 3.0);
  }

  return {
    pitch: pitchCmd,
    roll: rollCmd,
    yaw: clamp(lRight * 0.35, -0.35, 0.35),
    throttle: dist > 3000 ? 0.94 : (ac.speed < 200 ? 0.96 : 0.80),
    weaponMode,
    fire,
  };
}

// Pure deterministic 6-DoF aerodynamic modern jet combat simulation for BATTLE STATION : JET.
// Direction A: transplants WING's real lift/stall/AoA/beta/induced-drag/energy/buffet flight model
// onto modern supersonic fighters with IR & BVR missiles, 360-degree RWR, and deterministic Chaff/Flare.
import { JET_CEILING, JET_MAP_HALF, getJetTerrainHeight, hasJetLineOfSight } from './jetTerrain.js';
import { JET_MISSILES, JET_TYPES, normalizeJetType } from './jetTypes.js';

export const JET_SIM_DT = 1 / 60;
export const JET_TARGET_KILLS = 10;
export const JET_MATCH_DURATION = 360;
export const JET_RESPAWN_SEC = 5.0;
const GRAVITY = 9.81;
const SEA_LEVEL_RHO = 1.225;
const SCALE_HEIGHT = 8500;
const CONTROL_RATE = 5.5;
const CL0 = 0.05;
const CL_ALPHA = 4.6;
const OSWALD_E = 0.82;

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

function moveToward(cur, target, maxDelta) {
  if (Math.abs(target - cur) <= maxDelta) return target;
  return cur + Math.sign(target - cur) * maxDelta;
}

function vNorm(x, y, z) {
  const m = Math.hypot(x, y, z);
  if (m < 1e-8) return { x: 0, y: 0, z: -1 };
  return { x: x / m, y: y / m, z: z / m };
}

function vDot(a, b) {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}

function vCross(a, b) {
  return {
    x: a.y * b.z - a.z * b.y,
    y: a.z * b.x - a.x * b.z,
    z: a.x * b.y - a.y * b.x,
  };
}

export function quatNormalize(q) {
  const m = Math.hypot(q.x, q.y, q.z, q.w);
  if (m < 1e-8) return { x: 0, y: 0, z: 0, w: 1 };
  return { x: q.x / m, y: q.y / m, z: q.z / m, w: q.w / m };
}

export function quatConjugate(q) {
  return { x: -q.x, y: -q.y, z: -q.z, w: q.w };
}

export function quatMul(a, b) {
  return {
    x: a.w * b.x + a.x * b.w + a.y * b.z - a.z * b.y,
    y: a.w * b.y - a.x * b.z + a.y * b.w + a.z * b.x,
    z: a.w * b.z + a.x * b.y - a.y * b.x + a.z * b.w,
    w: a.w * b.w - a.x * b.x - a.y * b.y - a.z * b.z,
  };
}

export function quatFromAxisAngle(ax, ay, az, angle) {
  const h = angle * 0.5;
  const s = Math.sin(h);
  return { x: ax * s, y: ay * s, z: az * s, w: Math.cos(h) };
}

export function quatIntegrateOmega(q, omega, dt) {
  const mag = Math.hypot(omega.x, omega.y, omega.z);
  if (mag < 1e-7) return quatNormalize(q);
  const dq = quatFromAxisAngle(omega.x / mag, omega.y / mag, omega.z / mag, mag * dt);
  return quatNormalize(quatMul(q, dq));
}

export function quatRotateVec(q, v) {
  const qx = q.x; const qy = q.y; const qz = q.z; const qw = q.w;
  const ix = qw * v.x + qy * v.z - qz * v.y;
  const iy = qw * v.y + qz * v.x - qx * v.z;
  const iz = qw * v.z + qx * v.y - qy * v.x;
  const iw = -qx * v.x - qy * v.y - qz * v.z;
  return {
    x: ix * qw + iw * -qx + iy * -qz - iz * -qy,
    y: iy * qw + iw * -qy + iz * -qx - ix * -qz,
    z: iz * qw + iw * -qz + ix * -qy - iy * -qx,
  };
}

export function getJetBasis(q) {
  return {
    fwd: quatRotateVec(q, { x: 0, y: 0, z: -1 }),
    up: quatRotateVec(q, { x: 0, y: 1, z: 0 }),
    right: quatRotateVec(q, { x: 1, y: 0, z: 0 }),
  };
}

export class JetWorld {
  constructor(opts = {}) {
    this.mode = opts.mode === '1v1' ? '1v1' : '4v4';
    this.playerJetId = normalizeJetType(opts.playerJetId || 'f15c');
    this.targetKills = opts.targetKills ?? JET_TARGET_KILLS;
    this.matchDuration = opts.matchDuration ?? JET_MATCH_DURATION;
    this._nextId = 1;
    this.resetMatch(opts);
  }

  _id(prefix) {
    return `${prefix}_${this._nextId++}`;
  }

  resetMatch(opts = {}) {
    if (opts.mode) this.mode = opts.mode === '1v1' ? '1v1' : '4v4';
    if (opts.playerJetId) this.playerJetId = normalizeJetType(opts.playerJetId);
    this._nextId = 1;
    this.elapsed = 0;
    this.tick = 0;
    this.ended = false;
    this.winnerTeam = null;
    this.endReason = '';
    this.teamKills = { blue: 0, red: 0 };
    this.missiles = [];
    this.bullets = [];
    this.decoys = [];
    this.explosions = [];
    this.events = [];

    const blueTypes = [this.playerJetId, 'f16c', 'f15c', 'f16c'];
    const redTypes = ['su27', 'mig29', 'su27', 'mig29'];
    const count = this.mode === '1v1' ? 1 : 4;

    this.aircraft = [];
    for (const team of ['blue', 'red']) {
      for (let i = 0; i < count; i++) {
        const jId = team === 'blue' ? blueTypes[i] : redTypes[i];
        const spec = JET_TYPES[jId];
        const id = `${team}_${i + 1}`;
        const isHuman = team === 'blue' && i === 0;
        this.aircraft.push(this._createAircraft(id, team, i, jId, spec, isHuman));
      }
    }
    this._updateSensorsAndLock(0);
    this._updateRwr();
  }

  _getSpawn(team, slotIdx) {
    // Tighter scenic alpine merge: 9.6km initial separation at dogfight altitude (~1350m+)
    const spreadX = (slotIdx - 1.5) * 650;
    const x = this.mode === '1v1' ? 0 : spreadX;
    const z = team === 'blue' ? 4800 : -4800;
    const y = Math.max(1350, getJetTerrainHeight(x, z) + 650);
    const q = team === 'blue' ? { x: 0, y: 0, z: 0, w: 1 } : { x: 0, y: 1, z: 0, w: 0 };
    return { x, y, z, q };
  }

  _createAircraft(id, team, slotIdx, jetType, spec, isHuman) {
    const sp = this._getSpawn(team, slotIdx);
    const basis = getJetBasis(sp.q);
    const initSpd = 255; // ~Mach 0.75 energetic entry speed
    return {
      id,
      team,
      slotIdx,
      name: isHuman ? `YOU (${spec.short})` : `${team === 'blue' ? 'BLU' : 'RED'}-${slotIdx + 1} (${spec.short})`,
      isHuman,
      jetType,
      x: sp.x,
      y: sp.y,
      z: sp.z,
      vx: basis.fwd.x * initSpd,
      vy: basis.fwd.y * initSpd,
      vz: basis.fwd.z * initSpd,
      vLocal: { x: 0, y: 0, z: -initSpd },
      speed: initSpd,
      mach: initSpd / 340,
      q: { ...sp.q },
      omega: { x: 0, y: 0, z: 0 },
      elevator: 0,
      aileron: 0,
      rudder: 0,
      pitchRate: 0,
      rollRate: 0,
      yawRate: 0,
      alpha: 0,
      beta: 0,
      aoaDeg: 0,
      stallFactor: 0,
      buffet: 0,
      blackout: 0,
      redout: 0,
      throttle: 0.82,
      afterburner: false,
      airbrake: false,
      gLoad: 1.0,
      hp: spec.maxHp,
      maxHp: spec.maxHp,
      alive: true,
      respawnTimer: 0,
      weaponMode: 'bvr',
      bvrAmmo: spec.bvrAmmo,
      irAmmo: spec.irAmmo,
      gunAmmo: spec.gunAmmo,
      gunCooldown: 0,
      missileCooldown: 0,
      chaff: spec.chaff,
      flare: spec.flare,
      cmCooldown: 0,
      targetId: null,
      lockProgress: 0,
      lockedTargetId: null,
      lockKind: null,
      rwrContacts: [],
      kills: 0,
      deaths: 0,
      flaresDropped: 0,
      chaffDropped: 0,
    };
  }

  emitEvent(ev) { this.events.push(ev); }
  consumeEvents() {
    if (!this.events.length) return [];
    const out = this.events;
    this.events = [];
    return out;
  }

  getAircraft(id) {
    return this.aircraft.find((a) => a.id === id) || null;
  }

  cycleTarget(aircraftId) {
    const ac = this.getAircraft(aircraftId);
    if (!ac || !ac.alive) return null;
    const spec = JET_TYPES[ac.jetType];
    const enemies = this.aircraft
      .filter((e) => e.alive && e.team !== ac.team && Math.hypot(e.x - ac.x, e.y - ac.y, e.z - ac.z) <= spec.radarRange + 1500)
      .sort((a, b) => Math.hypot(a.x - ac.x, a.y - ac.y, a.z - ac.z) - Math.hypot(b.x - ac.x, b.y - ac.y, b.z - ac.z));
    if (!enemies.length) { ac.targetId = null; ac.lockProgress = 0; ac.lockedTargetId = null; return null; }
    const idx = enemies.findIndex((e) => e.id === ac.targetId);
    const next = enemies[(idx + 1) % enemies.length];
    if (next.id !== ac.targetId) {
      ac.targetId = next.id;
      ac.lockProgress = 0;
      ac.lockedTargetId = null;
    }
    return next;
  }

  deployCountermeasure(aircraftId, kind) {
    const ac = this.getAircraft(aircraftId);
    if (!ac || !ac.alive || ac.cmCooldown > 0) return false;
    const basis = getJetBasis(ac.q);
    if (kind === 'flare' && ac.flare > 0) {
      ac.flare--;
      ac.flaresDropped++;
      ac.cmCooldown = 0.25;
      this.decoys.push({
        id: this._id('flr'),
        ownerId: ac.id,
        team: ac.team,
        kind: 'flare',
        x: ac.x - basis.fwd.x * 12,
        y: ac.y - basis.up.y * 4,
        z: ac.z - basis.fwd.z * 12,
        vx: ac.vx * 0.48 - basis.up.x * 22,
        vy: ac.vy * 0.48 - 28,
        vz: ac.vz * 0.48 - basis.up.z * 22,
        age: 0,
        maxLife: 4.5,
      });
      this.emitEvent({ type: 'countermeasure', kind: 'flare', aircraftId: ac.id, team: ac.team });
      return true;
    }
    if (kind === 'chaff' && ac.chaff > 0) {
      ac.chaff--;
      ac.chaffDropped++;
      ac.cmCooldown = 0.25;
      this.decoys.push({
        id: this._id('chf'),
        ownerId: ac.id,
        team: ac.team,
        kind: 'chaff',
        x: ac.x - basis.fwd.x * 14,
        y: ac.y,
        z: ac.z - basis.fwd.z * 14,
        vx: ac.vx * 0.12,
        vy: -2.0,
        vz: ac.vz * 0.12,
        age: 0,
        maxLife: 6.5,
      });
      this.emitEvent({ type: 'countermeasure', kind: 'chaff', aircraftId: ac.id, team: ac.team });
      return true;
    }
    return false;
  }

  launchMissile(aircraftId, kindOverride = null, targetIdOverride = null) {
    const ac = this.getAircraft(aircraftId);
    if (!ac || !ac.alive || ac.missileCooldown > 0) return null;
    const kind = kindOverride || ac.weaponMode;
    if (kind !== 'ir' && kind !== 'bvr') return null;
    if (kind === 'ir' && ac.irAmmo <= 0) return null;
    if (kind === 'bvr' && ac.bvrAmmo <= 0) return null;

    const tgtId = targetIdOverride || ac.lockedTargetId;
    if (!tgtId) return null;
    const tgt = this.getAircraft(tgtId);
    if (!tgt || !tgt.alive || tgt.team === ac.team) return null;

    if (kind === 'ir') ac.irAmmo--;
    else ac.bvrAmmo--;
    ac.missileCooldown = 0.7;

    const mSpec = JET_MISSILES[kind];
    const basis = getJetBasis(ac.q);
    const initSpd = Math.max(ac.speed + 85, 330);
    const msl = {
      id: this._id('msl'),
      ownerId: ac.id,
      team: ac.team,
      kind,
      targetId: tgt.id,
      decoyId: null,
      lostLock: false,
      x: ac.x + basis.fwd.x * 14 - basis.up.x * 2,
      y: ac.y + basis.fwd.y * 14 - basis.up.y * 2,
      z: ac.z + basis.fwd.z * 14 - basis.up.z * 2,
      vx: basis.fwd.x * initSpd,
      vy: basis.fwd.y * initSpd,
      vz: basis.fwd.z * initSpd,
      speed: initSpd,
      maxSpeed: mSpec.speed,
      age: 0,
      burnSec: mSpec.burnSec,
      maxLife: mSpec.maxLife,
      proxRadius: mSpec.proxRadius,
      maxG: mSpec.maxG,
      dmg: mSpec.dmg,
      trail: [{ x: ac.x, y: ac.y, z: ac.z }],
    };
    this.missiles.push(msl);
    this.emitEvent({
      type: 'missileLaunch',
      missileId: msl.id,
      kind,
      ownerId: ac.id,
      team: ac.team,
      targetId: tgt.id,
      x: msl.x, y: msl.y, z: msl.z,
    });
    return msl;
  }

  _fireCannon(ac) {
    const spec = JET_TYPES[ac.jetType];
    if (ac.gunAmmo <= 0 || ac.gunCooldown > 0) return false;
    ac.gunAmmo--;
    ac.gunCooldown = 1 / spec.gunRateHz;
    const basis = getJetBasis(ac.q);
    const spd = 1050;
    const b = {
      id: this._id('blt'),
      ownerId: ac.id,
      team: ac.team,
      x: ac.x + basis.fwd.x * 12,
      y: ac.y + basis.fwd.y * 12,
      z: ac.z + basis.fwd.z * 12,
      vx: ac.vx + basis.fwd.x * spd,
      vy: ac.vy + basis.fwd.y * spd,
      vz: ac.vz + basis.fwd.z * spd,
      dmg: spec.gunDmg,
      age: 0,
      maxLife: 2.2,
    };
    this.bullets.push(b);
    this.emitEvent({ type: 'gunFire', aircraftId: ac.id, team: ac.team, x: b.x, y: b.y, z: b.z });
    return true;
  }

  _splashAircraft(victim, attackerId, weaponLabel) {
    if (!victim || !victim.alive) return;
    victim.alive = false;
    victim.hp = 0;
    victim.respawnTimer = JET_RESPAWN_SEC;
    victim.deaths++;
    victim.rwrContacts = [];
    victim.buffet = 0;

    const attacker = this.getAircraft(attackerId);
    const scoringTeam = attacker ? attacker.team : (victim.team === 'blue' ? 'red' : 'blue');
    if (attacker && attacker.team !== victim.team) {
      attacker.kills++;
      this.teamKills[attacker.team]++;
    } else if (weaponLabel !== 'CRASH') {
      this.teamKills[scoringTeam]++;
    }

    this.explosions.push({
      x: victim.x, y: victim.y, z: victim.z,
      radius: 120, timer: 2.4, maxTimer: 2.4,
    });
    this.emitEvent({
      type: 'splash',
      killerId: attacker?.id || null,
      killerName: attacker?.name || (weaponLabel === 'CRASH' ? 'TERRAIN' : 'UNKNOWN'),
      killerTeam: scoringTeam,
      victimId: victim.id,
      victimName: victim.name,
      victimTeam: victim.team,
      weaponLabel,
      x: victim.x, y: victim.y, z: victim.z,
    });
    this._checkEnd();
  }

  _checkEnd() {
    if (this.ended) return;
    if (this.teamKills.blue >= this.targetKills) {
      this.ended = true;
      this.winnerTeam = 'blue';
      this.endReason = `${this.targetKills} 撃墜達成！青軍（NATO）勝利`;
      this.emitEvent({ type: 'matchEnd', winnerTeam: 'blue', reason: this.endReason });
    } else if (this.teamKills.red >= this.targetKills) {
      this.ended = true;
      this.winnerTeam = 'red';
      this.endReason = `${this.targetKills} 撃墜達成！赤軍（REDFOR）勝利`;
      this.emitEvent({ type: 'matchEnd', winnerTeam: 'red', reason: this.endReason });
    } else if (this.elapsed >= this.matchDuration) {
      this.ended = true;
      this.winnerTeam = this.teamKills.blue >= this.teamKills.red ? 'blue' : 'red';
      this.endReason = '時間終了（撃墜数判定）';
      this.emitEvent({ type: 'matchEnd', winnerTeam: this.winnerTeam, reason: this.endReason });
    }
  }

  _stepAircraft6DoF(ac, inp, dt) {
    const spec = JET_TYPES[ac.jetType];

    if (inp.weaponMode === 'bvr' || inp.weaponMode === 'ir' || inp.weaponMode === 'gun') {
      if (ac.weaponMode !== inp.weaponMode) {
        ac.weaponMode = inp.weaponMode;
        ac.lockProgress = 0;
        ac.lockedTargetId = null;
      }
    }
    if (inp.cycleTarget) this.cycleTarget(ac.id);
    if (typeof inp.throttle === 'number') ac.throttle = clamp(inp.throttle, 0.12, 1.0);
    ac.afterburner = ac.throttle > 0.85;
    ac.airbrake = Boolean(inp.airbrake);

    if (ac.gunCooldown > 0) ac.gunCooldown = Math.max(0, ac.gunCooldown - dt);
    if (ac.missileCooldown > 0) ac.missileCooldown = Math.max(0, ac.missileCooldown - dt);
    if (ac.cmCooldown > 0) ac.cmCooldown = Math.max(0, ac.cmCooldown - dt);

    if (inp.deployFlare) this.deployCountermeasure(ac.id, 'flare');
    if (inp.deployChaff) this.deployCountermeasure(ac.id, 'chaff');

    // === 1. Transform velocity into local jet frame (exact WING 6-DoF!) ===
    const vLocal = quatRotateVec(quatConjugate(ac.q), { x: ac.vx, y: ac.vy, z: ac.vz });
    ac.vLocal = vLocal;
    const airspeed = Math.hypot(vLocal.x, vLocal.y, vLocal.z);
    const forwardSpeed = Math.max(1.0, -vLocal.z);
    const alpha = airspeed > 5 ? Math.atan2(-vLocal.y, forwardSpeed) : 0;
    const beta = airspeed > 5 ? Math.atan2(vLocal.x, forwardSpeed) : 0;
    const absAlpha = Math.abs(alpha);

    const altitude = Math.max(0, ac.y);
    const rho = SEA_LEVEL_RHO * Math.exp(-altitude / SCALE_HEIGHT);
    const densityRatio = rho / SEA_LEVEL_RHO;
    const qDyn = 0.5 * rho * airspeed * airspeed;
    const mach = airspeed / 340;

    // === 2. Smooth control surfaces + gentle zoom precision & FBW AoA/G easing ===
    const aimScale = inp.zoom ? 0.55 : 1.0;
    let tPitch = clamp((Number(inp.pitch) || 0) * aimScale, -1, 1);
    const tRoll = clamp((Number(inp.roll) || 0) * aimScale, -1, 1);
    const tYaw = clamp((Number(inp.yaw) || 0) * aimScale, -1, 1);

    const critAlpha = spec.stallAlpha || 0.38;
    // Soft FBW G/AoA limiter eases extreme nose-up pull to keep dogfights thrilling & controllable
    if (tPitch > 0 && absAlpha > critAlpha * 0.92) {
      tPitch *= clamp(1 - (absAlpha - critAlpha * 0.92) / 0.16, 0.35, 1.0);
    }
    if (tPitch > 0 && ac.gLoad > spec.maxG * 0.94) {
      tPitch *= clamp(1 - (ac.gLoad - spec.maxG * 0.94) / 1.4, 0.30, 1.0);
    }
    ac.elevator = moveToward(ac.elevator, tPitch, CONTROL_RATE * dt);
    ac.aileron = moveToward(ac.aileron, tRoll, CONTROL_RATE * dt);
    ac.rudder = moveToward(ac.rudder, tYaw, CONTROL_RATE * dt);

    // === 3. Lift, Post-Stall Drop, Induced Drag, Wave Drag & Side Force ===
    let cl;
    let stallFactor = 0;
    if (absAlpha <= critAlpha) {
      cl = CL0 + CL_ALPHA * alpha;
    } else {
      stallFactor = clamp((absAlpha - critAlpha) / 0.28, 0, 1);
      const clPeak = CL0 + CL_ALPHA * critAlpha * Math.sign(alpha);
      const postStall = Math.sin(2 * absAlpha) * 0.92 * Math.sign(alpha);
      cl = clPeak * (1 - 0.58 * stallFactor) * (1 - stallFactor * 0.45) + postStall * (stallFactor * 0.45);
    }

    const inducedDrag = (cl * cl) / (Math.PI * spec.aspectRatio * OSWALD_E);
    const stallDrag = 1.25 * stallFactor * stallFactor;
    const waveDrag = mach > 0.92 ? 0.022 * Math.pow((mach - 0.92) / 0.35, 2) : 0;
    const airbrakeDrag = ac.airbrake ? 0.11 : 0;
    const cd = spec.cd0 + inducedDrag + stallDrag + waveDrag + airbrakeDrag + 0.38 * beta * beta;

    const liftMag = qDyn * spec.wingArea * cl;
    const dragMag = qDyn * spec.wingArea * cd;
    const sideMag = -qDyn * spec.wingArea * 0.55 * beta;

    let localForce = { x: 0, y: 0, z: 0 };
    if (airspeed > 0.5) {
      const vHat = { x: vLocal.x / airspeed, y: vLocal.y / airspeed, z: vLocal.z / airspeed };
      localForce.x -= vHat.x * dragMag;
      localForce.y -= vHat.y * dragMag;
      localForce.z -= vHat.z * dragMag;
      const liftDirRaw = vCross({ x: 1, y: 0, z: 0 }, vHat);
      const lLen = Math.hypot(liftDirRaw.x, liftDirRaw.y, liftDirRaw.z);
      if (lLen > 0.05) {
        localForce.x += (liftDirRaw.x / lLen) * liftMag;
        localForce.y += (liftDirRaw.y / lLen) * liftMag;
        localForce.z += (liftDirRaw.z / lLen) * liftMag;
      } else {
        localForce.y += liftMag;
      }
      localForce.x += sideMag;
    }

    // Authentic Dry / Afterburner Jet Thrust scaled by air density
    const altThrustFactor = Math.pow(Math.max(0.28, densityRatio), 0.58);
    let rawThrust;
    if (ac.throttle <= 0.85) {
      rawThrust = spec.maxDryThrust * (ac.throttle / 0.85);
    } else {
      const abFrac = (ac.throttle - 0.85) / 0.15;
      rawThrust = spec.maxDryThrust + (spec.maxAbThrust - spec.maxDryThrust) * abFrac;
    }
    localForce.z -= rawThrust * altThrustFactor;

    const worldAero = quatRotateVec(ac.q, localForce);
    ac.vx += (worldAero.x / spec.mass) * dt;
    ac.vy += (worldAero.y / spec.mass - GRAVITY) * dt;
    ac.vz += (worldAero.z / spec.mass) * dt;

    let newSpeed = Math.hypot(ac.vx, ac.vy, ac.vz);
    if (newSpeed > spec.maxSpeed) {
      const s = spec.maxSpeed / newSpeed;
      ac.vx *= s; ac.vy *= s; ac.vz *= s;
      newSpeed = spec.maxSpeed;
    }
    ac.x += ac.vx * dt;
    ac.y += ac.vy * dt;
    ac.z += ac.vz * dt;

    // === 4. Felt G-Load, Blackout/Redout & Stall/G Buffet ===
    const rawG = clamp(localForce.y / (spec.mass * GRAVITY), -4.0, spec.maxG + 1.0);
    ac.gLoad = ac.gLoad * 0.78 + rawG * 0.22;
    if (ac.gLoad > 6.5) {
      ac.blackout = clamp(ac.blackout + (ac.gLoad - 6.5) * 0.16 * dt, 0, 0.85);
      ac.redout = Math.max(0, ac.redout - 0.55 * dt);
    } else if (ac.gLoad < -2.2) {
      ac.redout = clamp(ac.redout + (-2.2 - ac.gLoad) * 0.22 * dt, 0, 0.75);
      ac.blackout = Math.max(0, ac.blackout - 0.55 * dt);
    } else {
      ac.blackout = Math.max(0, ac.blackout - 0.55 * dt);
      ac.redout = Math.max(0, ac.redout - 0.55 * dt);
    }
    const stallBuffet = airspeed > 45 ? clamp((absAlpha - (critAlpha - 0.08)) / 0.22, 0, 1) : 0;
    const gBuffet = clamp((ac.gLoad - 5.8) / 3.5, 0, 0.65);
    ac.buffet = Math.max(stallBuffet, gBuffet);

    // === 5. Rotational Dynamics (Exact WING Pitch/Roll/Yaw Stability & Damping!) ===
    const controlQNorm = clamp(qDyn / (0.5 * SEA_LEVEL_RHO * 145 * 145), 0.14, 2.2);
    const stallNoseDrop = stallFactor > 0.05 ? 2.4 * stallFactor * Math.sign(alpha || 1) : 0;
    const stallWingDrop = stallFactor > 0.15 ? (Math.abs(beta) > 0.02 ? -Math.sign(beta) : 1) * 1.6 * (stallFactor - 0.15) : 0;

    const pitchCtrl = spec.pitchAuthority * ac.elevator * controlQNorm * (1 - 0.30 * stallFactor);
    const pitchStab = -3.6 * (alpha - 0.01) * controlQNorm;
    const pitchDamp = -3.4 * ac.omega.x * Math.max(0.45, controlQNorm);

    const rollCtrl = -spec.rollAuthority * ac.aileron * controlQNorm * (1 - 0.35 * stallFactor);
    const dihedral = 0.9 * beta * controlQNorm;
    const rollDamp = -3.8 * ac.omega.z * Math.max(0.45, controlQNorm);

    const yawCtrl = -spec.yawAuthority * ac.rudder * controlQNorm;
    const yawStab = -4.2 * beta * controlQNorm;
    const adverseYaw = -0.06 * ac.aileron * controlQNorm;
    const yawDamp = -2.8 * ac.omega.y * Math.max(0.45, controlQNorm);

    ac.omega.x = clamp(ac.omega.x + (pitchCtrl + pitchStab - stallNoseDrop + pitchDamp) * dt, -2.6, 2.6);
    ac.omega.y = clamp(ac.omega.y + (yawCtrl + yawStab + adverseYaw + yawDamp) * dt, -1.8, 1.8);
    ac.omega.z = clamp(ac.omega.z + (rollCtrl + dihedral + stallWingDrop + rollDamp) * dt, -4.4, 4.4);
    ac.q = quatIntegrateOmega(ac.q, ac.omega, dt);

    ac.speed = newSpeed;
    ac.mach = newSpeed / 340;
    ac.alpha = alpha;
    ac.beta = beta;
    ac.aoaDeg = (alpha * 180) / Math.PI;
    ac.stallFactor = stallFactor;
    ac.pitchRate = ac.omega.x;
    ac.rollRate = -ac.omega.z;
    ac.yawRate = ac.omega.y;

    // Ceiling & smooth aerodynamic boundary pull (no harsh teleport!)
    if (ac.y > JET_CEILING) {
      ac.y = JET_CEILING;
      if (ac.vy > 0) ac.vy = 0;
    }
    const softEdge = JET_MAP_HALF - 700;
    if (Math.abs(ac.x) > softEdge || Math.abs(ac.z) > softEdge) {
      const pull = vNorm(-ac.x, 0, -ac.z);
      ac.vx += pull.x * 48 * dt;
      ac.vz += pull.z * 48 * dt;
      ac.x = clamp(ac.x, -(JET_MAP_HALF - 200), JET_MAP_HALF - 200);
      ac.z = clamp(ac.z, -(JET_MAP_HALF - 200), JET_MAP_HALF - 200);
    }

    // Terrain crash check
    const groundY = getJetTerrainHeight(ac.x, ac.z);
    if (ac.y <= groundY + 6) {
      this._splashAircraft(ac, null, 'CRASH');
      return;
    }

    if (inp.fire) {
      if (ac.weaponMode === 'gun') this._fireCannon(ac);
      else this.launchMissile(ac.id);
    }
  }

  step(inputs = {}, dt = JET_SIM_DT) {
    if (this.ended) return;
    this.tick++;
    this.elapsed += dt;

    for (const ac of this.aircraft) {
      if (!ac.alive) {
        ac.respawnTimer = Math.max(0, ac.respawnTimer - dt);
        if (ac.respawnTimer <= 0) {
          const sp = this._getSpawn(ac.team, ac.slotIdx);
          const spec = JET_TYPES[ac.jetType];
          const b = getJetBasis(sp.q);
          ac.alive = true;
          ac.hp = spec.maxHp;
          ac.x = sp.x; ac.y = sp.y; ac.z = sp.z;
          ac.q = { ...sp.q };
          ac.omega = { x: 0, y: 0, z: 0 };
          ac.elevator = 0; ac.aileron = 0; ac.rudder = 0;
          ac.alpha = 0; ac.beta = 0; ac.aoaDeg = 0;
          ac.stallFactor = 0; ac.buffet = 0; ac.blackout = 0; ac.redout = 0;
          ac.gLoad = 1.0;
          ac.speed = 255;
          ac.vx = b.fwd.x * 255; ac.vy = b.fwd.y * 255; ac.vz = b.fwd.z * 255;
          ac.vLocal = { x: 0, y: 0, z: -255 };
          ac.bvrAmmo = spec.bvrAmmo;
          ac.irAmmo = spec.irAmmo;
          ac.gunAmmo = spec.gunAmmo;
          ac.chaff = spec.chaff;
          ac.flare = spec.flare;
          ac.throttle = 0.82;
          ac.targetId = null;
          ac.lockedTargetId = null;
          ac.lockProgress = 0;
        }
        continue;
      }
      this._stepAircraft6DoF(ac, inputs[ac.id] || {}, dt);
    }

    this._stepDecoys(dt);
    this._updateSensorsAndLock(dt);
    this._stepMissiles(dt);
    this._stepBullets(dt);
    this._updateRwr();

    for (let i = this.explosions.length - 1; i >= 0; i--) {
      this.explosions[i].timer -= dt;
      if (this.explosions[i].timer <= 0) this.explosions.splice(i, 1);
    }

    this._checkEnd();
  }

  _stepDecoys(dt) {
    for (let i = this.decoys.length - 1; i >= 0; i--) {
      const d = this.decoys[i];
      d.age += dt;
      const drag = d.kind === 'chaff' ? 0.96 : 0.985;
      d.vx *= drag;
      d.vz *= drag;
      d.vy = d.kind === 'flare' ? (d.vy - 6.0 * dt) : (d.vy * 0.95);
      d.x += d.vx * dt;
      d.y = Math.max(getJetTerrainHeight(d.x, d.z) + 2, d.y + d.vy * dt);
      d.z += d.vz * dt;
      if (d.age >= d.maxLife) this.decoys.splice(i, 1);
    }
  }

  _updateSensorsAndLock(dt) {
    for (const ac of this.aircraft) {
      if (!ac.alive) continue;
      const spec = JET_TYPES[ac.jetType];
      const basis = getJetBasis(ac.q);

      let tgt = ac.targetId ? this.getAircraft(ac.targetId) : null;
      if (!tgt || !tgt.alive || tgt.team === ac.team || Math.hypot(tgt.x - ac.x, tgt.y - ac.y, tgt.z - ac.z) > spec.radarRange + 2000) {
        tgt = null;
        let bestDist = spec.radarRange;
        for (const e of this.aircraft) {
          if (!e.alive || e.team === ac.team) continue;
          const d = Math.hypot(e.x - ac.x, e.y - ac.y, e.z - ac.z);
          if (d > bestDist) continue;
          if (!hasJetLineOfSight(ac.x, ac.y, ac.z, e.x, e.y, e.z)) continue;
          bestDist = d;
          tgt = e;
        }
        ac.targetId = tgt?.id || null;
        ac.lockProgress = 0;
        ac.lockedTargetId = null;
      }

      if (!tgt || ac.weaponMode === 'gun') {
        ac.lockProgress = Math.max(0, ac.lockProgress - dt * 2.0);
        ac.lockedTargetId = null;
        ac.lockKind = null;
        continue;
      }

      const mSpec = JET_MISSILES[ac.weaponMode];
      const dx = tgt.x - ac.x;
      const dy = tgt.y - ac.y;
      const dz = tgt.z - ac.z;
      const dist = Math.hypot(dx, dy, dz);
      const maxRange = ac.weaponMode === 'ir'
        ? (tgt.afterburner ? mSpec.abLockRange : mSpec.lockRange)
        : Math.min(spec.radarRange, mSpec.lockRange);
      const dot = vDot(basis.fwd, vNorm(dx, dy, dz));
      const coneCos = Math.cos((mSpec.coneDeg * Math.PI) / 180);
      const hasLos = hasJetLineOfSight(ac.x, ac.y, ac.z, tgt.x, tgt.y, tgt.z);

      if (dist <= maxRange && dot >= coneCos && hasLos) {
        ac.lockKind = ac.weaponMode;
        ac.lockProgress = Math.min(1.0, ac.lockProgress + dt / mSpec.lockSec);
        ac.lockedTargetId = ac.lockProgress >= 1.0 ? tgt.id : null;
      } else {
        ac.lockProgress = Math.max(0, ac.lockProgress - dt * 1.4);
        ac.lockedTargetId = null;
        ac.lockKind = null;
      }
    }
  }

  _stepMissiles(dt) {
    for (let i = this.missiles.length - 1; i >= 0; i--) {
      const m = this.missiles[i];
      m.age += dt;
      const target = this.getAircraft(m.targetId);

      // === 100% DETERMINISTIC COUNTERMEASURE DECOY PHYSICS (Zero RNG!) ===
      if (target && target.alive && !m.decoyId && !m.lostLock) {
        const distToTgt = Math.hypot(target.x - m.x, target.y - m.y, target.z - m.z);
        const mDir = vNorm(m.vx, m.vy, m.vz);
        const tDir = vNorm(target.vx, target.vy, target.vz);

        if (m.kind === 'ir' && distToTgt <= 2800 && !target.afterburner) {
          const aspectDot = Math.abs(vDot(mDir, tDir));
          const highAspect = aspectDot <= Math.cos((22 * Math.PI) / 180);
          if (target.gLoad >= 2.8 || highAspect) {
            const flare = this.decoys.find((d) => d.kind === 'flare' && d.ownerId === target.id && Math.hypot(d.x - target.x, d.y - target.y, d.z - target.z) <= 420);
            if (flare) {
              m.decoyId = flare.id;
              this.emitEvent({ type: 'missileSpoofed', kind: 'flare', missileId: m.id, targetId: target.id });
            }
          }
        } else if (m.kind === 'bvr') {
          if (!hasJetLineOfSight(m.x, m.y, m.z, target.x, target.y, target.z)) {
            m.lostLock = true;
            this.emitEvent({ type: 'missileSpoofed', kind: 'terrain', missileId: m.id, targetId: target.id });
          } else if (distToTgt <= 5500) {
            const toMslH = vNorm(m.x - target.x, 0, m.z - target.z);
            const tFwdH = vNorm(tDir.x, 0, tDir.z);
            const notchDot = Math.abs(tFwdH.x * toMslH.x + tFwdH.z * toMslH.z);
            if (notchDot <= 0.42) {
              const chaff = this.decoys.find((d) => d.kind === 'chaff' && d.ownerId === target.id && Math.hypot(d.x - target.x, d.y - target.y, d.z - target.z) <= 500);
              if (chaff) {
                m.decoyId = chaff.id;
                this.emitEvent({ type: 'missileSpoofed', kind: 'chaff', missileId: m.id, targetId: target.id });
              }
            }
          }
        }
      }

      let guidePt = null;
      if (m.decoyId) {
        const dec = this.decoys.find((d) => d.id === m.decoyId);
        if (dec) guidePt = { x: dec.x, y: dec.y, z: dec.z };
      } else if (!m.lostLock && target && target.alive) {
        const dist = Math.hypot(target.x - m.x, target.y - m.y, target.z - m.z);
        const tti = Math.min(2.5, dist / Math.max(200, m.speed));
        guidePt = {
          x: target.x + target.vx * tti * 0.72,
          y: target.y + target.vy * tti * 0.72,
          z: target.z + target.vz * tti * 0.72,
        };
      }

      if (m.age <= m.burnSec) m.speed = Math.min(m.maxSpeed, m.speed + 260 * dt);
      else m.speed = Math.max(180, m.speed - 45 * dt);

      const curDir = vNorm(m.vx, m.vy, m.vz);
      let nextDir = curDir;
      if (guidePt) {
        const desDir = vNorm(guidePt.x - m.x, guidePt.y - m.y, guidePt.z - m.z);
        const maxTurn = ((m.maxG * GRAVITY) / Math.max(220, m.speed)) * dt;
        const dot = clamp(vDot(curDir, desDir), -1, 1);
        const ang = Math.acos(dot);
        if (ang > 1e-4) {
          const frac = Math.min(1, maxTurn / ang);
          nextDir = vNorm(
            curDir.x + (desDir.x - curDir.x) * frac,
            curDir.y + (desDir.y - curDir.y) * frac,
            curDir.z + (desDir.z - curDir.z) * frac,
          );
        }
      }

      const prevX = m.x; const prevY = m.y; const prevZ = m.z;
      m.vx = nextDir.x * m.speed;
      m.vy = nextDir.y * m.speed;
      m.vz = nextDir.z * m.speed;
      m.x += m.vx * dt; m.y += m.vy * dt; m.z += m.vz * dt;
      if (this.tick % 2 === 0) {
        m.trail.push({ x: m.x, y: m.y, z: m.z });
        if (m.trail.length > 42) m.trail.shift();
      }

      let detonated = false;
      if (!m.decoyId && !m.lostLock && target && target.alive) {
        const sx = m.x - prevX; const sy = m.y - prevY; const sz = m.z - prevZ;
        const lenSq = sx * sx + sy * sy + sz * sz;
        const tProj = lenSq > 1e-4 ? clamp(((target.x - prevX) * sx + (target.y - prevY) * sy + (target.z - prevZ) * sz) / lenSq, 0, 1) : 1;
        const cx = prevX + sx * tProj; const cy = prevY + sy * tProj; const cz = prevZ + sz * tProj;
        const d = Math.hypot(target.x - cx, target.y - cy, target.z - cz);
        if (d <= m.proxRadius) {
          detonated = true;
          target.hp -= m.dmg;
          this.explosions.push({ x: cx, y: cy, z: cz, radius: 64, timer: 1.5, maxTimer: 1.5 });
          if (target.hp <= 0) {
            this._splashAircraft(target, m.ownerId, m.kind === 'ir' ? 'IR-MSL' : 'BVR-MSL');
          }
        }
      }

      const groundY = getJetTerrainHeight(m.x, m.z);
      if (detonated || m.age >= m.maxLife || m.y <= groundY) {
        if (!detonated && m.y <= groundY) {
          this.explosions.push({ x: m.x, y: groundY + 12, z: m.z, radius: 44, timer: 1.0, maxTimer: 1.0 });
        }
        this.missiles.splice(i, 1);
      }
    }
  }

  _stepBullets(dt) {
    for (let i = this.bullets.length - 1; i >= 0; i--) {
      const b = this.bullets[i];
      b.age += dt;
      const px = b.x; const py = b.y; const pz = b.z;
      b.x += b.vx * dt; b.y += b.vy * dt; b.z += b.vz * dt;
      let hit = false;
      for (const ac of this.aircraft) {
        if (!ac.alive || ac.team === b.team) continue;
        const sx = b.x - px; const sy = b.y - py; const sz = b.z - pz;
        const lenSq = sx * sx + sy * sy + sz * sz;
        const t = lenSq > 1e-4 ? clamp(((ac.x - px) * sx + (ac.y - py) * sy + (ac.z - pz) * sz) / lenSq, 0, 1) : 1;
        const d = Math.hypot(ac.x - (px + sx * t), ac.y - (py + sy * t), ac.z - (pz + sz * t));
        if (d <= 11.5) {
          hit = true;
          ac.hp -= b.dmg;
          this.explosions.push({ x: ac.x, y: ac.y, z: ac.z, radius: 20, timer: 0.5, maxTimer: 0.5 });
          if (ac.hp <= 0) this._splashAircraft(ac, b.ownerId, 'GUN');
          break;
        }
      }
      if (hit || b.age >= b.maxLife || b.y <= getJetTerrainHeight(b.x, b.z)) {
        this.bullets.splice(i, 1);
      }
    }
  }

  _updateRwr() {
    for (const ac of this.aircraft) {
      if (!ac.alive) { ac.rwrContacts = []; continue; }
      const basis = getJetBasis(ac.q);
      const fwdH = vNorm(basis.fwd.x, 0, basis.fwd.z);
      const rgtH = vNorm(-fwdH.z, 0, fwdH.x);
      const contacts = [];

      const relBearingDeg = (tx, tz) => {
        const dx = tx - ac.x; const dz = tz - ac.z;
        return (Math.atan2(dx * rgtH.x + dz * rgtH.z, dx * fwdH.x + dz * fwdH.z) * 180) / Math.PI;
      };

      for (const e of this.aircraft) {
        if (!e.alive || e.team === ac.team) continue;
        if (e.lockedTargetId === ac.id) {
          contacts.push({
            threat: 'lock',
            kind: e.lockKind || 'bvr',
            bearingDeg: Number(relBearingDeg(e.x, e.z).toFixed(1)),
            label: JET_TYPES[e.jetType].short,
            dist: Math.round(Math.hypot(e.x - ac.x, e.y - ac.y, e.z - ac.z)),
          });
        }
      }
      for (const m of this.missiles) {
        if (m.decoyId || m.lostLock || m.targetId !== ac.id) continue;
        const dist = Math.hypot(m.x - ac.x, m.y - ac.y, m.z - ac.z);
        contacts.push({
          threat: 'missile',
          kind: m.kind,
          bearingDeg: Number(relBearingDeg(m.x, m.z).toFixed(1)),
          label: 'MSL',
          dist: Math.round(dist),
          ttiSec: Number((dist / Math.max(250, m.speed)).toFixed(1)),
        });
      }
      ac.rwrContacts = contacts;
    }
  }

  getSnapshot() {
    return {
      elapsed: this.elapsed,
      remaining: Math.max(0, this.matchDuration - this.elapsed),
      mode: this.mode,
      ended: this.ended,
      winnerTeam: this.winnerTeam,
      endReason: this.endReason,
      teamKills: { ...this.teamKills },
      targetKills: this.targetKills,
      aircraft: this.aircraft.map((a) => ({
        ...a,
        q: { ...a.q },
        omega: { ...a.omega },
        vLocal: { ...a.vLocal },
        rwrContacts: a.rwrContacts.map((c) => ({ ...c })),
      })),
      missiles: this.missiles.map((m) => ({ ...m, trail: [...m.trail] })),
      bullets: this.bullets.map((b) => ({ ...b })),
      decoys: this.decoys.map((d) => ({ ...d })),
      explosions: this.explosions.map((e) => ({ ...e })),
      events: this.consumeEvents(),
    };
  }
}

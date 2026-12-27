// 60Hz authoritative simulation for BATTLE STATION : TANK (Node & browser safe)
import { getTankModeSpec, normalizeTankMode, normalizeTankRules } from './tankModes.js';
import {
  BUILDINGS,
  CAP_ZONES,
  REPAIR_BASES,
  TANK_BOUNDARY,
  clampToTankBoundary,
  getBuildingDestructionProfile,
  getBuildingStateLevel,
  getRiverCenter,
  getTankGroundOnlyHeight,
  getTankMap,
  getTankTerrainHeight,
  getTankTerrainNormal,
  hasTankLineOfSight,
  normalizeTankMapId,
  raycastTankCover,
  resolveTankBuildingCollision,
  resolveTankRiverCollision,
} from './tankTerrain.js';
import { getTankSpec } from './tankTypes.js';

export const TANK_SIM_DT = 1 / 60;
export const MAX_TANK_SLOTS = 20;
export const TANK_RESPAWN_SEC = 10.0;
export const TRACK_REPAIR_SEC = 15.0;
export const BASE_REPAIR_SEC = 3.5;
export const SMOKE_DURATION_SEC = 14.0;
export const SMOKE_COOLDOWN_SEC = 18.0;
export const GRAVITY = 9.81;
export const GEAR_THROTTLE = Object.freeze({
  '-2': -1.0,
  '-1': -0.5,
  '0': 0,
  '1': 0.28,
  '2': 0.52,
  '3': 0.76,
  '4': 1.0,
});

export function computeActiveGear(tank, spec, effThrottle = 0) {
  if (!tank.alive || tank.trackTimer > 0 || tank.shiftTimer > 0) return 0;
  if (tank.speed > 0.25 || (Math.abs(tank.speed) <= 0.25 && effThrottle > 0.08)) {
    const r = Math.max(0, tank.speed / Math.max(1, spec.maxSpeedFwd));
    return r >= 0.88 ? 4 : r >= 0.64 ? 3 : r >= 0.40 ? 2 : 1;
  }
  if (tank.speed < -0.25 || (Math.abs(tank.speed) <= 0.25 && effThrottle < -0.08)) {
    const r = Math.max(0, -tank.speed / Math.max(1, spec.maxSpeedRev));
    return r >= 0.75 ? -2 : -1;
  }
  return 0;
}

export function wrapAngle(a) {
  let r = a;
  while (r > Math.PI) r -= Math.PI * 2;
  while (r < -Math.PI) r += Math.PI * 2;
  return r;
}

export function getForwardVec2(yaw) {
  return { x: -Math.sin(yaw), z: -Math.cos(yaw) };
}

export function getRightVec2(yaw) {
  return { x: Math.cos(yaw), z: -Math.sin(yaw) };
}

export function getGunDir(turretYaw, gunPitch) {
  const cp = Math.cos(gunPitch);
  return {
    x: -Math.sin(turretYaw) * cp,
    y: Math.sin(gunPitch),
    z: -Math.cos(turretYaw) * cp,
  };
}

function getVec3(p) {
  return Array.isArray(p) ? { x: p[0], y: p[1], z: p[2] } : { x: p.x, y: p.y, z: p.z };
}

function raycastObb(p0, p1, center, yaw, halfW, halfH, halfL) {
  const fwd = getForwardVec2(yaw);
  const rgt = getRightVec2(yaw);
  const s0x = p0.x - center.x;
  const s0y = p0.y - center.y;
  const s0z = p0.z - center.z;
  const dxw = p1.x - p0.x;
  const dyw = p1.y - p0.y;
  const dzw = p1.z - p0.z;

  // Transform segment into OBB local coords (+X right, +Y up, +Z forward)
  const ox = s0x * rgt.x + s0z * rgt.z;
  const oy = s0y;
  const oz = s0x * fwd.x + s0z * fwd.z;
  const dx = dxw * rgt.x + dzw * rgt.z;
  const dy = dyw;
  const dz = dxw * fwd.x + dzw * fwd.z;

  let tMin = 0;
  let tMax = 1;
  let enterFace = null;

  const checkAxis = (o, d, half, negFace, posFace) => {
    if (Math.abs(d) < 1e-6) {
      return o >= -half && o <= half;
    }
    const inv = 1 / d;
    let t1 = (-half - o) * inv;
    let t2 = (half - o) * inv;
    let nearFace = negFace;
    if (t1 > t2) {
      const tmp = t1; t1 = t2; t2 = tmp;
      nearFace = posFace;
    }
    if (t1 > tMin) {
      tMin = t1;
      enterFace = nearFace;
    }
    if (t2 < tMax) tMax = t2;
    return tMin <= tMax;
  };

  if (!checkAxis(ox, dx, halfW, 'left', 'right')) return null;
  if (!checkAxis(oy, dy, halfH, 'bottom', 'top')) return null;
  if (!checkAxis(oz, dz, halfL, 'rear', 'front')) return null;
  if (tMin > 1 || tMax < 0) return null;

  // Point-blank hit starting inside box: infer entry face from incoming direction
  if (!enterFace) {
    const ax = Math.abs(dx) / Math.max(0.1, halfW);
    const ay = Math.abs(dy) / Math.max(0.1, halfH);
    const az = Math.abs(dz) / Math.max(0.1, halfL);
    if (az >= ax && az >= ay) enterFace = dz >= 0 ? 'rear' : 'front';
    else if (ax >= ay) enterFace = dx >= 0 ? 'left' : 'right';
    else enterFace = dy >= 0 ? 'bottom' : 'top';
  }

  return {
    t: tMin,
    face: enterFace,
    impactPos: {
      x: p0.x + dxw * tMin,
      y: p0.y + dyw * tMin,
      z: p0.z + dzw * tMin,
    },
    localPos: {
      x: ox + dx * tMin,
      y: oy + dy * tMin,
      z: oz + dz * tMin,
    },
  };
}

/**
 * Exact swept 3D OBB raycast against a target tank's hull & turret.
 * Prevents high-speed shell tunneling and returns the exact struck face.
 */
export function raycastTankHit(p0, p1, target) {
  const tSpec = getTankSpec(target.tankType);
  const sz = tSpec.size;
  const pos = getVec3(target.pos);
  const hullFwd = getForwardVec2(target.hullYaw);

  const hullHit = raycastObb(
    p0,
    p1,
    { x: pos.x, y: pos.y + (sz.h + 0.12) * 0.5, z: pos.z },
    target.hullYaw,
    sz.w * 0.5,
    (sz.h + 0.12) * 0.5,
    sz.l * 0.5
  );

  const turretOffMap = {
    sherman: 0.15,
    m4a1: 0.15,
    t34_85: 0.45,
    chiha_kai: 0.10,
    su100: 0.65,
    stug3g: 0.15,
    honi3: -0.10,
    kv2: 0.10,
    panther: 0.10,
    elefant: -1.35,
    chito: 0.05,
    pz2l: 0.15,
    matilda2: 0.20,
  };
  const turretOffFwd = turretOffMap[tSpec.id] || 0;
  const turretHit = raycastObb(
    p0,
    p1,
    {
      x: pos.x + hullFwd.x * turretOffFwd,
      y: pos.y + sz.h + (sz.turretH + 0.18) * 0.5,
      z: pos.z + hullFwd.z * turretOffFwd,
    },
    target.turretYaw,
    sz.turretW * 0.5,
    (sz.turretH + 0.18) * 0.5,
    sz.turretL * 0.5
  );

  if (hullHit && (!turretHit || hullHit.t <= turretHit.t)) {
    return { ...hullHit, isTurret: false };
  }
  if (turretHit) {
    return { ...turretHit, isTurret: true };
  }
  return null;
}

/**
 * Evaluate shell penetration / ricochet against a target tank.
 * Exported so both live hit resolution and client 貫通マーカー preview share exact math.
 */
export function evaluateArmorHit({
  attackerSpec,
  ammoType = 'ap',
  target,
  impactPos,
  incomingDir,
  distM = 100,
  hitFace = null,
  hitIsTurret = null,
}) {
  const tSpec = getTankSpec(target.tankType);
  const armor = tSpec.armor;
  const targetPos = getVec3(target.pos);
  const relY = impactPos.y - targetPos.y;
  const isTurret = hitIsTurret != null ? Boolean(hitIsTurret) : relY > tSpec.size.h * 0.88;
  const isTrackBand = relY < Math.max(0.95, tSpec.size.h * 0.58);

  const refYaw = isTurret ? target.turretYaw : target.hullYaw;
  const fwd = getForwardVec2(refYaw);
  const rgt = getRightVec2(refYaw);
  const dx = impactPos.x - targetPos.x;
  const dz = impactPos.z - targetPos.z;
  const localFwd = dx * fwd.x + dz * fwd.z;
  const localRgt = dx * rgt.x + dz * rgt.z;

  const halfL = (isTurret ? tSpec.size.turretL : tSpec.size.l) * 0.5;
  const halfW = (isTurret ? tSpec.size.turretW : tSpec.size.w) * 0.5;
  const normF = localFwd / Math.max(0.5, halfL);
  const normR = localRgt / Math.max(0.5, halfW);

  let face = hitFace;
  if (!face) {
    if (Math.abs(normF) >= Math.abs(normR)) face = normF >= 0 ? 'front' : 'rear';
    else face = normR >= 0 ? 'right' : 'left';
  }

  let zone = 'front';
  let outward = { x: fwd.x, y: 0, z: fwd.z };
  let baseArmor = isTurret ? armor.turretFront : armor.front;
  let slopeDeg = isTurret ? (armor.turretSlopeDeg || 15) : (armor.frontSlopeDeg || 15);
  let damageMult = 1.0;

  if (face === 'top') {
    zone = isTurret ? 'turret_top' : 'top';
    outward = { x: 0, y: 1, z: 0 };
    baseArmor = Math.max(18, Math.round(armor.rear * 0.55));
    slopeDeg = 0;
    damageMult = 1.4;
  } else if (face === 'rear') {
    zone = isTurret ? 'turret_rear' : 'rear';
    outward = { x: -fwd.x, y: 0, z: -fwd.z };
    baseArmor = isTurret ? armor.turretRear : armor.rear;
    slopeDeg = 10;
    damageMult = 1.6;
  } else if (face === 'left' || face === 'right') {
    zone = isTurret ? 'turret_side' : 'side';
    const sideSign = face === 'right' ? 1 : -1;
    outward = { x: rgt.x * sideSign, y: 0, z: rgt.z * sideSign };
    baseArmor = isTurret ? armor.turretSide : armor.side;
    slopeDeg = isTurret ? 10 : 6;
    damageMult = 1.25;
  } else {
    zone = isTurret ? 'turret_front' : 'front';
    outward = { x: fwd.x, y: 0, z: fwd.z };
    baseArmor = isTurret ? armor.turretFront : armor.front;
    slopeDeg = isTurret ? (armor.turretSlopeDeg || 15) : (armor.frontSlopeDeg || 15);
    damageMult = 1.0;
  }

  // Approximate sloped outward normal tilted upward by slopeDeg (top face is already pure +Y)
  const slopeRad = face === 'top' ? 0 : (slopeDeg * Math.PI) / 180;
  const nx = face === 'top' ? 0 : outward.x * Math.cos(slopeRad);
  const ny = face === 'top' ? 1 : Math.sin(slopeRad);
  const nz = face === 'top' ? 0 : outward.z * Math.cos(slopeRad);

  const inLen = Math.hypot(incomingDir.x, incomingDir.y, incomingDir.z) || 1;
  const ix = -incomingDir.x / inLen;
  const iy = -incomingDir.y / inLen;
  const iz = -incomingDir.z / inLen;
  const cosTheta = Math.max(0.05, Math.min(1, ix * nx + iy * ny + iz * nz));
  const rawAngleDeg = (Math.acos(cosTheta) * 180) / Math.PI;

  // 5° AP cap normalization against sloped plates
  const effAngleDeg = Math.max(0, rawAngleDeg - (ammoType === 'he' ? 0 : 5));
  const effCos = Math.cos((effAngleDeg * Math.PI) / 180);
  const effectiveArmor = baseArmor / Math.max(0.20, effCos);

  // Distance falloff for AP penetration (meaningful over 1.4km battlefield)
  const penDrop = Math.max(0.58, 1 - (distM / 800) * 0.34);
  const effectivePen = ammoType === 'he' ? attackerSpec.apPenMm * 0.30 : attackerSpec.apPenMm * penDrop;
  const isTrackHit = isTrackBand && !isTurret && (face === 'left' || face === 'right' || Math.abs(normR) >= 0.62);

  if (ammoType === 'he') {
    if (effectivePen >= effectiveArmor) {
      return {
        outcome: 'pen',
        zone,
        isTurret,
        isTrackHit,
        effectiveArmor: Math.round(effectiveArmor),
        effectivePen: Math.round(effectivePen),
        impactAngleDeg: Math.round(rawAngleDeg),
        distM: Math.round(distM),
        damage: Math.round(attackerSpec.heDamage * 1.45),
        marker: 'pen',
        outwardNormal: { x: nx, y: ny, z: nz },
      };
    }
    const minBlast = attackerSpec.heDamage >= 120 ? 0.58 : 0.35;
    const blastMult = Math.max(minBlast, Math.min(0.85, 65 / Math.max(30, effectiveArmor)));
    return {
      outcome: 'explode',
      zone,
      isTurret,
      isTrackHit: isTrackBand && !isTurret,
      effectiveArmor: Math.round(effectiveArmor),
      effectivePen: Math.round(effectivePen),
      impactAngleDeg: Math.round(rawAngleDeg),
      distM: Math.round(distM),
      damage: Math.round(attackerSpec.heDamage * blastMult),
      marker: baseArmor <= 50 ? 'marginal' : 'ricochet',
      outwardNormal: { x: nx, y: ny, z: nz },
    };
  }

  // 3× caliber overmatch defeats steep auto-ricochet angles
  const overmatch = attackerSpec.apPenMm >= baseArmor * 3.0;
  const autoRicochet = !overmatch && rawAngleDeg >= 70;
  const ratio = effectivePen / Math.max(1, effectiveArmor);
  let outcome = 'ricochet';
  let marker = 'ricochet';
  let damage = 0;

  if (!autoRicochet && ratio >= 1.05) {
    outcome = 'pen';
    marker = 'pen';
    damage = Math.round(attackerSpec.apDamage * damageMult);
  } else if (!autoRicochet && ratio >= 0.90) {
    outcome = 'marginal';
    marker = 'marginal';
    damage = Math.round(attackerSpec.apDamage * damageMult * 0.65);
  }

  return {
    outcome,
    zone,
    isTurret,
    isTrackHit,
    effectiveArmor: Math.round(effectiveArmor),
    effectivePen: Math.round(effectivePen),
    impactAngleDeg: Math.round(rawAngleDeg),
    distM: Math.round(distM),
    damage,
    marker,
    outwardNormal: { x: nx, y: ny, z: nz },
  };
}

export class TankWorld {
  constructor(opts = {}) {
    this.rules = normalizeTankRules(opts.rules || {}, opts.presetKey || 'casual');
    this.mapId = normalizeTankMapId(this.rules.mapId || opts.mapId);
    this.map = getTankMap(this.mapId);
    this.rules.mapId = this.mapId;
    this.simTime = 0;
    this.matchElapsed = 0;
    this.matchEnded = false;
    this.matchResult = null;
    this.tick = 0;
    this.nextProjId = 1;
    this.tanks = [];
    this.projectiles = [];
    this.smokeClouds = [];
    this.events = [];
    this.teamKills = { blue: 0, red: 0 };
    this.conquestScore = { blue: 0, red: 0 };
    this.capZones = this.map.capZones.map((z) => ({
      ...z,
      owner: null, // 'blue' | 'red' | null
      progress: 0, // -100 (red) .. +100 (blue)
      contested: false,
    }));
    this.spottedByTeam = { blue: new Set(), red: new Set() };
    this.spottedByTank = new Map();
    this.buildingStates = new Map();

    if (Array.isArray(opts.customSlots) && opts.customSlots.length >= 1) {
      this.applyCustomSlots(opts.customSlots);
    } else {
      this.applyDefaultSlots();
    }
  }

  emitEvent(evt) {
    this.events.push(evt);
  }

  getTank(id) {
    return this.tanks.find((t) => t.id === id) || null;
  }

  applyDefaultSlots() {
    this.applyCustomSlots([
      { tankType: 'sherman', controller: 'human', aiSkill: 'normal', name: 'P1' },
      { tankType: 'tiger1', controller: 'ai', aiSkill: 'normal' },
      { tankType: 'm4a1', controller: 'ai', aiSkill: 'normal' },
      { tankType: 'panther', controller: 'ai', aiSkill: 'normal' },
      { tankType: 'm4a1', controller: 'ai', aiSkill: 'normal' },
      { tankType: 'stug3g', controller: 'ai', aiSkill: 'normal' },
    ]);
  }

  applyCustomSlots(slots) {
    const mode = getTankModeSpec(this.rules.gameMode);
    const list = slots.slice(0, MAX_TANK_SLOTS);
    this.tanks = list.map((s, idx) => {
      const id = idx + 1;
      const team = mode.isTeamMode ? (idx % 2 === 0 ? 'blue' : 'red') : `ffa_${id}`;
      const spec = getTankSpec(s.tankType || 'sherman');
      const ac = {
        id,
        name: s.name || (s.controller === 'human' ? `P${id}` : `AI-${spec.shortName}-${id}`),
        team: mode.isTeamMode ? team : (idx % 2 === 0 ? 'blue' : 'red'),
        ffaGroup: mode.isTeamMode ? team : `ffa_${id}`,
        controller: s.controller === 'ai' ? 'ai' : 'human',
        aiSkill: s.aiSkill || 'normal',
        tankType: spec.id,
        alive: true,
        respawnTimer: 0,
        hp: spec.hp,
        maxHp: spec.hp,
        pos: { x: 0, y: 0, z: 0 },
        hullYaw: 0,
        turretYaw: 0,
        gunPitch: 0,
        speed: 0,
        gearNotch: 0, // -2 (R2) .. 0 (N) .. 4 (4th gear cruise)
        activeGear: 0, // live effective gear (-2 .. 0 .. 4) matching actual speed/direction
        driveDir: 0, // -1 | 0 | 1
        shiftTimer: 0,
        pitchKick: 0,
        pitchKickVel: 0,
        pivotTurning: false,
        steerVisual: 0,
        ammoType: 'ap', // 'ap' | 'he'
        ammoAp: spec.ammoAp,
        ammoHe: spec.ammoHe,
        ammoMg: spec.ammoMg,
        clipLeft: spec.clipSize || 1,
        clipReloading: false,
        reloadTimer: 0,
        reloadMax: spec.reloadSec,
        mgCooldown: 0,
        smokeCharges: spec.smokeCharges,
        smokeCooldown: 0,
        recoil: 0,
        // Module states
        trackTimer: 0, // >0 means immobilized (auto-repairs after 15s)
        trackHp: 100,
        turretDamaged: false, // requires base repair
        engineDamaged: false, // requires base repair
        commanderInjured: false, // requires base repair
        hatchOpen: true,
        repairProgress: 0,
        repairing: false,
        // Spotting / combat stats
        revealTimer: 0,
        underFireTimer: 0,
        kills: 0,
        deaths: 0,
        damageDealt: 0,
        shotsFired: 0,
        shotsHit: 0,
        ricochetsDealt: 0,
        captures: 0,
        lastInput: {},
        pendingViewToggle: false,
        pendingHatchToggle: false,
        pendingAmmoToggle: false,
        pendingSmoke: false,
        pendingZoomToggle: false,
        pendingRespawn: false,
        aiState: { waypoint: null, fireCooldown: 0.8, strafeSign: idx % 2 === 0 ? 1 : -1 },
      };
      this._placeAtSpawn(ac, idx, list.length);
      return ac;
    });
    this.resetMatchState(false);
  }

  _placeAtSpawn(tank, idx, total) {
    const mode = getTankModeSpec(this.rules.gameMode);
    let sx = 0;
    let sz = 0;
    let yaw = 0;

    if (!mode.isTeamMode) {
      const ang = (idx / Math.max(1, total)) * Math.PI * 2 + 0.35;
      const rad = 315;
      sx = Math.cos(ang) * rad;
      sz = Math.sin(ang) * rad;
      // Push spawn off uncrossable river banks cleanly
      if (this.map.river && !this.map.river.passable && this.map.river.axis === 'ns') {
        const rcX = getRiverCenter(this.map.river, sz);
        const minOff = this.map.river.halfWidth + 24;
        if (Math.abs(sx - rcX) < minOff) {
          sx = rcX + (sx >= rcX ? 1 : -1) * minOff;
        }
      }
      yaw = Math.atan2(sx, sz); // faces inward toward (0,0)
    } else {
      const base = tank.team === 'blue' ? this.map.repairBases[0] : this.map.repairBases[1];
      const rank = Math.floor(idx / 2);
      // 2 columns x 5 rows supporting up to 10v10 (20 tanks) cleanly!
      const col = Math.floor(rank / 5);
      const row = rank % 5;
      const laneOffset = (row - 2) * 18;
      const depthOffset = col * 18;
      sx = base.x + (tank.team === 'blue' ? (85 - depthOffset) : (-85 + depthOffset));
      sz = base.z + laneOffset;
      yaw = tank.team === 'blue' ? -Math.PI / 2 : Math.PI / 2;
    }

    tank.pos.x = sx;
    tank.pos.z = sz;
    tank.pos.y = getTankTerrainHeight(sx, sz, this.map);
    tank.hullYaw = yaw;
    tank.turretYaw = yaw;
    tank.gunPitch = 0;
    tank.speed = 0;
  }

  resetMatchState(respawnAll = true) {
    this.matchElapsed = 0;
    this.matchEnded = false;
    this.matchResult = null;
    this.projectiles = [];
    this.smokeClouds = [];
    this.buildingStates.clear();
    this.teamKills = { blue: 0, red: 0 };
    this.conquestScore = { blue: 0, red: 0 };
    for (const cz of this.capZones) {
      cz.owner = null;
      cz.progress = 0;
      cz.contested = false;
    }
    if (respawnAll) {
      this.tanks.forEach((t, idx) => {
        t.kills = 0;
        t.deaths = 0;
        t.damageDealt = 0;
        t.shotsFired = 0;
        t.shotsHit = 0;
        t.ricochetsDealt = 0;
        t.captures = 0;
        this.respawnTank(t, idx);
      });
    }
  }

  respawnTank(tank, forcedIdx = null) {
    const spec = getTankSpec(tank.tankType);
    const idx = forcedIdx != null ? forcedIdx : Math.max(0, this.tanks.indexOf(tank));
    tank.alive = true;
    tank.respawnTimer = 0;
    tank.hp = spec.hp;
    tank.maxHp = spec.hp;
    tank.ammoAp = spec.ammoAp;
    tank.ammoHe = spec.ammoHe;
    tank.ammoMg = spec.ammoMg;
    tank.clipLeft = spec.clipSize || 1;
    tank.clipReloading = false;
    tank.reloadTimer = 0;
    tank.reloadMax = spec.reloadSec;
    tank.mgCooldown = 0;
    tank.smokeCharges = spec.smokeCharges;
    tank.smokeCooldown = 0;
    tank.recoil = 0;
    tank.gearNotch = 0;
    tank.activeGear = 0;
    tank.driveDir = 0;
    tank.shiftTimer = 0;
    tank.pitchKick = 0;
    tank.pitchKickVel = 0;
    tank.pivotTurning = false;
    tank.trackTimer = 0;
    tank.trackHp = 100;
    tank.turretDamaged = false;
    tank.engineDamaged = false;
    tank.commanderInjured = false;
    tank.hatchOpen = true;
    tank.repairProgress = 0;
    tank.repairing = false;
    tank.revealTimer = 0;
    tank.underFireTimer = 0;
    this._placeAtSpawn(tank, idx, this.tanks.length);
  }

  setTankType(tankId, tankType) {
    const t = this.getTank(tankId);
    if (!t) return;
    const spec = getTankSpec(tankType);
    t.tankType = spec.id;
    t.maxHp = spec.hp;
    t.hp = spec.hp;
    t.ammoAp = spec.ammoAp;
    t.ammoHe = spec.ammoHe;
    t.ammoMg = spec.ammoMg;
    t.smokeCharges = spec.smokeCharges;
  }

  setRules(nextRules) {
    const prevMapId = this.mapId;
    this.rules = normalizeTankRules({ ...this.rules, ...nextRules });
    const nextMapId = normalizeTankMapId(this.rules.mapId);
    if (nextMapId !== prevMapId) {
      this.mapId = nextMapId;
      this.map = getTankMap(nextMapId);
      this.capZones = this.map.capZones.map((z) => ({
        ...z,
        owner: null,
        progress: 0,
        contested: false,
      }));
      this.buildingStates.clear();
    }
  }

  isHostile(a, b) {
    if (!a || !b || a.id === b.id) return false;
    const mode = getTankModeSpec(this.rules.gameMode);
    if (!mode.isTeamMode) return true;
    return a.team !== b.team;
  }

  getDispersionRad(tank, isGunnerZoomed = false) {
    const spec = getTankSpec(tank.tankType);
    const speedRatio = Math.min(1, Math.abs(tank.speed) / Math.max(1, spec.maxSpeedFwd));
    const baseRad = isGunnerZoomed ? 0.0022 : 0.011;
    const moveRad = speedRatio * 0.028 * (1 - spec.stabilizer);
    return baseRad + moveRad;
  }

  toggleHatch(tank) {
    if (!tank || !tank.alive) return false;
    if (tank.commanderInjured) {
      tank.hatchOpen = false;
      return false;
    }
    tank.hatchOpen = !tank.hatchOpen;
    return tank.hatchOpen;
  }

  deploySmoke(tank) {
    if (!tank || !tank.alive || tank.smokeCharges <= 0 || tank.smokeCooldown > 0) return false;
    tank.smokeCharges--;
    tank.smokeCooldown = SMOKE_COOLDOWN_SEC;
    const fwd = getForwardVec2(tank.turretYaw);
    const rgt = getRightVec2(tank.turretYaw);
    for (const off of [-9, 0, 9]) {
      const x = tank.pos.x + fwd.x * 20 + rgt.x * off;
      const z = tank.pos.z + fwd.z * 20 + rgt.z * off;
      const y = getTankTerrainHeight(x, z, this.map) + 4.5;
      this.smokeClouds.push({
        x, y, z,
        radius: 14.5,
        life: SMOKE_DURATION_SEC,
        maxLife: SMOKE_DURATION_SEC,
        ownerId: tank.id,
      });
    }
    this.emitEvent({ type: 'smoke', tankId: tank.id, pos: [tank.pos.x, tank.pos.y + 2, tank.pos.z] });
    return true;
  }

  fireMainGun(tank, isGunnerZoomed = false) {
    if (!tank || !tank.alive || tank.reloadTimer > 0) return false;
    const spec = getTankSpec(tank.tankType);
    const ammoType = tank.ammoType === 'he' ? 'he' : 'ap';
    if (ammoType === 'ap' && tank.ammoAp <= 0) return false;
    if (ammoType === 'he' && tank.ammoHe <= 0) return false;
    const clipSize = spec.clipSize || 1;
    const isAuto = clipSize > 1;
    if (ammoType === 'ap') tank.ammoAp--;
    else tank.ammoHe--;
    const remAmmo = ammoType === 'ap' ? tank.ammoAp : tank.ammoHe;

    if (isAuto) {
      const curLeft = (tank.clipLeft != null && tank.clipLeft > 0) ? tank.clipLeft : clipSize;
      tank.clipLeft = Math.max(0, curLeft - 1);
      if (tank.clipLeft > 0 && remAmmo > 0) {
        const ic = spec.intraClipSec || 0.16;
        tank.reloadTimer = ic;
        tank.reloadMax = ic;
        tank.clipReloading = false;
      } else {
        tank.reloadTimer = spec.reloadSec;
        tank.reloadMax = spec.reloadSec;
        tank.clipReloading = true;
      }
    } else {
      tank.clipLeft = 1;
      tank.clipReloading = false;
      tank.reloadTimer = spec.reloadSec;
      tank.reloadMax = spec.reloadSec;
    }
    tank.recoil = isAuto ? 0.55 : 1.0;
    tank.pitchKickVel = (tank.pitchKickVel || 0) + (isAuto ? 0.008 : 0.028); // weighty gun-recoil hull rock
    tank.shotsFired++;
    tank.revealTimer = Math.max(tank.revealTimer, 5.5);

    const disp = this.getDispersionRad(tank, isGunnerZoomed);
    const yawErr = (Math.random() - 0.5) * 2 * disp;
    const pitchErr = (Math.random() - 0.5) * 2 * disp;
    const dir = getGunDir(tank.turretYaw + yawErr, tank.gunPitch + pitchErr);
    const muzzleDist = spec.size.barrelL + 0.6 + (spec.id === 'elefant' ? -1.35 : 0);
    const muzzleY = tank.pos.y + spec.size.h + spec.size.turretH * 0.48;
    const speed = ammoType === 'he' ? spec.heMuzzleVel : spec.apMuzzleVel;

    this.projectiles.push({
      id: this.nextProjId++,
      kind: ammoType,
      ownerId: tank.id,
      ownerTeam: tank.team,
      ownerType: tank.tankType,
      pos: {
        x: tank.pos.x + dir.x * muzzleDist,
        y: muzzleY + dir.y * muzzleDist,
        z: tank.pos.z + dir.z * muzzleDist,
      },
      vel: {
        x: dir.x * speed,
        y: dir.y * speed,
        z: dir.z * speed,
      },
      startPos: { x: tank.pos.x, y: muzzleY, z: tank.pos.z },
      life: 2.6,
      bounced: false,
    });

    this.emitEvent({
      type: 'shot',
      tankId: tank.id,
      ammoType,
      isAutocannon: isAuto,
      pos: [tank.pos.x + dir.x * muzzleDist, muzzleY + dir.y * muzzleDist, tank.pos.z + dir.z * muzzleDist],
      dir: [dir.x, dir.y, dir.z],
    });
    return true;
  }

  // 同軸機銃は戦車戦では効果がなかったため廃止（将来の歩兵戦流用向けにメソッドを保持）
  fireCoaxMg(tank) {
    if (!tank || !tank.alive || tank.mgCooldown > 0 || tank.ammoMg <= 0) return false;
    const spec = getTankSpec(tank.tankType);
    tank.ammoMg--;
    tank.mgCooldown = 60 / Math.max(120, spec.coaxRpm);
    tank.revealTimer = Math.max(tank.revealTimer, 2.2);

    const spread = 0.014;
    const dir = getGunDir(tank.turretYaw + (Math.random() - 0.5) * spread, tank.gunPitch + (Math.random() - 0.5) * spread);
    const muzzleY = tank.pos.y + spec.size.h + spec.size.turretH * 0.45;
    const startX = tank.pos.x + dir.x * 2.2;
    const startY = muzzleY + dir.y * 2.2;
    const startZ = tank.pos.z + dir.z * 2.2;
    const speed = 780;

    this.projectiles.push({
      id: this.nextProjId++,
      kind: 'mg',
      ownerId: tank.id,
      ownerTeam: tank.team,
      ownerType: tank.tankType,
      pos: { x: startX, y: startY, z: startZ },
      vel: { x: dir.x * speed, y: dir.y * speed, z: dir.z * speed },
      startPos: { x: startX, y: startY, z: startZ },
      life: 0.9,
      bounced: false,
    });
    this.emitEvent({ type: 'mgShot', tankId: tank.id, pos: [startX, startY, startZ] });
    return true;
  }

  applyCommanderInjury(target, attackerId, reason = 'shell') {
    if (!this.rules.enableCommanderInjury || !target.alive || !target.hatchOpen || target.commanderInjured) return false;
    target.commanderInjured = true;
    target.hatchOpen = false;
    this.emitEvent({
      type: 'commanderInjured',
      tankId: target.id,
      attackerId,
      reason,
      pos: [target.pos.x, target.pos.y + 3.2, target.pos.z],
    });
    return true;
  }

  applyTrackDamage(target, attackerId, trackDmg = 55) {
    if (!this.rules.enableModuleDamage || !target || !target.alive || target.hp <= 0) return false;
    target.trackHp = Math.max(0, target.trackHp - trackDmg);
    if (target.trackHp <= 0 && target.trackTimer <= 0) {
      target.trackTimer = TRACK_REPAIR_SEC;
      target.speed = 0;
      this.emitEvent({
        type: 'trackBroken',
        tankId: target.id,
        attackerId,
        pos: [target.pos.x, target.pos.y + 0.8, target.pos.z],
      });
      return true;
    }
    return false;
  }

  damageTank(target, attackerId, amount, info = {}) {
    if (!target.alive) return;
    const attacker = this.getTank(attackerId);
    target.hp = Math.max(0, target.hp - amount);
    if (attacker && attacker.id !== target.id) {
      attacker.damageDealt += Math.round(amount);
      target.underFireTimer = 8.0;
    }

    if (this.rules.enableModuleDamage && target.hp > 0) {
      if (info.isTrackHit || (info.ammoType === 'he' && info.trackDmg >= 75)) {
        this.applyTrackDamage(target, attackerId, info.trackDmg || 55);
      }
      if (info.isTurret && info.outcome === 'pen' && !target.turretDamaged && Math.random() < 0.34) {
        target.turretDamaged = true;
        this.emitEvent({
          type: 'moduleDamaged',
          tankId: target.id,
          module: 'turret',
          attackerId,
          pos: [target.pos.x, target.pos.y + 2.5, target.pos.z],
        });
      }
      if (info.zone === 'rear' && info.outcome === 'pen' && !target.engineDamaged && Math.random() < 0.52) {
        target.engineDamaged = true;
        this.emitEvent({
          type: 'moduleDamaged',
          tankId: target.id,
          module: 'engine',
          attackerId,
          pos: [target.pos.x, target.pos.y + 1.8, target.pos.z],
        });
      }
    }

    if (target.hp <= 0) {
      target.alive = false;
      target.respawnTimer = TANK_RESPAWN_SEC;
      target.deaths++;
      if (attacker && attacker.id !== target.id && this.isHostile(attacker, target)) {
        attacker.kills++;
        if (getTankModeSpec(this.rules.gameMode).isTeamMode) {
          this.teamKills[attacker.team] = (this.teamKills[attacker.team] || 0) + 1;
        }
      }
      this.emitEvent({
        type: 'kill',
        tankId: target.id,
        attackerId,
        pos: [target.pos.x, target.pos.y + 1.8, target.pos.z],
      });
    }
  }

  step(inputsByTankId = {}, dt = TANK_SIM_DT) {
    this.tick++;
    this.simTime += dt;
    if (!this.matchEnded) {
      this.matchElapsed += dt;
    }

    // Update smoke clouds
    for (let i = this.smokeClouds.length - 1; i >= 0; i--) {
      this.smokeClouds[i].life -= dt;
      if (this.smokeClouds[i].life <= 0) this.smokeClouds.splice(i, 1);
    }

    // Update tanks
    for (const t of this.tanks) {
      const spec = getTankSpec(t.tankType);
      const inp = inputsByTankId[t.id] || {};
      t.lastInput = inp;
      if (inp.aiViewMode) t.aiViewMode = inp.aiViewMode;
      if (typeof inp.aiViewZoom === 'boolean') t.aiViewZoom = inp.aiViewZoom;
      if (typeof inp.aiLookYaw === 'number') t.aiLookYaw = inp.aiLookYaw;
      if (typeof inp.aiLookPitch === 'number') t.aiLookPitch = inp.aiLookPitch;

      if (!t.alive) {
        t.respawnTimer -= dt;
        if (t.respawnTimer <= 0 && !this.matchEnded) {
          this.respawnTank(t);
        }
        continue;
      }

      if (t.reloadTimer > 0) {
        t.reloadTimer = Math.max(0, t.reloadTimer - dt);
        if (t.reloadTimer <= 0 && t.clipReloading) {
          t.clipReloading = false;
          t.reloadMax = spec.reloadSec;
          t.clipLeft = Math.min(spec.clipSize || 1, t.ammoType === 'he' ? t.ammoHe : t.ammoAp);
        }
      }
      if (t.mgCooldown > 0) t.mgCooldown = Math.max(0, t.mgCooldown - dt);
      if (t.smokeCooldown > 0) t.smokeCooldown = Math.max(0, t.smokeCooldown - dt);
      if (t.recoil > 0) t.recoil = Math.max(0, t.recoil - dt * 3.8);
      if (t.revealTimer > 0) t.revealTimer = Math.max(0, t.revealTimer - dt);
      if (t.underFireTimer > 0) t.underFireTimer = Math.max(0, t.underFireTimer - dt);

      // Track auto-repair (15s)
      if (t.trackTimer > 0) {
        t.trackTimer = Math.max(0, t.trackTimer - dt);
        if (t.trackTimer <= 0) {
          t.trackHp = 100;
          this.emitEvent({ type: 'trackRepaired', tankId: t.id });
        }
      }

      // Edge-triggered actions
      if (inp.toggleHatch) this.toggleHatch(t);
      if (inp.toggleAmmo) {
        t.ammoType = t.ammoType === 'ap' ? 'he' : 'ap';
        if ((spec.clipSize || 1) > 1) {
          t.clipReloading = true;
          t.reloadTimer = Math.max(t.reloadTimer, spec.reloadSec * 0.8);
          t.reloadMax = spec.reloadSec;
          t.clipLeft = 0;
        }
      }
      if (inp.deploySmoke) this.deploySmoke(t);
      if (inp.respawn) {
        this.respawnTank(t);
        continue;
      }

      // Drive physics (heavy WW2 drivetrain: torque curve, coast drag, shift lag, pivot turn, cruise gears)
      const trackBroken = t.trackTimer > 0;
      const engineMult = t.engineDamaged ? 0.5 : 1.0;
      if (t.gearNotch == null) t.gearNotch = 0;
      if (t.driveDir == null) t.driveDir = Math.sign(t.speed);
      if (t.shiftTimer == null) t.shiftTimer = 0;
      if (t.pitchKick == null) t.pitchKick = 0;
      if (t.pitchKickVel == null) t.pitchKickVel = 0;

      if (!trackBroken) {
        if (inp.gearNeutral) t.gearNotch = 0;
        if (typeof inp.gearTarget === 'number' && Number.isFinite(inp.gearTarget)) {
          t.gearNotch = Math.max(-2, Math.min(4, Math.round(inp.gearTarget)));
        }
        if (inp.gearStepUp) t.gearNotch = Math.min(4, t.gearNotch + 1);
        if (inp.gearStepDown) t.gearNotch = Math.max(-2, t.gearNotch - 1);
      } else {
        t.gearNotch = 0;
      }

      const rawThrottle = trackBroken ? 0 : Math.max(-1, Math.min(1, inp.throttle || 0));
      const steer = trackBroken ? 0 : Math.max(-1, Math.min(1, inp.steer || 0));
      t.steerVisual = steer;

      // Manual stick/key overrides cruise gear (opposing input clears cruise gear to N)
      let effThrottle = GEAR_THROTTLE[String(t.gearNotch)] ?? 0;
      if (Math.abs(rawThrottle) > 0.08) {
        if (t.gearNotch !== 0 && Math.sign(rawThrottle) !== Math.sign(t.gearNotch)) {
          t.gearNotch = 0;
        }
        effThrottle = rawThrottle;
      }

      const fwd = getForwardVec2(t.hullYaw);
      const slopeNormal = getTankTerrainNormal(t.pos.x, t.pos.z, this.map);
      const climbSlope = -(fwd.x * slopeNormal.x + fwd.z * slopeNormal.z);
      const slopeMult = climbSlope > 0
        ? Math.max(0.45, 1 - climbSlope * (1.2 - spec.uphillFactor))
        : Math.min(1.18, 1 - climbSlope * 0.25);

      const prevSpeed = t.speed;
      const wantDir = Math.abs(effThrottle) > 0.05 ? Math.sign(effThrottle) : 0;
      const shiftLagSec = this.rules.allowExternalView
        ? (spec.hp >= 500 ? 0.38 : 0.28)
        : (spec.hp >= 500 ? 0.85 : 0.62);

      if (trackBroken) {
        t.speed = 0;
        t.shiftTimer = 0;
        t.pivotTurning = false;
      } else if (t.shiftTimer > 0) {
        // Active forward/reverse gearbox shift lag
        t.speed = 0;
        t.shiftTimer = Math.max(0, t.shiftTimer - dt);
        if (t.shiftTimer <= 0) t.driveDir = wantDir;
      } else if (inp.brake) {
        const decel = spec.brakeDecel * 1.15;
        if (t.speed > 0) t.speed = Math.max(0, t.speed - decel * dt);
        else t.speed = Math.min(0, t.speed + decel * dt);
        if (Math.abs(t.speed) < 0.15) t.speed = 0;
      } else if (wantDir !== 0) {
        // Check if reversing direction requires braking to stop + gear shift lag
        if (t.driveDir !== 0 && wantDir !== t.driveDir && Math.abs(t.speed) >= 0.25) {
          const decel = spec.brakeDecel;
          if (t.speed > 0) t.speed = Math.max(0, t.speed - decel * dt);
          else t.speed = Math.min(0, t.speed + decel * dt);
          if (Math.abs(t.speed) < 0.25) {
            t.speed = 0;
            t.shiftTimer = shiftLagSec;
          }
        } else if (t.driveDir !== 0 && wantDir !== t.driveDir) {
          t.speed = 0;
          t.shiftTimer = shiftLagSec;
        } else {
          t.driveDir = wantDir;
          const maxDirSpd = (wantDir > 0 ? spec.maxSpeedFwd : spec.maxSpeedRev) * engineMult * slopeMult;
          const targetSpeed = wantDir * maxDirSpd * Math.abs(effThrottle);
          const speedRatio = Math.min(1, Math.abs(t.speed) / Math.max(1, maxDirSpd));
          // Non-linear torque curve: punchy low-gear takeoff, heavy taper approaching top speed
          const torqueCurve = Math.max(0.42, 1.25 - 0.65 * speedRatio);
          const accelerating = Math.abs(targetSpeed) > Math.abs(t.speed) && Math.sign(targetSpeed) === Math.sign(t.speed || wantDir);
          const rate = accelerating
            ? spec.accel * engineMult * torqueCurve
            : spec.brakeDecel * 0.72;
          if (t.speed < targetSpeed) t.speed = Math.min(targetSpeed, t.speed + rate * dt);
          else t.speed = Math.max(targetSpeed, t.speed - rate * dt);
          // Mild track scrub when turning under speed
          if (Math.abs(steer) > 0.1 && Math.abs(t.speed) > 0.8) {
            t.speed *= Math.max(0.92, 1 - 0.14 * Math.abs(steer) * dt);
          }
        }
      } else {
        // Heavy rolling coast deceleration
        const coastDecel = 2.6;
        if (t.speed > 0) t.speed = Math.max(0, t.speed - coastDecel * dt);
        else t.speed = Math.min(0, t.speed + coastDecel * dt);
        if (Math.abs(t.speed) < 0.08) {
          t.speed = 0;
          t.driveDir = 0;
        }
      }

      // Zero-speed pivot turn (信地旋回): only when stopped and no throttle is applied
      const maxSpdRef = Math.max(1, spec.maxSpeedFwd);
      const speedRatioNow = Math.min(1, Math.abs(t.speed) / maxSpdRef);
      let hullTurnDelta = 0;
      if (!trackBroken && Math.abs(t.speed) < 0.45 && Math.abs(effThrottle) <= 0.08 && Math.abs(steer) > 0.05) {
        t.pivotTurning = true;
        t.speed = 0;
        hullTurnDelta = -steer * spec.hullTurnRate * 0.92 * (t.engineDamaged ? 0.72 : 1.0) * dt;
      } else {
        t.pivotTurning = false;
        const steerScale = 1 - 0.25 * speedRatioNow;
        hullTurnDelta = -steer * spec.hullTurnRate * steerScale * (trackBroken ? 0 : (t.engineDamaged ? 0.72 : 1.0)) * dt;
      }
      t.hullYaw = wrapAngle(t.hullYaw + hullTurnDelta);
      // Turret turns along with hull unless compensated
      t.turretYaw = wrapAngle(t.turretYaw + hullTurnDelta);
      t.activeGear = computeActiveGear(t, spec, effThrottle);

      // Suspension longitudinal pitch spring (braking nose-dive / accelerating squat)
      const accelActual = (t.speed - prevSpeed) / Math.max(1e-4, dt);
      const targetPitchKick = Math.max(-0.048, Math.min(0.032, accelActual * 0.0055));
      t.pitchKickVel += ((targetPitchKick - t.pitchKick) * 28 - t.pitchKickVel * 7.5) * dt;
      t.pitchKick = Math.max(-0.058, Math.min(0.042, t.pitchKick + t.pitchKickVel * dt));

      const moveFwd = getForwardVec2(t.hullYaw);
      t.pos.x += moveFwd.x * t.speed * dt;
      t.pos.z += moveFwd.z * t.speed * dt;

      const tankRadius = Math.max(spec.size.w, spec.size.l) * 0.42;
      resolveTankBuildingCollision(t.pos, tankRadius, this.buildingStates, (b) => {
        const prof = getBuildingDestructionProfile(b);
        if (prof.ramDestructible && Math.abs(t.speed) >= 2.2) {
          this.damageBuilding(b, prof.maxHp + 10, { cause: 'ram', attackerId: t.id });
          t.speed *= 0.62;
          return true;
        }
        return false;
      }, this.map);
      resolveTankRiverCollision(t.pos, tankRadius, this.map);
      clampToTankBoundary(t.pos, TANK_BOUNDARY);
      t.pos.y = getTankTerrainHeight(t.pos.x, t.pos.z, this.map);

      // Turret rotation & elevation
      const turretMult = t.turretDamaged ? 0.4 : 1.0;
      const maxTurretStep = spec.turretTurnRate * turretMult * dt;
      if (typeof inp.aimYaw === 'number') {
        const diff = wrapAngle(inp.aimYaw - t.turretYaw);
        t.turretYaw = wrapAngle(t.turretYaw + Math.max(-maxTurretStep, Math.min(maxTurretStep, diff)));
      } else {
        const yawInput = Math.max(-1, Math.min(1, inp.turretYawRate || 0));
        t.turretYaw = wrapAngle(t.turretYaw - yawInput * spec.turretTurnRate * turretMult * dt);
      }
      if (spec.casemateYawLimitDeg > 0) {
        const lim = (spec.casemateYawLimitDeg * Math.PI) / 180;
        const rel = wrapAngle(t.turretYaw - t.hullYaw);
        if (Math.abs(rel) > lim) {
          t.turretYaw = wrapAngle(t.hullYaw + Math.sign(rel) * lim);
        }
      }

      const minPitch = (spec.gunDepDeg * Math.PI) / 180;
      const maxPitch = (spec.gunElevDeg * Math.PI) / 180;
      const maxPitchStep = spec.gunTurnRate * dt;
      if (typeof inp.aimPitch === 'number') {
        const tgt = Math.max(minPitch, Math.min(maxPitch, inp.aimPitch));
        const diff = tgt - t.gunPitch;
        t.gunPitch = Math.max(minPitch, Math.min(maxPitch, t.gunPitch + Math.max(-maxPitchStep, Math.min(maxPitchStep, diff))));
      } else {
        const pitchInput = Math.max(-1, Math.min(1, inp.gunPitchRate || 0));
        t.gunPitch = Math.max(minPitch, Math.min(maxPitch, t.gunPitch + pitchInput * spec.gunTurnRate * dt));
      }

      // Base repair (HP + persistent turret/engine/commander + ammo)
      const isFfa = !getTankModeSpec(this.rules.gameMode).isTeamMode;
      const inOwnBase = this.map.repairBases.some(
        (b) => (isFfa || b.team === t.team) && Math.hypot(t.pos.x - b.x, t.pos.z - b.z) <= b.radius
      );
      const needsRepair =
        t.hp < t.maxHp ||
        t.turretDamaged ||
        t.engineDamaged ||
        t.commanderInjured ||
        t.trackTimer > 0 ||
        t.ammoAp < spec.ammoAp ||
        t.ammoHe < spec.ammoHe ||
        t.smokeCharges < spec.smokeCharges;
      if (inOwnBase && Math.abs(t.speed) < 1.8 && needsRepair) {
        t.repairing = true;
        t.repairProgress += dt / BASE_REPAIR_SEC;
        if (t.repairProgress >= 1) {
          t.repairProgress = 0;
          t.repairing = false;
          t.hp = t.maxHp;
          t.trackTimer = 0;
          t.trackHp = 100;
          t.turretDamaged = false;
          t.engineDamaged = false;
          t.commanderInjured = false;
          t.ammoAp = spec.ammoAp;
          t.ammoHe = spec.ammoHe;
          t.ammoMg = spec.ammoMg;
          t.clipLeft = spec.clipSize || 1;
          t.clipReloading = false;
          t.reloadMax = spec.reloadSec;
          t.smokeCharges = spec.smokeCharges;
          this.emitEvent({ type: 'repaired', tankId: t.id });
        }
      } else {
        t.repairing = false;
        t.repairProgress = Math.max(0, t.repairProgress - dt * 0.5);
      }

      // Firing
      if (!this.matchEnded) {
        if (inp.fireMain) this.fireMainGun(t, Boolean(inp.isGunnerZoomed));
        // 同軸機銃は戦車戦では効果がなかったため廃止（将来の歩兵戦流用向けに fireCoaxMg を保持）
        // if (inp.fireMg) this.fireCoaxMg(t);
      }
    }

    // Tank-to-tank separation
    for (let i = 0; i < this.tanks.length; i++) {
      const a = this.tanks[i];
      if (!a.alive) continue;
      for (let j = i + 1; j < this.tanks.length; j++) {
        const b = this.tanks[j];
        if (!b.alive) continue;
        const dx = b.pos.x - a.pos.x;
        const dz = b.pos.z - a.pos.z;
        const d = Math.hypot(dx, dz);
        const minD = 5.4;
        if (d < minD && d > 1e-4) {
          const push = (minD - d) * 0.5;
          const nx = dx / d;
          const nz = dz / d;
          a.pos.x -= nx * push;
          a.pos.z -= nz * push;
          b.pos.x += nx * push;
          b.pos.z += nz * push;
          clampToTankBoundary(a.pos, TANK_BOUNDARY);
          clampToTankBoundary(b.pos, TANK_BOUNDARY);
        }
      }
    }

    this._stepProjectiles(dt);
    this._stepSpotting();
    this._stepObjectives(dt);
    this._checkMatchEnd();
  }

  _stepProjectiles(dt) {
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i];
      p.life -= dt;
      if (p.life <= 0) {
        this.projectiles.splice(i, 1);
        continue;
      }

      const prev = { x: p.pos.x, y: p.pos.y, z: p.pos.z };
      p.vel.y -= GRAVITY * (p.kind === 'mg' ? 0.65 : 1.0) * dt;
      p.pos.x += p.vel.x * dt;
      p.pos.y += p.vel.y * dt;
      p.pos.z += p.vel.z * dt;

      // Exact swept 3D OBB raycast across all alive hostile tanks (no shell tunneling!)
      let hitSomething = false;
      const attacker = this.getTank(p.ownerId);
      const attackerSpec = getTankSpec(p.ownerType);

      if (!p.bounced) {
        let bestHit = null;
        let bestTarget = null;
        for (const t of this.tanks) {
          if (!t.alive || t.id === p.ownerId) continue;
          if (attacker && !this.isHostile(attacker, t)) continue;
          const h = raycastTankHit(prev, p.pos, t);
          if (h && (!bestHit || h.t < bestHit.t)) {
            bestHit = h;
            bestTarget = t;
          }
        }

        if (bestHit && bestTarget && !raycastTankCover(prev, bestHit.impactPos, this.buildingStates, this.map)) {
          hitSomething = true;
          const t = bestTarget;
          const tSpec = getTankSpec(t.tankType);
          const ip = bestHit.impactPos;
          if (p.kind === 'mg') {
            // Coax MG: threatens exposed commander & thin armor
            if (t.hatchOpen && (bestHit.isTurret || ip.y > t.pos.y + tSpec.size.h + tSpec.size.turretH * 0.55)) {
              this.applyCommanderInjury(t, p.ownerId, 'mg');
            } else if (tSpec.armor.side <= 28) {
              this.damageTank(t, p.ownerId, 2, { ammoType: 'mg' });
            }
            this.emitEvent({ type: 'hit', kind: 'mg', pos: [ip.x, ip.y, ip.z], tankId: t.id, attackerId: p.ownerId });
          } else {
            const distM = Math.hypot(ip.x - p.startPos.x, ip.z - p.startPos.z);
            const res = evaluateArmorHit({
              attackerSpec,
              ammoType: p.kind,
              target: t,
              impactPos: ip,
              incomingDir: p.vel,
              distM,
              hitFace: bestHit.face,
              hitIsTurret: bestHit.isTurret,
            });
            if (attacker) attacker.shotsHit++;

            if (res.outcome === 'ricochet') {
              if (attacker) attacker.ricochetsDealt++;
              t.underFireTimer = 8.0;
              if (this.rules.enableModuleDamage && res.isTrackHit && t.alive) {
                this.applyTrackDamage(t, p.ownerId, Math.max(45, Math.round((attackerSpec.heTrackDmg || 65) * 0.72)));
              }
              // Spawn bouncing tracer spark
              const vLen = Math.hypot(p.vel.x, p.vel.y, p.vel.z) || 1;
              const vx = p.vel.x / vLen;
              const vy = p.vel.y / vLen;
              const vz = p.vel.z / vLen;
              const n = res.outwardNormal;
              const dot = vx * n.x + vy * n.y + vz * n.z;
              const rx = vx - 2 * dot * n.x;
              const ry = Math.max(0.2, vy - 2 * dot * n.y);
              const rz = vz - 2 * dot * n.z;
              this.projectiles.push({
                id: this.nextProjId++,
                kind: 'ricochet',
                ownerId: p.ownerId,
                ownerTeam: p.ownerTeam,
                ownerType: p.ownerType,
                pos: { x: ip.x, y: ip.y, z: ip.z },
                vel: { x: rx * 180, y: ry * 180, z: rz * 180 },
                startPos: { x: ip.x, y: ip.y, z: ip.z },
                life: 0.45,
                bounced: true,
              });
              this.emitEvent({
                type: 'ricochet',
                tankId: t.id,
                attackerId: p.ownerId,
                zone: res.zone,
                pos: [ip.x, ip.y, ip.z],
                angleDeg: res.impactAngleDeg,
              });
            } else {
              this.damageTank(t, p.ownerId, res.damage, {
                ammoType: p.kind,
                outcome: res.outcome,
                zone: res.zone,
                isTurret: res.isTurret,
                isTrackHit: res.isTrackHit,
                trackDmg: p.kind === 'he' ? attackerSpec.heTrackDmg : 55,
              });
              if (p.kind === 'he' && t.hatchOpen) {
                this.applyCommanderInjury(t, p.ownerId, 'he');
              }
              this.emitEvent({
                type: 'penetration',
                outcome: res.outcome,
                ammoType: p.kind,
                damage: res.damage,
                zone: res.zone,
                tankId: t.id,
                attackerId: p.ownerId,
                pos: [ip.x, ip.y, ip.z],
              });
            }
          }
        }
      }

      if (hitSomething) {
        this.projectiles.splice(i, 1);
        continue;
      }

      // Terrain / building impact
      const groundY = getTankTerrainHeight(p.pos.x, p.pos.z, this.map);
      const hitCover = raycastTankCover(prev, p.pos, this.buildingStates, this.map);
      if (p.pos.y <= groundY || hitCover) {
        if (hitCover?.kind === 'building' && hitCover.building && p.kind !== 'mg' && p.kind !== 'ricochet') {
          const isAuto = (attackerSpec?.clipSize || 1) > 1;
          const bDmg = p.kind === 'he'
            ? (isAuto ? 32 : Math.max(135, Math.round((attackerSpec?.heDamage || 95) * 2.15)))
            : (isAuto ? 18 : Math.max(55, Math.round((attackerSpec?.apDamage || 110) * 0.62)));
          this.damageBuilding(hitCover.building, bDmg, {
            cause: 'shell',
            attackerId: p.ownerId,
            impactPos: [p.pos.x, Math.max(groundY, p.pos.y), p.pos.z],
          });
        }
        if (p.kind === 'he') {
          this._applyHeSplash(p, attacker, attackerSpec, hitCover?.building?.id || null);
        }
        if (p.kind !== 'mg' && p.kind !== 'ricochet') {
          this.emitEvent({ type: 'groundHit', kind: p.kind, pos: [p.pos.x, Math.max(groundY, p.pos.y), p.pos.z] });
        }
        this.projectiles.splice(i, 1);
      }
    }
  }

  damageBuilding(building, damage, opts = {}) {
    if (!building) return null;
    const profile = getBuildingDestructionProfile(building);
    if (!profile.destructible) return null;
    let entry = this.buildingStates.get(building.id);
    if (!entry) {
      entry = { hp: profile.maxHp, maxHp: profile.maxHp, state: 0 };
    }
    if (entry.state >= 2) return entry;
    const prevState = entry.state;
    entry.hp = Math.max(0, entry.hp - Math.max(0, damage));
    entry.state = entry.hp <= 0 ? 2 : (profile.hasHalfStage && entry.hp <= profile.maxHp * 0.5 ? 1 : 0);
    this.buildingStates.set(building.id, entry);

    const gy = getTankGroundOnlyHeight(building.x, building.z, this.map);
    const pos = opts.impactPos || [building.x, gy + Math.min(building.h * 0.45, 3.5), building.z];
    if (entry.state === 2) {
      this.emitEvent({
        type: 'buildingCollapse',
        id: building.id,
        kind: building.kind,
        state: 2,
        cause: opts.cause || 'shell',
        pos: [building.x, gy + Math.min(building.h * 0.35, 3.0), building.z],
        w: building.w,
        d: building.d,
        h: building.h,
        attackerId: opts.attackerId ?? null,
      });
    } else if (damage > 0) {
      this.emitEvent({
        type: 'buildingDamage',
        id: building.id,
        kind: building.kind,
        state: entry.state,
        transitioned: entry.state !== prevState,
        pos,
        w: building.w,
        d: building.d,
        h: building.h,
        attackerId: opts.attackerId ?? null,
      });
    }
    return entry;
  }

  _applyHeSplash(proj, attacker, attackerSpec, excludeBuildingId = null) {
    const splashR = attackerSpec.heSplashM || 5.5;
    for (const t of this.tanks) {
      if (!t.alive || t.id === proj.ownerId) continue;
      if (attacker && !this.isHostile(attacker, t)) continue;
      const d = Math.hypot(t.pos.x - proj.pos.x, t.pos.z - proj.pos.z);
      if (d <= splashR + 2.5) {
        const falloff = Math.max(0.25, 1 - d / (splashR + 3.0));
        this.damageTank(t, proj.ownerId, Math.round(attackerSpec.heDamage * 0.55 * falloff), {
          ammoType: 'he',
          outcome: 'explode',
          isTrackHit: true,
          trackDmg: Math.round(attackerSpec.heTrackDmg * falloff),
        });
        if (t.hatchOpen && d <= splashR + 1.5) {
          this.applyCommanderInjury(t, proj.ownerId, 'he');
        }
      }
    }
    // HE blast splash damages nearby destructible buildings & obstacles
    const bSplashR = splashR + 4.5;
    const baseSplashDmg = Math.max(60, Math.round((attackerSpec?.heDamage || 95) * 2.15 * 0.55));
    for (const b of this.map.buildings) {
      if (b.id === excludeBuildingId) continue;
      if (getBuildingStateLevel(this.buildingStates, b.id) >= 2) continue;
      const dx = Math.max(0, Math.abs(proj.pos.x - b.x) - b.w * 0.5);
      const dz = Math.max(0, Math.abs(proj.pos.z - b.z) - b.d * 0.5);
      const distEdge = Math.hypot(dx, dz);
      if (distEdge <= bSplashR) {
        const falloff = Math.max(0.25, 1 - distEdge / (bSplashR + 0.5));
        this.damageBuilding(b, Math.round(baseSplashDmg * falloff), {
          cause: 'splash',
          attackerId: proj.ownerId,
        });
      }
    }
  }

  _stepSpotting() {
    this.spottedByTeam.blue.clear();
    this.spottedByTeam.red.clear();
    this.spottedByTank.clear();
    for (const viewer of this.tanks) {
      const seen = new Set();
      this.spottedByTank.set(viewer.id, seen);
      if (!viewer.alive) continue;
      const viewRange = viewer.lastInput?.isBinoculars && viewer.hatchOpen
        ? 850
        : viewer.hatchOpen
          ? 700
          : 520;
      const vp = { x: viewer.pos.x, y: viewer.pos.y + (viewer.hatchOpen ? 3.4 : 2.6), z: viewer.pos.z };
      for (const target of this.tanks) {
        if (!target.alive || !this.isHostile(viewer, target)) continue;
        if (this.rules.alwaysSpotEnemies) {
          seen.add(target.id);
          this.spottedByTeam[viewer.team]?.add(target.id);
          continue;
        }
        const d = Math.hypot(target.pos.x - viewer.pos.x, target.pos.z - viewer.pos.z);
        if (target.revealTimer > 0 && d <= 950) {
          seen.add(target.id);
          this.spottedByTeam[viewer.team]?.add(target.id);
          continue;
        }
        if (d > viewRange) continue;
        const tp = { x: target.pos.x, y: target.pos.y + 2.2, z: target.pos.z };
        if (hasTankLineOfSight(vp, tp, this.smokeClouds, this.buildingStates, this.map)) {
          seen.add(target.id);
          this.spottedByTeam[viewer.team]?.add(target.id);
        }
      }
    }
  }

  _stepObjectives(dt) {
    const mode = getTankModeSpec(this.rules.gameMode);
    if (!mode.hasCapZones || this.matchEnded) return;

    let blueZones = 0;
    let redZones = 0;
    for (const cz of this.capZones) {
      let bCnt = 0;
      let rCnt = 0;
      for (const t of this.tanks) {
        if (!t.alive) continue;
        if (Math.hypot(t.pos.x - cz.x, t.pos.z - cz.z) <= cz.radius) {
          if (t.team === 'blue') bCnt++;
          else rCnt++;
        }
      }
      cz.contested = bCnt > 0 && rCnt > 0;
      if (!cz.contested) {
        if (bCnt > 0) {
          cz.progress = Math.min(100, cz.progress + (18 + bCnt * 6) * dt);
          if (cz.progress >= 100 && cz.owner !== 'blue') {
            cz.owner = 'blue';
            for (const t of this.tanks) {
              if (t.alive && t.team === 'blue' && Math.hypot(t.pos.x - cz.x, t.pos.z - cz.z) <= cz.radius) {
                t.captures++;
              }
            }
            this.emitEvent({ type: 'capCaptured', capId: cz.id, team: 'blue' });
          }
        } else if (rCnt > 0) {
          cz.progress = Math.max(-100, cz.progress - (18 + rCnt * 6) * dt);
          if (cz.progress <= -100 && cz.owner !== 'red') {
            cz.owner = 'red';
            for (const t of this.tanks) {
              if (t.alive && t.team === 'red' && Math.hypot(t.pos.x - cz.x, t.pos.z - cz.z) <= cz.radius) {
                t.captures++;
              }
            }
            this.emitEvent({ type: 'capCaptured', capId: cz.id, team: 'red' });
          }
        }
      }
      if (cz.owner === 'blue') blueZones++;
      else if (cz.owner === 'red') redZones++;
    }

    if (blueZones > 0) this.conquestScore.blue += blueZones * 2.2 * dt;
    if (redZones > 0) this.conquestScore.red += redZones * 2.2 * dt;
  }

  _checkMatchEnd() {
    if (this.matchEnded) return;
    const mode = getTankModeSpec(this.rules.gameMode);
    let endReason = null;

    if (mode.hasCapZones) {
      const target = this.rules.conquestTarget || 400;
      if (this.conquestScore.blue >= target || this.conquestScore.red >= target) {
        endReason = 'conquest_limit';
      }
    } else if (mode.isTeamMode) {
      const limit = this.rules.killLimit || 0;
      if (limit > 0 && (this.teamKills.blue >= limit || this.teamKills.red >= limit)) {
        endReason = 'kill_limit';
      }
    } else {
      const limit = this.rules.killLimit || 0;
      if (limit > 0 && this.tanks.some((t) => t.kills >= limit)) {
        endReason = 'kill_limit';
      }
    }

    if (!endReason && this.rules.matchTimeSec > 0 && this.matchElapsed >= this.rules.matchTimeSec) {
      endReason = 'time';
    }

    if (endReason) {
      this.matchEnded = true;
      this.matchResult = this.buildMatchResult(endReason);
      this.emitEvent({ type: 'matchEnded', result: this.matchResult });
    }
  }

  buildMatchResult(endReason) {
    const mode = getTankModeSpec(this.rules.gameMode);
    let winner = 'DRAW';
    if (mode.hasCapZones) {
      const b = Math.round(this.conquestScore.blue);
      const r = Math.round(this.conquestScore.red);
      if (b > r) winner = 'blue';
      else if (r > b) winner = 'red';
    } else if (mode.isTeamMode) {
      if (this.teamKills.blue > this.teamKills.red) winner = 'blue';
      else if (this.teamKills.red > this.teamKills.blue) winner = 'red';
    } else {
      const sorted = this.tanks.slice().sort((a, b) => b.kills - a.kills || b.damageDealt - a.damageDealt);
      if (sorted[0] && (!sorted[1] || sorted[0].kills > sorted[1].kills || sorted[0].damageDealt > sorted[1].damageDealt)) {
        winner = sorted[0].name;
      }
    }

    const players = this.tanks.map((t) => ({
      id: t.id,
      name: t.name,
      team: t.team,
      controller: t.controller,
      tankType: t.tankType,
      kills: t.kills,
      deaths: t.deaths,
      damageDealt: t.damageDealt,
      ricochetsDealt: t.ricochetsDealt,
      captures: t.captures,
      shotsFired: t.shotsFired,
      shotsHit: t.shotsHit,
      accuracy: t.shotsFired > 0 ? (t.shotsHit / t.shotsFired) * 100 : 0,
      score: t.kills * 100 + t.captures * 80 + Math.round(t.damageDealt * 0.25),
    })).sort((a, b) => b.score - a.score || b.kills - a.kills);

    return {
      modeId: mode.id,
      modeName: mode.name,
      winnerType: mode.isTeamMode ? 'team' : 'solo',
      winner,
      endReason,
      elapsedSec: Math.floor(this.matchElapsed),
      teams: {
        blue: mode.hasCapZones ? Math.round(this.conquestScore.blue) : this.teamKills.blue,
        red: mode.hasCapZones ? Math.round(this.conquestScore.red) : this.teamKills.red,
      },
      mvpId: players[0]?.id ?? null,
      players,
    };
  }

  endMatch(endReason = 'host_ended') {
    if (this.matchEnded && this.matchResult) return this.matchResult;
    this.matchEnded = true;
    this.matchResult = this.buildMatchResult(endReason);
    this.emitEvent({ type: 'matchEnded', result: this.matchResult });
    return this.matchResult;
  }

  consumeSnapshot() {
    const events = this.events;
    this.events = [];
    const mode = getTankModeSpec(this.rules.gameMode);
    const buildingStates = {};
    for (const [id, st] of this.buildingStates.entries()) {
      if (st.state > 0) buildingStates[id] = st.state;
    }
    return {
      type: 'tankState',
      tick: this.tick,
      t: Number(this.simTime.toFixed(3)),
      mapId: this.mapId,
      mapName: this.map.name,
      rules: { ...this.rules },
      buildingStates,
      mode: {
        id: mode.id,
        name: mode.name,
        shortName: mode.shortName,
        isTeamMode: mode.isTeamMode,
        hasCapZones: mode.hasCapZones,
      },
      teams: {
        blueKills: this.teamKills.blue,
        redKills: this.teamKills.red,
        blueScore: Math.round(this.conquestScore.blue),
        redScore: Math.round(this.conquestScore.red),
      },
      match: {
        elapsedSec: Math.floor(this.matchElapsed),
        remainingSec: this.rules.matchTimeSec > 0
          ? Math.max(0, Math.ceil(this.rules.matchTimeSec - this.matchElapsed))
          : null,
        ended: this.matchEnded,
        result: this.matchResult,
      },
      capZones: this.capZones.map((c) => ({
        id: c.id,
        name: c.name,
        x: c.x,
        z: c.z,
        radius: c.radius,
        owner: c.owner,
        progress: Math.round(c.progress),
        contested: c.contested,
      })),
      spottedByTeam: {
        blue: Array.from(this.spottedByTeam.blue),
        red: Array.from(this.spottedByTeam.red),
      },
      tanks: this.tanks.map((t) => ({
        id: t.id,
        name: t.name,
        team: t.team,
        controller: t.controller,
        tankType: t.tankType,
        alive: t.alive,
        respawnTimer: Number(Math.max(0, t.respawnTimer).toFixed(1)),
        hp: Math.round(t.hp),
        maxHp: t.maxHp,
        pos: [Number(t.pos.x.toFixed(2)), Number(t.pos.y.toFixed(2)), Number(t.pos.z.toFixed(2))],
        hullYaw: Number(t.hullYaw.toFixed(4)),
        turretYaw: Number(t.turretYaw.toFixed(4)),
        gunPitch: Number(t.gunPitch.toFixed(4)),
        speed: Number(t.speed.toFixed(2)),
        gearNotch: t.gearNotch || 0,
        activeGear: t.activeGear || 0,
        shifting: (t.shiftTimer || 0) > 0,
        shiftTimer: Number((t.shiftTimer || 0).toFixed(2)),
        pivotTurning: Boolean(t.pivotTurning),
        pitchKick: Number((t.pitchKick || 0).toFixed(4)),
        ammoType: t.ammoType,
        ammoAp: t.ammoAp,
        ammoHe: t.ammoHe,
        ammoMg: t.ammoMg,
        clipLeft: t.clipLeft ?? (getTankSpec(t.tankType).clipSize || 1),
        clipSize: getTankSpec(t.tankType).clipSize || 1,
        clipReloading: Boolean(t.clipReloading),
        reloadTimer: Number(t.reloadTimer.toFixed(2)),
        reloadMax: Number((t.reloadMax || getTankSpec(t.tankType).reloadSec).toFixed(2)),
        smokeCharges: t.smokeCharges,
        smokeCooldown: Number(t.smokeCooldown.toFixed(1)),
        recoil: Number(t.recoil.toFixed(2)),
        trackTimer: Number(t.trackTimer.toFixed(1)),
        trackHp: Math.round(t.trackHp),
        turretDamaged: t.turretDamaged,
        engineDamaged: t.engineDamaged,
        commanderInjured: t.commanderInjured,
        hatchOpen: t.hatchOpen,
        repairing: t.repairing,
        repairProgress: Number(t.repairProgress.toFixed(2)),
        kills: t.kills,
        deaths: t.deaths,
        damageDealt: t.damageDealt,
        captures: t.captures,
        aiViewMode: t.aiViewMode || null,
        aiViewZoom: Boolean(t.aiViewZoom),
        aiLookYaw: typeof t.aiLookYaw === 'number' ? Number(t.aiLookYaw.toFixed(4)) : null,
        aiLookPitch: typeof t.aiLookPitch === 'number' ? Number(t.aiLookPitch.toFixed(4)) : 0,
      })),
      projectiles: this.projectiles.map((p) => ({
        id: p.id,
        k: p.kind,
        p: [Number(p.pos.x.toFixed(1)), Number(p.pos.y.toFixed(1)), Number(p.pos.z.toFixed(1))],
        v: [Number(p.vel.x.toFixed(1)), Number(p.vel.y.toFixed(1)), Number(p.vel.z.toFixed(1))],
      })),
      smokeClouds: this.smokeClouds.map((s) => ({
        x: Number(s.x.toFixed(1)),
        y: Number(s.y.toFixed(1)),
        z: Number(s.z.toFixed(1)),
        r: s.radius,
        a: Number(Math.max(0, Math.min(1, s.life / 3.0)).toFixed(2)),
      })),
      events,
    };
  }
}

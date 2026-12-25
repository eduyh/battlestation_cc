// Game mode state, scoring, objective geometry, and AI guidance for non-dogfight modes.
import { getAircraftSpec } from '../../shared/aircraftTypes.js';
import { getGameModeSpec } from '../../shared/gameModes.js';
import {
  ISLANDS,
  SEAPLANE_ZONES,
  getRunwaySurfaceAt,
  getSeaplaneZoneAt,
  getTerrainHeight,
} from '../../shared/terrainMath.js';
import { AIRCRAFT_CONFIG as CFG, GRAVITY } from './constants.js';
import { Quat, Vec3, clamp, pointToSegmentDistanceSq } from './math.js';

const SCRAMBLE_BALLOON_COUNT = 20;

// B-29 Superfortress heavy bomber local hitboxes (+X right, +Y up, -Z forward)
// Weakspots checked first so aiming at engines (1.55x) or nose (1.45x) isn't swallowed by armored hull/wings (0.40-0.45x)
const B29_HITBOXES = [
  { name: 'engine_ol', offset: { x: -13.2, y: -0.3, z: -1.5 }, radius: 4.6, damageMul: 1.55, engIdx: 0 },
  { name: 'engine_il', offset: { x: -6.8, y: -0.3, z: -2.8 }, radius: 4.6, damageMul: 1.55, engIdx: 1 },
  { name: 'engine_ir', offset: { x: 6.8, y: -0.3, z: -2.8 }, radius: 4.6, damageMul: 1.55, engIdx: 2 },
  { name: 'engine_or', offset: { x: 13.2, y: -0.3, z: -1.5 }, radius: 4.6, damageMul: 1.55, engIdx: 3 },
  { name: 'nose', offset: { x: 0, y: 0, z: -10.5 }, radius: 5.2, damageMul: 1.45 },
  { name: 'fuselage', offset: { x: 0, y: 0.2, z: 0 }, radius: 5.8, damageMul: 0.45 },
  { name: 'tail', offset: { x: 0, y: 1.0, z: 11.5 }, radius: 5.0, damageMul: 0.45 },
  { name: 'wing_l', offset: { x: -18.5, y: 0.3, z: 0.2 }, radius: 4.8, damageMul: 0.40 },
  { name: 'wing_r', offset: { x: 18.5, y: 0.3, z: 0.2 }, radius: 4.8, damageMul: 0.40 },
];

// 3 defensive turrets (dorsal, ventral, tail) — high accuracy & crisp tracking while preserving nose blind spot
const B29_TURRETS = [
  { offset: { x: 0, y: 2.8, z: -2.5 }, minLocalY: -0.15, maxLocalY: 1.0, minLocalZ: -0.48, range: 720, interval: 0.20, damage: 6.5, spread: 0.016 },
  { offset: { x: 0, y: -2.4, z: 3.0 }, minLocalY: -1.0, maxLocalY: 0.20, minLocalZ: -0.48, range: 700, interval: 0.22, damage: 6.5, spread: 0.018 },
  { offset: { x: 0, y: 1.0, z: 15.2 }, minLocalY: -0.80, maxLocalY: 0.80, minLocalZ: 0.25, range: 750, interval: 0.16, damage: 7.5, spread: 0.014 },
];
const B29_TURRET_BURST_SEC = 2.6;
const B29_TURRET_COOLDOWN_SEC = 1.8;

// 3-plane non-overlapping single-file B-29 column around Mt. Kurogane orbit (0.65 rad ≈ 1,149m chord > 750m turret range)
// Lead Flagship (#1) uses #3-tier strength; trailing #2 & #3 use #4-tier strength
const B29_COLUMN_SPECS = [
  { id: 1, label: 'B-29 #1 旗艦', angleOffset: 0, radialOffset: 0, altOffset: 0, hpMul: 1.20, turretDmgMul: 0.92, turretIntMul: 1.12, turretSpreadMul: 1.15, isFlagship: true },
  { id: 2, label: 'B-29 #2', angleOffset: -0.65, radialOffset: 0, altOffset: 0, hpMul: 1.00, turretDmgMul: 0.85, turretIntMul: 1.25, turretSpreadMul: 1.30, isFlagship: false },
  { id: 3, label: 'B-29 #3', angleOffset: -1.30, radialOffset: 0, altOffset: 0, hpMul: 1.00, turretDmgMul: 0.85, turretIntMul: 1.25, turretSpreadMul: 1.30, isFlagship: false },
];

function isScrambleMode(id) {
  return id === 'balloon' || id === 'balloon_low';
}

const LANDING_LEGS_LAND = ['airfield_east', 'airfield_south'];
const LANDING_LEGS_SEA = ['seaplane_east', 'seaplane_south'];

export class ModeManager {
  constructor(world) {
    this.world = world;
    this.balloons = [];
    this.kingId = null;
    this.bosses = [];
    this.formationAngle = Math.PI * 0.25;
    this._nextBalloonId = 1;
    /** @type {Map<number, any>} */
    this.playerStates = new Map();
    this.reset();
  }

  get boss() {
    return this.bosses.find((b) => b.alive) || this.bosses[0] || null;
  }

  get modeId() {
    return this.world.rules?.gameMode || 'dogfight';
  }

  get spec() {
    return getGameModeSpec(this.modeId);
  }

  hasInfiniteAmmo(ac) {
    return this.modeId === 'king_hunt' && Boolean(ac) && ac.id === this.kingId;
  }

  _ensurePlayerState(ac) {
    let ps = this.playerStates.get(ac.id);
    if (!ps) {
      ps = this._createPlayerState(ac);
      this.playerStates.set(ac.id, ps);
    }
    return ps;
  }

  _createPlayerState(ac) {
    const id = this.modeId;
    if (isScrambleMode(id)) {
      return { score: 0, popped: 0 };
    }
    if (id === 'king_hunt') {
      return { score: 0, kingTime: 0, kingKills: 0 };
    }
    if (id === 'boss_b29') {
      return { score: 0, bossDamage: 0, isFinisher: false };
    }
    if (id === 'landing_challenge') {
      return {
        score: 0,
        progress: 0,
        total: 2,
        leg: 0,
        airborneSinceStart: false,
        prevOnGround: Boolean(ac.onGround),
        touchdownSample: null,
        grades: [],
        lastGrade: null,
        finishTime: null,
      };
    }
    return { score: 0 };
  }

  _pickFallbackKing(excludeId = null) {
    const list = this.world.aircraft || [];
    if (list.length === 0) return null;
    const aliveOthers = list.filter((a) => a.id !== excludeId && a.alive && !a.rtbMode);
    if (aliveOthers.length > 0) {
      return aliveOthers[Math.floor(Math.random() * aliveOthers.length)].id;
    }
    const others = list.filter((a) => a.id !== excludeId);
    if (others.length > 0) {
      return others[Math.floor(Math.random() * others.length)].id;
    }
    return list[0].id;
  }

  _spawnScrambleBalloon(isLow, avoidPos = null, existing = this.balloons) {
    let bestCandidate = null;
    let bestMinDistSq = -1;

    for (let attempt = 0; attempt < 40; attempt++) {
      const angle = Math.random() * Math.PI * 2;
      const dist = 350 + Math.random() * 2300;
      const x = Math.cos(angle) * dist;
      const z = Math.sin(angle) * dist;

      if (getRunwaySurfaceAt(x, z)) continue;
      const terrainH = getTerrainHeight(x, z);
      if (isLow && terrainH > 120) continue;

      if (avoidPos) {
        const adx = x - avoidPos.x;
        const adz = z - avoidPos.z;
        if (adx * adx + adz * adz < 320 * 320) continue;
      }

      let minDistSq = Infinity;
      let tooClose = false;
      for (let i = 0; i < existing.length; i++) {
        const other = existing[i];
        if (!other || !other.alive) continue;
        const dx = x - other.pos.x;
        const dz = z - other.pos.z;
        const dSq = dx * dx + dz * dz;
        if (dSq < minDistSq) minDistSq = dSq;
        if (dSq < 260 * 260) {
          tooClose = true;
          break;
        }
      }

      if (minDistSq > bestMinDistSq) {
        bestMinDistSq = minDistSq;
        bestCandidate = { x, z, terrainH };
      }
      if (!tooClose) {
        const y = isLow
          ? terrainH + 15 + Math.random() * 85
          : terrainH + 140 + Math.random() * 320;
        return {
          id: this._nextBalloonId++,
          order: 0,
          team: isLow ? 'low' : 'scramble',
          r: isLow ? 13 : 17,
          pos: { x, y, z },
          alive: true,
        };
      }
    }

    const chosen = bestCandidate || { x: 1400, z: -1400, terrainH: getTerrainHeight(1400, -1400) };
    const y = isLow
      ? chosen.terrainH + 15 + Math.random() * 85
      : chosen.terrainH + 140 + Math.random() * 320;
    return {
      id: this._nextBalloonId++,
      order: 0,
      team: isLow ? 'low' : 'scramble',
      r: isLow ? 13 : 17,
      pos: { x: chosen.x, y, z: chosen.z },
      alive: true,
    };
  }

  _updateFormationPoses() {
    if (this.bosses.length === 0) return;
    const rBase = 1800;
    const speed = 76;
    const baseAlt = 580;
    const omega = speed / rBase;

    for (let i = 0; i < this.bosses.length; i++) {
      const b = this.bosses[i];
      const a = this.formationAngle + (b.angleOffset || 0);
      const r = rBase + (b.radialOffset || 0);
      const tangSpeed = omega * r;
      const pos = {
        x: Math.cos(a) * r,
        y: baseAlt + (b.altOffset || 0) + Math.sin(a * 2) * 16,
        z: Math.sin(a) * r,
      };
      const vel = {
        x: -Math.sin(a) * tangSpeed,
        y: Math.cos(a * 2) * 16 * 2 * omega,
        z: Math.cos(a) * tangSpeed,
      };
      // Forward is local -Z; orbit increases angle clockwise from +Y so inward bank is right (-Z roll)
      const yaw = Math.atan2(-vel.x, -vel.z);
      const qYaw = Quat.fromAxisAngle({ x: 0, y: 1, z: 0 }, yaw);
      const qRoll = Quat.fromAxisAngle({ x: 0, y: 0, z: 1 }, -0.25);
      b.pos = pos;
      b.vel = vel;
      b.quat = Quat.normalize(Quat.multiply(qYaw, qRoll));
    }
  }

  getBossRespawnPose(ac) {
    let b = null;
    for (let i = this.bosses.length - 1; i >= 0; i--) {
      if (this.bosses[i].alive) {
        b = this.bosses[i];
        break;
      }
    }
    if (!b) b = this.bosses[this.bosses.length - 1] || null;
    const acId = ac?.id || 1;
    if (!b) {
      return { pos: Vec3.create(1200, 620, 1200), headingRad: Math.PI * 0.25 };
    }
    const baseAng = Math.atan2(b.pos.z, b.pos.x);
    // Position on outer-rear quarter behind the rear-most bomber (decreasing orbit angle)
    const outAng = baseAng - 0.45 - (acId - 1) * 0.08;
    const standoff = 1300;
    let sx = b.pos.x + Math.cos(outAng) * standoff;
    let sz = b.pos.z + Math.sin(outAng) * standoff;
    const distC = Math.hypot(sx, sz);
    if (distC > 3400) {
      sx = (sx / distC) * 3400;
      sz = (sz / distC) * 3400;
    }
    const dx = b.pos.x - sx;
    const dz = b.pos.z - sz;
    const headingRad = Math.atan2(-dx, -dz);
    return {
      pos: Vec3.create(sx, 660, sz),
      headingRad,
    };
  }

  reset() {
    this.playerStates.clear();
    this._nextBalloonId = 1;
    this.kingId = null;
    this.bosses = [];
    this.formationAngle = Math.PI * 0.25;
    const id = this.modeId;
    if (isScrambleMode(id)) {
      const isLow = id === 'balloon_low';
      this.balloons = [];
      for (let i = 0; i < SCRAMBLE_BALLOON_COUNT; i++) {
        this.balloons.push(this._spawnScrambleBalloon(isLow, null, this.balloons));
      }
    } else {
      this.balloons = [];
    }
    if (id === 'king_hunt') {
      // ACE starts vacant so nobody accumulates points during takeoff; first kill claims the crown
      this.kingId = null;
    } else if (id === 'boss_b29') {
      const nPlayers = Math.max(1, (this.world.aircraft || []).length);
      const baseMaxHp = 1200 + nPlayers * 650;
      this.bosses = B29_COLUMN_SPECS.map((spec, idx) => {
        const maxHp = Math.round(baseMaxHp * spec.hpMul);
        return {
          id: spec.id,
          label: spec.label,
          angleOffset: spec.angleOffset,
          radialOffset: spec.radialOffset || 0,
          altOffset: spec.altOffset || 0,
          isFlagship: spec.isFlagship,
          turretDmgMul: spec.turretDmgMul,
          turretIntMul: spec.turretIntMul,
          turretSpreadMul: spec.turretSpreadMul,
          alive: true,
          hp: maxHp,
          maxHp,
          pos: { x: 0, y: 580, z: 0 },
          vel: { x: 0, y: 0, z: 0 },
          quat: Quat.identity(),
          propAngle: idx * 1.1,
          engines: [1, 1, 1, 1],
          turretCooldowns: [0.4 + idx * 0.15, 0.55 + idx * 0.15, 0.3 + idx * 0.12],
          turretBurstElapsed: [0, 0, 0],
          turretReloadTimers: [0, 0, 0],
          finisherId: null,
        };
      });
      this._updateFormationPoses();
    }
    for (const ac of this.world.aircraft || []) {
      this.playerStates.set(ac.id, this._createPlayerState(ac));
    }
  }

  getEffectiveTimeLimit() {
    const custom = this.world.rules?.matchTimeSec || 0;
    if (custom > 0) return custom;
    return this.spec.defaultTimeSec || 0;
  }

  _fullRestoreAircraft(ac) {
    if (!ac) return;
    ac.hp = ac.maxHp;
    ac.partDamage = { engine: 0, tail: 0, wingLeft: 0, wingRight: 0, fuselage: 0 };
    ac.engineDamaged = false;
    ac.engineFailed = false;
    ac.overheatWear = 0;
    if (typeof ac.engineTemp === 'number' && ac.engineTemp > 80) ac.engineTemp = 75;
    ac.smokeLevel = 0;
    ac.smokeType = 'none';
    for (const w of ac.weapons || []) {
      w.ammo = w.maxAmmo;
    }
  }

  onAircraftDowned(target, attackerId) {
    if (this.modeId !== 'king_hunt' || !target) return;
    const attacker = attackerId && attackerId !== target.id ? this.world.getAircraft(attackerId) : null;
    const eligibleKiller = attacker && attacker.alive && !attacker.rtbMode ? attacker : null;

    if (this.kingId == null) {
      if (!eligibleKiller) return;
      this.kingId = eligibleKiller.id;
      this._fullRestoreAircraft(eligibleKiller);
      this.world.emitEvent({
        type: 'kingChanged',
        kingId: this.kingId,
        kingName: eligibleKiller.name || '',
        prevKingId: null,
        killerId: eligibleKiller.id,
      });
      return;
    }

    if (target.id !== this.kingId) return;
    if (eligibleKiller) {
      this.kingId = eligibleKiller.id;
      this._fullRestoreAircraft(eligibleKiller);
      const aps = this._ensurePlayerState(eligibleKiller);
      aps.kingKills = (aps.kingKills || 0) + 1;
    } else {
      // Self-crash or ineligible killer vacates the crown until the next kill
      this.kingId = null;
    }
    const newKing = this.kingId != null ? this.world.getAircraft(this.kingId) : null;
    this.world.emitEvent({
      type: 'kingChanged',
      kingId: this.kingId,
      kingName: newKing?.name || '',
      prevKingId: target.id,
      killerId: eligibleKiller?.id || null,
    });
  }

  _getLandingTarget(ac, legIdx) {
    const spec = getAircraftSpec(ac.aircraftType);
    const isSea = Boolean(spec.isSeaplane);
    const list = isSea ? LANDING_LEGS_SEA : LANDING_LEGS_LAND;
    const clampedLeg = Math.min(Math.max(0, legIdx), list.length - 1);
    const targetId = list[clampedLeg];
    if (isSea) {
      const zone = SEAPLANE_ZONES.find((z) => z.id === targetId) || SEAPLANE_ZONES[0];
      return { isSeaplane: true, id: zone.id, name: zone.name, obj: zone, x: zone.x, y: 1.65, z: zone.z };
    }
    const island = ISLANDS.find((it) => it.id === targetId && it.runway) || ISLANDS.find((it) => it.runway);
    return {
      isSeaplane: false,
      id: island.id,
      name: island.name,
      obj: island.runway,
      x: island.runway.x,
      y: island.runway.elevation + 0.6,
      z: island.runway.z,
    };
  }

  _computeLocalOffsets(targetObj, px, pz) {
    const h = targetObj.heading || 0;
    const rdx = px - targetObj.x;
    const rdz = pz - targetObj.z;
    const cosH = Math.cos(h);
    const sinH = Math.sin(h);
    return {
      localX: rdx * cosH - rdz * sinH,
      localZ: rdx * sinH + rdz * cosH,
    };
  }

  _awardScrambleBalloon(ac, balloonIdx, method) {
    const balloon = this.balloons[balloonIdx];
    if (!balloon || !balloon.alive) return;
    balloon.alive = false;
    const remaining = this.balloons.filter((b) => b.alive).length;
    const ps = this._ensurePlayerState(ac);
    ps.popped = (ps.popped || 0) + 1;
    ps.score = ps.popped;
    this.world.emitEvent({
      type: 'balloonPop',
      playerId: ac.id,
      balloonId: balloon.id,
      team: balloon.team,
      method,
      popped: ps.popped,
      remaining,
      total: this.balloons.length,
      pos: [balloon.pos.x, balloon.pos.y, balloon.pos.z],
    });
  }

  handleProjectileBalloonHit(projectile, owner) {
    if (!owner) return false;
    if (!isScrambleMode(this.modeId)) return false;

    for (let i = 0; i < this.balloons.length; i++) {
      const b = this.balloons[i];
      if (!b.alive) continue;
      const hitR = b.r * 1.25;
      if (pointToSegmentDistanceSq(b.pos, projectile.prevPos, projectile.pos).distSq <= hitR * hitR) {
        owner.shotsHit = (owner.shotsHit || 0) + 1;
        this._awardScrambleBalloon(owner, i, 'gun');
        return true;
      }
    }
    return false;
  }

  handleProjectileBossHit(projectile, owner) {
    if (this.modeId !== 'boss_b29' || this.bosses.length === 0 || projectile.ownerTeam === 'boss') return false;
    const broadSq = 28 * 28;
    const hitboxScale = this.world.rules?.enableLargeHitbox !== false ? 1.35 : 1.0;

    for (let bi = 0; bi < this.bosses.length; bi++) {
      const b = this.bosses[bi];
      if (!b.alive) continue;
      if (pointToSegmentDistanceSq(b.pos, projectile.prevPos, projectile.pos).distSq > broadSq) {
        continue;
      }
      let hitBox = null;
      let hitPoint = null;
      for (let i = 0; i < B29_HITBOXES.length; i++) {
        const box = B29_HITBOXES[i];
        const scaledR = box.radius * hitboxScale;
        const center = Vec3.add(b.pos, Quat.rotateVec(box.offset, b.quat));
        const res = pointToSegmentDistanceSq(center, projectile.prevPos, projectile.pos);
        if (res.distSq <= scaledR * scaledR) {
          hitBox = box;
          hitPoint = {
            x: projectile.prevPos.x + (projectile.pos.x - projectile.prevPos.x) * res.t,
            y: projectile.prevPos.y + (projectile.pos.y - projectile.prevPos.y) * res.t,
            z: projectile.prevPos.z + (projectile.pos.z - projectile.prevPos.z) * res.t,
          };
          break;
        }
      }
      if (!hitBox) continue;

      // Armor vs weakspot contrast without dogfight enableLowHp inflation
      const rawDmg = projectile.damage * hitBox.damageMul;
      const actualDmg = Math.min(b.hp, rawDmg);
      b.hp = Math.max(0, b.hp - actualDmg);

      if (hitBox.engIdx != null) {
        b.engines[hitBox.engIdx] = Math.max(0, b.engines[hitBox.engIdx] - actualDmg / (b.maxHp * 0.22));
      }
      const hpRatio = b.hp / Math.max(1, b.maxHp);
      if (hpRatio < 0.75) b.engines[0] = Math.min(b.engines[0], 0.52);
      if (hpRatio < 0.50) b.engines[2] = Math.min(b.engines[2], 0.40);
      if (hpRatio < 0.28) {
        b.engines[1] = Math.min(b.engines[1], 0.20);
        b.engines[3] = Math.min(b.engines[3], 0.20);
      }

      if (owner) {
        const ps = this._ensurePlayerState(owner);
        owner.shotsHit = (owner.shotsHit || 0) + 1;
        owner.damageDealt = (owner.damageDealt || 0) + actualDmg;
        ps.bossDamage = (ps.bossDamage || 0) + actualDmg;
        ps.score = Math.round(ps.bossDamage);
      }

      this.world.emitEvent({
        type: 'bossHit',
        bossId: b.id,
        isWeakspot: hitBox.damageMul >= 1.2,
        attackerId: owner?.id ?? null,
        part: hitBox.name,
        damage: Math.round(actualDmg),
        pos: hitPoint,
        hp: Math.round(b.hp),
        maxHp: b.maxHp,
      });

      if (b.hp <= 0) {
        b.alive = false;
        b.finisherId = owner?.id ?? null;
        const remaining = this.bosses.filter((x) => x.alive).length;
        if (owner) {
          const ps = this._ensurePlayerState(owner);
          owner.kills = (owner.kills || 0) + 1;
          if (remaining === 0) ps.isFinisher = true;
        }
        // Resupply all surviving players: +50% HP and +50% ammo on each bomber kill
        for (const ac of this.world.aircraft) {
          if (!ac.alive || ac.rtbMode) continue;
          ac.hp = Math.min(ac.maxHp, ac.hp + ac.maxHp * 0.5);
          if (ac.hp > ac.maxHp * 0.6) {
            ac.smokeLevel = 0;
            ac.smokeType = 'none';
          }
          for (const w of ac.weapons || []) {
            w.ammo = Math.min(w.maxAmmo, Math.round(w.ammo + w.maxAmmo * 0.5));
          }
        }
        this.world.emitEvent({
          type: 'bossDestroyed',
          bossId: b.id,
          label: b.label,
          remaining,
          resupplied: true,
          pos: [b.pos.x, b.pos.y, b.pos.z],
          killerId: owner?.id ?? null,
          killerName: owner?.name || '',
        });
      }
      return true;
    }
    return false;
  }

  step(dt) {
    const id = this.modeId;
    if (id === 'dogfight' || id === 'deathmatch') return;

    if (id === 'boss_b29' && this.bosses.length > 0) {
      this.formationAngle += (76 / 1800) * dt;
      for (const b of this.bosses) {
        if (b.alive) b.propAngle += dt * 36;
      }
      this._updateFormationPoses();

      const muzzleSpd = 840;
      for (const b of this.bosses) {
        if (!b.alive) continue;

        // Ramming deals ZERO damage to B-29 and crashes the reckless attacker
        const wingL = Vec3.add(b.pos, Quat.rotateVec({ x: -12, y: 0, z: 0 }, b.quat));
        const wingR = Vec3.add(b.pos, Quat.rotateVec({ x: 12, y: 0, z: 0 }, b.quat));
        for (const ac of this.world.aircraft) {
          if (!ac.alive || ac.rtbMode) continue;
          const dCenterSq = Vec3.lengthSq(Vec3.sub(ac.pos, b.pos));
          const dWingLSq = Vec3.lengthSq(Vec3.sub(ac.pos, wingL));
          const dWingRSq = Vec3.lengthSq(Vec3.sub(ac.pos, wingR));
          if (dCenterSq <= 14 * 14 || dWingLSq <= 7.5 * 7.5 || dWingRSq <= 7.5 * 7.5) {
            this.world.destroyAircraft(ac, null, 'crash');
          }
        }

        // Defensive turrets fire tracer bursts within realistic arcs (leaving nose blind spot)
        for (let tIdx = 0; tIdx < B29_TURRETS.length; tIdx++) {
          if (b.turretReloadTimers[tIdx] > 0) {
            b.turretReloadTimers[tIdx] = Math.max(0, b.turretReloadTimers[tIdx] - dt);
            b.turretCooldowns[tIdx] = Math.max(0, b.turretCooldowns[tIdx] - dt);
            continue;
          }
          b.turretCooldowns[tIdx] -= dt;
          if (b.turretCooldowns[tIdx] > 0) continue;
          const turret = B29_TURRETS[tIdx];
          const turretWorld = Vec3.add(b.pos, Quat.rotateVec(turret.offset, b.quat));
          let bestTarget = null;
          let bestDist = turret.range;
          for (const ac of this.world.aircraft) {
            if (!ac.alive || ac.rtbMode) continue;
            const toAc = Vec3.sub(ac.pos, turretWorld);
            const dist = Vec3.length(toAc);
            if (dist < 10 || dist > bestDist) continue;
            const dirLocal = Quat.inverseRotateVec(Vec3.scale(toAc, 1 / dist), b.quat);
            if (dirLocal.y < turret.minLocalY || dirLocal.y > turret.maxLocalY || dirLocal.z < turret.minLocalZ) {
              continue;
            }
            bestDist = dist;
            bestTarget = ac;
          }
          if (bestTarget) {
            const tHit = clamp(bestDist / muzzleSpd, 0, 1.4);
            const leadPos = {
              x: bestTarget.pos.x + (bestTarget.vel.x - b.vel.x) * tHit,
              y: bestTarget.pos.y + (bestTarget.vel.y - b.vel.y) * tHit + 0.5 * GRAVITY * tHit * tHit,
              z: bestTarget.pos.z + (bestTarget.vel.z - b.vel.z) * tHit,
            };
            const aimDir = Vec3.normalize(Vec3.sub(leadPos, turretWorld));
            const effSpread = turret.spread * (b.turretSpreadMul || 1);
            const effDamage = turret.damage * (b.turretDmgMul || 1);
            const effInterval = turret.interval * (b.turretIntMul || 1);
            const spreadDir = Vec3.normalize({
              x: aimDir.x + (Math.random() - 0.5) * 2 * effSpread,
              y: aimDir.y + (Math.random() - 0.5) * 2 * effSpread,
              z: aimDir.z + (Math.random() - 0.5) * 2 * effSpread,
            });
            this.world.spawnProjectile({
              kind: 'bullet',
              ownerId: -100,
              ownerTeam: 'boss',
              pos: Vec3.clone(turretWorld),
              prevPos: Vec3.clone(turretWorld),
              vel: Vec3.addScaled(b.vel, spreadDir, muzzleSpd),
              life: 1.5,
              drag: 0.0005,
              damage: effDamage,
              tracer: true,
            });
            b.turretCooldowns[tIdx] = effInterval;
            b.turretBurstElapsed[tIdx] += effInterval;
            if (b.turretBurstElapsed[tIdx] >= B29_TURRET_BURST_SEC) {
              b.turretBurstElapsed[tIdx] = 0;
              b.turretReloadTimers[tIdx] = B29_TURRET_COOLDOWN_SEC;
            }
          } else {
            b.turretCooldowns[tIdx] = 0.06;
            b.turretBurstElapsed[tIdx] = Math.max(0, b.turretBurstElapsed[tIdx] - 0.12);
          }
        }
      }
      return;
    }

    if (id === 'king_hunt') {
      if (this.kingId != null) {
        const kingAc = this.world.getAircraft(this.kingId);
        if (kingAc && kingAc.alive && !kingAc.rtbMode) {
          const ps = this._ensurePlayerState(kingAc);
          ps.kingTime = (ps.kingTime || 0) + dt;
          ps.score = Number(ps.kingTime.toFixed(1));
        } else {
          const prevId = this.kingId;
          this.kingId = null;
          this.world.emitEvent({
            type: 'kingChanged',
            kingId: null,
            kingName: '',
            prevKingId: prevId,
            killerId: null,
          });
        }
      }
      return;
    }

    for (const ac of this.world.aircraft) {
      const ps = this._ensurePlayerState(ac);
      if (!ac.alive) {
        if (id === 'landing_challenge') {
          ps.prevOnGround = false;
          ps.touchdownSample = null;
        }
        continue;
      }

      if (isScrambleMode(id)) {
        for (let i = 0; i < this.balloons.length; i++) {
          const b = this.balloons[i];
          if (!b.alive) continue;
          const ramR = b.r + 9;
          const dx = ac.pos.x - b.pos.x;
          const dy = ac.pos.y - b.pos.y;
          const dz = ac.pos.z - b.pos.z;
          if (dx * dx + dy * dy + dz * dz <= ramR * ramR) {
            this._awardScrambleBalloon(ac, i, 'ram');
            break;
          }
        }
      } else if (id === 'landing_challenge') {
        if (ps.progress >= ps.total) continue;
        const target = this._getLandingTarget(ac, ps.leg);
        if (!ac.onGround && ac.agl > 18) {
          ps.airborneSinceStart = true;
        }

        const onTargetSurface = target.isSeaplane
          ? (ac.onWater && getSeaplaneZoneAt(ac.pos.x, ac.pos.z)?.id === target.id)
          : (ac.onRunway && getRunwaySurfaceAt(ac.pos.x, ac.pos.z)?.island?.id === target.id);

        if (!ps.prevOnGround && ac.onGround && ps.airborneSinceStart && onTargetSurface) {
          const { localX, localZ } = this._computeLocalOffsets(target.obj, ac.pos.x, ac.pos.z);
          ps.touchdownSample = {
            sinkRate: Math.abs(ac.prevClimbRate ?? ac.climbRate ?? 0),
            localX,
            localZ,
            length: target.obj.length,
            width: target.obj.width,
          };
        }

        if (ac.onGround && onTargetSurface && ps.touchdownSample && ac.airspeed < 5) {
          const s = ps.touchdownSample;
          const softScore = clamp(400 - s.sinkRate * 45, 0, 400);
          const halfW = Math.max(10, s.width * 0.5);
          const centerScore = clamp(300 - (Math.abs(s.localX) / halfW) * 300, 0, 300);
          const idealZ = -s.length * 0.25;
          const tdZoneErr = Math.min(Math.abs(s.localZ - idealZ), Math.abs(s.localZ + idealZ));
          const zoneScore = clamp(300 - (tdZoneErr / (s.length * 0.45)) * 300, 0, 300);
          const points = Math.round(softScore + centerScore + zoneScore);
          const grade = points >= 880 ? 'S' : points >= 740 ? 'A' : points >= 580 ? 'B' : 'C';

          ps.score += points;
          ps.grades.push(grade);
          ps.lastGrade = { grade, points, sinkRate: Number(s.sinkRate.toFixed(1)), centerlineErr: Number(Math.abs(s.localX).toFixed(1)) };
          ps.progress++;
          ps.leg++;
          ps.airborneSinceStart = false;
          ps.touchdownSample = null;
          if (ps.progress >= ps.total && ps.finishTime == null) {
            ps.finishTime = Number(this.world.matchElapsed.toFixed(2));
          }

          // Refill HP & fuel on successful leg stop
          ac.hp = ac.maxHp;
          ac.smokeLevel = 0;
          ac.smokeType = 'none';
          if (ac.isRocket) {
            ac.rocketFuel = ac.rocketFuelMax;
            ac.rocketFuelEmpty = false;
          } else if (ac.hasWep) {
            ac.wepFuel = CFG.wepMaxSeconds;
            ac.wepEmpty = false;
          }

          this.world.emitEvent({
            type: 'landingGrade',
            playerId: ac.id,
            leg: ps.progress,
            baseName: target.name,
            grade,
            points,
            sinkRate: Number(s.sinkRate.toFixed(1)),
            centerlineErr: Number(Math.abs(s.localX).toFixed(1)),
          });
        }

        ps.prevOnGround = Boolean(ac.onGround);
      }
    }
  }

  checkMatchEnd() {
    const id = this.modeId;
    if (id === 'dogfight') return null;

    if (isScrambleMode(id) && this.balloons.length > 0 && this.balloons.every((b) => !b.alive)) {
      return { endReason: 'balloons_cleared' };
    }

    if (id === 'boss_b29' && this.bosses.length > 0 && this.bosses.every((b) => !b.alive)) {
      return { endReason: 'boss_defeated' };
    }

    if (id === 'landing_challenge') {
      for (const ac of this.world.aircraft) {
        if (this._ensurePlayerState(ac).progress >= 2) {
          return { endReason: 'landing_complete' };
        }
      }
    }

    if (id === 'deathmatch') {
      const killLimit = this.world.rules?.killLimit || 0;
      if (killLimit > 0 && this.world.aircraft.some((ac) => ac.kills >= killLimit)) {
        return { endReason: 'kill_limit' };
      }
    }

    const timeLimit = this.getEffectiveTimeLimit();
    if (timeLimit > 0 && this.world.matchElapsed >= timeLimit) {
      return { endReason: 'time' };
    }
    return null;
  }

  getAiObjective(ac) {
    const id = this.modeId;
    if (id === 'dogfight' || id === 'king_hunt' || id === 'deathmatch') return null;
    const ps = this._ensurePlayerState(ac);

    if (isScrambleMode(id)) {
      let best = null;
      let bestDSq = Infinity;
      for (const b of this.balloons) {
        if (!b.alive) continue;
        const dSq = Vec3.lengthSq(Vec3.sub(b.pos, ac.pos));
        if (dSq < bestDSq) {
          bestDSq = dSq;
          best = b;
        }
      }
      if (!best) return null;
      return {
        kind: 'balloon',
        pos: best.pos,
        shouldFire: true,
        throttleBoost: false,
        lowAltFloor: id === 'balloon_low' ? 32 : 0,
      };
    }
    if (id === 'boss_b29') {
      let nearest = null;
      let nearestDist = Infinity;
      for (const b of this.bosses) {
        if (!b.alive) continue;
        const d = Vec3.length(Vec3.sub(b.pos, ac.pos));
        if (d < nearestDist) {
          nearestDist = d;
          nearest = b;
        }
      }
      if (!nearest) return null;
      const toBoss = Vec3.sub(nearest.pos, ac.pos);
      if (nearestDist < 240) {
        // Break off laterally & climb to avoid ramming any B-29
        const away = Vec3.normalize({ x: -toBoss.x + 1, y: 0, z: -toBoss.z });
        return {
          kind: 'boss_break',
          pos: { x: nearest.pos.x + away.x * 320, y: nearest.pos.y + 140, z: nearest.pos.z + away.z * 320 },
          shouldFire: false,
          throttleBoost: true,
        };
      }
      const spec = getAircraftSpec(ac.aircraftType);
      const muzzleSpd = spec.gun?.muzzleSpeed || 820;
      const tHit = clamp(nearestDist / muzzleSpd, 0, 1.5);
      return {
        kind: 'boss',
        pos: {
          x: nearest.pos.x + (nearest.vel.x - ac.vel.x * 0.25) * tHit,
          y: nearest.pos.y + (nearest.vel.y - ac.vel.y * 0.25) * tHit + 0.5 * GRAVITY * tHit * tHit,
          z: nearest.pos.z + (nearest.vel.z - ac.vel.z * 0.25) * tHit,
        },
        shouldFire: true,
        throttleBoost: nearestDist > 900,
      };
    }
    if (id === 'landing_challenge') {
      if (ps.progress >= ps.total) return null;
      const target = this._getLandingTarget(ac, ps.leg);
      return { kind: 'landing', pos: { x: target.x, y: target.y + 80, z: target.z }, shouldFire: false, throttleBoost: false };
    }
    return null;
  }

  _formatPlayerStat(ps) {
    const id = this.modeId;
    if (isScrambleMode(id)) return `${ps.popped || 0}個`;
    if (id === 'king_hunt') return `${(ps.kingTime || 0).toFixed(1)}秒`;
    if (id === 'boss_b29') return `${Math.round(ps.bossDamage || 0)} dmg${ps.isFinisher ? ' ★' : ''}`;
    if (id === 'landing_challenge') return `${ps.progress}/${ps.total}着陸 ${ps.grades.join('/') || '-'}`;
    return '';
  }

  buildModeResult(endReason) {
    const id = this.modeId;
    const spec = this.spec;
    const players = this.world.aircraft.map((ac) => {
      const ps = this._ensurePlayerState(ac);
      const fired = ac.shotsFired || 0;
      const hit = ac.shotsHit || 0;
      const accuracy = fired > 0 ? Math.round((hit / fired) * 1000) / 10 : 0;
      const popped = ps.popped ?? 0;
      const kingTime = Number((ps.kingTime || 0).toFixed(1));
      const kingKills = ps.kingKills || 0;
      const bossDamage = Math.round(ps.bossDamage || 0);
      const isFinisher = Boolean(ps.isFinisher);
      const dmScore = Math.max(0, Math.round(ac.kills * 1000 - ac.deaths * 300 + Math.round(ac.damageDealt || 0) * 2 + accuracy * 10));
      return {
        id: ac.id,
        name: ac.name,
        team: ac.team,
        controller: ac.controller,
        aircraftType: ac.aircraftType,
        kills: ac.kills,
        deaths: ac.deaths,
        shotsFired: fired,
        shotsHit: hit,
        accuracy,
        damageDealt: Math.round(ac.damageDealt || 0),
        popped,
        kingTime,
        kingKills,
        bossDamage,
        isFinisher,
        score: id === 'deathmatch'
          ? dmScore
          : (isScrambleMode(id) ? popped : (id === 'king_hunt' ? kingTime : (id === 'boss_b29' ? bossDamage : Math.round(ps.score || 0)))),
        progress: ps.progress ?? 0,
        total: ps.total ?? 0,
        finishTime: ps.finishTime ?? null,
        modeStatText: this._formatPlayerStat(ps),
      };
    });

    players.sort((a, b) => {
      if (id === 'deathmatch') {
        if (b.kills !== a.kills) return b.kills - a.kills;
        if (b.score !== a.score) return b.score - a.score;
        if (b.damageDealt !== a.damageDealt) return b.damageDealt - a.damageDealt;
        if (a.deaths !== b.deaths) return a.deaths - b.deaths;
        return a.id - b.id;
      }
      if (isScrambleMode(id)) {
        if (b.popped !== a.popped) return b.popped - a.popped;
        return a.id - b.id;
      }
      if (id === 'king_hunt') {
        if (b.kingTime !== a.kingTime) return b.kingTime - a.kingTime;
        if (b.kills !== a.kills) return b.kills - a.kills;
        return a.id - b.id;
      }
      if (id === 'boss_b29') {
        if (b.bossDamage !== a.bossDamage) return b.bossDamage - a.bossDamage;
        return a.id - b.id;
      }
      if (b.score !== a.score) return b.score - a.score;
      return a.id - b.id;
    });

    const isCoop = id === 'boss_b29';
    const isTie = (isScrambleMode(id) && players.length >= 2 && players[0].popped === players[1].popped) ||
      (id === 'king_hunt' && players.length >= 2 && players[0].kingTime === players[1].kingTime && players[0].kills === players[1].kills);
    return {
      modeId: id,
      modeName: spec.name,
      isTeamMode: spec.isTeamMode,
      winnerType: isCoop ? 'coop' : 'player',
      winner: isCoop
        ? (endReason === 'boss_defeated' ? 'win' : 'lose')
        : (isTie ? 'DRAW' : (players[0]?.name || 'DRAW')),
      endReason,
      elapsedSec: Math.round(this.world.matchElapsed),
      teams: this.world.getTeamScores(),
      mvpId: players[0]?.id ?? null,
      players,
    };
  }

  getSnapshot() {
    const id = this.modeId;
    const spec = this.spec;
    const players = {};
    for (const ac of this.world.aircraft) {
      const ps = this._ensurePlayerState(ac);
      if (id === 'deathmatch') {
        players[ac.id] = {
          kills: ac.kills,
          deaths: ac.deaths,
          score: ac.kills,
        };
      } else if (isScrambleMode(id)) {
        players[ac.id] = {
          popped: ps.popped || 0,
          score: ps.popped || 0,
        };
      } else if (id === 'king_hunt') {
        players[ac.id] = {
          kingTime: Number((ps.kingTime || 0).toFixed(1)),
          kingKills: ps.kingKills || 0,
          score: Number((ps.kingTime || 0).toFixed(1)),
        };
      } else if (id === 'boss_b29') {
        players[ac.id] = {
          bossDamage: Math.round(ps.bossDamage || 0),
          isFinisher: Boolean(ps.isFinisher),
          score: Math.round(ps.bossDamage || 0),
        };
      } else if (id === 'landing_challenge') {
        const t = this._getLandingTarget(ac, Math.min(ps.leg, ps.total - 1));
        players[ac.id] = {
          score: Math.round(ps.score || 0),
          progress: ps.progress,
          total: ps.total,
          leg: ps.leg,
          targetBaseId: t.id,
          targetBaseName: t.name,
          targetPos: [t.x, t.y, t.z],
          targetIsSeaplane: t.isSeaplane,
          grades: ps.grades,
          lastGrade: ps.lastGrade,
          finishTime: ps.finishTime,
        };
      } else {
        players[ac.id] = {
          score: Math.round(ps.score || 0),
        };
      }
    }

    return {
      id,
      name: spec.name,
      shortName: spec.shortName,
      allowWeapons: spec.allowWeapons,
      isTeamMode: spec.isTeamMode,
      kingId: id === 'king_hunt' ? this.kingId : null,
      bosses: id === 'boss_b29'
        ? this.bosses.map((b) => ({
            id: b.id,
            label: b.label,
            isFlagship: Boolean(b.isFlagship),
            alive: b.alive,
            hp: Math.round(b.hp),
            maxHp: b.maxHp,
            p: [Math.round(b.pos.x), Math.round(b.pos.y), Math.round(b.pos.z)],
            v: [Math.round(b.vel.x), Math.round(b.vel.y), Math.round(b.vel.z)],
            q: [
              Number(b.quat.x.toFixed(4)),
              Number(b.quat.y.toFixed(4)),
              Number(b.quat.z.toFixed(4)),
              Number(b.quat.w.toFixed(4)),
            ],
            pa: Number(b.propAngle.toFixed(2)),
            eng: b.engines.map((e) => Number(e.toFixed(2))),
          }))
        : null,
      boss: id === 'boss_b29' && this.boss
        ? {
            id: this.boss.id,
            label: this.boss.label,
            isFlagship: Boolean(this.boss.isFlagship),
            alive: this.boss.alive,
            hp: Math.round(this.boss.hp),
            maxHp: this.boss.maxHp,
            p: [Math.round(this.boss.pos.x), Math.round(this.boss.pos.y), Math.round(this.boss.pos.z)],
            v: [Math.round(this.boss.vel.x), Math.round(this.boss.vel.y), Math.round(this.boss.vel.z)],
            q: [
              Number(this.boss.quat.x.toFixed(4)),
              Number(this.boss.quat.y.toFixed(4)),
              Number(this.boss.quat.z.toFixed(4)),
              Number(this.boss.quat.w.toFixed(4)),
            ],
            pa: Number(this.boss.propAngle.toFixed(2)),
            eng: this.boss.engines.map((e) => Number(e.toFixed(2))),
          }
        : null,
      balloons: this.balloons.map((b) => ({
        id: b.id,
        o: b.order,
        t: b.team,
        r: b.r,
        p: [Math.round(b.pos.x), Math.round(b.pos.y), Math.round(b.pos.z)],
        a: b.alive ? 1 : 0,
      })),
      balloonsRemaining: isScrambleMode(id) ? this.balloons.filter((b) => b.alive).length : null,
      balloonsTotal: isScrambleMode(id) ? this.balloons.length : null,
      teamScores: null,
      players,
    };
  }
}

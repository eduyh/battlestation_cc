import { getAircraftSpec } from '../../shared/aircraftTypes.js';
import { getGameModeSpec } from '../../shared/gameModes.js';
import { GRAVITY, GUN_CONFIG, HITBOXES } from './constants.js';
import { Quat, Vec3, clamp, pointToSegmentDistanceSq } from './math.js';

function assistRangeFactor(dist, fullRange, zeroRange) {
  if (dist <= fullRange) return 1;
  if (dist >= zeroRange) return 0;
  return (zeroRange - dist) / (zeroRange - fullRange);
}

/**
 * Abstract weapon slot base class so future armament (e.g. MissileWeapon)
 * can be attached to aircraft.weapons without changing WorldState or FlightModel.
 */
export class WeaponBase {
  constructor({ id, kind, name, maxAmmo }) {
    this.id = id;
    this.kind = kind;
    this.name = name;
    this.maxAmmo = maxAmmo;
    this.ammo = maxAmmo;
    this.cooldown = 0;
  }

  reset() {
    this.ammo = this.maxAmmo;
    this.cooldown = 0;
  }

  update(dt, _owner, _world) {
    if (this.cooldown > 0) this.cooldown = Math.max(0, this.cooldown - dt);
  }

  tryFire(_owner, _world) {
    return false;
  }

  getHudState() {
    return {
      id: this.id,
      kind: this.kind,
      name: this.name,
      ammo: this.ammo,
      maxAmmo: this.maxAmmo,
    };
  }
}

/**
 * Wing-mounted WW2 machine guns with gun convergence, slight dispersion,
 * alternating tracer rounds, and zero lock-on dependencies.
 */
export class MachineGunWeapon extends WeaponBase {
  constructor(config = GUN_CONFIG) {
    super({
      id: config.id,
      kind: config.kind,
      name: config.name,
      maxAmmo: config.maxAmmo,
    });
    this.config = config;
    this.pairIndex = 0;
    this.roundsFired = 0;
    this.lastFireTime = -10;
  }

  reset() {
    super.reset();
    this.pairIndex = 0;
    this.roundsFired = 0;
    this.lastFireTime = -10;
  }

  tryFire(owner, world) {
    const infiniteAmmo = Boolean(world.rules?.enableInfiniteAmmo) || Boolean(world.modeManager?.hasInfiniteAmmo?.(owner));
    if (!owner.alive || (!infiniteAmmo && this.ammo <= 0) || this.cooldown > 0) return false;

    const cfg = this.config;
    const interval = 1 / cfg.fireRateHz;
    this.cooldown = interval * 0.5; // alternating left/right pair for authentic cadence

    // Fire a symmetric pair of guns from muzzleOffsets (supports 2-gun and 4-gun layouts cleanly)
    const pairCount = Math.max(1, Math.ceil(cfg.muzzleOffsets.length / 2));
    const pairStart = (this.pairIndex % pairCount) * 2;
    this.pairIndex++;

    // Scan forward cone for dynamic convergence & soft bullet magnetism (player only)
    const ownerFwd = Quat.rotateVec({ x: 0, y: 0, z: -1 }, owner.quat);
    let bestLeadWorld = null;
    let bestAssistFactor = 0;
    let bestDot = 0.95; // ~18 deg cone
    const modeSpec = getGameModeSpec(world.rules?.gameMode);
    const isFfa = !modeSpec.isTeamMode && Boolean(modeSpec.pvpDamage);
    for (let j = 0; j < world.aircraft.length; j++) {
      const cand = world.aircraft[j];
      if (!cand.alive || cand.rtbMode || cand.id === owner.id) continue;
      if (!isFfa && owner.team && cand.team === owner.team) continue;
      const toCand = Vec3.sub(cand.pos, owner.pos);
      const dist = Vec3.length(toCand);
      if (dist < 55 || dist > 600) continue;
      const dot = Vec3.dot(ownerFwd, Vec3.scale(toCand, 1 / dist));
      if (dot > bestDot) {
        bestDot = dot;
        bestAssistFactor = assistRangeFactor(dist, 400, 600);
        const drag = cfg.bulletDrag ?? GUN_CONFIG.bulletDrag;
        let tHit = clamp(dist / cfg.muzzleSpeed, 0, 2.0);
        for (let iter = 0; iter < 2; iter++) {
          const effSpd = cfg.muzzleSpeed / (1 + 0.5 * drag * cfg.muzzleSpeed * tHit);
          const px = cand.pos.x + (cand.vel.x - owner.vel.x) * tHit;
          const py = cand.pos.y + (cand.vel.y - owner.vel.y) * tHit + 0.5 * GRAVITY * tHit * tHit;
          const pz = cand.pos.z + (cand.vel.z - owner.vel.z) * tHit;
          const pd = Math.hypot(px - owner.pos.x, py - owner.pos.y, pz - owner.pos.z);
          tHit = clamp(pd / Math.max(200, effSpd), 0, 2.0);
        }
        bestLeadWorld = {
          x: cand.pos.x + (cand.vel.x - owner.vel.x) * tHit,
          y: cand.pos.y + (cand.vel.y - owner.vel.y) * tHit + 0.5 * GRAVITY * tHit * tHit,
          z: cand.pos.z + (cand.vel.z - owner.vel.z) * tHit,
        };
      }
    }
    if (world.rules?.gameMode === 'boss_b29' && Array.isArray(world.modeManager?.bosses)) {
      for (const b of world.modeManager.bosses) {
        if (!b.alive) continue;
        const toB = Vec3.sub(b.pos, owner.pos);
        const dist = Vec3.length(toB);
        if (dist >= 55 && dist <= 720) {
          const dot = Vec3.dot(ownerFwd, Vec3.scale(toB, 1 / dist));
          if (dot > bestDot) {
            bestDot = dot;
            bestAssistFactor = assistRangeFactor(dist, 550, 720);
            const drag = cfg.bulletDrag ?? GUN_CONFIG.bulletDrag;
            let tHit = clamp(dist / cfg.muzzleSpeed, 0, 2.0);
            for (let iter = 0; iter < 2; iter++) {
              const effSpd = cfg.muzzleSpeed / (1 + 0.5 * drag * cfg.muzzleSpeed * tHit);
              const px = b.pos.x + (b.vel.x - owner.vel.x) * tHit;
              const py = b.pos.y + (b.vel.y - owner.vel.y) * tHit + 0.5 * GRAVITY * tHit * tHit;
              const pz = b.pos.z + (b.vel.z - owner.vel.z) * tHit;
              const pd = Math.hypot(px - owner.pos.x, py - owner.pos.y, pz - owner.pos.z);
              tHit = clamp(pd / Math.max(200, effSpd), 0, 2.0);
            }
            bestLeadWorld = {
              x: b.pos.x + (b.vel.x - owner.vel.x) * tHit,
              y: b.pos.y + (b.vel.y - owner.vel.y) * tHit + 0.5 * GRAVITY * tHit * tHit,
              z: b.pos.z + (b.vel.z - owner.vel.z) * tHit,
            };
          }
        }
      }
    }

    const targetDist = bestLeadWorld
      ? clamp(Vec3.length(Vec3.sub(bestLeadWorld, owner.pos)), 120, 600)
      : cfg.convergenceDistance;
    const dynamicConvDist =
      cfg.convergenceDistance + (targetDist - cfg.convergenceDistance) * bestAssistFactor;
    const convergenceLocal = { x: 0, y: 0, z: -dynamicConvDist };
    const useMagnetism =
      Boolean(bestLeadWorld) &&
      bestAssistFactor > 0 &&
      world.rules?.enableBulletMagnetism !== false &&
      owner.controller === 'human';
    let firedAny = false;

    for (let i = pairStart; i < pairStart + 2 && i < cfg.muzzleOffsets.length; i++) {
      if (!infiniteAmmo && this.ammo <= 0) break;
      const muzzleLocal = cfg.muzzleOffsets[i];
      const worldPos = Vec3.add(owner.pos, Quat.rotateVec(muzzleLocal, owner.quat));

      // Aim slightly inward toward convergence point
      const dirLocal = Vec3.normalize(Vec3.sub(convergenceLocal, muzzleLocal));
      // Add realistic dispersion
      const spreadX = (Math.random() - 0.5) * 2 * cfg.spreadRad;
      const spreadY = (Math.random() - 0.5) * 2 * cfg.spreadRad;
      const dispersedLocal = Vec3.normalize({
        x: dirLocal.x + spreadX,
        y: dirLocal.y + spreadY,
        z: dirLocal.z,
      });

      let worldDir = Quat.rotateVec(dispersedLocal, owner.quat);
      if (useMagnetism) {
        const leadDir = Vec3.normalize(Vec3.sub(bestLeadWorld, worldPos));
        const ang = Math.acos(clamp(Vec3.dot(worldDir, leadDir), -1, 1));
        if (ang <= 0.061) {
          const pull = 0.58 * bestAssistFactor * (1 - (ang / 0.061) * 0.45);
          worldDir = Vec3.normalize({
            x: worldDir.x + (leadDir.x - worldDir.x) * pull,
            y: worldDir.y + (leadDir.y - worldDir.y) * pull,
            z: worldDir.z + (leadDir.z - worldDir.z) * pull,
          });
        }
      }
      const bulletVel = Vec3.addScaled(owner.vel, worldDir, cfg.muzzleSpeed);
      const isTracer = this.roundsFired % cfg.tracerEvery === 0;

      world.spawnProjectile({
        kind: 'bullet',
        ownerId: owner.id,
        ownerTeam: owner.team || null,
        pos: worldPos,
        prevPos: Vec3.clone(worldPos),
        vel: bulletVel,
        life: cfg.bulletLife,
        drag: cfg.bulletDrag,
        damage: cfg.damagePerRound,
        tracer: isTracer,
      });

      if (!infiniteAmmo) this.ammo--;
      this.roundsFired++;
      owner.shotsFired = (owner.shotsFired || 0) + 1;
      firedAny = true;
    }

    if (firedAny) {
      this.lastFireTime = world.simTime;
      owner.firing = true;
      world.emitEvent({
        type: 'shot',
        playerId: owner.id,
        pos: Vec3.clone(owner.pos),
      });
    }
    return firedAny;
  }
}

/**
 * Factory helper for future loadout customization (e.g. adding MissileWeapon later).
 */
export function createDefaultWeapons() {
  return [new MachineGunWeapon(GUN_CONFIG)];
}

/**
 * Create weapons tuned for the chosen WW2 aircraft preset.
 */
export function createWeaponsForType(aircraftType) {
  const spec = getAircraftSpec(aircraftType);
  return [new MachineGunWeapon({ ...GUN_CONFIG, ...spec.gun })];
}

/**
 * Advance all projectiles (bullets now, extensible for missiles later)
 * and run swept-segment hit detection against opposing aircraft hitboxes.
 */
export function stepProjectiles(world, dt) {
  const remaining = [];
  const hitboxScale = world.rules?.enableLargeHitbox !== false ? 1.45 : 1.0;
  const broadRadSq = (7.5 * hitboxScale) * (7.5 * hitboxScale);
  const dmgScale = world.rules?.enableLowHp ? 1.45 : 1.0;

  for (let i = 0; i < world.projectiles.length; i++) {
    const p = world.projectiles[i];
    p.life -= dt;
    if (p.life <= 0) continue;

    p.prevPos.x = p.pos.x;
    p.prevPos.y = p.pos.y;
    p.prevPos.z = p.pos.z;

    if (p.kind === 'bullet') {
      const speed = Vec3.length(p.vel);
      const dragDecel = p.drag * speed * speed;
      if (speed > 1) {
        const scale = Math.max(0, 1 - (dragDecel * dt) / speed);
        p.vel.x *= scale;
        p.vel.y *= scale;
        p.vel.z *= scale;
      }
      p.vel.y -= GRAVITY * dt;
      p.pos.x += p.vel.x * dt;
      p.pos.y += p.vel.y * dt;
      p.pos.z += p.vel.z * dt;
    }

    // Sea hit check (fast early out)
    if (p.pos.y <= 0) continue;

    // Check mode balloons and B-29 boss before aircraft hit checks
    const owner = world.getAircraft(p.ownerId);
    if (world.modeManager?.handleProjectileBalloonHit(p, owner)) {
      continue;
    }
    if (world.modeManager?.handleProjectileBossHit?.(p, owner)) {
      continue;
    }

    // Check swept segment against all other alive aircraft (when PvP damage is enabled or bullet is from boss turret)
    let hit = false;
    const modeSpec = getGameModeSpec(world.rules?.gameMode);
    const pvpEnabled = modeSpec.pvpDamage;
    const isBossBullet = p.ownerTeam === 'boss';
    const isFfa = !modeSpec.isTeamMode && pvpEnabled;
    if ((pvpEnabled || isBossBullet) && !world.isCombatSafeActive?.()) for (let j = 0; j < world.aircraft.length; j++) {
      const target = world.aircraft[j];
      if (!target.alive || target.rtbMode || target.id === p.ownerId) continue;
      // Friendly fire prevention for team dogfights (disabled in FFA modes and for boss turret bullets)
      if (!isBossBullet && !isFfa && p.ownerTeam && target.team === p.ownerTeam) continue;

      // Broad-phase sphere check around target
      const approxDistSq = pointToSegmentDistanceSq(target.pos, p.prevPos, p.pos).distSq;
      if (approxDistSq > broadRadSq) continue;

      // Narrow-phase hitbox checks (engine / fuselage / tail / wings)
      let hitBox = null;
      let hitPoint = null;
      for (let k = 0; k < HITBOXES.length; k++) {
        const box = HITBOXES[k];
        const scaledR = box.radius * hitboxScale;
        const center = Vec3.add(target.pos, Quat.rotateVec(box.offset, target.quat));
        const res = pointToSegmentDistanceSq(center, p.prevPos, p.pos);
        if (res.distSq <= scaledR * scaledR) {
          hitBox = box;
          hitPoint = {
            x: p.prevPos.x + (p.pos.x - p.prevPos.x) * res.t,
            y: p.prevPos.y + (p.pos.y - p.prevPos.y) * res.t,
            z: p.prevPos.z + (p.pos.z - p.prevPos.z) * res.t,
          };
          break;
        }
      }

      if (hitBox) {
        const dmg = p.damage * hitBox.damageMul * dmgScale;
        world.applyDamage(target, p.ownerId, dmg, hitBox.name, hitPoint);
        hit = true;
        break;
      }
    }

    if (!hit) remaining.push(p);
  }

  world.projectiles = remaining;
}

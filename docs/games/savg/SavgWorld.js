// Pure deterministic simulation engine for BATTLE STATION : SAVG
// Outdoor Plywood CQB Airsoft — 6v6, 1-Hit Elimination, Hop-Up 6mm White BBs, Best-of-5 Rounds.
// Zero DOM/Three.js dependencies; safe for Node tests, LAN server, and browser.
import {
  SAVG_FLAGS,
  SAVG_HALF_X,
  SAVG_HALF_Z,
  SAVG_SAFETY_X,
  SAVG_SPAWNS,
  getNearbyLowCover,
  raycastSavgCovers,
  resolveSavgMovement,
} from './savgField.js';

export const SAVG_SIM_DT = 1 / 60;
export const SAVG_ROUNDS_TO_WIN = 3;
export const SAVG_ROUND_DURATION = 180;
export const SAVG_ROUND_PAUSE = 4.0;
export const SAVG_FLAG_HOLD_SEC = 2.0;
export const SAVG_BB_GRAVITY = 9.8;
export const SAVG_PLAYER_RADIUS = 0.34;
export const SAVG_FLAG_RADIUS = 2.2;

export const SAVG_WEAPON_ORDER = Object.freeze(['m4', 'mp5', 'm870', 'vsr10']);

export const SAVG_WEAPONS = Object.freeze({
  m4: Object.freeze({
    id: 'm4',
    name: '電動M4 AEG',
    short: 'M4',
    muzzleSpeed: 88,
    hopLift: 9.2,
    drag: 0.020,
    rof: 11,
    magSize: 30,
    reloadSec: 2.2,
    pellets: 1,
    adsFov: 48,
    moveSpeed: 4.6,
    maxRange: 46,
    boltDelaySec: 0,
    suppressed: false,
  }),
  mp5: Object.freeze({
    id: 'mp5',
    name: 'MP5A5 CQB',
    short: 'MP5',
    muzzleSpeed: 82,
    hopLift: 8.8,
    drag: 0.023,
    rof: 14,
    magSize: 35,
    reloadSec: 1.85,
    pellets: 1,
    adsFov: 52,
    moveSpeed: 5.1,
    maxRange: 38,
    boltDelaySec: 0,
    suppressed: false,
  }),
  m870: Object.freeze({
    id: 'm870',
    name: 'M870 ショットガン',
    short: 'M870',
    muzzleSpeed: 80,
    hopLift: 8.5,
    drag: 0.026,
    rof: 1.28,
    magSize: 10,
    reloadSec: 2.4,
    pellets: 3,
    adsFov: 54,
    moveSpeed: 4.8,
    maxRange: 30,
    boltDelaySec: 0,
    suppressed: false,
    spreadPattern: Object.freeze([
      Object.freeze([0, 0]),
      Object.freeze([-0.026, -0.008]),
      Object.freeze([0.026, -0.008]),
    ]),
  }),
  vsr10: Object.freeze({
    id: 'vsr10',
    name: 'VSR-10 スナイパー',
    short: 'VSR-10',
    muzzleSpeed: 94,
    hopLift: 9.5,
    drag: 0.015,
    rof: 0.8,
    magSize: 10,
    reloadSec: 2.5,
    pellets: 1,
    adsFov: 22,
    moveSpeed: 4.4,
    maxRange: 54,
    boltDelaySec: 0.45,
    suppressed: true,
  }),
});

export function normalizeSavgWeapon(id) {
  return SAVG_WEAPONS[id] ? id : 'm4';
}

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

export function wrapYaw(rad) {
  let r = rad;
  while (r > Math.PI) r -= Math.PI * 2;
  while (r < -Math.PI) r += Math.PI * 2;
  return r;
}

export function getSavgAimDir(yaw, pitch) {
  const cp = Math.cos(pitch);
  return {
    x: -Math.sin(yaw) * cp,
    y: Math.sin(pitch),
    z: -Math.cos(yaw) * cp,
  };
}

export function getSavgEyeHeight(p) {
  const crouchDrop = (p.crouchBlend ?? (p.crouch ? 1 : 0)) * 0.60;
  const peekRise = (p.peekAmount ?? 0) * 0.48;
  return 1.60 - crouchDrop + peekRise;
}

export function getSavgPlayerCenterOffset(p) {
  const lean = (p.leanBlend ?? (p.lean || 0)) * 0.28;
  return {
    ox: Math.cos(p.yaw) * lean,
    oz: -Math.sin(p.yaw) * lean,
  };
}

// Segment vs vertical cylinder (capsule) returning earliest t in [0, 1] and hit point height y
function intersectSegmentCylinder(x0, y0, z0, x1, y1, z1, cx, cz, radius, minY, maxY) {
  const dx = x1 - x0;
  const dy = y1 - y0;
  const dz = z1 - z0;
  const fx = x0 - cx;
  const fz = z0 - cz;

  const a = dx * dx + dz * dz;
  if (a < 1e-8) {
    if (fx * fx + fz * fz <= radius * radius) {
      const yLo = Math.min(y0, y1);
      const yHi = Math.max(y0, y1);
      if (yHi >= minY && yLo <= maxY) {
        return { t: 0, y: clamp(y0, minY, maxY) };
      }
    }
    return null;
  }

  const b = 2 * (fx * dx + fz * dz);
  const c = fx * fx + fz * fz - radius * radius;
  let disc = b * b - 4 * a * c;
  if (disc < 0) return null;
  disc = Math.sqrt(disc);

  let t = (-b - disc) / (2 * a);
  if (t < 0 || t > 1) {
    // Check if segment starts inside cylinder
    if (c <= 0) {
      const y = y0;
      if (y >= minY && y <= maxY) return { t: 0, y };
    }
    t = (-b + disc) / (2 * a);
    if (t < 0 || t > 1) return null;
  }

  const hy = y0 + dy * t;
  if (hy < minY || hy > maxY) {
    // Check cap intersection on top/bottom
    if (Math.abs(dy) < 1e-8) return null;
    for (const capY of [minY, maxY]) {
      const tc = (capY - y0) / dy;
      if (tc >= 0 && tc <= 1) {
        const rx = x0 + dx * tc - cx;
        const rz = z0 + dz * tc - cz;
        if (rx * rx + rz * rz <= radius * radius) {
          return { t: tc, y: capY };
        }
      }
    }
    return null;
  }
  return { t, y: hy };
}

const AI_WEAPONS = ['m4', 'mp5', 'm4', 'm870', 'vsr10', 'mp5'];

export class SavgWorld {
  constructor(opts = {}) {
    this.perTeam = Math.max(2, Math.min(6, opts.perTeam ?? 6));
    this.humanWeaponId = normalizeSavgWeapon(opts.humanWeaponId || 'm4');
    this._nextId = 1;
    this.resetMatch(opts);
  }

  _id(prefix) {
    return `${prefix}_${this._nextId++}`;
  }

  resetMatch(opts = {}) {
    if (opts.humanWeaponId) this.humanWeaponId = normalizeSavgWeapon(opts.humanWeaponId);
    this._nextId = 1;
    this.elapsed = 0;
    this.tick = 0;
    this.roundNumber = 1;
    this.roundWins = { red: 0, yellow: 0 };
    this.matchEnded = false;
    this.matchWinner = null;
    this.events = [];
    this.stats = new Map();

    this.players = [];
    for (const team of ['red', 'yellow']) {
      for (let i = 0; i < this.perTeam; i++) {
        const isHuman = team === 'red' && i === 0;
        const wId = isHuman ? this.humanWeaponId : AI_WEAPONS[i % AI_WEAPONS.length];
        const id = `${team === 'red' ? 'red' : 'yel'}_${i + 1}`;
        const name = isHuman ? 'YOU' : `${team === 'red' ? 'RED' : 'YEL'}-${i + 1}`;
        const sp = SAVG_SPAWNS[team][i % SAVG_SPAWNS[team].length];
        const yaw = team === 'red' ? 0 : Math.PI;
        const spec = SAVG_WEAPONS[wId];
        this.stats.set(id, { kills: 0, hitsTaken: 0 });
        this.players.push({
          id,
          team,
          name,
          isHuman,
          slotIndex: i,
          weaponId: wId,
          nextWeaponId: wId,
          x: sp.x,
          y: 0,
          z: sp.z,
          vx: 0,
          vz: 0,
          yaw,
          pitch: 0,
          crouch: false,
          crouchBlend: 0,
          lean: 0,
          leanBlend: 0,
          peekAmount: 0,
          ads: false,
          adsBlend: 0,
          sprinting: false,
          ammo: spec.magSize,
          magSize: spec.magSize,
          reloadTimer: 0,
          fireCooldown: 0,
          boltTimer: 0,
          state: 'alive', // 'alive' | 'hit_exit' | 'out'
          hitCallTimer: 0,
          hitExitTimer: 0,
          hitExitX: SAVG_SAFETY_X,
          hitExitZ: 0,
          kills: 0,
          hitsTaken: 0,
          walkPhase: 0,
          recoilKick: 0,
        });
      }
    }

    this._resetRoundState();
    this.emitEvent({ type: 'roundStart', roundNumber: this.roundNumber });
  }

  _resetRoundState() {
    this.roundTimer = SAVG_ROUND_DURATION;
    this.roundPauseTimer = 0;
    this.roundWinner = null;
    this.roundReason = '';
    this.flagCapture = { red: 0, yellow: 0 };
    this.bbs = [];
    this.bbImpacts = [];

    for (const p of this.players) {
      const sp = SAVG_SPAWNS[p.team][p.slotIndex % SAVG_SPAWNS[p.team].length];
      p.weaponId = normalizeSavgWeapon(p.nextWeaponId || p.weaponId);
      const spec = SAVG_WEAPONS[p.weaponId];
      p.x = sp.x;
      p.y = 0;
      p.z = sp.z;
      p.vx = 0;
      p.vz = 0;
      p.yaw = p.team === 'red' ? 0 : Math.PI;
      p.pitch = 0;
      p.crouch = false;
      p.crouchBlend = 0;
      p.lean = 0;
      p.leanBlend = 0;
      p.peekAmount = 0;
      p.ads = false;
      p.adsBlend = 0;
      p.sprinting = false;
      p.ammo = spec.magSize;
      p.magSize = spec.magSize;
      p.reloadTimer = 0;
      p.fireCooldown = 0;
      p.boltTimer = 0;
      p.state = 'alive';
      p.hitCallTimer = 0;
      p.hitExitTimer = 0;
      p.hitExitX = SAVG_SAFETY_X;
      p.hitExitZ = clamp(sp.z, -5.5, 5.5);
      p.recoilKick = 0;
    }
  }

  emitEvent(ev) {
    this.events.push(ev);
  }

  consumeEvents() {
    if (!this.events.length) return [];
    const out = this.events;
    this.events = [];
    return out;
  }

  getPlayer(id) {
    return this.players.find((p) => p.id === id) || null;
  }

  setPlayerWeapon(id, weaponId) {
    const p = this.getPlayer(id);
    if (!p) return false;
    const wId = normalizeSavgWeapon(weaponId);
    p.nextWeaponId = wId;
    if (p.isHuman) this.humanWeaponId = wId;
    const inOpeningWindow = this.roundNumber === 1 && this.roundTimer > SAVG_ROUND_DURATION - 5;
    if (inOpeningWindow || this.roundPauseTimer > 0) {
      p.weaponId = wId;
      p.magSize = SAVG_WEAPONS[wId].magSize;
      p.ammo = p.magSize;
      p.reloadTimer = 0;
      p.boltTimer = 0;
    }
    return true;
  }

  _fireWeapon(p) {
    const spec = SAVG_WEAPONS[p.weaponId] || SAVG_WEAPONS.m4;
    if (p.ammo <= 0 || p.reloadTimer > 0 || p.fireCooldown > 0 || p.boltTimer > 0) return false;

    p.ammo--;
    p.fireCooldown = 1 / spec.rof;
    p.recoilKick = spec.id === 'm870' ? 1.0 : (spec.id === 'vsr10' ? 0.9 : 0.45);
    if (spec.boltDelaySec > 0) p.boltTimer = spec.boltDelaySec;

    const { ox, oz } = getSavgPlayerCenterOffset(p);
    const eyeY = getSavgEyeHeight(p);
    const dir = getSavgAimDir(p.yaw, p.pitch);
    const muzzleX = p.x + ox + dir.x * 0.52;
    const muzzleY = eyeY - 0.08 + dir.y * 0.52;
    const muzzleZ = p.z + oz + dir.z * 0.52;

    const patterns = spec.spreadPattern || [[0, 0]];
    for (const [dYaw, dPitch] of patterns) {
      const pDir = getSavgAimDir(p.yaw + dYaw, clamp(p.pitch + dPitch, -1.35, 1.35));
      const spd = spec.muzzleSpeed;
      this.bbs.push({
        id: this._id('bb'),
        ownerId: p.id,
        team: p.team,
        weaponId: spec.id,
        x: muzzleX,
        y: muzzleY,
        z: muzzleZ,
        vx: pDir.x * spd,
        vy: pDir.y * spd,
        vz: pDir.z * spd,
        age: 0,
        dist: 0,
        maxRange: spec.maxRange,
        trail: [{ x: muzzleX, y: muzzleY, z: muzzleZ }],
      });
    }

    this.emitEvent({
      type: 'bbFire',
      playerId: p.id,
      team: p.team,
      weaponId: spec.id,
      suppressed: Boolean(spec.suppressed),
      x: muzzleX,
      y: muzzleY,
      z: muzzleZ,
    });

    if (p.ammo <= 0) {
      p.reloadTimer = spec.reloadSec;
      this.emitEvent({ type: 'reload', playerId: p.id, weaponId: spec.id });
    }
    return true;
  }

  _markPlayerHit(victim, bb, hitY) {
    if (!victim || victim.state !== 'alive') return;
    const shooter = this.getPlayer(bb.ownerId);
    const spec = SAVG_WEAPONS[bb.weaponId] || SAVG_WEAPONS.m4;
    const headThreshold = victim.crouchBlend > 0.5 ? 0.96 : 1.50;
    const headHit = hitY >= headThreshold;

    victim.state = 'hit_exit';
    victim.hitCallTimer = 3.2;
    victim.hitExitTimer = 0;
    victim.hitExitX = SAVG_SAFETY_X;
    victim.hitExitZ = clamp(victim.z, -5.5, 5.5);
    victim.vx = 0;
    victim.vz = 0;
    victim.ads = false;
    victim.sprinting = false;
    victim.hitsTaken++;
    if (shooter) shooter.kills++;

    this.emitEvent({
      type: 'hitCall',
      killerId: shooter?.id || bb.ownerId,
      killerName: shooter?.name || bb.ownerId,
      killerTeam: bb.team,
      victimId: victim.id,
      victimName: victim.name,
      victimTeam: victim.team,
      weaponId: spec.id,
      weaponName: spec.short,
      headHit,
      x: victim.x,
      y: hitY,
      z: victim.z,
    });
  }

  _endRound(winner, reason) {
    if (this.roundPauseTimer > 0 || this.matchEnded) return;
    this.roundWinner = winner;
    this.roundReason = reason;
    if (winner === 'red' || winner === 'yellow') {
      this.roundWins[winner]++;
    }
    this.emitEvent({
      type: 'roundEnd',
      roundNumber: this.roundNumber,
      winner,
      reason,
      roundWins: { ...this.roundWins },
    });

    if (this.roundWins.red >= SAVG_ROUNDS_TO_WIN || this.roundWins.yellow >= SAVG_ROUNDS_TO_WIN) {
      this.matchEnded = true;
      this.matchWinner = this.roundWins.red >= SAVG_ROUNDS_TO_WIN ? 'red' : 'yellow';
      this.emitEvent({
        type: 'matchEnd',
        winner: this.matchWinner,
        roundWins: { ...this.roundWins },
      });
    } else {
      this.roundPauseTimer = SAVG_ROUND_PAUSE;
    }
  }

  _checkRoundEnd() {
    if (this.roundPauseTimer > 0 || this.matchEnded) return;
    const redAlive = this.players.filter((p) => p.team === 'red' && p.state === 'alive').length;
    const yelAlive = this.players.filter((p) => p.team === 'yellow' && p.state === 'alive').length;

    if (redAlive === 0 && yelAlive === 0) {
      this._endRound('draw', '相打ちドロー');
      return;
    }
    if (yelAlive === 0) {
      this._endRound('red', '相手殲滅');
      return;
    }
    if (redAlive === 0) {
      this._endRound('yellow', '相手殲滅');
      return;
    }
    if (this.flagCapture.red >= SAVG_FLAG_HOLD_SEC) {
      this._endRound('red', 'フラッグ奪取！');
      return;
    }
    if (this.flagCapture.yellow >= SAVG_FLAG_HOLD_SEC) {
      this._endRound('yellow', 'フラッグ奪取！');
      return;
    }
    if (this.roundTimer <= 0) {
      if (redAlive > yelAlive) this._endRound('red', `時間終了（生存 ${redAlive} vs ${yelAlive}）`);
      else if (yelAlive > redAlive) this._endRound('yellow', `時間終了（生存 ${yelAlive} vs ${redAlive}）`);
      else this._endRound('draw', `時間終了（同数 ${redAlive} vs ${yelAlive}）`);
    }
  }

  step(inputs = {}, dt = SAVG_SIM_DT) {
    if (this.matchEnded) return;
    this.tick++;
    this.elapsed += dt;

    // Inter-round pause countdown
    if (this.roundPauseTimer > 0) {
      this.roundPauseTimer = Math.max(0, this.roundPauseTimer - dt);
      this._stepEliminatedWalkers(dt);
      if (this.roundPauseTimer <= 0) {
        this.roundNumber++;
        this._resetRoundState();
        this.emitEvent({ type: 'roundStart', roundNumber: this.roundNumber });
      }
      return;
    }

    this.roundTimer = Math.max(0, this.roundTimer - dt);

    // 1. Update players
    for (const p of this.players) {
      if (p.recoilKick > 0) p.recoilKick = Math.max(0, p.recoilKick - dt * 5.5);

      if (p.state !== 'alive') {
        this._stepEliminatedPlayer(p, dt);
        continue;
      }

      const inp = inputs[p.id] || {};
      const spec = SAVG_WEAPONS[p.weaponId] || SAVG_WEAPONS.m4;

      if (typeof inp.yaw === 'number') p.yaw = wrapYaw(inp.yaw);
      if (typeof inp.pitch === 'number') p.pitch = clamp(inp.pitch, -1.3, 1.3);
      if (typeof inp.crouch === 'boolean') p.crouch = inp.crouch;
      if (typeof inp.lean === 'number') p.lean = clamp(Math.round(inp.lean), -1, 1);
      if (typeof inp.ads === 'boolean') p.ads = inp.ads;

      const forward = clamp(Number(inp.forward) || 0, -1, 1);
      const right = clamp(Number(inp.right) || 0, -1, 1);
      p.sprinting = Boolean(inp.sprint && forward > 0.25 && !p.ads && !p.reloadTimer);
      if (p.sprinting) p.crouch = false;

      if (inp.reload && p.reloadTimer <= 0 && p.ammo < p.magSize) {
        p.reloadTimer = spec.reloadSec;
        this.emitEvent({ type: 'reload', playerId: p.id, weaponId: spec.id });
      }

      if (p.fireCooldown > 0) p.fireCooldown = Math.max(0, p.fireCooldown - dt);
      if (p.boltTimer > 0) p.boltTimer = Math.max(0, p.boltTimer - dt);
      if (p.reloadTimer > 0) {
        p.reloadTimer = Math.max(0, p.reloadTimer - dt);
        if (p.reloadTimer <= 0) {
          p.ammo = p.magSize;
        }
      }

      // Smooth stance blends
      const crouchGoal = p.crouch ? 1 : 0;
      p.crouchBlend += (crouchGoal - p.crouchBlend) * Math.min(1, dt * 11);
      const leanGoal = p.lean;
      p.leanBlend += (leanGoal - p.leanBlend) * Math.min(1, dt * 10);
      const adsGoal = p.ads ? 1 : 0;
      p.adsBlend += (adsGoal - p.adsBlend) * Math.min(1, dt * 12);

      // Auto cover peek when crouching behind waist-high cover & aiming
      const nearCover = p.crouch && p.ads ? getNearbyLowCover(p.x, p.z, p.yaw) : null;
      const peekGoal = nearCover ? 1 : 0;
      p.peekAmount += (peekGoal - p.peekAmount) * Math.min(1, dt * 10);

      // Movement along player local forward (-Z at yaw=0) & right (+X at yaw=0)
      const fwdX = -Math.sin(p.yaw);
      const fwdZ = -Math.cos(p.yaw);
      const rgtX = Math.cos(p.yaw);
      const rgtZ = -Math.sin(p.yaw);
      let mx = fwdX * forward + rgtX * right;
      let mz = fwdZ * forward + rgtZ * right;
      const mag = Math.hypot(mx, mz);
      if (mag > 1) { mx /= mag; mz /= mag; }

      let speed = spec.moveSpeed;
      if (p.sprinting) speed *= 1.32;
      else if (p.crouch) speed *= 0.62;
      else if (p.ads) speed *= 0.72;

      p.vx = mx * speed;
      p.vz = mz * speed;
      const resolved = resolveSavgMovement(p.x + p.vx * dt, p.z + p.vz * dt, SAVG_PLAYER_RADIUS, false);
      p.x = resolved.x;
      p.z = resolved.z;

      const curSpeed = Math.hypot(mx, mz) * speed;
      if (curSpeed > 0.25) p.walkPhase += dt * (curSpeed * 2.3);

      if (inp.fire) {
        this._fireWeapon(p);
      }
    }

    // 2. Soft player-to-player separation so teammates never overlap inside doorways
    for (let i = 0; i < this.players.length; i++) {
      const a = this.players[i];
      if (a.state !== 'alive') continue;
      for (let j = i + 1; j < this.players.length; j++) {
        const b = this.players[j];
        if (b.state !== 'alive') continue;
        const dx = b.x - a.x;
        const dz = b.z - a.z;
        const d = Math.hypot(dx, dz);
        const minD = SAVG_PLAYER_RADIUS * 2.0;
        if (d > 1e-4 && d < minD) {
          const push = (minD - d) * 0.45;
          const nx = dx / d;
          const nz = dz / d;
          const ra = resolveSavgMovement(a.x - nx * push, a.z - nz * push, SAVG_PLAYER_RADIUS, false);
          const rb = resolveSavgMovement(b.x + nx * push, b.z + nz * push, SAVG_PLAYER_RADIUS, false);
          a.x = ra.x; a.z = ra.z;
          b.x = rb.x; b.z = rb.z;
        }
      }
    }

    // 3. Step 6mm Hop-Up White BBs with ray-swept collision
    for (let i = this.bbs.length - 1; i >= 0; i--) {
      const bb = this.bbs[i];
      const spec = SAVG_WEAPONS[bb.weaponId] || SAVG_WEAPONS.m4;
      const x0 = bb.x;
      const y0 = bb.y;
      const z0 = bb.z;

      const speed = Math.hypot(bb.vx, bb.vy, bb.vz);
      const dragFactor = Math.max(0.2, 1 - spec.drag * speed * dt);
      const hopLift = spec.hopLift * Math.min(1.05, speed / Math.max(1, spec.muzzleSpeed));

      bb.vx *= dragFactor;
      bb.vz *= dragFactor;
      bb.vy = bb.vy * dragFactor + (-SAVG_BB_GRAVITY + hopLift) * dt;

      const x1 = x0 + bb.vx * dt;
      const y1 = y0 + bb.vy * dt;
      const z1 = z0 + bb.vz * dt;
      const segDx = x1 - x0;
      const segDy = y1 - y0;
      const segDz = z1 - z0;
      const segLen = Math.hypot(segDx, segDy, segDz);

      if (segLen < 1e-6) {
        this.bbs.splice(i, 1);
        continue;
      }

      // Check cover hit along swept segment
      const coverHit = raycastSavgCovers(x0, y0, z0, segDx / segLen, segDy / segLen, segDz / segLen, segLen);
      let bestT = coverHit ? coverHit.dist / segLen : Infinity;
      let hitVictim = null;
      let hitY = 0;

      // Check opposing alive players (1-hit elimination!)
      for (const p of this.players) {
        if (p.state !== 'alive' || p.team === bb.team) continue;
        const { ox, oz } = getSavgPlayerCenterOffset(p);
        const topY = p.crouchBlend > 0.5 ? (1.18 + (p.peekAmount ?? 0) * 0.45) : 1.76;
        const res = intersectSegmentCylinder(x0, y0, z0, x1, y1, z1, p.x + ox, p.z + oz, SAVG_PLAYER_RADIUS, 0, topY);
        if (res && res.t < bestT) {
          bestT = res.t;
          hitVictim = p;
          hitY = res.y;
        }
      }

      if (hitVictim) {
        this._markPlayerHit(hitVictim, bb, hitY);
        this.bbs.splice(i, 1);
        continue;
      }

      if (coverHit) {
        this.bbImpacts.push({
          x: coverHit.x,
          y: coverHit.y,
          z: coverHit.z,
          surface: coverHit.surface,
          timer: 0.45,
          maxTimer: 0.45,
        });
        if (this.bbImpacts.length > 32) this.bbImpacts.shift();
        this.emitEvent({
          type: 'bbImpact',
          surface: coverHit.surface,
          x: coverHit.x,
          y: coverHit.y,
          z: coverHit.z,
        });
        this.bbs.splice(i, 1);
        continue;
      }

      bb.x = x1;
      bb.y = y1;
      bb.z = z1;
      bb.age += dt;
      bb.dist += segLen;
      bb.trail.push({ x: x1, y: y1, z: z1 });
      if (bb.trail.length > 8) bb.trail.shift();

      if (
        bb.y <= 0 ||
        bb.age >= 1.2 ||
        bb.dist >= bb.maxRange ||
        Math.abs(bb.x) > SAVG_HALF_X + 2 ||
        Math.abs(bb.z) > SAVG_HALF_Z + 2
      ) {
        if (bb.y <= 0) {
          this.bbImpacts.push({ x: bb.x, y: 0.04, z: bb.z, surface: 'ground', timer: 0.35, maxTimer: 0.35 });
          if (this.bbImpacts.length > 32) this.bbImpacts.shift();
        }
        this.bbs.splice(i, 1);
      }
    }

    // 4. Decay impact FX timers
    for (let i = this.bbImpacts.length - 1; i >= 0; i--) {
      this.bbImpacts[i].timer -= dt;
      if (this.bbImpacts[i].timer <= 0) this.bbImpacts.splice(i, 1);
    }

    // 5. Flag capture progress
    const redAtEnemyFlag = this.players.some(
      (p) => p.team === 'red' && p.state === 'alive' && Math.hypot(p.x - SAVG_FLAGS.yellow.x, p.z - SAVG_FLAGS.yellow.z) <= SAVG_FLAG_RADIUS,
    );
    const yelAtEnemyFlag = this.players.some(
      (p) => p.team === 'yellow' && p.state === 'alive' && Math.hypot(p.x - SAVG_FLAGS.red.x, p.z - SAVG_FLAGS.red.z) <= SAVG_FLAG_RADIUS,
    );
    this.flagCapture.red = redAtEnemyFlag
      ? Math.min(SAVG_FLAG_HOLD_SEC, this.flagCapture.red + dt)
      : Math.max(0, this.flagCapture.red - dt * 0.6);
    this.flagCapture.yellow = yelAtEnemyFlag
      ? Math.min(SAVG_FLAG_HOLD_SEC, this.flagCapture.yellow + dt)
      : Math.max(0, this.flagCapture.yellow - dt * 0.6);

    this._checkRoundEnd();
  }

  _stepEliminatedWalkers(dt) {
    for (const p of this.players) {
      if (p.state !== 'alive') this._stepEliminatedPlayer(p, dt);
    }
  }

  _stepEliminatedPlayer(p, dt) {
    if (p.hitCallTimer > 0) p.hitCallTimer = Math.max(0, p.hitCallTimer - dt);
    if (p.state === 'out') {
      p.vx = 0;
      p.vz = 0;
      return;
    }
    p.hitExitTimer += dt;
    // Walk through the east exit gate (z in [-8, +8]) out to safety line SAVG_SAFETY_X
    const targetX = p.x < SAVG_HALF_X - 0.6 && Math.abs(p.z) > 6.0 ? SAVG_HALF_X - 2.5 : SAVG_SAFETY_X;
    const targetZ = p.x < SAVG_HALF_X - 0.6 ? clamp(p.z, -5.2, 5.2) : p.hitExitZ;
    const dx = targetX - p.x;
    const dz = targetZ - p.z;
    const d = Math.hypot(dx, dz);
    if (p.x >= SAVG_SAFETY_X - 0.4 || p.hitExitTimer >= 9.0) {
      p.state = 'out';
      p.vx = 0;
      p.vz = 0;
      return;
    }
    if (d > 0.15) {
      const spd = 2.6;
      const nx = (dx / d) * spd;
      const nz = (dz / d) * spd;
      const res = resolveSavgMovement(p.x + nx * dt, p.z + nz * dt, SAVG_PLAYER_RADIUS, true);
      p.vx = (res.x - p.x) / Math.max(1e-4, dt);
      p.vz = (res.z - p.z) / Math.max(1e-4, dt);
      p.x = res.x;
      p.z = res.z;
      p.yaw = Math.atan2(-nx, -nz);
      p.walkPhase += dt * 6.0;
    } else {
      p.state = 'out';
      p.vx = 0;
      p.vz = 0;
    }
  }

  getSnapshot() {
    return {
      elapsed: this.elapsed,
      roundNumber: this.roundNumber,
      roundTimer: this.roundTimer,
      roundPauseTimer: this.roundPauseTimer,
      roundWinner: this.roundWinner,
      roundReason: this.roundReason,
      roundWins: { ...this.roundWins },
      roundsToWin: SAVG_ROUNDS_TO_WIN,
      matchEnded: this.matchEnded,
      matchWinner: this.matchWinner,
      flagCapture: { ...this.flagCapture },
      flagHoldSec: SAVG_FLAG_HOLD_SEC,
      aliveCounts: {
        red: this.players.filter((p) => p.team === 'red' && p.state === 'alive').length,
        yellow: this.players.filter((p) => p.team === 'yellow' && p.state === 'alive').length,
      },
      players: this.players.map((p) => ({ ...p })),
      bbs: this.bbs.map((b) => ({ ...b, trail: [...b.trail] })),
      bbImpacts: this.bbImpacts.map((m) => ({ ...m })),
      events: this.consumeEvents(),
    };
  }
}

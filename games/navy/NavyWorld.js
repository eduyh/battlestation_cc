// Pure deterministic simulation for BATTLE STATION : NAVY (WW2 Prototype)
// Asymmetric Destroyer vs Submarine + 3 AI Convoy Freighters (~10-min pacing).
// Right-handed Y-up coordinates (+X east, +Y up, -Z north); yaw=0 faces -Z.

export const NAVY_SIM_DT = 1 / 60;
export const NAVY_MAP_HALF = 1150;
export const NAVY_CONVOY_ESCAPE_Z = -920;
export const NAVY_THERMOCLINE_Y = -48;
export const NAVY_TORPEDO_SPEED = 20;
export const NAVY_SONAR_SPEED = 460;
export const NAVY_SONAR_MAX_RANGE = 900;
export const NAVY_CHARGE_SINK_RATE = 11.5;

// 90-degree stern propeller blind spot (baffles): rear ±45° gives NO passive contacts.
export const NAVY_BAFFLES_HALF_RAD = (45 * Math.PI) / 180;
export const NAVY_DOME_MAX_AZ_RAD = Math.PI - NAVY_BAFFLES_HALF_RAD; // 135° (270° forward arc)

export const NAVY_PERISCOPE_READY_Y = -9.5;
export const NAVY_DOME_NEAR_DIST = 160;
export const NAVY_DOME_MID_DIST = 420;
export const NAVY_DOME_FAR_DIST = 950;
export const NAVY_THERMOCLINE_SONAR_DIST = 320;

export const NAVY_DEPTH_LAYERS = Object.freeze([
  Object.freeze({ id: 'shallow', label: '浅（潜望鏡深度）', short: '浅', y: -5.5, color: '#7dff9b', chargeTargetY: -10 }),
  Object.freeze({ id: 'mid', label: '中（潜航）', short: '中', y: -28, color: '#5fd4ff', chargeTargetY: -30 }),
  Object.freeze({ id: 'deep', label: '深（深海）', short: '深', y: -65, color: '#b58cff', chargeTargetY: -65 }),
]);

export const NAVY_THROTTLE_LABELS_SUB = Object.freeze(['静寂', '微速', '巡航', '全速']);
export const NAVY_THROTTLE_LABELS_DD = Object.freeze(['停止', '微速', '巡航', '全速']);

export const NAVY_SPREAD_MODES = Object.freeze([
  Object.freeze({ id: 'narrow', label: '狭（3°）', short: '狭', halfAngleRad: (3 * Math.PI) / 180 }),
  Object.freeze({ id: 'mid', label: '中（8°）', short: '中', halfAngleRad: (8 * Math.PI) / 180 }),
  Object.freeze({ id: 'wide', label: '広（16°）', short: '広', halfAngleRad: (16 * Math.PI) / 180 }),
]);

const SUB_SPEEDS = [0, 2.8, 5.2, 8.2];
const SUB_NOISE_RADII = [0, 110, 260, 480];
const DD_SPEEDS = [0, 4.2, 8.5, 13.5];
const DD_SELF_NOISE = [0.06, 0.22, 0.54, 0.96];
const DD_NOISE_RADII = [50, 210, 440, 740];
const CONVOY_BASE_SPEED = 3.2;

export const NAVY_ISLETS = Object.freeze([
  Object.freeze({ id: 'isle_w1', x: -680, z: 220, r: 84, h: 40 }),
  Object.freeze({ id: 'isle_w2', x: -560, z: -430, r: 72, h: 34 }),
  Object.freeze({ id: 'isle_e1', x: 700, z: 80, r: 80, h: 36 }),
  Object.freeze({ id: 'isle_e2', x: 580, z: -520, r: 76, h: 30 }),
]);

export function wrapNavyAngle(a) {
  let x = a;
  while (x > Math.PI) x -= Math.PI * 2;
  while (x < -Math.PI) x += Math.PI * 2;
  return x;
}

export function forwardFromYaw(yaw) {
  return { x: -Math.sin(yaw), z: -Math.cos(yaw) };
}

export function yawFromDelta(dx, dz) {
  return Math.atan2(-dx, -dz);
}

/**
 * Ship-relative azimuth in [-π, +π]:
 * 0 = bow, +π/2 = starboard, -π/2 = port, ±π = stern.
 */
export function relativeAzimuth(ship, tx, tz) {
  const dx = tx - ship.x;
  const dz = tz - ship.z;
  const fwdX = -Math.sin(ship.yaw);
  const fwdZ = -Math.cos(ship.yaw);
  const rgtX = Math.cos(ship.yaw);
  const rgtZ = -Math.sin(ship.yaw);
  const fwdDot = dx * fwdX + dz * fwdZ;
  const rgtDot = dx * rgtX + dz * rgtZ;
  return Math.atan2(rgtDot, fwdDot);
}

export function classifyDomeTier(dist) {
  if (dist < NAVY_DOME_NEAR_DIST) return 'near';
  if (dist < NAVY_DOME_MID_DIST) return 'mid';
  return 'far';
}

/**
 * Pure quadratic intercept solver used identically by HUD lead guide and AI submarine.
 * Returns { valid, time, x, z, yaw } or { valid: false }.
 */
export function computeTorpedoIntercept(subPos, targetPos, targetVel, torpSpeed = NAVY_TORPEDO_SPEED) {
  const rx = targetPos.x - subPos.x;
  const rz = targetPos.z - subPos.z;
  const vx = targetVel.x || 0;
  const vz = targetVel.z || 0;

  const a = vx * vx + vz * vz - torpSpeed * torpSpeed;
  const b = 2 * (rx * vx + rz * vz);
  const c = rx * rx + rz * rz;

  let t = -1;
  if (Math.abs(a) < 1e-5) {
    if (Math.abs(b) > 1e-5) t = -c / b;
  } else {
    const disc = b * b - 4 * a * c;
    if (disc >= 0) {
      const sq = Math.sqrt(disc);
      const t1 = (-b - sq) / (2 * a);
      const t2 = (-b + sq) / (2 * a);
      const pos = [t1, t2].filter((v) => v > 0.05).sort((u, v) => u - v);
      if (pos.length > 0) t = pos[0];
    }
  }
  if (!Number.isFinite(t) || t <= 0 || t > 60) {
    return { valid: false, time: 0, x: targetPos.x, z: targetPos.z, yaw: yawFromDelta(rx, rz) };
  }
  const ix = targetPos.x + vx * t;
  const iz = targetPos.z + vz * t;
  return {
    valid: true,
    time: t,
    x: ix,
    z: iz,
    yaw: yawFromDelta(ix - subPos.x, iz - subPos.z),
  };
}

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

function pushOutOfIslets(ent, radius) {
  for (const isle of NAVY_ISLETS) {
    const dx = ent.x - isle.x;
    const dz = ent.z - isle.z;
    const d = Math.hypot(dx, dz);
    const minD = isle.r + radius;
    if (d < minD) {
      const nx = d > 1e-3 ? dx / d : 1;
      const nz = d > 1e-3 ? dz / d : 0;
      ent.x = isle.x + nx * minD;
      ent.z = isle.z + nz * minD;
    }
  }
  ent.x = clamp(ent.x, -NAVY_MAP_HALF + radius, NAVY_MAP_HALF - radius);
  ent.z = clamp(ent.z, -NAVY_MAP_HALF + radius, NAVY_MAP_HALF - radius);
}

function bearingLabel(dx, dz) {
  const deg = ((Math.atan2(dx, -dz) * 180) / Math.PI + 360) % 360;
  const dirs = ['北', '北東', '東', '南東', '南', '南西', '西', '北西'];
  return dirs[Math.round(deg / 45) % 8];
}

export class NavyWorld {
  constructor(opts = {}) {
    this.seed = opts.seed ?? 42;
    this._nextId = 1;
    this.resetMatch();
  }

  _id(prefix) {
    return `${prefix}_${this._nextId++}`;
  }

  resetMatch() {
    this._nextId = 1;
    this.elapsed = 0;
    this.tick = 0;
    this.ended = false;
    this.winner = null; // 'sub' | 'dd'
    this.endReason = '';
    this.events = [];
    this.stats = {
      torpedoesFired: 0,
      torpedoesHit: 0,
      chargesDropped: 0,
      sonarPings: 0,
      freightersSunk: 0,
      freightersEscaped: 0,
    };

    // 3 convoy freighters sailing north (-Z) — ~9 min transit to -920
    this.convoy = [
      { id: 'cv1', name: '輸送船 アルファ', x: -115, z: 760, yaw: 0, speed: CONVOY_BASE_SPEED, hp: 100, maxHp: 100, alive: true, escaped: false, hitRadius: 24, sinkTimer: 0, evadeTimer: 0, evadeDir: 1, baseX: -115 },
      { id: 'cv2', name: '輸送船 ブラボー', x: 0, z: 850, yaw: 0, speed: CONVOY_BASE_SPEED, hp: 100, maxHp: 100, alive: true, escaped: false, hitRadius: 24, sinkTimer: 0, evadeTimer: 0, evadeDir: -1, baseX: 0 },
      { id: 'cv3', name: '輸送船 チャーリー', x: 115, z: 780, yaw: 0, speed: CONVOY_BASE_SPEED, hp: 100, maxHp: 100, alive: true, escaped: false, hitRadius: 24, sinkTimer: 0, evadeTimer: 0, evadeDir: 1, baseX: 115 },
    ];

    // Destroyer escort slightly ahead of convoy
    this.dd = {
      id: 'dd1',
      role: 'dd',
      name: '駆逐艦 フレッチャー',
      x: 40,
      z: 580,
      yaw: 0,
      speed: 5.5,
      throttleNotch: 1,
      selfNoise: DD_SELF_NOISE[1],
      noiseRadius: DD_NOISE_RADII[1],
      hp: 120,
      maxHp: 120,
      alive: true,
      hitRadius: 20,
      sinkTimer: 0,
      sonarCooldown: 0,
      chargeDepthLayer: 1, // default mid
      chargeCooldown: 0,
      gunCooldown: 0,
      smokeCooldown: 0,
      smokeCharges: 3,
      wake: [],
    };

    // Submarine positioned on forward-port flank so convoy is audible on the forward 270° dome
    this.sub = {
      id: 'sub1',
      role: 'sub',
      name: '潜水艦 U-47',
      x: -310,
      z: 290,
      yaw: Math.PI * 0.72,
      speed: 2.8,
      throttleNotch: 1,
      depthLayer: 1, // mid
      depthY: NAVY_DEPTH_LAYERS[1].y,
      periscopeReady: false,
      battery: 100,
      maxBattery: 100,
      noiseRadius: SUB_NOISE_RADII[1],
      hp: 100,
      maxHp: 100,
      alive: true,
      hitRadius: 15,
      sinkTimer: 0,
      torpedoAmmo: 12,
      tubeReloads: [0, 0, 0, 0],
      spreadMode: 1, // mid
      decoyAmmo: 3,
      decoyCooldown: 0,
      pingWarning: null, // { bearing, relAz, dirText, dist, timer }
      spottedTimer: 0,
      // Physical control room reactions (WW2 immersive feedback)
      shake: 0,
      lampFlicker: 0,
      steamTimer: 0,
      pingFlash: null, // { relAz, timer, maxTimer }
      wake: [],
    };

    this.torpedoes = [];
    this.depthCharges = [];
    this.sonarWaves = [];
    this.sonarEchoes = [];
    this.decoys = [];
    this.smokes = [];
    this.blasts = [];
    this.oilSlicks = [];
    this.passiveForSub = [];
    this.passiveForDd = [];
    this.subDomeContacts = [];
    this.ddDomeContacts = [];
    this.aiState = {
      dd: { patrolPhase: 0, searchTimer: 0, targetEcho: null },
      sub: { phase: 'approach', flankSide: -1, aimHold: 0, evadeTimer: 0 },
    };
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

  getShipVelocity(ship) {
    const f = forwardFromYaw(ship.yaw);
    return { x: f.x * ship.speed, z: f.z * ship.speed };
  }

  _triggerSubReaction(shakeAmt, flickerSec = 0, steamSec = 0) {
    if (!this.sub.alive) return;
    this.sub.shake = Math.min(1.5, Math.max(this.sub.shake, shakeAmt));
    if (flickerSec > 0) this.sub.lampFlicker = Math.max(this.sub.lampFlicker, flickerSec);
    if (steamSec > 0) this.sub.steamTimer = Math.max(this.sub.steamTimer, steamSec);
  }

  triggerSonarPing() {
    if (!this.dd.alive || this.ended || this.dd.sonarCooldown > 0) return false;
    this.dd.sonarCooldown = 10.0;
    this.stats.sonarPings++;
    this.sonarWaves.push({
      id: this._id('ping'),
      x: this.dd.x,
      z: this.dd.z,
      radius: 10,
      maxRadius: NAVY_SONAR_MAX_RANGE,
      speed: NAVY_SONAR_SPEED,
      hitSub: false,
      hitDecoys: new Set(),
    });
    this.emitEvent({ type: 'sonarPing', x: this.dd.x, z: this.dd.z });
    return true;
  }

  dropDepthCharges() {
    if (!this.dd.alive || this.ended || this.dd.chargeCooldown > 0) return false;
    const subDist = Math.hypot(this.sub.x - this.dd.x, this.sub.z - this.dd.z);
    if (this.sub.alive && this.sub.depthLayer === 0 && subDist < 340 && this.dd.gunCooldown <= 0) {
      this.dd.gunCooldown = 4.2;
      const dmg = Math.round(clamp(22 * (1 - subDist / 420), 10, 22));
      this._damageSub(dmg, '駆逐艦 主砲');
      this.emitEvent({ type: 'deckGun', from: [this.dd.x, 4, this.dd.z], to: [this.sub.x, 0, this.sub.z] });
    }
    this.dd.chargeCooldown = 4.5;
    const f = forwardFromYaw(this.dd.yaw);
    const targetY = NAVY_DEPTH_LAYERS[this.dd.chargeDepthLayer].chargeTargetY;
    const offsets = [-14, -24];
    for (const off of offsets) {
      this.depthCharges.push({
        id: this._id('dc'),
        x: this.dd.x + f.x * off + (off === -14 ? -4.5 : 4.5),
        y: -1.5,
        z: this.dd.z + f.z * off,
        vx: f.x * 1.1,
        vz: f.z * 1.1,
        targetLayer: this.dd.chargeDepthLayer,
        targetY,
        detonated: false,
      });
      this.stats.chargesDropped++;
    }
    this.emitEvent({ type: 'depthChargeDrop', x: this.dd.x, z: this.dd.z, layer: this.dd.chargeDepthLayer });
    return true;
  }

  deploySmoke() {
    if (!this.dd.alive || this.ended || this.dd.smokeCooldown > 0 || this.dd.smokeCharges <= 0) return false;
    this.dd.smokeCharges--;
    this.dd.smokeCooldown = 28;
    const f = forwardFromYaw(this.dd.yaw);
    for (let i = 0; i < 3; i++) {
      this.smokes.push({
        id: this._id('smk'),
        x: this.dd.x - f.x * (22 + i * 28),
        z: this.dd.z - f.z * (22 + i * 28),
        radius: 62,
        timer: 26,
        maxTimer: 26,
      });
    }
    this.emitEvent({ type: 'smokeDeploy', x: this.dd.x, z: this.dd.z });
    return true;
  }

  fireTorpedoSalvo(aimYaw = null) {
    if (!this.sub.alive || this.ended) return 0;
    if (this.sub.depthLayer === 2) {
      this.emitEvent({ type: 'torpedoBlocked', reason: '深海からは雷撃不可（浅〜中で発射）' });
      return 0;
    }
    const readyTubes = [];
    for (let i = 0; i < this.sub.tubeReloads.length; i++) {
      if (this.sub.tubeReloads[i] <= 0 && readyTubes.length < 3) readyTubes.push(i);
    }
    if (readyTubes.length === 0 || this.sub.torpedoAmmo <= 0) {
      this.emitEvent({ type: 'torpedoBlocked', reason: this.sub.torpedoAmmo <= 0 ? '魚雷残弾なし' : '魚雷管 装填中' });
      return 0;
    }

    const baseYaw = typeof aimYaw === 'number' ? aimYaw : this.sub.yaw;
    const spread = NAVY_SPREAD_MODES[this.sub.spreadMode]?.halfAngleRad ?? ((8 * Math.PI) / 180);
    const count = Math.min(readyTubes.length, this.sub.torpedoAmmo);
    const fBase = forwardFromYaw(baseYaw);
    let launched = 0;
    for (let i = 0; i < count; i++) {
      const frac = count === 1 ? 0 : (i / (count - 1)) * 2 - 1;
      const yaw = wrapNavyAngle(baseYaw + frac * spread);
      const dir = forwardFromYaw(yaw);
      this.sub.tubeReloads[readyTubes[i]] = 28.0;
      this.sub.torpedoAmmo--;
      this.torpedoes.push({
        id: this._id('torp'),
        x: this.sub.x + fBase.x * 16 + dir.x * 4,
        y: -2.2,
        z: this.sub.z + fBase.z * 16 + dir.z * 4,
        yaw,
        speed: NAVY_TORPEDO_SPEED,
        dist: 0,
        maxRange: 1100,
        armed: false,
        trail: [{ x: this.sub.x + fBase.x * 16, z: this.sub.z + fBase.z * 16 }],
      });
      launched++;
      this.stats.torpedoesFired++;
    }
    // Bubble transient & slight deck kick
    this.sub.noiseRadius = Math.max(this.sub.noiseRadius, 420);
    this.sub.spottedTimer = Math.max(this.sub.spottedTimer, 3.0);
    this._triggerSubReaction(0.22, 0.25, 0);
    this.emitEvent({ type: 'torpedoLaunch', x: this.sub.x, z: this.sub.z, count: launched });
    return launched;
  }

  dropDecoy() {
    if (!this.sub.alive || this.ended || this.sub.decoyCooldown > 0 || this.sub.decoyAmmo <= 0) return false;
    this.sub.decoyAmmo--;
    this.sub.decoyCooldown = 18;
    this.decoys.push({
      id: this._id('decoy'),
      x: this.sub.x,
      y: this.sub.depthY,
      z: this.sub.z,
      depthLayer: this.sub.depthLayer,
      timer: 18,
      noiseRadius: 420,
    });
    this.emitEvent({ type: 'decoyDrop', x: this.sub.x, z: this.sub.z });
    return true;
  }

  setSubDepthLayer(layer) {
    const next = clamp(Math.round(layer), 0, 2);
    if (next !== this.sub.depthLayer) {
      this.sub.depthLayer = next;
      this.emitEvent({ type: 'subDepthChange', layer: next });
    }
  }

  setDdChargeDepthLayer(layer) {
    const next = clamp(Math.round(layer), 0, 2);
    if (next !== this.dd.chargeDepthLayer) {
      this.dd.chargeDepthLayer = next;
    }
  }

  _damageSub(dmg, source) {
    if (!this.sub.alive || dmg <= 0) return;
    this.sub.hp = Math.max(0, this.sub.hp - dmg);
    this._triggerSubReaction(clamp(0.45 + dmg / 40, 0.5, 1.4), 1.8, 3.0);
    this.emitEvent({ type: 'subHit', dmg, source, hp: this.sub.hp });
    if (this.sub.hp <= 0) {
      this.sub.alive = false;
      this.oilSlicks.push({ x: this.sub.x, z: this.sub.z, radius: 68, timer: 160 });
      this.emitEvent({ type: 'shipSunk', ship: this.sub.name, role: 'sub', x: this.sub.x, z: this.sub.z });
      this._checkWin();
    }
  }

  _checkWin() {
    if (this.ended) return;
    const sunkFreighters = this.convoy.filter((c) => !c.alive).length;
    const escapedFreighters = this.convoy.filter((c) => c.escaped).length;
    this.stats.freightersSunk = sunkFreighters;
    this.stats.freightersEscaped = escapedFreighters;

    if (!this.sub.alive) {
      this.ended = true;
      this.winner = 'dd';
      this.endReason = '潜水艦を撃沈';
      this.emitEvent({ type: 'matchEnd', winner: 'dd', reason: this.endReason });
    } else if (!this.dd.alive) {
      this.ended = true;
      this.winner = 'sub';
      this.endReason = '護衛駆逐艦を撃沈';
      this.emitEvent({ type: 'matchEnd', winner: 'sub', reason: this.endReason });
    } else if (sunkFreighters >= 2) {
      this.ended = true;
      this.winner = 'sub';
      this.endReason = `輸送船 ${sunkFreighters} 隻を撃沈`;
      this.emitEvent({ type: 'matchEnd', winner: 'sub', reason: this.endReason });
    } else if (escapedFreighters >= 2) {
      this.ended = true;
      this.winner = 'dd';
      this.endReason = `輸送船 ${escapedFreighters} 隻が海域脱出`;
      this.emitEvent({ type: 'matchEnd', winner: 'dd', reason: this.endReason });
    }
  }

  _lineBlockedBySmoke(p0, p1) {
    if (!this.smokes.length) return false;
    const dx = p1.x - p0.x;
    const dz = p1.z - p0.z;
    const lenSq = dx * dx + dz * dz;
    if (lenSq < 1) return false;
    for (const s of this.smokes) {
      const t = clamp(((s.x - p0.x) * dx + (s.z - p0.z) * dz) / lenSq, 0, 1);
      const px = p0.x + dx * t;
      const pz = p0.z + dz * t;
      if (Math.hypot(px - s.x, pz - s.z) < s.radius) return true;
    }
    return false;
  }

  _updateDomeContacts() {
    // --- Submarine 270° Forward Dome (90° stern baffles = NO passive contact) ---
    this.subDomeContacts = [];
    this.passiveForSub = [];
    if (this.sub.alive) {
      const listenPenalty = 1 + this.sub.throttleNotch * 0.22;
      const addSubContact = (id, kind, label, tx, tz, rangeLimit, strengthBase = 1, overhead = false) => {
        const d = Math.hypot(tx - this.sub.x, tz - this.sub.z);
        if (d > Math.min(NAVY_DOME_FAR_DIST, rangeLimit)) return;
        const relAz = relativeAzimuth(this.sub, tx, tz);
        const worldBearing = Math.atan2(tx - this.sub.x, -(tz - this.sub.z));
        const inBaffles = Math.abs(relAz) > NAVY_DOME_MAX_AZ_RAD;

        if (!inBaffles || overhead) {
          const strength = clamp(strengthBase * (1 - d / Math.max(1, rangeLimit)), 0.18, 1);
          this.subDomeContacts.push({
            id,
            kind, // 'convoy' | 'dd' | 'torpedo' | 'charge' | 'blast' | 'ping'
            label,
            relAz: inBaffles ? 0 : relAz,
            dist: Math.round(d),
            tier: classifyDomeTier(d),
            strength,
            overhead,
          });
          this.passiveForSub.push({
            id,
            kind,
            label,
            bearing: worldBearing,
            relAz: inBaffles ? 0 : relAz,
            dist: Math.round(d),
            strength,
            overhead,
          });
        }
      };

      if (this.dd.alive) {
        const ddHoriz = Math.hypot(this.dd.x - this.sub.x, this.dd.z - this.sub.z);
        const ddRange = ((this.dd.noiseRadius || 440) * 1.45) / listenPenalty;
        addSubContact(this.dd.id, 'dd', '駆逐艦', this.dd.x, this.dd.z, Math.max(520, ddRange), 1.0, ddHoriz < 75);
      }

      for (const c of this.convoy) {
        if (!c.alive || c.escaped) continue;
        const cvRange = 950 / listenPenalty;
        addSubContact(c.id, 'convoy', '輸送船', c.x, c.z, Math.max(620, cvRange), 0.92, false);
      }

      for (const tp of this.torpedoes) {
        addSubContact(tp.id, 'torpedo', '魚雷', tp.x, tp.z, 680, 0.95, false);
      }

      for (const dc of this.depthCharges) {
        const horiz = Math.hypot(dc.x - this.sub.x, dc.z - this.sub.z);
        addSubContact(dc.id, 'charge', '爆雷', dc.x, dc.z, 320, 1.0, horiz < 75);
      }

      for (const b of this.blasts) {
        const frac = clamp(b.timer / Math.max(0.1, b.maxTimer), 0, 1);
        addSubContact(`blast_${Math.round(b.x)}_${Math.round(b.z)}`, 'blast', '爆発', b.x, b.z, NAVY_DOME_FAR_DIST, frac, Math.hypot(b.x - this.sub.x, b.z - this.sub.z) < 90);
      }

      if (this.sub.pingFlash && this.sub.pingFlash.timer > 0) {
        const relAz = this.sub.pingFlash.relAz;
        if (Math.abs(relAz) <= NAVY_DOME_MAX_AZ_RAD) {
          this.subDomeContacts.push({
            id: 'ping_flash',
            kind: 'ping',
            label: 'ソナー照射',
            relAz,
            dist: this.sub.pingWarning?.dist ?? 350,
            tier: classifyDomeTier(this.sub.pingWarning?.dist ?? 350),
            strength: clamp(this.sub.pingFlash.timer / this.sub.pingFlash.maxTimer, 0.25, 1),
            overhead: false,
          });
        }
      }
    }

    // --- Destroyer 270° Forward ASDIC / Hydrophone Dome ---
    this.ddDomeContacts = [];
    this.passiveForDd = [];
    if (this.dd.alive) {
      const ddListenFactor = clamp(1.38 - this.dd.selfNoise * 1.05, 0.25, 1.35);
      const pushDdPassive = (id, kind, label, tx, tz, noiseRadius, baseStrength = 1) => {
        const d = Math.hypot(tx - this.dd.x, tz - this.dd.z);
        const range = noiseRadius * ddListenFactor;
        if (d > range) return;
        const worldBearing = Math.atan2(tx - this.dd.x, -(tz - this.dd.z));
        const relAz = relativeAzimuth(this.dd, tx, tz);
        const strength = clamp(baseStrength * (1 - d / Math.max(1, range)), 0.16, 1);
        this.passiveForDd.push({
          id,
          kind,
          label,
          bearing: worldBearing,
          relAz,
          dist: Math.round(d),
          strength,
        });
        if (Math.abs(relAz) <= NAVY_DOME_MAX_AZ_RAD) {
          this.ddDomeContacts.push({
            id: `p_${id}`,
            kind,
            label,
            relAz,
            dist: Math.round(d),
            tier: classifyDomeTier(d),
            strength,
            depthLayer: null,
          });
        }
      };

      if (this.sub.alive && this.sub.noiseRadius > 0) {
        const thermo = this.sub.depthLayer === 2 ? 0.55 : 1.0;
        pushDdPassive(this.sub.id, 'sub', 'スクリュー音', this.sub.x, this.sub.z, this.sub.noiseRadius * thermo, 0.9);
      }

      for (const dec of this.decoys) {
        pushDdPassive(dec.id, 'decoy', '強い音源', dec.x, dec.z, dec.noiseRadius, 0.95);
      }

      for (const tp of this.torpedoes) {
        pushDdPassive(tp.id, 'torpedo', '魚雷推進音', tp.x, tp.z, 540, 1.0);
      }

      for (const e of this.sonarEchoes) {
        const relAz = relativeAzimuth(this.dd, e.x, e.z);
        if (Math.abs(relAz) > NAVY_DOME_MAX_AZ_RAD) continue;
        const d = Math.hypot(e.x - this.dd.x, e.z - this.dd.z);
        this.ddDomeContacts.push({
          id: e.id,
          kind: 'echo',
          label: e.isDecoy ? '強反射' : 'ソナー反応',
          relAz,
          dist: Math.round(d),
          tier: classifyDomeTier(d),
          strength: clamp(e.timer / Math.max(0.1, e.maxTimer), 0.22, 1),
          depthLayer: e.depthLayer,
          isDecoy: Boolean(e.isDecoy),
        });
      }

      for (const b of this.blasts) {
        const relAz = relativeAzimuth(this.dd, b.x, b.z);
        if (Math.abs(relAz) > NAVY_DOME_MAX_AZ_RAD) continue;
        const d = Math.hypot(b.x - this.dd.x, b.z - this.dd.z);
        if (d > NAVY_DOME_FAR_DIST) continue;
        this.ddDomeContacts.push({
          id: `db_${Math.round(b.x)}_${Math.round(b.z)}`,
          kind: 'blast',
          label: '爆発',
          relAz,
          dist: Math.round(d),
          tier: classifyDomeTier(d),
          strength: clamp(b.timer / Math.max(0.1, b.maxTimer), 0.2, 1),
          depthLayer: null,
        });
      }
    }
  }

  step(inputs = {}, dt = NAVY_SIM_DT) {
    if (this.ended) return;
    this.tick++;
    this.elapsed += dt;

    const subInp = inputs.sub || {};
    const ddInp = inputs.dd || {};

    // --- Submarine controls ---
    if (this.sub.alive) {
      if (subInp.throttleDelta) {
        this.sub.throttleNotch = clamp(this.sub.throttleNotch + Math.sign(subInp.throttleDelta), 0, 3);
      }
      if (typeof subInp.throttleNotch === 'number') {
        this.sub.throttleNotch = clamp(Math.round(subInp.throttleNotch), 0, 3);
      }
      if (subInp.depthDelta) {
        this.setSubDepthLayer(this.sub.depthLayer + Math.sign(subInp.depthDelta));
      }
      if (subInp.emergencyDive) {
        this.setSubDepthLayer(2);
      }
      if (subInp.cycleSpread) {
        this.sub.spreadMode = (this.sub.spreadMode + 1) % NAVY_SPREAD_MODES.length;
        this.emitEvent({ type: 'spreadChange', mode: this.sub.spreadMode });
      }
      if (subInp.decoy) this.dropDecoy();
      if (subInp.fire) this.fireTorpedoSalvo(subInp.aimYaw);

      const steer = clamp(Number(subInp.steer) || 0, -1, 1);
      const turnRate = 0.28 + (this.sub.speed / 8.2) * 0.20;
      this.sub.yaw = wrapNavyAngle(this.sub.yaw - steer * turnRate * dt);

      const targetSpd = SUB_SPEEDS[this.sub.throttleNotch];
      this.sub.speed += (targetSpd - this.sub.speed) * (1 - Math.exp(-0.55 * dt));
      const f = forwardFromYaw(this.sub.yaw);
      this.sub.x += f.x * this.sub.speed * dt;
      this.sub.z += f.z * this.sub.speed * dt;
      pushOutOfIslets(this.sub, this.sub.hitRadius);

      // Battery management
      if (this.sub.depthLayer === 0) {
        this.sub.battery = Math.min(this.sub.maxBattery, this.sub.battery + 1.8 * dt);
      } else {
        const drain = (this.sub.depthLayer === 2 ? 0.95 : 0.35) + this.sub.throttleNotch * 0.22;
        this.sub.battery = Math.max(0, this.sub.battery - drain * dt);
        if (this.sub.battery <= 0) {
          this.setSubDepthLayer(0);
          this.emitEvent({ type: 'batteryEmpty' });
        }
      }

      // Weighty vertical depth slew (max 8.5 m/s)
      const targetY = NAVY_DEPTH_LAYERS[this.sub.depthLayer].y;
      const dy = targetY - this.sub.depthY;
      const maxStepY = 8.5 * dt;
      if (Math.abs(dy) <= maxStepY) {
        this.sub.depthY = targetY;
      } else {
        this.sub.depthY += Math.sign(dy) * Math.min(maxStepY, Math.abs(dy) * (1 - Math.exp(-0.75 * dt)) + 1.4 * dt);
      }
      this.sub.periscopeReady = this.sub.depthY >= NAVY_PERISCOPE_READY_Y;

      const baseNoise = SUB_NOISE_RADII[this.sub.throttleNotch];
      this.sub.noiseRadius += (baseNoise - this.sub.noiseRadius) * (1 - Math.exp(-2.0 * dt));
      if (this.sub.throttleNotch === 0 && this.sub.noiseRadius < 2) this.sub.noiseRadius = 0;

      for (let i = 0; i < this.sub.tubeReloads.length; i++) {
        if (this.sub.tubeReloads[i] > 0) this.sub.tubeReloads[i] = Math.max(0, this.sub.tubeReloads[i] - dt);
      }
      if (this.sub.decoyCooldown > 0) this.sub.decoyCooldown = Math.max(0, this.sub.decoyCooldown - dt);
      if (this.sub.spottedTimer > 0) this.sub.spottedTimer = Math.max(0, this.sub.spottedTimer - dt);
      if (this.sub.pingWarning) {
        this.sub.pingWarning.timer -= dt;
        if (this.sub.pingWarning.timer <= 0) this.sub.pingWarning = null;
      }
      if (this.sub.pingFlash) {
        this.sub.pingFlash.timer -= dt;
        if (this.sub.pingFlash.timer <= 0) this.sub.pingFlash = null;
      }

      // Decay physical control room reactions
      this.sub.shake = Math.max(0, this.sub.shake - 1.4 * dt);
      this.sub.lampFlicker = Math.max(0, this.sub.lampFlicker - dt);
      this.sub.steamTimer = Math.max(0, this.sub.steamTimer - dt);

      if (this.tick % 10 === 0 && this.sub.periscopeReady && this.sub.speed > 0.9) {
        this.sub.wake.push({ x: this.sub.x, z: this.sub.z });
        if (this.sub.wake.length > 26) this.sub.wake.shift();
      }
    } else {
      this.sub.periscopeReady = false;
      this.sub.sinkTimer += dt;
      this.sub.depthY = Math.max(-100, this.sub.depthY - 4 * dt);
      this.sub.shake = Math.max(0, this.sub.shake - dt);
      this.sub.lampFlicker = Math.max(0, this.sub.lampFlicker - dt);
      this.sub.steamTimer = Math.max(0, this.sub.steamTimer - dt);
    }

    // --- Destroyer controls ---
    if (this.dd.alive) {
      if (ddInp.throttleDelta) {
        this.dd.throttleNotch = clamp(this.dd.throttleNotch + Math.sign(ddInp.throttleDelta), 0, 3);
      }
      if (typeof ddInp.throttleNotch === 'number') {
        this.dd.throttleNotch = clamp(Math.round(ddInp.throttleNotch), 0, 3);
      }
      if (ddInp.chargeDepthDelta) {
        this.setDdChargeDepthLayer(this.dd.chargeDepthLayer + Math.sign(ddInp.chargeDepthDelta));
      }
      if (ddInp.ping) this.triggerSonarPing();
      if (ddInp.fire) this.dropDepthCharges();
      if (ddInp.smoke) this.deploySmoke();

      const steer = clamp(Number(ddInp.steer) || 0, -1, 1);
      const turnRate = 0.34 + (this.dd.speed / 13.5) * 0.18;
      this.dd.yaw = wrapNavyAngle(this.dd.yaw - steer * turnRate * dt);

      const targetSpd = DD_SPEEDS[this.dd.throttleNotch];
      this.dd.speed += (targetSpd - this.dd.speed) * (1 - Math.exp(-0.75 * dt));
      const f = forwardFromYaw(this.dd.yaw);
      this.dd.x += f.x * this.dd.speed * dt;
      this.dd.z += f.z * this.dd.speed * dt;
      pushOutOfIslets(this.dd, this.dd.hitRadius);

      this.dd.selfNoise += (DD_SELF_NOISE[this.dd.throttleNotch] - this.dd.selfNoise) * (1 - Math.exp(-2.2 * dt));
      this.dd.noiseRadius = DD_NOISE_RADII[this.dd.throttleNotch];

      if (this.dd.sonarCooldown > 0) this.dd.sonarCooldown = Math.max(0, this.dd.sonarCooldown - dt);
      if (this.dd.chargeCooldown > 0) this.dd.chargeCooldown = Math.max(0, this.dd.chargeCooldown - dt);
      if (this.dd.gunCooldown > 0) this.dd.gunCooldown = Math.max(0, this.dd.gunCooldown - dt);
      if (this.dd.smokeCooldown > 0) this.dd.smokeCooldown = Math.max(0, this.dd.smokeCooldown - dt);

      if (this.tick % 8 === 0 && this.dd.speed > 1.2) {
        this.dd.wake.push({ x: this.dd.x, z: this.dd.z });
        if (this.dd.wake.length > 30) this.dd.wake.shift();
      }
    } else {
      this.dd.sinkTimer += dt;
    }

    // --- Convoy AI freighters ---
    for (const c of this.convoy) {
      if (!c.alive || c.escaped) {
        if (!c.alive) c.sinkTimer += dt;
        continue;
      }
      if (c.evadeTimer > 0) {
        c.evadeTimer -= dt;
      } else {
        for (const tp of this.torpedoes) {
          const d = Math.hypot(tp.x - c.x, tp.z - c.z);
          if (d < 160 && tp.z > c.z - 50) {
            c.evadeTimer = 7.0;
            c.evadeDir = tp.x >= c.x ? -1 : 1;
            break;
          }
        }
      }
      const targetYaw = c.evadeTimer > 0 ? c.evadeDir * 0.38 : clamp((c.baseX - c.x) * 0.003, -0.32, 0.32);
      c.yaw = wrapNavyAngle(c.yaw + clamp(wrapNavyAngle(targetYaw - c.yaw), -0.11 * dt, 0.11 * dt));
      const f = forwardFromYaw(c.yaw);
      c.x += f.x * c.speed * dt;
      c.z += f.z * c.speed * dt;
      pushOutOfIslets(c, c.hitRadius);
      if (c.z <= NAVY_CONVOY_ESCAPE_Z) {
        c.escaped = true;
        this.emitEvent({ type: 'convoyEscaped', name: c.name });
        this._checkWin();
      }
    }

    // --- Active sonar waves & echo reflections ---
    for (let i = this.sonarWaves.length - 1; i >= 0; i--) {
      const w = this.sonarWaves[i];
      w.radius += w.speed * dt;

      if (!w.hitSub && this.sub.alive) {
        const dSub = Math.hypot(this.sub.x - w.x, this.sub.z - w.z);
        if (dSub <= w.radius) {
          w.hitSub = true;
          const thermoclineMasked = this.sub.depthLayer === 2 && dSub > NAVY_THERMOCLINE_SONAR_DIST;
          const relAz = relativeAzimuth(this.sub, w.x, w.z);
          this.sub.pingWarning = {
            bearing: Math.atan2(w.x - this.sub.x, -(w.z - this.sub.z)),
            relAz,
            dirText: bearingLabel(w.x - this.sub.x, w.z - this.sub.z),
            dist: Math.round(dSub),
            timer: 5.5,
          };
          this.sub.pingFlash = { relAz, timer: 2.2, maxTimer: 2.2 };
          this._triggerSubReaction(0.18, 0.35, 0);

          if (!thermoclineMasked) {
            this.sonarEchoes.push({
              id: this._id('echo'),
              x: this.sub.x,
              z: this.sub.z,
              depthLayer: this.sub.depthLayer,
              isDecoy: false,
              timer: 7.5,
              maxTimer: 7.5,
            });
            this.emitEvent({ type: 'sonarReturn', x: this.sub.x, z: this.sub.z, layer: this.sub.depthLayer, dist: Math.round(dSub) });
          } else {
            this.emitEvent({ type: 'sonarThermocline', dist: Math.round(dSub) });
          }
        }
      }

      for (const dec of this.decoys) {
        if (w.hitDecoys.has(dec.id)) continue;
        const dd = Math.hypot(dec.x - w.x, dec.z - w.z);
        if (dd <= w.radius) {
          w.hitDecoys.add(dec.id);
          this.sonarEchoes.push({
            id: this._id('echo'),
            x: dec.x,
            z: dec.z,
            depthLayer: dec.depthLayer,
            isDecoy: true,
            timer: 7.5,
            maxTimer: 7.5,
          });
          this.emitEvent({ type: 'sonarReturn', x: dec.x, z: dec.z, layer: dec.depthLayer, dist: Math.round(dd), isDecoy: true });
        }
      }

      if (w.radius >= w.maxRadius) {
        this.sonarWaves.splice(i, 1);
      }
    }

    for (let i = this.sonarEchoes.length - 1; i >= 0; i--) {
      this.sonarEchoes[i].timer -= dt;
      if (this.sonarEchoes[i].timer <= 0) this.sonarEchoes.splice(i, 1);
    }

    // --- Decoys & Smokes & Blasts ---
    for (let i = this.decoys.length - 1; i >= 0; i--) {
      this.decoys[i].timer -= dt;
      if (this.decoys[i].timer <= 0) this.decoys.splice(i, 1);
    }
    for (let i = this.smokes.length - 1; i >= 0; i--) {
      this.smokes[i].timer -= dt;
      if (this.smokes[i].timer <= 0) this.smokes.splice(i, 1);
    }
    for (let i = this.blasts.length - 1; i >= 0; i--) {
      this.blasts[i].timer -= dt;
      if (this.blasts[i].timer <= 0) this.blasts.splice(i, 1);
    }

    // --- Torpedoes ---
    for (let i = this.torpedoes.length - 1; i >= 0; i--) {
      const tp = this.torpedoes[i];
      const f = forwardFromYaw(tp.yaw);
      const stepDist = tp.speed * dt;
      tp.x += f.x * stepDist;
      tp.z += f.z * stepDist;
      tp.dist += stepDist;
      if (tp.dist >= 28) tp.armed = true;
      if (this.tick % 5 === 0) {
        tp.trail.push({ x: tp.x, z: tp.z });
        if (tp.trail.length > 42) tp.trail.shift();
      }

      let exploded = false;
      for (const isle of NAVY_ISLETS) {
        if (Math.hypot(tp.x - isle.x, tp.z - isle.z) < isle.r) {
          exploded = true;
          this.blasts.push({ x: tp.x, y: 0, z: tp.z, kind: 'torpedo', radius: 18, timer: 2.0, maxTimer: 2.0 });
          break;
        }
      }

      if (!exploded && tp.armed) {
        for (const c of this.convoy) {
          if (!c.alive || c.escaped) continue;
          if (Math.hypot(tp.x - c.x, tp.z - c.z) <= c.hitRadius + 5) {
            exploded = true;
            this.stats.torpedoesHit++;
            c.hp = Math.max(0, c.hp - 100);
            this.blasts.push({ x: tp.x, y: 0, z: tp.z, kind: 'torpedo', radius: 36, timer: 3.2, maxTimer: 3.2 });
            if (Math.hypot(tp.x - this.sub.x, tp.z - this.sub.z) < 650) {
              this._triggerSubReaction(0.55, 0.7, 0);
            }
            this.emitEvent({ type: 'torpedoHit', target: c.name, x: tp.x, z: tp.z });
            if (c.hp <= 0) {
              c.alive = false;
              this.oilSlicks.push({ x: c.x, z: c.z, radius: 62, timer: 160 });
              this.emitEvent({ type: 'shipSunk', ship: c.name, role: 'convoy', x: c.x, z: c.z });
              for (const other of this.convoy) {
                if (other.alive && other.id !== c.id) {
                  other.evadeTimer = 9.0;
                  other.evadeDir = other.x >= c.x ? 1 : -1;
                }
              }
              this._checkWin();
            }
            break;
          }
        }
      }

      if (!exploded && tp.armed && this.dd.alive) {
        if (Math.hypot(tp.x - this.dd.x, tp.z - this.dd.z) <= this.dd.hitRadius + 4) {
          exploded = true;
          this.stats.torpedoesHit++;
          this.dd.hp = Math.max(0, this.dd.hp - 65);
          this.blasts.push({ x: tp.x, y: 0, z: tp.z, kind: 'torpedo', radius: 34, timer: 3.0, maxTimer: 3.0 });
          if (Math.hypot(tp.x - this.sub.x, tp.z - this.sub.z) < 650) {
            this._triggerSubReaction(0.45, 0.5, 0);
          }
          this.emitEvent({ type: 'torpedoHit', target: this.dd.name, x: tp.x, z: tp.z });
          if (this.dd.hp <= 0) {
            this.dd.alive = false;
            this.oilSlicks.push({ x: this.dd.x, z: this.dd.z, radius: 64, timer: 160 });
            this.emitEvent({ type: 'shipSunk', ship: this.dd.name, role: 'dd', x: this.dd.x, z: this.dd.z });
            this._checkWin();
          }
        }
      }

      if (exploded || tp.dist >= tp.maxRange || Math.abs(tp.x) > NAVY_MAP_HALF + 100 || Math.abs(tp.z) > NAVY_MAP_HALF + 100) {
        this.torpedoes.splice(i, 1);
      }
    }

    // --- Depth charges ---
    for (let i = this.depthCharges.length - 1; i >= 0; i--) {
      const dc = this.depthCharges[i];
      dc.x += dc.vx * dt;
      dc.z += dc.vz * dt;
      dc.y -= NAVY_CHARGE_SINK_RATE * dt;
      if (dc.y <= dc.targetY) {
        this.blasts.push({ x: dc.x, y: dc.targetY, z: dc.z, kind: 'charge', radius: 34, timer: 3.0, maxTimer: 3.0 });
        this.emitEvent({ type: 'chargeBlast', x: dc.x, y: dc.targetY, z: dc.z, layer: dc.targetLayer });
        if (this.sub.alive) {
          const horiz = Math.hypot(this.sub.x - dc.x, this.sub.z - dc.z);
          const vert = Math.abs(this.sub.depthY - dc.targetY);
          // Physical control-room shockwave for any nearby blast (< 160m)
          if (horiz < 160) {
            const prox = 1 - horiz / 160;
            this._triggerSubReaction(clamp(0.4 + prox * 1.1, 0.4, 1.5), 1.4 + prox * 1.4, horiz < 95 ? 2.6 + prox * 2.0 : 0);
          }
          const eff = Math.max(0, 1 - horiz / 52) * Math.max(0, 1 - vert / 24);
          if (eff > 0.12) {
            const dmg = Math.round(58 * eff);
            this._damageSub(dmg, '爆雷');
          }
        }
        this.depthCharges.splice(i, 1);
      }
    }

    this._updateDomeContacts();
  }

  getSnapshot() {
    const aliveConvoy = this.convoy.filter((c) => c.alive && !c.escaped);
    return {
      elapsed: this.elapsed,
      ended: this.ended,
      winner: this.winner,
      endReason: this.endReason,
      stats: { ...this.stats },
      convoyAliveCount: aliveConvoy.length,
      sub: {
        ...this.sub,
        tubeReloads: [...this.sub.tubeReloads],
        wake: [...this.sub.wake],
        pingWarning: this.sub.pingWarning ? { ...this.sub.pingWarning } : null,
        pingFlash: this.sub.pingFlash ? { ...this.sub.pingFlash } : null,
      },
      dd: { ...this.dd, wake: [...this.dd.wake] },
      convoy: this.convoy.map((c) => ({ ...c })),
      torpedoes: this.torpedoes.map((t) => ({ ...t, trail: [...t.trail] })),
      depthCharges: this.depthCharges.map((d) => ({ ...d })),
      sonarWaves: this.sonarWaves.map((w) => ({ id: w.id, x: w.x, z: w.z, radius: w.radius, maxRadius: w.maxRadius })),
      sonarEchoes: this.sonarEchoes.map((e) => ({ ...e })),
      decoys: this.decoys.map((d) => ({ ...d })),
      smokes: this.smokes.map((s) => ({ ...s })),
      blasts: this.blasts.map((b) => ({ ...b })),
      oilSlicks: this.oilSlicks.map((o) => ({ ...o })),
      passiveForSub: this.passiveForSub.map((p) => ({ ...p })),
      passiveForDd: this.passiveForDd.map((p) => ({ ...p })),
      subDomeContacts: this.subDomeContacts.map((c) => ({ ...c })),
      ddDomeContacts: this.ddDomeContacts.map((c) => ({ ...c })),
      events: this.consumeEvents(),
    };
  }
}

export function isSubVisibleToDestroyer(world) {
  if (!world.sub.alive) return false;
  if (world.sub.depthLayer !== 0) return false;
  const dist = Math.hypot(world.sub.x - world.dd.x, world.sub.z - world.dd.z);
  if (dist > 440 && world.sub.spottedTimer <= 0) return false;
  return !world._lineBlockedBySmoke(world.dd, world.sub);
}

export function computeNavyAiInput(role, world, dt = NAVY_SIM_DT) {
  if (world.ended) return {};
  if (role === 'dd') {
    const dd = world.dd;
    if (!dd.alive) return {};
    const ai = world.aiState.dd;
    ai.patrolPhase += dt * 0.28;
    let targetX = null;
    let targetZ = null;
    let wantLayer = dd.chargeDepthLayer;
    let wantThrottle = 2;
    let wantPing = false;
    let wantFire = false;

    const latestEcho = world.sonarEchoes.length > 0 ? world.sonarEchoes[world.sonarEchoes.length - 1] : null;
    if (latestEcho) {
      targetX = latestEcho.x;
      targetZ = latestEcho.z;
      wantLayer = latestEcho.depthLayer;
      const dEcho = Math.hypot(targetX - dd.x, targetZ - dd.z);
      wantThrottle = dEcho > 150 ? 3 : 2;
      if (dEcho < 58 && dd.chargeCooldown <= 0) wantFire = true;
      if (dEcho < 360 && dd.sonarCooldown <= 0) wantPing = true;
    } else if (isSubVisibleToDestroyer(world)) {
      targetX = world.sub.x;
      targetZ = world.sub.z;
      wantLayer = 0;
      wantThrottle = 3;
      if (Math.hypot(targetX - dd.x, targetZ - dd.z) < 82 && dd.chargeCooldown <= 0) wantFire = true;
    } else if (world.passiveForDd.length > 0) {
      const p = world.passiveForDd[0];
      targetX = dd.x + Math.sin(p.bearing) * Math.min(280, p.dist);
      targetZ = dd.z - Math.cos(p.bearing) * Math.min(280, p.dist);
      wantThrottle = 2;
      if (dd.sonarCooldown <= 0) wantPing = true;
    } else {
      const aliveCv = world.convoy.filter((c) => c.alive && !c.escaped);
      const cx = aliveCv.length ? aliveCv.reduce((a, b) => a + b.x, 0) / aliveCv.length : 0;
      const cz = aliveCv.length ? aliveCv.reduce((a, b) => a + b.z, 0) / aliveCv.length : 0;
      targetX = cx + Math.sin(ai.patrolPhase) * 290;
      targetZ = cz - 210;
      wantThrottle = dd.sonarCooldown <= 0.8 ? 1 : 2;
      if (dd.sonarCooldown <= 0 && Math.sin(ai.patrolPhase * 2) > 0.15) wantPing = true;
    }

    const desiredYaw = yawFromDelta(targetX - dd.x, targetZ - dd.z);
    const diff = wrapNavyAngle(desiredYaw - dd.yaw);
    const steer = clamp(-diff * 2.2, -1, 1);
    return {
      steer,
      throttleNotch: wantThrottle,
      chargeDepthDelta: wantLayer !== dd.chargeDepthLayer ? Math.sign(wantLayer - dd.chargeDepthLayer) : 0,
      ping: wantPing,
      fire: wantFire,
    };
  }

  // AI Submarine
  const sub = world.sub;
  if (!sub.alive) return {};
  const aliveCv = world.convoy.filter((c) => c.alive && !c.escaped);
  const ddDist = Math.hypot(world.dd.x - sub.x, world.dd.z - sub.z);
  const beingHunted = ddDist < 260 || Boolean(sub.pingWarning && sub.pingWarning.dist < 360);

  if (beingHunted) {
    const awayYaw = yawFromDelta(sub.x - world.dd.x, sub.z - world.dd.z);
    const diff = wrapNavyAngle(awayYaw - sub.yaw);
    return {
      steer: clamp(-diff * 2.4, -1, 1),
      throttleNotch: ddDist < 170 ? 3 : 0,
      depthDelta: sub.depthLayer < 2 && sub.battery > 20 ? 1 : 0,
      decoy: ddDist < 190 && sub.decoyCooldown <= 0 && sub.decoyAmmo > 0,
    };
  }

  if (aliveCv.length === 0) return { throttleNotch: 1, depthDelta: 0 };
  const target = aliveCv[0];
  const dist = Math.hypot(target.x - sub.x, target.z - sub.z);
  const intercept = computeTorpedoIntercept(sub, target, { x: -Math.sin(target.yaw) * target.speed, z: -Math.cos(target.yaw) * target.speed });
  const inFireRange = dist < 640 && dist > 140 && intercept.valid;
  const readyTubes = sub.tubeReloads.filter((r) => r <= 0).length;

  let desiredYaw = intercept.valid ? intercept.yaw : yawFromDelta(target.x - sub.x, target.z - sub.z);
  if (!inFireRange) {
    const flankX = target.x + (sub.x < target.x ? -340 : 340);
    const flankZ = target.z - 340;
    desiredYaw = yawFromDelta(flankX - sub.x, flankZ - sub.z);
  }
  const diff = wrapNavyAngle(desiredYaw - sub.yaw);
  const wantLayer = (inFireRange && readyTubes >= 2) ? 0 : (sub.battery < 28 ? 0 : 1);
  return {
    steer: clamp(-diff * 2.0, -1, 1),
    throttleNotch: inFireRange ? 1 : 2,
    depthDelta: wantLayer !== sub.depthLayer ? Math.sign(wantLayer - sub.depthLayer) : 0,
    fire: inFireRange && sub.periscopeReady && readyTubes >= 2 && Math.abs(diff) < 0.35,
    aimYaw: intercept.valid ? intercept.yaw : sub.yaw,
  };
}

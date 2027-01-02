// 60Hz authoritative infantry simulation for BATTLE STATION : ARMY (Phase 1)
import { ARMY_LIMITED_CLASSES, getArmyClassCap, getArmyClassSpec, getArmyWeaponSpec, normalizeArmyClass } from './armyClasses.js';
import {
  ARMY_BOUNDARY,
  ARMY_COVERS,
  ARMY_COVER_BY_ID,
  ARMY_FLAGS,
  ARMY_HQS,
  ARMY_MAP_ID,
  ARMY_TRENCH_AI_COOLDOWN_SEC,
  ARMY_TRENCH_COOLDOWN_SEC,
  ARMY_TRENCH_DIG_SEC,
  ARMY_TRENCH_MAX_HP,
  ARMY_TRENCH_MAX_PER_SOLDIER,
  ARMY_TRENCH_MAX_PER_TEAM,
  ARMY_SANDBAG_AI_COOLDOWN_SEC,
  ARMY_SANDBAG_BUILD_SEC,
  ARMY_SANDBAG_COOLDOWN_SEC,
  ARMY_SANDBAG_MAX_HP,
  ARMY_SANDBAG_MAX_PER_SOLDIER,
  ARMY_SANDBAG_MAX_PER_TEAM,
  ARMY_SANDBAG_PLACE_OFFSET,
  ARMY_SMOKE_AI_COOLDOWN_SEC,
  ARMY_SMOKE_COOLDOWN_SEC,
  ARMY_SMOKE_DURATION_SEC,
  ARMY_SMOKE_MAX_PER_TEAM,
  ARMY_SMOKE_POP_DELAY_SEC,
  ARMY_SMOKE_RADIUS,
  ARMY_SMOKE_THROW_MAX_DIST,
  ARMY_SMOKE_THROW_MIN_DIST,
  getArmyGroundHeight,
  getArmyMap,
  normalizeArmyMapId,
  resolveSoldierCollision,
  raycastArmyCover,
  raycastArmyMortarTarget,
  validateArmySandbagSite,
  validateArmyTrenchSite,
} from './armyTerrain.js';

export const ARMY_SIM_DT = 1 / 60;
export const ARMY_RESPAWN_SEC = 7.0;
export const ARMY_START_TICKETS = 150;
export const ARMY_REGEN_DELAY_SEC = 4.2;
export const ARMY_REGEN_RATE = 18;
export const SOLDIER_RADIUS = 0.45;
export const ARMY_MAX_HUMAN_PER_TEAM = 12;
export const ARMY_MAX_PER_TEAM = 16;
export const ARMY_MAX_HUMANS = 24;
export const ARMY_MAX_SOLDIERS = 32;
export const ARMY_BATTLE_SIZES = Object.freeze([6, 8, 12, 16]);
export const ARMY_AI_SKILLS = Object.freeze(['rookie', 'normal', 'veteran']);

export const ARMY_BB_SPECS = Object.freeze({
  officer: Object.freeze({ speed: 69, maxRange: 39, hopLift: 9.2, drag: 0.72, rpm: 1500, semiAuto: false }),
  rifleman: Object.freeze({ speed: 82, maxRange: 52, hopLift: 9.4, drag: 0.62, rpm: null, semiAuto: true }),
  sniper: Object.freeze({ speed: 92, maxRange: 62, hopLift: 9.6, drag: 0.50, rpm: null, semiAuto: true }),
  gunner: Object.freeze({ speed: 76, maxRange: 46, hopLift: 9.2, drag: 0.68, rpm: 900, semiAuto: false }),
});

export function getArmyBbSpec(classId) {
  return ARMY_BB_SPECS[normalizeArmyClass(classId)] || ARMY_BB_SPECS.rifleman;
}

export function getEffectiveWeaponFireSpec(wp, classId, airsoftMode = false) {
  if (!airsoftMode) {
    return { rpm: wp.rpm, semiAuto: Boolean(wp.semiAuto) };
  }
  const bbSpec = getArmyBbSpec(classId);
  return {
    rpm: Number.isFinite(bbSpec.rpm) ? bbSpec.rpm : wp.rpm,
    semiAuto: typeof bbSpec.semiAuto === 'boolean' ? bbSpec.semiAuto : Boolean(wp.semiAuto),
  };
}

export function normalizeArmyAiSkill(skill) {
  return ARMY_AI_SKILLS.includes(skill) ? skill : 'normal';
}
export const ARMY_MORTAR_COOLDOWN_SEC = 30;
export const ARMY_MORTAR_AI_COOLDOWN_SEC = 30;
export const ARMY_MORTAR_SHELL_COUNT = 3;
export const ARMY_MORTAR_FIRST_DELAY_SEC = 2.5;
export const ARMY_MORTAR_INTERVAL_SEC = 0.85;
export const ARMY_MORTAR_WARN_SEC = 1.25;
export const ARMY_MORTAR_SCATTER_RADIUS = 5.5;
export const ARMY_MORTAR_BLAST_RADIUS = 6.5;
export const ARMY_MORTAR_DIRECT_RADIUS = 1.8;
export const ARMY_MORTAR_MAX_TEAM_SALVOS = 2;
export const DEFAULT_ARMY_RULES = Object.freeze({
  perTeam: 12,
  aiFill: true,
  aiSkill: 'normal',
  matchTimeSec: 480,
  allowAutoAim: true,
  showMarkers: true,
  allowTps: true,
  explosiveFriendlyFire: true,
  airsoftMode: false,
});

export function defaultArmyAiName(team, classId, id) {
  const norm = normalizeArmyClass(classId);
  const tag = team === 'red' ? 'Axis' : 'Allies';
  const cls = norm === 'officer' ? 'オフィサー' : (norm === 'sniper' ? 'スナイパー' : (norm === 'gunner' ? 'ガンナー' : 'ライフル'));
  return `${tag}-${cls}-${id}`;
}

export function wrapAngle(a) {
  let r = a;
  while (r > Math.PI) r -= Math.PI * 2;
  while (r < -Math.PI) r += Math.PI * 2;
  return r;
}

export function getAimDir(yaw, pitch) {
  const cp = Math.cos(pitch);
  return {
    x: -Math.sin(yaw) * cp,
    y: Math.sin(pitch),
    z: -Math.cos(yaw) * cp,
  };
}

export const ARMY_LEAN_MAX_OFFSET = 0.48;
export const ARMY_PEEK_MAX_RISE = 0.50;

export function getEyeHeight(crouching) {
  return crouching ? 1.00 : 1.58;
}

export function getSoldierPoseOffset(soldier) {
  const yaw = soldier?.yaw || 0;
  const lean = Math.max(-1, Math.min(1, Number(soldier?.lean) || 0));
  const peekUp = soldier?.crouching ? Math.max(0, Math.min(1, Number(soldier?.peekUp) || 0)) : 0;
  const rgtX = Math.cos(yaw);
  const rgtZ = -Math.sin(yaw);
  return {
    dx: rgtX * lean * ARMY_LEAN_MAX_OFFSET,
    dy: peekUp * ARMY_PEEK_MAX_RISE,
    dz: rgtZ * lean * ARMY_LEAN_MAX_OFFSET,
    lean,
    peekUp,
  };
}

// Strict ADS-origin firing/LOS eye point (works for both live soldier {x,y,z} and snapshot [x,y,z]).
export function getSoldierAdsOrigin(soldier) {
  const p = soldier?.pos;
  const x = Array.isArray(p) ? p[0] : (p?.x ?? 0);
  const y = Array.isArray(p) ? p[1] : (p?.y ?? 0);
  const z = Array.isArray(p) ? p[2] : (p?.z ?? 0);
  const off = getSoldierPoseOffset(soldier);
  return { x: x + off.dx, y: y + getEyeHeight(Boolean(soldier?.crouching)) + off.dy, z: z + off.dz };
}

function raySphereT(p0, p1, center, radius) {
  const dx = p1.x - p0.x;
  const dy = p1.y - p0.y;
  const dz = p1.z - p0.z;
  const fx = p0.x - center.x;
  const fy = p0.y - center.y;
  const fz = p0.z - center.z;
  const a = dx * dx + dy * dy + dz * dz;
  if (a < 1e-8) return null;
  const b = 2 * (fx * dx + fy * dy + fz * dz);
  const c = fx * fx + fy * fy + fz * fz - radius * radius;
  let disc = b * b - 4 * a * c;
  if (disc < 0) return null;
  disc = Math.sqrt(disc);
  const t1 = (-b - disc) / (2 * a);
  const t2 = (-b + disc) / (2 * a);
  if (t1 >= 0 && t1 <= 1) return t1;
  if (t2 >= 0 && t2 <= 1) return t2;
  return null;
}

function rayCylinderY(p0, p1, cx, cz, minY, maxY, radius) {
  const dx = p1.x - p0.x;
  const dz = p1.z - p0.z;
  const ox = p0.x - cx;
  const oz = p0.z - cz;
  const a = dx * dx + dz * dz;
  if (a < 1e-8) return null;
  const b = 2 * (ox * dx + oz * dz);
  const c = ox * ox + oz * oz - radius * radius;
  let disc = b * b - 4 * a * c;
  if (disc < 0) return null;
  disc = Math.sqrt(disc);
  for (const t of [(-b - disc) / (2 * a), (-b + disc) / (2 * a)]) {
    if (t >= 0 && t <= 1) {
      const y = p0.y + (p1.y - p0.y) * t;
      if (y >= minY && y <= maxY) return t;
    }
  }
  return null;
}

export function raycastSoldierHit(p0, p1, target) {
  const off = getSoldierPoseOffset(target);
  const headY = target.pos.y + (target.crouching ? 0.96 : 1.56) + off.dy;
  const headT = raySphereT(p0, p1, { x: target.pos.x + off.dx, y: headY, z: target.pos.z + off.dz }, 0.19);
  const bodyTop = target.pos.y + (target.crouching ? 1.04 : 1.48) + off.dy * 0.72;
  const bodyT = rayCylinderY(p0, p1, target.pos.x + off.dx * 0.60, target.pos.z + off.dz * 0.60, target.pos.y + 0.12, bodyTop, 0.39);
  if (headT !== null && (bodyT === null || headT <= bodyT + 0.002)) {
    return { t: headT, headshot: true };
  }
  if (bodyT !== null) {
    return { t: bodyT, headshot: false };
  }
  return null;
}

const CLASS_CYCLE = ['rifleman', 'officer', 'rifleman', 'gunner', 'sniper', 'rifleman'];
const SKILL_CYCLE = ['normal', 'normal', 'veteran', 'normal', 'rookie', 'normal'];

function classShortLabel(classId) {
  const norm = normalizeArmyClass(classId);
  if (norm === 'officer') return 'OFFICER';
  if (norm === 'sniper') return 'SNIPER';
  if (norm === 'gunner') return 'GUNNER';
  return 'RIFLE';
}

export function buildArmyRoster({ perTeam = 12, humanBlue = 1, humanRed = 0, aiFill = true, aiSkill = 'normal' } = {}) {
  const normAiSkill = normalizeArmyAiSkill(aiSkill);
  const capPerTeam = Math.max(1, Math.min(ARMY_MAX_PER_TEAM, Math.floor(Number(perTeam) || 12)));
  const maxHumanPerTeam = Math.min(capPerTeam, ARMY_MAX_HUMAN_PER_TEAM);
  const hb = Math.max(0, Math.min(maxHumanPerTeam, Math.floor(Number(humanBlue) || 0)));
  const hr = Math.max(0, Math.min(maxHumanPerTeam, Math.floor(Number(humanRed) || 0)));
  const roster = [];

  for (const [team, humans] of [['blue', hb], ['red', hr]]) {
    const tag = team === 'blue' ? 'Allies' : 'Axis';
    const used = { officer: 0, sniper: 0, gunner: 0 };
    const pickClass = (rawClass, isAi = false) => {
      const norm = normalizeArmyClass(rawClass);
      if (norm === 'rifleman') return 'rifleman';
      const baseCap = getArmyClassCap(capPerTeam, norm);
      // In 8v8/12v12/16v16 reserve at least 1 slot for humans; in 6v6 (cap=1) keep squad specialists and let AI yield to humans
      const cap = (isAi && humans > 0 && baseCap >= 2) ? baseCap - 1 : baseCap;
      if ((used[norm] || 0) >= cap) return 'rifleman';
      used[norm] = (used[norm] || 0) + 1;
      return norm;
    };
    for (let i = 0; i < humans; i++) {
      const classId = pickClass(CLASS_CYCLE[i % CLASS_CYCLE.length], false);
      roster.push({
        team,
        classId,
        controller: 'human',
        name: team === 'blue' && i === 0 ? 'P1 (Allies)' : `${tag}-P${i + 1}`,
        aiSkill: 'normal',
      });
    }
    if (aiFill) {
      for (let i = humans; i < capPerTeam; i++) {
        const classId = pickClass(CLASS_CYCLE[i % CLASS_CYCLE.length], true);
        roster.push({
          team,
          classId,
          controller: 'ai',
          name: `${tag}-${classShortLabel(classId)}-${i + 1}`,
          aiSkill: normAiSkill,
        });
      }
    }
  }
  return roster;
}

function defaultTicketsForCount(totalSoldiers) {
  if (totalSoldiers <= 12) return 150;
  if (totalSoldiers <= 16) return 180;
  if (totalSoldiers <= 24) return 240;
  return 300;
}

export class ArmyWorld {
  constructor(opts = {}) {
    this.mapId = normalizeArmyMapId(opts.mapId || opts.rules?.mapId || ARMY_MAP_ID);
    const map = getArmyMap(this.mapId);
    const initAiSkill = normalizeArmyAiSkill(opts.rules?.aiSkill ?? opts.aiSkill ?? DEFAULT_ARMY_RULES.aiSkill);
    const roster = Array.isArray(opts.roster) && opts.roster.length > 0
      ? opts.roster
      : buildArmyRoster({
        perTeam: opts.perTeam ?? 12,
        humanBlue: opts.humanBlue ?? 1,
        humanRed: opts.humanRed ?? 0,
        aiFill: opts.aiFill ?? true,
        aiSkill: initAiSkill,
      });
    const basePerTeam = Number.isFinite(opts.perTeam) ? opts.perTeam : Math.max(1, Math.round(roster.length / 2));
    this.rules = {
      ...DEFAULT_ARMY_RULES,
      perTeam: basePerTeam,
      aiFill: opts.aiFill ?? DEFAULT_ARMY_RULES.aiFill,
      ...(opts.rules || {}),
      aiSkill: initAiSkill,
    };
    this.startTickets = opts.startTickets || defaultTicketsForCount(roster.length);
    this.tick = 0;
    this.simTime = 0;
    this.matchElapsed = 0;
    this.matchEnded = false;
    this.matchResult = null;
    this.tickets = { blue: this.startTickets, red: this.startTickets };
    this.flags = map.flags.map((f) => ({
      ...f,
      owner: null, // 'blue' | 'red' | null
      progress: 0, // -1 (red) .. 0 .. +1 (blue)
      contested: false,
    }));
    this.coverStates = new Map();
    this.trenches = [];
    this._nextTrenchId = 1;
    this.sandbags = [];
    this._nextSandbagId = 1;
    this.smokeClouds = [];
    this._nextSmokeId = 1;
    this.events = [];
    this.soldiers = [];
    this.mortarShells = [];
    this._nextMortarId = 1;
    this.bbProjectiles = [];
    this._nextBbId = 1;
    this._rngState = (opts.seed ?? 19440606) >>> 0;

    this.applyRoster(roster);
  }

  _rand() {
    this._rngState = (this._rngState * 1664525 + 1013904223) >>> 0;
    return this._rngState / 4294967296;
  }

  applyRoster(roster) {
    this.soldiers = roster.map((r, i) => {
      const team = r.team === 'red' ? 'red' : 'blue';
      const classId = normalizeArmyClass(r.classId);
      const cls = getArmyClassSpec(classId);
      const wp = getArmyWeaponSpec(team, classId);
      const s = {
        id: i + 1,
        name: r.name || `${team.toUpperCase()}-${i + 1}`,
        team,
        classId,
        nextClassId: classId,
        controller: r.controller === 'human' ? 'human' : 'ai',
        aiSkill: r.aiSkill || 'normal',
        ready: Boolean(r.ready),
        isMobile: Boolean(r.isMobile),
        lobbyClientId: r.lobbyClientId ?? null,
        pos: { x: 0, y: 0, z: 0 },
        vel: { x: 0, y: 0, z: 0 },
        yaw: team === 'blue' ? -Math.PI / 2 : Math.PI / 2,
        pitch: 0,
        hp: cls.maxHp,
        maxHp: cls.maxHp,
        alive: false,
        respawnTimer: 0,
        mortarCooldown: 0,
        trenchCooldown: 0,
        digTimer: 0,
        digDuration: ARMY_TRENCH_DIG_SEC,
        digPlan: null,
        sandbagCooldown: 0,
        buildTimer: 0,
        buildDuration: ARMY_SANDBAG_BUILD_SEC,
        buildPlan: null,
        smokeCooldown: 0,
        crouching: false,
        sprinting: false,
        ads: false,
        lean: 0,
        peekUp: 0,
        _autoLeanLatch: 0,
        ammo: wp.magSize,
        magSize: wp.magSize,
        reloadTimer: 0,
        boltDelayTimer: 0,
        boltTimer: 0,
        fireCooldown: 0,
        bloom: 0,
        prevFireHeld: false,
        timeSinceDamaged: 99,
        spotTimer: 0,
        walkPhase: 0,
        deathHitFwd: 0,
        deathHitRight: 0,
        deathHeadshot: false,
        deathStyle: 0,
        kills: 0,
        deaths: 0,
        headshots: 0,
        captures: 0,
        shotsFired: 0,
        shotsHit: 0,
        damageDealt: 0,
        aiState: {
          goalFlagId: null,
          targetId: null,
          targetDist: Infinity,
          lastScanTick: -999,
          lastEnemyId: null,
          acquireTimer: 0,
          stuckTimer: 0,
          lastPos: null,
          strafeDir: 1,
          strafeTimer: 1.5,
          burstTimer: 0,
          burstPause: 0,
          rallyOnSpawn: false,
          sidestepTimer: 0,
          sidestepDir: 1,
        },
      };
      const teamIdx = roster.slice(0, i).filter((prev) => (prev.team === 'red' ? 'red' : 'blue') === team).length;
      s.teamIdx = teamIdx;
      return s;
    });
    // Spawn humans first, then AI, so initial per-team class caps prioritize human slots
    const orderedSpawn = [
      ...this.soldiers.filter((s) => s.controller === 'human'),
      ...this.soldiers.filter((s) => s.controller !== 'human'),
    ];
    for (const s of orderedSpawn) {
      this.spawnSoldier(s, s.teamIdx);
    }
  }

  getClassCap(classId) {
    return getArmyClassCap(this.rules.perTeam, classId);
  }

  getEffectiveClassCap(team, classId, controller = 'human') {
    const cap = this.getClassCap(classId);
    if (!Number.isFinite(cap)) return cap;
    if (controller === 'ai' && cap >= 2 && this.soldiers.some((x) => x.team === team && x.controller === 'human')) {
      return cap - 1;
    }
    return cap;
  }

  countTeamClass(team, classId, { excludeId = null, aliveOnly = true } = {}) {
    const norm = normalizeArmyClass(classId);
    let count = 0;
    for (const other of this.soldiers) {
      if (other.team !== team) continue;
      if (excludeId !== null && other.id === excludeId) continue;
      if (aliveOnly && !other.alive) continue;
      if (other.classId === norm) count++;
    }
    return count;
  }

  getTeamClassUsage(team, { aliveOnly = true } = {}) {
    const usage = {};
    for (const cid of ['rifleman', ...ARMY_LIMITED_CLASSES]) {
      const cap = this.getClassCap(cid);
      usage[cid] = {
        count: this.countTeamClass(team, cid, { aliveOnly }),
        cap: Number.isFinite(cap) ? cap : null,
      };
    }
    return usage;
  }

  _demoteAiFromClass(team, classId, excludeId = null, { aliveOnly = false } = {}) {
    const norm = normalizeArmyClass(classId);
    const ai = this.soldiers.find(
      (x) => x.team === team && x.controller === 'ai' && x.id !== excludeId && x.classId === norm && (!aliveOnly || x.alive),
    );
    if (!ai) return false;
    const cls = getArmyClassSpec('rifleman');
    const wp = getArmyWeaponSpec(team, 'rifleman');
    ai.classId = 'rifleman';
    ai.nextClassId = 'rifleman';
    ai.maxHp = cls.maxHp;
    ai.hp = Math.min(ai.hp, ai.maxHp);
    ai.ammo = wp.magSize;
    ai.magSize = wp.magSize;
    ai.reloadTimer = 0;
    ai.boltDelayTimer = 0;
    ai.boltTimer = 0;
    ai.fireCooldown = 0;
    ai.bloom = 0;
    ai.name = defaultArmyAiName(team, 'rifleman', ai.id);
    return true;
  }

  getSoldier(id) {
    return this.soldiers.find((s) => s.id === id) || null;
  }

  setSoldierController(id, controller) {
    const s = this.getSoldier(id);
    if (!s) return false;
    s.controller = controller === 'human' ? 'human' : 'ai';
    s.aiState.lastScanTick = -999;
    s.aiState.targetId = null;
    s.aiState.targetDist = Infinity;
    s.aiState.lastEnemyId = null;
    s.aiState.acquireTimer = 0;
    return true;
  }

  setRules(partial = {}) {
    if (!partial || typeof partial !== 'object') return this.rules;
    const r = this.rules;
    if (ARMY_BATTLE_SIZES.includes(Number(partial.perTeam))) r.perTeam = Number(partial.perTeam);
    if (typeof partial.aiFill === 'boolean') r.aiFill = partial.aiFill;
    if (Number.isFinite(Number(partial.matchTimeSec))) {
      r.matchTimeSec = Math.max(0, Math.min(3600, Math.round(Number(partial.matchTimeSec))));
    }
    if (typeof partial.allowAutoAim === 'boolean') r.allowAutoAim = partial.allowAutoAim;
    if (typeof partial.showMarkers === 'boolean') r.showMarkers = partial.showMarkers;
    if (typeof partial.allowTps === 'boolean') r.allowTps = partial.allowTps;
    if (typeof partial.explosiveFriendlyFire === 'boolean') r.explosiveFriendlyFire = partial.explosiveFriendlyFire;
    if (typeof partial.airsoftMode === 'boolean') r.airsoftMode = partial.airsoftMode;
    if (ARMY_AI_SKILLS.includes(partial.aiSkill)) {
      r.aiSkill = partial.aiSkill;
      for (const s of this.soldiers) {
        if (s.controller === 'ai') s.aiSkill = partial.aiSkill;
      }
    }
    return this.rules;
  }

  setSoldierTeam(id, team) {
    const s = this.getSoldier(id);
    if (!s || (team !== 'blue' && team !== 'red')) return false;
    s.team = team;
    const cap = this.getClassCap(s.classId);
    if (Number.isFinite(cap) && this.countTeamClass(team, s.classId, { excludeId: s.id, aliveOnly: false }) >= cap) {
      const yielded = s.controller === 'human' && this._demoteAiFromClass(team, s.classId, s.id);
      if (!yielded) {
        s.classId = 'rifleman';
        s.nextClassId = 'rifleman';
      }
    }
    const cls = getArmyClassSpec(s.classId);
    const wp = getArmyWeaponSpec(team, s.classId);
    s.maxHp = cls.maxHp;
    s.hp = Math.min(s.hp, s.maxHp);
    s.magSize = wp.magSize;
    s.ammo = Math.min(s.ammo, wp.magSize);
    if (s.controller === 'ai') {
      s.name = defaultArmyAiName(team, s.classId, s.id);
    }
    return true;
  }

  applyCustomRoster(roster) {
    if (!Array.isArray(roster) || roster.length === 0) return false;
    this.startTickets = defaultTicketsForCount(roster.length);
    this.applyRoster(roster);
    this.resetMatch();
    return true;
  }

  setMap(mapId) {
    const nextId = normalizeArmyMapId(mapId);
    this.mapId = nextId;
    const map = getArmyMap(nextId);
    this.flags = map.flags.map((f) => ({
      ...f,
      owner: null,
      progress: 0,
      contested: false,
    }));
    this.resetMatch();
    return this.mapId;
  }

  setSoldierClass(id, classId, immediate = false, opts = {}) {
    const s = this.getSoldier(id);
    if (!s) return false;
    const next = normalizeArmyClass(classId);
    const hq = getArmyMap(this.mapId).hqs[s.team];
    const inHq = Math.hypot(s.pos.x - hq.x, s.pos.z - hq.z) <= hq.radius + 6;
    const applyNow = Boolean(immediate || (s.alive && inHq));
    if (!applyNow) {
      // Defer class resolution to first-come-first-served at spawnSoldier()
      s.nextClassId = next;
      return true;
    }
    const cap = this.getClassCap(next);
    if (Number.isFinite(cap)) {
      const aliveOnly = !opts.lobbyMode;
      if (this.countTeamClass(s.team, next, { excludeId: s.id, aliveOnly }) >= cap) {
        if ((opts.yieldAi || s.controller === 'human') && this._demoteAiFromClass(s.team, next, s.id, { aliveOnly })) {
          // Demoted an AI holder to make room for this human player
        } else {
          return false;
        }
      }
    }
    s.nextClassId = next;
    s.classId = next;
    const cls = getArmyClassSpec(next);
    const wp = getArmyWeaponSpec(s.team, next);
    s.maxHp = cls.maxHp;
    s.hp = Math.min(s.hp, s.maxHp);
    if (s.alive && inHq) s.hp = s.maxHp;
    s.ammo = wp.magSize;
    s.magSize = wp.magSize;
    s.reloadTimer = 0;
    s.boltDelayTimer = 0;
    s.boltTimer = 0;
    s.fireCooldown = 0;
    s.bloom = 0;
    return true;
  }

  _pickSpawnAnchor(team, slotSeed = 0) {
    // Pick forward-most SAFE owned Conquest flag (rotate across tied bridge flags B/D/E!)
    const safeOwned = this.flags.filter((f) => {
      if (f.owner !== team || f.contested || Math.abs(f.progress) < 0.75) return false;
      const dangerR = f.radius + 10;
      const hasEnemyNear = this.soldiers.some(
        (s) => s.alive && s.team !== team && Math.hypot(s.pos.x - f.x, s.pos.z - f.z) <= dangerR,
      );
      return !hasEnemyNear;
    });
    if (safeOwned.length > 0) {
      safeOwned.sort((a, b) => (team === 'blue' ? b.x - a.x : a.x - b.x));
      const frontX = safeOwned[0].x;
      const frontBand = safeOwned.filter((f) => Math.abs(f.x - frontX) <= 10);
      return frontBand[Math.abs(slotSeed) % frontBand.length];
    }
    return getArmyMap(this.mapId).hqs[team];
  }

  spawnSoldier(s, idx = 0) {
    let desired = normalizeArmyClass(s.nextClassId || s.classId);
    const cap = this.getEffectiveClassCap(s.team, desired, s.controller);
    if (Number.isFinite(cap) && this.countTeamClass(s.team, desired, { excludeId: s.id, aliveOnly: true }) >= cap) {
      if (s.controller === 'human' && this._demoteAiFromClass(s.team, desired, s.id, { aliveOnly: true })) {
        // AI yields its specialist slot to the respawning human player
      } else {
        // Human-vs-human stays strictly FCFS; AI falls back to rifleman
        desired = 'rifleman';
        s.nextClassId = 'rifleman';
        if (s.controller === 'ai') {
          s.name = defaultArmyAiName(s.team, 'rifleman', s.id);
        }
      }
    }
    s.classId = desired;
    const cls = getArmyClassSpec(s.classId);
    const wp = getArmyWeaponSpec(s.team, s.classId);
    const map = getArmyMap(this.mapId);
    const hq = map.hqs[s.team];
    const anchor = this._pickSpawnAnchor(s.team, s.id);
    const baseDir = s.team === 'blue' ? -1 : 1;
    // Offset cleanly behind the flag's capture radius so spawns never instantly stall attacks
    const offsetBack = anchor === hq ? 0 : baseDir * ((map.boundary ?? ARMY_BOUNDARY) < 100 ? 9.5 : 14.5);
    const teamRank = Number.isFinite(s.teamIdx) ? s.teamIdx : idx;
    const col = teamRank % 6;
    const row = Math.floor(teamRank / 6);
    const spreadZ = (col - 2.5) * 4.4 + (this._rand() - 0.5) * 1.8;
    const spreadX = baseDir * row * 3.8 + (this._rand() - 0.5) * 2.2;
    s.pos.x = anchor.x + offsetBack + spreadX;
    s.pos.z = anchor.z + spreadZ;
    resolveSoldierCollision(s.pos, SOLDIER_RADIUS, this.coverStates, this.trenches, this.sandbags, this.mapId);
    s.vel.x = 0;
    s.vel.y = 0;
    s.vel.z = 0;
    s.yaw = s.team === 'blue' ? -Math.PI / 2 : Math.PI / 2;
    s.pitch = 0;
    s.maxHp = cls.maxHp;
    s.hp = cls.maxHp;
    s.alive = true;
    s.respawnTimer = 0;
    s.digTimer = 0;
    s.digPlan = null;
    s.buildTimer = 0;
    s.buildPlan = null;
    if (this.tick === 0 && s.controller === 'ai') {
      if (s.classId === 'rifleman') s.sandbagCooldown = 3 + (s.id % 7) * 1.8;
      if (s.classId === 'sniper') s.trenchCooldown = 5 + (s.id % 5) * 2;
      if (s.classId === 'gunner') s.smokeCooldown = 4 + (s.id % 5) * 2.5;
    }
    s.crouching = false;
    s.sprinting = false;
    s.ads = false;
    s.lean = 0;
    s.peekUp = 0;
    s._autoLeanLatch = 0;
    s.ammo = wp.magSize;
    s.magSize = wp.magSize;
    s.reloadTimer = 0;
    s.boltDelayTimer = 0;
    s.boltTimer = 0;
    s.fireCooldown = 0;
    s.bloom = 0;
    s.prevFireHeld = false;
    s.timeSinceDamaged = 99;
    s.spotTimer = 0;
    if (s.aiState) s.aiState.rallyOnSpawn = (s.classId === 'rifleman');
    s.deathHitFwd = 0;
    s.deathHitRight = 0;
    s.deathHeadshot = false;
    s.deathStyle = 0;
  }

  resetMatch() {
    this.tick = 0;
    this.simTime = 0;
    this.matchElapsed = 0;
    this.matchEnded = false;
    this.matchResult = null;
    this.tickets = { blue: this.startTickets, red: this.startTickets };
    this.coverStates.clear();
    this.trenches = [];
    this.sandbags = [];
    this.smokeClouds = [];
    this.events = [];
    this.mortarShells = [];
    this.bbProjectiles = [];
    for (const f of this.flags) {
      f.owner = null;
      f.progress = 0;
      f.contested = false;
    }
    for (const s of this.soldiers) {
      s.alive = false;
      s.mortarCooldown = 0;
      s.trenchCooldown = 0;
      s.digTimer = 0;
      s.digPlan = null;
      s.sandbagCooldown = 0;
      s.buildTimer = 0;
      s.buildPlan = null;
      s.smokeCooldown = 0;
      s.kills = 0;
      s.deaths = 0;
      s.headshots = 0;
      s.captures = 0;
      s.shotsFired = 0;
      s.shotsHit = 0;
      s.damageDealt = 0;
      s.aiState.goalFlagId = null;
      s.aiState.targetId = null;
      s.aiState.targetDist = Infinity;
      s.aiState.lastScanTick = -999;
      s.aiState.lastEnemyId = null;
      s.aiState.acquireTimer = 0;
      s.aiState.stuckTimer = 0;
      s.aiState.lastPos = null;
    }
    const orderedSpawn = [
      ...this.soldiers.filter((s) => s.controller === 'human'),
      ...this.soldiers.filter((s) => s.controller !== 'human'),
    ];
    orderedSpawn.forEach((s, i) => {
      this.spawnSoldier(s, Number.isFinite(s.teamIdx) ? s.teamIdx : i);
    });
  }

  emitEvent(ev) {
    this.events.push(ev);
  }

  damageCover(cover, dmg, attackerId = null) {
    if (!cover?.destructible) return;
    const prev = this.coverStates.get(cover.id) ?? cover.maxHp;
    if (prev <= 0) return;
    const next = Math.max(0, prev - dmg);
    this.coverStates.set(cover.id, next);
    if (next <= 0) {
      this.emitEvent({
        type: 'coverBreak',
        coverId: cover.id,
        kind: cover.kind,
        pos: [cover.x, getArmyGroundHeight(cover.x, cover.z, this.trenches, this.mapId) + 0.5, cover.z],
        attackerId,
      });
    }
  }

  startReload(s) {
    if (!s.alive || s.reloadTimer > 0) return false;
    const wp = getArmyWeaponSpec(s.team, s.classId);
    if (s.ammo >= wp.magSize) return false;
    const isEmpty = s.ammo === 0;
    s.reloadTimer = wp.reloadSec;
    s.boltDelayTimer = 0;
    s.boltTimer = 0;
    s.sprinting = false;
    this.emitEvent({
      type: 'reload',
      soldierId: s.id,
      weaponId: wp.id,
      ping: Boolean(isEmpty && wp.pingOnEmpty),
      duration: wp.reloadSec,
      pos: [s.pos.x, s.pos.y + 1.4, s.pos.z],
    });
    return true;
  }

  fireWeapon(s) {
    const wp = getArmyWeaponSpec(s.team, s.classId);
    if (!s.alive || s.reloadTimer > 0 || s.boltDelayTimer > 0 || s.boltTimer > 0 || s.fireCooldown > 0) return false;
    if (s.ammo <= 0) {
      this.startReload(s);
      return false;
    }

    s.ammo--;
    s.shotsFired++;
    const fireSpec = getEffectiveWeaponFireSpec(wp, s.classId, Boolean(this.rules.airsoftMode));
    const shotInterval = 60 / fireSpec.rpm;
    const carry = (!fireSpec.semiAuto && s.fireCooldown < 0 && s.fireCooldown > -shotInterval) ? s.fireCooldown : 0;
    s.fireCooldown = Math.max(0.0001, shotInterval + carry);
    if (wp.boltAction && s.ammo > 0) {
      // Hold scope/reticle for follow-through (1.0s) so the shooter sees the shot land before cycling bolt
      const delay = wp.boltDelaySec ?? 1.0;
      if (delay > 0) {
        s.boltDelayTimer = delay;
      } else {
        s.boltTimer = wp.boltCycleSec || 2.0;
        s.ads = false;
      }
    }
    s.spotTimer = 2.4;

    const speed = Math.hypot(s.vel.x, s.vel.z);
    const movePen = Math.min(0.028, speed * 0.0042) * (s.ads ? 0.55 : 1.0);
    const stanceMult = s.crouching ? (wp.bipodCrouchMult ?? 0.72) : 1.0;
    const baseSpread = s.ads ? wp.spreadAds : wp.spreadHip;
    // AI-only human aiming dispersion (leaves human player weapon precision 100% untouched!)
    let aiSpread = 0;
    if (s.controller === 'ai') {
      aiSpread = s.aiSkill === 'veteran' ? 0.012 : (s.aiSkill === 'rookie' ? 0.036 : 0.018);
      if (wp.scope && s.ads) aiSpread *= 0.78;
    }
    const totalSpread = (baseSpread + s.bloom + movePen + aiSpread) * stanceMult;

    const jYaw = (this._rand() * 2 - 1) * totalSpread;
    const jPitch = (this._rand() * 2 - 1) * totalSpread;
    const dir = getAimDir(s.yaw + jYaw, Math.max(-1.35, Math.min(1.35, s.pitch + jPitch)));

    const p0 = getSoldierAdsOrigin(s);
    s.bloom = Math.min(wp.maxBloom, s.bloom + wp.bloomPerShot);

    if (this.rules.airsoftMode) {
      const bbSpec = getArmyBbSpec(s.classId);
      const startOffset = 0.45;
      const sx = p0.x + dir.x * startOffset;
      const sy = p0.y + dir.y * startOffset;
      const sz = p0.z + dir.z * startOffset;
      if (this.bbProjectiles.length >= 300) {
        this.bbProjectiles.shift();
      }
      this.bbProjectiles.push({
        id: this._nextBbId++,
        shooterId: s.id,
        team: s.team,
        classId: s.classId,
        weaponId: wp.id,
        weaponName: wp.name,
        x: sx,
        y: sy,
        z: sz,
        vx: dir.x * bbSpec.speed,
        vy: dir.y * bbSpec.speed,
        vz: dir.z * bbSpec.speed,
        initSpeed: bbSpec.speed,
        hopLift: bbSpec.hopLift,
        drag: bbSpec.drag,
        maxRange: bbSpec.maxRange,
        dist: 0,
        age: 0,
      });
      this.emitEvent({
        type: 'shot',
        shooterId: s.id,
        team: s.team,
        weaponId: wp.id,
        boltAction: Boolean(wp.boltAction),
        airsoft: true,
        p0: [sx, sy, sz],
        p1: [sx + dir.x * bbSpec.maxRange, sy + dir.y * bbSpec.maxRange, sz + dir.z * bbSpec.maxRange],
        hitKind: 'bb',
      });
      if (s.ammo === 0 && wp.pingOnEmpty) {
        this.startReload(s);
      }
      return true;
    }

    const p1 = {
      x: p0.x + dir.x * wp.range,
      y: p0.y + dir.y * wp.range,
      z: p0.z + dir.z * wp.range,
    };

    const coverHit = raycastArmyCover(p0, p1, this.coverStates, this.trenches, this.sandbags, this.mapId);
    let bestT = coverHit ? coverHit.t : 1.0;
    let hitSoldier = null;
    let hitHead = false;

    for (const other of this.soldiers) {
      if (!other.alive || other.team === s.team || other.id === s.id) continue;
      const sh = raycastSoldierHit(p0, p1, other);
      if (sh && sh.t < bestT) {
        bestT = sh.t;
        hitSoldier = other;
        hitHead = sh.headshot;
      }
    }

    const endPos = {
      x: p0.x + (p1.x - p0.x) * bestT,
      y: p0.y + (p1.y - p0.y) * bestT,
      z: p0.z + (p1.z - p0.z) * bestT,
    };

    // Visual tracer stays strictly ON the ADS ray line (never drops below cover lips!)
    const startOffset = Math.min(0.45, bestT * wp.range * 0.5);
    const tracerStart = [
      p0.x + dir.x * startOffset,
      p0.y + dir.y * startOffset,
      p0.z + dir.z * startOffset,
    ];

    this.emitEvent({
      type: 'shot',
      shooterId: s.id,
      team: s.team,
      weaponId: wp.id,
      boltAction: Boolean(wp.boltAction),
      p0: tracerStart,
      p1: [endPos.x, endPos.y, endPos.z],
      hitKind: hitSoldier ? (hitHead ? 'head' : 'body') : (coverHit ? 'cover' : 'air'),
    });

    if (hitSoldier) {
      this._applyWeaponHit(s, wp, hitSoldier, hitHead, dir, endPos, bestT * wp.range, { airsoft: false });
    } else if (coverHit && coverHit.kind === 'cover' && coverHit.cover?.destructible) {
      this.damageCover(coverHit.cover, wp.dmg * 0.45 * (wp.coverDmgMult || 1.0), s.id);
    } else if (coverHit && coverHit.kind === 'trench' && coverHit.cover) {
      this.damageTrench(coverHit.cover, wp.dmg * 0.35 * (wp.coverDmgMult || 1.0));
    } else if (coverHit && coverHit.kind === 'sandbag' && coverHit.cover) {
      this.damageSandbag(coverHit.cover, wp.dmg * 0.45 * (wp.coverDmgMult || 1.0));
    }

    // M1 Garand auto-ejects clip with iconic PING on last round!
    if (s.ammo === 0 && wp.pingOnEmpty) {
      this.startReload(s);
    }
    return true;
  }

  _applyWeaponHit(s, wp, hitSoldier, hitHead, dir, endPos, dist, { airsoft = false } = {}) {
    let dmg;
    if (airsoft) {
      dmg = Math.max(1, hitSoldier.hp);
    } else {
      let falloff = 1.0;
      if (dist > wp.falloffStart) {
        const u = Math.min(1, (dist - wp.falloffStart) / Math.max(1, wp.falloffEnd - wp.falloffStart));
        falloff = 1 - u * (1 - wp.minDmgMult);
      }
      dmg = Math.round(wp.dmg * falloff * (hitHead ? wp.headMult : 1.0));
    }
    if (s) {
      s.shotsHit++;
      s.damageDealt += dmg;
    }
    hitSoldier.hp = Math.max(0, hitSoldier.hp - dmg);
    hitSoldier.timeSinceDamaged = 0;
    const killed = hitSoldier.hp <= 0;

    const attackerPos = s ? [s.pos.x, s.pos.y, s.pos.z] : [endPos.x, endPos.y, endPos.z];
    this.emitEvent({
      type: 'hit',
      attackerId: s ? s.id : null,
      targetId: hitSoldier.id,
      attackerPos,
      impactPos: [endPos.x, endPos.y, endPos.z],
      damage: dmg,
      headshot: hitHead,
      killed,
      ...(airsoft ? { airsoft: true } : {}),
    });

    if (killed) {
      hitSoldier.alive = false;
      hitSoldier.respawnTimer = ARMY_RESPAWN_SEC;
      hitSoldier.deaths++;
      hitSoldier.ads = false;
      hitSoldier.sprinting = false;
      const hLen = Math.hypot(dir.x, dir.z) || 1;
      const bx = dir.x / hLen;
      const bz = dir.z / hLen;
      const vFwdX = -Math.sin(hitSoldier.yaw);
      const vFwdZ = -Math.cos(hitSoldier.yaw);
      const vRgtX = Math.cos(hitSoldier.yaw);
      const vRgtZ = -Math.sin(hitSoldier.yaw);
      hitSoldier.deathHitFwd = Number((bx * vFwdX + bz * vFwdZ).toFixed(3));
      hitSoldier.deathHitRight = Number((bx * vRgtX + bz * vRgtZ).toFixed(3));
      hitSoldier.deathHeadshot = Boolean(hitHead);
      hitSoldier.deathStyle = (hitSoldier.id + hitSoldier.deaths) % 3;
      if (s) {
        s.kills++;
        if (hitHead) s.headshots++;
      }
      this.tickets[hitSoldier.team] = Math.max(0, this.tickets[hitSoldier.team] - 1);
      const killerPos = s
        ? [Number(s.pos.x.toFixed(2)), Number(s.pos.y.toFixed(2)), Number(s.pos.z.toFixed(2))]
        : [Number(endPos.x.toFixed(2)), Number(endPos.y.toFixed(2)), Number(endPos.z.toFixed(2))];
      const killDist = s
        ? Math.round(Math.hypot(hitSoldier.pos.x - s.pos.x, hitSoldier.pos.z - s.pos.z))
        : Math.round(dist);
      this.emitEvent({
        type: 'kill',
        killerId: s ? s.id : null,
        killerName: s ? s.name : 'BB',
        killerTeam: s ? s.team : (hitSoldier.team === 'blue' ? 'red' : 'blue'),
        killerClassId: s ? s.classId : 'rifleman',
        killerPos,
        dist: killDist,
        victimId: hitSoldier.id,
        victimName: hitSoldier.name,
        victimTeam: hitSoldier.team,
        weaponName: airsoft ? `${wp.name} [BB]` : wp.name,
        headshot: hitHead,
        ...(airsoft ? { airsoft: true } : {}),
      });
    }
  }

  _stepBbProjectiles(dt) {
    if (!this.bbProjectiles.length) return;
    for (let i = this.bbProjectiles.length - 1; i >= 0; i--) {
      const bb = this.bbProjectiles[i];
      bb.age += dt;
      const prev = { x: bb.x, y: bb.y, z: bb.z };
      const dragMult = Math.max(0.25, 1 - bb.drag * dt);
      bb.vx *= dragMult;
      bb.vy *= dragMult;
      bb.vz *= dragMult;
      const spd = Math.hypot(bb.vx, bb.vy, bb.vz);
      const hopFactor = Math.max(0, Math.min(1.05, spd / Math.max(1, bb.initSpeed)));
      bb.vy += (bb.hopLift * hopFactor - 9.81) * dt;

      const next = {
        x: bb.x + bb.vx * dt,
        y: bb.y + bb.vy * dt,
        z: bb.z + bb.vz * dt,
      };
      const segDist = Math.hypot(next.x - prev.x, next.y - prev.y, next.z - prev.z);
      const coverHit = raycastArmyCover(prev, next, this.coverStates, this.trenches, this.sandbags, this.mapId);
      let bestT = coverHit ? coverHit.t : 1.0;
      let hitSoldier = null;
      let hitHead = false;

      for (const other of this.soldiers) {
        if (!other.alive || other.team === bb.team || other.id === bb.shooterId) continue;
        const sh = raycastSoldierHit(prev, next, other);
        if (sh && sh.t < bestT) {
          bestT = sh.t;
          hitSoldier = other;
          hitHead = sh.headshot;
        }
      }

      if (hitSoldier) {
        const endPos = {
          x: prev.x + (next.x - prev.x) * bestT,
          y: prev.y + (next.y - prev.y) * bestT,
          z: prev.z + (next.z - prev.z) * bestT,
        };
        const dirLen = Math.max(1e-5, spd);
        const dir = { x: bb.vx / dirLen, y: bb.vy / dirLen, z: bb.vz / dirLen };
        const shooter = this.getSoldier(bb.shooterId);
        const wp = getArmyWeaponSpec(bb.team, bb.classId);
        this._applyWeaponHit(shooter, wp, hitSoldier, hitHead, dir, endPos, bb.dist + segDist * bestT, { airsoft: true });
        this.bbProjectiles.splice(i, 1);
        continue;
      }

      if (coverHit) {
        // Plastic 6mm BBs bounce/drop off walls & sandbags without damaging cover
        this.bbProjectiles.splice(i, 1);
        continue;
      }

      bb.x = next.x;
      bb.y = next.y;
      bb.z = next.z;
      bb.dist += segDist;

      const groundY = getArmyGroundHeight(bb.x, bb.z, this.trenches, this.mapId);
      if (bb.y <= groundY || bb.dist >= bb.maxRange || bb.age >= 2.2) {
        this.bbProjectiles.splice(i, 1);
      }
    }
  }

  startDigTrench(s) {
    if (this.rules.airsoftMode) return false;
    if (!s || !s.alive || this.matchEnded) return false;
    if (s.classId !== 'sniper' || s.trenchCooldown > 0 || s.digTimer > 0 || s.reloadTimer > 0) return false;
    const check = validateArmyTrenchSite(s.pos, s.yaw, this.coverStates, this.trenches, this.mapId);
    if (!check.valid) {
      if (s.controller === 'human') {
        this.emitEvent({ type: 'trenchDigBlocked', soldierId: s.id, reason: check.reason });
      }
      return false;
    }
    s.digTimer = ARMY_TRENCH_DIG_SEC;
    s.digDuration = ARMY_TRENCH_DIG_SEC;
    s.digPlan = check;
    s.crouching = true;
    s.ads = false;
    s.sprinting = false;
    this.emitEvent({
      type: 'trenchDigStart',
      soldierId: s.id,
      team: s.team,
      pos: [check.x, check.y, check.z],
    });
    return true;
  }

  _completeDigTrench(s) {
    const plan = s.digPlan;
    s.digPlan = null;
    if (!plan || !s.alive) return false;
    const recheck = validateArmyTrenchSite({ x: plan.x, z: plan.z }, plan.yaw, this.coverStates, this.trenches, this.mapId);
    if (!recheck.valid) return false;

    // Enforce per-soldier cap (evict oldest owned by this soldier)
    const mine = this.trenches.filter((t) => t.ownerId === s.id);
    while (mine.length >= ARMY_TRENCH_MAX_PER_SOLDIER) {
      const oldest = mine.shift();
      const idx = this.trenches.indexOf(oldest);
      if (idx >= 0) this.trenches.splice(idx, 1);
    }

    // Enforce per-team cap (prefer evicting oldest AI-dug trench when a human digs)
    let teamList = this.trenches.filter((t) => t.team === s.team);
    while (teamList.length >= ARMY_TRENCH_MAX_PER_TEAM) {
      const evict = (s.controller === 'human' && teamList.find((t) => !t.ownerIsHuman)) || teamList[0];
      const idx = this.trenches.indexOf(evict);
      if (idx >= 0) this.trenches.splice(idx, 1);
      teamList = this.trenches.filter((t) => t.team === s.team);
    }

    const trench = {
      id: this._nextTrenchId++,
      ownerId: s.id,
      ownerIsHuman: s.controller === 'human',
      team: s.team,
      x: recheck.x,
      y: recheck.y,
      z: recheck.z,
      fx: recheck.fx,
      fz: recheck.fz,
      yaw: recheck.yaw,
      hp: ARMY_TRENCH_MAX_HP,
      maxHp: ARMY_TRENCH_MAX_HP,
    };
    this.trenches.push(trench);
    s.trenchCooldown = s.controller === 'ai' ? ARMY_TRENCH_AI_COOLDOWN_SEC : ARMY_TRENCH_COOLDOWN_SEC;
    s.pos.y = getArmyGroundHeight(s.pos.x, s.pos.z, this.trenches, this.mapId);
    this.emitEvent({
      type: 'trenchBuilt',
      id: trench.id,
      ownerId: s.id,
      team: s.team,
      pos: [trench.x, trench.y, trench.z],
    });
    return true;
  }

  damageTrench(tr, dmg) {
    if (!tr || tr.hp <= 0) return false;
    tr.hp = Math.max(0, tr.hp - dmg);
    if (tr.hp <= 0) {
      const idx = this.trenches.indexOf(tr);
      if (idx >= 0) this.trenches.splice(idx, 1);
      this.emitEvent({
        type: 'coverBreak',
        id: `trench_${tr.id}`,
        pos: [tr.x, tr.y + 0.4, tr.z],
      });
      return true;
    }
    return false;
  }

  startPlaceSandbag(s) {
    if (this.rules.airsoftMode) return false;
    if (!s || !s.alive || this.matchEnded) return false;
    if (s.classId !== 'rifleman' || s.sandbagCooldown > 0 || s.buildTimer > 0 || s.digTimer > 0 || s.reloadTimer > 0) return false;
    const check = validateArmySandbagSite(s.pos, s.yaw, this.coverStates, this.trenches, this.sandbags, this.mapId);
    if (!check.valid) {
      if (s.controller === 'human') {
        this.emitEvent({ type: 'sandbagBlocked', soldierId: s.id, reason: check.reason });
      }
      return false;
    }
    s.buildTimer = ARMY_SANDBAG_BUILD_SEC;
    s.buildDuration = ARMY_SANDBAG_BUILD_SEC;
    s.buildPlan = check;
    s.crouching = true;
    s.ads = false;
    s.sprinting = false;
    this.emitEvent({
      type: 'sandbagStart',
      soldierId: s.id,
      team: s.team,
      pos: [check.x, check.y, check.z],
    });
    return true;
  }

  _completePlaceSandbag(s) {
    const plan = s.buildPlan;
    s.buildPlan = null;
    if (!plan || !s.alive) return false;
    const originPos = {
      x: plan.x - plan.fx * ARMY_SANDBAG_PLACE_OFFSET,
      z: plan.z - plan.fz * ARMY_SANDBAG_PLACE_OFFSET,
    };
    const recheck = validateArmySandbagSite(originPos, plan.yaw, this.coverStates, this.trenches, this.sandbags, this.mapId);
    if (!recheck.valid) return false;

    const mine = this.sandbags.filter((b) => b.ownerId === s.id);
    while (mine.length >= ARMY_SANDBAG_MAX_PER_SOLDIER) {
      const oldest = mine.shift();
      const idx = this.sandbags.indexOf(oldest);
      if (idx >= 0) this.sandbags.splice(idx, 1);
    }

    let teamList = this.sandbags.filter((b) => b.team === s.team);
    while (teamList.length >= ARMY_SANDBAG_MAX_PER_TEAM) {
      const evict = s.controller === 'human'
        ? (teamList.find((b) => !b.ownerIsHuman) || teamList[0])
        : teamList.find((b) => !b.ownerIsHuman);
      if (!evict) return false; // AI never evicts human-built sandbags
      const idx = this.sandbags.indexOf(evict);
      if (idx >= 0) this.sandbags.splice(idx, 1);
      teamList = this.sandbags.filter((b) => b.team === s.team);
    }

    const sb = {
      id: this._nextSandbagId++,
      ownerId: s.id,
      ownerIsHuman: s.controller === 'human',
      team: s.team,
      x: recheck.x,
      y: recheck.y,
      z: recheck.z,
      fx: recheck.fx,
      fz: recheck.fz,
      yaw: recheck.yaw,
      hp: ARMY_SANDBAG_MAX_HP,
      maxHp: ARMY_SANDBAG_MAX_HP,
    };
    this.sandbags.push(sb);
    s.sandbagCooldown = s.controller === 'ai' ? ARMY_SANDBAG_AI_COOLDOWN_SEC : ARMY_SANDBAG_COOLDOWN_SEC;
    resolveSoldierCollision(s.pos, SOLDIER_RADIUS, this.coverStates, this.trenches, this.sandbags, this.mapId);
    this.emitEvent({
      type: 'sandbagBuilt',
      id: sb.id,
      ownerId: s.id,
      team: s.team,
      pos: [sb.x, sb.y, sb.z],
    });
    return true;
  }

  damageSandbag(sb, dmg) {
    if (!sb || sb.hp <= 0) return false;
    sb.hp = Math.max(0, sb.hp - dmg);
    if (sb.hp <= 0) {
      const idx = this.sandbags.indexOf(sb);
      if (idx >= 0) this.sandbags.splice(idx, 1);
      this.emitEvent({
        type: 'coverBreak',
        id: `sandbag_${sb.id}`,
        pos: [sb.x, sb.y + 0.5, sb.z],
      });
      return true;
    }
    return false;
  }

  throwSmoke(s, aimYaw = s?.yaw ?? 0, aimPitch = s?.pitch ?? 0) {
    if (this.rules.airsoftMode) return false;
    if (!s || !s.alive || this.matchEnded) return false;
    if (s.classId !== 'gunner' || (s.smokeCooldown || 0) > 0 || s.reloadTimer > 0) return false;
    const tDist = Math.max(ARMY_SMOKE_THROW_MIN_DIST, Math.min(ARMY_SMOKE_THROW_MAX_DIST, 20 + aimPitch * 22));
    const fx = -Math.sin(aimYaw);
    const fz = -Math.cos(aimYaw);
    const p0 = { x: s.pos.x, y: s.pos.y + 1.35, z: s.pos.z };
    const p1 = { x: s.pos.x + fx * tDist, y: s.pos.y + 1.35, z: s.pos.z + fz * tDist };
    const hit = raycastArmyCover(p0, p1, this.coverStates, this.trenches, this.sandbags, this.mapId);
    const actualDist = hit ? Math.max(2.5, tDist * hit.t - 0.8) : tDist;
    const bound = getArmyMap(this.mapId).boundary ?? ARMY_BOUNDARY;
    const tx = Math.max(-(bound - 4), Math.min(bound - 4, s.pos.x + fx * actualDist));
    const tz = Math.max(-(bound - 4), Math.min(bound - 4, s.pos.z + fz * actualDist));
    const ty = Math.max(0, getArmyGroundHeight(tx, tz, this.trenches, this.mapId));

    let teamList = this.smokeClouds.filter((c) => c.team === s.team);
    while (teamList.length >= ARMY_SMOKE_MAX_PER_TEAM) {
      const evict = (s.controller === 'human' && teamList.find((c) => !c.ownerIsHuman)) || teamList[0];
      const idx = this.smokeClouds.indexOf(evict);
      if (idx >= 0) this.smokeClouds.splice(idx, 1);
      teamList = this.smokeClouds.filter((c) => c.team === s.team);
    }

    const id = this._nextSmokeId++;
    this.smokeClouds.push({
      id,
      ownerId: s.id,
      ownerIsHuman: s.controller === 'human',
      team: s.team,
      x: tx,
      y: ty,
      z: tz,
      radius: ARMY_SMOKE_RADIUS,
      fuse: ARMY_SMOKE_POP_DELAY_SEC,
      age: 0,
      duration: ARMY_SMOKE_DURATION_SEC,
      density: 0,
      active: false,
    });
    s.smokeCooldown = s.controller === 'ai' ? ARMY_SMOKE_AI_COOLDOWN_SEC : ARMY_SMOKE_COOLDOWN_SEC;
    this.emitEvent({
      type: 'smokeThrow',
      id,
      soldierId: s.id,
      team: s.team,
      from: [s.pos.x, s.pos.y + 1.35, s.pos.z],
      to: [tx, ty, tz],
    });
    return true;
  }

  _stepSmokes(dt) {
    if (!this.smokeClouds.length) return;
    for (let i = this.smokeClouds.length - 1; i >= 0; i--) {
      const c = this.smokeClouds[i];
      if (!c.active) {
        c.fuse -= dt;
        if (c.fuse <= 0) {
          c.active = true;
          c.age = 0;
          this.emitEvent({
            type: 'smokePop',
            id: c.id,
            team: c.team,
            pos: [c.x, c.y, c.z],
            radius: c.radius,
          });
        }
        continue;
      }
      c.age += dt;
      if (c.age >= c.duration) {
        this.smokeClouds.splice(i, 1);
        continue;
      }
      if (c.age < 1.8) {
        const u = Math.max(0, Math.min(1, c.age / 1.8));
        c.density = u * u * (3 - 2 * u);
      } else if (c.age > c.duration - 2.4) {
        c.density = Math.max(0, (c.duration - c.age) / 2.4);
      } else {
        c.density = 1.0;
      }
    }
  }

  callMortarStrike(s, aimYaw = s?.yaw ?? 0, aimPitch = s?.pitch ?? 0) {
    if (this.rules.airsoftMode) return false;
    if (!s || !s.alive || this.matchEnded) return false;
    if (s.classId !== 'officer' || s.mortarCooldown > 0) return false;
    const activeTeamShells = this.mortarShells.filter((m) => m.team === s.team).length;
    if (activeTeamShells >= ARMY_MORTAR_MAX_TEAM_SALVOS * ARMY_MORTAR_SHELL_COUNT) return false;

    const target = raycastArmyMortarTarget(getSoldierAdsOrigin(s), getAimDir(aimYaw, aimPitch), this.coverStates, this.trenches, this.sandbags, this.mapId);
    if (!target.valid) return false;

    s.mortarCooldown = s.controller === 'ai' ? ARMY_MORTAR_AI_COOLDOWN_SEC : ARMY_MORTAR_COOLDOWN_SEC;
    const baseAngle = this._rand() * Math.PI * 2;
    const bound = getArmyMap(this.mapId).boundary ?? ARMY_BOUNDARY;
    const clampBound = bound - 2;
    for (let i = 0; i < ARMY_MORTAR_SHELL_COUNT; i++) {
      const ang = baseAngle + (i * Math.PI * 2) / ARMY_MORTAR_SHELL_COUNT + (this._rand() - 0.5) * 0.6;
      const rad = i === 0 ? this._rand() * 2.6 : (2.2 + this._rand() * (ARMY_MORTAR_SCATTER_RADIUS - 2.2));
      const sx = Math.max(-clampBound, Math.min(clampBound, target.x + Math.cos(ang) * rad));
      const sz = Math.max(-clampBound, Math.min(clampBound, target.z + Math.sin(ang) * rad));
      const sy = getArmyGroundHeight(sx, sz, this.trenches, this.mapId);
      const delay = ARMY_MORTAR_FIRST_DELAY_SEC + i * ARMY_MORTAR_INTERVAL_SEC;
      this.mortarShells.push({
        id: this._nextMortarId++,
        ownerId: s.id,
        ownerName: s.name,
        team: s.team,
        x: sx,
        y: sy,
        z: sz,
        timer: delay,
        totalDelay: delay,
        warnSec: ARMY_MORTAR_WARN_SEC,
        warnSent: false,
        radius: ARMY_MORTAR_BLAST_RADIUS,
      });
    }
    this.emitEvent({
      type: 'mortarCall',
      callerId: s.id,
      callerName: s.name,
      team: s.team,
      pos: [target.x, target.y, target.z],
    });
    return true;
  }

  _detonateMortarShell(m) {
    // 1. Destroy destructible sandbags & crates in blast zone (1-hit break)
    for (const c of getArmyMap(this.mapId).covers) {
      if (!c.destructible) continue;
      const d = Math.hypot(c.x - m.x, c.z - m.z);
      if (d <= m.radius + Math.max(c.w, c.d) * 0.4) {
        this.damageCover(c, 220, m.ownerId);
      }
    }
    // 1b. Collapse dug-in field trenches in blast zone (1-hit collapse)
    for (let i = this.trenches.length - 1; i >= 0; i--) {
      const tr = this.trenches[i];
      if (Math.hypot(tr.x - m.x, tr.z - m.z) <= m.radius + 1.6) {
        this.damageTrench(tr, 220);
      }
    }
    // 1c. Destroy deployable sandbag barricades in blast zone (1-hit break)
    for (let i = this.sandbags.length - 1; i >= 0; i--) {
      const sb = this.sandbags[i];
      if (Math.hypot(sb.x - m.x, sb.z - m.z) <= m.radius + 1.5) {
        this.damageSandbag(sb, 220);
      }
    }

    // 2. Splash damage to soldiers (explosives respect rules.explosiveFriendlyFire!)
    const caller = this.getSoldier(m.ownerId);
    for (const other of this.soldiers) {
      if (!other.alive) continue;
      const d = Math.hypot(other.pos.x - m.x, other.pos.z - m.z);
      if (d > m.radius) continue;
      if (Math.abs((other.pos.y + 0.8) - m.y) > 4.5) continue;
      const isFriendly = other.team === m.team;
      if (isFriendly && !this.rules.explosiveFriendlyFire) continue;

      let dmg;
      if (d <= ARMY_MORTAR_DIRECT_RADIUS) {
        dmg = 105;
      } else {
        const fall = 1 - (d - ARMY_MORTAR_DIRECT_RADIUS) / (m.radius - ARMY_MORTAR_DIRECT_RADIUS);
        dmg = Math.round((82 * fall + 16) * (other.crouching ? 0.8 : 1.0));
      }
      if (!isFriendly && caller) {
        caller.damageDealt += dmg;
      }
      other.hp = Math.max(0, other.hp - dmg);
      other.timeSinceDamaged = 0;
      const killed = other.hp <= 0;

      this.emitEvent({
        type: 'hit',
        attackerId: m.ownerId,
        targetId: other.id,
        attackerPos: [m.x, m.y, m.z],
        impactPos: [other.pos.x, other.pos.y + 0.9, other.pos.z],
        damage: dmg,
        headshot: false,
        killed,
        explosive: true,
        friendlyFire: isFriendly,
      });

      if (killed) {
        other.alive = false;
        other.respawnTimer = ARMY_RESPAWN_SEC;
        other.deaths++;
        other.ads = false;
        other.sprinting = false;
        const bxRaw = other.pos.x - m.x;
        const bzRaw = other.pos.z - m.z;
        const hLen = Math.hypot(bxRaw, bzRaw) || 1;
        const bx = bxRaw / hLen;
        const bz = bzRaw / hLen;
        const vFwdX = -Math.sin(other.yaw);
        const vFwdZ = -Math.cos(other.yaw);
        const vRgtX = Math.cos(other.yaw);
        const vRgtZ = -Math.sin(other.yaw);
        other.deathHitFwd = Number((bx * vFwdX + bz * vFwdZ).toFixed(3));
        other.deathHitRight = Number((bx * vRgtX + bz * vRgtZ).toFixed(3));
        other.deathHeadshot = false;
        other.deathStyle = (other.id + other.deaths) % 3;
        if (!isFriendly && caller) {
          caller.kills++;
        }
        this.tickets[other.team] = Math.max(0, this.tickets[other.team] - 1);
        const killerRefPos = caller ? caller.pos : { x: m.x, y: m.y, z: m.z };
        this.emitEvent({
          type: 'kill',
          killerId: m.ownerId,
          killerName: m.ownerName || caller?.name || '迫撃砲',
          killerTeam: m.team,
          killerClassId: caller?.classId || 'officer',
          killerPos: [Number(killerRefPos.x.toFixed(2)), Number(killerRefPos.y.toFixed(2)), Number(killerRefPos.z.toFixed(2))],
          dist: Math.round(Math.hypot(other.pos.x - killerRefPos.x, other.pos.z - killerRefPos.z)),
          victimId: other.id,
          victimName: other.name,
          victimTeam: other.team,
          weaponName: isFriendly ? '迫撃砲 (FF)' : '迫撃砲',
          headshot: false,
          friendlyFire: isFriendly,
        });
      }
    }

    this.emitEvent({
      type: 'mortarImpact',
      id: m.id,
      team: m.team,
      callerId: m.ownerId,
      pos: [m.x, m.y, m.z],
      radius: m.radius,
    });
  }

  _stepMortars(dt) {
    if (!this.mortarShells.length) return;
    for (let i = this.mortarShells.length - 1; i >= 0; i--) {
      const m = this.mortarShells[i];
      m.timer -= dt;
      if (m.timer <= m.warnSec && !m.warnSent) {
        m.warnSent = true;
        this.emitEvent({
          type: 'mortarWhistle',
          id: m.id,
          team: m.team,
          pos: [m.x, m.y, m.z],
        });
      }
      if (m.timer <= 0) {
        this.mortarShells.splice(i, 1);
        this._detonateMortarShell(m);
      }
    }
  }

  _stepFlags(dt) {
    let blueOwned = 0;
    let redOwned = 0;
    for (const f of this.flags) {
      let blueIn = 0;
      let redIn = 0;
      for (const s of this.soldiers) {
        if (!s.alive) continue;
        if (Math.hypot(s.pos.x - f.x, s.pos.z - f.z) <= f.radius) {
          if (s.team === 'blue') blueIn++;
          else redIn++;
        }
      }
      const net = blueIn - redIn;
      f.contested = blueIn > 0 && redIn > 0;
      if (net !== 0) {
        // Battlefield-style majority capture: outnumbering enemies inside the zone still pushes the flag
        const rate = (f.contested ? 0.11 : 0.16) + Math.min(0.20, (Math.abs(net) - 1) * 0.055);
        const prevOwner = f.owner;
        f.progress = Math.max(-1, Math.min(1, f.progress + Math.sign(net) * rate * dt));
        if (f.progress >= 1 && f.owner !== 'blue') {
          f.owner = 'blue';
          for (const s of this.soldiers) {
            if (s.alive && s.team === 'blue' && Math.hypot(s.pos.x - f.x, s.pos.z - f.z) <= f.radius) s.captures++;
          }
          this.emitEvent({ type: 'flagCapture', flagId: f.id, flagName: f.name, team: 'blue', prevOwner });
        } else if (f.progress <= -1 && f.owner !== 'red') {
          f.owner = 'red';
          for (const s of this.soldiers) {
            if (s.alive && s.team === 'red' && Math.hypot(s.pos.x - f.x, s.pos.z - f.z) <= f.radius) s.captures++;
          }
          this.emitEvent({ type: 'flagCapture', flagId: f.id, flagName: f.name, team: 'red', prevOwner });
        } else if (Math.abs(f.progress) < 0.08 && f.owner !== null) {
          f.owner = null;
        }
      }
      if (f.owner === 'blue') blueOwned++;
      else if (f.owner === 'red') redOwned++;
    }

    if (!this.matchEnded) {
      const diff = Math.abs(blueOwned - redOwned);
      if (blueOwned > redOwned) {
        const bleed = blueOwned === this.flags.length ? 3.0 : (0.7 + diff * 0.45);
        this.tickets.red = Math.max(0, this.tickets.red - bleed * dt);
      } else if (redOwned > blueOwned) {
        const bleed = redOwned === this.flags.length ? 3.0 : (0.7 + diff * 0.45);
        this.tickets.blue = Math.max(0, this.tickets.blue - bleed * dt);
      }
    }
  }

  endMatch(reason = 'tickets') {
    if (this.matchEnded && this.matchResult) return this.matchResult;
    this.matchEnded = true;
    this.mortarShells = [];
    this.bbProjectiles = [];
    const bT = Math.max(0, Math.ceil(this.tickets.blue));
    const rT = Math.max(0, Math.ceil(this.tickets.red));
    const winner = bT > rT ? 'blue' : (rT > bT ? 'red' : 'draw');
    const players = this.soldiers.map((s) => ({
      id: s.id,
      name: s.name,
      team: s.team,
      classId: s.classId,
      controller: s.controller,
      kills: s.kills,
      deaths: s.deaths,
      headshots: s.headshots,
      captures: s.captures,
      damageDealt: s.damageDealt,
      accuracy: s.shotsFired > 0 ? Math.round((s.shotsHit / s.shotsFired) * 1000) / 10 : 0,
      score: s.kills * 100 + s.headshots * 35 + s.captures * 120,
    })).sort((a, b) => b.score - a.score || b.kills - a.kills);
    this.matchResult = {
      winner,
      endReason: reason,
      tickets: { blue: bT, red: rT },
      elapsedSec: Math.round(this.matchElapsed),
      players,
    };
    this.emitEvent({ type: 'matchEnded', result: this.matchResult });
    return this.matchResult;
  }

  _computePeekAndLean(s, manualLean, workingNow, dt) {
    let targetPeek = 0;
    let targetLean = 0;
    if (!s.alive || workingNow || s.sprinting || s.reloadTimer > 0 || s.boltTimer > 0) {
      s._autoLeanLatch = 0;
    } else {
      const fwdX = -Math.sin(s.yaw);
      const fwdZ = -Math.cos(s.yaw);
      const rgtX = Math.cos(s.yaw);
      const rgtZ = -Math.sin(s.yaw);
      const baseEyeY = s.pos.y + getEyeHeight(s.crouching);
      const baseEye = { x: s.pos.x, y: baseEyeY, z: s.pos.z };

      const canLeanSide = (side) => {
        const probe = {
          x: s.pos.x + rgtX * side * (ARMY_LEAN_MAX_OFFSET + 0.14),
          y: baseEyeY,
          z: s.pos.z + rgtZ * side * (ARMY_LEAN_MAX_OFFSET + 0.14),
        };
        return raycastArmyCover(baseEye, probe, this.coverStates, this.trenches, this.sandbags, this.mapId) === null;
      };

      const isFrontBlocked = (eyeX, eyeY, eyeZ, dist) => {
        const p0 = { x: eyeX, y: eyeY, z: eyeZ };
        const p1 = { x: eyeX + fwdX * dist, y: eyeY, z: eyeZ + fwdZ * dist };
        return raycastArmyCover(p0, p1, this.coverStates, this.trenches, this.sandbags, this.mapId) !== null;
      };

      // 1. Auto-pop-up peek over low cover (sandbags, low walls, shallow ditches) when crouching + ADS
      if (s.crouching && s.ads) {
        const frontProbe = (s.peekUp || 0) > 0.35 ? 1.85 : 1.55;
        if (isFrontBlocked(s.pos.x, baseEyeY, s.pos.z, frontProbe)) {
          const peekEyeY = baseEyeY + ARMY_PEEK_MAX_RISE;
          const headroomClear = raycastArmyCover(
            baseEye,
            { x: s.pos.x, y: peekEyeY + 0.12, z: s.pos.z },
            this.coverStates, this.trenches, this.sandbags, this.mapId,
          ) === null;
          if (headroomClear && !isFrontBlocked(s.pos.x, peekEyeY, s.pos.z, 2.6)) {
            targetPeek = 1;
          }
        }
      }

      // 2. Manual left/right lean (Z / X) takes priority over auto-lean
      if (manualLean !== 0) {
        const side = manualLean > 0 ? 1 : -1;
        s._autoLeanLatch = 0;
        if (canLeanSide(side)) targetLean = side;
      } else if (s.ads && targetPeek === 0) {
        // 3. Corner auto-lean during ADS when facing a tall wall edge (never triggers behind thin poles/trees)
        const frontProbe = s._autoLeanLatch !== 0 ? 1.85 : 1.45;
        if (isFrontBlocked(s.pos.x, baseEyeY, s.pos.z, frontProbe)) {
          const testCornerSide = (side) => {
            if (!canLeanSide(side)) return false;
            const lx = s.pos.x + rgtX * side * ARMY_LEAN_MAX_OFFSET;
            const lz = s.pos.z + rgtZ * side * ARMY_LEAN_MAX_OFFSET;
            return !isFrontBlocked(lx, baseEyeY, lz, 2.8);
          };
          const leftOk = testCornerSide(-1);
          const rightOk = testCornerSide(1);
          if (leftOk && !rightOk) {
            s._autoLeanLatch = -1;
            targetLean = -1;
          } else if (rightOk && !leftOk) {
            s._autoLeanLatch = 1;
            targetLean = 1;
          } else if (s._autoLeanLatch === -1 && leftOk) {
            targetLean = -1;
          } else if (s._autoLeanLatch === 1 && rightOk) {
            targetLean = 1;
          } else {
            s._autoLeanLatch = 0;
          }
        } else {
          s._autoLeanLatch = 0;
        }
      } else {
        s._autoLeanLatch = 0;
      }
    }

    s.lean = (s.lean || 0) + (targetLean - (s.lean || 0)) * (1 - Math.exp(-11.5 * dt));
    s.peekUp = (s.peekUp || 0) + (targetPeek - (s.peekUp || 0)) * (1 - Math.exp(-12.5 * dt));
    if (Math.abs(s.lean) < 0.004 && targetLean === 0) s.lean = 0;
    if (Math.abs(s.peekUp) < 0.004 && targetPeek === 0) s.peekUp = 0;
  }

  _checkMatchEnd() {
    if (this.matchEnded) return;
    if (this.tickets.blue <= 0 || this.tickets.red <= 0) {
      this.endMatch('tickets');
    } else if (this.rules.matchTimeSec > 0 && this.matchElapsed >= this.rules.matchTimeSec) {
      this.endMatch('time_limit');
    }
  }

  step(inputs = {}, dt = ARMY_SIM_DT) {
    this.tick++;
    this.simTime += dt;
    if (this.matchEnded) {
      this.mortarShells = [];
      this.bbProjectiles = [];
      for (const s of this.soldiers) {
        s.vel.x = 0;
        s.vel.z = 0;
        s.sprinting = false;
        s.ads = false;
        s.digTimer = 0;
        s.digPlan = null;
        s.buildTimer = 0;
        s.buildPlan = null;
      }
      return;
    }
    this.matchElapsed += dt;

    for (let i = 0; i < this.soldiers.length; i++) {
      const s = this.soldiers[i];
      const inp = inputs[s.id] || {};
      const cls = getArmyClassSpec(s.classId);
      const wp = getArmyWeaponSpec(s.team, s.classId);

      if (s.mortarCooldown > 0) s.mortarCooldown = Math.max(0, s.mortarCooldown - dt);
      if (s.trenchCooldown > 0) s.trenchCooldown = Math.max(0, s.trenchCooldown - dt);
      if (s.sandbagCooldown > 0) s.sandbagCooldown = Math.max(0, s.sandbagCooldown - dt);
      if (s.smokeCooldown > 0) s.smokeCooldown = Math.max(0, s.smokeCooldown - dt);

      if (!s.alive) {
        s.digTimer = 0;
        s.digPlan = null;
        s.buildTimer = 0;
        s.buildPlan = null;
        s.respawnTimer = Math.max(0, s.respawnTimer - dt);
        if (s.respawnTimer <= 0 && !this.matchEnded) {
          this.spawnSoldier(s, i);
        }
        continue;
      }

      const fireSpec = getEffectiveWeaponFireSpec(wp, s.classId, Boolean(this.rules.airsoftMode));
      if (s.spotTimer > 0) s.spotTimer = Math.max(0, s.spotTimer - dt);
      if (s.fireCooldown > 0) {
        s.fireCooldown -= dt;
        if (s.fireCooldown < 0 && (!inp.fire || fireSpec.semiAuto || this.matchEnded)) {
          s.fireCooldown = 0;
        }
      }
      if (s.boltDelayTimer > 0) {
        s.boltDelayTimer = Math.max(0, s.boltDelayTimer - dt);
        if (s.boltDelayTimer <= 0 && s.reloadTimer <= 0 && s.ammo > 0 && wp.boltAction) {
          s.boltTimer = wp.boltCycleSec || 2.0;
          s.ads = false;
        }
      } else if (s.boltTimer > 0) {
        s.boltTimer = Math.max(0, s.boltTimer - dt);
      }
      if (s.bloom > 0) s.bloom = Math.max(0, s.bloom - wp.bloomRecover * dt);
      s.timeSinceDamaged += dt;

      if (s.hp < s.maxHp && s.timeSinceDamaged >= ARMY_REGEN_DELAY_SEC) {
        s.hp = Math.min(s.maxHp, s.hp + ARMY_REGEN_RATE * dt);
      }

      if (s.reloadTimer > 0) {
        s.reloadTimer = Math.max(0, s.reloadTimer - dt);
        if (s.reloadTimer <= 0) {
          s.ammo = wp.magSize;
        }
      }

      if (typeof inp.aimYaw === 'number') s.yaw = wrapAngle(inp.aimYaw);
      if (typeof inp.aimPitch === 'number') s.pitch = Math.max(-1.25, Math.min(1.25, inp.aimPitch));

      if (inp.reload) this.startReload(s);
      if (inp.digTrench && s.digTimer <= 0 && s.buildTimer <= 0) this.startDigTrench(s);
      if (inp.placeSandbag && s.buildTimer <= 0 && s.digTimer <= 0) this.startPlaceSandbag(s);
      if (inp.throwSmoke) this.throwSmoke(s, s.yaw, s.pitch);

      const moveFwd = Math.max(-1, Math.min(1, Number(inp.moveFwd) || 0));
      const moveRight = Math.max(-1, Math.min(1, Number(inp.moveRight) || 0));
      const mag = Math.hypot(moveFwd, moveRight);
      let nFwd = mag > 1 ? moveFwd / mag : moveFwd;
      let nRight = mag > 1 ? moveRight / mag : moveRight;

      let diggingNow = false;
      if (s.digTimer > 0) {
        if (inp.fire || inp.sprint || inp.reload || mag > 0.65 || s.classId !== 'sniper' || s.reloadTimer > 0) {
          s.digTimer = 0;
          s.digPlan = null;
        } else {
          diggingNow = true;
          s.crouching = true;
          s.sprinting = false;
          s.ads = false;
          nFwd = 0;
          nRight = 0;
          s.digTimer = Math.max(0, s.digTimer - dt);
          if (s.digTimer <= 0) {
            this._completeDigTrench(s);
            diggingNow = false;
          }
        }
      }

      let buildingNow = false;
      if (!diggingNow && s.buildTimer > 0) {
        if (inp.fire || inp.sprint || inp.reload || mag > 0.65 || s.classId !== 'rifleman' || s.reloadTimer > 0) {
          s.buildTimer = 0;
          s.buildPlan = null;
        } else {
          buildingNow = true;
          s.crouching = true;
          s.sprinting = false;
          s.ads = false;
          nFwd = 0;
          nRight = 0;
          s.buildTimer = Math.max(0, s.buildTimer - dt);
          if (s.buildTimer <= 0) {
            this._completePlaceSandbag(s);
            buildingNow = false;
          }
        }
      }

      const workingNow = diggingNow || buildingNow;
      // Sprinting forward stands up out of crouch; ADS / firing / reloading still cancel sprint
      const wantSprint = !workingNow && Boolean(inp.sprint && nFwd > 0.35 && !inp.ads && s.reloadTimer <= 0 && !inp.fire);
      if (!workingNow) s.crouching = Boolean(inp.crouch) && !wantSprint;
      s.sprinting = wantSprint;
      s.ads = !workingNow && Boolean(inp.ads && !wantSprint && s.boltTimer <= 0 && s.reloadTimer <= 0);

      const baseSpeed = s.crouching ? 2.9 : (s.ads ? 3.1 : (s.sprinting ? 7.4 : 5.2));
      const maxSpd = baseSpeed * cls.moveMult;
      const fwdX = -Math.sin(s.yaw);
      const fwdZ = -Math.cos(s.yaw);
      const rgtX = Math.cos(s.yaw);
      const rgtZ = -Math.sin(s.yaw);
      const tvx = (fwdX * nFwd + rgtX * nRight) * maxSpd;
      const tvz = (fwdZ * nFwd + rgtZ * nRight) * maxSpd;

      const accel = 1 - Math.exp(-16 * dt);
      s.vel.x += (tvx - s.vel.x) * accel;
      s.vel.z += (tvz - s.vel.z) * accel;
      s.pos.x += s.vel.x * dt;
      s.pos.z += s.vel.z * dt;
      resolveSoldierCollision(s.pos, SOLDIER_RADIUS, this.coverStates, this.trenches, this.sandbags, this.mapId);
      const manualLean = Number(inp.lean) > 0.25 ? 1 : (Number(inp.lean) < -0.25 ? -1 : 0);
      this._computePeekAndLean(s, manualLean, workingNow, dt);

      const spd = Math.hypot(s.vel.x, s.vel.z);
      if (spd > 0.2) {
        const strideRate = s.crouching ? 3.2 : (s.sprinting ? 1.95 : 2.25);
        s.walkPhase += spd * dt * strideRate;
      }

      const calledMortar = Boolean(inp.callMortar && !this.matchEnded && this.callMortarStrike(s, s.yaw, s.pitch));
      const fireHeld = Boolean(inp.fire && !this.matchEnded);
      const canFire = !workingNow && !calledMortar && (fireSpec.semiAuto ? (fireHeld && !s.prevFireHeld) : fireHeld);
      if (canFire && !s.sprinting) {
        this.fireWeapon(s);
      }
      s.prevFireHeld = fireHeld;
    }

    // Soft 2D separation so large squads (up to 16v16) never stack on one spot
    const pushed = new Set();
    const minSep = 0.84;
    const minSepSq = minSep * minSep;
    for (let i = 0; i < this.soldiers.length; i++) {
      const a = this.soldiers[i];
      if (!a.alive) continue;
      for (let j = i + 1; j < this.soldiers.length; j++) {
        const b = this.soldiers[j];
        if (!b.alive) continue;
        const dx = b.pos.x - a.pos.x;
        const dz = b.pos.z - a.pos.z;
        const dSq = dx * dx + dz * dz;
        if (dSq < minSepSq && dSq > 1e-6) {
          const d = Math.sqrt(dSq);
          const push = (minSep - d) * 0.35;
          const nx = dx / d;
          const nz = dz / d;
          a.pos.x -= nx * push;
          a.pos.z -= nz * push;
          b.pos.x += nx * push;
          b.pos.z += nz * push;
          pushed.add(a);
          pushed.add(b);
        }
      }
    }
    for (const s of pushed) {
      resolveSoldierCollision(s.pos, SOLDIER_RADIUS, this.coverStates, this.trenches, this.sandbags, this.mapId);
    }

    this._stepBbProjectiles(dt);
    this._stepMortars(dt);
    this._stepSmokes(dt);
    this._stepFlags(dt);
    this._checkMatchEnd();
  }

  consumeSnapshot() {
    const events = this.events;
    this.events = [];
    const coverStatesObj = {};
    for (const [k, v] of this.coverStates.entries()) coverStatesObj[k] = v;

    return {
      type: 'armyState',
      tick: this.tick,
      t: this.simTime,
      mapId: this.mapId,
      rules: { ...this.rules },
      tickets: {
        blue: Math.ceil(this.tickets.blue),
        red: Math.ceil(this.tickets.red),
      },
      flags: this.flags.map((f) => ({
        id: f.id,
        name: f.name,
        x: f.x,
        z: f.z,
        radius: f.radius,
        owner: f.owner,
        progress: Number(f.progress.toFixed(3)),
        contested: f.contested,
      })),
      coverStates: coverStatesObj,
      trenches: this.trenches.map((tr) => ({
        id: tr.id,
        team: tr.team,
        x: Number(tr.x.toFixed(2)),
        y: Number(tr.y.toFixed(2)),
        z: Number(tr.z.toFixed(2)),
        fx: tr.fx,
        fz: tr.fz,
        yaw: tr.yaw,
        hp: Math.round(tr.hp),
        maxHp: tr.maxHp,
      })),
      sandbags: this.sandbags.map((sb) => ({
        id: sb.id,
        team: sb.team,
        x: Number(sb.x.toFixed(2)),
        y: Number(sb.y.toFixed(2)),
        z: Number(sb.z.toFixed(2)),
        fx: sb.fx,
        fz: sb.fz,
        yaw: sb.yaw,
        hp: Math.round(sb.hp),
        maxHp: sb.maxHp,
      })),
      smokeClouds: this.smokeClouds
        .filter((c) => c.active)
        .map((c) => ({
          id: c.id,
          team: c.team,
          x: Number(c.x.toFixed(2)),
          y: Number(c.y.toFixed(2)),
          z: Number(c.z.toFixed(2)),
          radius: c.radius,
          density: Number(c.density.toFixed(3)),
          age: Number(c.age.toFixed(2)),
        })),
      classUsage: {
        blue: this.getTeamClassUsage('blue', { aliveOnly: true }),
        red: this.getTeamClassUsage('red', { aliveOnly: true }),
      },
      mortars: this.mortarShells
        .filter((m) => m.timer <= m.warnSec)
        .map((m) => ({
          id: m.id,
          team: m.team,
          x: m.x,
          y: m.y,
          z: m.z,
          timer: Number(Math.max(0, m.timer).toFixed(2)),
          warnSec: m.warnSec,
          radius: m.radius,
        })),
      bbs: this.bbProjectiles.map((b) => ({
        id: b.id,
        team: b.team,
        x: Number(b.x.toFixed(2)),
        y: Number(b.y.toFixed(2)),
        z: Number(b.z.toFixed(2)),
      })),
      soldiers: this.soldiers.map((s) => ({
        id: s.id,
        name: s.name,
        team: s.team,
        classId: s.classId,
        nextClassId: s.nextClassId,
        controller: s.controller,
        pos: [s.pos.x, s.pos.y, s.pos.z],
        vel: [s.vel.x, s.vel.y, s.vel.z],
        yaw: s.yaw,
        pitch: s.pitch,
        hp: Math.round(s.hp),
        maxHp: s.maxHp,
        alive: s.alive,
        respawnTimer: Number(s.respawnTimer.toFixed(2)),
        crouching: s.crouching,
        sprinting: s.sprinting,
        ads: s.ads,
        lean: Number((s.lean || 0).toFixed(3)),
        peekUp: Number((s.peekUp || 0).toFixed(3)),
        ammo: s.ammo,
        magSize: s.magSize,
        bloom: Number((s.bloom || 0).toFixed(4)),
        reloadTimer: Number(s.reloadTimer.toFixed(2)),
        boltDelayTimer: Number((s.boltDelayTimer || 0).toFixed(2)),
        boltTimer: Number(s.boltTimer.toFixed(2)),
        mortarCooldown: Number((s.mortarCooldown || 0).toFixed(1)),
        trenchCooldown: Number((s.trenchCooldown || 0).toFixed(1)),
        digTimer: Number((s.digTimer || 0).toFixed(2)),
        digDuration: s.digDuration || ARMY_TRENCH_DIG_SEC,
        sandbagCooldown: Number((s.sandbagCooldown || 0).toFixed(1)),
        buildTimer: Number((s.buildTimer || 0).toFixed(2)),
        buildDuration: s.buildDuration || ARMY_SANDBAG_BUILD_SEC,
        smokeCooldown: Number((s.smokeCooldown || 0).toFixed(1)),
        spotTimer: Number(s.spotTimer.toFixed(2)),
        walkPhase: s.walkPhase,
        deathHitFwd: s.deathHitFwd || 0,
        deathHitRight: s.deathHitRight || 0,
        deathHeadshot: Boolean(s.deathHeadshot),
        deathStyle: s.deathStyle || 0,
        kills: s.kills,
        deaths: s.deaths,
        headshots: s.headshots,
        captures: s.captures,
      })),
      match: {
        ended: this.matchEnded,
        elapsedSec: Math.round(this.matchElapsed),
        result: this.matchResult,
      },
      events,
    };
  }
}

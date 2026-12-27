import { AIRCRAFT_TYPES, getAircraftSpec } from '../../shared/aircraftTypes.js';
import { VALID_GAME_MODES, getGameModeSpec, normalizeGameMode } from '../../shared/gameModes.js';
import {
  getGroundHeight,
  getRunwayGridSpawnAt,
  getRunwaySpawnAt,
  getSeaplaneGridSpawnAt,
  getSeaplaneSpawnAt,
  getTeamRunwaySpawn,
  getTeamSeaplaneSpawn,
  isRunwayStartMode,
  normalizeStartMode,
} from '../../shared/terrainMath.js';
import { AIRCRAFT_CONFIG as CFG, GRAVITY, GUN_CONFIG } from './constants.js';
import { stepAircraft } from './FlightModel.js';
import { Quat, Vec3, clamp } from './math.js';
import { ModeManager } from './ModeManager.js';
import { stepRtbAutopilot } from './RtbAutopilot.js';
import { createWeaponsForType, stepProjectiles } from './WeaponSystem.js';

export const MAX_SLOTS = 8;
const START_HOLD_SEC = 5.0;
const COMBAT_SAFE_SEC = 30.0;
const GO_FIGHT_BANNER_SEC = 2.2;
const VALID_DOWNED_MODES = new Set(['parachute', 'rtb']);
const VALID_DAMAGE_MODES = new Set(['part', 'uniform', 'smoke']);
const VALID_AI_SKILLS = new Set(['rookie', 'normal', 'veteran', 'ace']);
const VALID_AI_TACTICS = new Set(['auto', 'dogfight', 'bnz', 'aggressive', 'wingman', 'evasive', 'passive']);

function emptyPartDamage() {
  return { engine: 0, tail: 0, wingLeft: 0, wingRight: 0, fuselage: 0 };
}

function createAircraftState(id, name, team, aircraftType, controller = 'human') {
  const spec = getAircraftSpec(aircraftType);
  return {
    id,
    name,
    team, // 'blue' | 'red'
    colorScheme: team,
    controller, // 'human' | 'ai'
    passiveTarget: false,
    aiSkill: 'normal',
    aiTactic: 'auto',
    ready: false,
    isMobile: false,
    lobbyClientId: null,
    aircraftType: spec.id,
    alive: true,
    respawnTimer: 0,
    hp: spec.maxHp,
    maxHp: spec.maxHp,
    engineDamaged: false,
    engineFailed: false,
    partDamage: emptyPartDamage(),
    smokeLevel: 0,
    smokeType: 'none',
    lastHitPart: null,
    downedState: 'none',
    rtbMode: false,
    rtbPhase: null,
    rtbBaseId: null,
    rtbHeadingRad: null,
    rtbTimer: 0,
    parachutePos: null,
    parachuteVel: null,
    pos: Vec3.create(0, CFG.spawnAltitude, 0),
    vel: Vec3.create(0, 0, -CFG.spawnSpeed),
    quat: Quat.identity(),
    omega: Vec3.create(0, 0, 0),
    throttle: 0.85,
    throttleCmd: 0.85,
    isRocket: spec.propulsion === 'rocket',
    rocketFuel: spec.propulsion === 'rocket' ? (spec.rocketFuelMax || 360) : 0,
    rocketFuelMax: spec.propulsion === 'rocket' ? (spec.rocketFuelMax || 360) : 0,
    rocketFuelEmpty: false,
    hasWep: spec.hasWep !== false,
    wepFuel: spec.hasWep !== false ? CFG.wepMaxSeconds : 0,
    wepEmpty: false,
    engineHot: false,
    overheatWear: 0,
    engineTemp: CFG.tempCruise,
    overheated: false,
    aiThrottleTimer: 0,
    aiDesiredThrottle: 1.0,
    aileron: 0,
    elevator: 0,
    rudder: 0,
    gearTarget: 0,
    gearPos: 0,
    flapStage: 0,
    flapPos: 0,
    braking: false,
    hasAirbrake: Boolean(spec.hasAirbrake),
    airbrake: false,
    onGround: false,
    onRunway: false,
    onWater: false,
    inWaterZone: false,
    repairing: false,
    airspeed: CFG.spawnSpeed,
    alpha: 0,
    beta: 0,
    stallFactor: 0,
    buffet: 0,
    gLoad: 1.0,
    blackout: 0,
    redout: 0,
    glocHoldTimer: 0,
    glocTimer: 0,
    glocRollSign: 1,
    climbRate: 0,
    agl: CFG.spawnAltitude,
    rpm: 2200,
    propAngle: 0,
    flightTime: 0,
    firing: false,
    outOfBounds: false,
    lastAttackerId: null,
    lastHitTime: -10,
    kills: 0,
    deaths: 0,
    shotsFired: 0,
    shotsHit: 0,
    damageDealt: 0,
    weapons: createWeaponsForType(spec.id),
  };
}

export class WorldState {
  constructor({ startMode = 'air', rules = null } = {}) {
    this.tick = 0;
    this.simTime = 0;
    this.nextProjectileId = 1;
    this.nextSlotId = 3;
    this.startMode = normalizeStartMode(startMode, 'air');
    this.lastPreset = null;
    this.startHoldTimer = 0;
    this.combatSafeTimer = 0;
    this.goFightBannerTimer = 0;
    this.rules = {
      allowAssist: true,
      allowLeadMarker: true,
      enableStickyAim: false,
      enableGloc: true,
      allowSimpleHud: true,
      allowRadar: true,
      damageMode: 'part',
      enablePartDamage: true,
      downedMode: 'parachute',
      enableLargeHitbox: true,
      enableBulletMagnetism: true,
      enableLowHp: false,
      enableInfiniteAmmo: false,
      enableDebugToolbar: false,
      matchTimeSec: 0,
      killLimit: 0,
      gameMode: 'dogfight',
    };
    this.matchElapsed = 0;
    this.matchEnded = false;
    this.matchResult = null;
    this.projectiles = [];
    this.events = [];
    this.aircraft = [
      createAircraftState(1, 'ALPHA-1', 'blue', 'mustang', 'human'),
      createAircraftState(2, 'BRAVO-2', 'red', 'zero', 'human'),
    ];
    if (rules) this.setRules(rules);
    this.modeManager = new ModeManager(this);
    this.resetAircraft(this.aircraft[0]);
    this.resetAircraft(this.aircraft[1]);
    this._initStartSequence();
  }

  isStartHoldActive() {
    return (this.startHoldTimer || 0) > 0;
  }

  isCombatSafeActive() {
    return (this.startHoldTimer || 0) > 0 || (this.combatSafeTimer || 0) > 0;
  }

  _initStartSequence() {
    const isRunway = isRunwayStartMode(this.startMode);
    const skipSeq = !isRunway || this.lastPreset === 'test';
    this.startHoldTimer = skipSeq ? 0 : START_HOLD_SEC;
    this.combatSafeTimer = skipSeq || this.rules?.gameMode === 'landing_challenge' ? 0 : COMBAT_SAFE_SEC;
    this.goFightBannerTimer = 0;
  }

  _getTeamIndex(ac) {
    const teamMembers = this.aircraft.filter((a) => a.team === ac.team);
    return Math.max(0, teamMembers.indexOf(ac));
  }

  _nextCallsign(team) {
    const count = this.aircraft.filter((a) => a.team === team).length + 1;
    return `${team === 'blue' ? 'BLUE' : 'RED'}-${count}`;
  }

  addSlot({ team = 'red', controller = 'ai', aircraftType = null, name = null, aiSkill = 'normal', aiTactic = 'auto' } = {}) {
    if (this.aircraft.length >= MAX_SLOTS) return null;
    const validTeam = team === 'blue' ? 'blue' : 'red';
    const validCtrl = controller === 'human' ? 'human' : 'ai';
    const defaultType = validTeam === 'blue' ? 'spitfire' : 'fw190';
    const chosenType = AIRCRAFT_TYPES[aircraftType] ? aircraftType : defaultType;
    const id = this.nextSlotId++;
    const callsign = name || this._nextCallsign(validTeam);
    const ac = createAircraftState(id, callsign, validTeam, chosenType, validCtrl);
    ac.aiSkill = VALID_AI_SKILLS.has(aiSkill) ? aiSkill : 'normal';
    ac.aiTactic = VALID_AI_TACTICS.has(aiTactic) ? aiTactic : 'auto';
    this.aircraft.push(ac);
    this.resetAircraft(ac);
    this.emitEvent({ type: 'slotAdded', slotId: id, team: validTeam, controller: validCtrl, aircraftType: chosenType });
    return ac;
  }

  setSlotAiProfile(slotId, { aiSkill, aiTactic } = {}) {
    const ac = this.getAircraft(slotId);
    if (!ac) return false;
    if (VALID_AI_SKILLS.has(aiSkill)) ac.aiSkill = aiSkill;
    if (VALID_AI_TACTICS.has(aiTactic)) {
      ac.aiTactic = aiTactic;
      ac.passiveTarget = aiTactic === 'passive';
    }
    this.emitEvent({ type: 'slotUpdated', slotId, aiSkill: ac.aiSkill, aiTactic: ac.aiTactic });
    return true;
  }

  removeSlot(slotId) {
    if (this.aircraft.length <= 2) return false;
    const idx = this.aircraft.findIndex((a) => a.id === slotId);
    if (idx === -1) return false;
    const ac = this.aircraft[idx];
    const teamCount = this.aircraft.filter((a) => a.team === ac.team).length;
    // Keep at least 1 aircraft on each team
    if (teamCount <= 1) return false;
    this.aircraft.splice(idx, 1);
    this.emitEvent({ type: 'slotRemoved', slotId });
    return true;
  }

  setSlotTeam(slotId, team) {
    const validTeam = team === 'blue' ? 'blue' : 'red';
    const ac = this.getAircraft(slotId);
    if (!ac || ac.team === validTeam) return false;
    ac.team = validTeam;
    ac.colorScheme = validTeam;
    this.resetAircraft(ac);
    this.emitEvent({ type: 'slotUpdated', slotId, team: validTeam });
    return true;
  }

  setSlotController(slotId, controller) {
    const ac = this.getAircraft(slotId);
    if (!ac) return false;
    ac.controller = controller === 'ai' ? 'ai' : 'human';
    this.emitEvent({ type: 'slotUpdated', slotId, controller: ac.controller });
    return true;
  }

  applyPreset(presetName, options = {}) {
    this.projectiles = [];
    this.nextSlotId = 1;
    const playerAircraft = AIRCRAFT_TYPES[options.defaultAircraft] ? options.defaultAircraft : 'mustang';
    const soloEnemy = playerAircraft === 'savoia'
      ? 'curtiss'
      : playerAircraft === 'curtiss'
        ? 'savoia'
        : (playerAircraft === 'zero' || playerAircraft === 'shinden' ? 'mustang' : 'zero');
    const configs = {
      test: [
        { team: 'blue', type: playerAircraft, ctrl: 'human', name: 'PLAYER-1' },
        { team: 'red', type: soloEnemy, ctrl: 'ai', name: 'TARGET-DRONE', passiveTarget: true },
      ],
      solo: [
        { team: 'blue', type: playerAircraft, ctrl: 'human', name: 'PLAYER-1' },
        { team: 'red', type: soloEnemy, ctrl: 'ai', name: 'AI-RED-1' },
      ],
      solo2v2: [
        { team: 'blue', type: playerAircraft, ctrl: 'human', name: 'PLAYER-1' },
        { team: 'blue', type: 'spitfire', ctrl: 'ai', name: 'WINGMAN' },
        { team: 'red', type: 'zero', ctrl: 'ai', name: 'AI-RED-1' },
        { team: 'red', type: 'fw190', ctrl: 'ai', name: 'AI-RED-2' },
      ],
      '1v1': [
        { team: 'blue', type: 'mustang', ctrl: 'human', name: 'BLUE-1' },
        { team: 'red', type: 'zero', ctrl: 'human', name: 'RED-1' },
      ],
      '2v2': [
        { team: 'blue', type: 'mustang', ctrl: 'human', name: 'BLUE-1' },
        { team: 'blue', type: 'spitfire', ctrl: 'ai', name: 'BLUE-2' },
        { team: 'red', type: 'zero', ctrl: 'human', name: 'RED-1' },
        { team: 'red', type: 'fw190', ctrl: 'ai', name: 'RED-2' },
      ],
      '3v3': [
        { team: 'blue', type: 'mustang', ctrl: 'human', name: 'BLUE-1' },
        { team: 'blue', type: 'spitfire', ctrl: 'ai', name: 'BLUE-2' },
        { team: 'blue', type: 'p38', ctrl: 'ai', name: 'BLUE-3' },
        { team: 'red', type: 'zero', ctrl: 'human', name: 'RED-1' },
        { team: 'red', type: 'fw190', ctrl: 'ai', name: 'RED-2' },
        { team: 'red', type: 'shinden', ctrl: 'ai', name: 'RED-3' },
      ],
      '4v4': [
        { team: 'blue', type: 'mustang', ctrl: 'human', name: 'BLUE-1' },
        { team: 'blue', type: 'spitfire', ctrl: 'ai', name: 'BLUE-2' },
        { team: 'blue', type: 'p38', ctrl: 'ai', name: 'BLUE-3' },
        { team: 'blue', type: 'shinden', ctrl: 'ai', name: 'BLUE-4' },
        { team: 'red', type: 'zero', ctrl: 'human', name: 'RED-1' },
        { team: 'red', type: 'fw190', ctrl: 'ai', name: 'RED-2' },
        { team: 'red', type: 'me263', ctrl: 'ai', name: 'RED-3' },
        { team: 'red', type: 'savoia', ctrl: 'ai', name: 'RED-4' },
      ],
    };
    const list = configs[presetName] || configs['1v1'];
    this.aircraft = list.map((c) => {
      const ac = createAircraftState(this.nextSlotId++, c.name, c.team, c.type, c.ctrl);
      ac.passiveTarget = Boolean(c.passiveTarget);
      if (c.passiveTarget) ac.aiTactic = 'passive';
      return ac;
    });
    this.lastPreset = presetName;
    this.matchElapsed = 0;
    this.matchEnded = false;
    this.matchResult = null;
    this.modeManager?.reset();
    for (const ac of this.aircraft) this.resetAircraft(ac);
    this._initStartSequence();
    this.emitEvent({ type: 'matchReset' });
  }

  applyCustomSlots(slotSpecs) {
    if (!Array.isArray(slotSpecs)) return false;
    const cleaned = slotSpecs
      .slice(0, 4)
      .filter((s) => s && typeof s === 'object' && AIRCRAFT_TYPES[s.aircraftType]);
    const minSlots = this.rules?.gameMode === 'landing_challenge' ? 1 : 2;
    if (cleaned.length < minSlots) return false;

    this.projectiles = [];
    this.nextSlotId = 1;
    let blueAi = 0;
    let redAi = 0;
    this.aircraft = cleaned.map((s, idx) => {
      const team = idx % 2 === 0 ? 'blue' : 'red';
      const ctrl = s.controller === 'ai' ? 'ai' : 'human';
      const name = ctrl === 'human'
        ? `PLAYER-${idx + 1}`
        : (team === 'blue' ? `AI-BLUE-${++blueAi}` : `AI-RED-${++redAi}`);
      const ac = createAircraftState(this.nextSlotId++, name, team, s.aircraftType, ctrl);
      ac.aiSkill = VALID_AI_SKILLS.has(s.aiSkill) ? s.aiSkill : 'normal';
      ac.aiTactic = VALID_AI_TACTICS.has(s.aiTactic) ? s.aiTactic : 'auto';
      ac.passiveTarget = ctrl === 'ai' && ac.aiTactic === 'passive';
      return ac;
    });
    this.lastPreset = null;
    this.matchElapsed = 0;
    this.matchEnded = false;
    this.matchResult = null;
    this.modeManager?.reset();
    for (const ac of this.aircraft) this.resetAircraft(ac);
    this._initStartSequence();
    this.emitEvent({ type: 'matchReset' });
    return true;
  }

  setStartMode(mode) {
    this.startMode = normalizeStartMode(mode, 'air');
    this._initStartSequence();
    return this.startMode;
  }

  setRules(partial = {}) {
    if (!partial || typeof partial !== 'object') return { ...this.rules };
    if (typeof partial.allowAssist === 'boolean') this.rules.allowAssist = partial.allowAssist;
    if (typeof partial.allowLeadMarker === 'boolean') this.rules.allowLeadMarker = partial.allowLeadMarker;
    if (typeof partial.enableStickyAim === 'boolean') this.rules.enableStickyAim = partial.enableStickyAim;
    if (typeof partial.enableGloc === 'boolean') this.rules.enableGloc = partial.enableGloc;
    if (typeof partial.allowSimpleHud === 'boolean') this.rules.allowSimpleHud = partial.allowSimpleHud;
    if (typeof partial.allowRadar === 'boolean') this.rules.allowRadar = partial.allowRadar;
    if (VALID_DAMAGE_MODES.has(partial.damageMode)) {
      this.rules.damageMode = partial.damageMode;
      this.rules.enablePartDamage = partial.damageMode === 'part';
    } else if (typeof partial.enablePartDamage === 'boolean') {
      this.rules.enablePartDamage = partial.enablePartDamage;
      this.rules.damageMode = partial.enablePartDamage ? 'part' : 'smoke';
    }
    if (partial.downedMode === 'auto') {
      this.rules.downedMode = 'rtb';
    } else if (VALID_DOWNED_MODES.has(partial.downedMode)) {
      this.rules.downedMode = partial.downedMode;
    }
    if (typeof partial.enableLargeHitbox === 'boolean') this.rules.enableLargeHitbox = partial.enableLargeHitbox;
    if (typeof partial.enableBulletMagnetism === 'boolean') this.rules.enableBulletMagnetism = partial.enableBulletMagnetism;
    if (typeof partial.enableLowHp === 'boolean') this.rules.enableLowHp = partial.enableLowHp;
    if (typeof partial.enableInfiniteAmmo === 'boolean') this.rules.enableInfiniteAmmo = partial.enableInfiniteAmmo;
    if (typeof partial.enableDebugToolbar === 'boolean') this.rules.enableDebugToolbar = partial.enableDebugToolbar;
    if (Number.isFinite(partial.matchTimeSec)) {
      this.rules.matchTimeSec = Math.max(0, Math.min(3600, Math.floor(partial.matchTimeSec)));
    }
    if (Number.isFinite(partial.killLimit)) {
      this.rules.killLimit = Math.max(0, Math.min(99, Math.floor(partial.killLimit)));
    }
    if (partial.gameMode != null) {
      const nextMode = normalizeGameMode(partial.gameMode);
      if (nextMode !== this.rules.gameMode) {
        this.rules.gameMode = nextMode;
        this.modeManager?.reset();
      }
    }

    if (!this.rules.enableGloc) {
      for (const ac of this.aircraft) {
        ac.glocTimer = 0;
        ac.glocHoldTimer = 0;
      }
    }
    if (!this.rules.enablePartDamage) {
      for (const ac of this.aircraft) {
        ac.partDamage = emptyPartDamage();
        ac.engineFailed = false;
        if (ac.smokeType === 'fire') {
          ac.smokeType = ac.hp < ac.maxHp * 0.40 ? 'dark' : 'white';
        }
      }
    }
    return { ...this.rules };
  }

  setAircraftType(playerId, typeId) {
    if (!AIRCRAFT_TYPES[typeId]) return false;
    const ac = this.getAircraft(playerId);
    if (!ac) return false;
    const spec = getAircraftSpec(typeId);
    ac.aircraftType = spec.id;
    ac.maxHp = spec.maxHp;
    ac.hasAirbrake = Boolean(spec.hasAirbrake);
    ac.airbrake = false;
    ac.weapons = createWeaponsForType(spec.id);
    this.resetAircraft(ac);
    this.emitEvent({ type: 'aircraftChanged', playerId, aircraftType: spec.id });
    return true;
  }

  getTeamScores() {
    let blue = 0;
    let red = 0;
    for (const ac of this.aircraft) {
      if (ac.team === 'blue') blue += ac.kills;
      else red += ac.kills;
    }
    return { blue, red };
  }

  resetMatch() {
    this.projectiles = [];
    this.events = [];
    this.matchElapsed = 0;
    this.matchEnded = false;
    this.matchResult = null;
    for (const ac of this.aircraft) {
      ac.kills = 0;
      ac.deaths = 0;
      ac.shotsFired = 0;
      ac.shotsHit = 0;
      ac.damageDealt = 0;
      ac.ready = false;
      this.resetAircraft(ac);
    }
    this.modeManager?.reset();
    this._initStartSequence();
    this.emitEvent({ type: 'matchReset' });
  }

  buildMatchResult(endReason) {
    const teams = this.getTeamScores();
    const players = this.aircraft.map((ac) => {
      const fired = ac.shotsFired || 0;
      const hit = ac.shotsHit || 0;
      const accuracy = fired > 0 ? Math.round((hit / fired) * 1000) / 10 : 0;
      const damageDealt = Math.round(ac.damageDealt || 0);
      const score = Math.max(0, Math.round(ac.kills * 1000 - ac.deaths * 300 + damageDealt * 2 + accuracy * 10));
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
        damageDealt,
        score,
      };
    });
    players.sort((a, b) =>
      b.score - a.score ||
      b.kills - a.kills ||
      b.damageDealt - a.damageDealt ||
      a.deaths - b.deaths
    );
    let winner = 'draw';
    if (teams.blue > teams.red) winner = 'blue';
    else if (teams.red > teams.blue) winner = 'red';
    else {
      const blueScore = players.filter((p) => p.team === 'blue').reduce((s, p) => s + p.score, 0);
      const redScore = players.filter((p) => p.team === 'red').reduce((s, p) => s + p.score, 0);
      if (blueScore > redScore) winner = 'blue';
      else if (redScore > blueScore) winner = 'red';
    }
    return {
      endReason,
      winner,
      teams,
      elapsedSec: Math.round(this.matchElapsed),
      mvpId: players[0]?.id ?? null,
      players,
    };
  }

  endMatch(endReason = 'host_ended') {
    if (this.matchEnded && this.matchResult) return this.matchResult;
    const activeMode = this.rules?.gameMode || 'dogfight';
    this.matchEnded = true;
    this.matchResult = (activeMode === 'dogfight' || !this.modeManager)
      ? this.buildMatchResult(endReason)
      : this.modeManager.buildModeResult(endReason);
    this.emitEvent({ type: 'matchEnded', result: this.matchResult });
    return this.matchResult;
  }

  resetAircraft(ac, isRespawn = false) {
    const spec = getAircraftSpec(ac.aircraftType);
    const teamIdx = this._getTeamIndex(ac);
    ac.maxHp = spec.maxHp;
    ac.hp = spec.maxHp;
    ac.engineDamaged = false;
    ac.engineFailed = false;
    ac.partDamage = emptyPartDamage();
    ac.smokeLevel = 0;
    ac.smokeType = 'none';
    ac.lastHitPart = null;
    ac.downedState = 'none';
    ac.rtbMode = false;
    ac.rtbPhase = null;
    ac.rtbBaseId = null;
    ac.rtbHeadingRad = null;
    ac.rtbTimer = 0;
    ac.parachutePos = null;
    ac.parachuteVel = null;
    ac.omega = Vec3.create(0, 0, 0);
    ac.aileron = 0;
    ac.elevator = 0;
    ac.rudder = 0;
    ac.alpha = 0;
    ac.beta = 0;
    ac.stallFactor = 0;
    ac.buffet = 0;
    ac.gLoad = 1.0;
    ac.blackout = 0;
    ac.redout = 0;
    ac.glocHoldTimer = 0;
    ac.glocTimer = 0;
    ac.glocRollSign = 1;
    ac.climbRate = 0;
    ac.braking = false;
    ac.airbrake = false;
    ac.repairing = false;
    ac.firing = false;
    ac.onWater = false;
    ac.outOfBounds = false;
    ac.lastAttackerId = null;
    ac.lastHitTime = -10;
    ac.overheated = false;
    ac.engineHot = false;
    ac.overheatWear = 0;
    ac.isRocket = spec.propulsion === 'rocket';
    ac.rocketFuelMax = ac.isRocket ? (spec.rocketFuelMax || 360) : 0;
    ac.rocketFuel = ac.isRocket ? ac.rocketFuelMax : 0;
    ac.rocketFuelEmpty = false;
    ac.hasWep = spec.hasWep !== false;
    ac.wepFuel = ac.hasWep ? CFG.wepMaxSeconds : 0;
    ac.wepEmpty = false;
    ac.aiThrottleTimer = 0;
    ac.aiDesiredThrottle = 1.0;
    ac.alive = true;
    ac.respawnTimer = 0;
    for (const w of ac.weapons) w.reset();

    const modeId = this.rules?.gameMode || 'dogfight';
    const isCourseMode = modeId === 'deathmatch' || modeId === 'balloon' || modeId === 'balloon_low' || modeId === 'king_hunt' || modeId === 'boss_b29' || modeId === 'landing_challenge';
    const acIdx = Math.max(0, this.aircraft.indexOf(ac));
    const neutralAirfields = ['airfield_north', 'airfield_east', 'airfield_south', 'airfield_west'];
    const neutralSeaplanes = ['seaplane_north', 'seaplane_east', 'seaplane_south', 'seaplane_west'];

    if (modeId === 'boss_b29' && (isRespawn || !isRunwayStartMode(this.startMode))) {
      const airSpeed = spec.propulsion === 'rocket' ? 180 : (spec.isSeaplane ? 75 : CFG.spawnSpeed);
      const pose = this.modeManager?.getBossRespawnPose?.(ac) || { pos: Vec3.create(1200, 660, 1200), headingRad: Math.PI * 0.25 };
      const fx = -Math.sin(pose.headingRad);
      const fz = -Math.cos(pose.headingRad);
      ac.pos = Vec3.clone(pose.pos);
      ac.quat = Quat.fromAxisAngle({ x: 0, y: 1, z: 0 }, pose.headingRad);
      ac.vel = Vec3.create(fx * airSpeed, 0, fz * airSpeed);
      ac.airspeed = airSpeed;
      ac.throttleCmd = 0.8;
      ac.throttle = ac.throttleCmd;
      ac.engineTemp = CFG.tempCruise;
      ac.gearTarget = 0;
      ac.gearPos = 0;
      ac.flapStage = 0;
      ac.flapPos = 0;
      ac.onGround = false;
      ac.onRunway = false;
      ac.onWater = false;
      ac.inWaterZone = false;
      ac.agl = Math.max(20, ac.pos.y - getGroundHeight(ac.pos.x, ac.pos.z));
    } else if (isRunwayStartMode(this.startMode)) {
      const isGrid = this.startMode === 'runway_grid';
      const isTeamMode = getGameModeSpec(modeId).isTeamMode;
      const getGridPose = () => {
        const sameSurface = this.aircraft.filter(
          (a) => Boolean(getAircraftSpec(a.aircraftType).isSeaplane) === Boolean(spec.isSeaplane)
        );
        let rowIdx = 0;
        let colSide = -1;
        if (isTeamMode) {
          colSide = ac.team === 'blue' ? -1 : 1;
          rowIdx = Math.max(0, sameSurface.filter((a) => a.team === ac.team).indexOf(ac));
        } else {
          const sIdx = Math.max(0, sameSurface.indexOf(ac));
          colSide = sIdx % 2 === 0 ? -1 : 1;
          rowIdx = Math.floor(sIdx / 2);
        }
        return spec.isSeaplane
          ? getSeaplaneGridSpawnAt('seaplane_north', rowIdx, colSide, false, spec.waterHeight || 1.65)
          : getRunwayGridSpawnAt('airfield_north', rowIdx, colSide, false);
      };
      if (spec.isSeaplane) {
        const sp = isGrid
          ? getGridPose()
          : (isCourseMode
              ? (modeId === 'landing_challenge'
                  ? getSeaplaneSpawnAt('seaplane_north', acIdx, false, spec.waterHeight || 1.65)
                  : getSeaplaneSpawnAt(neutralSeaplanes[acIdx % 4], Math.floor(acIdx / 4), false, spec.waterHeight || 1.65))
              : getTeamSeaplaneSpawn(ac.team, teamIdx, spec.waterHeight || 1.65));
        ac.pos = Vec3.clone(sp.pos);
        const qYaw = Quat.fromAxisAngle({ x: 0, y: 1, z: 0 }, sp.headingRad);
        const qPitch = Quat.fromAxisAngle({ x: 1, y: 0, z: 0 }, 0.04);
        ac.quat = Quat.normalize(Quat.multiply(qYaw, qPitch));
        ac.vel = Vec3.create(0, 0, 0);
        ac.airspeed = 0;
        ac.throttleNotch = 0;
        ac.throttleCmd = 0;
        ac.throttle = 0;
        ac.engineTemp = CFG.tempAmbient + 12;
        ac.gearTarget = 0;
        ac.gearPos = 0;
        ac.flapStage = 1;
        ac.flapPos = 0.43;
        ac.onGround = true;
        ac.onRunway = false;
        ac.onWater = true;
        ac.inWaterZone = true;
        ac.agl = spec.waterHeight || 1.65;
      } else {
        const sp = isGrid
          ? getGridPose()
          : (isCourseMode
              ? (modeId === 'landing_challenge'
                  ? getRunwaySpawnAt('airfield_north', acIdx, false)
                  : getRunwaySpawnAt(neutralAirfields[acIdx % 4], Math.floor(acIdx / 4), false))
              : getTeamRunwaySpawn(ac.team, teamIdx));
        ac.pos = Vec3.clone(sp.pos);
        const qYaw = Quat.fromAxisAngle({ x: 0, y: 1, z: 0 }, sp.headingRad);
        const spawnPitch = spec.gearLayout === 'tricycle' ? 0 : 0.14;
        const qPitch = Quat.fromAxisAngle({ x: 1, y: 0, z: 0 }, spawnPitch);
        ac.quat = Quat.normalize(Quat.multiply(qYaw, qPitch));
        ac.vel = Vec3.create(0, 0, 0);
        ac.airspeed = 0;
        ac.throttleNotch = 0;
        ac.throttleCmd = 0;
        ac.throttle = 0;
        ac.engineTemp = CFG.tempAmbient + 12;
        ac.gearTarget = 1;
        ac.gearPos = 1;
        ac.flapStage = 1;
        ac.flapPos = 0.43;
        ac.onGround = true;
        ac.onRunway = true;
        ac.onWater = false;
        ac.inWaterZone = false;
        ac.agl = 1.95;
      }
    } else if (isCourseMode) {
      const airSpeed = spec.propulsion === 'rocket' ? 180 : (spec.isSeaplane ? 75 : CFG.spawnSpeed);
      if (modeId === 'landing_challenge') {
        const headingRad = -Math.PI * 0.72; // facing SE toward East Airbase
        const fx = -Math.sin(headingRad);
        const fz = -Math.cos(headingRad);
        ac.pos = Vec3.create(800 + (acIdx - 0.5) * 60, 380 + (acIdx % 2) * 20, -1400 - acIdx * 55);
        ac.quat = Quat.fromAxisAngle({ x: 0, y: 1, z: 0 }, headingRad);
        ac.vel = Vec3.create(fx * airSpeed, 0, fz * airSpeed);
        ac.agl = 380;
      } else if (modeId === 'king_hunt' || modeId === 'deathmatch') {
        const totalAc = Math.max(1, this.aircraft.length);
        const ang = (acIdx / totalAc) * Math.PI * 2;
        const r = 1600;
        const sx = Math.cos(ang) * r;
        const sz = Math.sin(ang) * r;
        const headingRad = Math.atan2(sx, sz); // faces inward toward (0,0) since forward is (-sin(h), -cos(h))
        const fx = -Math.sin(headingRad);
        const fz = -Math.cos(headingRad);
        const alt = 480 + (acIdx % 2) * 40;
        ac.pos = Vec3.create(sx, alt, sz);
        ac.quat = Quat.fromAxisAngle({ x: 0, y: 1, z: 0 }, headingRad);
        ac.vel = Vec3.create(fx * airSpeed, 0, fz * airSpeed);
        ac.agl = alt;
      } else {
        const headingRad = -Math.PI / 2; // facing East (+X) straight toward central archipelago
        ac.pos = Vec3.create(-120 - acIdx * 55, modeId === 'balloon_low' ? 120 : 320, -2450 + (acIdx - 0.5) * 70);
        ac.quat = Quat.fromAxisAngle({ x: 0, y: 1, z: 0 }, headingRad);
        ac.vel = Vec3.create(airSpeed, 0, 0);
        ac.agl = modeId === 'balloon_low' ? 120 : 320;
      }
      ac.airspeed = airSpeed;
      ac.throttleCmd = 0.75;
      ac.throttle = ac.throttleCmd;
      ac.engineTemp = CFG.tempCruise;
      ac.gearTarget = 0;
      ac.gearPos = 0;
      ac.flapStage = 0;
      ac.flapPos = 0;
      ac.onGround = false;
      ac.onRunway = false;
      ac.onWater = false;
      ac.inWaterZone = false;
    } else {
      const airSpeed = spec.propulsion === 'rocket' ? 180 : (spec.isSeaplane ? 75 : CFG.spawnSpeed);
      const half = CFG.spawnDistance * 0.5;
      // Preserve classic 1v1 offset when only 1 plane per team; spread into V-formation for squads
      const teamMembers = this.aircraft.filter((a) => a.team === ac.team).length;
      const lateral = teamMembers === 1
        ? (ac.team === 'blue' ? -120 : 120)
        : (teamIdx - (teamMembers - 1) * 0.5) * 95;
      const stagger = teamIdx * 48;
      const altOff = (teamIdx % 2) * 32;

      if (ac.team === 'blue') {
        ac.pos = Vec3.create(lateral, CFG.spawnAltitude + altOff, half + stagger);
        ac.quat = Quat.identity(); // facing -Z (North)
        ac.vel = Vec3.create(0, 0, -airSpeed);
      } else {
        ac.pos = Vec3.create(lateral, CFG.spawnAltitude + altOff, -half - stagger);
        ac.quat = Quat.fromAxisAngle({ x: 0, y: 1, z: 0 }, Math.PI); // facing +Z (South)
        ac.vel = Vec3.create(0, 0, airSpeed);
      }
      ac.airspeed = airSpeed;
      ac.throttleCmd = 0.75;
      ac.throttle = ac.throttleCmd;
      ac.engineTemp = CFG.tempCruise;
      ac.gearTarget = 0;
      ac.gearPos = 0;
      ac.flapStage = 0;
      ac.flapPos = 0;
      ac.onGround = false;
      ac.onRunway = false;
      ac.onWater = false;
      ac.inWaterZone = false;
      ac.agl = CFG.spawnAltitude + altOff;
    }
  }

  isFfaCombatMode() {
    const spec = getGameModeSpec(this.rules?.gameMode);
    return !spec.isTeamMode && Boolean(spec.pvpDamage);
  }

  getAircraft(playerId) {
    return this.aircraft.find((a) => a.id === playerId) || null;
  }

  spawnProjectile(proj) {
    this.projectiles.push({ id: this.nextProjectileId++, ...proj });
  }

  emitEvent(evt) {
    this.events.push({ ...evt, t: this.simTime });
  }

  _resolveDownedBranch() {
    return this.rules.downedMode === 'rtb' ? 'rtb' : 'parachute';
  }

  _creditKill(target, attackerId) {
    target.deaths++;
    const creditId =
      attackerId ||
      (this.simTime - target.lastHitTime < 10 ? target.lastAttackerId : null);
    if (creditId && creditId !== target.id) {
      const attacker = this.getAircraft(creditId);
      if (attacker && (this.isFfaCombatMode() || attacker.team !== target.team)) attacker.kills++;
    }
    return creditId;
  }

  _computeStickyAim(ac, _input) {
    if (ac.controller !== 'human' || ac.onGround || ac.rtbMode) return null;
    if (!this.rules.enableStickyAim) return null;
    const spec = getAircraftSpec(ac.aircraftType);
    const muzzleSpd = spec.gun?.muzzleSpeed || GUN_CONFIG.muzzleSpeed;
    const maxCone = 0.14; // ~8 deg
    let best = null;
    let bestAng = maxCone;
    for (let i = 0; i < this.aircraft.length; i++) {
      const other = this.aircraft[i];
      if (!other.alive || other.rtbMode || other.id === ac.id) continue;
      if (!this.isFfaCombatMode() && ac.team && other.team === ac.team) continue;
      const dx = other.pos.x - ac.pos.x;
      const dy = other.pos.y - ac.pos.y;
      const dz = other.pos.z - ac.pos.z;
      const dist = Math.hypot(dx, dy, dz);
      if (dist < 40 || dist > 600) continue;
      const tHit = clamp(dist / muzzleSpd, 0, 1.8);
      const leadWorld = {
        x: other.pos.x + (other.vel.x - ac.vel.x * 0.25) * tHit,
        y: other.pos.y + (other.vel.y - ac.vel.y * 0.25) * tHit + 0.5 * GRAVITY * tHit * tHit,
        z: other.pos.z + (other.vel.z - ac.vel.z * 0.25) * tHit,
      };
      const leadDirW = Vec3.normalize(Vec3.sub(leadWorld, ac.pos));
      const leadLocal = Quat.inverseRotateVec(leadDirW, ac.quat);
      if (leadLocal.z >= 0) continue;
      const ang = Math.acos(clamp(-leadLocal.z, -1, 1));
      if (ang < bestAng) {
        bestAng = ang;
        const distFactor = dist <= 400 ? 1 : (600 - dist) / 200;
        best = {
          strength: clamp(1 - ang / maxCone, 0, 1) * distFactor,
          leadLocal,
        };
      }
    }
    if (this.rules?.gameMode === 'boss_b29' && Array.isArray(this.modeManager?.bosses)) {
      for (const b of this.modeManager.bosses) {
        if (!b.alive) continue;
        const dx = b.pos.x - ac.pos.x;
        const dy = b.pos.y - ac.pos.y;
        const dz = b.pos.z - ac.pos.z;
        const dist = Math.hypot(dx, dy, dz);
        if (dist >= 40 && dist <= 720) {
          const tHit = clamp(dist / muzzleSpd, 0, 1.8);
          const leadWorld = {
            x: b.pos.x + (b.vel.x - ac.vel.x * 0.25) * tHit,
            y: b.pos.y + (b.vel.y - ac.vel.y * 0.25) * tHit + 0.5 * GRAVITY * tHit * tHit,
            z: b.pos.z + (b.vel.z - ac.vel.z * 0.25) * tHit,
          };
          const leadDirW = Vec3.normalize(Vec3.sub(leadWorld, ac.pos));
          const leadLocal = Quat.inverseRotateVec(leadDirW, ac.quat);
          if (leadLocal.z < 0) {
            const ang = Math.acos(clamp(-leadLocal.z, -1, 1));
            if (ang < bestAng) {
              bestAng = ang;
              const distFactor = dist <= 550 ? 1 : (720 - dist) / 170;
              best = {
                strength: clamp(1 - ang / maxCone, 0, 1) * distFactor,
                leadLocal,
              };
            }
          }
        }
      }
    }
    return best;
  }

  applyDamage(target, attackerId, damage, part, hitPoint) {
    if (!target.alive || target.rtbMode || this.isCombatSafeActive()) return;
    const prevHp = target.hp;
    target.hp = Math.max(0, target.hp - damage);
    target.lastAttackerId = attackerId;
    target.lastHitTime = this.simTime;
    target.lastHitPart = part;

    if (attackerId && attackerId !== target.id) {
      const attacker = this.getAircraft(attackerId);
      if (attacker && (this.isFfaCombatMode() || attacker.team !== target.team)) {
        attacker.shotsHit = (attacker.shotsHit || 0) + 1;
        attacker.damageDealt = (attacker.damageDealt || 0) + Math.min(prevHp, damage);
      }
    }

    const ratio = damage / Math.max(1, target.maxHp);
    if (!target.partDamage) target.partDamage = emptyPartDamage();

    if (this.rules.damageMode !== 'part') {
      // Smoke-only or uniform degradation mode: progressive smoke without part breakage
      target.smokeLevel = Math.max(
        target.smokeLevel || 0,
        Math.min(1, Math.max(0.28, (1 - target.hp / target.maxHp) * 1.15))
      );
      target.smokeType = target.hp < target.maxHp * 0.40 ? 'dark' : 'white';
    } else {
      const pd = target.partDamage;
      if (part === 'engine') {
        pd.engine = Math.min(1, pd.engine + ratio * 2.2);
        if (pd.engine >= 0.38) target.engineDamaged = true;
        if (pd.engine >= 0.85) target.engineFailed = true;
      } else if (part === 'tail') {
        pd.tail = Math.min(1, pd.tail + ratio * 2.4);
      } else if (part === 'wing_left') {
        pd.wingLeft = Math.min(1, pd.wingLeft + ratio * 2.3);
      } else if (part === 'wing_right') {
        pd.wingRight = Math.min(1, pd.wingRight + ratio * 2.3);
      } else if (part === 'fuselage') {
        pd.fuselage = Math.min(1, pd.fuselage + ratio * 1.8);
      }

      if (target.engineFailed) {
        target.smokeType = 'fire';
        target.smokeLevel = 1.0;
      } else if (target.engineDamaged || target.hp < target.maxHp * 0.45) {
        target.smokeType = 'dark';
        target.smokeLevel = Math.max(target.smokeLevel || 0, pd.engine, 1 - target.hp / target.maxHp);
      } else if (Math.max(pd.tail, pd.wingLeft, pd.wingRight, pd.fuselage) >= 0.25) {
        if (target.smokeType !== 'dark' && target.smokeType !== 'fire') {
          target.smokeType = 'white';
        }
        target.smokeLevel = Math.max(target.smokeLevel || 0, 0.35);
      }
    }

    this.emitEvent({
      type: 'hit',
      targetId: target.id,
      attackerId,
      part,
      damage,
      pos: hitPoint,
      hp: target.hp,
    });

    if (target.hp <= 0) {
      const branch = this._resolveDownedBranch(target, damage, part);
      if (branch === 'rtb') {
        this.startRtb(target, attackerId);
      } else {
        this.destroyAircraft(target, attackerId, 'shot_down');
      }
    }
  }

  startRtb(target, attackerId) {
    if (!target.alive || target.rtbMode) return;
    const creditId = this._creditKill(target, attackerId);
    target.hp = 0;
    target.rtbMode = true;
    target.downedState = 'rtb';
    target.rtbPhase = 'approach';
    target.rtbTimer = 0;
    target.smokeLevel = Math.max(target.smokeLevel || 0, 0.85);
    target.smokeType = 'dark';
    target.firing = false;
    target.parachutePos = null;
    target.parachuteVel = null;
    this.modeManager?.onAircraftDowned?.(target, creditId);

    this.emitEvent({
      type: 'kill',
      targetId: target.id,
      attackerId: creditId,
      reason: 'shot_down',
      mode: 'rtb',
      pos: Vec3.clone(target.pos),
    });
  }

  destroyAircraft(target, attackerId, reason) {
    if (!target.alive) return;
    target.alive = false;
    target.hp = 0;
    target.onGround = false;
    target.rtbMode = false;
    target.rtbPhase = null;
    target.downedState = 'parachute';
    target.respawnTimer = this.rules?.gameMode === 'boss_b29' ? 5.0 : CFG.respawnDelay;
    const gY = getGroundHeight(target.pos.x, target.pos.z);
    target.parachutePos = {
      x: target.pos.x,
      y: Math.max(target.pos.y + 3, gY + 4),
      z: target.pos.z,
    };
    target.parachuteVel = {
      x: target.vel.x * 0.10,
      y: -5.5,
      z: target.vel.z * 0.10,
    };
    const creditId = this._creditKill(target, attackerId);
    this.modeManager?.onAircraftDowned?.(target, creditId);

    this.emitEvent({
      type: 'kill',
      targetId: target.id,
      attackerId: creditId,
      reason,
      mode: 'parachute',
      pos: Vec3.clone(target.pos),
    });
  }

  step(dt, inputsByPlayer) {
    this.tick++;
    this.simTime += dt;
    if (this.matchEnded) return;
    const holdActive = this.startHoldTimer > 0;
    if (this.startHoldTimer > 0) {
      this.startHoldTimer = Math.max(0, this.startHoldTimer - dt);
      if (this.startHoldTimer === 0) {
        this.emitEvent({ type: 'takeoffGo' });
      }
    } else if (this.combatSafeTimer > 0) {
      this.combatSafeTimer = Math.max(0, this.combatSafeTimer - dt);
      if (this.combatSafeTimer === 0) {
        this.goFightBannerTimer = GO_FIGHT_BANNER_SEC;
        this.emitEvent({ type: 'goFight' });
      }
    }
    if (this.goFightBannerTimer > 0) {
      this.goFightBannerTimer = Math.max(0, this.goFightBannerTimer - dt);
    }
    if (!holdActive) this.matchElapsed += dt;

    for (const ac of this.aircraft) {
      const input = inputsByPlayer[ac.id] || {};
      ac.firing = false;
      ac.repairing = false;

      if (!ac.alive) {
        if (ac.downedState === 'parachute' && ac.parachutePos && ac.parachuteVel) {
          const damp = Math.exp(-1.5 * dt);
          ac.parachuteVel.x *= damp;
          ac.parachuteVel.z *= damp;
          ac.parachutePos.x += ac.parachuteVel.x * dt;
          ac.parachutePos.z += ac.parachuteVel.z * dt;
          ac.parachutePos.y += ac.parachuteVel.y * dt;
          const paraFloor = getGroundHeight(ac.parachutePos.x, ac.parachutePos.z) + 1.5;
          if (ac.parachutePos.y < paraFloor) {
            ac.parachutePos.y = paraFloor;
            ac.parachuteVel.y = 0;
          }

          const wreckFloor = getGroundHeight(ac.pos.x, ac.pos.z) + 1.5;
          if (ac.pos.y > wreckFloor) {
            const wDamp = Math.exp(-0.35 * dt);
            ac.vel.x *= wDamp;
            ac.vel.z *= wDamp;
            ac.vel.y = (ac.vel.y - GRAVITY * dt) * wDamp;
            ac.pos.x += ac.vel.x * dt;
            ac.pos.y += ac.vel.y * dt;
            ac.pos.z += ac.vel.z * dt;
            const nextFloor = getGroundHeight(ac.pos.x, ac.pos.z) + 1.5;
            if (ac.pos.y <= nextFloor) {
              ac.pos.y = nextFloor;
              ac.vel = Vec3.create(0, 0, 0);
            }
          }
        }
        ac.respawnTimer -= dt;
        if (ac.respawnTimer <= 0 || input.respawn) {
          this.resetAircraft(ac, true);
          this.emitEvent({ type: 'respawn', playerId: ac.id });
        }
        continue;
      }

      if (input.respawn) {
        this.resetAircraft(ac);
        this.emitEvent({ type: 'respawn', playerId: ac.id });
        continue;
      }

      if (ac.rtbMode) {
        stepRtbAutopilot(ac, this, dt);
        continue;
      }

      ac.prevClimbRate = ac.climbRate;
      ac.prevModePos = { x: ac.pos.x, y: ac.pos.y, z: ac.pos.z };
      const pinStartHold = holdActive && ac.onGround;
      const holdPos = pinStartHold ? Vec3.clone(ac.pos) : null;
      const holdQuat = pinStartHold ? { ...ac.quat } : null;
      const stepInput = pinStartHold ? { ...input, brake: true } : input;
      const stickyAim = this._computeStickyAim(ac, stepInput);
      const { crashed, outOfBounds } = stepAircraft(ac, stepInput, dt, {
        enableGloc: this.rules.enableGloc,
        damageMode: this.rules.damageMode,
        enablePartDamage: this.rules.enablePartDamage,
        stickyAim,
      });
      if (pinStartHold && holdPos && holdQuat) {
        ac.pos.x = holdPos.x;
        ac.pos.z = holdPos.z;
        ac.quat = holdQuat;
        ac.vel.x = 0;
        ac.vel.z = 0;
        ac.airspeed = 0;
      }
      ac.outOfBounds = outOfBounds;

      if (crashed) {
        this.destroyAircraft(ac, null, 'crash');
        continue;
      }

      const inServiceZone = (ac.onGround && ac.onRunway) || (ac.onGround && ac.onWater && ac.inWaterZone);
      if (inServiceZone && ac.airspeed < 4) {
        const pd = ac.partDamage || emptyPartDamage();
        const hasPartDmg = pd.engine > 0 || pd.tail > 0 || pd.wingLeft > 0 || pd.wingRight > 0 || pd.fuselage > 0;
        const needsWep = ac.hasWep && !ac.isRocket && ac.wepFuel < CFG.wepMaxSeconds;
        const needsRocketFuel = ac.isRocket && ac.rocketFuel < ac.rocketFuelMax;
        const needsRepair = ac.hp < ac.maxHp || ac.engineDamaged || ac.engineFailed || hasPartDmg || needsWep || needsRocketFuel || ac.overheatWear > 0 || (ac.smokeLevel || 0) > 0;
        const needsAmmo = ac.weapons.some((w) => w.ammo < w.maxAmmo);
        if (needsRepair || needsAmmo) {
          ac.repairing = true;
          ac.hp = Math.min(ac.maxHp, ac.hp + 25 * dt);
          const pdRate = 0.55 * dt;
          pd.engine = Math.max(0, pd.engine - pdRate);
          pd.tail = Math.max(0, pd.tail - pdRate);
          pd.wingLeft = Math.max(0, pd.wingLeft - pdRate);
          pd.wingRight = Math.max(0, pd.wingRight - pdRate);
          pd.fuselage = Math.max(0, pd.fuselage - pdRate);
          ac.smokeLevel = Math.max(0, (ac.smokeLevel || 0) - 0.5 * dt);
          if (ac.isRocket) {
            ac.rocketFuel = Math.min(ac.rocketFuelMax, ac.rocketFuel + 60 * dt);
            ac.rocketFuelEmpty = false;
          } else if (ac.hasWep) {
            ac.wepFuel = Math.min(CFG.wepMaxSeconds, ac.wepFuel + 45 * dt);
          }
          ac.wepEmpty = false;
          ac.overheatWear = 0;
          if (ac.hp >= ac.maxHp * 0.9) {
            ac.engineDamaged = false;
            ac.engineFailed = false;
          }
          if (ac.smokeLevel <= 0.01) {
            ac.smokeLevel = 0;
            ac.smokeType = 'none';
          }
          for (const w of ac.weapons) {
            if (w.ammo < w.maxAmmo) {
              w.ammo = Math.min(w.maxAmmo, w.ammo + Math.max(1, Math.round(90 * dt)));
            }
          }
        }
      }

      const modeSpec = getGameModeSpec(this.rules?.gameMode);
      for (const weapon of ac.weapons) {
        weapon.update(dt, ac, this);
      }
      const pilotConscious = !((ac.glocTimer || 0) > 0);
      if (modeSpec.allowWeapons && pilotConscious && (input.firePrimary || input.fireGun) && ac.weapons[0]) {
        ac.weapons[0].tryFire(ac, this);
      }
      if (modeSpec.allowWeapons && pilotConscious && input.fireSecondary && ac.weapons[1]) {
        ac.weapons[1].tryFire(ac, this);
      }
    }

    stepProjectiles(this, dt);
    this.modeManager?.step(dt);

    if (!this.matchEnded) {
      const activeMode = this.rules?.gameMode || 'dogfight';
      if (activeMode === 'dogfight') {
        const scores = this.getTeamScores();
        const killLimit = this.rules.killLimit || 0;
        const matchTimeSec = this.rules.matchTimeSec || 0;
        let endReason = null;
        if (killLimit > 0 && (scores.blue >= killLimit || scores.red >= killLimit)) {
          endReason = 'kill_limit';
        } else if (matchTimeSec > 0 && this.matchElapsed >= matchTimeSec) {
          endReason = 'time';
        }
        if (endReason) {
          this.matchEnded = true;
          this.matchResult = this.buildMatchResult(endReason);
          this.emitEvent({ type: 'matchEnded', result: this.matchResult });
        }
      } else {
        const modeEnd = this.modeManager?.checkMatchEnd();
        if (modeEnd) {
          this.matchEnded = true;
          this.matchResult = this.modeManager.buildModeResult(modeEnd.endReason);
          this.emitEvent({ type: 'matchEnded', result: this.matchResult });
        }
      }
    }
  }

  consumeSnapshot(diagnostics = null) {
    const events = this.events;
    this.events = [];

    const effectiveLimit = this.modeManager?.getEffectiveTimeLimit?.() ?? (this.rules.matchTimeSec || 0);
    return {
      type: 'state',
      tick: this.tick,
      t: Number(this.simTime.toFixed(3)),
      startMode: this.startMode,
      startSeq: {
        holdSec: Number((this.startHoldTimer || 0).toFixed(2)),
        safeSec: Number((this.combatSafeTimer || 0).toFixed(2)),
        goFightSec: Number((this.goFightBannerTimer || 0).toFixed(2)),
      },
      rules: { ...this.rules },
      teams: this.getTeamScores(),
      mode: this.modeManager ? this.modeManager.getSnapshot() : null,
      match: {
        elapsedSec: Math.floor(this.matchElapsed),
        remainingSec: effectiveLimit > 0
          ? Math.max(0, Math.ceil(effectiveLimit - this.matchElapsed))
          : null,
        killLimit: (this.rules?.gameMode || 'dogfight') === 'dogfight' ? (this.rules.killLimit || 0) : 0,
        ended: this.matchEnded,
        result: this.matchResult,
      },
      aircraft: this.aircraft.map((ac) => {
        const euler = Quat.toEulerYawPitchRoll(ac.quat);
        return {
          id: ac.id,
          name: ac.name,
          team: ac.team,
          colorScheme: ac.colorScheme,
          controller: ac.controller,
          passiveTarget: Boolean(ac.passiveTarget),
          aiSkill: ac.aiSkill || 'normal',
          aiTactic: ac.aiTactic || 'auto',
          ready: Boolean(ac.ready),
          isMobile: Boolean(ac.isMobile),
          lobbyClientId: ac.lobbyClientId ?? null,
          aircraftType: ac.aircraftType,
          alive: ac.alive,
          respawnTimer: Number(Math.max(0, ac.respawnTimer).toFixed(2)),
          hp: Number(ac.hp.toFixed(1)),
          maxHp: ac.maxHp,
          engineDamaged: ac.engineDamaged,
          engineFailed: Boolean(ac.engineFailed),
          partDamage: {
            engine: r2(ac.partDamage?.engine || 0),
            tail: r2(ac.partDamage?.tail || 0),
            wingLeft: r2(ac.partDamage?.wingLeft || 0),
            wingRight: r2(ac.partDamage?.wingRight || 0),
            fuselage: r2(ac.partDamage?.fuselage || 0),
          },
          smokeLevel: r2(ac.smokeLevel || 0),
          smokeType: ac.smokeType || 'none',
          downedState: ac.downedState || 'none',
          rtbMode: Boolean(ac.rtbMode),
          rtbPhase: ac.rtbPhase || null,
          parachutePos: ac.parachutePos
            ? [r2(ac.parachutePos.x), r2(ac.parachutePos.y), r2(ac.parachutePos.z)]
            : null,
          pos: [r2(ac.pos.x), r2(ac.pos.y), r2(ac.pos.z)],
          vel: [r2(ac.vel.x), r2(ac.vel.y), r2(ac.vel.z)],
          quat: [r4(ac.quat.x), r4(ac.quat.y), r4(ac.quat.z), r4(ac.quat.w)],
          headingDeg: Math.round((((euler.yaw * 180) / Math.PI) % 360 + 360) % 360),
          pitchDeg: r1((euler.pitch * 180) / Math.PI),
          rollDeg: r1((euler.roll * 180) / Math.PI),
          throttle: r3(ac.throttle),
          throttleCmd: r3(ac.throttleCmd ?? ac.throttle),
          isRocket: Boolean(ac.isRocket),
          rocketFuel: Math.ceil(ac.rocketFuel ?? 0),
          rocketFuelMax: ac.rocketFuelMax ?? 0,
          rocketFuelEmpty: Boolean(ac.rocketFuelEmpty),
          hasWep: ac.hasWep !== false,
          wepFuel: Math.ceil(ac.wepFuel ?? 0),
          wepEmpty: Boolean(ac.wepEmpty),
          engineHot: Boolean(ac.engineHot),
          engineTemp: r1(ac.engineTemp),
          overheated: ac.overheated,
          aileron: r3(ac.aileron),
          elevator: r3(ac.elevator),
          rudder: r3(ac.rudder),
          gearTarget: ac.gearTarget,
          gearPos: r3(ac.gearPos),
          flapStage: ac.flapStage,
          flapPos: r3(ac.flapPos),
          braking: ac.braking,
          hasAirbrake: Boolean(ac.hasAirbrake),
          airbrake: Boolean(ac.airbrake),
          onGround: ac.onGround,
          onRunway: ac.onRunway,
          onWater: Boolean(ac.onWater),
          inWaterZone: Boolean(ac.inWaterZone),
          isSeaplane: Boolean(getAircraftSpec(ac.aircraftType).isSeaplane),
          repairing: ac.repairing,
          airspeed: r1(ac.airspeed),
          alphaDeg: r1((ac.alpha * 180) / Math.PI),
          betaDeg: r1((ac.beta * 180) / Math.PI),
          stallFactor: r3(ac.stallFactor),
          buffet: r3(ac.buffet),
          gLoad: r2(ac.gLoad),
          blackout: r3(ac.blackout),
          redout: r3(ac.redout),
          glocTimer: r2(ac.glocTimer || 0),
          climbRate: r1(ac.climbRate),
          agl: r1(ac.agl),
          rpm: Math.round(ac.rpm),
          propAngle: r3(ac.propAngle),
          firing: ac.firing,
          outOfBounds: ac.outOfBounds,
          kills: ac.kills,
          deaths: ac.deaths,
          shotsFired: ac.shotsFired || 0,
          shotsHit: ac.shotsHit || 0,
          damageDealt: Math.round(ac.damageDealt || 0),
          weapons: ac.weapons.map((w) => w.getHudState()),
        };
      }),
      projectiles: this.projectiles.map((p) => ({
        id: p.id,
        k: p.kind === 'bullet' ? 0 : 1,
        o: p.ownerId,
        p: [r1(p.pos.x), r1(p.pos.y), r1(p.pos.z)],
        v: [r1(p.vel.x), r1(p.vel.y), r1(p.vel.z)],
        tr: p.tracer ? 1 : 0,
      })),
      events,
      diag: diagnostics,
    };
  }
}

function r1(n) {
  return Math.round(n * 10) / 10;
}
function r2(n) {
  return Math.round(n * 100) / 100;
}
function r3(n) {
  return Math.round(n * 1000) / 1000;
}
function r4(n) {
  return Math.round(n * 10000) / 10000;
}

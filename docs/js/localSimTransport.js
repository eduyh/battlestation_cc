// In-browser 60Hz flight sim transport for GitHub Pages / standalone offline solo practice.
// Mimics the WebSocket interface used by public/js/main.js so renderer/HUD/audio/touch are 100% shared.
import { computeAiInput } from '../server/sim/AiPilot.js';
import { SIM_DT } from '../server/sim/constants.js';
import { WorldState } from '../server/sim/WorldState.js';

function emptyInput() {
  return {
    source: 'none',
    deviceName: 'Offline',
    roll: 0,
    pitch: 0,
    yaw: 0,
    lookX: 0,
    lookY: 0,
    firePrimary: false,
    fireGun: false,
    fireSecondary: false,
    zoom: false,
    throttleStepUp: false,
    throttleStepDown: false,
    throttleHoldUp: false,
    throttleHoldDown: false,
    deployCountermeasure: false,
    toggleView: false,
    toggleMenu: false,
    menuLeft: false,
    menuRight: false,
    menuConfirm: false,
    menuCancel: false,
    respawn: false,
    toggleGear: false,
    cycleTarget: false,
    cycleWeapon: false,
    brake: false,
    assistEnabled: true,
  };
}

function clamp1(v) {
  const n = Number(v);
  if (!Number.isFinite(n)) return 0;
  return n < -1 ? -1 : n > 1 ? 1 : n;
}

export class LocalSimTransport {
  constructor({
    startMode = 'runway',
    preset = 'solo',
    aircraftType = 'mustang',
    customSlots = null,
    rules = null,
    playerSlotId = 1,
  } = {}) {
    this.readyState = 1; // OPEN
    this.listeners = new Map();
    this.playerSlotId = playerSlotId;
    this.latestInputs = new Map();
    this.pendingEdges = new Map();
    this.lastInputTime = new Map();
    this.closed = false;

    const inferredDamageMode =
      rules?.damageMode === 'part' || rules?.damageMode === 'uniform' || rules?.damageMode === 'smoke'
        ? rules.damageMode
        : (rules?.enablePartDamage === false ? 'smoke' : 'part');
    const defaultRules = {
      allowAssist: true,
      allowLeadMarker: true,
      enableStickyAim: false,
      enableGloc: false,
      allowSimpleHud: true,
      allowRadar: true,
      enablePartDamage: inferredDamageMode === 'part',
      downedMode: 'parachute',
      enableLargeHitbox: true,
      enableBulletMagnetism: true,
      enableLowHp: true,
      enableInfiniteAmmo: false,
      enableDebugToolbar: false,
      matchTimeSec: 0,
      killLimit: 0,
      gameMode: 'dogfight',
      ...(rules || {}),
      damageMode: inferredDamageMode,
    };

    this.world = new WorldState({ startMode, rules: defaultRules });
    const minSlots = defaultRules.gameMode === 'landing_challenge' ? 1 : 2;
    if (Array.isArray(customSlots) && customSlots.length >= minSlots) {
      this.world.applyCustomSlots(customSlots);
    } else {
      this.world.applyPreset(preset, { defaultAircraft: aircraftType });
    }

    this.lastTickMs = Date.now();
    this.accum = 0;
    this.loopTimer = setInterval(() => this._stepLoop(), 16);
    this.loopTimer.unref?.();

    // Emit 'open' asynchronously so callers can register listeners cleanly first
    queueMicrotask(() => {
      if (!this.closed) this._emit('open', {});
    });
  }

  addEventListener(type, fn) {
    if (!this.listeners.has(type)) this.listeners.set(type, new Set());
    this.listeners.get(type).add(fn);
  }

  removeEventListener(type, fn) {
    this.listeners.get(type)?.delete(fn);
  }

  _emit(type, eventObj) {
    const set = this.listeners.get(type);
    if (!set) return;
    for (const fn of set) {
      try {
        fn(eventObj);
      } catch (err) {
        console.error('[LocalSimTransport listener error]', err);
      }
    }
  }

  _sendMsg(obj) {
    if (this.closed) return;
    this._emit('message', { data: JSON.stringify(obj) });
  }

  _getAiMap() {
    const map = {};
    for (const ac of this.world.aircraft) {
      map[ac.id] = ac.controller === 'ai';
    }
    return map;
  }

  send(rawJson) {
    if (this.closed) return;
    let msg;
    try {
      msg = JSON.parse(rawJson);
    } catch {
      return;
    }
    if (!msg || typeof msg !== 'object') return;

    switch (msg.type) {
      case 'ping': {
        this._sendMsg({ type: 'pong', t: msg.t });
        break;
      }
      case 'hello': {
        const slotId = Number.isInteger(msg.slotId) ? msg.slotId : this.playerSlotId;
        const slotIds = Array.isArray(msg.slotIds) ? msg.slotIds : [];
        const spectatorPanes = Number.isInteger(msg.spectatorPanes) ? msg.spectatorPanes : 0;
        this._sendMsg({
          type: 'welcome',
          role: msg.role || 'player',
          playerId: slotId,
          slotId,
          slotIds,
          spectatorPanes,
          serverName: 'Local Practice (Browser)',
          startMode: this.world.startMode,
          rules: { ...this.world.rules },
          ai: this._getAiMap(),
          offline: true,
        });
        break;
      }
      case 'input': {
        const sid = Number.isInteger(msg.playerId) ? msg.playerId : this.playerSlotId;
        const cleaned = {
          ...emptyInput(),
          source: msg.source || 'keyboard',
          deviceName: msg.deviceName || 'Local Input',
          roll: clamp1(msg.roll),
          pitch: clamp1(msg.pitch),
          yaw: clamp1(msg.yaw),
          lookX: clamp1(msg.lookX),
          lookY: clamp1(msg.lookY),
          firePrimary: Boolean(msg.firePrimary),
          fireGun: Boolean(msg.fireGun),
          fireSecondary: Boolean(msg.fireSecondary),
          zoom: Boolean(msg.zoom),
          throttleHoldUp: Boolean(msg.throttleHoldUp),
          throttleHoldDown: Boolean(msg.throttleHoldDown),
          brake: Boolean(msg.brake),
          assistEnabled: msg.assistEnabled !== false,
        };
        if (Number.isFinite(msg.throttleTarget)) {
          cleaned.throttleTarget = Math.max(0, Math.min(1.45, Number(msg.throttleTarget)));
        }
        this.latestInputs.set(sid, cleaned);
        this.lastInputTime.set(sid, Date.now());

        const prevEdge = this.pendingEdges.get(sid) || {};
        this.pendingEdges.set(sid, {
          toggleView: Boolean(prevEdge.toggleView || msg.toggleView),
          toggleMenu: Boolean(prevEdge.toggleMenu || msg.toggleMenu),
          menuLeft: Boolean(prevEdge.menuLeft || msg.menuLeft),
          menuRight: Boolean(prevEdge.menuRight || msg.menuRight),
          menuConfirm: Boolean(prevEdge.menuConfirm || msg.menuConfirm),
          menuCancel: Boolean(prevEdge.menuCancel || msg.menuCancel),
          respawn: Boolean(prevEdge.respawn || msg.respawn),
          toggleGear: Boolean(prevEdge.toggleGear || msg.toggleGear),
          cycleTarget: Boolean(prevEdge.cycleTarget || msg.cycleTarget),
          cycleWeapon: Boolean(prevEdge.cycleWeapon || msg.cycleWeapon),
          deployCountermeasure: Boolean(prevEdge.deployCountermeasure || msg.deployCountermeasure),
          throttleStepUp: Boolean(prevEdge.throttleStepUp || msg.throttleStepUp),
          throttleStepDown: Boolean(prevEdge.throttleStepDown || msg.throttleStepDown),
        });
        break;
      }
      case 'setDemo': {
        const en = Boolean(msg.enabled);
        for (const ac of this.world.aircraft) ac.controller = en ? 'ai' : 'human';
        this._sendMsg({ type: 'aiState', ai: this._getAiMap() });
        break;
      }
      case 'setStartMode': {
        const mode = this.world.setStartMode(msg.mode);
        this.world.resetMatch();
        this._sendMsg({ type: 'startMode', startMode: mode });
        break;
      }
      case 'setRules':
      case 'updateConfig': {
        const r = msg.rules || msg.config || msg;
        this.world.setRules(r);
        if (r.startMode === 'air' || r.startMode === 'runway' || r.startMode === 'runway_grid') {
          this.world.setStartMode(r.startMode);
          this.world.resetMatch();
          this._sendMsg({ type: 'startMode', startMode: this.world.startMode });
        }
        this._sendMsg({ type: 'configUpdated', rules: { ...this.world.rules } });
        break;
      }
      case 'setAircraftType': {
        const sid = Number.isInteger(msg.playerId) ? msg.playerId : this.playerSlotId;
        if (typeof msg.aircraftType === 'string') {
          this.world.setAircraftType(sid, msg.aircraftType);
        }
        break;
      }
      case 'respawn': {
        const sid = Number.isInteger(msg.playerId) ? msg.playerId : this.playerSlotId;
        const ac = this.world.getAircraft(sid);
        if (ac) {
          this.world.resetAircraft(ac);
          this.world.emitEvent({ type: 'respawn', playerId: ac.id });
        }
        break;
      }
      case 'rematch':
      case 'resetMatch': {
        this.world.resetMatch();
        this._sendMsg({ type: 'matchStarted', startMode: this.world.startMode, rules: { ...this.world.rules } });
        break;
      }
      case 'setSlotAiProfile': {
        if (Number.isInteger(msg.slotId)) {
          this.world.setSlotAiProfile(msg.slotId, { aiSkill: msg.aiSkill, aiTactic: msg.aiTactic });
        }
        break;
      }
      case 'startSolo': {
        const preset = msg.preset === 'test' ? 'test' : (msg.preset === 'solo2v2' ? 'solo2v2' : 'solo');
        if (msg.startMode === 'air' || msg.startMode === 'runway' || msg.startMode === 'runway_grid') {
          this.world.setStartMode(msg.startMode);
          this._sendMsg({ type: 'startMode', startMode: this.world.startMode });
        }
        this.world.applyPreset(preset, { defaultAircraft: msg.aircraftType || 'mustang' });
        this._sendMsg({ type: 'aiState', ai: this._getAiMap() });
        break;
      }
      case 'applyPreset': {
        this.world.applyPreset(msg.preset || 'solo', { defaultAircraft: msg.aircraftType || 'mustang' });
        this._sendMsg({ type: 'aiState', ai: this._getAiMap() });
        break;
      }
      default:
        break;
    }
  }

  _stepLoop() {
    if (this.closed) return;
    const now = Date.now();
    const elapsed = Math.min(0.1, (now - this.lastTickMs) / 1000);
    this.lastTickMs = now;
    this.accum += elapsed;

    let stepped = false;
    const pendingUiActions = {};
    let lastEffectiveInputs = null;

    while (this.accum >= SIM_DT) {
      const inputs = {};
      for (const ac of this.world.aircraft) {
        const fresh = (now - (this.lastInputTime.get(ac.id) || 0)) < 1000;
        const base = fresh ? (this.latestInputs.get(ac.id) || emptyInput()) : emptyInput();
        const edges = this.pendingEdges.get(ac.id) || {};
        this.pendingEdges.set(ac.id, {});
        const merged = { ...base, ...edges };

        if (ac.controller === 'ai') {
          const aiIn = computeAiInput(ac, null, this.world, SIM_DT);
          if (merged.toggleView) aiIn.toggleView = true;
          if (merged.respawn) aiIn.respawn = true;
          if (merged.cycleTarget) aiIn.cycleTarget = true;
          inputs[ac.id] = aiIn;
        } else {
          inputs[ac.id] = merged;
        }

        if (!pendingUiActions[ac.id]) {
          pendingUiActions[ac.id] = {
            toggleView: false,
            cycleTarget: false,
            toggleMenu: false,
            menuLeft: false,
            menuRight: false,
            menuConfirm: false,
            menuCancel: false,
          };
        }
        if (inputs[ac.id].toggleView) pendingUiActions[ac.id].toggleView = true;
        if (inputs[ac.id].cycleTarget) pendingUiActions[ac.id].cycleTarget = true;
        if (merged.toggleMenu || inputs[ac.id].toggleMenu) pendingUiActions[ac.id].toggleMenu = true;
        if (merged.menuLeft || inputs[ac.id].menuLeft) pendingUiActions[ac.id].menuLeft = true;
        if (merged.menuRight || inputs[ac.id].menuRight) pendingUiActions[ac.id].menuRight = true;
        if (merged.menuConfirm || inputs[ac.id].menuConfirm) pendingUiActions[ac.id].menuConfirm = true;
        if (merged.menuCancel || inputs[ac.id].menuCancel) pendingUiActions[ac.id].menuCancel = true;
      }

      this.world.step(SIM_DT, inputs);
      lastEffectiveInputs = inputs;
      this.accum -= SIM_DT;
      stepped = true;
    }

    if (!stepped) return;
    const snap = this.world.consumeSnapshot(null);
    snap.ai = this._getAiMap();
    snap.uiActions = pendingUiActions;
    const look = {};
    for (const ac of this.world.aircraft) {
      const raw = this.latestInputs.get(ac.id) || emptyInput();
      const eff = lastEffectiveInputs?.[ac.id];
      look[ac.id] = [
        Number((raw.lookX || 0).toFixed(3)),
        Number((raw.lookY || 0).toFixed(3)),
        0,
        (eff?.zoom ?? raw.zoom) ? 1 : 0,
      ];
    }
    snap.look = look;
    this._sendMsg(snap);
  }

  close() {
    if (this.closed) return;
    this.closed = true;
    this.readyState = 3; // CLOSED
    if (this.loopTimer) {
      clearInterval(this.loopTimer);
      this.loopTimer = null;
    }
    this._emit('close', {});
  }
}

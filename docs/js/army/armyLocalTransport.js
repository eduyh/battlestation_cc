// In-browser 60Hz fixed-step transport for BATTLE STATION : ARMY (Phase 1 offline/Pages mode)
import { computeArmyAiInput } from '../../games/army/ArmyAi.js';
import { ARMY_SIM_DT, ArmyWorld } from '../../games/army/ArmyWorld.js';

export class ArmyLocalTransport {
  constructor(opts = {}) {
    this.world = new ArmyWorld(opts);
    this.playerInputs = {};
    this.listeners = new Set();
    this.timeScale = 1;
    this._timer = null;
    this._lastMs = 0;
    this._acc = 0;
  }

  onSnapshot(cb) {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }

  setPlayerInput(input, soldierId = 1) {
    const prev = this.playerInputs[soldierId] || {};
    this.playerInputs[soldierId] = {
      ...input,
      reload: Boolean(prev.reload || input?.reload),
      callMortar: Boolean(prev.callMortar || input?.callMortar),
      digTrench: Boolean(prev.digTrench || input?.digTrench),
      placeSandbag: Boolean(prev.placeSandbag || input?.placeSandbag),
      throwSmoke: Boolean(prev.throwSmoke || input?.throwSmoke),
    };
  }

  setSoldierClass(soldierId, classId, immediate = false, opts = {}) {
    return this.world.setSoldierClass(soldierId, classId, immediate, opts);
  }

  setSoldierController(soldierId, controller) {
    return this.world.setSoldierController(soldierId, controller);
  }

  setTimeScale(scale) {
    this.timeScale = Math.max(1, Math.min(2, Number(scale) || 1));
    return this.timeScale;
  }

  setRules(partial = {}) {
    return this.world.setRules(partial);
  }

  resetMortarCooldown(soldierId = 1) {
    const s = this.world.getSoldier(soldierId);
    if (!s) return false;
    s.mortarCooldown = 0;
    s.trenchCooldown = 0;
    s.sandbagCooldown = 0;
    s.smokeCooldown = 0;
    return true;
  }

  resetMatch() {
    this.world.resetMatch();
    this.playerInputs = {};
    const snap = this.world.consumeSnapshot();
    for (const cb of this.listeners) cb(snap);
  }

  setMap(mapId) {
    this.world.setMap(mapId);
    this.playerInputs = {};
    const snap = this.world.consumeSnapshot();
    for (const cb of this.listeners) cb(snap);
    return snap;
  }

  setBattleSize(perTeam, opts = {}) {
    const allAi = Boolean(opts?.allAi);
    const team = opts?.team === 'red' ? 'red' : 'blue';
    const nextRules = { ...this.world.rules, perTeam };
    this.world = new ArmyWorld({
      mapId: opts?.mapId ?? this.world.mapId,
      perTeam,
      humanBlue: (!allAi && team === 'blue') ? 1 : 0,
      humanRed: (!allAi && team === 'red') ? 1 : 0,
      aiFill: true,
      rules: nextRules,
    });
    if (!allAi && opts?.classId) {
      const human = this.world.soldiers.find((s) => s.controller === 'human');
      if (human) this.world.setSoldierClass(human.id, opts.classId, true, { yieldAi: true });
    }
    this.playerInputs = {};
    const snap = this.world.consumeSnapshot();
    for (const cb of this.listeners) cb(snap);
    return snap;
  }

  start() {
    if (this._timer) return;
    this._lastMs = performance.now();
    this._timer = setInterval(() => this._tick(), 16);
  }

  stop() {
    if (this._timer) {
      clearInterval(this._timer);
      this._timer = null;
    }
  }

  _tick() {
    const now = performance.now();
    const dt = Math.min(0.05, Math.max(0, (now - this._lastMs) / 1000)) * this.timeScale;
    this._lastMs = now;
    this._acc += dt;
    let stepped = false;
    let guard = 0;
    const maxGuard = this.timeScale > 1 ? 8 : 4;
    while (this._acc >= ARMY_SIM_DT && guard < maxGuard) {
      const inputs = {};
      for (const s of this.world.soldiers) {
        if (s.controller === 'ai') {
          inputs[s.id] = computeArmyAiInput(s, this.world, ARMY_SIM_DT);
        } else {
          const inp = this.playerInputs[s.id] || {};
          inputs[s.id] = inp;
          if (inp.reload || inp.callMortar || inp.digTrench || inp.placeSandbag || inp.throwSmoke) {
            this.playerInputs[s.id] = { ...inp, reload: false, callMortar: false, digTrench: false, placeSandbag: false, throwSmoke: false };
          }
        }
      }
      this.world.step(inputs, ARMY_SIM_DT);
      this._acc -= ARMY_SIM_DT;
      stepped = true;
      guard++;
    }
    if (stepped) {
      const snap = this.world.consumeSnapshot();
      for (const cb of this.listeners) cb(snap);
    }
  }
}

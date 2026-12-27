// Local 60Hz transport for BATTLE STATION : TANK (works identically offline on GitHub Pages)
import { computeTankAiInput } from '../../games/tank/TankAi.js';
import { TANK_SIM_DT, TankWorld } from '../../games/tank/TankWorld.js';

export class TankLocalTransport {
  constructor(opts = {}) {
    this.world = new TankWorld(opts);
    this.playerInputs = new Map();
    this.listeners = new Set();
    this._acc = 0;
    this._lastMs = performance.now();
    this._timer = null;
  }

  start() {
    this._lastMs = performance.now();
    this._timer = setInterval(() => this._tick(), 16);
  }

  stop() {
    if (this._timer) clearInterval(this._timer);
    this._timer = null;
  }

  onSnapshot(fn) {
    this.listeners.add(fn);
  }

  setPlayerInput(input, tankId = 1) {
    const id = Number(tankId) || 1;
    const next = input || {};
    const prev = this.playerInputs.get(id) || {};
    // OR-latch edge flags so 120Hz rAF frames cannot overwrite presses before 60Hz tick consumes them
    this.playerInputs.set(id, {
      ...next,
      toggleHatch: Boolean(prev.toggleHatch || next.toggleHatch),
      toggleAmmo: Boolean(prev.toggleAmmo || next.toggleAmmo),
      deploySmoke: Boolean(prev.deploySmoke || next.deploySmoke),
      respawn: Boolean(prev.respawn || next.respawn),
      gearStepUp: Boolean(prev.gearStepUp || next.gearStepUp),
      gearStepDown: Boolean(prev.gearStepDown || next.gearStepDown),
      gearNeutral: Boolean(prev.gearNeutral || next.gearNeutral),
    });
  }

  setTankHatch(tankId, open) {
    const t = this.world.getTank(tankId);
    if (!t || !t.alive || t.commanderInjured) return false;
    t.hatchOpen = Boolean(open);
    return t.hatchOpen;
  }

  resetMatch() {
    this.world.resetMatchState(true);
  }

  _tick() {
    const now = performance.now();
    const dt = Math.min(0.05, (now - this._lastMs) / 1000);
    this._lastMs = now;
    this._acc += dt;
    while (this._acc >= TANK_SIM_DT) {
      const inputs = {};
      for (const t of this.world.tanks) {
        if (t.controller === 'ai') {
          inputs[t.id] = computeTankAiInput(t, this.world);
        } else {
          const pin = this.playerInputs.get(t.id);
          if (pin) {
            inputs[t.id] = { ...pin };
            // Consume edge flags after one sim tick
            pin.toggleHatch = false;
            pin.toggleAmmo = false;
            pin.deploySmoke = false;
            pin.respawn = false;
            pin.gearStepUp = false;
            pin.gearStepDown = false;
            pin.gearNeutral = false;
          }
        }
      }
      this.world.step(inputs, TANK_SIM_DT);
      this._acc -= TANK_SIM_DT;
    }
    const snap = this.world.consumeSnapshot();
    for (const fn of this.listeners) fn(snap);
  }
}

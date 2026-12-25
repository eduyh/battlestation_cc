import { SdlGamepadProvider } from './SdlGamepadProvider.js';

const FALLBACK_TIMEOUT_MS = 1000;

function emptyInput(source = 'none') {
  return {
    source,
    deviceName: source === 'none' ? 'Not Connected' : source,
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

export class InputManager {
  constructor() {
    this.sdlProvider = new SdlGamepadProvider();
    /** @type {Map<number, any>} */
    this.browserGamepads = new Map();
    /** @type {Map<number, any>} */
    this.keyboards = new Map();
    /** @type {Map<number, any>} */
    this.latestInputs = new Map();
    /** @type {Map<number, number>} */
    this.slotToSdlIdx = new Map();
    this.lastDiag = null;
  }

  async init() {
    await this.sdlProvider.init();
  }

  swapControllers() {
    return this.sdlProvider.swapOrder();
  }

  rumble(slotId, low, high, durationMs) {
    const sdlIdx = this.slotToSdlIdx.get(slotId) ?? slotId;
    this.sdlProvider.triggerRumble(sdlIdx, low, high, durationMs);
  }

  /**
   * Receive fallback or remote-laptop input sent over WebSocket for any slotId.
   */
  ingestRemoteInput(slotId, msg) {
    if (!Number.isInteger(slotId) || slotId < 1) return;
    const now = Date.now();
    const src = msg.source === 'touch' ? 'touch' : msg.source === 'gamepad' ? 'browser_gamepad' : 'keyboard';
    const sanitized = {
      source: src,
      deviceName: typeof msg.deviceName === 'string' ? msg.deviceName.slice(0, 64) : (src === 'touch' ? 'Touch Pad' : 'Browser Input'),
      roll: clamp1(msg.roll),
      pitch: clamp1(msg.pitch),
      yaw: clamp1(msg.yaw),
      lookX: clamp1(msg.lookX),
      lookY: clamp1(msg.lookY),
      firePrimary: Boolean(msg.firePrimary),
      fireGun: Boolean(msg.fireGun),
      fireSecondary: Boolean(msg.fireSecondary),
      zoom: Boolean(msg.zoom),
      throttleStepUp: Boolean(msg.throttleStepUp),
      throttleStepDown: Boolean(msg.throttleStepDown),
      throttleHoldUp: Boolean(msg.throttleHoldUp),
      throttleHoldDown: Boolean(msg.throttleHoldDown),
      deployCountermeasure: Boolean(msg.deployCountermeasure),
      toggleView: Boolean(msg.toggleView),
      toggleMenu: Boolean(msg.toggleMenu),
      menuLeft: Boolean(msg.menuLeft),
      menuRight: Boolean(msg.menuRight),
      menuConfirm: Boolean(msg.menuConfirm),
      menuCancel: Boolean(msg.menuCancel),
      respawn: Boolean(msg.respawn),
      toggleGear: Boolean(msg.toggleGear),
      cycleTarget: Boolean(msg.cycleTarget),
      cycleWeapon: Boolean(msg.cycleWeapon),
      brake: Boolean(msg.brake),
      assistEnabled: msg.assistEnabled !== false,
      receivedAt: now,
    };
    if (Number.isFinite(msg.throttleTarget)) {
      sanitized.throttleTarget = Math.max(0, Math.min(1.45, Number(msg.throttleTarget)));
    }

    const store = src === 'touch' || src === 'browser_gamepad' ? this.browserGamepads : this.keyboards;
    const prev = store.get(slotId);
    if (prev && !prev._consumed) {
      sanitized.toggleView = sanitized.toggleView || prev.toggleView;
      sanitized.toggleMenu = sanitized.toggleMenu || prev.toggleMenu;
      sanitized.menuLeft = sanitized.menuLeft || prev.menuLeft;
      sanitized.menuRight = sanitized.menuRight || prev.menuRight;
      sanitized.menuConfirm = sanitized.menuConfirm || prev.menuConfirm;
      sanitized.menuCancel = sanitized.menuCancel || prev.menuCancel;
      sanitized.respawn = sanitized.respawn || prev.respawn;
      sanitized.toggleGear = sanitized.toggleGear || prev.toggleGear;
      sanitized.cycleTarget = sanitized.cycleTarget || prev.cycleTarget;
      sanitized.cycleWeapon = sanitized.cycleWeapon || prev.cycleWeapon;
      sanitized.deployCountermeasure = sanitized.deployCountermeasure || prev.deployCountermeasure;
      sanitized.throttleStepUp = sanitized.throttleStepUp || prev.throttleStepUp;
      sanitized.throttleStepDown = sanitized.throttleStepDown || prev.throttleStepDown;
    }
    sanitized._consumed = false;
    store.set(slotId, sanitized);
  }

  /**
   * Poll SDL (mapped to first 2 active human slots) + all remote browser/keyboard slots.
   */
  poll(slotIds = [1, 2], humanSlotIds = null) {
    const now = Date.now();
    const { inputs: sdlInputs, diagnostics: sdlDiag } = this.sdlProvider.poll();
    const playerDiag = {};
    const effectiveHumans = humanSlotIds || slotIds;

    // Assign local SDL controllers 1..4 to the first up to 4 human slots
    const sdlMap = new Map();
    this.slotToSdlIdx.clear();
    const maxSdl = Math.min(4, effectiveHumans.length);
    for (let i = 0; i < maxSdl; i++) {
      const slotId = effectiveHumans[i];
      const sdlIdx = i + 1;
      this.slotToSdlIdx.set(slotId, sdlIdx);
      if (sdlInputs[sdlIdx]) {
        sdlMap.set(slotId, { input: sdlInputs[sdlIdx], diagIdx: sdlIdx });
      }
    }

    const allSlots = new Set(slotIds);
    for (const k of this.browserGamepads.keys()) allSlots.add(k);
    for (const k of this.keyboards.keys()) allSlots.add(k);

    for (const slotId of allSlots) {
      const sdlEntry = sdlMap.get(slotId);
      const sdlIn = sdlEntry?.input || null;
      const bg = this.browserGamepads.get(slotId);
      const kb = this.keyboards.get(slotId);
      const bgFresh = bg && now - bg.receivedAt < FALLBACK_TIMEOUT_MS;
      const kbFresh = kb && now - kb.receivedAt < FALLBACK_TIMEOUT_MS;

      let chosen;
      if (sdlIn) {
        chosen = { ...sdlIn };
        if (kbFresh) {
          chosen.toggleView = chosen.toggleView || kb.toggleView;
          chosen.toggleMenu = chosen.toggleMenu || kb.toggleMenu;
          chosen.respawn = chosen.respawn || kb.respawn;
          chosen.toggleGear = chosen.toggleGear || kb.toggleGear;
          chosen.cycleTarget = chosen.cycleTarget || kb.cycleTarget;
          chosen.cycleWeapon = chosen.cycleWeapon || kb.cycleWeapon;
          chosen.deployCountermeasure = chosen.deployCountermeasure || kb.deployCountermeasure;
          chosen.throttleStepUp = chosen.throttleStepUp || kb.throttleStepUp;
          chosen.throttleStepDown = chosen.throttleStepDown || kb.throttleStepDown;
          chosen.throttleHoldUp = chosen.throttleHoldUp || kb.throttleHoldUp;
          chosen.throttleHoldDown = chosen.throttleHoldDown || kb.throttleHoldDown;
          chosen.brake = chosen.brake || kb.brake;
        }
      } else if (bgFresh) {
        chosen = { ...bg };
        if (kbFresh) {
          chosen.toggleView = chosen.toggleView || kb.toggleView;
          chosen.toggleMenu = chosen.toggleMenu || kb.toggleMenu;
          chosen.respawn = chosen.respawn || kb.respawn;
          chosen.toggleGear = chosen.toggleGear || kb.toggleGear;
          chosen.cycleTarget = chosen.cycleTarget || kb.cycleTarget;
          chosen.cycleWeapon = chosen.cycleWeapon || kb.cycleWeapon;
          chosen.deployCountermeasure = chosen.deployCountermeasure || kb.deployCountermeasure;
          chosen.throttleStepUp = chosen.throttleStepUp || kb.throttleStepUp;
          chosen.throttleStepDown = chosen.throttleStepDown || kb.throttleStepDown;
          chosen.throttleHoldUp = chosen.throttleHoldUp || kb.throttleHoldUp;
          chosen.throttleHoldDown = chosen.throttleHoldDown || kb.throttleHoldDown;
          chosen.brake = chosen.brake || kb.brake;
        }
      } else if (kbFresh) {
        chosen = { ...kb };
      } else {
        chosen = emptyInput('none');
      }

      if (bg) {
        bg.toggleView = false;
        bg.toggleMenu = false;
        bg.menuLeft = false;
        bg.menuRight = false;
        bg.menuConfirm = false;
        bg.menuCancel = false;
        bg.respawn = false;
        bg.toggleGear = false;
        bg.cycleTarget = false;
        bg.cycleWeapon = false;
        bg.deployCountermeasure = false;
        bg.throttleStepUp = false;
        bg.throttleStepDown = false;
        bg._consumed = true;
      }
      if (kb) {
        kb.toggleView = false;
        kb.toggleMenu = false;
        kb.menuLeft = false;
        kb.menuRight = false;
        kb.menuConfirm = false;
        kb.menuCancel = false;
        kb.respawn = false;
        kb.toggleGear = false;
        kb.cycleTarget = false;
        kb.cycleWeapon = false;
        kb.deployCountermeasure = false;
        kb.throttleStepUp = false;
        kb.throttleStepDown = false;
        kb._consumed = true;
      }

      this.latestInputs.set(slotId, chosen);
      const sdlDev = sdlEntry ? sdlDiag.devices.find((d) => d.playerId === sdlEntry.diagIdx) : null;
      playerDiag[slotId] = {
        source: chosen.source,
        deviceName: chosen.deviceName,
        roll: Number(chosen.roll.toFixed(2)),
        pitch: Number(chosen.pitch.toFixed(2)),
        yaw: Number(chosen.yaw.toFixed(2)),
        fire: chosen.firePrimary || chosen.fireGun,
        zoom: chosen.zoom,
        power: sdlDev?.power || null,
        rawAxes: sdlDev?.axes || null,
        rawButtons: sdlDev?.buttons || null,
      };
    }

    this.lastDiag = {
      sdlAvailable: sdlDiag.available,
      sdlError: sdlDiag.error,
      sdlCount: sdlDiag.connectedCount,
      swapped: sdlDiag.swapped,
      players: playerDiag,
    };

    const result = {};
    for (const [k, v] of this.latestInputs.entries()) {
      result[k] = v;
    }
    return result;
  }

  getPlayerInput(slotId) {
    return this.latestInputs.get(slotId) || emptyInput('none');
  }

  getDiagnostics() {
    return this.lastDiag;
  }

  close() {
    this.sdlProvider.close();
  }
}

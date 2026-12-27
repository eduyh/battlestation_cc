// Native Bluetooth / USB Xbox gamepad input via @kmamal/sdl (independent of browser focus)

function applyDeadzoneAndCurve(value, deadzone = 0.08, exponent = 1.5) {
  const v = Number.isFinite(value) ? value : 0;
  const abs = Math.abs(v);
  if (abs <= deadzone) return 0;
  const scaled = (abs - deadzone) / (1 - deadzone);
  const curved = Math.pow(Math.min(1, scaled), exponent);
  return Math.sign(v) * curved;
}

export class SdlGamepadProvider {
  constructor() {
    this.sdl = null;
    this.available = false;
    this.error = null;
    /** @type {Array<{ device: any, instance: any, prevButtons: Record<string, boolean> }>} */
    this.slots = [];
    this.swapped = false;
    this.orderOffset = 0;
    this._initPromise = null;
  }

  async init() {
    if (this._initPromise) return this._initPromise;
    this._initPromise = this._loadSdl();
    return this._initPromise;
  }

  async _loadSdl() {
    try {
      // Force physical Xbox-style button positions (e.g. Switch Pro Controller matches W3C Gamepad API)
      if (process.env.SDL_GAMECONTROLLER_USE_BUTTON_LABELS == null) {
        process.env.SDL_GAMECONTROLLER_USE_BUTTON_LABELS = '0';
      }
      const mod = await import('@kmamal/sdl');
      const sdl = mod.default ?? mod;
      if (!sdl?.controller) {
        throw new Error('sdl.controller API not available');
      }
      this.sdl = sdl;
      this.available = true;
      this.error = null;

      // Open already-connected controllers
      for (const dev of sdl.controller.devices) {
        this._openDevice(dev);
      }

      // Hot-plug listeners (Bluetooth pairing/reconnecting)
      sdl.controller.on('deviceAdd', ({ device }) => {
        this._openDevice(device);
      });
      sdl.controller.on('deviceRemove', ({ device }) => {
        this._removeDevice(device);
      });

      console.log(
        `[SDL] Initialized SDL ${sdl.info?.version?.runtime?.major ?? '?'}.${sdl.info?.version?.runtime?.minor ?? '?'} — ${this.slots.length} controller(s) connected`
      );
    } catch (err) {
      this.available = false;
      this.error = err?.message || String(err);
      console.warn('[SDL] Disabled (fallback to browser Gamepad API / keyboard):', this.error);
    }
  }

  _openDevice(device) {
    if (!device) return;
    if (this.slots.some((s) => s.device.id === device.id)) return;
    try {
      const instance = this.sdl.controller.openDevice(device);
      instance.on('close', () => {
        this._removeDevice(device);
      });
      this.slots.push({
        device,
        instance,
        prevButtons: {},
      });
      console.log(`[SDL] Controller connected: #${device.id} "${device.name}"`);
    } catch (err) {
      console.warn(`[SDL] Failed to open controller "${device?.name}":`, err?.message || err);
    }
  }

  _removeDevice(device) {
    if (!device) return;
    const idx = this.slots.findIndex((s) => s.device.id === device.id);
    if (idx === -1) return;
    const [removed] = this.slots.splice(idx, 1);
    try {
      if (removed.instance && !removed.instance.closed) {
        removed.instance.close();
      }
    } catch {
      // ignore close errors on already-disconnected BT device
    }
    console.log(`[SDL] Controller disconnected: #${device.id} "${device.name}"`);
  }

  swapOrder() {
    if (this.slots.length <= 2) {
      this.swapped = !this.swapped;
      return this.swapped;
    }
    this.orderOffset = (this.orderOffset + 1) % this.slots.length;
    return this.swapped || this.orderOffset !== 0;
  }

  _getSlotForPlayer(playerId) {
    // Player 1..4 => index 0..3
    const baseIdx = playerId - 1;
    if (baseIdx < 0 || baseIdx >= 4) return null;
    if (this.slots.length <= 2) {
      if (baseIdx > 1) return null;
      const idx = this.swapped ? (baseIdx === 0 ? 1 : 0) : baseIdx;
      return this.slots[idx] || null;
    }
    if (baseIdx >= this.slots.length) return null;
    const idx = (baseIdx + this.orderOffset) % this.slots.length;
    return this.slots[idx] || null;
  }

  /**
   * Poll SDL events and return normalized inputs for up to 4 active SDL controllers.
   */
  poll() {
    const inputs = { 1: null, 2: null, 3: null, 4: null };
    const diagnostics = {
      available: this.available,
      error: this.error,
      swapped: this.swapped,
      orderOffset: this.orderOffset,
      connectedCount: this.slots.length,
      devices: [],
    };

    if (!this.available || !this.sdl) {
      return { inputs, diagnostics };
    }

    // Touching controller.devices or instance.axes triggers SDL_PollEvent inside @kmamal/sdl
    try {
      void this.sdl.controller.devices;
    } catch (err) {
      this.error = err?.message || String(err);
    }

    for (const playerId of [1, 2, 3, 4]) {
      const slot = this._getSlotForPlayer(playerId);
      if (!slot) continue;

      let axes;
      let buttons;
      try {
        axes = slot.instance.axes;
        buttons = slot.instance.buttons;
      } catch (err) {
        console.warn(`[SDL] Read error on P${playerId}:`, err?.message || err);
        this._removeDevice(slot.device);
        continue;
      }

      const pressed = (name) => Boolean(buttons[name]);
      const justPressed = (name) => Boolean(buttons[name]) && !slot.prevButtons[name];

      const rawLX = axes.leftStickX ?? 0;
      const rawLY = axes.leftStickY ?? 0;
      const rawRX = axes.rightStickX ?? 0;
      const rawRY = axes.rightStickY ?? 0;
      const lt = Math.max(0, Math.min(1, axes.leftTrigger ?? 0));
      const rt = Math.max(0, Math.min(1, axes.rightTrigger ?? 0));

      const lb = pressed('leftShoulder');
      const rb = pressed('rightShoulder');
      // Holding LB + RB together applies strong ground wheel brakes
      const brake = lb && rb;
      const yaw = brake ? 0 : (rb ? 1 : 0) - (lb ? 1 : 0);

      inputs[playerId] = {
        source: 'sdl',
        deviceName: slot.device.name || `Controller ${slot.device.id}`,
        roll: applyDeadzoneAndCurve(rawLX, 0.08, 1.85),
        // Pull back (+Y on Xbox stick) => pitch UP (+1)
        pitch: applyDeadzoneAndCurve(rawLY, 0.08, 1.85),
        yaw,
        lookX: applyDeadzoneAndCurve(rawRX, 0.1, 1.3),
        lookY: -applyDeadzoneAndCurve(rawRY, 0.1, 1.3),
        firePrimary: rt > 0.25, // RT: selected weapon trigger (currently MG)
        fireGun: pressed('x'), // X: dedicated machine gun trigger
        fireSecondary: false, // reserved for future missiles
        zoom: lt > 0.25, // LT: aim / zoom
        throttleStepUp: justPressed('y'), // Y: throttle up
        throttleStepDown: justPressed('a'), // A: throttle down
        throttleHoldUp: pressed('y'),
        throttleHoldDown: pressed('a'),
        deployCountermeasure: justPressed('b'), // B: chaff / flare (reserved)
        toggleView: justPressed('back') || justPressed('rightStick'), // BACK / R3 press: cockpit / chase toggle
        toggleMenu: justPressed('start'), // Start (+): open Start menu
        respawn: false, // respawn triggered from Start menu
        toggleGear: justPressed('dpadDown'), // D-Pad Down: landing gear toggle
        cycleTarget: justPressed('dpadLeft'), // D-Pad Left: target cycle
        cycleWeapon: justPressed('dpadRight'), // D-Pad Right: weapon cycle (reserved)
        menuLeft: justPressed('dpadLeft') || justPressed('dpadUp'),
        menuRight: justPressed('dpadRight') || justPressed('dpadDown'),
        menuConfirm: justPressed('a'),
        menuCancel: justPressed('b'),
        brake,
      };

      slot.prevButtons = { ...buttons };

      diagnostics.devices.push({
        playerId,
        id: slot.device.id,
        name: slot.device.name || 'Xbox Controller',
        power: slot.instance.power || null,
        axes: {
          lx: Number(rawLX.toFixed(2)),
          ly: Number(rawLY.toFixed(2)),
          rx: Number(rawRX.toFixed(2)),
          ry: Number(rawRY.toFixed(2)),
          lt: Number(lt.toFixed(2)),
          rt: Number(rt.toFixed(2)),
        },
        buttons: {
          lb: pressed('leftShoulder'),
          rb: pressed('rightShoulder'),
          a: pressed('a'),
          b: pressed('b'),
          x: pressed('x'),
          y: pressed('y'),
          up: pressed('dpadUp'),
          down: pressed('dpadDown'),
          left: pressed('dpadLeft'),
          right: pressed('dpadRight'),
          l3: pressed('leftStick'),
          back: pressed('back'),
          start: pressed('start'),
        },
      });
    }

    return { inputs, diagnostics };
  }

  triggerRumble(playerId, low = 0.4, high = 0.2, durationMs = 120) {
    if (!this.available) return;
    const slot = this._getSlotForPlayer(playerId);
    if (!slot?.instance?.hasRumble) return;
    try {
      slot.instance.rumble(low, high, durationMs);
    } catch {
      // ignore unsupported rumble errors on some BT firmwares
    }
  }

  close() {
    for (const slot of this.slots) {
      try {
        slot.instance.close();
      } catch {
        // ignore
      }
    }
    this.slots = [];
  }
}

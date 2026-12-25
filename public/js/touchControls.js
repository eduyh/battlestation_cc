// Game-friendly landscape virtual flight pad for smartphones/tablets (multi-touch PointerEvents)
// - Left edge: vertical throttle slider (IDLE -> MIL detent -> WEP)
// - Bottom-left zone: floating virtual flight stick (pitch/roll; auto ground steering when onGround)
// - Right side: large FIRE (hold), AIM (toggle zoom ON/OFF), LOCK (hold), GEAR/BRK/VIEW pills
// - Center open area drag: cockpit free-look (springs back on release)

export function isTouchDevice() {
  if (typeof window === 'undefined') return false;
  return Boolean(
    ('ontouchstart' in window) ||
    (navigator.maxTouchPoints && navigator.maxTouchPoints > 0) ||
    window.matchMedia?.('(pointer: coarse)').matches
  );
}

function shapeStick(raw, deadzone = 0.06, exp = 1.35) {
  const abs = Math.abs(raw);
  if (abs <= deadzone) return 0;
  const norm = Math.min(1, (abs - deadzone) / (1 - deadzone));
  return Math.sign(raw) * Math.pow(norm, exp);
}

export class TouchControls {
  constructor(layerEl, rotateOverlayEl, dismissRotateBtn) {
    this.layer = layerEl;
    this.rotateOverlay = rotateOverlayEl;
    this.dismissRotateBtn = dismissRotateBtn;
    this.enabled = false;
    this.rotateDismissed = false;

    this.state = {
      roll: 0,
      pitch: 0,
      lookX: 0,
      lookY: 0,
      throttleTarget: 0.78,
      firePrimary: false,
      zoom: false, // ON/OFF toggle per user preference
      cycleTarget: false,
      brake: false,
      toggleGear: false,
      toggleView: false,
    };

    this.selfInfo = {
      onGround: false,
      hasWep: true,
      hasAirbrake: false,
      gearPos: 0,
    };
    this.onToggleMenu = null;

    this.stickPointerId = null;
    this.stickOrigin = { x: 0, y: 0 };
    this.stickMaxR = 64;
    this.throttlePointerId = null;
    this.thrCanEnterWep = false;
    this.lookPointerId = null;
    this.lookOrigin = { x: 0, y: 0 };

    this._buildDom();
    this._bindEvents();
    this.updateOrientationGuard();
    window.addEventListener('resize', () => this.updateOrientationGuard());
  }

  _buildDom() {
    if (!this.layer) return;
    this.layer.innerHTML = '';

    // 1. Vertical throttle slider (left edge)
    const thrWrap = document.createElement('div');
    thrWrap.className = 'touch-throttle';
    this.thrLabel = document.createElement('div');
    this.thrLabel.className = 'touch-thr-label';
    this.thrLabel.textContent = '78%';
    const thrTrack = document.createElement('div');
    thrTrack.className = 'touch-thr-track';
    this.thrWepZone = document.createElement('div');
    this.thrWepZone.className = 'touch-thr-wep-zone';
    const milLine = document.createElement('div');
    milLine.className = 'touch-thr-mil-line';
    this.thrFill = document.createElement('div');
    this.thrFill.className = 'touch-thr-fill';
    this.thrKnob = document.createElement('div');
    this.thrKnob.className = 'touch-thr-knob';
    thrTrack.append(this.thrWepZone, milLine, this.thrFill, this.thrKnob);
    thrWrap.append(this.thrLabel, thrTrack);
    this.thrTrack = thrTrack;
    this.layer.appendChild(thrWrap);

    // 2. Floating flight stick zone (bottom-left)
    this.stickZone = document.createElement('div');
    this.stickZone.className = 'touch-stick-zone';
    this.stickRing = document.createElement('div');
    this.stickRing.className = 'touch-stick-ring';
    this.stickThumb = document.createElement('div');
    this.stickThumb.className = 'touch-stick-thumb';
    this.stickRing.appendChild(this.stickThumb);
    this.stickZone.appendChild(this.stickRing);
    this.layer.appendChild(this.stickZone);

    // 3. Center open area for free-look pan
    this.lookZone = document.createElement('div');
    this.lookZone.className = 'touch-look-zone';
    this.layer.appendChild(this.lookZone);

    // 4. Right side action cluster
    const right = document.createElement('div');
    right.className = 'touch-right-cluster';

    const pills = document.createElement('div');
    pills.className = 'touch-pill-row';
    this.btnGear = this._makeBtn('GEAR', 'touch-pill');
    this.btnBrk = this._makeBtn('BRK', 'touch-pill');
    this.btnBrk.title = '地上ホイールブレーキ';
    this.btnView = this._makeBtn('VIEW', 'touch-pill');
    this.btnMenu = this._makeBtn('MENU', 'touch-pill');
    this.btnMenu.title = 'メニュー（終了 / 脱出）';
    pills.append(this.btnGear, this.btnBrk, this.btnView, this.btnMenu);

    const midRow = document.createElement('div');
    midRow.className = 'touch-mid-row';
    this.btnAim = this._makeBtn('AIM', 'touch-btn touch-btn-aim');
    this.btnTarget = this._makeBtn('TGT', 'touch-btn touch-btn-lock');
    midRow.append(this.btnAim, this.btnTarget);

    this.btnFire = this._makeBtn('FIRE', 'touch-btn touch-btn-fire');
    right.append(pills, midRow, this.btnFire);
    this.layer.appendChild(right);

    this._renderThrottleVisual();
  }

  _makeBtn(label, cls) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = cls;
    b.textContent = label;
    return b;
  }

  _bindEvents() {
    if (!this.layer) return;

    this.dismissRotateBtn?.addEventListener('click', () => {
      this.rotateDismissed = true;
      this.updateOrientationGuard();
    });

    // Floating virtual stick
    this.stickZone.addEventListener('pointerdown', (e) => {
      if (this.stickPointerId !== null) return;
      e.preventDefault();
      this.stickPointerId = e.pointerId;
      this.stickZone.setPointerCapture?.(e.pointerId);
      const rect = this.stickZone.getBoundingClientRect();
      this.stickOrigin = { x: e.clientX, y: e.clientY };
      this.stickRing.style.left = `${e.clientX - rect.left}px`;
      this.stickRing.style.top = `${e.clientY - rect.top}px`;
      this.stickRing.classList.add('active');
      this.stickThumb.style.transform = 'translate(-50%, -50%)';
    });

    this.stickZone.addEventListener('pointermove', (e) => {
      if (e.pointerId !== this.stickPointerId) return;
      e.preventDefault();
      const dx = e.clientX - this.stickOrigin.x;
      const dy = e.clientY - this.stickOrigin.y;
      const dist = Math.hypot(dx, dy);
      const clamped = Math.min(dist, this.stickMaxR);
      const ang = Math.atan2(dy, dx);
      const cx = Math.cos(ang) * clamped;
      const cy = Math.sin(ang) * clamped;
      this.stickThumb.style.transform = `translate(calc(-50% + ${cx}px), calc(-50% + ${cy}px))`;
      this.state.roll = shapeStick(cx / this.stickMaxR);
      // Pull down (+dy) => pitch UP (+1)
      this.state.pitch = shapeStick(cy / this.stickMaxR);
    });

    const releaseStick = (e) => {
      if (e.pointerId !== this.stickPointerId) return;
      this.stickPointerId = null;
      this.state.roll = 0;
      this.state.pitch = 0;
      this.stickRing.classList.remove('active');
      this.stickRing.style.left = '';
      this.stickRing.style.top = '';
      this.stickThumb.style.transform = 'translate(-50%, -50%)';
    };
    this.stickZone.addEventListener('pointerup', releaseStick);
    this.stickZone.addEventListener('pointercancel', releaseStick);

    // Vertical throttle slider
    const updateThrFromPointer = (clientY) => {
      const rect = this.thrTrack.getBoundingClientRect();
      const normY = 1 - Math.max(0, Math.min(1, (clientY - rect.top) / Math.max(1, rect.height)));
      const hasWep = this.selfInfo.hasWep !== false;
      let thr;
      if (!hasWep) {
        thr = normY;
      } else if (normY <= 0.78) {
        thr = normY / 0.78;
        if (thr > 0.94) thr = 1.0; // gentle MIL detent snap
      } else if (normY <= 0.85 || !this.thrCanEnterWep) {
        thr = 1.0; // hard MIL detent stop during continuous upward slide
      } else {
        const wepFrac = (normY - 0.85) / 0.15;
        thr = 1.0 + wepFrac * 0.38;
      }
      this.state.throttleTarget = Math.max(0, Math.min(hasWep ? 1.38 : 1.0, thr));
      this._renderThrottleVisual();
    };

    this.thrTrack.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      this.throttlePointerId = e.pointerId;
      this.thrCanEnterWep = this.state.throttleTarget >= 0.99;
      this.thrTrack.setPointerCapture?.(e.pointerId);
      updateThrFromPointer(e.clientY);
    });
    this.thrTrack.addEventListener('pointermove', (e) => {
      if (e.pointerId !== this.throttlePointerId) return;
      e.preventDefault();
      updateThrFromPointer(e.clientY);
    });
    const releaseThr = (e) => {
      if (e.pointerId !== this.throttlePointerId) return;
      this.throttlePointerId = null;
    };
    this.thrTrack.addEventListener('pointerup', releaseThr);
    this.thrTrack.addEventListener('pointercancel', releaseThr);

    // Center free-look pan
    this.lookZone.addEventListener('pointerdown', (e) => {
      if (this.lookPointerId !== null) return;
      this.lookPointerId = e.pointerId;
      this.lookZone.setPointerCapture?.(e.pointerId);
      this.lookOrigin = { x: e.clientX, y: e.clientY };
    });
    this.lookZone.addEventListener('pointermove', (e) => {
      if (e.pointerId !== this.lookPointerId) return;
      this.state.lookX = Math.max(-1, Math.min(1, (e.clientX - this.lookOrigin.x) / 110));
      this.state.lookY = Math.max(-1, Math.min(1, -(e.clientY - this.lookOrigin.y) / 90));
    });
    const releaseLook = (e) => {
      if (e.pointerId !== this.lookPointerId) return;
      this.lookPointerId = null;
      this.state.lookX = 0;
      this.state.lookY = 0;
    };
    this.lookZone.addEventListener('pointerup', releaseLook);
    this.lookZone.addEventListener('pointercancel', releaseLook);

    // Hold buttons: FIRE, BRK
    const bindHold = (btn, key) => {
      btn.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        btn.setPointerCapture?.(e.pointerId);
        this.state[key] = true;
        btn.classList.add('active');
      });
      const up = () => {
        this.state[key] = false;
        btn.classList.remove('active');
      };
      btn.addEventListener('pointerup', up);
      btn.addEventListener('pointercancel', up);
    };
    bindHold(this.btnFire, 'firePrimary');
    bindHold(this.btnBrk, 'brake');

    // Tap edge button: TGT (cycle locked target)
    this.btnTarget.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      this.state.cycleTarget = true;
      this.btnTarget.classList.add('active');
      setTimeout(() => this.btnTarget?.classList.remove('active'), 140);
    });

    // AIM toggle ON/OFF button (per user preference)
    this.btnAim.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      this.state.zoom = !this.state.zoom;
      this.btnAim.classList.toggle('active', this.state.zoom);
      this.btnAim.textContent = this.state.zoom ? 'AIM ON' : 'AIM';
    });

    // Edge buttons: GEAR, VIEW
    this.btnGear.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      this.state.toggleGear = true;
      if (!this.selfInfo.isSeaplane) {
        this.btnGear.classList.add('blinking');
      }
    });
    this.btnView.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      this.state.toggleView = true;
    });
    this.btnMenu.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      this.onToggleMenu?.();
    });
  }

  setMenuCallback(fn) {
    this.onToggleMenu = typeof fn === 'function' ? fn : null;
  }

  _renderThrottleVisual() {
    if (!this.thrFill) return;
    const hasWep = this.selfInfo.hasWep !== false;
    this.thrWepZone.style.display = hasWep ? 'block' : 'none';
    const thr = Math.min(hasWep ? 1.38 : 1.0, this.state.throttleTarget);
    let pctHeight;
    if (!hasWep) {
      pctHeight = thr * 100;
    } else if (thr <= 1.0) {
      pctHeight = thr * 78;
    } else {
      pctHeight = 85 + ((thr - 1.0) / 0.38) * 15;
    }
    this.thrFill.style.height = `${Math.max(0, Math.min(100, pctHeight))}%`;
    this.thrKnob.style.bottom = `calc(${Math.max(0, Math.min(100, pctHeight))}% - 9px)`;
    const isWep = hasWep && thr > 1.01;
    this.thrFill.classList.toggle('wep', isWep);
    this.thrLabel.textContent = isWep ? 'WEP' : (Math.round(thr * 100) === 100 ? 'MIL' : `${Math.round(thr * 100)}%`);
    this.thrLabel.style.color = isWep ? '#ffae42' : '#eafff0';
  }

  setEnabled(flag) {
    this.enabled = Boolean(flag);
    this.layer?.classList.toggle('hidden', !this.enabled);
    if (!this.enabled) {
      this.state.roll = 0;
      this.state.pitch = 0;
      this.state.firePrimary = false;
      this.state.cycleTarget = false;
      this.state.brake = false;
      this.state.lookX = 0;
      this.state.lookY = 0;
    }
    this.updateOrientationGuard();
  }

  updateOrientationGuard(w = null, h = null) {
    const vv = window.visualViewport;
    const vw = Math.max(1, Math.floor(w || vv?.width || window.innerWidth));
    const vh = Math.max(1, Math.floor(h || vv?.height || window.innerHeight));
    this.stickMaxR = vh < 460 ? 50 : 64;
    if (!this.rotateOverlay) return;
    const isPortrait = vh > vw;
    const show = this.enabled && isPortrait && !this.rotateDismissed;
    this.rotateOverlay.classList.toggle('hidden', !show);
  }

  syncSelfState(self) {
    if (!self) return;
    const prevWep = this.selfInfo.hasWep;
    this.selfInfo.onGround = Boolean(self.onGround);
    this.selfInfo.hasWep = self.hasWep !== false;
    this.selfInfo.hasAirbrake = Boolean(self.hasAirbrake);
    this.selfInfo.gearPos = self.gearPos ?? 0;
    this.selfInfo.isSeaplane = Boolean(self.isSeaplane);
    if (prevWep !== this.selfInfo.hasWep) this._renderThrottleVisual();
    const gearTarget = self.gearTarget ?? this.selfInfo.gearPos;
    const gearMoving = !self.isSeaplane && (
      (this.selfInfo.gearPos > 0.03 && this.selfInfo.gearPos < 0.97) ||
      Math.abs(gearTarget - this.selfInfo.gearPos) > 0.03
    );
    if (this.btnGear) {
      this.btnGear.classList.toggle('blinking', gearMoving);
      this.btnGear.classList.toggle('active', !gearMoving && this.selfInfo.gearPos > 0.5);
      this.btnGear.textContent = self.isSeaplane
        ? 'SEA'
        : gearMoving
          ? (gearTarget > 0.5 ? 'GEAR↓' : 'GEAR↑')
          : (this.selfInfo.gearPos > 0.5 ? 'GEAR DN' : 'GEAR');
    }
    if (this.btnBrk) {
      if (!this.selfInfo.onGround && this.selfInfo.hasAirbrake) {
        this.btnBrk.textContent = 'AIRBRK';
        this.btnBrk.title = 'エアブレーキ（Me 263）';
        this.btnBrk.style.opacity = '1';
      } else {
        this.btnBrk.textContent = 'BRK';
        this.btnBrk.title = '地上ホイールブレーキ';
        this.btnBrk.style.opacity = this.selfInfo.onGround || this.selfInfo.gearPos > 0.5 ? '1' : '0.45';
      }
    }
  }

  consumeInput(slotId) {
    if (!this.enabled) return null;
    // Automatic rudder: onGround steers via stick X; airborne stays coordinated automatically
    const yaw = this.selfInfo.onGround ? this.state.roll : 0;
    const payload = {
      type: 'input',
      playerId: slotId,
      source: 'touch',
      deviceName: 'Virtual Pad',
      roll: this.state.roll,
      pitch: this.state.pitch,
      yaw,
      lookX: this.state.lookX,
      lookY: this.state.lookY,
      throttleTarget: this.state.throttleTarget,
      firePrimary: this.state.firePrimary,
      zoom: this.state.zoom,
      cycleTarget: this.state.cycleTarget,
      brake: this.state.brake,
      toggleGear: this.state.toggleGear,
      toggleView: this.state.toggleView,
    };
    this.state.cycleTarget = false;
    this.state.toggleGear = false;
    this.state.toggleView = false;
    return payload;
  }
}

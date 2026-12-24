// Procedural Web Audio synthesizer for WW2 propeller fighter duel
// Supports stereo panning (both / left / right / mute) and setSinkId output device routing.

export class FlightAudio {
  constructor(playerId = 1) {
    this.playerId = playerId;
    this.ctx = null;
    this.masterGain = null;
    this.panner = null;
    this.engineOsc1 = null;
    this.engineOsc2 = null;
    this.engineFilter = null;
    this.engineGain = null;
    this.propLfo = null;
    this.propLfoGain = null;
    this.windFilter = null;
    this.windGain = null;
    this.buffetFilter = null;
    this.buffetGain = null;
    this.gearOsc = null;
    this.gearFilter = null;
    this.gearGain = null;
    this.gearNoiseGain = null;
    this.rocketFilter = null;
    this.rocketGain = null;
    this.rocketRumbleFilter = null;
    this.rocketRumbleGain = null;
    this.lastGearInTransit = false;
    this.lastGearInitialized = false;
    this.lastAlive = false;
    this.noiseBuffer = null;
    this.panMode = playerId === 1 ? 'both' : 'mute';
    this.engineScale = 1.0;
    this.unlocked = false;
    this.lastShotTime = 0;
  }

  setEngineScale(scale = 1.0) {
    this.engineScale = Math.max(0.15, Math.min(1.5, scale));
  }

  isRunning() {
    return Boolean(this.unlocked && this.ctx && this.ctx.state === 'running');
  }

  async unlock() {
    if (this.unlocked) {
      if (this.ctx && this.ctx.state !== 'running') {
        try {
          await this.ctx.resume();
        } catch {
          // ignore resume rejection outside gesture
        }
      }
      return this.isRunning();
    }

    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return false;

    const ctx = new AudioCtx();
    this.ctx = ctx;

    // Kick iOS/WebKit hardware audio immediately inside the user gesture
    try {
      const silentBuf = ctx.createBuffer(1, 1, 22050);
      const silentSrc = ctx.createBufferSource();
      silentSrc.buffer = silentBuf;
      silentSrc.connect(ctx.destination);
      silentSrc.start(0);
    } catch {
      // ignore
    }

    // Shared 2-second white noise buffer
    const len = ctx.sampleRate * 2;
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    this.noiseBuffer = buf;

    this.panner = typeof ctx.createStereoPanner === 'function' ? ctx.createStereoPanner() : ctx.createGain();
    this.masterGain = ctx.createGain();
    this.masterGain.gain.value = 0.55;
    this.panner.connect(this.masterGain);
    this.masterGain.connect(ctx.destination);

    // --- Piston engine drone (dual detuned sawtooth + lowpass + propeller blade-pass modulation) ---
    this.engineOsc1 = ctx.createOscillator();
    this.engineOsc1.type = 'sawtooth';
    this.engineOsc1.frequency.value = 65;

    this.engineOsc2 = ctx.createOscillator();
    this.engineOsc2.type = 'triangle';
    this.engineOsc2.frequency.value = 32.5;

    this.engineFilter = ctx.createBiquadFilter();
    this.engineFilter.type = 'lowpass';
    this.engineFilter.frequency.value = 260;
    this.engineFilter.Q.value = 2.0;

    this.engineGain = ctx.createGain();
    this.engineGain.gain.value = 0.0;

    this.propLfo = ctx.createOscillator();
    this.propLfo.type = 'sine';
    this.propLfo.frequency.value = 24;
    this.propLfoGain = ctx.createGain();
    this.propLfoGain.gain.value = 0.04;
    this.propLfo.connect(this.propLfoGain);
    this.propLfoGain.connect(this.engineGain.gain);

    this.engineOsc1.connect(this.engineFilter);
    this.engineOsc2.connect(this.engineFilter);
    this.engineFilter.connect(this.engineGain);
    this.engineGain.connect(this.panner);

    // --- Slipstream wind noise ---
    const windSrc = ctx.createBufferSource();
    windSrc.buffer = buf;
    windSrc.loop = true;
    this.windFilter = ctx.createBiquadFilter();
    this.windFilter.type = 'bandpass';
    this.windFilter.frequency.value = 420;
    this.windFilter.Q.value = 0.7;
    this.windGain = ctx.createGain();
    this.windGain.gain.value = 0;
    windSrc.connect(this.windFilter);
    this.windFilter.connect(this.windGain);
    this.windGain.connect(this.panner);

    // --- Stall buffet rumble ---
    const buffetSrc = ctx.createBufferSource();
    buffetSrc.buffer = buf;
    buffetSrc.loop = true;
    this.buffetFilter = ctx.createBiquadFilter();
    this.buffetFilter.type = 'lowpass';
    this.buffetFilter.frequency.value = 95;
    this.buffetGain = ctx.createGain();
    this.buffetGain.gain.value = 0;
    buffetSrc.connect(this.buffetFilter);
    this.buffetFilter.connect(this.buffetGain);
    this.buffetGain.connect(this.panner);

    // --- Landing gear hydraulic actuator motor + fluid hiss ---
    this.gearOsc = ctx.createOscillator();
    this.gearOsc.type = 'sawtooth';
    this.gearOsc.frequency.value = 180;
    this.gearFilter = ctx.createBiquadFilter();
    this.gearFilter.type = 'bandpass';
    this.gearFilter.frequency.value = 420;
    this.gearFilter.Q.value = 2.4;
    this.gearGain = ctx.createGain();
    this.gearGain.gain.value = 0;
    this.gearOsc.connect(this.gearFilter);
    this.gearFilter.connect(this.gearGain);
    this.gearGain.connect(this.panner);

    const gearNoiseSrc = ctx.createBufferSource();
    gearNoiseSrc.buffer = buf;
    gearNoiseSrc.loop = true;
    const gearNoiseFilter = ctx.createBiquadFilter();
    gearNoiseFilter.type = 'bandpass';
    gearNoiseFilter.frequency.value = 1100;
    gearNoiseFilter.Q.value = 1.6;
    this.gearNoiseGain = ctx.createGain();
    this.gearNoiseGain.gain.value = 0;
    gearNoiseSrc.connect(gearNoiseFilter);
    gearNoiseFilter.connect(this.gearNoiseGain);
    this.gearNoiseGain.connect(this.panner);

    // --- Rocket thruster broadband roar + deep rumble (for Me 263) ---
    const rocketSrc = ctx.createBufferSource();
    rocketSrc.buffer = buf;
    rocketSrc.loop = true;
    this.rocketFilter = ctx.createBiquadFilter();
    this.rocketFilter.type = 'bandpass';
    this.rocketFilter.frequency.value = 320;
    this.rocketFilter.Q.value = 0.55;
    this.rocketGain = ctx.createGain();
    this.rocketGain.gain.value = 0;
    rocketSrc.connect(this.rocketFilter);
    this.rocketFilter.connect(this.rocketGain);
    this.rocketGain.connect(this.panner);

    const rumbleSrc = ctx.createBufferSource();
    rumbleSrc.buffer = buf;
    rumbleSrc.loop = true;
    this.rocketRumbleFilter = ctx.createBiquadFilter();
    this.rocketRumbleFilter.type = 'lowpass';
    this.rocketRumbleFilter.frequency.value = 140;
    this.rocketRumbleGain = ctx.createGain();
    this.rocketRumbleGain.gain.value = 0;
    rumbleSrc.connect(this.rocketRumbleFilter);
    this.rocketRumbleFilter.connect(this.rocketRumbleGain);
    this.rocketRumbleGain.connect(this.panner);

    this.engineOsc1.start();
    this.engineOsc2.start();
    this.propLfo.start();
    windSrc.start();
    buffetSrc.start();
    this.gearOsc.start();
    gearNoiseSrc.start();
    rocketSrc.start();
    rumbleSrc.start();

    this.setPanMode(this.panMode);
    this.unlocked = true;
    if (ctx.state !== 'running') {
      try {
        await ctx.resume();
      } catch {
        // will retry on next user gesture
      }
    }
    return this.isRunning();
  }

  setPanMode(mode) {
    this.panMode = mode;
    if (!this.panner || !this.masterGain) return;
    const now = this.ctx.currentTime;
    if (mode === 'mute') {
      this.masterGain.gain.setTargetAtTime(0, now, 0.04);
    } else {
      this.masterGain.gain.setTargetAtTime(0.55, now, 0.04);
      const pan = mode === 'left' ? -0.95 : mode === 'right' ? 0.95 : 0;
      this.panner.pan?.setTargetAtTime(pan, now, 0.04);
    }
  }

  async setOutputDevice(deviceId) {
    if (this.ctx && typeof this.ctx.setSinkId === 'function') {
      try {
        await this.ctx.setSinkId(deviceId);
        return true;
      } catch (err) {
        console.warn('setSinkId failed:', err);
      }
    }
    return false;
  }

  update(selfState) {
    if (!this.unlocked || !this.ctx || !selfState) return;
    const now = this.ctx.currentTime;

    if (!selfState.alive) {
      this.engineGain.gain.setTargetAtTime(0, now, 0.08);
      this.rocketGain?.gain.setTargetAtTime(0, now, 0.08);
      this.rocketRumbleGain?.gain.setTargetAtTime(0, now, 0.08);
      this.windGain.gain.setTargetAtTime(0, now, 0.08);
      this.buffetGain.gain.setTargetAtTime(0, now, 0.08);
      this.gearGain?.gain.setTargetAtTime(0, now, 0.05);
      this.gearNoiseGain?.gain.setTargetAtTime(0, now, 0.05);
      this.lastAlive = false;
      this.lastGearInTransit = false;
      return;
    }

    const throttle = Math.max(0, Math.min(1.28, selfState.throttle || 0));
    if (selfState.isRocket) {
      // Pure silent glider when throttle=0 or fuel empty; broadband roar under rocket thrust
      this.engineGain.gain.setTargetAtTime(0, now, 0.05);
      const rThr = selfState.rocketFuelEmpty ? 0 : throttle;
      this.rocketFilter?.frequency.setTargetAtTime(220 + rThr * 680, now, 0.06);
      this.rocketGain?.gain.setTargetAtTime(rThr * 0.24 * this.engineScale, now, 0.06);
      this.rocketRumbleFilter?.frequency.setTargetAtTime(95 + rThr * 130, now, 0.06);
      this.rocketRumbleGain?.gain.setTargetAtTime(rThr * 0.30 * this.engineScale, now, 0.06);
    } else {
      this.rocketGain?.gain.setTargetAtTime(0, now, 0.05);
      this.rocketRumbleGain?.gain.setTargetAtTime(0, now, 0.05);
      const rpmNorm = Math.max(0, Math.min(1.2, ((selfState.rpm || 1200) - 600) / 2200));
      const baseFreq = 46 + rpmNorm * 68;
      this.engineOsc1.frequency.setTargetAtTime(baseFreq, now, 0.05);
      this.engineOsc2.frequency.setTargetAtTime(baseFreq * 0.5, now, 0.05);
      this.engineFilter.frequency.setTargetAtTime(170 + Math.min(1.12, throttle) * 320, now, 0.06);
      this.propLfo.frequency.setTargetAtTime(14 + rpmNorm * 22, now, 0.05);
      this.engineGain.gain.setTargetAtTime((0.11 + Math.min(1.12, throttle) * 0.11) * this.engineScale, now, 0.06);
    }

    const speedNorm = Math.min(1, (selfState.airspeed || 0) / (selfState.isRocket ? 260 : 180));
    this.windFilter.frequency.setTargetAtTime(240 + speedNorm * 1100, now, 0.06);
    this.windGain.gain.setTargetAtTime((0.02 + speedNorm * speedNorm * 0.20) * this.engineScale, now, 0.06);

    const buffet = selfState.buffet || 0;
    this.buffetGain.gain.setTargetAtTime(buffet * 0.28, now, 0.04);

    // --- Landing gear extension/retraction hydraulic sound + latch clunks ---
    const gPos = selfState.gearPos ?? 0;
    const gTarget = selfState.gearTarget ?? gPos;
    const inTransit = Math.abs(gPos - gTarget) > 0.02;
    if (!this.lastGearInitialized || !this.lastAlive) {
      this.lastGearInitialized = true;
      this.lastAlive = true;
      this.lastGearInTransit = inTransit;
    } else {
      if (inTransit) {
        const extending = gTarget > gPos;
        const motorFreq = extending ? (205 - gPos * 60) : (165 + (1 - gPos) * 75);
        this.gearOsc?.frequency.setTargetAtTime(motorFreq, now, 0.06);
        this.gearGain?.gain.setTargetAtTime(0.15, now, 0.05);
        this.gearNoiseGain?.gain.setTargetAtTime(0.06, now, 0.05);
        if (!this.lastGearInTransit) {
          this.playGearClunk(false);
        }
      } else {
        this.gearGain?.gain.setTargetAtTime(0, now, 0.06);
        this.gearNoiseGain?.gain.setTargetAtTime(0, now, 0.06);
        if (this.lastGearInTransit) {
          this.playGearClunk(true);
        }
      }
      this.lastGearInTransit = inTransit;
    }
  }

  playGearClunk(locked = true) {
    if (!this.unlocked || !this.ctx || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;

    // Mechanical latch thump
    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(locked ? 105 : 130, now);
    osc.frequency.exponentialRampToValueAtTime(locked ? 42 : 65, now + 0.11);
    const oGain = this.ctx.createGain();
    oGain.gain.setValueAtTime(locked ? 0.30 : 0.16, now);
    oGain.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
    osc.connect(oGain);
    oGain.connect(this.panner);
    osc.start(now);
    osc.stop(now + 0.13);

    // Metallic clink noise burst
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 850;
    filter.Q.value = 1.8;
    const nGain = this.ctx.createGain();
    nGain.gain.setValueAtTime(locked ? 0.26 : 0.14, now);
    nGain.gain.exponentialRampToValueAtTime(0.001, now + 0.065);
    src.connect(filter);
    filter.connect(nGain);
    nGain.connect(this.panner);
    src.start(now);
    src.stop(now + 0.075);
  }

  playShot(isSelf = true) {
    if (!this.unlocked || !this.ctx || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    if (now - this.lastShotTime < 0.038) return;
    this.lastShotTime = now;

    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = isSelf ? 950 : 620;
    filter.Q.value = 0.85;

    const gain = this.ctx.createGain();
    const peak = isSelf ? 0.3 : 0.1;
    gain.gain.setValueAtTime(peak, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.065);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.panner);
    src.start(now);
    src.stop(now + 0.075);

    // Punchy low thump for cockpit gun vibration
    if (isSelf) {
      const osc = this.ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(145, now);
      osc.frequency.exponentialRampToValueAtTime(48, now + 0.05);
      const oGain = this.ctx.createGain();
      oGain.gain.setValueAtTime(0.22, now);
      oGain.gain.exponentialRampToValueAtTime(0.001, now + 0.055);
      osc.connect(oGain);
      oGain.connect(this.panner);
      osc.start(now);
      osc.stop(now + 0.06);
    }
  }

  playHit(isSelfTarget) {
    if (!this.unlocked || !this.ctx || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = isSelfTarget ? 'sawtooth' : 'triangle';
    osc.frequency.setValueAtTime(isSelfTarget ? 220 : 1200, now);
    osc.frequency.exponentialRampToValueAtTime(isSelfTarget ? 60 : 720, now + 0.08);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(isSelfTarget ? 0.28 : 0.11, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.09);
    osc.connect(g);
    g.connect(this.panner);
    osc.start(now);
    osc.stop(now + 0.1);
  }

  playExplosion() {
    if (!this.unlocked || !this.ctx || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(700, now);
    filter.frequency.exponentialRampToValueAtTime(65, now + 0.9);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.65, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 1.05);
    src.connect(filter);
    filter.connect(g);
    g.connect(this.panner);
    src.start(now);
    src.stop(now + 1.1);
  }
}

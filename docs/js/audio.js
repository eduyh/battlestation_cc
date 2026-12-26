// Hybrid real-audio + procedural Web Audio synthesizer for WW2 propeller fighter duel
// Loads compact real WW2 aircraft SFX samples (MP3 one-shots + sample-exact seamless WAV loops)
// with shared module-level fetch caching for 2P split-screen, RPM/speed/throttle modulation,
// stereo panning (both / left / right / mute), setSinkId routing, and procedural synth fallback.

const WING_SFX_FILES = {
  mg_shot: './sfx/wing/mg_shot.mp3',
  hit_self: './sfx/wing/hit_self.mp3',
  hit_confirm: './sfx/wing/hit_confirm.mp3',
  explosion: './sfx/wing/explosion.mp3',
  gear_clunk: './sfx/wing/gear_clunk.mp3',
  prop_engine_loop: './sfx/wing/prop_engine_loop.wav',
  rocket_loop: './sfx/wing/rocket_loop.wav',
};

// Shared across all FlightAudio instances (2P split-screen downloads each asset only once)
const rawSfxFetchCache = new Map();
function fetchRawSfx(url) {
  if (!rawSfxFetchCache.has(url)) {
    const p = fetch(url)
      .then((res) => (res.ok ? res.arrayBuffer() : null))
      .catch(() => null);
    rawSfxFetchCache.set(url, p);
  }
  return rawSfxFetchCache.get(url);
}

export class FlightAudio {
  constructor(playerId = 1) {
    this.playerId = playerId;
    this.ctx = null;
    this.masterGain = null;
    this.panner = null;
    this.comp = null;
    this.buffers = new Map();
    this._samplesRequested = false;
    this.loopNodes = {
      prop_engine_loop: null,
      rocket_loop: null,
    };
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
    this.panMode = 'both';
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
    this.comp = ctx.createDynamicsCompressor();
    this.comp.threshold.value = -14;
    this.comp.knee.value = 18;
    this.comp.ratio.value = 5;
    this.comp.attack.value = 0.004;
    this.comp.release.value = 0.14;
    this.masterGain = ctx.createGain();
    this.masterGain.gain.value = 0.55;
    this.panner.connect(this.comp);
    this.comp.connect(this.masterGain);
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

    // Dedicated LFO modulation node upstream of engineGain so muting engineGain
    // makes LFO ring-modulation leakage structurally impossible.
    const engineMod = ctx.createGain();
    engineMod.gain.value = 1.0;

    this.propLfo = ctx.createOscillator();
    this.propLfo.type = 'sine';
    this.propLfo.frequency.value = 24;
    this.propLfoGain = ctx.createGain();
    this.propLfoGain.gain.value = 0.25;
    this.propLfo.connect(this.propLfoGain);
    this.propLfoGain.connect(engineMod.gain);

    this.engineOsc1.connect(this.engineFilter);
    this.engineOsc2.connect(this.engineFilter);
    this.engineFilter.connect(engineMod);
    engineMod.connect(this.engineGain);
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
    if (!this._samplesRequested) {
      this._samplesRequested = true;
      this._loadSamples();
    }
    if (ctx.state !== 'running') {
      try {
        await ctx.resume();
      } catch {
        // will retry on next user gesture
      }
    }
    return this.isRunning();
  }

  _startLoopSample(key, buffer, initFilterHz = 1200) {
    if (!this.ctx || !this.panner || this.loopNodes[key]) return;
    try {
      const src = this.ctx.createBufferSource();
      src.buffer = buffer;
      src.loop = true;
      const filter = this.ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = initFilterHz;
      filter.Q.value = 0.7;
      const gain = this.ctx.createGain();
      gain.gain.value = 0;
      src.connect(filter);
      filter.connect(gain);
      gain.connect(this.panner);
      src.start();
      this.loopNodes[key] = { src, filter, gain };
    } catch {
      // keep procedural fallback silently
    }
  }

  async _loadSamples() {
    const entries = Object.entries(WING_SFX_FILES);
    await Promise.allSettled(entries.map(async ([key, url]) => {
      try {
        const raw = await fetchRawSfx(url);
        if (!raw || !this.ctx) return;
        // Clone ArrayBuffer so decodeAudioData never detaches the shared cached copy (2P split-screen safe)
        const buf = await this.ctx.decodeAudioData(raw.slice(0));
        this.buffers.set(key, buf);
        if (key === 'prop_engine_loop') this._startLoopSample(key, buf, 2600);
        else if (key === 'rocket_loop') this._startLoopSample(key, buf, 4500);
      } catch {
        // keep procedural synth fallback for this clip
      }
    }));
  }

  _playSample(key, {
    gain = 0.45,
    rate = 1.0,
    rateJitter = 0.05,
    lowpassHz = 0,
    highpassHz = 0,
    duration = 0,
  } = {}) {
    if (!this.ctx || !this.panner) return false;
    const buf = this.buffers.get(key);
    if (!buf) return false;
    try {
      const now = this.ctx.currentTime;
      const src = this.ctx.createBufferSource();
      src.buffer = buf;
      const jitter = 1 + (Math.random() - 0.5) * 2 * rateJitter;
      src.playbackRate.value = Math.max(0.4, Math.min(2.5, rate * jitter));

      let tail = src;
      if (highpassHz > 0) {
        const hp = this.ctx.createBiquadFilter();
        hp.type = 'highpass';
        hp.frequency.value = Math.max(30, highpassHz);
        tail.connect(hp);
        tail = hp;
      }
      if (lowpassHz > 0) {
        const lp = this.ctx.createBiquadFilter();
        lp.type = 'lowpass';
        lp.frequency.value = Math.max(180, Math.min(18000, lowpassHz));
        lp.Q.value = 0.65;
        tail.connect(lp);
        tail = lp;
      }

      const g = this.ctx.createGain();
      g.gain.setValueAtTime(Math.max(0, gain), now);
      if (duration > 0) {
        const fadeStart = now + Math.max(0.015, duration - Math.min(0.12, duration * 0.3));
        g.gain.setValueAtTime(Math.max(0, gain), fadeStart);
        g.gain.exponentialRampToValueAtTime(0.001, now + duration);
        tail.connect(g);
        g.connect(this.panner);
        src.start(now, 0, duration + 0.03);
      } else {
        tail.connect(g);
        g.connect(this.panner);
        src.start(now);
      }
      return true;
    } catch {
      return false;
    }
  }

  setPanMode(mode) {
    this.panMode = mode;
    if (!this.panner || !this.masterGain) return;
    const now = this.ctx.currentTime;
    if (mode === 'mute') {
      this.masterGain.gain.setTargetAtTime(0, now, 0.04);
    } else {
      this.masterGain.gain.setTargetAtTime(0.55, now, 0.04);
      this.panner.pan?.setTargetAtTime(0, now, 0.04);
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
      this.propLfoGain?.gain.setTargetAtTime(0, now, 0.06);
      this.rocketGain?.gain.setTargetAtTime(0, now, 0.08);
      this.rocketRumbleGain?.gain.setTargetAtTime(0, now, 0.08);
      this.windGain.gain.setTargetAtTime(0, now, 0.08);
      this.buffetGain.gain.setTargetAtTime(0, now, 0.08);
      this.gearGain?.gain.setTargetAtTime(0, now, 0.05);
      this.gearNoiseGain?.gain.setTargetAtTime(0, now, 0.05);
      this.loopNodes.prop_engine_loop?.gain.gain.setTargetAtTime(0, now, 0.08);
      this.loopNodes.rocket_loop?.gain.gain.setTargetAtTime(0, now, 0.08);
      this.lastAlive = false;
      this.lastGearInTransit = false;
      return;
    }

    const throttle = Math.max(0, Math.min(1.28, selfState.throttle || 0));
    if (selfState.isRocket) {
      // Pure silent glider when throttle=0 or fuel empty; broadband roar under rocket thrust
      this.engineGain.gain.setTargetAtTime(0, now, 0.05);
      this.propLfoGain?.gain.setTargetAtTime(0, now, 0.05);
      this.loopNodes.prop_engine_loop?.gain.gain.setTargetAtTime(0, now, 0.05);
      const rThr = selfState.rocketFuelEmpty ? 0 : throttle;
      const rktLoop = this.loopNodes.rocket_loop;
      if (rktLoop) {
        this.rocketGain?.gain.setTargetAtTime(0, now, 0.06);
        this.rocketRumbleGain?.gain.setTargetAtTime(0, now, 0.06);
        rktLoop.src.playbackRate.setTargetAtTime(0.90 + rThr * 0.28, now, 0.06);
        rktLoop.filter.frequency.setTargetAtTime(2200 + rThr * 9800, now, 0.06);
        rktLoop.gain.gain.setTargetAtTime(rThr * 0.30 * this.engineScale, now, 0.06);
      } else {
        this.rocketFilter?.frequency.setTargetAtTime(220 + rThr * 680, now, 0.06);
        this.rocketGain?.gain.setTargetAtTime(rThr * 0.24 * this.engineScale, now, 0.06);
        this.rocketRumbleFilter?.frequency.setTargetAtTime(95 + rThr * 130, now, 0.06);
        this.rocketRumbleGain?.gain.setTargetAtTime(rThr * 0.30 * this.engineScale, now, 0.06);
      }
    } else {
      this.rocketGain?.gain.setTargetAtTime(0, now, 0.05);
      this.rocketRumbleGain?.gain.setTargetAtTime(0, now, 0.05);
      this.loopNodes.rocket_loop?.gain.gain.setTargetAtTime(0, now, 0.05);
      const rpmNorm = Math.max(0, Math.min(1.2, ((selfState.rpm || 1200) - 600) / 2200));
      const propLoop = this.loopNodes.prop_engine_loop;
      if (propLoop) {
        this.engineGain.gain.setTargetAtTime(0, now, 0.06);
        this.propLfoGain?.gain.setTargetAtTime(0, now, 0.06);
        const thr = Math.min(1.15, throttle);
        propLoop.src.playbackRate.setTargetAtTime(0.82 + rpmNorm * 0.40, now, 0.06);
        propLoop.filter.frequency.setTargetAtTime(1400 + thr * 3600, now, 0.07);
        propLoop.gain.gain.setTargetAtTime((0.15 + thr * 0.14) * this.engineScale, now, 0.06);
      } else {
        const baseFreq = 46 + rpmNorm * 68;
        this.engineOsc1.frequency.setTargetAtTime(baseFreq, now, 0.05);
        this.engineOsc2.frequency.setTargetAtTime(baseFreq * 0.5, now, 0.05);
        this.engineFilter.frequency.setTargetAtTime(170 + Math.min(1.12, throttle) * 320, now, 0.06);
        this.propLfo.frequency.setTargetAtTime(14 + rpmNorm * 22, now, 0.05);
        this.propLfoGain?.gain.setTargetAtTime(0.25, now, 0.06);
        this.engineGain.gain.setTargetAtTime((0.11 + Math.min(1.12, throttle) * 0.11) * this.engineScale, now, 0.06);
      }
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
    if (this._playSample('gear_clunk', {
      gain: locked ? 0.42 : 0.24,
      rate: locked ? 0.96 : 1.14,
      rateJitter: 0.04,
    })) {
      return;
    }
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

    if (this._playSample('mg_shot', {
      gain: isSelf ? 0.42 : 0.15,
      rate: isSelf ? 1.0 : 0.92,
      rateJitter: 0.05,
      lowpassHz: isSelf ? 0 : 5500,
    })) {
      return;
    }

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
    if (this._playSample(isSelfTarget ? 'hit_self' : 'hit_confirm', {
      gain: isSelfTarget ? 0.56 : 0.26,
      rate: 1.0,
      rateJitter: 0.06,
    })) {
      return;
    }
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

  playSignal(kind = 'go') {
    if (!this.unlocked || !this.ctx || !this.panner) return;
    const now = this.ctx.currentTime;
    const notes = kind === 'tick'
      ? [{ freq: 523.25, t: 0, dur: 0.07, gain: 0.12 }]
      : kind === 'takeoff'
      ? [
          { freq: 523.25, t: 0, dur: 0.12, gain: 0.14 },
          { freq: 783.99, t: 0.13, dur: 0.22, gain: 0.18 },
        ]
      : kind === 'fight'
        ? [
            { freq: 587.33, t: 0, dur: 0.09, gain: 0.14 },
            { freq: 783.99, t: 0.10, dur: 0.09, gain: 0.16 },
            { freq: 1046.5, t: 0.20, dur: 0.26, gain: 0.20 },
          ]
        : [
            { freq: 659.25, t: 0, dur: 0.08, gain: 0.12 },
            { freq: 987.77, t: 0.09, dur: 0.18, gain: 0.14 },
          ];

    for (const n of notes) {
      const start = now + n.t;
      const stop = start + n.dur;

      const oscTri = this.ctx.createOscillator();
      oscTri.type = 'triangle';
      oscTri.frequency.setValueAtTime(n.freq, start);

      const oscSin = this.ctx.createOscillator();
      oscSin.type = 'sine';
      oscSin.frequency.setValueAtTime(n.freq, start);

      const gTri = this.ctx.createGain();
      gTri.gain.setValueAtTime(0.0001, start);
      gTri.gain.linearRampToValueAtTime(n.gain * 0.45, start + 0.01);
      gTri.gain.exponentialRampToValueAtTime(0.0001, stop);

      const gSin = this.ctx.createGain();
      gSin.gain.setValueAtTime(0.0001, start);
      gSin.gain.linearRampToValueAtTime(n.gain * 0.75, start + 0.01);
      gSin.gain.exponentialRampToValueAtTime(0.0001, stop);

      oscTri.connect(gTri);
      gTri.connect(this.panner);
      oscSin.connect(gSin);
      gSin.connect(this.panner);

      oscTri.start(start);
      oscTri.stop(stop + 0.015);
      oscSin.start(start);
      oscSin.stop(stop + 0.015);
    }
  }

  playExplosion() {
    if (!this.unlocked || !this.ctx || !this.noiseBuffer) return;
    if (this._playSample('explosion', { gain: 0.78, rate: 1.0, rateJitter: 0.07 })) {
      return;
    }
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

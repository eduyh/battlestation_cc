// Hybrid real-audio + procedural WebAudio synthesizer for BATTLE STATION : TANK
// Loads compact real WW2 tank SFX samples (MP3 one-shots + sample-exact seamless WAV loops)
// with distance-scaled lowpass filtering, pitch jitter, speed/load modulation, and synth fallback.
const TANK_SFX_FILES = {
  cannon_ap: './sfx/tank/cannon_ap.mp3',
  cannon_he: './sfx/tank/cannon_he.mp3',
  reload_ready: './sfx/tank/reload_ready.mp3',
  hit_pen: './sfx/tank/hit_pen.mp3',
  ricochet: './sfx/tank/ricochet.mp3',
  explosion: './sfx/tank/explosion.mp3',
  collapse: './sfx/tank/collapse.mp3',
  smoke: './sfx/tank/smoke.mp3',
  engine_loop: './sfx/tank/engine_loop.wav',
  track_loop: './sfx/tank/track_loop.wav',
  turret_loop: './sfx/tank/turret_loop.wav',
};

export class TankAudio {
  constructor() {
    this.ctx = null;
    this.masterIn = null;
    this.masterGain = null;
    this.noiseBuf = null;
    this.muted = false;
    this._lastMgMs = 0;

    // Sample buffers & active seamless loop nodes
    this.buffers = new Map();
    this._samplesRequested = false;
    this.loopNodes = {
      engine_loop: null,
      track_loop: null,
      turret_loop: null,
    };

    // Continuous motion nodes (procedural fallback while samples decode)
    this.engineSubOsc = null;
    this.engineSubGain = null;
    this.engineOscA = null;
    this.engineOscB = null;
    this.engineFilter = null;
    this.engineMainGain = null;
    this.engineNoiseFilter = null;
    this.engineNoiseGain = null;

    this.trackFilter = null;
    this.trackLfo = null;
    this.trackLfoDepth = null;
    this.trackGain = null;

    this.turretOscA = null;
    this.turretOscB = null;
    this.turretFilter = null;
    this.turretGain = null;
  }

  _buildNoiseBuffer(ctx) {
    const len = ctx.sampleRate * 2;
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    return buf;
  }

  _makeLoopingNoise() {
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    src.loop = true;
    return src;
  }

  async unlock() {
    try {
      if (!this.ctx) {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (!AudioCtx) return false;
        const ctx = new AudioCtx();
        this.ctx = ctx;

        // Master compressor + gain to prevent clipping on overlapping cannons/explosions
        const comp = ctx.createDynamicsCompressor();
        comp.threshold.value = -14;
        comp.knee.value = 18;
        comp.ratio.value = 5;
        comp.attack.value = 0.005;
        comp.release.value = 0.16;

        this.masterGain = ctx.createGain();
        this.masterGain.gain.value = 0.85;
        comp.connect(this.masterGain).connect(ctx.destination);
        this.masterIn = comp;

        this.noiseBuf = this._buildNoiseBuffer(ctx);

        // --- Engine Layer 1: Sub-bass cylinder thump ---
        this.engineSubOsc = ctx.createOscillator();
        this.engineSubOsc.type = 'triangle';
        this.engineSubOsc.frequency.value = 26;
        const subFilter = ctx.createBiquadFilter();
        subFilter.type = 'lowpass';
        subFilter.frequency.value = 110;
        this.engineSubGain = ctx.createGain();
        this.engineSubGain.gain.value = 0;
        this.engineSubOsc.connect(subFilter).connect(this.engineSubGain).connect(this.masterIn);
        this.engineSubOsc.start();

        // --- Engine Layer 2: Detuned dual firing-order rumble ---
        this.engineOscA = ctx.createOscillator();
        this.engineOscB = ctx.createOscillator();
        this.engineOscA.type = 'sawtooth';
        this.engineOscB.type = 'sawtooth';
        this.engineOscA.frequency.value = 50;
        this.engineOscB.frequency.value = 50.6;
        this.engineFilter = ctx.createBiquadFilter();
        this.engineFilter.type = 'lowpass';
        this.engineFilter.frequency.value = 130;
        this.engineFilter.Q.value = 1.4;
        this.engineMainGain = ctx.createGain();
        this.engineMainGain.gain.value = 0;
        this.engineOscA.connect(this.engineFilter);
        this.engineOscB.connect(this.engineFilter);
        this.engineFilter.connect(this.engineMainGain).connect(this.masterIn);
        this.engineOscA.start();
        this.engineOscB.start();

        // --- Engine Layer 3: Exhaust chug texture ---
        const engNoise = this._makeLoopingNoise();
        this.engineNoiseFilter = ctx.createBiquadFilter();
        this.engineNoiseFilter.type = 'lowpass';
        this.engineNoiseFilter.frequency.value = 180;
        this.engineNoiseGain = ctx.createGain();
        this.engineNoiseGain.gain.value = 0;
        engNoise.connect(this.engineNoiseFilter).connect(this.engineNoiseGain).connect(this.masterIn);
        engNoise.start();

        // --- Track Clatter & Pivot Grind (LFO-pulsed bandpass noise) ---
        const trkNoise = this._makeLoopingNoise();
        this.trackFilter = ctx.createBiquadFilter();
        this.trackFilter.type = 'bandpass';
        this.trackFilter.frequency.value = 480;
        this.trackFilter.Q.value = 2.0;

        const trkMod = ctx.createGain();
        trkMod.gain.value = 0.68; // positive DC bias so LFO never inverts phase
        this.trackLfo = ctx.createOscillator();
        this.trackLfo.type = 'sine';
        this.trackLfo.frequency.value = 6;
        this.trackLfoDepth = ctx.createGain();
        this.trackLfoDepth.gain.value = 0.28;
        this.trackLfo.connect(this.trackLfoDepth).connect(trkMod.gain);
        this.trackLfo.start();

        this.trackGain = ctx.createGain();
        this.trackGain.gain.value = 0;
        trkNoise.connect(this.trackFilter).connect(trkMod).connect(this.trackGain).connect(this.masterIn);
        trkNoise.start();

        // --- Turret Traverse Motor Whir ---
        this.turretOscA = ctx.createOscillator();
        this.turretOscB = ctx.createOscillator();
        this.turretOscA.type = 'sawtooth';
        this.turretOscB.type = 'triangle';
        this.turretOscA.frequency.value = 92;
        this.turretOscB.frequency.value = 184;
        this.turretFilter = ctx.createBiquadFilter();
        this.turretFilter.type = 'bandpass';
        this.turretFilter.frequency.value = 230;
        this.turretFilter.Q.value = 2.6;
        this.turretGain = ctx.createGain();
        this.turretGain.gain.value = 0;
        this.turretOscA.connect(this.turretFilter);
        this.turretOscB.connect(this.turretFilter);
        this.turretFilter.connect(this.turretGain).connect(this.masterIn);
        this.turretOscA.start();
        this.turretOscB.start();
      }
      if (this.ctx.state === 'suspended') await this.ctx.resume();
      if (!this._samplesRequested && this.ctx) {
        this._samplesRequested = true;
        this._loadSamples();
      }
      return this.ctx.state === 'running';
    } catch {
      return false;
    }
  }

  _startLoopSample(key, buffer, initFilterHz = 1200) {
    if (!this.ctx || !this.masterIn || this.loopNodes[key]) return;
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
      src.connect(filter).connect(gain).connect(this.masterIn);
      src.start();
      this.loopNodes[key] = { src, filter, gain };
    } catch {
      // Fallback stays active silently
    }
  }

  async _loadSamples() {
    const entries = Object.entries(TANK_SFX_FILES);
    await Promise.allSettled(entries.map(async ([key, url]) => {
      try {
        const res = await fetch(url);
        if (!res.ok) return;
        const arr = await res.arrayBuffer();
        if (!this.ctx) return;
        const buf = await this.ctx.decodeAudioData(arr);
        this.buffers.set(key, buf);
        if (key === 'engine_loop') this._startLoopSample(key, buf, 700);
        else if (key === 'track_loop') this._startLoopSample(key, buf, 1800);
        else if (key === 'turret_loop') this._startLoopSample(key, buf, 1800);
      } catch {
        // Keep procedural synth fallback for this sound
      }
    }));
  }

  _playSample(key, {
    gain = 0.5,
    rate = 1.0,
    rateJitter = 0.04,
    lowpassHz = 0,
    highpassHz = 0,
    delay = 0,
    duration = 0,
    offset = 0,
  } = {}) {
    if (!this.ctx || this.muted || !this.masterIn) return false;
    const buf = this.buffers.get(key);
    if (!buf) return false;
    try {
      const now = this.ctx.currentTime + delay;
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
        const fadeStart = now + Math.max(0.02, duration - Math.min(0.18, duration * 0.3));
        g.gain.setValueAtTime(Math.max(0, gain), fadeStart);
        g.gain.exponentialRampToValueAtTime(0.001, now + duration);
        tail.connect(g).connect(this.masterIn);
        src.start(now, Math.max(0, offset), duration + 0.04);
      } else {
        tail.connect(g).connect(this.masterIn);
        src.start(now, Math.max(0, offset));
      }
      return true;
    } catch {
      return false;
    }
  }

  updateEngine(speedRatio = 0, alive = true) {
    this.updateMotion({ speedRatio, alive });
  }

  updateMotion(opts = {}) {
    if (!this.ctx || !this.engineMainGain) return;
    const {
      speedRatio = 0,
      throttleLoad = 0,
      alive = true,
      pivotTurning = false,
      turretMoving = false,
      engineDamaged = false,
      turretDamaged = false,
    } = opts;

    const now = this.ctx.currentTime;
    const sr = Math.max(0, Math.min(1, Math.abs(speedRatio)));
    const load = Math.max(0, Math.min(1, Math.abs(throttleLoad)));

    if (this.muted || !alive) {
      this.engineSubGain.gain.setTargetAtTime(0, now, 0.12);
      this.engineMainGain.gain.setTargetAtTime(0, now, 0.12);
      this.engineNoiseGain.gain.setTargetAtTime(0, now, 0.12);
      this.trackGain.gain.setTargetAtTime(0, now, 0.08);
      this.turretGain.gain.setTargetAtTime(0, now, 0.06);
      this.loopNodes.engine_loop?.gain.gain.setTargetAtTime(0, now, 0.12);
      this.loopNodes.track_loop?.gain.gain.setTargetAtTime(0, now, 0.08);
      this.loopNodes.turret_loop?.gain.gain.setTargetAtTime(0, now, 0.06);
      return;
    }

    // Noticeable irregular sputter when engine is damaged
    const sputter = engineDamaged
      ? 0.72 + 0.28 * Math.sin(now * 9.5) * Math.sin(now * 3.1)
      : 1.0;

    const rev = Math.min(1, sr * 0.72 + load * 0.34 + (pivotTurning ? 0.22 : 0));
    const engLoop = this.loopNodes.engine_loop;
    if (engLoop) {
      this.engineSubGain.gain.setTargetAtTime(0, now, 0.10);
      this.engineMainGain.gain.setTargetAtTime(0, now, 0.10);
      this.engineNoiseGain.gain.setTargetAtTime(0, now, 0.10);
      const rate = (0.76 + rev * 0.68) * (engineDamaged ? 0.88 : 1.0);
      engLoop.src.playbackRate.setTargetAtTime(rate, now, 0.09);
      engLoop.filter.frequency.setTargetAtTime(340 + rev * 2100, now, 0.10);
      engLoop.gain.gain.setTargetAtTime((0.16 + rev * 0.16) * sputter, now, 0.10);
    } else {
      const subFreq = (24 + rev * 28) * (engineDamaged ? 0.90 : 1.0);
      const mainFreq = (48 + rev * 56) * (engineDamaged ? 0.88 : 1.0);
      this.engineSubOsc.frequency.setTargetAtTime(subFreq, now, 0.08);
      this.engineOscA.frequency.setTargetAtTime(mainFreq, now, 0.08);
      this.engineOscB.frequency.setTargetAtTime(mainFreq * 1.012, now, 0.08);
      this.engineFilter.frequency.setTargetAtTime(115 + rev * 195, now, 0.09);
      this.engineNoiseFilter.frequency.setTargetAtTime(160 + rev * 180, now, 0.09);

      this.engineSubGain.gain.setTargetAtTime((0.052 + rev * 0.048) * sputter, now, 0.09);
      this.engineMainGain.gain.setTargetAtTime((0.036 + rev * 0.038) * sputter, now, 0.09);
      this.engineNoiseGain.gain.setTargetAtTime((0.020 + rev * 0.032) * sputter, now, 0.10);
    }

    // Metallic track clatter & heavier grind during zero-speed pivot turn
    const moving = sr >= 0.02 || pivotTurning;
    const trkLoop = this.loopNodes.track_loop;
    if (trkLoop) {
      this.trackGain.gain.setTargetAtTime(0, now, 0.08);
      const rate = pivotTurning ? 0.86 : (0.60 + sr * 0.96);
      trkLoop.src.playbackRate.setTargetAtTime(rate, now, 0.08);
      trkLoop.filter.frequency.setTargetAtTime(pivotTurning ? 1200 : (1400 + sr * 2200), now, 0.08);
      trkLoop.gain.gain.setTargetAtTime(moving ? (pivotTurning ? 0.22 : 0.05 + sr * 0.20) : 0, now, 0.07);
    } else {
      const tRate = pivotTurning ? 12.5 : 4.2 + sr * 17.5;
      const tFilterFreq = pivotTurning ? 340 : 440 + sr * 240;
      const tGain = moving ? (pivotTurning ? 0.058 : 0.012 + sr * 0.050) : 0;
      this.trackLfo.frequency.setTargetAtTime(tRate, now, 0.08);
      this.trackFilter.frequency.setTargetAtTime(tFilterFreq, now, 0.08);
      this.trackGain.gain.setTargetAtTime(tGain, now, 0.07);
    }

    // Electric/hydraulic turret traverse hum
    const turLoop = this.loopNodes.turret_loop;
    if (turLoop) {
      this.turretGain.gain.setTargetAtTime(0, now, 0.06);
      turLoop.src.playbackRate.setTargetAtTime(turretDamaged ? 0.72 : 1.0, now, 0.06);
      turLoop.filter.frequency.setTargetAtTime(turretDamaged ? 900 : 1800, now, 0.06);
      turLoop.gain.gain.setTargetAtTime(turretMoving ? (turretDamaged ? 0.14 : 0.10) : 0, now, 0.05);
    } else {
      const tMotorBase = turretDamaged ? 66 : 92;
      this.turretOscA.frequency.setTargetAtTime(tMotorBase, now, 0.06);
      this.turretOscB.frequency.setTargetAtTime(tMotorBase * 2, now, 0.06);
      this.turretFilter.frequency.setTargetAtTime(turretDamaged ? 175 : 230, now, 0.06);
      this.turretGain.gain.setTargetAtTime(turretMoving ? (turretDamaged ? 0.028 : 0.022) : 0, now, 0.05);
    }
  }

  _playNoiseBurst({
    delay = 0, duration = 0.25, gain = 0.2,
    filterType = 'lowpass', freqStart = 1200, freqEnd = 200, q = 1.0,
  }) {
    if (!this.ctx || !this.noiseBuf || !this.masterIn) return;
    const now = this.ctx.currentTime + delay;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    const filter = this.ctx.createBiquadFilter();
    filter.type = filterType;
    filter.Q.value = q;
    filter.frequency.setValueAtTime(Math.max(40, freqStart), now);
    if (freqEnd !== freqStart) {
      filter.frequency.exponentialRampToValueAtTime(Math.max(40, freqEnd), now + duration);
    }
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(gain, now + Math.min(0.012, duration * 0.15));
    g.gain.exponentialRampToValueAtTime(0.001, now + duration);
    src.connect(filter).connect(g).connect(this.masterIn);
    src.start(now, Math.random() * 1.1);
    src.stop(now + duration + 0.03);
  }

  playCannon(ammoType = 'ap', distanceScale = 1.0, isAutocannon = false) {
    if (!this.ctx || this.muted || !this.masterIn) return;
    const now = this.ctx.currentTime;
    const scale = Math.max(0.15, Math.min(1, distanceScale));
    const isHe = ammoType === 'he';

    if (isAutocannon) {
      const playedAuto = this._playSample(isHe ? 'cannon_he' : 'cannon_ap', {
        gain: 0.48 * scale,
        rate: 1.55,
        rateJitter: 0.06,
        duration: 0.24,
        lowpassHz: scale < 0.85 ? 1100 + scale * 9500 : 0,
      });
      if (playedAuto) return;
      this._playNoiseBurst({
        duration: 0.16,
        gain: 0.28 * scale,
        filterType: 'bandpass',
        freqStart: 1200,
        freqEnd: 420,
        q: 0.9,
      });
      return;
    }

    const played = this._playSample(isHe ? 'cannon_he' : 'cannon_ap', {
      gain: 0.78 * scale,
      rate: isHe ? 0.94 : 1.02,
      rateJitter: 0.05,
      lowpassHz: scale < 0.85 ? 900 + scale * 9500 : 0,
    });
    if (played) {
      // Subtle visceral sub-bass punch when firing our own cannon
      if (scale >= 0.9) {
        const sub = this.ctx.createOscillator();
        const sg = this.ctx.createGain();
        sub.type = 'sine';
        sub.frequency.setValueAtTime(110, now);
        sub.frequency.exponentialRampToValueAtTime(24, now + 0.28);
        sg.gain.setValueAtTime(0.22, now);
        sg.gain.exponentialRampToValueAtTime(0.001, now + 0.30);
        sub.connect(sg).connect(this.masterIn);
        sub.start(now);
        sub.stop(now + 0.32);
      }
      return;
    }

    // Layer 1: Sub-bass punch (procedural fallback)
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = isHe ? 'sine' : 'triangle';
    osc.frequency.setValueAtTime(isHe ? 120 : 145, now);
    osc.frequency.exponentialRampToValueAtTime(isHe ? 20 : 24, now + 0.42);
    g.gain.setValueAtTime(0.52 * scale, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.46);
    osc.connect(g).connect(this.masterIn);
    osc.start(now);
    osc.stop(now + 0.48);

    // Layer 2: Propellant lowpass roar
    this._playNoiseBurst({
      duration: 0.56,
      gain: 0.42 * scale,
      filterType: 'lowpass',
      freqStart: 1500 * scale + 350,
      freqEnd: 160,
      q: 0.9,
    });

    // Layer 3: Sharp muzzle crack (drops off faster with distance)
    this._playNoiseBurst({
      duration: 0.085,
      gain: 0.26 * scale * scale,
      filterType: 'bandpass',
      freqStart: 1250,
      freqEnd: 680,
      q: 1.1,
    });

    // Layer 4: Own-tank breech / brass shell-casing clink
    if (scale >= 0.9) {
      for (const [f, d, amp] of [[1480, 0.25, 0.055], [2240, 0.29, 0.038]]) {
        const ping = this.ctx.createOscillator();
        const pg = this.ctx.createGain();
        ping.type = 'sine';
        ping.frequency.setValueAtTime(f, now + d);
        ping.frequency.exponentialRampToValueAtTime(f * 0.94, now + d + 0.11);
        pg.gain.setValueAtTime(amp, now + d);
        pg.gain.exponentialRampToValueAtTime(0.001, now + d + 0.12);
        ping.connect(pg).connect(this.masterIn);
        ping.start(now + d);
        ping.stop(now + d + 0.13);
      }
    }
  }

  playReloadReady() {
    if (!this.ctx || this.muted || !this.masterIn) return;
    if (this._playSample('reload_ready', { gain: 0.36, rate: 1.0, rateJitter: 0.03 })) {
      return;
    }
    const now = this.ctx.currentTime;
    for (const [f, d, amp] of [[420, 0, 0.08], [1180, 0.06, 0.065]]) {
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(f, now + d);
      osc.frequency.exponentialRampToValueAtTime(f * 0.78, now + d + 0.08);
      g.gain.setValueAtTime(amp, now + d);
      g.gain.exponentialRampToValueAtTime(0.001, now + d + 0.09);
      osc.connect(g).connect(this.masterIn);
      osc.start(now + d);
      osc.stop(now + d + 0.10);
    }
  }

  playShift() {
    if (!this.ctx || this.muted || !this.masterIn) return;
    const now = this.ctx.currentTime;
    const thud = this.ctx.createOscillator();
    const tg = this.ctx.createGain();
    thud.type = 'triangle';
    thud.frequency.setValueAtTime(115, now);
    thud.frequency.exponentialRampToValueAtTime(52, now + 0.075);
    tg.gain.setValueAtTime(0.075, now);
    tg.gain.exponentialRampToValueAtTime(0.001, now + 0.085);
    thud.connect(tg).connect(this.masterIn);
    thud.start(now);
    thud.stop(now + 0.09);

    this._playNoiseBurst({
      duration: 0.04,
      gain: 0.06,
      filterType: 'bandpass',
      freqStart: 720,
      freqEnd: 480,
      q: 2.2,
    });
  }

  playMg() {
    if (!this.ctx || this.muted || !this.masterIn) return;
    const nowMs = performance.now();
    if (nowMs - this._lastMgMs < 95) return;
    this._lastMgMs = nowMs;
    const now = this.ctx.currentTime;

    // Keep coax MG intentionally crisp and quiet
    const osc = this.ctx.createOscillator();
    const filter = this.ctx.createBiquadFilter();
    const g = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(170, now);
    osc.frequency.exponentialRampToValueAtTime(52, now + 0.042);
    filter.type = 'lowpass';
    filter.frequency.value = 620;
    g.gain.setValueAtTime(0.030, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.048);
    osc.connect(filter).connect(g).connect(this.masterIn);
    osc.start(now);
    osc.stop(now + 0.052);

    this._playNoiseBurst({
      duration: 0.022,
      gain: 0.015,
      filterType: 'bandpass',
      freqStart: 1350,
      freqEnd: 900,
      q: 1.6,
    });
  }

  playRicochet() {
    if (!this.ctx || this.muted || !this.masterIn) return;
    if (this._playSample('ricochet', { gain: 0.50, rate: 1.0, rateJitter: 0.08 })) {
      return;
    }
    const now = this.ctx.currentTime;
    const o1 = this.ctx.createOscillator();
    const o2 = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o1.type = 'sine';
    o2.type = 'triangle';
    o1.frequency.setValueAtTime(2300, now);
    o1.frequency.exponentialRampToValueAtTime(620, now + 0.34);
    o2.frequency.setValueAtTime(3280, now);
    o2.frequency.exponentialRampToValueAtTime(920, now + 0.30);
    g.gain.setValueAtTime(0.18, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.36);
    o1.connect(g);
    o2.connect(g);
    g.connect(this.masterIn);
    o1.start(now);
    o2.start(now);
    o1.stop(now + 0.37);
    o2.stop(now + 0.33);

    this._playNoiseBurst({
      duration: 0.038,
      gain: 0.14,
      filterType: 'bandpass',
      freqStart: 2900,
      freqEnd: 1800,
      q: 4.0,
    });
  }

  playHit(isSelfHit = false) {
    if (!this.ctx || this.muted || !this.masterIn) return;
    if (this._playSample('hit_pen', {
      gain: isSelfHit ? 0.68 : 0.44,
      rate: isSelfHit ? 0.90 : 1.05,
      rateJitter: 0.06,
      lowpassHz: isSelfHit ? 0 : 4800,
    })) {
      return;
    }
    const now = this.ctx.currentTime;
    const thud = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    thud.type = 'sawtooth';
    thud.frequency.setValueAtTime(135, now);
    thud.frequency.exponentialRampToValueAtTime(32, now + 0.24);
    g.gain.setValueAtTime(0.28, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.26);
    thud.connect(g).connect(this.masterIn);
    thud.start(now);
    thud.stop(now + 0.27);

    this._playNoiseBurst({
      duration: 0.24,
      gain: 0.24,
      filterType: 'bandpass',
      freqStart: 950,
      freqEnd: 260,
      q: 1.4,
    });

    if (isSelfHit) {
      const ring = this.ctx.createOscillator();
      const rg = this.ctx.createGain();
      ring.type = 'sine';
      ring.frequency.setValueAtTime(540, now);
      ring.frequency.exponentialRampToValueAtTime(420, now + 0.18);
      rg.gain.setValueAtTime(0.09, now);
      rg.gain.exponentialRampToValueAtTime(0.001, now + 0.19);
      ring.connect(rg).connect(this.masterIn);
      ring.start(now);
      ring.stop(now + 0.20);
    }
  }

  playExplosion(distanceScale = 1.0) {
    if (!this.ctx || this.muted || !this.masterIn) return;
    const scale = Math.max(0.2, Math.min(1, distanceScale));
    if (this._playSample('explosion', {
      gain: 0.82 * scale,
      rate: 1.0,
      rateJitter: 0.06,
      lowpassHz: scale < 0.8 ? 850 + scale * 7500 : 0,
    })) {
      return;
    }
    const now = this.ctx.currentTime;

    const sub = this.ctx.createOscillator();
    const sg = this.ctx.createGain();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(92, now);
    sub.frequency.exponentialRampToValueAtTime(18, now + 0.85);
    sg.gain.setValueAtTime(0.55 * scale, now);
    sg.gain.exponentialRampToValueAtTime(0.001, now + 0.88);
    sub.connect(sg).connect(this.masterIn);
    sub.start(now);
    sub.stop(now + 0.90);

    this._playNoiseBurst({
      duration: 0.95,
      gain: 0.45 * scale,
      filterType: 'lowpass',
      freqStart: 1050,
      freqEnd: 110,
      q: 0.8,
    });

    // Secondary debris crackle
    this._playNoiseBurst({
      delay: 0.11,
      duration: 0.35,
      gain: 0.19 * scale,
      filterType: 'bandpass',
      freqStart: 650,
      freqEnd: 300,
      q: 1.5,
    });
  }

  playSmoke() {
    if (!this.ctx || this.muted || !this.masterIn) return;
    if (this._playSample('smoke', { gain: 0.42, rate: 1.0, rateJitter: 0.05 })) {
      return;
    }
    const now = this.ctx.currentTime;
    const pop = this.ctx.createOscillator();
    const pg = this.ctx.createGain();
    pop.type = 'triangle';
    pop.frequency.setValueAtTime(180, now);
    pop.frequency.exponentialRampToValueAtTime(60, now + 0.08);
    pg.gain.setValueAtTime(0.16, now);
    pg.gain.exponentialRampToValueAtTime(0.001, now + 0.09);
    pop.connect(pg).connect(this.masterIn);
    pop.start(now);
    pop.stop(now + 0.10);

    this._playNoiseBurst({
      delay: 0.04,
      duration: 0.65,
      gain: 0.11,
      filterType: 'highpass',
      freqStart: 1300,
      freqEnd: 650,
      q: 0.7,
    });
  }

  playTrackBreak() {
    if (!this.ctx || this.muted || !this.masterIn) return;
    if (this._playSample('hit_pen', { gain: 0.50, rate: 0.78, rateJitter: 0.05, duration: 0.75 })) {
      return;
    }
    const now = this.ctx.currentTime;
    const clunk = this.ctx.createOscillator();
    const cg = this.ctx.createGain();
    clunk.type = 'square';
    clunk.frequency.setValueAtTime(95, now);
    clunk.frequency.exponentialRampToValueAtTime(38, now + 0.24);
    cg.gain.setValueAtTime(0.14, now);
    cg.gain.exponentialRampToValueAtTime(0.001, now + 0.26);
    clunk.connect(cg).connect(this.masterIn);
    clunk.start(now);
    clunk.stop(now + 0.27);

    this._playNoiseBurst({
      duration: 0.26,
      gain: 0.20,
      filterType: 'bandpass',
      freqStart: 1150,
      freqEnd: 420,
      q: 2.0,
    });
  }

  playGroundImpact(isHe = false, distanceScale = 0.6) {
    if (!this.ctx || this.muted || !this.masterIn) return;
    const scale = Math.max(0.14, Math.min(1, distanceScale));
    if (this._playSample('explosion', {
      gain: (isHe ? 0.52 : 0.32) * scale,
      rate: isHe ? 1.08 : 1.35,
      rateJitter: 0.08,
      duration: isHe ? 1.4 : 0.85,
      lowpassHz: isHe ? 1600 : 1100,
    })) {
      return;
    }
    const now = this.ctx.currentTime;

    const thud = this.ctx.createOscillator();
    const tg = this.ctx.createGain();
    thud.type = 'sine';
    thud.frequency.setValueAtTime(isHe ? 95 : 115, now);
    thud.frequency.exponentialRampToValueAtTime(24, now + (isHe ? 0.36 : 0.24));
    tg.gain.setValueAtTime((isHe ? 0.34 : 0.22) * scale, now);
    tg.gain.exponentialRampToValueAtTime(0.001, now + (isHe ? 0.38 : 0.26));
    thud.connect(tg).connect(this.masterIn);
    thud.start(now);
    thud.stop(now + (isHe ? 0.40 : 0.28));

    this._playNoiseBurst({
      duration: isHe ? 0.48 : 0.32,
      gain: (isHe ? 0.32 : 0.20) * scale,
      filterType: 'lowpass',
      freqStart: isHe ? 950 : 720,
      freqEnd: 130,
      q: 0.9,
    });
  }

  playRepair() {
    if (!this.ctx || this.muted || !this.masterIn) return;
    const now = this.ctx.currentTime;
    for (const [f, t, d] of [[440, 0, 0.12], [587, 0.10, 0.14], [784, 0.21, 0.20]]) {
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(f, now + t);
      g.gain.setValueAtTime(0.12, now + t);
      g.gain.exponentialRampToValueAtTime(0.001, now + t + d);
      osc.connect(g).connect(this.masterIn);
      osc.start(now + t);
      osc.stop(now + t + d + 0.02);
    }
  }

  playBuildingHit(distanceScale = 0.8) {
    if (!this.ctx || this.muted || !this.masterIn) return;
    const scale = Math.max(0.14, Math.min(1, distanceScale));
    if (this._playSample('collapse', {
      gain: 0.42 * scale,
      rate: 1.32,
      rateJitter: 0.08,
      duration: 0.65,
      lowpassHz: 1100 + scale * 4500,
    })) {
      return;
    }
    const now = this.ctx.currentTime;
    const thud = this.ctx.createOscillator();
    const tg = this.ctx.createGain();
    thud.type = 'triangle';
    thud.frequency.setValueAtTime(108, now);
    thud.frequency.exponentialRampToValueAtTime(32, now + 0.22);
    tg.gain.setValueAtTime(0.24 * scale, now);
    tg.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
    thud.connect(tg).connect(this.masterIn);
    thud.start(now);
    thud.stop(now + 0.26);

    // Crisp brick / stone crackle
    this._playNoiseBurst({
      duration: 0.34,
      gain: 0.24 * scale,
      filterType: 'bandpass',
      freqStart: 1350,
      freqEnd: 280,
      q: 1.1,
    });
  }

  playBuildingCollapse(distanceScale = 0.9, isLarge = true) {
    if (!this.ctx || this.muted || !this.masterIn) return;
    const scale = Math.max(0.18, Math.min(1, distanceScale));
    if (this._playSample('collapse', {
      gain: (isLarge ? 0.72 : 0.44) * scale,
      rate: isLarge ? 0.95 : 1.25,
      rateJitter: 0.07,
      duration: isLarge ? 0 : 1.1,
      lowpassHz: scale < 0.8 ? 900 + scale * 7000 : 0,
    })) {
      return;
    }
    const now = this.ctx.currentTime;
    const dur = isLarge ? 1.25 : 0.62;

    // Deep structural boom
    const sub = this.ctx.createOscillator();
    const sg = this.ctx.createGain();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(isLarge ? 78 : 102, now);
    sub.frequency.exponentialRampToValueAtTime(20, now + dur * 0.72);
    sg.gain.setValueAtTime((isLarge ? 0.38 : 0.26) * scale, now);
    sg.gain.exponentialRampToValueAtTime(0.001, now + dur * 0.78);
    sub.connect(sg).connect(this.masterIn);
    sub.start(now);
    sub.stop(now + dur * 0.8);

    // Low crumbling rumble
    this._playNoiseBurst({
      duration: dur,
      gain: (isLarge ? 0.36 : 0.24) * scale,
      filterType: 'lowpass',
      freqStart: isLarge ? 620 : 880,
      freqEnd: 95,
      q: 0.8,
    });

    // Delayed cascading masonry debris crackle
    if (isLarge) {
      this._playNoiseBurst({
        delay: 0.14,
        duration: 0.82,
        gain: 0.22 * scale,
        filterType: 'bandpass',
        freqStart: 1450,
        freqEnd: 320,
        q: 1.0,
      });
      this._playNoiseBurst({
        delay: 0.42,
        duration: 0.58,
        gain: 0.14 * scale,
        filterType: 'bandpass',
        freqStart: 1100,
        freqEnd: 240,
        q: 1.2,
      });
    }
  }
}

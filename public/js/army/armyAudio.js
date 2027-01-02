// Hybrid real-sample + procedural WebAudio sound engine for BATTLE STATION : ARMY
// Loads trimmed MP3 SFX samples from ./sfx/army/ with distance attenuation, lowpass roll-off,
// pitch differentiation, master dynamics compressor, and instant procedural fallback.

const ARMY_SFX_FILES = Object.freeze({
  shot_garand: './sfx/army/shot_garand.mp3',
  shot_g43: './sfx/army/shot_g43.mp3',
  shot_thompson: './sfx/army/shot_thompson.mp3',
  shot_mp40: './sfx/army/shot_mp40.mp3',
  shot_sniper: './sfx/army/shot_sniper.mp3',
  shot_bar: './sfx/army/shot_bar.mp3',
  shot_mg34: './sfx/army/shot_mg34.mp3',
  garand_ping: './sfx/army/garand_ping.mp3',
  bolt_cycle: './sfx/army/bolt_cycle.mp3',
  reload: './sfx/army/reload.mp3',
  reload_mg: './sfx/army/reload_mg.mp3',
  mortar_call: './sfx/army/mortar_call.mp3',
  mortar_whistle: './sfx/army/mortar_whistle.mp3',
  mortar_explosion: './sfx/army/mortar_explosion.mp3',
  heavy_explosion: './sfx/army/heavy_explosion.mp3',
  hit_body: './sfx/army/hit_body.mp3',
  hit_head: './sfx/army/hit_head.mp3',
  hit_self: './sfx/army/hit_self.mp3',
  kill_confirm: './sfx/army/kill_confirm.mp3',
  cover_break: './sfx/army/cover_break.mp3',
  flag_capture_ally: './sfx/army/flag_capture_ally.mp3',
  flag_capture_enemy: './sfx/army/flag_capture_enemy.mp3',
  bino_toggle: './sfx/army/bino_toggle.mp3',
});

export class ArmyAudio {
  constructor() {
    this.ctx = null;
    this.noiseBuf = null;
    this.master = null;
    this.masterIn = null;
    this.deathFilter = null;
    this._deathMuffled = false;
    this.unlocked = false;
    this.buffers = new Map();
    this._rawBuffers = new Map();
    this._prefetchPromises = new Map();
    this._samplesRequested = false;
    this._samplesLoading = false;
    this._decodePromise = null;
    this._activeShotVoices = 0;
    this._maxShotVoices = 12;
    this._prefetchSamples();
  }

  _prefetchSamples() {
    if (typeof window === 'undefined' || typeof fetch !== 'function') return;
    for (const [key, url] of Object.entries(ARMY_SFX_FILES)) {
      if (this._prefetchPromises.has(key)) continue;
      const p = fetch(url)
        .then((res) => (res.ok ? res.arrayBuffer() : null))
        .then((arr) => {
          if (arr) this._rawBuffers.set(key, arr);
          return arr;
        })
        .catch(() => null);
      this._prefetchPromises.set(key, p);
    }
  }

  _shouldSkipFallback() {
    return Boolean(this._samplesLoading || !this._samplesRequested);
  }

  getSampleProgress() {
    return {
      loaded: this.buffers.size,
      total: Object.keys(ARMY_SFX_FILES).length,
      unlocked: this.unlocked,
    };
  }

  async unlock() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return false;
      this.ctx = new AC();
      const comp = this.ctx.createDynamicsCompressor();
      comp.threshold.value = -14;
      comp.knee.value = 18;
      comp.ratio.value = 4.5;
      comp.attack.value = 0.004;
      comp.release.value = 0.14;
      this.deathFilter = this.ctx.createBiquadFilter();
      this.deathFilter.type = 'lowpass';
      this.deathFilter.frequency.value = this._deathMuffled ? 520 : 20000;
      this.deathFilter.Q.value = 0.7;
      this.master = this.ctx.createGain();
      this.master.gain.value = this._deathMuffled ? 0.50 : 0.78;
      comp.connect(this.deathFilter);
      this.deathFilter.connect(this.master);
      this.master.connect(this.ctx.destination);
      this.masterIn = comp;

      const sr = this.ctx.sampleRate;
      const buf = this.ctx.createBuffer(1, sr * 1.0, sr);
      const data = buf.getChannelData(0);
      for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
      this.noiseBuf = buf;
    }
    if (this.ctx.state === 'suspended') {
      await this.ctx.resume().catch(() => {});
    }
    this.unlocked = this.ctx.state === 'running';
    if (this.unlocked) {
      const decodeP = this._decodeSamples();
      await Promise.race([
        decodeP,
        new Promise((r) => setTimeout(r, 350)),
      ]);
    }
    return this.unlocked;
  }

  setDeathMuffle(dead) {
    const on = Boolean(dead);
    if (on === this._deathMuffled) return;
    this._deathMuffled = on;
    if (!this.ctx || !this.deathFilter || !this.master) return;
    const now = this.ctx.currentTime;
    const fParam = this.deathFilter.frequency;
    const gParam = this.master.gain;
    fParam.cancelScheduledValues(now);
    fParam.setValueAtTime(Math.max(40, fParam.value), now);
    fParam.exponentialRampToValueAtTime(on ? 520 : 20000, now + (on ? 0.45 : 0.35));
    gParam.cancelScheduledValues(now);
    gParam.setValueAtTime(gParam.value, now);
    gParam.linearRampToValueAtTime(on ? 0.50 : 0.78, now + (on ? 0.60 : 0.35));
  }

  _decodeSamples() {
    if (this._decodePromise) return this._decodePromise;
    if (!this.ctx) return Promise.resolve();
    this._samplesRequested = true;
    this._samplesLoading = true;
    if (this._prefetchPromises.size === 0) {
      this._prefetchSamples();
    }
    const tasks = Object.keys(ARMY_SFX_FILES).map(async (key) => {
      try {
        const arr = this._rawBuffers.get(key) || (await this._prefetchPromises.get(key));
        if (!arr || !this.ctx) return;
        const decoded = await this.ctx.decodeAudioData(arr.slice(0));
        if (decoded) this.buffers.set(key, decoded);
      } catch {
        // Ignore individual decode failures so other samples still load
      }
    });
    this._decodePromise = Promise.all(tasks).finally(() => {
      this._samplesLoading = false;
    });
    return this._decodePromise;
  }

  _playSample(key, { gain = 1, rate = 1, delay = 0, lowpassHz = 0, jitter = 0, isShot = false } = {}) {
    if (!this.unlocked || !this.ctx || !this.masterIn) return false;
    const buf = this.buffers.get(key);
    if (!buf) return false;
    const t0 = this.ctx.currentTime + Math.max(0, delay);
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    const jit = jitter > 0 ? 1 + (Math.random() * 2 - 1) * jitter : 1;
    src.playbackRate.setValueAtTime(Math.max(0.25, rate * jit), t0);

    const g = this.ctx.createGain();
    const targetGain = Math.max(0.0001, gain);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.linearRampToValueAtTime(targetGain, t0 + 0.0015);
    if (lowpassHz > 0) {
      const filt = this.ctx.createBiquadFilter();
      filt.type = 'lowpass';
      filt.frequency.setValueAtTime(lowpassHz, t0);
      filt.Q.value = 0.7;
      src.connect(filt);
      filt.connect(g);
    } else {
      src.connect(g);
    }
    g.connect(this.masterIn);
    if (isShot) {
      this._activeShotVoices++;
      src.onended = () => {
        this._activeShotVoices = Math.max(0, this._activeShotVoices - 1);
      };
    }
    src.start(t0);
    return true;
  }

  _noiseBurst(dur, freq, q, gainVal, type = 'bandpass', delay = 0) {
    if (!this.unlocked || !this.ctx || !this.noiseBuf || !this.masterIn) return;
    const t0 = this.ctx.currentTime + delay;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    const filt = this.ctx.createBiquadFilter();
    filt.type = type;
    filt.frequency.setValueAtTime(freq, t0);
    filt.Q.value = q;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(gainVal, t0);
    g.gain.exponentialRampToValueAtTime(0.0008, t0 + dur);
    src.connect(filt);
    filt.connect(g);
    g.connect(this.masterIn);
    src.start(t0);
    src.stop(t0 + dur + 0.02);
  }

  _tone(freq0, freq1, dur, gainVal, type = 'triangle', delay = 0) {
    if (!this.unlocked || !this.ctx || !this.masterIn) return;
    const t0 = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(freq0, t0);
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, freq1), t0 + dur);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(gainVal, t0);
    g.gain.exponentialRampToValueAtTime(0.0008, t0 + dur);
    osc.connect(g);
    g.connect(this.masterIn);
    osc.start(t0);
    osc.stop(t0 + dur + 0.02);
  }

  playAirsoftShot(weaponId, distM = 0) {
    if (!this.unlocked || distM > 68) return;
    if (this._activeShotVoices >= this._maxShotVoices && distM >= 10) return;
    const atten = Math.max(0.06, 1 / (1 + distM * 0.065));
    const isSpring = weaponId === 'm1903' || weaponId === 'kar98k';
    if (isSpring) {
      this._tone(440, 145, 0.055, 0.20 * atten, 'triangle');
      this._noiseBurst(0.045, 2200, 1.3, 0.14 * atten, 'bandpass');
    } else if (weaponId === 'thompson' || weaponId === 'mp40') {
      this._tone(390, 140, 0.028, 0.14 * atten, 'triangle');
      this._noiseBurst(0.022, 2900, 1.6, 0.10 * atten, 'bandpass');
    } else {
      this._tone(weaponId === 'bar' || weaponId === 'mg34' ? 300 : 340, 115, 0.042, 0.17 * atten, 'triangle');
      this._noiseBurst(0.032, 2600, 1.5, 0.12 * atten, 'bandpass');
    }
  }

  playShot(weaponId, distM = 0) {
    if (!this.unlocked || distM > 115) return;
    if (this._activeShotVoices >= this._maxShotVoices && distM >= 12) return;
    const atten = Math.max(0.05, 1 / (1 + distM * 0.042));
    const lowpassHz = distM > 15 ? Math.max(1600, 12000 / (1 + (distM - 15) * 0.055)) : 0;

    let sampleKey = 'shot_garand';
    let baseRate = 1.0;
    let baseGain = 0.72;
    if (weaponId === 'm1903' || weaponId === 'kar98k') {
      sampleKey = 'shot_sniper';
      baseRate = weaponId === 'kar98k' ? 1.03 : 0.98;
      baseGain = 0.92;
    } else if (weaponId === 'bar') {
      sampleKey = 'shot_bar';
      baseRate = 0.93;
      baseGain = 0.80;
    } else if (weaponId === 'mg34') {
      sampleKey = 'shot_mg34';
      baseRate = 1.0;
      baseGain = 0.64;
    } else if (weaponId === 'thompson') {
      sampleKey = 'shot_thompson';
      baseRate = 0.90;
      baseGain = 0.66;
    } else if (weaponId === 'mp40') {
      sampleKey = 'shot_mp40';
      baseRate = 1.08;
      baseGain = 0.62;
    } else if (weaponId === 'g43') {
      sampleKey = 'shot_g43';
      baseRate = 1.04;
      baseGain = 0.72;
    }

    const played = this._playSample(sampleKey, {
      gain: baseGain * atten,
      rate: baseRate,
      lowpassHz,
      jitter: 0.03,
      isShot: true,
    });
    if (played) {
      if ((weaponId === 'm1903' || weaponId === 'kar98k') && distM < 12) {
        if (!this._playSample('bolt_cycle', { gain: 0.56 * atten, delay: 1.05 }) && !this._shouldSkipFallback()) {
          this._tone(780, 1080, 0.055, 0.05, 'triangle', 1.10);
          this._tone(1080, 620, 0.065, 0.05, 'triangle', 1.56);
        }
      }
      return;
    }

    if (this._shouldSkipFallback()) return;

    // Soft procedural fallback only when sample fetch/decode genuinely fails
    if (weaponId === 'm1903' || weaponId === 'kar98k') {
      this._noiseBurst(0.28, 1200, 0.7, 0.85 * atten, 'lowpass');
      this._tone(185, 42, 0.22, 0.5 * atten, 'triangle');
      if (distM < 8) {
        this._tone(780, 1080, 0.055, 0.05, 'triangle', 1.10);
        this._tone(1080, 620, 0.065, 0.05, 'triangle', 1.56);
      }
    } else if (weaponId === 'bar') {
      this._noiseBurst(0.20, 1100, 0.7, 0.74 * atten, 'lowpass');
      this._tone(155, 48, 0.17, 0.45 * atten, 'triangle');
    } else if (weaponId === 'mg34') {
      this._noiseBurst(0.09, 1300, 0.7, 0.52 * atten, 'lowpass');
      this._tone(210, 74, 0.08, 0.26 * atten, 'triangle');
    } else if (weaponId === 'thompson' || weaponId === 'mp40') {
      const f = weaponId === 'thompson' ? 1150 : 1320;
      this._noiseBurst(0.095, f, 0.7, 0.46 * atten, 'lowpass');
      this._tone(weaponId === 'thompson' ? 165 : 195, 68, 0.07, 0.24 * atten, 'triangle');
    } else {
      this._noiseBurst(0.18, weaponId === 'm1_garand' ? 1350 : 1220, 0.72, 0.68 * atten, 'lowpass');
      this._tone(220, 56, 0.14, 0.4 * atten, 'triangle');
    }
  }

  playGarandPing() {
    if (!this.unlocked) return;
    if (this._playSample('garand_ping', { gain: 0.95, delay: 0.03 })) return;
    if (this._shouldSkipFallback()) return;
    this._tone(2460, 2380, 0.48, 0.14, 'sine', 0.04);
    this._tone(3820, 3690, 0.32, 0.07, 'sine', 0.04);
  }

  playHit(headshot = false, killed = false) {
    if (!this.unlocked) return;
    if (headshot) {
      if (!this._playSample('hit_head', { gain: 0.85, jitter: 0.025 }) && !this._shouldSkipFallback()) {
        this._tone(1280, 1520, 0.08, 0.16, 'sine');
        this._tone(1820, 1480, 0.09, 0.10, 'triangle', 0.03);
      }
      // Avoid double-stacking identical hit_head / kill_confirm buffers on headshot kills
      return;
    }
    if (!this._playSample('hit_body', { gain: 1.65, jitter: 0.04 }) && !this._shouldSkipFallback()) {
      this._noiseBurst(0.05, 1100, 0.75, 0.22, 'lowpass');
    }
    if (killed) {
      if (!this._playSample('kill_confirm', { gain: 0.65, rate: 0.92, delay: 0.05 }) && !this._shouldSkipFallback()) {
        this._tone(620, 420, 0.13, 0.14, 'triangle', 0.06);
      }
    }
  }

  playHitSelf() {
    if (!this.unlocked) return;
    if (this._playSample('hit_self', { gain: 1.55, jitter: 0.03 })) return;
    if (this._shouldSkipFallback()) return;
    this._noiseBurst(0.14, 420, 0.8, 0.32, 'lowpass');
    this._tone(125, 48, 0.14, 0.26, 'triangle');
  }

  playBinoToggle(opening = true) {
    if (!this.unlocked) return;
    if (this._playSample('bino_toggle', { gain: 0.65, rate: opening ? 1.04 : 0.92 })) return;
    if (this._shouldSkipFallback()) return;
    this._noiseBurst(0.05, opening ? 1250 : 900, 0.7, 0.07, 'lowpass');
  }

  playReload(ping = false, weaponId = '') {
    if (!this.unlocked) return;
    if (ping) {
      this.playGarandPing();
      if (!this._playSample('reload', { gain: 0.68, delay: 0.25 }) && !this._shouldSkipFallback()) {
        this._tone(340, 520, 0.06, 0.06, 'triangle', 0.45);
      }
      return;
    }
    const key = (weaponId === 'bar' || weaponId === 'mg34') ? 'reload_mg' : 'reload';
    if (!this._playSample(key, { gain: 0.72 })) {
      if (this._shouldSkipFallback()) return;
      this._noiseBurst(0.08, 1200, 0.75, 0.12, 'lowpass', 0.08);
      this._tone(340, 520, 0.06, 0.06, 'triangle', 0.45);
    }
  }

  playCoverBreak(distM = 0) {
    if (!this.unlocked) return;
    const atten = Math.max(0.10, 1 / (1 + distM * 0.028));
    if (this._playSample('cover_break', { gain: 0.85 * atten, jitter: 0.04 })) return;
    if (this._shouldSkipFallback()) return;
    this._noiseBurst(0.32, 620, 0.8, 0.55 * atten, 'lowpass');
    this._tone(120, 42, 0.24, 0.35 * atten, 'triangle');
  }

  playFlagCapture(isFriendly) {
    if (!this.unlocked) return;
    const key = isFriendly ? 'flag_capture_ally' : 'flag_capture_enemy';
    const rate = isFriendly ? 1.0 : 0.84;
    if (this._playSample(key, { gain: 1.15, rate })) return;
    if (this._shouldSkipFallback()) return;
    if (isFriendly) {
      this._tone(523, 523, 0.16, 0.15, 'triangle', 0);
      this._tone(659, 659, 0.24, 0.16, 'triangle', 0.14);
    } else {
      this._tone(392, 392, 0.16, 0.14, 'triangle', 0);
      this._tone(311, 311, 0.26, 0.15, 'triangle', 0.14);
    }
  }

  playMortarCall() {
    if (!this.unlocked) return;
    if (this._playSample('mortar_call', { gain: 0.75 })) return;
    if (this._shouldSkipFallback()) return;
    this._tone(1040, 1280, 0.08, 0.12, 'sine', 0);
    this._tone(1320, 1180, 0.12, 0.10, 'sine', 0.11);
    this._noiseBurst(0.16, 1200, 0.7, 0.06, 'lowpass', 0.02);
  }

  playMortarWhistle(distM = 0) {
    if (!this.unlocked) return;
    const atten = Math.max(0.10, 1 / (1 + distM * 0.022));
    // 1.24s whistle sample played at natural pitch to end right as the shell detonates (warnSec = 1.25s)
    if (this._playSample('mortar_whistle', { gain: 0.85 * atten, rate: 1.0, jitter: 0.025 })) return;
    if (this._shouldSkipFallback()) return;
    this._tone(920, 310, 1.18, 0.20 * atten, 'sine', 0);
    this._noiseBurst(1.16, 1100, 0.75, 0.14 * atten, 'lowpass', 0.02);
  }

  playMortarExplosion(distM = 0) {
    if (!this.unlocked) return;
    const atten = Math.max(0.14, 1 / (1 + distM * 0.018));
    const lowpassHz = distM > 20 ? Math.max(950, 9500 / (1 + (distM - 20) * 0.04)) : 0;
    const played = this._playSample('mortar_explosion', { gain: 1.05 * atten, lowpassHz, jitter: 0.05 });
    if (played) {
      if (distM < 20) {
        this._playSample('heavy_explosion', { gain: 0.48 * atten, lowpassHz: 1800 });
      }
      return;
    }
    if (this._shouldSkipFallback()) return;
    this._noiseBurst(0.95, 360, 0.55, 1.0 * atten, 'lowpass');
    this._noiseBurst(0.55, 860, 0.75, 0.45 * atten, 'lowpass', 0.02);
    this._tone(98, 28, 0.62, 0.72 * atten, 'triangle', 0);
  }

  playTrenchDig(distM = 0, finished = false) {
    if (!this.unlocked || distM > 45) return;
    const atten = Math.max(0.08, 1 / (1 + distM * 0.055));
    if (finished) {
      this._noiseBurst(0.22, 540, 0.85, 0.36 * atten, 'lowpass', 0);
      this._tone(128, 48, 0.16, 0.28 * atten, 'triangle', 0);
      this._noiseBurst(0.18, 640, 0.85, 0.28 * atten, 'lowpass', 0.11);
      this._tone(142, 58, 0.14, 0.22 * atten, 'triangle', 0.11);
    } else {
      this._noiseBurst(0.16, 520, 0.85, 0.26 * atten, 'lowpass', 0);
      this._tone(140, 62, 0.13, 0.20 * atten, 'triangle', 0);
    }
  }

  playSandbagPlace(distM = 0, finished = false) {
    if (!this.unlocked || distM > 45) return;
    const atten = Math.max(0.08, 1 / (1 + distM * 0.055));
    if (finished) {
      this._noiseBurst(0.18, 420, 0.75, 0.42 * atten, 'lowpass', 0);
      this._tone(108, 44, 0.15, 0.32 * atten, 'triangle', 0);
      this._noiseBurst(0.14, 520, 0.80, 0.24 * atten, 'lowpass', 0.09);
    } else {
      this._noiseBurst(0.13, 460, 0.80, 0.28 * atten, 'lowpass', 0);
      this._tone(124, 54, 0.11, 0.22 * atten, 'triangle', 0);
    }
  }

  playSmokePop(distM = 0) {
    if (!this.unlocked || distM > 90) return;
    const atten = Math.max(0.06, 1 / (1 + distM * 0.045));
    this._tone(195, 72, 0.11, 0.24 * atten, 'triangle', 0);
    this._noiseBurst(0.52, 1180, 0.85, 0.30 * atten, 'bandpass', 0.04);
  }
}

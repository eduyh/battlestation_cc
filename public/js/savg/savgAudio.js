// Procedural WebAudio airsoft sound engine for BATTLE STATION : SAVG.
// AEG gear whine + piston pop, shotgun pump, suppressed sniper thump,
// plywood/metal/tire BB impacts, HIT! chime, and round airhorn buzzer.

export class SavgAudio {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.noiseBuf = null;
    this.unlocked = false;
  }

  async unlock() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return false;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = 0.72;
      const comp = this.ctx.createDynamicsCompressor();
      comp.threshold.value = -14;
      comp.ratio.value = 4;
      this.master.connect(comp);
      comp.connect(this.ctx.destination);

      const sr = this.ctx.sampleRate;
      const buf = this.ctx.createBuffer(1, sr * 0.4, sr);
      const data = buf.getChannelData(0);
      for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
      this.noiseBuf = buf;
    }
    if (this.ctx.state === 'suspended') {
      await this.ctx.resume().catch(() => {});
    }
    this.unlocked = this.ctx.state === 'running';
    return this.unlocked;
  }

  _distGain(dist = 0, maxDist = 42) {
    if (dist <= 1) return 1;
    if (dist >= maxDist) return 0;
    const t = 1 - dist / maxDist;
    return t * t;
  }

  playShot(weaponId = 'm4', dist = 0) {
    if (!this.unlocked || !this.ctx || !this.master) return;
    const vol = this._distGain(dist, weaponId === 'vsr10' ? 28 : 44);
    if (vol < 0.03) return;
    const t0 = this.ctx.currentTime;

    if (weaponId === 'vsr10') {
      // Quiet suppressed air-puff thump + bolt rack
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(160, t0);
      osc.frequency.exponentialRampToValueAtTime(52, t0 + 0.075);
      g.gain.setValueAtTime(0.32 * vol, t0);
      g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.09);
      osc.connect(g); g.connect(this.master);
      osc.start(t0); osc.stop(t0 + 0.1);
      if (dist < 4) this._playNoise(0.06, 950, 0.10 * vol, t0 + 0.24);
      return;
    }

    if (weaponId === 'm870') {
      // Punchy air-pop + pump clack
      this._playNoise(0.09, 1300, 0.36 * vol, t0);
      if (dist < 8) {
        this._playNoise(0.05, 1900, 0.18 * vol, t0 + 0.22);
        this._playNoise(0.05, 1400, 0.18 * vol, t0 + 0.31);
      }
      return;
    }

    // AEG electric whine + snappy piston pop (M4 / MP5)
    const pitch = weaponId === 'mp5' ? 620 : 510;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(pitch * 0.85, t0);
    osc.frequency.exponentialRampToValueAtTime(pitch * 1.35, t0 + 0.025);
    osc.frequency.exponentialRampToValueAtTime(110, t0 + 0.065);
    g.gain.setValueAtTime(0.11 * vol, t0);
    g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.07);
    osc.connect(g); g.connect(this.master);
    osc.start(t0); osc.stop(t0 + 0.075);

    this._playNoise(0.045, weaponId === 'mp5' ? 2100 : 1750, 0.22 * vol, t0 + 0.01);
  }

  playImpact(surface = 'wood', dist = 0) {
    if (!this.unlocked || !this.ctx || !this.master) return;
    const vol = this._distGain(dist, 30);
    if (vol < 0.04) return;
    const t0 = this.ctx.currentTime;

    if (surface === 'metal') {
      // Hollow 200L steel drum clank!
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(520, t0);
      osc.frequency.exponentialRampToValueAtTime(210, t0 + 0.16);
      g.gain.setValueAtTime(0.24 * vol, t0);
      g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.18);
      osc.connect(g); g.connect(this.master);
      osc.start(t0); osc.stop(t0 + 0.2);
    } else if (surface === 'rubber') {
      this._playNoise(0.04, 420, 0.16 * vol, t0);
    } else {
      // Crisp plywood knock
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'square';
      osc.frequency.setValueAtTime(340, t0);
      osc.frequency.exponentialRampToValueAtTime(140, t0 + 0.035);
      g.gain.setValueAtTime(0.11 * vol, t0);
      g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.04);
      osc.connect(g); g.connect(this.master);
      osc.start(t0); osc.stop(t0 + 0.045);
    }
  }

  playHitConfirm(isSelf = false) {
    if (!this.unlocked || !this.ctx || !this.master) return;
    const t0 = this.ctx.currentTime;
    const freqs = isSelf ? [440, 290] : [880, 1180];
    freqs.forEach((f, i) => {
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = isSelf ? 'sawtooth' : 'sine';
      osc.frequency.setValueAtTime(f, t0 + i * 0.06);
      g.gain.setValueAtTime(isSelf ? 0.16 : 0.2, t0 + i * 0.06);
      g.gain.exponentialRampToValueAtTime(0.001, t0 + i * 0.06 + 0.14);
      osc.connect(g); g.connect(this.master);
      osc.start(t0 + i * 0.06); osc.stop(t0 + i * 0.06 + 0.15);
    });
  }

  playBuzzer(isRoundStart = true) {
    if (!this.unlocked || !this.ctx || !this.master) return;
    const t0 = this.ctx.currentTime;
    const dur = isRoundStart ? 0.28 : 0.55;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(isRoundStart ? 520 : 392, t0);
    g.gain.setValueAtTime(0.14, t0);
    g.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
    osc.connect(g); g.connect(this.master);
    osc.start(t0); osc.stop(t0 + dur + 0.02);
  }

  playReload() {
    if (!this.unlocked || !this.ctx || !this.master) return;
    const t0 = this.ctx.currentTime;
    this._playNoise(0.05, 1600, 0.12, t0);
    this._playNoise(0.05, 1200, 0.14, t0 + 0.35);
    this._playNoise(0.06, 1800, 0.12, t0 + 0.72);
  }

  _playNoise(dur, freqHz, gainVal, startTime) {
    if (!this.noiseBuf || !this.ctx || !this.master) return;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    const filt = this.ctx.createBiquadFilter();
    filt.type = 'bandpass';
    filt.frequency.setValueAtTime(freqHz, startTime);
    filt.Q.value = 1.2;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(Math.max(0.0001, gainVal), startTime);
    g.gain.exponentialRampToValueAtTime(0.0001, startTime + dur);
    src.connect(filt); filt.connect(g); g.connect(this.master);
    src.start(startTime); src.stop(startTime + dur + 0.02);
  }
}

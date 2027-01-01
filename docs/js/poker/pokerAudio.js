// Procedural WebAudio SFX for BATTLE STATION : POKER (WW2 bunker card table)
export class PokerAudio {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.unlocked = false;
    this.muted = false;
    this._noise = null;
  }

  async unlock() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return false;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.muted ? 0 : 0.4;
      this.master.connect(this.ctx.destination);
      const len = Math.floor(this.ctx.sampleRate * 0.4);
      this._noise = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const data = this._noise.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    }
    if (this.ctx.state === 'suspended') {
      await this.ctx.resume().catch(() => {});
    }
    this.unlocked = this.ctx.state === 'running';
    return this.unlocked;
  }

  setMuted(m) {
    this.muted = Boolean(m);
    if (this.master) this.master.gain.value = this.muted ? 0 : 0.4;
  }

  _burst(freq, q, dur, vol, delay = 0) {
    if (!this.unlocked || this.muted || !this._noise) return;
    const t = this.ctx.currentTime + delay;
    const ns = this.ctx.createBufferSource();
    ns.buffer = this._noise;
    const f = this.ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.setValueAtTime(freq, t);
    f.Q.setValueAtTime(q, t);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    ns.connect(f);
    f.connect(g);
    g.connect(this.master);
    ns.start(t);
    ns.stop(t + dur + 0.02);
  }

  playShuffle() {
    for (let i = 0; i < 6; i++) {
      this._burst(1800 + i * 260, 2.2, 0.055, 0.25, i * 0.045);
    }
  }

  playCardDeal() {
    this._burst(2600, 3.0, 0.06, 0.3);
  }

  playCardFlip() {
    this._burst(3200, 2.5, 0.075, 0.36);
  }

  playChipBet(heavy = false) {
    if (!this.unlocked || this.muted) return;
    const count = heavy ? 3 : 2;
    for (let i = 0; i < count; i++) {
      const t = this.ctx.currentTime + i * 0.05;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(heavy ? 1950 + i * 280 : 2350 + i * 190, t);
      osc.frequency.exponentialRampToValueAtTime(980, t + 0.04);
      g.gain.setValueAtTime(heavy ? 0.22 : 0.16, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.048);
      osc.connect(g);
      g.connect(this.master);
      osc.start(t);
      osc.stop(t + 0.06);
    }
  }

  playCheckKnock() {
    if (!this.unlocked || this.muted) return;
    for (let i = 0; i < 2; i++) {
      const t = this.ctx.currentTime + i * 0.11;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(165 - i * 12, t);
      osc.frequency.exponentialRampToValueAtTime(65, t + 0.07);
      g.gain.setValueAtTime(0.32, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.09);
      osc.connect(g);
      g.connect(this.master);
      osc.start(t);
      osc.stop(t + 0.1);
    }
  }

  playFoldSwoosh() {
    this._burst(900, 1.2, 0.14, 0.24);
  }

  playTurnChime() {
    if (!this.unlocked || this.muted) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(523, t);
    osc.frequency.setValueAtTime(659, t + 0.08);
    g.gain.setValueAtTime(0.11, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.25);
    osc.connect(g);
    g.connect(this.master);
    osc.start(t);
    osc.stop(t + 0.26);
  }

  playWinFanfare() {
    if (!this.unlocked || this.muted) return;
    const notes = [392, 494, 587, 784];
    notes.forEach((freq, i) => {
      const t = this.ctx.currentTime + i * 0.09;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, t);
      g.gain.setValueAtTime(0.16, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.35);
      osc.connect(g);
      g.connect(this.master);
      osc.start(t);
      osc.stop(t + 0.36);
    });
  }

  dispose() {
    if (this.ctx) {
      try {
        this.ctx.close();
      } catch {
        // ignore close error on unload
      }
    }
    this.ctx = null;
    this.master = null;
    this._noise = null;
    this.unlocked = false;
  }
}

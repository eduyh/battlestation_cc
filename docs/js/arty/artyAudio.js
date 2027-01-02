// Procedural WebAudio synthesizer for BATTLE STATION : ARTY (WW2 Field Artillery)
export class ArtyAudio {
  constructor() {
    this.ctx = null;
    this.unlocked = false;
    this.master = null;
    this._noiseBuf = null;
  }

  async unlock() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return false;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = 0.42;
      this.master.connect(this.ctx.destination);

      const len = Math.floor(this.ctx.sampleRate * 1.4);
      this._noiseBuf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const data = this._noiseBuf.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    }
    if (this.ctx.state === 'suspended') {
      await this.ctx.resume().catch(() => {});
    }
    this.unlocked = this.ctx.state === 'running';
    return this.unlocked;
  }

  playGunFire(isDirect = false) {
    if (!this.unlocked) return;
    const t = this.ctx.currentTime;
    // Deep cannon thump
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(isDirect ? 170 : 125, t);
    osc.frequency.exponentialRampToValueAtTime(28, t + (isDirect ? 0.28 : 0.48));
    g.gain.setValueAtTime(isDirect ? 0.55 : 0.68, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + (isDirect ? 0.34 : 0.56));
    osc.connect(g);
    g.connect(this.master);
    osc.start(t);
    osc.stop(t + 0.6);

    // Muzzle blast crack
    const ns = this.ctx.createBufferSource();
    ns.buffer = this._noiseBuf;
    const filt = this.ctx.createBiquadFilter();
    filt.type = 'lowpass';
    filt.frequency.setValueAtTime(isDirect ? 1900 : 1150, t);
    filt.frequency.exponentialRampToValueAtTime(140, t + 0.65);
    const ng = this.ctx.createGain();
    ng.gain.setValueAtTime(0.62, t);
    ng.gain.exponentialRampToValueAtTime(0.001, t + 0.72);
    ns.connect(filt);
    filt.connect(ng);
    ng.connect(this.master);
    ns.start(t);
    ns.stop(t + 0.75);
  }

  playShellWhistle() {
    if (!this.unlocked) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(920, t);
    osc.frequency.exponentialRampToValueAtTime(340, t + 0.75);
    g.gain.setValueAtTime(0.001, t);
    g.gain.linearRampToValueAtTime(0.075, t + 0.35);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.8);
    osc.connect(g);
    g.connect(this.master);
    osc.start(t);
    osc.stop(t + 0.85);
  }

  playImpact(ammoId = 'he', dist = 200) {
    if (!this.unlocked) return;
    const t = this.ctx.currentTime;
    const vol = Math.max(0.16, Math.min(0.85, 1 - dist / 950));
    const heavy = ammoId === 'he';

    const osc = this.ctx.createOscillator();
    const og = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(heavy ? 88 : 110, t);
    osc.frequency.exponentialRampToValueAtTime(22, t + (heavy ? 0.85 : 0.45));
    og.gain.setValueAtTime(0.65 * vol, t);
    og.gain.exponentialRampToValueAtTime(0.001, t + (heavy ? 0.92 : 0.5));
    osc.connect(og);
    og.connect(this.master);
    osc.start(t);
    osc.stop(t + 0.95);

    const ns = this.ctx.createBufferSource();
    ns.buffer = this._noiseBuf;
    const filt = this.ctx.createBiquadFilter();
    filt.type = 'lowpass';
    filt.frequency.setValueAtTime(heavy ? 1200 : 1650, t);
    filt.frequency.exponentialRampToValueAtTime(110, t + 0.95);
    const ng = this.ctx.createGain();
    ng.gain.setValueAtTime((heavy ? 0.72 : 0.5) * vol, t);
    ng.gain.exponentialRampToValueAtTime(0.001, t + (heavy ? 1.1 : 0.58));
    ns.connect(filt);
    filt.connect(ng);
    ng.connect(this.master);
    ns.start(t);
    ns.stop(t + 1.15);
  }

  playDirectClang() {
    if (!this.unlocked) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'square';
    osc.frequency.setValueAtTime(760, t);
    osc.frequency.exponentialRampToValueAtTime(280, t + 0.22);
    g.gain.setValueAtTime(0.18, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.25);
    osc.connect(g);
    g.connect(this.master);
    osc.start(t);
    osc.stop(t + 0.28);
  }

  playDialClick() {
    if (!this.unlocked) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(520, t);
    osc.frequency.exponentialRampToValueAtTime(260, t + 0.03);
    g.gain.setValueAtTime(0.06, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.035);
    osc.connect(g);
    g.connect(this.master);
    osc.start(t);
    osc.stop(t + 0.04);
  }

  playLoadStart() {
    if (!this.unlocked) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(240, t);
    osc.frequency.exponentialRampToValueAtTime(130, t + 0.09);
    g.gain.setValueAtTime(0.11, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.12);
    osc.connect(g);
    g.connect(this.master);
    osc.start(t);
    osc.stop(t + 0.13);

    const ns = this.ctx.createBufferSource();
    ns.buffer = this._noiseBuf;
    const filt = this.ctx.createBiquadFilter();
    filt.type = 'bandpass';
    filt.frequency.setValueAtTime(1400, t);
    filt.Q.setValueAtTime(1.8, t);
    const ng = this.ctx.createGain();
    ng.gain.setValueAtTime(0.09, t);
    ng.gain.exponentialRampToValueAtTime(0.001, t + 0.11);
    ns.connect(filt);
    filt.connect(ng);
    ng.connect(this.master);
    ns.start(t);
    ns.stop(t + 0.12);
  }

  playBreechReady() {
    if (!this.unlocked) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(420, t);
    osc.frequency.exponentialRampToValueAtTime(640, t + 0.08);
    g.gain.setValueAtTime(0.09, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.14);
    osc.connect(g);
    g.connect(this.master);
    osc.start(t);
    osc.stop(t + 0.16);
  }
}

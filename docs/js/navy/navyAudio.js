// Procedural WebAudio synthesizer for BATTLE STATION : NAVY prototype

export class NavyAudio {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.ambGain = null;
    this.ambFilter = null;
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
      this.master.connect(this.ctx.destination);

      const sr = this.ctx.sampleRate;
      const buf = this.ctx.createBuffer(1, sr * 2.0, sr);
      const data = buf.getChannelData(0);
      for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
      this.noiseBuf = buf;

      // Subtle continuous ocean / hydrophone ambiance
      const ambSrc = this.ctx.createBufferSource();
      ambSrc.buffer = buf;
      ambSrc.loop = true;
      this.ambFilter = this.ctx.createBiquadFilter();
      this.ambFilter.type = 'lowpass';
      this.ambFilter.frequency.value = 420;
      this.ambGain = this.ctx.createGain();
      this.ambGain.gain.value = 0.04;
      ambSrc.connect(this.ambFilter);
      this.ambFilter.connect(this.ambGain);
      this.ambGain.connect(this.master);
      ambSrc.start();
    }
    if (this.ctx.state === 'suspended') {
      await this.ctx.resume().catch(() => {});
    }
    this.unlocked = this.ctx.state === 'running';
    return this.unlocked;
  }

  updateAmbiance(submerged = false, speedFrac = 0.2) {
    if (!this.unlocked || !this.ctx || !this.ambFilter || !this.ambGain) return;
    const now = this.ctx.currentTime;
    const freq = submerged ? 190 + speedFrac * 160 : 520 + speedFrac * 420;
    const gain = submerged ? 0.055 + speedFrac * 0.045 : 0.035 + speedFrac * 0.03;
    this.ambFilter.frequency.setTargetAtTime(freq, now, 0.25);
    this.ambGain.gain.setTargetAtTime(gain, now, 0.25);
  }

  playSonarPing(isReturn = false) {
    if (!this.unlocked || !this.ctx) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    const baseF = isReturn ? 1480 : 1220;
    osc.frequency.setValueAtTime(baseF, now);
    osc.frequency.exponentialRampToValueAtTime(baseF * 0.985, now + (isReturn ? 0.55 : 0.95));
    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(isReturn ? 0.14 : 0.22, now + 0.015);
    g.gain.exponentialRampToValueAtTime(0.0001, now + (isReturn ? 0.58 : 1.05));
    osc.connect(g);
    g.connect(this.master);
    osc.start(now);
    osc.stop(now + 1.1);
  }

  playTorpedoLaunch() {
    if (!this.unlocked || !this.ctx || !this.noiseBuf) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    const flt = this.ctx.createBiquadFilter();
    flt.type = 'bandpass';
    flt.frequency.setValueAtTime(520, now);
    flt.frequency.exponentialRampToValueAtTime(1400, now + 0.45);
    flt.Q.value = 1.6;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.24, now + 0.06);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.65);
    src.connect(flt);
    flt.connect(g);
    g.connect(this.master);
    src.start(now);
    src.stop(now + 0.7);
  }

  playDepthChargeDrop() {
    if (!this.unlocked || !this.ctx) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(220, now);
    osc.frequency.exponentialRampToValueAtTime(88, now + 0.18);
    g.gain.setValueAtTime(0.18, now);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.22);
    osc.connect(g);
    g.connect(this.master);
    osc.start(now);
    osc.stop(now + 0.24);
  }

  playUnderwaterBlast(distM = 80, isTorpedo = false) {
    if (!this.unlocked || !this.ctx || !this.noiseBuf) return;
    const atten = Math.max(0.18, Math.min(1, 1 - distM / 800));
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    const flt = this.ctx.createBiquadFilter();
    flt.type = 'lowpass';
    flt.frequency.setValueAtTime(isTorpedo ? 680 : 480, now);
    flt.frequency.exponentialRampToValueAtTime(65, now + 1.15);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime((isTorpedo ? 0.42 : 0.36) * atten, now + 0.03);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 1.35);
    src.connect(flt);
    flt.connect(g);
    g.connect(this.master);
    src.start(now);
    src.stop(now + 1.4);
  }

  playDiveValve() {
    if (!this.unlocked || !this.ctx || !this.noiseBuf) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    const flt = this.ctx.createBiquadFilter();
    flt.type = 'highpass';
    flt.frequency.value = 900;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.09, now + 0.04);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.38);
    src.connect(flt);
    flt.connect(g);
    g.connect(this.master);
    src.start(now);
    src.stop(now + 0.42);
  }

  playDecoyDrop() {
    if (!this.unlocked || !this.ctx) return;
    const now = this.ctx.currentTime;
    for (let i = 0; i < 3; i++) {
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(660 + i * 190, now + i * 0.09);
      g.gain.setValueAtTime(0.001, now + i * 0.09);
      g.gain.linearRampToValueAtTime(0.11, now + i * 0.09 + 0.015);
      g.gain.exponentialRampToValueAtTime(0.0001, now + i * 0.09 + 0.12);
      osc.connect(g);
      g.connect(this.master);
      osc.start(now + i * 0.09);
      osc.stop(now + i * 0.09 + 0.14);
    }
  }

  playHullSink() {
    if (!this.unlocked || !this.ctx) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(110, now);
    osc.frequency.exponentialRampToValueAtTime(34, now + 1.3);
    const flt = this.ctx.createBiquadFilter();
    flt.type = 'lowpass';
    flt.frequency.value = 260;
    g.gain.setValueAtTime(0.16, now);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 1.4);
    osc.connect(flt);
    flt.connect(g);
    g.connect(this.master);
    osc.start(now);
    osc.stop(now + 1.45);
  }
}

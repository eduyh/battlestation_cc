// Procedural WebAudio modern jet sound engine for BATTLE STATION : JET.
// Continuous turbine & afterburner roar, IR seeker growl -> steady lock tone,
// RWR radar lock beep & missile launch klaxon, M61 Vulcan BRRRT, missile ignition, flares/chaff, explosions.

export class JetAudio {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.noiseBuf = null;
    this.engGain = null;
    this.engFilt = null;
    this.unlocked = false;
    this._rwrBeepTimer = 0;
  }

  async unlock() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return false;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = 0.65;
      this.master.connect(this.ctx.destination);

      const sr = this.ctx.sampleRate;
      const buf = this.ctx.createBuffer(1, sr * 1.2, sr);
      const data = buf.getChannelData(0);
      for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
      this.noiseBuf = buf;

      // Continuous turbine roar
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuf;
      src.loop = true;
      this.engFilt = this.ctx.createBiquadFilter();
      this.engFilt.type = 'lowpass';
      this.engFilt.frequency.value = 280;
      this.engGain = this.ctx.createGain();
      this.engGain.gain.value = 0.0;
      src.connect(this.engFilt);
      this.engFilt.connect(this.engGain);
      this.engGain.connect(this.master);
      src.start();
    }
    if (this.ctx.state === 'suspended') await this.ctx.resume().catch(() => {});
    this.unlocked = this.ctx.state === 'running';
    return this.unlocked;
  }

  updateContinuous(focus, dt = 1 / 60) {
    if (!this.unlocked || !this.ctx || !focus) return;
    const t = this.ctx.currentTime;
    const targetGain = focus.alive ? (0.06 + focus.throttle * 0.14 + (focus.afterburner ? 0.12 : 0)) : 0;
    const targetFreq = 180 + focus.throttle * 420 + (focus.afterburner ? 650 : 0);
    this.engGain.gain.setTargetAtTime(targetGain, t, 0.08);
    this.engFilt.frequency.setTargetAtTime(targetFreq, t, 0.08);

    // RWR missile klaxon / radar lock beep
    this._rwrBeepTimer -= dt;
    if (focus.alive && this._rwrBeepTimer <= 0) {
      const hasMsl = (focus.rwrContacts || []).some((c) => c.threat === 'missile');
      const hasLock = (focus.rwrContacts || []).some((c) => c.threat === 'lock');
      if (hasMsl) {
        this._beep(1480, 0.09, 0.16);
        this._rwrBeepTimer = 0.22;
      } else if (hasLock) {
        this._beep(920, 0.06, 0.09);
        this._rwrBeepTimer = 0.55;
      } else if (focus.lockedTargetId) {
        this._beep(1180, 0.05, 0.05);
        this._rwrBeepTimer = 0.18;
      }
    }
  }

  _beep(freq, dur, gain) {
    if (!this.unlocked || !this.ctx || !this.master) return;
    const t0 = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'square';
    osc.frequency.setValueAtTime(freq, t0);
    g.gain.setValueAtTime(gain, t0);
    g.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
    osc.connect(g); g.connect(this.master);
    osc.start(t0); osc.stop(t0 + dur + 0.01);
  }

  playMissileLaunch() {
    if (!this.unlocked || !this.ctx || !this.noiseBuf) return;
    const t0 = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    const f = this.ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.setValueAtTime(900, t0);
    f.frequency.exponentialRampToValueAtTime(220, t0 + 0.85);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.42, t0);
    g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.9);
    src.connect(f); f.connect(g); g.connect(this.master);
    src.start(t0); src.stop(t0 + 0.95);
  }

  playGun() {
    if (!this.unlocked || !this.ctx) return;
    this._beep(140, 0.035, 0.10);
  }

  playCountermeasure() {
    if (!this.unlocked || !this.ctx || !this.noiseBuf) return;
    const t0 = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    const f = this.ctx.createBiquadFilter();
    f.type = 'highpass';
    f.frequency.value = 1200;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.18, t0);
    g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.14);
    src.connect(f); f.connect(g); g.connect(this.master);
    src.start(t0); src.stop(t0 + 0.16);
  }

  playSplash() {
    if (!this.unlocked || !this.ctx || !this.noiseBuf) return;
    const t0 = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    const f = this.ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.setValueAtTime(650, t0);
    f.frequency.exponentialRampToValueAtTime(80, t0 + 1.0);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.48, t0);
    g.gain.exponentialRampToValueAtTime(0.001, t0 + 1.1);
    src.connect(f); f.connect(g); g.connect(this.master);
    src.start(t0); src.stop(t0 + 1.15);
  }
}

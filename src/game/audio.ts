export class HorizonAudio {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;

  private engineOsc1: OscillatorNode | null = null;
  private engineOsc2: OscillatorNode | null = null;
  private engineSubOsc: OscillatorNode | null = null;
  private engineFilter: BiquadFilterNode | null = null;
  private engineGain: GainNode | null = null;

  private gravelSource: AudioBufferSourceNode | null = null;
  private gravelFilter: BiquadFilterNode | null = null;
  private gravelGain: GainNode | null = null;

  private driftSource: AudioBufferSourceNode | null = null;
  private driftFilter: BiquadFilterNode | null = null;
  private driftGain: GainNode | null = null;

  private ufoOsc: OscillatorNode | null = null;
  private ufoLfo: OscillatorNode | null = null;
  private ufoLfoGain: GainNode | null = null;
  private ufoGain: GainNode | null = null;

  private muted = false;
  private initialized = false;
  private engineActive = false;

  public start(): void {
    if (typeof window === 'undefined') return;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    if (!this.ctx) {
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.muted ? 0 : 0.75;
      this.masterGain.connect(this.ctx.destination);
      this.setupLoops();
      this.initialized = true;
    }

    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }

    this.engineActive = true;
    if (this.engineGain && this.ctx) {
      const now = this.ctx.currentTime;
      this.engineGain.gain.cancelScheduledValues(now);
      this.engineGain.gain.setTargetAtTime(0.08, now, 0.08);
    }
  }

  private setupLoops(): void {
    if (!this.ctx || !this.masterGain) return;

    // 1. Futuristic Electric / Ion-Turbine Drive Synth (harmonic sine + triangle + deep sub)
    this.engineOsc1 = this.ctx.createOscillator();
    this.engineOsc2 = this.ctx.createOscillator();
    this.engineSubOsc = this.ctx.createOscillator();
    this.engineFilter = this.ctx.createBiquadFilter();
    this.engineGain = this.ctx.createGain();

    this.engineOsc1.type = 'sine';
    this.engineOsc2.type = 'triangle';
    this.engineSubOsc.type = 'sine';
    this.engineOsc1.frequency.value = 115;
    this.engineOsc2.frequency.value = 172.5;
    this.engineSubOsc.frequency.value = 48;

    this.engineFilter.type = 'lowpass';
    this.engineFilter.frequency.value = 420;
    this.engineFilter.Q.value = 3.2;

    this.engineGain.gain.value = 0;

    const motorMixGain = this.ctx.createGain();
    motorMixGain.gain.value = 0.52;
    this.engineOsc1.connect(this.engineFilter);
    this.engineOsc2.connect(motorMixGain);
    motorMixGain.connect(this.engineFilter);
    this.engineSubOsc.connect(this.engineFilter);
    this.engineFilter.connect(this.engineGain);
    this.engineGain.connect(this.masterGain);

    this.engineOsc1.start();
    this.engineOsc2.start();
    this.engineSubOsc.start();

    // 2. Gravel / Off-Road Rumble Noise Loop
    const sampleRate = this.ctx.sampleRate;
    const bufferSize = sampleRate * 2;
    const noiseBuffer = this.ctx.createBuffer(1, bufferSize, sampleRate);
    const data = noiseBuffer.getChannelData(0);

    let lastOut = 0;
    for (let i = 0; i < bufferSize; i++) {
      const white = Math.random() * 2 - 1;
      // Blend brown/pink-ish rumble with crunchy grit
      lastOut = (lastOut + 0.08 * white) / 1.08;
      data[i] = lastOut * 2.4 + white * 0.18;
    }

    this.gravelSource = this.ctx.createBufferSource();
    this.gravelSource.buffer = noiseBuffer;
    this.gravelSource.loop = true;

    this.gravelFilter = this.ctx.createBiquadFilter();
    this.gravelFilter.type = 'bandpass';
    this.gravelFilter.frequency.value = 340;
    this.gravelFilter.Q.value = 0.9;

    this.gravelGain = this.ctx.createGain();
    this.gravelGain.gain.value = 0;

    this.gravelSource.connect(this.gravelFilter);
    this.gravelFilter.connect(this.gravelGain);
    this.gravelGain.connect(this.masterGain);
    this.gravelSource.start();

    // 2b. Drift Tire Slide / Screech Synth Loop
    this.driftSource = this.ctx.createBufferSource();
    this.driftSource.buffer = noiseBuffer;
    this.driftSource.loop = true;

    this.driftFilter = this.ctx.createBiquadFilter();
    this.driftFilter.type = 'bandpass';
    this.driftFilter.frequency.value = 1050;
    this.driftFilter.Q.value = 4.6;

    this.driftGain = this.ctx.createGain();
    this.driftGain.gain.value = 0;

    this.driftSource.connect(this.driftFilter);
    this.driftFilter.connect(this.driftGain);
    this.driftGain.connect(this.masterGain);
    this.driftSource.start();

    // 3. Space Saucer Tractor Beam Warble
    this.ufoOsc = this.ctx.createOscillator();
    this.ufoLfo = this.ctx.createOscillator();
    this.ufoLfoGain = this.ctx.createGain();
    this.ufoGain = this.ctx.createGain();

    this.ufoOsc.type = 'sine';
    this.ufoOsc.frequency.value = 175;
    this.ufoLfo.type = 'sine';
    this.ufoLfo.frequency.value = 5.5;
    this.ufoLfoGain.gain.value = 26;
    this.ufoGain.gain.value = 0;

    this.ufoLfo.connect(this.ufoLfoGain);
    this.ufoLfoGain.connect(this.ufoOsc.frequency);
    this.ufoOsc.connect(this.ufoGain);
    this.ufoGain.connect(this.masterGain);
    this.ufoOsc.start();
    this.ufoLfo.start();
  }

  public updateTelemetry(
    speedKmh: number,
    isOffRoad: boolean,
    isAccelerating: boolean,
    saucerBeamStrength = 0,
    driftIntensity = 0,
    isReversing = false
  ): void {
    if (!this.initialized || !this.ctx || !this.engineActive) return;

    const now = this.ctx.currentTime;
    const absSpeed = Math.abs(speedKmh);
    const normalizedSpeed = Math.max(0, Math.min(1.25, absSpeed / 180));

    if (this.engineOsc1 && this.engineOsc2 && this.engineSubOsc && this.engineFilter && this.engineGain) {
      const reverseShift = isReversing ? 1.18 : 1.0;
      const baseFreq = (108 + normalizedSpeed * 310) * reverseShift;
      this.engineOsc1.frequency.setTargetAtTime(baseFreq, now, 0.05);
      this.engineOsc2.frequency.setTargetAtTime(baseFreq * (isReversing ? 1.33 : 1.5), now, 0.05);
      this.engineSubOsc.frequency.setTargetAtTime(46 + normalizedSpeed * 58, now, 0.06);

      const cutoff = 340 + normalizedSpeed * 1150 + (isAccelerating || isReversing ? 260 : 0);
      this.engineFilter.frequency.setTargetAtTime(cutoff, now, 0.06);

      const targetVol = 0.05 + normalizedSpeed * 0.075 + (isAccelerating || isReversing ? 0.025 : 0);
      this.engineGain.gain.setTargetAtTime(targetVol, now, 0.06);
    }

    if (this.gravelGain && this.gravelFilter) {
      const gravelVol = isOffRoad ? 0.1 + Math.min(0.14, normalizedSpeed * 0.18) : 0;
      this.gravelGain.gain.setTargetAtTime(gravelVol, now, 0.04);
      this.gravelFilter.frequency.setTargetAtTime(240 + normalizedSpeed * 280, now, 0.05);
    }

    if (this.driftGain && this.driftFilter) {
      const clampedDrift = Math.max(0, Math.min(1, driftIntensity));
      const driftVol = clampedDrift > 0.05 ? clampedDrift * (isOffRoad ? 0.05 : 0.12) : 0;
      this.driftGain.gain.setTargetAtTime(driftVol, now, 0.04);
      this.driftFilter.frequency.setTargetAtTime(920 + clampedDrift * 440 + normalizedSpeed * 240, now, 0.05);
    }

    if (this.ufoOsc && this.ufoLfo && this.ufoGain) {
      const clampedBeam = Math.max(0, Math.min(1, saucerBeamStrength));
      this.ufoOsc.frequency.setTargetAtTime(160 + clampedBeam * 145, now, 0.06);
      this.ufoLfo.frequency.setTargetAtTime(4.5 + clampedBeam * 5.5, now, 0.06);
      this.ufoGain.gain.setTargetAtTime(clampedBeam > 0.02 ? 0.04 + clampedBeam * 0.09 : 0, now, 0.06);
    }
  }

  public playOffRoadBeep(): void {
    if (!this.initialized || !this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;

    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'square';
    osc.frequency.setValueAtTime(760, now);
    osc.frequency.setValueAtTime(580, now + 0.07);

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.11, now + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.18);

    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.19);
  }

  public playBiomeChime(): void {
    if (!this.initialized || !this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const notes = [523.25, 659.25, 783.99, 1046.5];

    notes.forEach((freq, idx) => {
      if (!this.ctx || !this.masterGain) return;
      const start = now + idx * 0.065;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();

      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, start);

      gain.gain.setValueAtTime(0.001, start);
      gain.gain.linearRampToValueAtTime(0.12, start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, start + 0.36);

      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(start);
      osc.stop(start + 0.38);
    });
  }

  public playCollisionThud(): void {
    if (!this.initialized || !this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;

    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(140, now);
    osc.frequency.exponentialRampToValueAtTime(38, now + 0.22);

    gain.gain.setValueAtTime(0.24, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.24);

    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.25);
  }

  public playCoinSound(): void {
    if (!this.initialized || !this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const freqs = [987.77, 1318.51]; // B5 -> E6 crisp coin chime

    freqs.forEach((f, idx) => {
      if (!this.ctx || !this.masterGain) return;
      const start = now + idx * 0.055;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(f, start);

      gain.gain.setValueAtTime(0.001, start);
      gain.gain.linearRampToValueAtTime(0.14, start + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.001, start + 0.22);

      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(start);
      osc.stop(start + 0.23);
    });
  }

  public playRefuelSound(): void {
    if (!this.initialized || !this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const freqs = [330, 440, 587.33]; // Rising warm refuel triad

    freqs.forEach((f, idx) => {
      if (!this.ctx || !this.masterGain) return;
      const start = now + idx * 0.06;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(f, start);

      gain.gain.setValueAtTime(0.001, start);
      gain.gain.linearRampToValueAtTime(0.16, start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, start + 0.26);

      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(start);
      osc.stop(start + 0.28);
    });
  }

  public playLowFuelBeep(): void {
    if (!this.initialized || !this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(520, now);
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.1, now + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.16);

    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.17);
  }

  public playSaucerAlert(): void {
    if (!this.initialized || !this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const freqs = [392, 523.25, 392];
    freqs.forEach((f, idx) => {
      if (!this.ctx || !this.masterGain) return;
      const start = now + idx * 0.09;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(f, start);
      gain.gain.setValueAtTime(0.001, start);
      gain.gain.linearRampToValueAtTime(0.12, start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, start + 0.14);
      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(start);
      osc.stop(start + 0.16);
    });
  }

  public playSaucerRepelled(): void {
    if (!this.initialized || !this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(340, now);
    osc.frequency.exponentialRampToValueAtTime(980, now + 0.38);
    gain.gain.setValueAtTime(0.14, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.42);
    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.44);
  }

  public playStallSound(): void {
    if (!this.initialized || !this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    this.engineActive = false;

    if (this.gravelGain) {
      this.gravelGain.gain.cancelScheduledValues(now);
      this.gravelGain.gain.setTargetAtTime(0, now, 0.03);
    }
    if (this.driftGain) {
      this.driftGain.gain.cancelScheduledValues(now);
      this.driftGain.gain.setTargetAtTime(0, now, 0.03);
    }
    if (this.ufoGain) {
      this.ufoGain.gain.cancelScheduledValues(now);
      this.ufoGain.gain.setTargetAtTime(0, now, 0.03);
    }

    if (this.engineGain && this.engineOsc1 && this.engineOsc2 && this.engineSubOsc && this.engineFilter) {
      this.engineOsc1.frequency.cancelScheduledValues(now);
      this.engineOsc2.frequency.cancelScheduledValues(now);
      this.engineSubOsc.frequency.cancelScheduledValues(now);
      this.engineFilter.frequency.cancelScheduledValues(now);
      this.engineGain.gain.cancelScheduledValues(now);

      this.engineOsc1.frequency.exponentialRampToValueAtTime(48, now + 0.85);
      this.engineOsc2.frequency.exponentialRampToValueAtTime(72, now + 0.85);
      this.engineSubOsc.frequency.exponentialRampToValueAtTime(28, now + 0.85);
      this.engineFilter.frequency.exponentialRampToValueAtTime(140, now + 0.85);
      this.engineGain.gain.setTargetAtTime(0, now + 0.35, 0.2);
    }

    if (this.muted) return;

    // Descending arcade power-down tone
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(310, now);
    osc.frequency.exponentialRampToValueAtTime(65, now + 0.78);

    gain.gain.setValueAtTime(0.18, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.8);

    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.82);
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(muted ? 0 : 0.75, this.ctx.currentTime, 0.03);
    }
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public stopAll(): void {
    this.engineActive = false;
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    if (this.engineGain) {
      this.engineGain.gain.setTargetAtTime(0, now, 0.04);
    }
    if (this.gravelGain) {
      this.gravelGain.gain.setTargetAtTime(0, now, 0.04);
    }
    if (this.ufoGain) {
      this.ufoGain.gain.setTargetAtTime(0, now, 0.04);
    }
  }
}

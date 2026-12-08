/**
 * Procedural water sound (no samples): the waterfall's roar, wading, and splashes.
 * Built on the engine's shared white-noise buffer and SFX bus, so mute, volume, echo and the
 * rift's underwater filter all apply.
 */
export class WaterAudio {
  private readonly roarGain: GainNode;
  private readonly roarLow: BiquadFilterNode;
  private readonly hissGain: GainNode;
  private readonly roarPan: StereoPannerNode;
  private readonly wadeGain: GainNode;
  private readonly wadeFilter: BiquadFilterNode;
  private lastSplash = 0;

  constructor(private readonly ctx: AudioContext, private readonly out: AudioNode, private readonly noise: AudioBuffer, private readonly echo: AudioNode) {
    const loop = (offset: number, rate = 1): AudioBufferSourceNode => {
      const s = ctx.createBufferSource();
      s.buffer = noise;
      s.loop = true;
      s.playbackRate.value = rate;
      s.start(ctx.currentTime, offset);
      return s;
    };
    // roar: a deep low-passed rumble plus a band of hiss, slowly breathing, panned to the falls
    this.roarPan = ctx.createStereoPanner();
    this.roarPan.connect(out);
    this.roarGain = ctx.createGain();
    this.roarGain.gain.value = 0;
    this.roarLow = ctx.createBiquadFilter();
    this.roarLow.type = 'lowpass';
    this.roarLow.frequency.value = 900;
    this.roarLow.Q.value = 0.4;
    const rumble = ctx.createBiquadFilter();
    rumble.type = 'lowpass';
    rumble.frequency.value = 380;
    const rumbleG = ctx.createGain();
    rumbleG.gain.value = 1.1;
    loop(0.1, 0.62).connect(rumble).connect(rumbleG).connect(this.roarLow);
    const hiss = ctx.createBiquadFilter();
    hiss.type = 'bandpass';
    hiss.frequency.value = 1700;
    hiss.Q.value = 0.7;
    this.hissGain = ctx.createGain();
    this.hissGain.gain.value = 0.45;
    loop(0.9).connect(hiss).connect(this.hissGain).connect(this.roarLow);
    this.roarLow.connect(this.roarGain).connect(this.roarPan);
    // a slow wobble so it never sounds like a static noise bed
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 0.23;
    const lfoG = ctx.createGain();
    lfoG.gain.value = 0.12;
    lfo.connect(lfoG).connect(this.hissGain.gain);
    lfo.start();

    // wading: a soft swish whose loudness follows speed
    this.wadeFilter = ctx.createBiquadFilter();
    this.wadeFilter.type = 'bandpass';
    this.wadeFilter.frequency.value = 900;
    this.wadeFilter.Q.value = 1.1;
    this.wadeGain = ctx.createGain();
    this.wadeGain.gain.value = 0;
    loop(1.4, 0.8).connect(this.wadeFilter).connect(this.wadeGain).connect(out);
  }

  /** Waterfall roar: gain 0..1, pan -1..1, low-pass corner (Hz); wading speed (m/s, 0 when dry). */
  update(gain: number, pan: number, lowpass: number, wadeSpeed: number): void {
    const t = this.ctx.currentTime;
    this.roarGain.gain.setTargetAtTime(Math.max(0, gain) * 0.32, t, 0.25);
    this.roarPan.pan.setTargetAtTime(Math.max(-1, Math.min(1, pan)), t, 0.15);
    this.roarLow.frequency.setTargetAtTime(Math.max(200, lowpass), t, 0.3);
    const w = Math.min(1, Math.max(0, wadeSpeed) / 6);
    // the swish pulses with the stride
    const stride = 0.65 + 0.35 * Math.sin(t * (4 + w * 6));
    this.wadeGain.gain.setTargetAtTime(w * 0.11 * stride, t, 0.08);
    this.wadeFilter.frequency.setTargetAtTime(700 + w * 700, t, 0.1);
  }

  /** A splash: a band-passed burst falling in pitch and a scatter of short "plips". size 0..1. */
  splash(size: number): void {
    const ctx = this.ctx;
    const t = ctx.currentTime;
    if (t - this.lastSplash < 0.06) return;
    this.lastSplash = t;
    const k = Math.min(1, Math.max(0.05, size));
    const dur = 0.25 + k * 0.6;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const f = ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.Q.value = 0.9;
    f.frequency.setValueAtTime(2400 - k * 900, t);
    f.frequency.exponentialRampToValueAtTime(380 + (1 - k) * 300, t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.12 + k * 0.32, t + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0005, t + dur);
    src.connect(f).connect(g).connect(this.out);
    g.connect(this.echo);
    src.start(t, Math.random());
    src.stop(t + dur + 0.05);
    const plips = Math.round(2 + k * 7);
    for (let i = 0; i < plips; i++) {
      const at = t + 0.05 + Math.random() * (0.25 + k * 0.55);
      const o = ctx.createOscillator();
      o.type = 'sine';
      const f0 = 700 + Math.random() * 1100;
      o.frequency.setValueAtTime(f0, at);
      o.frequency.exponentialRampToValueAtTime(f0 * 1.9, at + 0.05);
      const pg = ctx.createGain();
      pg.gain.setValueAtTime(0.0001, at);
      pg.gain.exponentialRampToValueAtTime(0.035 + k * 0.03, at + 0.006);
      pg.gain.exponentialRampToValueAtTime(0.0002, at + 0.07);
      o.connect(pg).connect(this.out);
      o.start(at);
      o.stop(at + 0.09);
    }
  }
}

import type { Cue, CueKind } from '../core/broadcast';

/**
 * All game audio. Static files only (made once by tools/elevenlabs), decoded lazily. One master chain
 * with a limiter, four buses (voice, effects, ambience, music), the music and ambience ducked under the
 * host's voice, and no sound at all until the first key or click (browsers require a gesture).
 * If the manifest or a file is missing the game stays silent and nothing else changes: every host
 * line also has a caption and a screen flash.
 */

interface Entry {
  group: 'voice' | 'sfx' | 'ambient' | 'music';
  files: string[];
  duration: number;
  gain: number;
}

const BASE = './audio/';
const VOICE_PRIORITY: Record<CueKind, number> = { end: 4, warn: 3, extract: 3, intel: 2, info: 1 };

export class AudioBus {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private buses!: { voice: GainNode; sfx: GainNode; amb: GainNode; music: GainNode };
  private manifest: Record<string, Entry> = {};
  private manifestReady: Promise<void> | null = null;
  private readonly buffers = new Map<string, Promise<AudioBuffer | null>>();
  private readonly lastTake = new Map<string, number>();
  private readonly loops = new Map<string, { src: AudioBufferSourceNode; gain: GainNode }>();
  private muted = false;
  private voiceBusyUntil = 0;
  private voicePriority = 0;
  private voiceSrc: AudioBufferSourceNode | null = null;
  private lastPlayed = new Map<string, number>();
  bytes = 0;

  /** Call from a user gesture. Safe to call again. */
  unlock(): void {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') void this.ctx.resume();
      return;
    }
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    const ctx = new AC();
    this.ctx = ctx;
    this.master = ctx.createGain();
    this.master.gain.value = this.muted ? 0 : 0.9;
    // one limiter for the whole mix, so stacked gunfire and thunder never clip
    const lim = ctx.createDynamicsCompressor();
    lim.threshold.value = -8;
    lim.knee.value = 4;
    lim.ratio.value = 14;
    lim.attack.value = 0.002;
    lim.release.value = 0.18;
    this.master.connect(lim).connect(ctx.destination);
    const bus = (v: number): GainNode => { const g = ctx.createGain(); g.gain.value = v; g.connect(this.master); return g; };
    this.buses = { voice: bus(1), sfx: bus(0.9), amb: bus(0.55), music: bus(0.5) };
    this.manifestReady ??= this.loadManifest();
  }

  private async loadManifest(): Promise<void> {
    try {
      const r = await fetch(`${BASE}manifest.json`);
      if (r.ok) this.manifest = (await r.json()) as Record<string, Entry>;
    } catch {
      this.manifest = {};
    }
  }

  get ready(): boolean {
    return !!this.ctx && Object.keys(this.manifest).length > 0;
  }

  has(id: string): boolean {
    return id in this.manifest;
  }

  setMuted(m: boolean): void {
    this.muted = m;
    if (this.ctx) this.master.gain.setTargetAtTime(m ? 0 : 0.9, this.ctx.currentTime, 0.05);
  }

  suspend(): void {
    if (this.ctx?.state === 'running') void this.ctx.suspend();
  }

  resume(): void {
    if (this.ctx?.state === 'suspended') void this.ctx.resume();
  }

  /** Preloads the sounds needed at the start of a raid so the first shot is not late. */
  async preload(ids: string[]): Promise<void> {
    if (!this.ctx) return;
    await this.manifestReady;
    await Promise.all(ids.filter((i) => this.manifest[i]).map((i) => this.take(i, true)));
  }

  private load(file: string): Promise<AudioBuffer | null> {
    let p = this.buffers.get(file);
    if (!p) {
      p = (async () => {
        try {
          const r = await fetch(`${BASE}${file}`);
          if (!r.ok || !this.ctx) return null;
          const buf = await r.arrayBuffer();
          this.bytes += buf.byteLength;
          return await this.ctx.decodeAudioData(buf);
        } catch {
          return null;
        }
      })();
      this.buffers.set(file, p);
    }
    return p;
  }

  /** The next take of a sound, never the same one twice in a row. */
  private async take(id: string, loadOnly = false): Promise<{ buf: AudioBuffer; gain: number } | null> {
    await this.manifestReady;
    const e = this.manifest[id];
    if (!e || !this.ctx) return null;
    let i = 0;
    if (e.files.length > 1) {
      const last = this.lastTake.get(id) ?? -1;
      i = Math.floor(Math.random() * (e.files.length - 1));
      if (i >= last && last >= 0) i++;
      if (loadOnly) i = 0;
      this.lastTake.set(id, i);
    }
    const buf = await this.load(e.files[i]);
    return buf ? { buf, gain: e.gain } : null;
  }

  /**
   * Plays an effect. `pan` is -1..1, `vol` 0..1. Sounds that repeat faster than `minGap` seconds are dropped,
   * so a flurry of hits never turns to mush.
   */
  play(id: string, opts: { pan?: number; vol?: number; rate?: number; minGap?: number } = {}): void {
    const ctx = this.ctx;
    if (!ctx || this.muted || !this.manifest[id]) return;
    const now = ctx.currentTime;
    const gap = opts.minGap ?? 0.05;
    if (now - (this.lastPlayed.get(id) ?? -9) < gap) return;
    this.lastPlayed.set(id, now);
    void this.take(id).then((t) => {
      if (!t || !this.ctx) return;
      const src = ctx.createBufferSource();
      src.buffer = t.buf;
      src.playbackRate.value = (opts.rate ?? 1) * (0.97 + Math.random() * 0.06);
      const g = ctx.createGain();
      g.gain.value = t.gain * (opts.vol ?? 1);
      let node: AudioNode = src;
      node.connect(g);
      node = g;
      if (opts.pan && ctx.createStereoPanner) {
        const p = ctx.createStereoPanner();
        p.pan.value = Math.max(-1, Math.min(1, opts.pan));
        node.connect(p);
        node = p;
      }
      node.connect(this.buses.sfx);
      src.start();
    });
  }

  /** The host speaks. A more urgent line cuts a calmer one; a calm line waits its turn or is dropped. */
  say(c: Cue): void {
    const ctx = this.ctx;
    if (!ctx || this.muted || !this.manifest[c.id]) return;
    const pr = VOICE_PRIORITY[c.kind];
    const busy = ctx.currentTime < this.voiceBusyUntil;
    if (busy && pr <= this.voicePriority) return;
    void this.take(c.id).then((t) => {
      if (!t || !this.ctx) return;
      if (this.voiceSrc) { try { this.voiceSrc.stop(); } catch { /* already ended */ } }
      const src = ctx.createBufferSource();
      src.buffer = t.buf;
      const g = ctx.createGain();
      g.gain.value = t.gain;
      src.connect(g).connect(this.buses.voice);
      src.start();
      this.voiceSrc = src;
      this.voicePriority = pr;
      this.voiceBusyUntil = ctx.currentTime + t.buf.duration;
      // music and ambience step back so the line is heard first
      for (const b of [this.buses.music, this.buses.amb]) {
        b.gain.cancelScheduledValues(ctx.currentTime);
        b.gain.setTargetAtTime(b === this.buses.music ? 0.18 : 0.25, ctx.currentTime, 0.05);
        b.gain.setTargetAtTime(b === this.buses.music ? 0.5 : 0.55, ctx.currentTime + t.buf.duration + 0.2, 0.4);
      }
    });
  }

  /** A looping bed. `level` 0..1 fades it in or out; at 0 it stops costing anything. */
  loop(id: string, level: number, bus: 'amb' | 'music' = 'amb'): void {
    const ctx = this.ctx;
    if (!ctx || !this.manifest[id]) return;
    let l = this.loops.get(id);
    if (!l) {
      if (level <= 0.01) return;
      const placeholder = { src: null as unknown as AudioBufferSourceNode, gain: ctx.createGain() };
      placeholder.gain.gain.value = 0;
      placeholder.gain.connect(this.buses[bus]);
      this.loops.set(id, placeholder);
      l = placeholder;
      void this.take(id).then((t) => {
        if (!t || !this.ctx) { this.loops.delete(id); return; }
        const src = ctx.createBufferSource();
        src.buffer = t.buf;
        src.loop = true;
        const inner = ctx.createGain();
        inner.gain.value = t.gain;
        src.connect(inner).connect(placeholder.gain);
        src.start(0, Math.random() * t.buf.duration);
        placeholder.src = src;
      });
    }
    l.gain.gain.setTargetAtTime(Math.max(0, Math.min(1, level)), ctx.currentTime, 0.4);
  }

  stopLoop(id: string): void {
    const l = this.loops.get(id);
    if (!l || !this.ctx) return;
    l.gain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.2);
  }

  /** Fades everything that loops, for the end of a raid. */
  stopAllLoops(): void {
    for (const id of this.loops.keys()) this.stopLoop(id);
  }
}

export const audio = new AudioBus();

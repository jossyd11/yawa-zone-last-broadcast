import { RaidSim, NO_INPUT, type RaidSummary, type SimConfig, type SimInput } from '../core/sim';
import { applyRaid, buyUpgrade, loadMeta, newMeta, saveMeta, setLoadoutSlot, toggleFrequency, type Meta } from '../core/meta';
import { statsFor } from '../core/upgrades';
import { heightAt } from '../core/map';
import type { GunId } from '../core/weapons';
import { QUALITY_TIERS, nextLowerQuality, type Quality } from '../render/qualityConfig';
import { GameView } from '../render/gameView';
import { Hud } from '../ui/hud';
import { Screens } from '../ui/screens';
import { Input } from './input';
import { platform } from '../platform/og';
import { FpsMeter } from '../ui/FpsMeter';
import { models } from '../render/models';
import { audio } from '../audio/bus';
import { playEvents, updateBeds } from '../audio/events';

type State = 'hub' | 'raid' | 'summary';

const END_DELAY = 1.6;

/** Ties the sim, the views, the HUD and the screens together. One instance per page. */
export class Game {
  private state: State = 'hub';
  private meta: Meta = loadMeta();
  private sim: RaidSim | null = null;
  private backdrop: RaidSim;
  private paused = false;
  private endT = -1;
  private muted = false;
  private time = 0;
  private fpsAcc = 0;
  private fpsN = 0;
  private lastQualityChange = 0;
  private lastSummary: RaidSummary | null = null;
  private frames = 0;
  readonly input = new Input();
  private readonly view: GameView;
  private readonly hud: Hud;
  private readonly screens: Screens;
  private readonly status: HTMLElement;
  private autoQuality: boolean;

  constructor(canvas: HTMLCanvasElement, quality: Quality, autoQuality: boolean) {
    this.autoQuality = autoQuality;
    this.view = new GameView(canvas, quality);
    this.screens = new Screens(document.getElementById('screen') as HTMLElement);
    this.hud = new Hud(document.getElementById('hud') as HTMLElement, document.getElementById('captions') as HTMLElement, document.getElementById('flash') as HTMLElement, document.getElementById('vignette') as HTMLElement);
    this.status = document.getElementById('status') as HTMLElement;
    try { this.muted = localStorage.getItem('yz.mute') === '1'; } catch { /* ignore */ }
    const unlock = (): void => { audio.unlock(); audio.setMuted(this.muted); };
    window.addEventListener('pointerdown', unlock);
    window.addEventListener('keydown', unlock);
    platform.onMute((m) => { this.muted = m || this.muted; audio.setMuted(this.muted); });
    platform.onPause((p) => { if (p && this.state === 'raid') this.setPaused(true); });
    window.addEventListener('blur', () => { if (this.state === 'raid') this.setPaused(true); });
    document.addEventListener('visibilitychange', () => { if (document.hidden && this.state === 'raid') this.setPaused(true); });
    if (new URLSearchParams(location.search).has('debug')) new FpsMeter();
    this.backdrop = this.makeSim(1);
    this.showHub();
  }

  get quality(): Quality {
    return this.view.tier;
  }

  // ---------- screens ----------

  private showHub(): void {
    this.state = 'hub';
    this.hud.show(false);
    this.sim = null;
    this.backdrop = this.makeSim(1);
    this.view.bind(this.backdrop);
    this.renderHub();
  }

  private renderHub(): void {
    const update = (m: Meta, rebind = false): void => {
      this.meta = m;
      saveMeta(m);
      if (rebind) { this.backdrop = this.makeSim(1); this.view.bind(this.backdrop); }
      this.renderHub();
    };
    this.screens.hub(this.meta, {
      start: () => this.startRaid(),
      buy: (id) => { const r = buyUpgrade(this.meta, id); if (r.ok) update(r.meta); },
      toggleFreq: (id) => update(toggleFrequency(this.meta, id), true),
      setSlot: (slot, gun) => update(setLoadoutSlot(this.meta, slot, gun)),
      about: () => this.screens.about(() => this.renderHub()),
      reset: () => { this.meta = newMeta(); saveMeta(this.meta); this.backdrop = this.makeSim(1); this.view.bind(this.backdrop); this.renderHub(); },
    });
  }

  private makeSim(seed: number): RaidSim {
    const stats = statsFor(this.meta.upgrades);
    const loadout = this.meta.loadout.filter((g): g is GunId => !!g && stats.guns.includes(g));
    const cfg: SimConfig = { seed, frequencies: [...this.meta.frequencies], stats, loadout, maxEnemies: QUALITY_TIERS[this.view?.tier ?? 'medium'].maxEnemies };
    return new RaidSim(cfg);
  }

  startRaid(): void {
    this.sim = this.makeSim((Date.now() ^ (Math.random() * 0xffffffff)) >>> 0);
    this.view.bind(this.sim);
    this.screens.clear();
    this.hud.show(true);
    void audio.preload(['shot_rattler', 'hit', 'kill', 'hurt', 'pickup', 'reload', 'intro', 'scavenge']);
    this.state = 'raid';
    this.paused = false;
    this.endT = -1;
    this.input.reset();
    this.status.textContent = '';
    document.body.classList.add('playing');
    platform.track('raid_start', { mode: this.meta.frequencies.join('+') });
  }

  private setPaused(on: boolean): void {
    if (this.state !== 'raid' || !this.sim || this.sim.ended) return;
    if (on === this.paused) return;
    this.paused = on;
    this.input.reset();
    if (!on) { this.screens.clear(); audio.resume(); return; }
    audio.suspend();
    this.screens.pause({ quality: this.quality, muted: this.muted }, {
      resume: () => this.setPaused(false),
      quality: () => { this.autoQuality = false; this.setQuality(nextLowerQuality(this.quality) === this.quality ? 'high' : nextLowerQuality(this.quality)); this.setPaused(false); this.setPaused(true); },
      mute: () => { this.muted = !this.muted; audio.setMuted(this.muted); try { localStorage.setItem('yz.mute', this.muted ? '1' : '0'); } catch { /* ignore */ } this.setPaused(false); this.setPaused(true); },
      abandon: () => { this.paused = false; this.screens.clear(); if (this.sim) this.sim.player.hp = 0; },
    });
  }

  private setQuality(q: Quality): void {
    if (q === this.quality) return;
    this.view.applyQuality(q);
    try { localStorage.setItem('yz.quality', q); } catch { /* ignore */ }
    if (this.sim) this.view.bind(this.sim);
  }

  // ---------- end of raid ----------

  private finishRaid(s: RaidSummary): void {
    this.state = 'summary';
    this.lastSummary = s;
    this.hud.show(false);
    document.body.classList.remove('playing');
    const bestBefore = this.meta.best;
    this.meta = applyRaid(this.meta, { extracted: s.outcome === 'extracted', died: s.outcome === 'dead', bankedSalvage: s.bankedSalvage, relics: s.relicsBanked, points: s.points });
    saveMeta(this.meta);
    platform.track('raid_end', { result: s.outcome, score: s.points, duration_ms: Math.round(s.elapsed * 1000) });
    this.screens.summary(s, bestBefore, 'Sending score…', {
      again: () => { this.view.unbind(); this.startRaid(); },
      hub: () => this.showHub(),
    });
    void platform.submitScore(s.points).then((r) => {
      const msg = document.querySelector('#screen .msg');
      if (msg) msg.textContent = r.message;
    });
  }

  // ---------- frame ----------

  private gather(sim: RaidSim): SimInput {
    const inp = this.input;
    const p = sim.player;
    const m = inp.move();
    const stick = inp.aimStick();
    let ax = p.x + Math.cos(p.aim);
    let az = p.z + Math.sin(p.aim);
    if (stick) { ax = p.x + stick.x * 12; az = p.z + stick.z * 12; }
    else if (!inp.padActive) {
      const g = this.view.groundPoint(inp.mouseX, inp.mouseY, heightAt(p.x, p.z) + 1);
      if (g) { ax = g.x; az = g.z; }
    }
    let slot = -1;
    for (let i = 0; i < 3; i++) if (inp.consume(`Digit${i + 1}`)) slot = i;
    const wheel = inp.consumeWheel();
    if (wheel !== 0 && p.slots.length > 1) slot = (p.slot + (wheel > 0 ? 1 : p.slots.length - 1)) % p.slots.length;
    if (inp.consume('KeyZ')) slot = (p.slot + p.slots.length - 1) % p.slots.length;
    if (inp.consume('KeyX')) slot = (p.slot + 1) % p.slots.length;
    return {
      moveX: m.x, moveZ: m.z, aimX: ax, aimZ: az,
      fire: inp.firing, firePressed: inp.consumeClick(),
      reload: inp.consume('KeyR'), slot,
      sprint: inp.isHeld('ShiftLeft') || inp.isHeld('ShiftRight'),
      interact: inp.consume('KeyE') || inp.consume('KeyF'),
      frag: inp.consume('KeyG'), spike: inp.consume('KeyH') || inp.consume('KeyQ'),
    };
  }

  /** One animation frame. */
  frame(dt: number): void {
    this.time += dt;
    this.frames++;
    this.input.poll();
    const sim = this.sim;

    if (this.state === 'raid' && sim) {
      if (this.input.consume('Escape')) this.setPaused(!this.paused);
      const frozen = this.paused || platform.hostPaused;
      if (!frozen) {
        sim.step(dt, sim.ended ? NO_INPUT : this.gather(sim));
        const events = sim.drainEvents();
        this.view.handle(events, sim);
        playEvents(events, sim);
        updateBeds(sim);
        for (const e of events) {
          if (e.t === 'cue') this.hud.cue(e.cue);
          else if (e.t === 'end') this.endT = END_DELAY;
        }
        this.hud.update(sim, this.time);
        if (this.endT > 0) {
          this.endT -= dt;
          if (this.endT <= 0 && sim.summary) this.finishRaid(sim.summary);
        }
        this.watchFps(dt);
      }
      this.view.render(sim, frozen ? 0 : dt);
    } else if (this.state === 'hub') {
      this.view.renderOrbit(this.backdrop, dt);
    } else {
      this.view.renderOrbit(this.sim ?? this.backdrop, dt);
    }
    this.input.endFrame();
    if (this.frames === 2) {
      void platform.ready();
      // heavy assets load after the game is playable, one at a time
      setTimeout(() => void audio.preload(['crate_open', 'crate_search', 'shot_chatter', 'drone_bolt', 'drone_telegraph', 'amb_base']), 2500);
      setTimeout(() => void models.preload(['crate', 'husk', 'drone', 'howler', 'vault', 'tower', 'watertower', 'gantry']), 1500);
    }
  }

  /** If the last few seconds ran under 40 fps, drop one graphics tier. Never goes back up by itself. */
  private watchFps(dt: number): void {
    if (!this.autoQuality || dt <= 0) return;
    this.fpsAcc += dt;
    this.fpsN++;
    if (this.fpsAcc < 4) return;
    const fps = this.fpsN / this.fpsAcc;
    this.fpsAcc = 0;
    this.fpsN = 0;
    if (fps < 40 && this.time - this.lastQualityChange > 6) {
      const next = nextLowerQuality(this.quality);
      if (next !== this.quality) {
        this.lastQualityChange = this.time;
        this.setQuality(next);
        this.status.textContent = `Graphics set to ${next} to keep the frame rate up.`;
        setTimeout(() => { this.status.textContent = ''; }, 4000);
      }
    }
  }

  /** For automated checks. */
  get debug(): { state: State; sim: RaidSim | null; summary: RaidSummary | null; meta: Meta; modelBytes: number; audioBytes: number; scene: unknown } {
    return { state: this.state, sim: this.sim, summary: this.lastSummary, meta: this.meta, modelBytes: models.bytes, audioBytes: audio.bytes, scene: this.view.scene };
  }
}

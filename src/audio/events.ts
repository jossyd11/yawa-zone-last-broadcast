import type { RaidSim, SimEvent } from '../core/sim';
import { hasFreq } from '../core/frequencies';
import type { GunId } from '../core/weapons';
import { audio } from './bus';

const SHOT: Record<GunId, string> = { rattler: 'shot_rattler', chatter: 'shot_chatter', hushpipe: 'shot_hushpipe', longwave: 'shot_longwave', arccoil: 'arc', flare: 'flare_launch' };

/** Every sound the raid asks for, in one place. The sim says what happened; this says what it sounds like. */
export function playEvents(events: SimEvent[], sim: RaidSim): void {
  if (!audio.ready) return;
  const p = sim.player;
  const at = (x: number, z: number): { pan: number; vol: number } => {
    const dx = x - p.x;
    const d = Math.hypot(dx, z - p.z);
    return { pan: Math.max(-0.9, Math.min(0.9, dx / 30)), vol: Math.max(0.15, 1 - d / 60) };
  };
  for (const e of events) {
    switch (e.t) {
      case 'cue': {
        audio.say(e.cue);
        if (e.cue.id.startsWith('rift_open_')) audio.play('rift_open');
        break;
      }
      case 'shot': if (e.gun !== 'arccoil') audio.play(SHOT[e.gun], { vol: 0.95, minGap: 0.04 }); break;
      case 'arc': audio.play('arc', { minGap: 0.07 }); break;
      case 'hit': audio.play(e.killed ? 'kill' : 'hit', { ...at(e.x, e.z), minGap: 0.06 }); break;
      case 'enemyShot': audio.play('drone_bolt', at(e.x, e.z)); break;
      case 'hurt': audio.play('hurt', { vol: Math.min(1, 0.5 + e.amount / 30), minGap: 0.25 }); break;
      case 'pickup': audio.play(e.kind === 'relic' ? 'pickup_relic' : 'pickup', { minGap: 0.05 }); break;
      case 'search': audio.play('crate_search'); break;
      case 'opened': audio.play('crate_open'); break;
      case 'reload': if (!e.done) audio.play('reload'); break;
      case 'dry': audio.play('dry_click', { minGap: 0.2 }); break;
      case 'frag': audio.play('frag_throw'); break;
      case 'spike': audio.play('spike'); break;
      case 'howl': audio.play('howl', at(e.x, e.z)); break;
      case 'telegraph': if (e.kind === 'drone') audio.play('drone_telegraph', at(e.x, e.z)); break;
      case 'explode': {
        const a = at(e.x, e.z);
        const id = e.kind === 'frag' ? 'explode_frag' : e.kind === 'strike' ? 'explode_strike' : e.kind === 'vent' ? 'vent' : 'ember';
        audio.play(id, { ...a, minGap: 0.08 });
        break;
      }
      case 'channel': if (e.progress > 0 && e.progress < 0.12) audio.play('channel', { minGap: 2 }); break;
      case 'end': audio.stopAllLoops(); audio.play(e.outcome === 'extracted' ? 'extract_done' : 'death'); break;
      default: break;
    }
  }
}

/** Beds that follow the raid's state. Call every frame. */
export function updateBeds(sim: RaidSim): void {
  if (!audio.ready || sim.ended) return;
  const f = sim.cfg.frequencies;
  audio.loop('amb_base', 1);
  audio.loop('amb_storm', hasFreq(f, 'storm') ? (sim.surging ? 1 : 0.7) : 0);
  audio.loop('amb_fire', hasFreq(f, 'fire') ? 0.6 : 0);
  audio.loop('amb_flood', hasFreq(f, 'flood') ? Math.min(1, Math.max(0.2, (sim.water + 2.8) / 4)) : 0);
  const d = Math.hypot(sim.site.x - sim.player.x, sim.site.z - sim.player.z);
  audio.loop('rift_hum', sim.riftState === 'open' ? Math.max(0, 1 - d / 60) : 0);
  // the score swells as the raid gets hotter
  const heat = Math.min(1, sim.alive.length / 25) * 0.5 + (sim.t / 360) * 0.5;
  audio.loop('score', 0.45 + 0.55 * heat, 'music');
}

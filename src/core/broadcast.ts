import { RIFT_SITES, type RiftSite } from './map';

/**
 * The broadcast host's lines. Every cue has a stable id (the voice file is named after it), the
 * caption text, and a kind that picks its on-screen colour and icon. Cues carry real gameplay
 * information, so the screen shows every one even when the sound is off.
 */
export type CueKind = 'info' | 'intel' | 'warn' | 'extract' | 'end';

export interface Cue {
  id: string;
  text: string;
  kind: CueKind;
}

const base: Record<string, [CueKind, string]> = {
  intro: ['info', 'Last Broadcast is live. Six minutes on the clock. Scavenge, survive, and find the rift.'],
  freq_fire: ['intel', 'Tuned to Ember. The ground will burn.'],
  freq_flood: ['intel', 'Tuned to Tide. The water is coming up.'],
  freq_storm: ['intel', 'Tuned to Surge. The sky is listening.'],
  scavenge: ['info', 'Crates hold signal cores. The canal stashes pay best, while the canal lasts.'],
  ember_warn: ['warn', 'Embers incoming. Watch the ground.'],
  surge_warn: ['warn', 'Surge in ten seconds. Drones will go dark. Keep moving.'],
  surge_now: ['warn', 'Surge!'],
  flood_rise: ['warn', 'Water rising. Higher ground is dry ground.'],
  vents_warn: ['warn', 'Steam vents in the shallows. Stay out of the water.'],
  drones_warn: ['warn', 'Relay drones overhead. Take them out first.'],
  howler_warn: ['warn', 'Howler signature on the scanner. Eight seconds.'],
  vault_open: ['intel', 'The tower vault is open. Relics inside. Something is guarding it.'],
  t_60: ['warn', 'One minute left on the broadcast.'],
  t_30: ['warn', 'Thirty seconds. The rift is closing.'],
  t_10: ['warn', 'Ten seconds. Move.'],
  extract_break: ['warn', 'Extraction broken. Get back in the light.'],
  end_extracted: ['end', 'Signal clear. You made it out.'],
  end_dead: ['end', 'Signal lost.'],
  end_timeout: ['end', 'Broadcast over. The rift is gone.'],
};

const riftLines = (s: RiftSite): Record<string, [CueKind, string]> => ({
  [`rift_hint_${s.id}`]: ['intel', `A rift is forming near ${s.name}, ${s.bearing}.`],
  [`rift_open_${s.id}`]: ['extract', `Rift open at ${s.name}. Stand in the light for two and a half seconds to extract.`],
});

export const CUES: Record<string, Cue> = {};
for (const [id, [kind, text]] of Object.entries(base)) CUES[id] = { id, kind, text };
for (const s of RIFT_SITES) for (const [id, [kind, text]] of Object.entries(riftLines(s))) CUES[id] = { id, kind, text };

export function cue(id: string): Cue {
  const c = CUES[id];
  if (!c) throw new Error(`unknown cue ${id}`);
  return c;
}

/** Every cue id, in a stable order. The audio tool reads this list. */
export const CUE_IDS = Object.keys(CUES);

import cueData from './cues.json';

/**
 * The broadcast host's lines. Every cue has a stable id (the voice file is named after it), the
 * caption text, and a kind that picks its on-screen colour and icon. Cues carry real gameplay
 * information, so the screen shows every one even when the sound is off. The text lives in
 * cues.json so the audio tool and the game read the same words.
 */
export type CueKind = 'info' | 'intel' | 'warn' | 'extract' | 'end';

export interface Cue {
  id: string;
  text: string;
  kind: CueKind;
}

export const CUES: Record<string, Cue> = {};
for (const [id, [kind, text]] of Object.entries(cueData as unknown as Record<string, [string, string]>)) CUES[id] = { id, kind: kind as CueKind, text };

export function cue(id: string): Cue {
  const c = CUES[id];
  if (!c) throw new Error(`unknown cue ${id}`);
  return c;
}

/** Every cue id, in a stable order. The audio tool reads cues.json for the same list. */
export const CUE_IDS = Object.keys(CUES);

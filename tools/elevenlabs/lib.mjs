// Shared helpers for the ElevenLabs tools. Keys come from .env (git-ignored), never from the game.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
export const API = 'https://api.elevenlabs.io';
export const OUT = join(ROOT, 'public', 'audio');
export const CONFIG = JSON.parse(readFileSync(join(ROOT, 'tools', 'elevenlabs', 'audio.json'), 'utf8'));
export const CUES = JSON.parse(readFileSync(join(ROOT, 'src', 'core', 'cues.json'), 'utf8'));
export const LOG = join(ROOT, 'docs', 'generation-log.md');

export function apiKey() {
  const p = join(ROOT, '.env');
  if (existsSync(p)) {
    for (const line of readFileSync(p, 'utf8').split(/\r?\n/)) {
      const m = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/.exec(line);
      if (m && !(m[1] in process.env)) process.env[m[1]] = m[2].replace(/^['"]|['"]$/g, '');
    }
  }
  const k = process.env.ELEVENLABS_API_KEY;
  if (!k) throw new Error('ELEVENLABS_API_KEY is not set. Copy .env.example to .env and add your key.');
  return k;
}

/** Every file this config would make. `chars` and `seconds` feed the cost estimate. */
export function planJobs() {
  const jobs = [];
  for (const [id, [kind, text]] of Object.entries(CUES)) {
    jobs.push({ group: 'voice', id, file: `voice/${id}.mp3`, kind: 'tts', text, chars: text.length, meta: { cueKind: kind } });
  }
  for (const group of ['sfx', 'ambient']) {
    for (const it of CONFIG[group].items) {
      const takes = it.takes ?? 1;
      for (let t = 1; t <= takes; t++) {
        jobs.push({ group, id: it.id, file: `${group}/${it.id}${takes > 1 ? `_${t}` : ''}.mp3`, kind: 'sfx', text: it.text, seconds: it.seconds, loop: !!it.loop, format: CONFIG[group].output_format });
      }
    }
  }
  for (const it of CONFIG.music.items) {
    jobs.push({ group: 'music', id: it.id, file: `music/${it.id}.mp3`, kind: 'music', text: it.prompt, ms: it.ms, format: CONFIG.music.output_format });
  }
  return jobs;
}

async function post(path, body, query = '') {
  const res = await fetch(`${API}${path}${query}`, {
    method: 'POST',
    headers: { 'xi-api-key': apiKey(), 'Content-Type': 'application/json', Accept: 'audio/mpeg' },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    const t = await res.text();
    const err = new Error(`ElevenLabs POST ${path} -> ${res.status}: ${t.slice(0, 300)}`);
    err.status = res.status;
    throw err;
  }
  return { buf: Buffer.from(await res.arrayBuffer()), cost: res.headers.get('character-cost') ?? res.headers.get('x-character-count') };
}

async function withRetry(fn) {
  for (let i = 0; ; i++) {
    try { return await fn(); } catch (e) {
      if ((e.status === 429 || e.status >= 500) && i < 4) { await new Promise((r) => setTimeout(r, 4000 * (i + 1))); continue; }
      throw e;
    }
  }
}

export async function makeAudio(job) {
  if (job.kind === 'tts') {
    const v = CONFIG.voice;
    const body = { text: job.text, model_id: v.model_id, voice_settings: v.settings, seed: 7 };
    const q = `?output_format=${v.output_format}`;
    try {
      const r = await withRetry(() => post(`/v1/text-to-speech/${v.voice_id}`, { ...body, audio_effects: v.effects }, q));
      return { ...r, note: `voice ${v.voice_name}, ${v.model_id}, effect ${v.effects.filter_preset_id}` };
    } catch (e) {
      if (e.status === 400 || e.status === 402 || e.status === 403 || e.status === 404 || e.status === 422) {
        const r = await withRetry(() => post(`/v1/text-to-speech/${v.voice_id}`, body, q));
        return { ...r, note: `voice ${v.voice_name}, ${v.model_id}, no effect (effects refused: ${e.status})` };
      }
      throw e;
    }
  }
  if (job.kind === 'sfx') {
    const r = await withRetry(() => post('/v1/sound-generation', { text: job.text, duration_seconds: job.seconds, prompt_influence: 0.5, loop: job.loop }, `?output_format=${job.format}`));
    return { ...r, note: `sound-generation ${job.seconds}s${job.loop ? ' loop' : ''}` };
  }
  const r = await withRetry(() => post('/v1/music', { prompt: job.text, music_length_ms: job.ms, force_instrumental: true }, `?output_format=${job.format}`));
  return { ...r, note: `music ${job.ms / 1000}s instrumental` };
}

export function writeFileEnsured(file, buf) {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, buf);
}

const TABLE = `| Date (UTC) | Group | Id | Tool | Prompt or text |\n| --- | --- | --- | --- | --- |\n`;

export function logAudio(row) {
  let s = readFileSync(LOG, 'utf8');
  if (s.includes('Filled in during Phase 5.')) {
    s = s.replace('Filled in during Phase 5.', `Static files in \`public/audio/\`, made once by \`tools/elevenlabs/generate.mjs\`. The game never calls ElevenLabs.\n\n${TABLE}`);
  }
  s = (s.endsWith('\n') ? s : `${s}\n`) + `| ${row.date} | ${row.group} | ${row.file} | ${row.note} | ${row.text.replace(/\|/g, '/').replace(/\n/g, ' ')} |\n`;
  writeFileSync(LOG, s);
}

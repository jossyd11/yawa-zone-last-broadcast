// Shared helpers for the Meshy tools. Keys come from .env (git-ignored), never from the game.
import { readFileSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
export const API = 'https://api.meshy.ai/openapi/v2';
export const RAW = join(ROOT, 'assets_source', 'meshy');
export const CONFIG = JSON.parse(readFileSync(join(ROOT, 'tools', 'meshy', 'assets.json'), 'utf8'));
export const LOG = join(ROOT, 'docs', 'generation-log.md');

export function loadEnv() {
  const p = join(ROOT, '.env');
  if (existsSync(p)) {
    for (const line of readFileSync(p, 'utf8').split(/\r?\n/)) {
      const m = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/.exec(line);
      if (m && !(m[1] in process.env)) process.env[m[1]] = m[2].replace(/^['"]|['"]$/g, '');
    }
  }
}

export function apiKey() {
  loadEnv();
  const k = process.env.MESHY_API_KEY;
  if (!k) throw new Error('MESHY_API_KEY is not set. Copy .env.example to .env and add your key.');
  return k;
}

/** The full prompt for one asset: the shared style first, then the asset. Meshy allows 800 characters. */
export function fullPrompt(asset) {
  return `${asset.prompt}. ${CONFIG.style}`;
}

/** The request body for a one-call textured Text to 3D task. */
export function buildRequest(asset) {
  const body = {
    prompt: fullPrompt(asset),
    ai_model: CONFIG.model.ai_model,
    should_texture: true,
    texture_model: CONFIG.model.texture_model,
    enable_pbr: CONFIG.model.enable_pbr,
    target_polycount: asset.polycount,
    target_formats: ['glb'],
    moderation: true,
  };
  if (asset.pose) body.pose_mode = asset.pose;
  return body;
}

async function call(method, path, body) {
  const res = await fetch(`${API}${path}`, {
    method,
    headers: { Authorization: `Bearer ${apiKey()}`, 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json;
  try { json = JSON.parse(text); } catch { json = { raw: text }; }
  if (!res.ok) {
    const hint = res.status === 402 ? ' (not enough credits, or the account is on the free plan)' : res.status === 429 ? ' (rate limited, wait and retry)' : '';
    throw new Error(`Meshy ${method} ${path} -> ${res.status}${hint}: ${JSON.stringify(json).slice(0, 400)}`);
  }
  return json;
}

export const createTask = (body) => call('POST', '/text-to-3d', body);
export const getTask = (id) => call('GET', `/tasks/${id}`);

export async function waitForTask(id, onProgress) {
  for (;;) {
    const t = await getTask(id);
    onProgress?.(t);
    if (t.status === 'SUCCEEDED') return t;
    if (t.status === 'FAILED' || t.status === 'CANCELED') throw new Error(`Task ${id} ${t.status}: ${JSON.stringify(t.task_error ?? {})}`);
    await new Promise((r) => setTimeout(r, 8000));
  }
}

export async function download(url, file) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`download ${res.status}`);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, Buffer.from(await res.arrayBuffer()));
}

export function assetDir(id) {
  return join(RAW, id);
}

const HEADER = `# Generation log

Every model and sound in this game was generated with a tool the author has the rights to use.
One row per generation. Prompts are exactly what was sent. Keys are never logged.

## Meshy (3D models)

| Date (UTC) | Asset | Task ID | Model | Credits | Prompt |
| --- | --- | --- | --- | --- | --- |
`;

export function logMeshy(entry) {
  if (!existsSync(LOG)) writeFileSync(LOG, HEADER);
  let s = readFileSync(LOG, 'utf8');
  const row = `| ${entry.date} | ${entry.id} | ${entry.taskId} | ${entry.model} | ${entry.credits ?? '?'} | ${entry.prompt.replace(/\|/g, '/').replace(/\n/g, ' ')} |\n`;
  // the Meshy table is the first one; insert after its last row, before the next section
  const start = s.indexOf('## Meshy (3D models)');
  const next = s.indexOf('\n## ', start + 5);
  if (next === -1) s = (s.endsWith('\n') ? s : `${s}\n`) + row;
  else s = `${s.slice(0, next).replace(/\n*$/, '\n')}${row}${s.slice(next)}`;
  writeFileSync(LOG, s);
}

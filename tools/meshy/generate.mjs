// Generates the game's 3D models with Meshy, one asset at a time, and logs each one.
//   node tools/meshy/generate.mjs --dry-run              print every request, spend nothing
//   node tools/meshy/generate.mjs --only husk --yes      generate one asset
//   node tools/meshy/generate.mjs --yes                  generate every asset that has no result yet
// Spending credits needs --yes. Raw results go to assets_source/meshy/<id>/ (git-ignored).
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { CONFIG, assetDir, buildRequest, createTask, download, logMeshy, waitForTask } from './lib.mjs';

const args = process.argv.slice(2);
const flag = (n) => args.includes(`--${n}`);
const only = args.includes('--only') ? args[args.indexOf('--only') + 1] : null;
const list = CONFIG.assets.filter((a) => !only || a.id === only);
if (only && list.length === 0) { console.error(`No asset called "${only}".`); process.exit(2); }

if (flag('dry-run')) {
  for (const a of list) console.log(`--- ${a.id}\n${JSON.stringify(buildRequest(a), null, 2)}\n`);
  console.log(`${list.length} request(s). Nothing was sent.`);
  process.exit(0);
}
if (!flag('yes')) {
  console.error(`This would create ${list.length} paid Meshy task(s). Re-run with --yes to go ahead, or --dry-run to preview.`);
  process.exit(2);
}

for (const a of list) {
  const dir = assetDir(a.id);
  const taskFile = join(dir, 'task.json');
  if (existsSync(taskFile) && !flag('force')) { console.log(`${a.id}: already generated, skipping (use --force to redo)`); continue; }
  const body = buildRequest(a);
  console.log(`${a.id}: creating task`);
  const created = await createTask(body);
  const id = created.id ?? created.result;
  const task = await waitForTask(id, (t) => process.stdout.write(`\r${a.id}: ${t.status} ${t.progress ?? 0}%   `));
  console.log('');
  await download(task.output.model_urls.glb, join(dir, 'model.glb'));
  if (task.output.thumbnail_url) await download(task.output.thumbnail_url, join(dir, 'thumb.png')).catch(() => {});
  writeFileSync(taskFile, JSON.stringify({ id, request: body, finished: new Date().toISOString(), credits: task.consumed_credits ?? null }, null, 2));
  logMeshy({ date: new Date().toISOString().slice(0, 16).replace('T', ' '), id: a.id, taskId: id, model: `${body.ai_model} + ${body.texture_model}`, credits: task.consumed_credits, prompt: body.prompt });
  console.log(`${a.id}: saved ${readFileSync(join(dir, 'model.glb')).length} bytes`);
}

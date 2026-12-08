// Makes the game's audio with ElevenLabs: the host's voice lines, sound effects, ambience and a score.
//   node tools/elevenlabs/generate.mjs --dry-run                  show the plan and a cost estimate
//   node tools/elevenlabs/generate.mjs --only voice --yes         one group (voice, sfx, ambient, music) or one id
//   node tools/elevenlabs/generate.mjs --yes                      everything that does not exist yet
// Spending credits needs --yes. Output goes to public/audio/ and every file is logged in docs/generation-log.md.
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { OUT, logAudio, makeAudio, planJobs, writeFileEnsured } from './lib.mjs';

const args = process.argv.slice(2);
const flag = (n) => args.includes(`--${n}`);
const only = args.includes('--only') ? args[args.indexOf('--only') + 1] : null;
const jobs = planJobs().filter((j) => !only || j.group === only || j.id === only);
if (only && jobs.length === 0) { console.error(`Nothing matches "${only}".`); process.exit(2); }
const todo = jobs.filter((j) => flag('force') || !existsSync(join(OUT, j.file)));

const chars = todo.filter((j) => j.kind === 'tts').reduce((n, j) => n + j.chars, 0);
const secs = todo.filter((j) => j.kind === 'sfx').reduce((n, j) => n + j.seconds, 0);
const music = todo.filter((j) => j.kind === 'music').reduce((n, j) => n + j.ms / 1000, 0);
console.log(`${todo.length} file(s) to make (${jobs.length - todo.length} already exist): ${chars} characters of speech, ${secs.toFixed(1)} s of sound effects, ${music} s of music`);
if (flag('dry-run') || !flag('yes')) {
  for (const j of todo) console.log(`  ${j.file}  ${j.kind === 'tts' ? `${j.chars} chars` : j.kind === 'sfx' ? `${j.seconds}s` : `${j.ms / 1000}s`}`);
  if (!flag('dry-run')) console.error('This spends ElevenLabs credits. Re-run with --yes to go ahead, or --dry-run to preview.');
  process.exit(flag('dry-run') ? 0 : 2);
}

let ok = 0;
let failed = 0;
for (const j of todo) {
  try {
    const r = await makeAudio(j);
    writeFileEnsured(join(OUT, j.file), r.buf);
    logAudio({ date: new Date().toISOString().slice(0, 16).replace('T', ' '), group: j.group, file: j.file, note: r.note, text: j.text });
    ok++;
    console.log(`ok   ${j.file} ${(r.buf.length / 1024).toFixed(0)} KB${r.cost ? ` cost ${r.cost}` : ''}`);
  } catch (e) {
    failed++;
    console.error(`FAIL ${j.file}: ${e.message}`);
    if (/401|402|quota/i.test(e.message) && failed >= 2) { console.error('Stopping: the key or the credits look unusable.'); break; }
  }
}
console.log(`${ok} made, ${failed} failed`);
process.exit(failed ? 1 : 0);

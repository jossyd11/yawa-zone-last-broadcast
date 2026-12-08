// Checks this repo against the OpenGame Game Jam #1 rules that a script can check. Exits 1 on any problem.
//   node scripts/check-jam.mjs
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = new URL('..', import.meta.url).pathname;
export const JAM = { opens: '2026-11-18T05:00:00Z', closes: '2026-12-19T08:00:00Z', slug: 'global-ai-game-jam-2026' };

const git = (...a) => execFileSync('git', a, { cwd: ROOT, encoding: 'utf8' }).trim();
const read = (p) => readFileSync(join(ROOT, p), 'utf8');

/** Text files tracked by git, minus the ones that legitimately talk about forbidden things. */
const SKIP = [/^\.claude\//, /^docs\/(import-report|jam-compliance)\.md$/, /^scripts\/(check-dist|check-jam)\.mjs$/, /^tests\//, /^package-lock\.json$/, /^public\/.*\.(glb|mp3)$/];
const FORBIDDEN = [
  [/kiroween/i, 'Kiroween reference'],
  [/capacitor|androidmanifest/i, 'Capacitor or Android reference'],
  [/admob|adsbygoogle|googlesyndication|doubleclick|crazygames|\bpoki\b/i, 'ads or a portal SDK'],
  [/stripe|paypal|buymeacoffee|ko-fi|patreon|lemonsqueezy|gumroad/i, 'payments or tips'],
  [/\bweb3\b|metamask|walletconnect|\bnft\b|blockchain|ipfs|dapp[_ -]?store/i, 'crypto or Web3'],
  [/netlify|vercel|github\.io|gh-pages/i, 'another host or Pages deploy'],
  [/\b(alert|confirm|prompt)\s*\(/, 'alert, confirm or prompt call'],
  [/\b(TODO|FIXME)\b|lorem ipsum|placeholder text/, 'unfinished placeholder'],
];

export function checkJam() {
  const problems = [];
  const bad = (m) => problems.push(m);

  // dates: every commit is inside the jam window, and the first one is after entries opened
  const dates = git('log', '--format=%aI').split('\n').filter(Boolean).map((d) => new Date(d));
  if (dates.length === 0) bad('no commits');
  const first = new Date(Math.min(...dates));
  const last = new Date(Math.max(...dates));
  if (first < new Date(JAM.opens)) bad(`first commit ${first.toISOString()} is before the jam opened (${JAM.opens})`);
  if (last > new Date(JAM.closes)) bad(`latest commit ${last.toISOString()} is after the jam closed (${JAM.closes})`);
  const roots = git('rev-list', '--max-parents=0', 'HEAD').split('\n').filter(Boolean);
  if (roots.length !== 1) bad(`expected one root commit, found ${roots.length}`);

  // secrets and removed features in tracked files
  const files = git('ls-files').split('\n').filter(Boolean);
  for (const f of files) {
    if (/(^|\/)\.env($|\.)/.test(f) && !f.endsWith('.env.example')) bad(`${f} is tracked`);
    if (SKIP.some((r) => r.test(f))) continue;
    if (!/\.(ts|mjs|cjs|js|json|html|css|md|svg|txt|yml|yaml)$/.test(f)) continue;
    const text = read(f);
    for (const [re, label] of FORBIDDEN) {
      const m = re.exec(text);
      if (m) bad(`${f}: ${label} ("${m[0]}")`);
    }
  }
  for (const dir of ['android', '.github/workflows']) if (files.some((f) => f.startsWith(`${dir}/`))) bad(`${dir}/ must not exist in this repo`);
  for (const f of ['netlify.toml', 'vercel.json', 'capacitor.config.ts', 'DAPP_STORE.md', 'docs/DAPP_STORE.md']) if (files.includes(f)) bad(`${f} must not exist`);

  // opengame.json
  const m = JSON.parse(read('opengame.json'));
  if (!(m.title.length >= 3 && m.title.length <= 40)) bad('title must be 3 to 40 characters');
  if (m.tagline && m.tagline !== 'auto' && m.tagline.length > 140) bad('tagline is over 140 characters');
  if (m.description !== 'auto' && !(m.description.length >= 40 && m.description.length <= 1000)) bad('description must be 40 to 1000 characters');
  if (m.genre !== 'shooter-survival') bad('genre should be shooter-survival');
  if (m.build?.output !== 'dist') bad('build.output should be dist');
  if (!(m.leaderboards ?? []).some((b) => b.key === 'points')) bad('missing the points leaderboard');

  // credits: the author, the tools, and a row for every shipped model
  const credits = read('CREDITS.md');
  for (const s of ['Joseph "Jossydee" Idowu', 'Kiro', 'Claude', 'Meshy', 'ElevenLabs']) if (!credits.includes(s)) bad(`CREDITS.md does not mention ${s}`);
  const models = existsSync(join(ROOT, 'public/models')) ? readdirSync(join(ROOT, 'public/models')).filter((f) => f.endsWith('.glb') && !f.includes('_lod1')) : [];
  for (const f of models) if (!credits.includes(`public/models/${f}`)) bad(`CREDITS.md has no row for public/models/${f}`);
  if (existsSync(join(ROOT, 'public/audio')) && readdirSync(join(ROOT, 'public/audio')).some((d) => d !== 'manifest.json') && !credits.includes('public/audio')) bad('CREDITS.md has no row for public/audio');

  // the in-game about page
  const screens = read('src/ui/screens.ts');
  if (!screens.includes('Joseph "Jossydee" Idowu') || !screens.includes('Kiro, Claude, Meshy and ElevenLabs')) bad('the in-game about page is missing the author or tools line');

  // static build rules
  const html = read('index.html');
  if (/(src|href)\s*=\s*["']https?:\/\//i.test(html)) bad('index.html loads something from a URL (no CDN)');
  if (!/base:\s*['"]\.\/['"]/.test(read('vite.config.ts'))) bad("vite base must be './'");
  if (!existsSync(join(ROOT, 'LICENSE'))) bad('LICENSE is missing');
  return problems;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const p = checkJam();
  if (p.length) { console.error(`check-jam: ${p.length} problem(s):\n - ${p.join('\n - ')}`); process.exit(1); }
  console.log('check-jam: ok');
}

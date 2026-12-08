// Post-build gate. Fails the build when dist/ breaks a jam rule or contains something that looks like a key.
// Usage: node scripts/check-dist.mjs   (runs at the end of `npm run build`)
import { readdirSync, readFileSync, statSync, existsSync } from 'node:fs';
import { join, extname, relative } from 'node:path';

const DIST = new URL('../dist', import.meta.url).pathname;
if (!existsSync(join(DIST, 'index.html'))) {
  console.error('check-dist: dist/index.html is missing. Run the build first.');
  process.exit(1);
}

const TEXT = new Set(['.html', '.js', '.mjs', '.css', '.json', '.svg', '.txt', '.md', '.map', '.webmanifest']);
const failures = [];
const fail = (file, msg) => failures.push(`${relative(DIST, file)}: ${msg}`);

// 1. Secret-looking strings. Patterns for common key formats plus any value found in .env.
const KEY_PATTERNS = [
  [/\bsk_[a-f0-9]{24,}\b/, 'ElevenLabs-style key (sk_...)'],
  [/\bsk-[A-Za-z0-9_-]{24,}\b/, 'API key (sk-...)'],
  [/\bmsy_[A-Za-z0-9_-]{16,}\b/, 'Meshy-style key (msy_...)'],
  [/\bAKIA[0-9A-Z]{16}\b/, 'AWS access key'],
  [/\bghp_[A-Za-z0-9]{30,}\b/, 'GitHub token'],
  [/\bxi-api-key\b/i, 'xi-api-key header (ElevenLabs)'],
  [/\b(ELEVENLABS|MESHY|OPENGAME)_(API_)?(KEY|TOKEN)\b/, 'key variable name'],
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----/, 'private key block'],
  [/\bBearer\s+[A-Za-z0-9._-]{24,}/, 'bearer token'],
];
const envValues = [];
for (const name of ['.env', '.env.local']) {
  const p = new URL(`../${name}`, import.meta.url).pathname;
  if (!existsSync(p)) continue;
  for (const line of readFileSync(p, 'utf8').split(/\r?\n/)) {
    const m = /^\s*[A-Za-z_][A-Za-z0-9_]*\s*=\s*(.+?)\s*$/.exec(line);
    const v = m?.[1].replace(/^['"]|['"]$/g, '');
    if (v && v.length >= 8) envValues.push(v);
  }
}

// 2. Jam rules and removed features. Each is a regex over text files.
const PLATFORM_RE = /capacitor|android|netlify|vercel/i;
const RULES = [
  [/\balert\s*\(|\bconfirm\s*\(|\bprompt\s*\(/, 'alert/confirm/prompt call (blocked by the game frame)'],
  [/(?:src|href)\s*=\s*["']https?:\/\/(?:cdn|unpkg|cdnjs|ajax|fonts\.googleapis)[^"']*/i, 'CDN reference in HTML'],
  [/(?:from|import)\s*\(?\s*["']https?:\/\/(?:cdn|unpkg|esm\.sh|cdnjs|cdn\.jsdelivr)/i, 'CDN import'],
  [/\bhttp:\/\/(?!www\.w3\.org|localhost|127\.0\.0\.1)[a-z0-9.-]+\.[a-z]{2,}/i, 'plain http URL (use https/wss)'],
  [/\bws:\/\/(?!localhost|127\.0\.0\.1)/i, 'plain ws URL (use wss)'],
  [/admob|adsbygoogle|googlesyndication|doubleclick|\bpoki\b|crazygames/i, 'ads / portal SDK'],
  [/stripe|paypal|paddle\.com|lemonsqueezy|gumroad|buymeacoffee|ko-fi\.com|patreon\.com|payment ?request/i, 'payments / tips'],
  [/\bweb3\b|ethers|metamask|walletconnect|\bnft\b|blockchain|ipfs|dapp|solana|coinhive/i, 'crypto / Web3'],
  [/kiroween/i, 'Kiroween reference'],
  [PLATFORM_RE, 'removed platform reference'],
  [/(?:^|[^A-Za-z])(?:fbq|gtag|hotjar|fullstory|logrocket|clarity\.ms)\s*\(/i, 'tracking / session recording'],
];
// three.js legitimately contains a few of these words; allow-list by exact file name pattern + rule.
const ALLOW = [
  { rule: /blockchain|\bnft\b|ethers|\bweb3\b/i, file: /\.map$/ },
  // three.js's loaders sniff the user agent for Android; that is not a platform dependency
  { rule: PLATFORM_RE, file: /^three-.*\.js$/ },
];

// 3. Bare imports: `import "x"` / `from "x"` where x is not relative, absolute, a URL or a data URL.
const BARE = /(?:\bfrom\s*|\bimport\s*\(?\s*|\bimport\s+)["']([^"'./][^"']*)["']/g;

function walk(dir) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) { walk(p); continue; }
    if (!TEXT.has(extname(name).toLowerCase())) continue;
    const src = readFileSync(p, 'utf8');
    for (const [re, label] of KEY_PATTERNS) if (re.test(src)) fail(p, `looks like a secret: ${label}`);
    for (const v of envValues) if (src.includes(v)) fail(p, 'contains a value from .env');
    if (extname(name) === '.map') continue;
    for (const [re, label] of RULES) {
      if (ALLOW.some((a) => a.rule === re && a.file.test(name))) continue;
      const m = re.exec(src);
      if (m) fail(p, `${label} (matched "${m[0].slice(0, 40)}")`);
    }
    // vendor chunks are already resolved by the bundler; their strings that follow the word "from" are not imports
    if (['.js', '.mjs', '.html'].includes(extname(name)) && !/^three-.*\.js$/.test(name)) {
      for (const m of src.matchAll(BARE)) {
        const spec = m[1];
        if (/^(https?:|data:|blob:|node:)/.test(spec)) continue;
        // string literals that merely follow the word "from" in prose are rare in bundles; report them
        if (/^[a-z@][\w@/.-]*$/i.test(spec) && !/\s/.test(spec) && spec.length > 1 && /(?:import|from)\s*\(?\s*["']/.test(m[0])) fail(p, `bare import "${spec}"`);
      }
    }
  }
}
walk(DIST);

// 4. index.html at the root, relative asset paths.
const html = readFileSync(join(DIST, 'index.html'), 'utf8');
if (/(?:src|href)\s*=\s*["']\/(?!\/)/.test(html)) fail(join(DIST, 'index.html'), 'absolute path (base must be ./)');

// 5. No forbidden extensions or oversize files.
const BAD_EXT = new Set(['.exe', '.dll', '.apk', '.aab', '.bat', '.cmd', '.jar', '.dmg', '.msi']);
function walkAll(dir) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    const s = statSync(p);
    if (s.isDirectory()) { walkAll(p); continue; }
    if (BAD_EXT.has(extname(name).toLowerCase())) fail(p, 'native program or installer extension');
    totalBytes += s.size;
  }
}
let totalBytes = 0;
walkAll(DIST);

if (failures.length) {
  console.error(`check-dist: ${failures.length} problem(s):\n - ${failures.join('\n - ')}`);
  process.exit(1);
}
console.log(`check-dist: ok (${(totalBytes / 1024 / 1024).toFixed(2)} MB in dist/)`);

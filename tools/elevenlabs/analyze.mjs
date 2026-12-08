// Measures every file in public/audio and writes public/audio/manifest.json: files per sound, duration,
// and a gain that brings each family to its target loudness. The game reads the manifest at runtime.
//   node tools/elevenlabs/analyze.mjs
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { MPEGDecoder } from 'mpg123-decoder';
import { OUT } from './lib.mjs';

/** Loudness targets per family: RMS in dBFS for beds and speech, peak in dBFS for effects. */
export const TARGET = { voice: { rms: -20 }, sfx: { peak: -4 }, ambient: { rms: -30 }, music: { rms: -26 } };

/** Peak (0..1), RMS (0..1) and duration of decoded samples. */
export function measure(channel, sampleRate) {
  let peak = 0;
  let sum = 0;
  for (let i = 0; i < channel.length; i++) {
    const a = Math.abs(channel[i]);
    if (a > peak) peak = a;
    sum += channel[i] * channel[i];
  }
  return { peak, rms: Math.sqrt(sum / Math.max(1, channel.length)), duration: channel.length / sampleRate };
}

const db = (x) => 20 * Math.log10(Math.max(x, 1e-6));

/** Linear gain that moves a measurement to its family's target, within sane limits. */
export function gainFor(group, m) {
  const t = TARGET[group];
  const wanted = t.peak !== undefined ? t.peak - db(m.peak) : t.rms - db(m.rms);
  return Math.round(Math.pow(10, Math.max(-14, Math.min(14, wanted)) / 20) * 1000) / 1000;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const decoder = new MPEGDecoder();
  await decoder.ready;
  const manifest = {};
  for (const group of ['voice', 'sfx', 'ambient', 'music']) {
    const dir = join(OUT, group);
    if (!existsSync(dir)) continue;
    for (const f of readdirSync(dir).filter((x) => x.endsWith('.mp3')).sort()) {
      const id = f.replace(/\.mp3$/, '').replace(/_\d+$/, '');
      const r = decoder.decode(new Uint8Array(readFileSync(join(dir, f))));
      decoder.reset();
      if (!r.channelData[0]?.length) { console.error(`could not decode ${group}/${f}`); process.exitCode = 1; continue; }
      const m = measure(r.channelData[0], r.sampleRate);
      const e = (manifest[id] ??= { group, files: [], duration: 0, gain: 0 });
      e.files.push(`${group}/${f}`);
      e.duration = Math.max(e.duration, Math.round(m.duration * 100) / 100);
      // one gain per sound, from its loudest take, so takes of one sound stay matched
      e.gain = e.gain ? Math.min(e.gain, gainFor(group, m)) : gainFor(group, m);
      console.log(`${(group + '/' + f).padEnd(28)} ${m.duration.toFixed(2)}s peak ${db(m.peak).toFixed(1)} dB rms ${db(m.rms).toFixed(1)} dB gain x${gainFor(group, m)}`);
    }
  }
  if (Object.keys(manifest).length === 0) { console.log('no audio files yet, nothing written'); process.exit(0); }
  mkdirSync(OUT, { recursive: true });
  writeFileSync(join(OUT, 'manifest.json'), JSON.stringify(manifest, null, 1) + '\n');
  console.log(`manifest: ${Object.keys(manifest).length} sounds`);
}

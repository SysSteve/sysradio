// Regenerates biquad.json: the frequency response of Chromium's BiquadFilterNode (the reference
// of the Web Audio specification) for the filters of the equalizer, so the Kotlin coefficients
// (Biquad.kt) and the Vitest check run against numbers that are not our own formulas.
//   docker run --rm --user "$(id -u):$(id -g)" -v "$PWD":/work -w /work \
//     mcr.microsoft.com/playwright:v1.64.0-noble node plugins/media/fixtures/biquad-fixture.mjs
// (run from the repository root after `pnpm install`)
import { writeFileSync } from 'node:fs';
import { chromium } from '@playwright/test';

const BANDS = [32, 64, 125, 250, 500, 1000, 2000, 4000, 8000, 16000];
const TYPES = [
  'lowshelf',
  'peaking',
  'peaking',
  'peaking',
  'peaking',
  'peaking',
  'peaking',
  'peaking',
  'peaking',
  'highshelf',
];
const Q = 1.1;
const RATES = [22050, 44100, 48000];
const GAINS = [-12, -3.5, 7.5, 12];
const FREQS = [
  20, 32, 50, 64, 100, 125, 200, 250, 400, 500, 800, 1000, 1600, 2000, 3000, 4000, 6000, 8000,
  10000, 16000, 20000,
];

const browser = await chromium.launch();
const page = await browser.newPage();
const version = browser.version();
const cases = await page.evaluate(
  ({ BANDS, TYPES, Q, RATES, GAINS, FREQS }) => {
    const out = [];
    for (const sampleRate of RATES) {
      const ctx = new OfflineAudioContext(1, 128, sampleRate);
      for (const gainDb of GAINS) {
        BANDS.forEach((hz, i) => {
          const filter = ctx.createBiquadFilter();
          filter.type = TYPES[i];
          filter.frequency.value = hz;
          filter.Q.value = Q;
          filter.gain.value = gainDb;
          const freqs = new Float32Array(FREQS);
          const mag = new Float32Array(FREQS.length);
          const phase = new Float32Array(FREQS.length);
          filter.getFrequencyResponse(freqs, mag, phase);
          out.push({
            sampleRate,
            type: TYPES[i],
            hz,
            q: Q,
            gainDb,
            // null above Nyquist, where the response is undefined
            magnitude: Array.from(mag, (m, k) =>
              FREQS[k] < sampleRate / 2 ? Math.round(m * 1e6) / 1e6 : null,
            ),
          });
        });
      }
    }
    return out;
  },
  { BANDS, TYPES, Q, RATES, GAINS, FREQS },
);
await browser.close();
writeFileSync(
  new URL('./biquad.json', import.meta.url),
  JSON.stringify({
    generator: `Chromium ${version} BiquadFilterNode.getFrequencyResponse`,
    frequencies: FREQS,
    cases,
  }) + '\n',
);
console.log(`wrote ${cases.length} cases (${version})`);

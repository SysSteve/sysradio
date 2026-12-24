import { readFileSync } from 'node:fs';
import type { BrowserContext } from '@playwright/test';
import type { Station } from '../src/lib/types';

/**
 * Showcase data for the README and store images: fictional stations, artists and titles that read
 * like a real directory. Every name was checked against radio-browser.info and a web search, so
 * none belongs to a real station or a known artist. The logos (e2e/fixtures/showcase/logos) are
 * our own vector artwork; the functional tests keep the plain sample stations of src/lib/samples.ts.
 * The ids match the sample stations, so the same favourites, states and filters apply.
 */
const LOGOS = 'e2e/fixtures/showcase/logos';

function station(
  id: string,
  name: string,
  countryCode: string,
  tags: string[],
  bitrate = 128,
  language = '',
  hasLogo = true,
): Station {
  return {
    id,
    name,
    url: `https://example.org/${id}.mp3`,
    homepage: '',
    favicon: hasLogo ? `sample-logos/showcase/${id}.svg` : '',
    tags,
    country: countryCode,
    countryCode,
    language,
    codec: 'MP3',
    bitrate,
  };
}

export const SHOWCASE_STATIONS: Station[] = [
  station('s1', 'Seeblick 97.4', 'DE', ['pop', 'hits']),
  station('s2', 'Hochofen Rock', 'DE', ['rock', 'classic rock']),
  station('s3', 'Gipfelfunk Tirol', 'AT', ['schlager', 'volksmusik']),
  station('s4', 'Blue Lantern Jazz', 'CH', ['jazz', 'swing'], 192, '', false),
  station('s5', 'Weitblick Info', 'DE', ['news', 'talk'], 64),
  station('s6', 'Kammerton Klassik', 'AT', ['classical', 'klassik'], 256),
  station('s7', 'Pulsweite – Deep House, Techno & Electronica aus Berlin', 'DE', [
    'electronic',
    'house',
  ]),
  station('s8', 'Abendsee Lounge', 'CH', ['chillout', 'lounge'], 128, '', false),
  station('s9', 'Radio Volcán Azul', 'EC', ['latin', 'salsa'], 128, 'spanish'),
  station('s10', 'Brisa Vallenata Estéreo', 'CO', ['latin', 'vallenato'], 96, 'spanish'),
];

export const showcaseName = (id: string) => SHOWCASE_STATIONS.find((s) => s.id === id)!.name;

/** The title the playing station announces. */
export const NOW_PLAYING = 'Velvet Marina – Embers';

/** Song history, newest first, with the minutes before "now" each title began. */
export const SHOWCASE_SONGS = [
  { title: 'The Lantern Coast – Midnight Ferry', id: 's2', ago: 4 },
  { title: 'Brightwater Drive – Faultlines', id: 's2', ago: 9 },
  { title: 'Neon Orchard – Golden Static', id: 's1', ago: 17 },
  { title: 'Die Fernlichter – Sommer in Lissabon', id: 's1', ago: 24 },
  { title: 'Ensemble Lindenhof – Nocturne in Es', id: 's6', ago: 33 },
  { title: 'The Lantern Coast – Harbour Lights', id: 's2', ago: 26 * 60 },
  { title: 'Quartetto Aurelio – Serenade in G', id: 's6', ago: 27 * 60 },
].map((s) => ({ ...s, station: showcaseName(s.id), favicon: `sample-logos/showcase/${s.id}.svg` }));

/** localStorage entries for `open()`: the showcase directory and the announced title. */
export const showcaseStorage = (title = NOW_PLAYING) => ({
  'fake-stations': SHOWCASE_STATIONS,
  'fake-title': title,
});

/** Serves the showcase logos from the fixtures (they are not part of the app build). */
export async function serveShowcaseLogos(context: BrowserContext) {
  await context.route('**/sample-logos/showcase/*.svg', (route) => {
    const file = new URL(route.request().url()).pathname.split('/').pop()!;
    if (!/^s\d+\.svg$/.test(file)) return route.fulfill({ status: 404 });
    return route.fulfill({
      contentType: 'image/svg+xml',
      body: readFileSync(`${LOGOS}/${file}`),
    });
  });
}

/** A logo as a data URL, for the hand-built store artwork. */
export const showcaseLogo = (id: string) =>
  `data:image/svg+xml;base64,${readFileSync(`${LOGOS}/${id}.svg`).toString('base64')}`;

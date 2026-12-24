import { readFileSync } from 'node:fs';
import { expect, type BrowserContext, type Page } from '@playwright/test';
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

/** A song of the seeded history: title, station id and the minutes before "now" it began. */
interface SongSeed {
  title: string;
  id: string;
  ago: number;
}

/**
 * A station set for the store images: the directory, the announced title and the song history,
 * with the logos served to the app. The bundled set is the fictional one above; another set comes
 * from a JSON file (`SHOWCASE_FILE`), whose logos are fetched live at render time, never stored.
 */
export interface Showcase {
  stations: Station[];
  nowPlaying: string;
  songs: (SongSeed & { station: string; favicon: string })[];
  /** localStorage entries for `open()`: the directory and the announced title. */
  storage(): Record<string, unknown>;
  serveLogos(context: BrowserContext): Promise<void>;
  /** Fails unless every logo in view has loaded (and, for a fetched set, none fell back). */
  expectLogos(page: Page): Promise<void>;
}

const IDS = ['s1', 's2', 's3', 's4', 's5', 's6', 's7', 's8', 's9', 's10'];
/** What the app's logo proxy accepts: raster images up to 1 MiB (no SVG, it could carry scripts). */
const MAX_LOGO_BYTES = 1024 * 1024;

function makeShowcase(
  stations: Station[],
  nowPlaying: string,
  seeds: SongSeed[],
  remote: Map<string, string> | null,
): Showcase {
  const favicon = (id: string) =>
    remote ? `sample-logos/showcase/${id}.img` : stations.find((s) => s.id === id)!.favicon;
  const appStations = stations.map((s) => ({ ...s, favicon: favicon(s.id) }));
  const name = (id: string) => appStations.find((s) => s.id === id)!.name;
  const songs = seeds.map((s) => ({ ...s, station: name(s.id), favicon: favicon(s.id) }));

  const fetches = new Map<string, Promise<{ type: string; body: Buffer }>>();
  const failures: string[] = [];
  const fetchLogo = (id: string) => {
    const url = remote?.get(id);
    if (!url) return Promise.reject(new Error(`${id}: no logo URL`));
    let pending = fetches.get(url);
    if (!pending) {
      pending = (async () => {
        // A slow or briefly unreachable host gets three tries; then the render fails with the reason.
        for (let attempt = 1; ; attempt++) {
          try {
            const res = await fetch(url, {
              headers: { 'user-agent': 'SysRadio-screenshots' },
              signal: AbortSignal.timeout(20_000),
            });
            if (!res.ok) throw new Error(`HTTP ${res.status}`);
            const type = res.headers.get('content-type') ?? '';
            if (!/^image\//i.test(type) || /svg/i.test(type))
              throw new Error(`${type || 'no content type'} is not a raster image`);
            const body = Buffer.from(await res.arrayBuffer());
            if (body.length > MAX_LOGO_BYTES) throw new Error('logo over 1 MiB');
            return { type, body };
          } catch (e) {
            const err = e as Error & { cause?: { code?: string } };
            const why = [err.message, err.cause?.code].filter(Boolean).join(' ');
            if (attempt >= 3 || /^HTTP 4|raster|1 MiB/.test(err.message))
              throw new Error(`${id}: ${why} (${url})`);
            await new Promise((r) => setTimeout(r, 1000 * attempt));
          }
        }
      })();
      fetches.set(url, pending);
    }
    return pending;
  };

  return {
    stations: appStations,
    nowPlaying,
    songs,
    storage: () => ({ 'fake-stations': appStations, 'fake-title': nowPlaying }),
    async serveLogos(context) {
      if (!remote) return serveShowcaseLogos(context);
      await context.route('**/sample-logos/showcase/*', async (route) => {
        const file = new URL(route.request().url()).pathname.split('/').pop()!;
        const id = /^(s\d+)\.img$/.exec(file)?.[1];
        if (!id) return route.fulfill({ status: 404 });
        try {
          const { type, body } = await fetchLogo(id);
          return route.fulfill({ contentType: type, body });
        } catch (e) {
          failures.push((e as Error).message);
          return route.fulfill({ status: 404 });
        }
      });
    },
    async expectLogos(page) {
      const inView = (fetched: boolean) => {
        const visible = (el: Element) => {
          const r = el.getBoundingClientRect();
          return (
            r.width > 0 && r.bottom > 0 && r.right > 0 && r.top < innerHeight && r.left < innerWidth
          );
        };
        const broken = [...document.images]
          .filter((img) => visible(img) && (!img.complete || img.naturalWidth === 0))
          .map((img) => img.src);
        // Every station of a fetched set has a logo: a placeholder means one failed.
        const fallbacks = fetched
          ? [...document.querySelectorAll('span.logo > svg, span.placeholder')].filter(visible)
              .length
          : 0;
        return { broken, fallbacks };
      };
      // Fetch failures name the logo and the reason, so they are part of what is awaited.
      await expect
        .poll(async () => ({ ...(await page.evaluate(inView, !!remote)), failed: [...failures] }), {
          message: 'every logo in view has loaded',
          timeout: 20_000,
        })
        .toEqual({ broken: [], fallbacks: 0, failed: [] });
    },
  };
}

/** The bundled, fictional set. */
export const bundledShowcase = (): Showcase =>
  makeShowcase(SHOWCASE_STATIONS, NOW_PLAYING, SHOWCASE_SONGS, null);

/**
 * A set from a JSON file: `{ nowPlaying, stations: Station[] (ids s1 … s10, each with a favicon
 * URL), songs: { title, id, ago }[] }`, at least five songs, newest first. Extra fields are ignored.
 */
export function showcaseFromFile(file: string): Showcase {
  const data = JSON.parse(readFileSync(file, 'utf8')) as {
    nowPlaying?: unknown;
    stations?: Partial<Station>[];
    songs?: SongSeed[];
  };
  const fail = (why: string) => {
    throw new Error(`${file}: ${why}`);
  };
  if (typeof data.nowPlaying !== 'string' || !data.nowPlaying) fail('nowPlaying missing');
  if (!Array.isArray(data.stations)) fail('stations missing');
  if (!Array.isArray(data.songs) || data.songs.length < 5) fail('songs: at least 5 needed');
  const ids = data.stations!.map((s) => s.id);
  if (ids.join() !== IDS.join()) fail(`station ids must be ${IDS.join(', ')}`);
  const remote = new Map<string, string>();
  const stations = data.stations!.map((s) => {
    if (!s.name || !s.countryCode) fail(`${s.id}: name and countryCode needed`);
    if (!s.favicon || !/^https?:\/\//.test(s.favicon)) fail(`${s.id}: favicon URL needed`);
    remote.set(s.id!, s.favicon!);
    return {
      id: s.id!,
      name: s.name!,
      url: s.url || `https://example.org/${s.id}.mp3`,
      homepage: s.homepage ?? '',
      favicon: s.favicon!,
      tags: s.tags ?? [],
      country: s.country || s.countryCode!,
      countryCode: s.countryCode!,
      language: s.language ?? '',
      codec: s.codec ?? '',
      bitrate: s.bitrate ?? 0,
    };
  });
  for (const song of data.songs!)
    if (!IDS.includes(song.id)) fail(`song ${song.title}: unknown id`);
  return makeShowcase(stations, data.nowPlaying as string, data.songs!, remote);
}

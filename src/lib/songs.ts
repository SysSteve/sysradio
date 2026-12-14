/** Keep the station's full title. There is no reliable artist/title separator in ICY. */
export interface Song {
  title: string;
  station: string;
  heardAt: number;
  /** The station that played it. Only a hint to look the station up again, never a station. */
  stationId?: string;
  /** Logo address of that station, for the small logo in the list. */
  favicon?: string;
}

export const SONG_HISTORY_LIMIT = 100;

function clean(text: string) {
  return text.trim().replace(/\s+/gu, ' ').normalize();
}

/** A like belongs to the title, even when another station plays it. */
export function songKey(title: string) {
  return clean(title)
    .replace(/ [–—] /g, ' - ')
    .toLowerCase();
}

export function songFromTitle(
  title: string,
  station: string,
  heardAt: number,
  origin: { stationId?: unknown; favicon?: unknown } = {},
): Song | null {
  const text = clean(title);
  if (!text || songKey(text) === songKey(station)) return null;
  const song: Song = { title: text, station, heardAt };
  if (typeof origin.stationId === 'string' && origin.stationId) song.stationId = origin.stationId;
  if (typeof origin.favicon === 'string' && origin.favicon) song.favicon = origin.favicon;
  return song;
}

export function addToHistory(history: Song[], song: Song): Song[] {
  const first = history[0];
  // Some stations repeat every title. Reconnecting can also resend the current one.
  if (
    first &&
    first.station === song.station &&
    songKey(first.title) === songKey(song.title) &&
    Math.abs(song.heardAt - first.heardAt) < 30 * 60_000
  )
    return history;
  return [song, ...history.slice(0, SONG_HISTORY_LIMIT - 1)];
}

export function restoreSongs(raw: unknown, liked: boolean): Song[] {
  if (!Array.isArray(raw)) return [];
  const songs: Song[] = [];
  const seen = new Set<string>();
  for (const value of raw) {
    if (
      typeof value?.title !== 'string' ||
      typeof value.station !== 'string' ||
      !Number.isSafeInteger(value.heardAt) ||
      value.heardAt < 0 ||
      !Number.isFinite(new Date(value.heardAt).getTime())
    )
      continue;
    const song = songFromTitle(value.title, value.station, value.heardAt, value);
    if (!song) continue;
    if (liked) {
      const key = songKey(song.title);
      if (seen.has(key)) continue;
      seen.add(key);
    }
    songs.push(song);
    if (!liked && songs.length === SONG_HISTORY_LIMIT) break;
  }
  return songs;
}

export const services = ['Spotify', 'Apple Music', 'YouTube'] as const;

/** Only explicit searches leave the app. Never use a stream-supplied URL as a destination. */
export function songSearchUrl(service: (typeof services)[number], title: string) {
  const query = encodeURIComponent(title);
  switch (service) {
    case 'Spotify':
      return `https://open.spotify.com/search/${query}`;
    case 'Apple Music':
      return `https://music.apple.com/search?term=${query}`;
    case 'YouTube':
      return `https://www.youtube.com/results?search_query=${query}`;
  }
}

export interface DayGroup {
  /** `today`, `yesterday` or the local date as `YYYY-MM-DD`. */
  day: 'today' | 'yesterday' | string;
  items: Song[];
}

function localDay(time: number | Date) {
  const date = new Date(time);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** Groups by local calendar day (local midnight is the border), in order of first appearance. */
export function groupByDay(songs: Song[], now: number): DayGroup[] {
  const current = new Date(now);
  const today = localDay(current);
  const yesterday = localDay(
    new Date(current.getFullYear(), current.getMonth(), current.getDate() - 1),
  );
  const groups = new Map<string, DayGroup>();
  for (const song of songs) {
    const key = localDay(song.heardAt);
    let group = groups.get(key);
    if (!group) {
      group = { day: key === today ? 'today' : key === yesterday ? 'yesterday' : key, items: [] };
      groups.set(key, group);
    }
    group.items.push(song);
  }
  return [...groups.values()];
}

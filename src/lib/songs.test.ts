import { describe, expect, it } from 'vitest';
import {
  addToHistory,
  groupByDay,
  restoreSongs,
  songFromTitle,
  songSearchUrl,
  type Song,
} from './songs';

const song: Song = { title: 'Yol – Gün Işığı', station: 'Radio 1', heardAt: 123 };

describe('stream titles', () => {
  it('ignores empty titles and station identifiers, keeps unstructured metadata intact', () => {
    expect(songFromTitle('   ', 'Radio', 1)).toBeNull();
    expect(songFromTitle('  RADIO  1 ', 'Radio 1', 1)).toBeNull();
    expect(songFromTitle('  On Air  09–11 ', 'Radio', 1)?.title).toBe('On Air 09–11');
  });

  it('skips repeated metadata but keeps later plays and different stations', () => {
    const history = [song];
    expect(addToHistory(history, { ...song, title: 'YOL - Gün Işığı', heardAt: 150 })).toBe(
      history,
    );
    expect(addToHistory(history, { ...song, heardAt: 3_600_000 })).toHaveLength(2);
    const other = { ...song, station: 'Radio 2' };
    expect(addToHistory(addToHistory(history, other), song)).toEqual([song, other, song]);
  });

  it('caps history, but keeps older likes and removes duplicate likes across stations', () => {
    const many = Array.from({ length: 110 }, (_, i) => ({ ...song, title: String(i) }));
    expect(addToHistory(many, song)).toEqual([song, ...many.slice(0, 99)]);
    expect(restoreSongs(many, false)).toEqual(many.slice(0, 100));
    expect(restoreSongs([song, { ...song, station: 'Other' }, ...many], true)).toEqual([
      song,
      ...many,
    ]);
  });

  it('accepts a missing store and rejects broken entries without losing the rest', () => {
    expect(restoreSongs(undefined, false)).toEqual([]);
    expect(
      restoreSongs([null, {}, false, { ...song, heardAt: Number.MAX_SAFE_INTEGER }, song], true),
    ).toEqual([song]);
  });

  it('encodes the stream title as one search term on the selected service', () => {
    const title = 'Çığ / A&B? #1';
    const spotify = new URL(songSearchUrl('Spotify', title));
    expect(spotify.origin).toBe('https://open.spotify.com');
    expect(spotify.pathname.split('/')).toEqual(['', 'search', encodeURIComponent(title)]);
    expect(new URL(songSearchUrl('Apple Music', title)).searchParams.get('term')).toBe(title);
    expect(new URL(songSearchUrl('YouTube', title)).searchParams.get('search_query')).toBe(title);
  });
});

describe('station origin and day groups', () => {
  it('restores station id and logo when present and accepts old entries without them', () => {
    const full = { ...song, stationId: 'abc', favicon: 'https://example.org/logo.png' };
    expect(restoreSongs([full, song], false)).toEqual([full, song]);
    const odd = restoreSongs([{ ...song, stationId: 7, favicon: { x: 1 } }], false);
    expect(odd).toEqual([song]);
    expect('stationId' in odd[0]!).toBe(false);
    expect(restoreSongs([{ ...song, stationId: '', favicon: '' }], false)[0]).toEqual(song);
  });

  it('groupByDay puts today, yesterday and older days in order', () => {
    const now = new Date(2026, 11, 14, 0, 30).getTime();
    const at = (y: number, m: number, d: number, h: number, min = 0) => ({
      ...song,
      title: `${y}-${m}-${d} ${h}:${min}`,
      heardAt: new Date(y, m, d, h, min).getTime(),
    });
    const items = [
      at(2026, 11, 14, 0, 10),
      at(2026, 11, 13, 23, 59),
      at(2026, 11, 13, 8),
      at(2026, 11, 12, 22),
      at(2025, 11, 31, 23, 59),
    ];
    const groups = groupByDay(items, now);
    expect(groups.map((g) => g.day)).toEqual(['today', 'yesterday', '2026-12-12', '2025-12-31']);
    expect(groups.map((g) => g.items.length)).toEqual([1, 2, 1, 1]);
    expect(groupByDay([], now)).toEqual([]);
  });

  it('keeps the title text unchanged apart from white space', () => {
    const weird = [
      '🎵 Ünïcode ✨ – Tïtel',
      'مرحبا – أغنية جميلة',
      'x'.repeat(200),
      'A\u00a0\t B\n  C',
    ];
    expect(weird.map((t) => songFromTitle(t, 'Radio', 1)?.title)).toEqual([
      '🎵 Ünïcode ✨ – Tïtel',
      'مرحبا – أغنية جميلة',
      'x'.repeat(200),
      'A B C',
    ]);
    expect(songSearchUrl('YouTube', weird[1]!)).toContain(encodeURIComponent(weird[1]!));
  });
});

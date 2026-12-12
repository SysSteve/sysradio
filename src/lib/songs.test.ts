import { describe, expect, it } from 'vitest';
import { addToHistory, restoreSongs, songFromTitle, songSearchUrl, type Song } from './songs';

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

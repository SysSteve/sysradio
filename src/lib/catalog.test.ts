import { expect, it } from 'vitest';
import {
  GENRES,
  QUICK_GENRES,
  REGIONS,
  displayName,
  genresFor,
  localisedFacets,
  quickGenres,
} from './catalog';

it('regions contain Ecuador and Colombia, codes are unique', () => {
  expect(REGIONS.latam).toEqual(expect.arrayContaining(['EC', 'CO']));
  expect(new Set(REGIONS.latam).size).toBe(REGIONS.latam.length);
  expect(new Set(GENRES.map(([key]) => key)).size).toBe(GENRES.length);
});

it('localises country and language names', () => {
  const ec = { value: 'EC', code: 'EC', name: 'Ecuador', count: 1 };
  expect(displayName({ ...ec, value: 'DE', code: 'DE', name: 'Germany' }, 'de', 'region')).toBe(
    'Deutschland',
  );
  expect(
    displayName({ value: 'german', code: 'de', name: 'german', count: 1 }, 'fr', 'language'),
  ).toBe('allemand');
  expect(
    displayName({ value: 'klingon', code: '', name: 'klingon', count: 1 }, 'de', 'language'),
  ).toBe('Klingon');
  expect(
    localisedFacets(
      [ec, { value: 'AT', code: 'AT', name: 'Austria', count: 2 }],
      'es',
      'region',
    ).map((f) => f.label),
  ).toEqual(['Austria', 'Ecuador']);
});

it('offers Christmas as the first genre only in the holiday season', () => {
  const winter = new Date(2026, 11, 20);
  const spring = new Date(2027, 1, 15);
  expect(quickGenres(winter)[0]).toEqual(['christmas', 'christmas']);
  expect(quickGenres(winter)).toHaveLength(QUICK_GENRES + 1);
  expect(genresFor(winter)[0]?.[0]).toBe('christmas');
  expect(quickGenres(spring)).toEqual(GENRES.slice(0, QUICK_GENRES));
  expect(genresFor(spring)).toBe(GENRES);
  expect(new Set(genresFor(winter).map(([key]) => key)).size).toBe(genresFor(winter).length);
});

/**
 * Timing and choice of the little winter scenes in the player. Pure logic: the random source
 * is passed in, so tests (and the component) can drive it deterministically.
 */
export const SCENE_IDS = [
  'dancer',
  'sneeze',
  'sled',
  'reindeer',
  'avalanche',
  'penguin',
  'gift',
  'cat',
] as const;
export type SceneId = (typeof SCENE_IDS)[number];

/** The rare one: at least this many other scenes must run between two of them. */
export const RARE_SCENE: SceneId = 'gift';
export const RARE_GAP = 3;

/** Milliseconds until the first scene after start: 20–40 s. */
export function firstDelay(random: () => number): number {
  return 20_000 + random() * 20_000;
}

/** Milliseconds between the end of a scene and the next start: 60–180 s. */
export function nextDelay(random: () => number): number {
  return 60_000 + random() * 120_000;
}

/** Remembers what ran last, so no scene repeats and the rare one stays rare. */
export class SceneChooser {
  last: SceneId | null = null;
  /** Scenes since the rare one last ran (counts from the start, so it never comes first). */
  #sinceRare = 0;

  pick(random: () => number): SceneId {
    const candidates = SCENE_IDS.filter(
      (id) => id !== this.last && (id !== RARE_SCENE || this.#sinceRare >= RARE_GAP),
    );
    const id =
      candidates[Math.min(candidates.length - 1, Math.floor(random() * candidates.length))]!;
    this.#sinceRare = id === RARE_SCENE ? 0 : this.#sinceRare + 1;
    this.last = id;
    return id;
  }
}

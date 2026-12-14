import { describe, expect, it, vi } from 'vitest';
import type { LogoPalette } from './logo-palette';
import { SleeveState } from './sleeve-state.svelte';

function deferred() {
  let resolve!: (p: LogoPalette | null) => void;
  const promise = new Promise<LogoPalette | null>((r) => (resolve = r));
  return { promise, resolve };
}
const pal = (hue: number): LogoPalette => ({ hue, edge: '#000000', natural: 48 });
const tick = () => new Promise((r) => setTimeout(r, 0));

describe('SleeveState', () => {
  it('stale palette of the previous station is dropped', async () => {
    const a = deferred();
    const b = deferred();
    const state = new SleeveState({ get: (url) => (url === 'a' ? a.promise : b.promise) });
    state.follow('a');
    state.follow('b');
    a.resolve(pal(10));
    await tick();
    expect(state.palette).toBeNull();
    b.resolve(pal(200));
    await tick();
    expect(state.palette?.hue).toBe(200);
  });

  it('empty url gives the neutral sleeve', async () => {
    const get = vi.fn(async () => pal(10));
    const state = new SleeveState({ get });
    state.follow('a');
    await tick();
    expect(state.palette?.hue).toBe(10);
    state.follow('');
    expect(state.palette).toBeNull();
    await tick();
    expect(get).toHaveBeenCalledTimes(1);
  });

  it('drops the old palette at once when the url changes', async () => {
    const b = deferred();
    const state = new SleeveState({ get: async (url) => (url === 'a' ? pal(10) : b.promise) });
    state.follow('a');
    await tick();
    state.follow('b');
    expect(state.palette).toBeNull();
  });
});

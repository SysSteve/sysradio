import { describe, expect, it, vi } from 'vitest';
import { LogoPaletteCache } from './logo-palette';

const red = () => {
  const data = new Uint8ClampedArray(16 * 16 * 4);
  for (let i = 0; i < data.length; i += 4) data.set([224, 16, 16, 255], i);
  return { data, width: 16, height: 16, natural: 300 };
};

describe('LogoPaletteCache', () => {
  it('caches per url and loads once for parallel calls', async () => {
    const load = vi.fn(async () => red());
    const c = new LogoPaletteCache(load);
    const [a, b] = await Promise.all([c.get('a'), c.get('a')]);
    expect(load).toHaveBeenCalledTimes(1);
    expect(a).toEqual(b);
    expect(a?.natural).toBe(300);
    expect(a?.hue).not.toBeNull();
  });
  it('a loader that throws or returns null gives null and is cached', async () => {
    const bad = vi.fn(async () => {
      throw new Error('boom');
    });
    const none = vi.fn(async () => null);
    const c = new LogoPaletteCache(
      (u) => (u === 'bad' ? bad() : none()) as Promise<ReturnType<typeof red> | null>,
    );
    expect(await c.get('bad')).toBeNull();
    expect(await c.get('bad')).toBeNull();
    expect(await c.get('none')).toBeNull();
    expect(await c.get('none')).toBeNull();
    expect(bad).toHaveBeenCalledTimes(1);
    expect(none).toHaveBeenCalledTimes(1);
  });
  it('evicts the oldest entry beyond max', async () => {
    const load = vi.fn(async () => red());
    const c = new LogoPaletteCache(load, 2);
    await c.get('a');
    await c.get('b');
    await c.get('c');
    expect(load).toHaveBeenCalledTimes(3);
    await c.get('a');
    expect(load).toHaveBeenCalledTimes(4);
  });
});

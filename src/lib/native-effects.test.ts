import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { headroom } from './eq';
import { NativeEffects } from './native-effects';
import type { NativeMedia } from './native-media';

/** Records the effect calls and lets the test push spectrum events. */
function fakeNative() {
  const calls: [string, ...unknown[]][] = [];
  let spectrumHandler: ((event: { bins: number[]; sampleRate: number }) => void) | null = null;
  const native = {
    setEq: vi.fn(async (...args: unknown[]) => void calls.push(['setEq', ...args])),
    setSpectrum: vi.fn(async (enabled: boolean) => void calls.push(['setSpectrum', enabled])),
    onSpectrum: vi.fn(async (handler: typeof spectrumHandler) => {
      spectrumHandler = handler;
      return () => {
        spectrumHandler = null;
      };
    }),
  } as unknown as NativeMedia;
  return {
    native,
    calls,
    emit: (bins: number[], sampleRate = 44100) => spectrumHandler?.({ bins, sampleRate }),
    listening: () => spectrumHandler !== null,
  };
}

describe('NativeEffects', () => {
  let time = 0;
  const now = () => time;
  beforeEach(() => {
    vi.useFakeTimers();
    time = 1000;
  });
  afterEach(() => vi.useRealTimers());

  const advance = (ms: number) => {
    time += ms;
    vi.advanceTimersByTime(ms);
  };

  it('sends the equalizer with the pre-gain of the web chain, and zero when off', () => {
    const fake = fakeNative();
    const effects = new NativeEffects(fake.native, now);
    const gains = [6, 4, 0, 0, 0, 0, 0, 0, -2, 5];
    effects.setEq(true, gains);
    effects.setEq(false, gains);
    expect(fake.calls).toEqual([
      ['setEq', true, gains, headroom(gains)],
      ['setEq', false, gains, 0],
    ]);
    expect(headroom(gains)).toBe(-3);
  });

  it('switches the spectrum on with the first poll and delivers the latest bins', async () => {
    const fake = fakeNative();
    const effects = new NativeEffects(fake.native, now);
    const out = new Uint8Array(128);
    expect(effects.spectrum(out)).toBe(false); // nothing yet
    await Promise.resolve();
    expect(fake.calls).toEqual([['setSpectrum', true]]);
    expect(fake.listening()).toBe(true);

    fake.emit(
      Array.from({ length: 128 }, (_, i) => i * 2),
      22050,
    );
    expect(effects.spectrum(out)).toBe(true);
    expect(out[0]).toBe(0);
    expect(out[100]).toBe(200);
    expect(effects.sampleRate).toBe(22050);
    expect(effects.bins).toBe(128);
    // Polling again does not ask native again.
    effects.spectrum(out);
    expect(fake.calls).toEqual([['setSpectrum', true]]);
  });

  it('clamps and fills damaged events', () => {
    const fake = fakeNative();
    const effects = new NativeEffects(fake.native, now);
    const out = new Uint8Array(128);
    effects.spectrum(out);
    fake.emit([-5, 300, Number.NaN, 12.4]);
    expect(effects.spectrum(out)).toBe(true);
    expect([...out.slice(0, 5)]).toEqual([0, 255, 0, 12, 0]);
  });

  it('reports "no data" once the events stop and switches off when nobody polls', () => {
    const fake = fakeNative();
    const effects = new NativeEffects(fake.native, now);
    const out = new Uint8Array(128);
    effects.spectrum(out);
    fake.emit(new Array(128).fill(100));
    expect(effects.spectrum(out)).toBe(true);
    advance(700);
    expect(effects.spectrum(out)).toBe(false); // stale: playback stopped
    advance(2000); // no poll any more (view hidden)
    expect(fake.calls).toContainEqual(['setSpectrum', false]);
    // Visible again: switched on again.
    effects.spectrum(out);
    expect(fake.calls.filter((c) => c[0] === 'setSpectrum')).toEqual([
      ['setSpectrum', true],
      ['setSpectrum', false],
      ['setSpectrum', true],
    ]);
  });

  it('keeps running when native calls fail', async () => {
    const fake = fakeNative();
    (fake.native.setEq as ReturnType<typeof vi.fn>).mockRejectedValue(new Error('no service'));
    (fake.native.setSpectrum as ReturnType<typeof vi.fn>).mockRejectedValue(
      new Error('no service'),
    );
    const effects = new NativeEffects(fake.native, now);
    effects.setEq(true, new Array(10).fill(0));
    expect(effects.spectrum(new Uint8Array(128))).toBe(false);
    await Promise.resolve();
    await Promise.resolve();
    // A failed switch-on is tried again with the next poll.
    effects.spectrum(new Uint8Array(128));
    expect(fake.native.setSpectrum).toHaveBeenCalledTimes(2);
    expect(await effects.ensure()).toBe(true);
  });
});

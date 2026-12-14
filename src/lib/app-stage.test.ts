// @vitest-environment jsdom
import { tick } from 'svelte';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AppState } from './app.svelte';
import { browserPlatform, type Platform } from './platform';

/** A platform that records the fullscreen and wake-lock calls and lets the test leave fullscreen. */
function fakePlatform(search = '', startFullscreen = false) {
  const platform = browserPlatform(search);
  const calls: string[] = [];
  const awake: boolean[] = [];
  let fullscreen = startFullscreen;
  const handlers = new Set<(on: boolean) => void>();
  const fake: Platform = {
    ...platform,
    async setFullscreen(on) {
      calls.push(`setFullscreen(${on})`);
      fullscreen = on;
    },
    async isFullscreen() {
      return fullscreen;
    },
    async onFullscreenChange(handler) {
      handlers.add(handler);
      return () => void handlers.delete(handler);
    },
    async keepAwake(on) {
      awake.push(on);
    },
  };
  return {
    fake,
    calls,
    awake,
    handlers,
    /** The user leaves fullscreen outside the app (green button, Win+Down). */
    leave() {
      fullscreen = false;
      for (const h of [...handlers]) h(false);
    },
  };
}

async function start(search = '', startFullscreen = false) {
  const rig = fakePlatform(search, startFullscreen);
  const app = new AppState(rig.fake, new Audio());
  await app.init();
  return { app, ...rig };
}

/** Pretends a station plays (the real player needs an audio device). */
async function setStatus(app: AppState, status: 'idle' | 'playing' | 'error') {
  (app.player as unknown as { status: string }).status = status;
  await tick();
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => (resolve = r));
  return { promise, resolve };
}

describe('stage', () => {
  beforeEach(() => localStorage.clear());

  it('opening goes fullscreen; the wake lock follows stage, fullscreen and playback', async () => {
    const { app, awake, calls } = await start();
    await setStatus(app, 'playing');
    await app.openStage();
    await tick();
    expect(app.stageOpen).toBe(true);
    expect(calls).toEqual(['setFullscreen(true)']);
    expect(awake.at(-1)).toBe(true);
  });

  it('leaving fullscreen outside the app closes the stage and releases the wake lock', async () => {
    const { app, awake, leave } = await start();
    await setStatus(app, 'playing');
    await app.openStage();
    await tick();
    expect(awake.at(-1)).toBe(true);
    leave();
    expect(app.stageOpen).toBe(false);
    expect(awake.at(-1)).toBe(false);
  });

  it('stop or sleep timer releases the wake lock while the stage stays open', async () => {
    const { app, awake } = await start();
    await setStatus(app, 'playing');
    await app.openStage();
    await tick();
    await setStatus(app, 'idle');
    expect(app.stageOpen).toBe(true);
    expect(awake.at(-1)).toBe(false);
    await setStatus(app, 'playing');
    expect(awake.at(-1)).toBe(true);
    await setStatus(app, 'error');
    expect(app.stageOpen).toBe(true);
    expect(awake.at(-1)).toBe(false);
  });

  it('asks only when the value changes', async () => {
    const { app, awake } = await start();
    await setStatus(app, 'idle');
    await app.openStage();
    await tick();
    await setStatus(app, 'playing');
    await setStatus(app, 'playing');
    expect(awake).toEqual([true]);
  });

  it('closing the stage restores the window and releases the wake lock', async () => {
    const { app, awake, calls } = await start();
    await setStatus(app, 'playing');
    await app.openStage();
    await tick();
    await app.closeStage();
    expect(app.stageOpen).toBe(false);
    expect(calls).toEqual(['setFullscreen(true)', 'setFullscreen(false)']);
    expect(awake.at(-1)).toBe(false);
    await app.closeStage();
    expect(calls.filter((c) => c === 'setFullscreen(false)')).toHaveLength(1);
  });

  it('leaves a window that was fullscreen before alone', async () => {
    const { app, calls } = await start('', true);
    await app.openStage();
    await app.closeStage();
    expect(calls).toEqual([]);
  });

  it('after leaving fullscreen outside the app, closing does not toggle it again', async () => {
    const { app, calls, leave } = await start();
    await app.openStage();
    leave();
    await app.closeStage();
    expect(calls).toEqual(['setFullscreen(true)']);
  });

  it('stops listening for fullscreen changes once closed', async () => {
    const { app, handlers } = await start();
    await app.openStage();
    expect(handlers.size).toBe(1);
    await app.closeStage();
    expect(handlers.size).toBe(0);
  });

  it('TV opens without touching the window and never asks for a wake lock', async () => {
    const { app, calls, awake } = await start('?simulate=tv');
    await setStatus(app, 'playing');
    await app.openStage();
    await tick();
    expect(app.stageOpen).toBe(true);
    expect(calls).toEqual([]);
    expect(awake).toEqual([]);
    await app.closeStage();
    expect(calls).toEqual([]);
  });

  it('a failing platform does not keep the stage from opening or closing', async () => {
    const rig = fakePlatform();
    rig.fake.setFullscreen = async () => {
      throw new Error('denied');
    };
    rig.fake.keepAwake = async () => {
      throw new Error('denied');
    };
    const app = new AppState(rig.fake, new Audio());
    await app.init();
    await setStatus(app, 'playing');
    await app.openStage();
    await tick();
    expect(app.stageOpen).toBe(true);
    await app.closeStage();
    expect(app.stageOpen).toBe(false);
  });

  it('a hidden window (tray, minimized) releases the wake lock and asks again when shown', async () => {
    const { app, awake } = await start();
    await setStatus(app, 'playing');
    await app.openStage();
    await tick();
    expect(awake.at(-1)).toBe(true);
    const visibility = vi.spyOn(document, 'visibilityState', 'get');
    visibility.mockReturnValue('hidden');
    document.dispatchEvent(new Event('visibilitychange'));
    await tick();
    expect(app.stageOpen).toBe(true);
    expect(awake.at(-1)).toBe(false);
    visibility.mockReturnValue('visible');
    document.dispatchEvent(new Event('visibilitychange'));
    await tick();
    expect(awake.at(-1)).toBe(true);
    visibility.mockRestore();
  });

  it('switching to the floating player closes the stage and releases the wake lock', async () => {
    const { app, awake, calls } = await start();
    await setStatus(app, 'playing');
    await app.openStage();
    await tick();
    await app.setMini(true);
    await tick();
    expect(app.stageOpen).toBe(false);
    expect(awake.at(-1)).toBe(false);
    expect(calls.at(-1)).toBe('setFullscreen(false)');
  });

  it('the floating player waits for the stage to leave fullscreen before hiding the window', async () => {
    const { app, fake, calls } = await start();
    await app.openStage();
    const leaving = deferred<void>();
    fake.setFullscreen = async (on) => {
      calls.push(`setFullscreen(${on})`);
      if (!on) await leaving.promise;
      calls.push(`done(${on})`);
    };
    fake.setMiniMode = async (on) => {
      calls.push(`setMiniMode(${on})`);
    };
    const switching = app.setMini(true);
    await tick();
    expect(calls).toEqual(['setFullscreen(true)', 'setFullscreen(false)']);
    leaving.resolve();
    await switching;
    expect(calls).toEqual([
      'setFullscreen(true)',
      'setFullscreen(false)',
      'done(false)',
      'setMiniMode(true)',
    ]);
  });

  it('closing while the fullscreen state is still being asked never goes fullscreen', async () => {
    const { app, fake, calls } = await start();
    const asked = deferred<boolean>();
    let pending = false;
    fake.isFullscreen = () => {
      pending = true;
      return asked.promise;
    };
    const opening = app.openStage();
    await vi.waitFor(() => expect(pending).toBe(true));
    await app.closeStage();
    asked.resolve(false);
    await opening;
    expect(calls).toEqual([]);
  });
});

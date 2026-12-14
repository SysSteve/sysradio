// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import type { NativeMedia } from './native-media';
import {
  backButton,
  browserPlatform,
  DESKTOP_CAPABILITIES,
  desktopFullscreen,
  mobileFullscreen,
  osFamily,
  simulatedCapabilities,
  tauriCapabilities,
  type Capabilities,
} from './platform';

const DESKTOP_ONLY: (keyof Capabilities)[] = [
  'tray',
  'miniWindow',
  'alwaysOnTop',
  'autostart',
  'keyboardShortcuts',
];

describe('simulatedCapabilities', () => {
  it('is the full desktop set without a parameter', () => {
    expect(simulatedCapabilities('')).toEqual(DESKTOP_CAPABILITIES);
    expect(simulatedCapabilities('?other=1')).toEqual(DESKTOP_CAPABILITIES);
    expect(simulatedCapabilities('?simulate=unknown')).toEqual(DESKTOP_CAPABILITIES);
    expect(DESKTOP_CAPABILITIES).toMatchObject({
      form: 'desktop',
      tray: true,
      closeToTrayDefault: true,
      miniWindow: true,
      alwaysOnTop: true,
      autostart: true,
      globalShortcuts: 'yes',
      keyboardShortcuts: true,
      updates: 'install',
      equalizer: true,
      spectrum: true,
      mediaControls: 'web',
      appVolume: true,
      festive: true,
    });
  });

  it.each(['phone', 'tv'] as const)(
    '%s has no desktop features and notifies about updates',
    (form) => {
      const caps = simulatedCapabilities(`?simulate=${form}`);
      expect(caps.form).toBe(form);
      for (const key of DESKTOP_ONLY) expect(caps[key], key).toBe(false);
      expect(caps.globalShortcuts).toBe('no');
      expect(caps.updates).toBe('notify');
      expect(caps.mediaControls).toBe('web');
    },
  );

  it('only the TV drops the holiday animation', () => {
    for (const sim of ['', 'phone', 'wayland', 'notify'])
      expect(simulatedCapabilities(`?simulate=${sim}`).festive).toBe(true);
    expect(simulatedCapabilities('?simulate=tv').festive).toBe(false);
  });

  it('wayland only changes the system-wide shortcuts', () => {
    expect(simulatedCapabilities('?simulate=wayland')).toEqual({
      ...DESKTOP_CAPABILITIES,
      globalShortcuts: 'wayland',
    });
  });

  it('store is the TV set without any update mechanism', () => {
    const caps = simulatedCapabilities('?simulate=store');
    expect(caps.form).toBe('tv');
    expect(caps.updates).toBe('none');
    expect(caps).toEqual({ ...simulatedCapabilities('?simulate=tv'), updates: 'none' });
  });

  it('the browser variant of a store build never reports an update', async () => {
    localStorage.setItem('sysradio:fake-update', '9.9.9');
    try {
      expect(await browserPlatform('?simulate=store').checkUpdate()).toBeNull();
      expect(await browserPlatform('?simulate=tv').checkUpdate()).not.toBeNull();
    } finally {
      localStorage.clear();
    }
  });

  it('notify only changes the update mode', () => {
    expect(simulatedCapabilities('?simulate=notify')).toEqual({
      ...DESKTOP_CAPABILITIES,
      updates: 'notify',
    });
  });
});

describe('osFamily', () => {
  it('recognises the platforms by user agent', () => {
    expect(osFamily('Mozilla/5.0 (Windows NT 10.0; Win64; x64)')).toBe('windows');
    expect(osFamily('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)')).toBe('macos');
    expect(osFamily('Mozilla/5.0 (X11; Linux x86_64)')).toBe('linux');
    expect(osFamily('Mozilla/5.0 (Linux; Android 15; Pixel 9)')).toBe('android');
    expect(osFamily('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)')).toBe('ios');
  });
});

describe('tauriCapabilities, store build', () => {
  const android = { os: 'android', bundle: null, wayland: false, tv: true } as const;

  it('a store build on mobile has no updates at all', () => {
    expect(tauriCapabilities({ ...android, store: true }).updates).toBe('none');
    expect(tauriCapabilities({ ...android, tv: false, store: true }).updates).toBe('none');
  });

  it('without the store flag mobile still notifies', () => {
    expect(tauriCapabilities(android).updates).toBe('notify');
    expect(tauriCapabilities({ ...android, store: false }).updates).toBe('notify');
  });
});

describe('tauriCapabilities', () => {
  const base = { wayland: false };
  it('keeps Windows and macOS as before', () => {
    for (const [os, bundle] of [
      ['windows', 'nsis'],
      ['windows', 'msi'],
      ['macos', 'app'],
    ] as const) {
      expect(tauriCapabilities({ ...base, os, bundle })).toEqual(DESKTOP_CAPABILITIES);
    }
  });

  it('installs AppImage updates, notifies for deb and rpm, and does not close to the tray', () => {
    const appImage = tauriCapabilities({ ...base, os: 'linux', bundle: 'appimage' });
    expect(appImage.updates).toBe('install');
    expect(appImage.closeToTrayDefault).toBe(false);
    for (const bundle of ['deb', 'rpm']) {
      expect(tauriCapabilities({ ...base, os: 'linux', bundle }).updates).toBe('notify');
    }
    expect(tauriCapabilities({ ...base, os: 'linux', bundle: null }).updates).toBe('notify');
  });

  it('switches Linux to native media controls when the shell offers them', () => {
    const linux = { os: 'linux', bundle: 'deb' } as const;
    expect(tauriCapabilities({ ...base, ...linux }).mediaControls).toBe('web');
    expect(tauriCapabilities({ ...base, ...linux, nativeMediaControls: true }).mediaControls).toBe(
      'native',
    );
    expect(
      tauriCapabilities({ ...base, os: 'windows', bundle: 'nsis', nativeMediaControls: true })
        .mediaControls,
    ).toBe('web');
  });

  it('reports Wayland only on Linux', () => {
    expect(
      tauriCapabilities({ os: 'linux', bundle: 'appimage', wayland: true }).globalShortcuts,
    ).toBe('wayland');
    expect(
      tauriCapabilities({ os: 'linux', bundle: 'appimage', wayland: false }).globalShortcuts,
    ).toBe('yes');
    expect(
      tauriCapabilities({ os: 'windows', bundle: 'nsis', wayland: true }).globalShortcuts,
    ).toBe('yes');
  });

  it('gives mobile systems the phone form, or tv when the device says so', () => {
    for (const os of ['android', 'ios'] as const) {
      const caps = tauriCapabilities({ ...base, os, bundle: null });
      expect(caps.form).toBe('phone');
      expect(caps.updates).toBe('notify');
      for (const key of DESKTOP_ONLY) expect(caps[key], key).toBe(false);
    }
    expect(tauriCapabilities({ ...base, os: 'android', bundle: null, tv: true }).form).toBe('tv');
    const tv = tauriCapabilities({ ...base, os: 'android', bundle: null, tv: true });
    expect(tv.festive).toBe(false);
    const phone = tauriCapabilities({ ...base, os: 'android', bundle: null });
    expect(phone.festive).toBe(true);
  });

  it('lets the native player own the media controls on Android and iOS, with equalizer and spectrum on Android only', () => {
    for (const os of ['android', 'ios'] as const) {
      const caps = tauriCapabilities({ ...base, os, bundle: null });
      expect(caps.mediaControls, os).toBe('native');
      expect(caps.equalizer, os).toBe(os === 'android');
      expect(caps.spectrum, os).toBe(os === 'android');
    }
  });
});

describe('backButton', () => {
  /** A media plugin that only knows the back event; `press` is the hardware button. */
  function fakePlugin() {
    const handlers = new Set<() => void>();
    const native = {
      onBack: vi.fn(async (handler: () => void) => {
        handlers.add(handler);
        return () => void handlers.delete(handler);
      }),
    } as unknown as NativeMedia;
    return { native, press: () => handlers.forEach((handler) => handler()) };
  }
  const tauriBack = () => vi.fn(async (_handler: () => void) => () => {});

  it("takes the media plugin's back event on Android, not Tauri's", async () => {
    const plugin = fakePlugin();
    const tauri = tauriBack();
    const handler = vi.fn();
    const off = await backButton('android', plugin.native, tauri)(handler);
    plugin.press();
    expect(handler).toHaveBeenCalledTimes(1);
    expect(tauri).not.toHaveBeenCalled();
    off();
    plugin.press();
    expect(handler).toHaveBeenCalledTimes(1);
  });

  it("falls back to Tauri's back button without the native player", async () => {
    const tauri = tauriBack();
    const handler = vi.fn();
    await backButton('android', null, tauri)(handler);
    expect(tauri).toHaveBeenCalledWith(handler);
  });

  it('listens to nothing elsewhere', async () => {
    const plugin = fakePlugin();
    const tauri = tauriBack();
    for (const os of ['ios', 'windows', 'macos', 'linux'] as const) {
      const off = await backButton(os, plugin.native, tauri)(() => {});
      off();
    }
    expect(plugin.native.onBack).not.toHaveBeenCalled();
    expect(tauri).not.toHaveBeenCalled();
  });
});

describe('tauriPlatform quit', () => {
  const setup = async (save: () => Promise<void>) => {
    vi.resetModules();
    const order: string[] = [];
    const quit = vi.fn(async () => void order.push('quit'));
    vi.doMock('@tauri-apps/api/core', () => ({ invoke: async () => ({ base: '', token: '' }) }));
    vi.doMock('@tauri-apps/api/event', () => ({ listen: async () => () => {}, emitTo: vi.fn() }));
    vi.doMock('@tauri-apps/api/window', () => ({ getCurrentWindow: () => ({}) }));
    vi.doMock('@tauri-apps/api/app', () => ({
      getVersion: async () => '1.0.0',
      getBundleType: async () => 'apk',
      onBackButtonPress: async () => ({ unregister: () => {} }),
    }));
    vi.doMock('@tauri-apps/plugin-opener', () => ({}));
    vi.doMock('@tauri-apps/plugin-store', () => ({
      load: async () => ({
        get: async () => undefined,
        set: async () => {},
        save: async () => {
          order.push('save');
          await save();
        },
      }),
    }));
    vi.doMock('./native-media-tauri', () => ({
      tauriNativeMedia: () => ({ deviceInfo: async () => ({ tv: true }), quit }),
    }));
    vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue('Mozilla/5.0 (Linux; Android 14)');
    const { tauriPlatform } = await import('./platform');
    return { platform: await tauriPlatform(), order, quit };
  };

  it('flushes the store before the native quit', async () => {
    const { platform, order } = await setup(async () => {});
    await platform.quit();
    expect(order).toEqual(['save', 'quit']);
  });

  it('still quits when the flush fails', async () => {
    const { platform, quit } = await setup(async () => {
      throw new Error('disk full');
    });
    await platform.quit();
    expect(quit).toHaveBeenCalledOnce();
  });
});

describe('browser logoUrl', () => {
  it('browser logoUrl serves bundled sample logos only', () => {
    const { logoUrl } = browserPlatform('');
    expect(logoUrl('sample-logos/s1.png')).toBe('/sample-logos/s1.png');
    expect(logoUrl('https://x/y.png')).toBe('');
    expect(logoUrl('')).toBe('');
  });
});

describe('browser stage functions', () => {
  it('keeping the screen awake is a no-op', async () => {
    await expect(browserPlatform('').keepAwake(true)).resolves.toBeUndefined();
    await expect(browserPlatform('').keepAwake(false)).resolves.toBeUndefined();
  });

  it('fullscreen follows the Fullscreen API and reports changes', async () => {
    const platform = browserPlatform('');
    const seen: boolean[] = [];
    const off = await platform.onFullscreenChange((on) => seen.push(on));
    Object.defineProperty(document, 'fullscreenElement', { configurable: true, value: null });
    expect(await platform.isFullscreen()).toBe(false);
    Object.defineProperty(document, 'fullscreenElement', {
      configurable: true,
      value: document.documentElement,
    });
    document.dispatchEvent(new Event('fullscreenchange'));
    expect(await platform.isFullscreen()).toBe(true);
    expect(seen).toEqual([true]);
    off();
    document.dispatchEvent(new Event('fullscreenchange'));
    expect(seen).toEqual([true]);
  });

  it('asks the page for fullscreen and leaves it again', async () => {
    const request = vi.fn(async () => {});
    const exit = vi.fn(async () => {});
    document.documentElement.requestFullscreen = request;
    document.exitFullscreen = exit;
    const platform = browserPlatform('');
    await platform.setFullscreen(true);
    expect(request).toHaveBeenCalledTimes(1);
    Object.defineProperty(document, 'fullscreenElement', {
      configurable: true,
      value: document.documentElement,
    });
    await platform.setFullscreen(false);
    expect(exit).toHaveBeenCalledTimes(1);
    Object.defineProperty(document, 'fullscreenElement', { configurable: true, value: null });
    await platform.setFullscreen(false);
    expect(exit).toHaveBeenCalledTimes(1);
  });

  it('a refused fullscreen request does not throw', async () => {
    document.documentElement.requestFullscreen = () => Promise.reject(new Error('no gesture'));
    await expect(browserPlatform('').setFullscreen(true)).resolves.toBeUndefined();
  });
});

describe('mobileFullscreen', () => {
  function native() {
    return { setImmersive: vi.fn(async () => {}) };
  }

  it('is the native immersive mode and remembers it', async () => {
    const n = native();
    const fullscreen = mobileFullscreen(n);
    expect(await fullscreen.isFullscreen()).toBe(false);
    await fullscreen.setFullscreen(true);
    expect(n.setImmersive).toHaveBeenLastCalledWith(true);
    expect(await fullscreen.isFullscreen()).toBe(true);
    await fullscreen.setFullscreen(false);
    expect(await fullscreen.isFullscreen()).toBe(false);
  });

  it('tells the listeners when the mode changes, not when it stays', async () => {
    const fullscreen = mobileFullscreen(native());
    const seen: boolean[] = [];
    const off = await fullscreen.onFullscreenChange((on) => seen.push(on));
    await fullscreen.setFullscreen(true);
    await fullscreen.setFullscreen(true);
    await fullscreen.setFullscreen(false);
    off();
    await fullscreen.setFullscreen(true);
    expect(seen).toEqual([true, false]);
  });

  it('does nothing without a native player', async () => {
    const fullscreen = mobileFullscreen(null);
    await fullscreen.setFullscreen(true);
    expect(await fullscreen.isFullscreen()).toBe(false);
  });
});

describe('desktopFullscreen', () => {
  /** A window whose fullscreen state the test controls; `resize()` fires its resize handler. */
  function fakeWindow(initial = false) {
    let on = initial;
    let resized: () => void = () => {};
    const pending: Array<(value: boolean) => void> = [];
    const win = {
      setFullscreen: vi.fn(async (value: boolean) => void (on = value)),
      isFullscreen: vi.fn(async () => on),
      onResized: vi.fn(async (handler: () => void) => {
        resized = handler;
        return () => void (resized = () => {});
      }),
    };
    return {
      win,
      /** Changes the state and fires a resize. */
      resize: (value: boolean) => {
        on = value;
        resized();
      },
      /** The next `isFullscreen()` answers only when `answer()` is called. */
      slowNext() {
        win.isFullscreen.mockImplementationOnce(
          () => new Promise<boolean>((resolve) => pending.push(resolve)),
        );
      },
      answer: (value: boolean) => pending.shift()?.(value),
      fire: () => resized(),
    };
  }
  const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

  it('reports only real changes, however many resize events come', async () => {
    const w = fakeWindow();
    const seen: boolean[] = [];
    const off = await desktopFullscreen(w.win).onFullscreenChange((value) => seen.push(value));
    w.fire();
    await settle();
    expect(seen).toEqual([]);
    w.resize(true);
    await settle();
    w.resize(true);
    await settle();
    w.resize(false);
    await settle();
    expect(seen).toEqual([true, false]);
    off();
  });

  it('starts from the state at subscription: already fullscreen is no change', async () => {
    const w = fakeWindow(true);
    const seen: boolean[] = [];
    await desktopFullscreen(w.win).onFullscreenChange((value) => seen.push(value));
    w.fire();
    await settle();
    expect(seen).toEqual([]);
    w.resize(false);
    await settle();
    expect(seen).toEqual([false]);
  });

  it('drops an answer that a newer resize has overtaken', async () => {
    const w = fakeWindow();
    const seen: boolean[] = [];
    await desktopFullscreen(w.win).onFullscreenChange((value) => seen.push(value));
    // First resize: its answer ("fullscreen") is slow. Second resize: answers "windowed" at once.
    w.slowNext();
    w.fire();
    w.fire();
    await settle();
    w.answer(true);
    await settle();
    expect(seen).toEqual([]);
  });

  it('passes setFullscreen and isFullscreen on to the window', async () => {
    const w = fakeWindow();
    const fullscreen = desktopFullscreen(w.win);
    await fullscreen.setFullscreen(true);
    expect(w.win.setFullscreen).toHaveBeenCalledWith(true);
    expect(await fullscreen.isFullscreen()).toBe(true);
  });
});

import { describe, expect, it, vi } from 'vitest';
import type { NativeMedia } from './native-media';
import {
  backButton,
  DESKTOP_CAPABILITIES,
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

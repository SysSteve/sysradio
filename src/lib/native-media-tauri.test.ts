import { beforeEach, describe, expect, it, vi } from 'vitest';

const invoke = vi.fn(async (): Promise<unknown> => undefined);
const unregister = vi.fn(async () => {});
const addPluginListener = vi.fn(async () => ({ unregister }));
vi.mock('@tauri-apps/api/core', () => ({ invoke, addPluginListener }));

const { tauriNativeMedia } = await import('./native-media-tauri');

/** The command names and argument names are the contract with the Rust plugin. */
describe('tauriNativeMedia', () => {
  beforeEach(() => {
    invoke.mockClear();
    addPluginListener.mockClear();
  });

  it('calls the plugin commands with camelCase arguments', async () => {
    const native = tauriNativeMedia();
    const station = { id: 'x', name: 'X', url: 'http://x', hls: false, artworkUrl: '' };
    await native.play(station);
    await native.stop();
    await native.setVolume(0.5, true);
    await native.setQueue([station]);
    await native.setSleepTimer(null);
    await native.setEq(true, [0, 1], 2);
    await native.setSpectrum(false);
    await native.getState();
    await native.deviceInfo();
    await native.moveToBack();
    await native.quit();
    await native.setKeepAwake(true);
    await native.setImmersive(false);
    expect(invoke.mock.calls).toEqual([
      ['plugin:sysradio-media|play', { station }],
      ['plugin:sysradio-media|stop'],
      ['plugin:sysradio-media|set_volume', { volume: 0.5, muted: true }],
      ['plugin:sysradio-media|set_queue', { stations: [station] }],
      ['plugin:sysradio-media|set_sleep_timer', { untilMs: null }],
      ['plugin:sysradio-media|set_eq', { enabled: true, gains: [0, 1], preGainDb: 2 }],
      ['plugin:sysradio-media|set_spectrum', { enabled: false }],
      ['plugin:sysradio-media|get_state'],
      ['plugin:sysradio-media|device_info'],
      ['plugin:sysradio-media|move_to_back'],
      ['plugin:sysradio-media|quit'],
      ['plugin:sysradio-media|set_keep_awake', { on: true }],
      ['plugin:sysradio-media|set_immersive', { on: false }],
    ]);
  });

  it("hands the plugin's back event to the page and unregisters", async () => {
    const handler = vi.fn();
    const off = await tauriNativeMedia().onBack(handler);
    expect(addPluginListener).toHaveBeenCalledWith('sysradio-media', 'back', expect.any(Function));
    const fire = (addPluginListener.mock.calls[0] as unknown[])[2] as (payload: unknown) => void;
    fire({});
    expect(handler).toHaveBeenCalledTimes(1);
    off();
    expect(unregister).toHaveBeenCalled();
  });

  it('listens to the state event and unregisters', async () => {
    const off = await tauriNativeMedia().onState(() => {});
    expect(addPluginListener).toHaveBeenCalledWith('sysradio-media', 'state', expect.any(Function));
    off();
    expect(unregister).toHaveBeenCalled();
  });
});

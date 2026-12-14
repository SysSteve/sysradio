import { addPluginListener, invoke } from '@tauri-apps/api/core';
import type { NativeMedia, NativeState } from './native-media';

const PLUGIN = 'sysradio-media';
const command = (name: string) => `plugin:${PLUGIN}|${name}`;

/** The native player through the Tauri plugin `sysradio-media` (Android: Media3, iOS: AVPlayer). */
export function tauriNativeMedia(): NativeMedia {
  const listen = async <T>(event: string, handler: (payload: T) => void) => {
    const listener = await addPluginListener<T>(PLUGIN, event, handler);
    return () => void listener.unregister().catch(() => {});
  };
  return {
    play: (station) => invoke(command('play'), { station }),
    stop: () => invoke(command('stop')),
    setVolume: (volume, muted) => invoke(command('set_volume'), { volume, muted }),
    setQueue: (stations) => invoke(command('set_queue'), { stations }),
    setSleepTimer: (untilMs) => invoke(command('set_sleep_timer'), { untilMs }),
    setEq: (enabled, gains, preGainDb) => invoke(command('set_eq'), { enabled, gains, preGainDb }),
    setSpectrum: (enabled) => invoke(command('set_spectrum'), { enabled }),
    getState: () => invoke<NativeState>(command('get_state')),
    deviceInfo: () =>
      invoke<{ tv: boolean; distribution?: 'github' | 'store' }>(command('device_info')),
    moveToBack: () => invoke(command('move_to_back')),
    quit: () => invoke(command('quit')),
    setKeepAwake: (on) => invoke(command('set_keep_awake'), { on }),
    setImmersive: (on) => invoke(command('set_immersive'), { on }),
    onState: (handler) => listen<NativeState>('state', handler),
    onSpectrum: (handler) => listen('spectrum', handler),
    onBack: (handler) => listen('back', () => handler()),
  };
}

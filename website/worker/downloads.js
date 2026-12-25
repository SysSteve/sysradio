const REPO_URL = 'https://github.com/SysSteve/sysradio';

export const RELEASES_URL = `${REPO_URL}/releases/latest`;
export const LATEST_JSON_URL = `${REPO_URL}/releases/latest/download/latest.json`;

/** File name of each download target for a given version. */
export const TARGETS = Object.freeze({
  windows: (v) => `SysRadio_${v}_x64-setup.exe`,
  macos: (v) => `SysRadio_${v}_universal.dmg`,
  'linux-appimage': (v) => `SysRadio_${v}_amd64.AppImage`,
  'linux-appimage-arm64': (v) => `SysRadio_${v}_aarch64.AppImage`,
  'linux-deb': (v) => `SysRadio_${v}_amd64.deb`,
  'linux-deb-arm64': (v) => `SysRadio_${v}_arm64.deb`,
  'linux-rpm': (v) => `SysRadio-${v}-1.x86_64.rpm`,
  'linux-rpm-arm64': (v) => `SysRadio-${v}-1.aarch64.rpm`,
  android: (v) => `SysRadio_${v}_android-universal.apk`,
});

const VERSION = /^\d+\.\d+\.\d+$/;

export function isVersion(v) {
  return typeof v === 'string' && VERSION.test(v);
}

export function assetUrl(target, version) {
  if (!Object.hasOwn(TARGETS, target) || !isVersion(version)) return null;
  return `${REPO_URL}/releases/download/v${version}/${TARGETS[target](version)}`;
}

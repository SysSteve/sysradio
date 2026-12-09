/**
 * Android's system WebView updates separately from the app, and an old one breaks the layout
 * (`:has()` and container queries arrive with Chromium 105). Fire TV devices in particular
 * can lag behind. An older engine gets a hint instead of a broken screen.
 */
export const MIN_CHROMIUM = 105;

/** Major Chromium version from a user agent, or null where the engine is not Chromium. */
export function chromiumVersion(userAgent: string): number | null {
  const match = /\bChrome\/(\d+)\./.exec(userAgent);
  return match ? Number(match[1]) : null;
}

/** The engine's version when it is a Chromium older than SysRadio needs, otherwise null. */
export function outdatedChromium(userAgent: string): number | null {
  const version = chromiumVersion(userAgent);
  return version !== null && version < MIN_CHROMIUM ? version : null;
}

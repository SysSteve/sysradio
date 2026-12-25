import { LATEST_JSON_URL, isVersion } from './downloads.js';

export const DEFAULT_TIMEOUT_MS = 3000;
const SUCCESS_TTL_MS = 300_000;
const FAILURE_TTL_MS = 60_000;

/**
 * Looks up the latest released version. A good answer is cached for 300 s,
 * a failure for 60 s, and concurrent callers share one request.
 */
export function createLatest({
  fetch,
  now,
  url = LATEST_JSON_URL,
  timeoutMs = DEFAULT_TIMEOUT_MS,
}) {
  let cached; // { version: string | null, until: number }
  let pending = null;

  async function load() {
    const controller = new AbortController();
    const { signal } = controller;
    // Race against the signal so a fetch that ignores it cannot hang us.
    // A regular timer (not AbortSignal.timeout) keeps the event loop alive until it fires.
    let timer;
    const timedOut = new Promise((_, reject) => {
      timer = setTimeout(() => {
        controller.abort();
        reject(new Error('timeout'));
      }, timeoutMs);
    });
    try {
      const response = await Promise.race([fetch(url, { signal }), timedOut]);
      if (response.status !== 200) return null;
      const body = await Promise.race([response.json(), timedOut]);
      return isVersion(body?.version) ? body.version : null;
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  }

  async function version() {
    if (cached && now() < cached.until) return cached.version;
    pending ??= load()
      .then((v) => {
        cached = { version: v, until: now() + (v ? SUCCESS_TTL_MS : FAILURE_TTL_MS) };
        return v;
      })
      .finally(() => {
        pending = null;
      });
    return pending;
  }

  return { version };
}

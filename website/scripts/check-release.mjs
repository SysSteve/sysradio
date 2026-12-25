// Verifies that the newest published release carries every file the download
// worker would redirect to. Run before each deploy and after each release.
import { pathToFileURL } from 'node:url';
import { TARGETS, assetUrl, isVersion } from '../worker/downloads.js';

const LATEST_JSON_NAME = 'latest.json';
const API_URL = 'https://api.github.com/repos/SysSteve/sysradio/releases/latest';

/**
 * Compares a GitHub release object with the download targets.
 * Returns `{ version, missing }`; `version` is null when the tag is not `vX.Y.Z`, in which case `missing` is empty.
 */
export function missingAssets(release) {
  const tag = typeof release?.tag_name === 'string' ? release.tag_name : '';
  const version = tag.startsWith('v') ? tag.slice(1) : '';
  if (!isVersion(version)) return { version: null, missing: [] };
  const assets = Array.isArray(release.assets) ? release.assets : [];
  const urls = new Set(assets.map((asset) => asset?.browser_download_url));
  const missing = [];
  // The worker reads the current version from this asset.
  if (!assets.some((asset) => asset?.name === LATEST_JSON_NAME)) {
    missing.push(`${LATEST_JSON_NAME} (asset of release v${version})`);
  }
  for (const key of Object.keys(TARGETS)) {
    const url = assetUrl(key, version);
    if (!urls.has(url)) missing.push(url);
  }
  return { version, missing };
}

async function main() {
  let response;
  try {
    response = await fetch(API_URL, {
      headers: {
        'User-Agent': 'SysRadio-website-check',
        Accept: 'application/vnd.github+json',
      },
      signal: AbortSignal.timeout(15_000),
    });
  } catch (error) {
    console.error(`Could not reach the GitHub API: ${error.message}`);
    return 1;
  }
  if (!response.ok) {
    const limited = response.status === 403 || response.status === 429;
    console.error(
      `GitHub API answered HTTP ${response.status}${limited ? ' (rate limit? try again later)' : ''}.`,
    );
    return 1;
  }
  let release;
  try {
    release = await response.json();
  } catch {
    console.error('GitHub API returned a body that is not JSON.');
    return 1;
  }
  const { version, missing } = missingAssets(release);
  if (version === null) {
    console.error(`Latest release tag "${release?.tag_name}" is not of the form vX.Y.Z.`);
    return 1;
  }
  if (missing.length > 0) {
    console.error(`Release v${version} is missing ${missing.length} expected file(s):`);
    for (const name of missing) console.error(`  ${name}`);
    return 1;
  }
  console.log(
    `Release v${version}: all ${Object.keys(TARGETS).length} expected download URLs and ${LATEST_JSON_NAME} present.`,
  );
  return 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = await main();
}

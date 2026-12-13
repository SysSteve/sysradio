// Builds the complete updater manifest (latest.json) from the assets of a GitHub release and uploads it.
// tauri-action does this per build job, but parallel jobs overwrite each other's entries, so the
// workflow runs this once after all builds.
//   node scripts/updater-json.mjs v1.1.2 [--dry-run]
// Needs GH_TOKEN or GITHUB_TOKEN; the repository comes from GITHUB_REPOSITORY or the git remote.
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';

// Updater platform key -> file name pattern. Same keys and targets as tauri-action produces with
// updaterJsonPreferNsis (NSIS on Windows, AppImage for the plain linux key).
const MAC = /_universal\.app\.tar\.gz$/;
const LINUX_X64 = { appimage: /_amd64\.AppImage$/, deb: /_amd64\.deb$/, rpm: /\.x86_64\.rpm$/ };
const LINUX_ARM = { appimage: /_aarch64\.AppImage$/, deb: /_arm64\.deb$/, rpm: /\.aarch64\.rpm$/ };
const NSIS = /_x64-setup\.exe$/;

export const PLATFORMS = {
  'darwin-aarch64': MAC,
  'darwin-x86_64': MAC,
  'darwin-universal': MAC,
  'darwin-aarch64-app': MAC,
  'darwin-x86_64-app': MAC,
  'darwin-universal-app': MAC,
  'windows-x86_64': NSIS,
  'windows-x86_64-nsis': NSIS,
  'linux-x86_64': LINUX_X64.appimage,
  'linux-x86_64-appimage': LINUX_X64.appimage,
  'linux-x86_64-deb': LINUX_X64.deb,
  'linux-x86_64-rpm': LINUX_X64.rpm,
  'linux-aarch64': LINUX_ARM.appimage,
  'linux-aarch64-appimage': LINUX_ARM.appimage,
  'linux-aarch64-deb': LINUX_ARM.deb,
  'linux-aarch64-rpm': LINUX_ARM.rpm,
};

/**
 * Pure assembly. `assets`: [{ id, name }] of the release; `sigs`: asset name -> text of the `.sig`
 * asset; `assetUrl(id)`: download URL for the manifest. Throws if any file or signature is missing.
 */
export function buildManifest({ version, notes, pubDate, assets, sigs, assetUrl }) {
  const platforms = {};
  const problems = [];
  for (const [key, pattern] of Object.entries(PLATFORMS)) {
    const files = assets.filter((a) => pattern.test(a.name));
    if (files.length !== 1) {
      problems.push(`${key}: expected exactly one file matching ${pattern}, found ${files.length}`);
      continue;
    }
    const file = files[0];
    const signature = sigs[file.name];
    if (typeof signature !== 'string' || signature.trim() === '') {
      problems.push(`${key}: missing or empty signature for ${file.name}`);
      continue;
    }
    platforms[key] = { signature, url: assetUrl(file.id) };
  }
  if (problems.length > 0) {
    throw new Error(`Cannot build latest.json:\n  ${problems.join('\n  ')}`);
  }
  return { version, notes, pub_date: pubDate, platforms };
}

function repoFromRemote() {
  const url = execFileSync('git', ['remote', 'get-url', 'origin'], { encoding: 'utf8' }).trim();
  const m = url.match(/github\.com[:/]([^/]+\/[^/]+?)(?:\.git)?$/);
  if (!m) throw new Error(`Cannot derive repository from remote: ${url}`);
  return m[1];
}

async function main() {
  const args = process.argv.slice(2);
  const dryRun = args.includes('--dry-run');
  const tag = args.find((a) => !a.startsWith('--'));
  if (!tag) throw new Error('Usage: node scripts/updater-json.mjs <tag> [--dry-run]');
  const token = process.env.GH_TOKEN || process.env.GITHUB_TOKEN;
  if (!token) throw new Error('GH_TOKEN or GITHUB_TOKEN is required');
  const repo = process.env.GITHUB_REPOSITORY || repoFromRemote();
  const api = 'https://api.github.com';
  const headers = {
    Authorization: `Bearer ${token}`,
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
    'User-Agent': 'updater-json',
  };
  const call = async (url, init = {}) => {
    const res = await fetch(url, { ...init, headers: { ...headers, ...init.headers } });
    if (!res.ok) throw new Error(`${init.method ?? 'GET'} ${url} failed: ${res.status}`);
    return res;
  };

  // Drafts are not found by tag, so list the releases (newest first, drafts included).
  let release;
  for (let page = 1; !release && page <= 10; page++) {
    const list = await (
      await call(`${api}/repos/${repo}/releases?per_page=100&page=${page}`)
    ).json();
    release = list.find((r) => r.tag_name === tag);
    if (list.length < 100) break;
  }
  if (!release) throw new Error(`No release found for tag ${tag}`);
  const assets = release.assets.map((a) => ({ id: a.id, name: a.name }));
  const sigs = {};
  for (const a of release.assets) {
    if (!a.name.endsWith('.sig')) continue;
    const res = await call(`${api}/repos/${repo}/releases/assets/${a.id}`, {
      headers: { Accept: 'application/octet-stream' },
    });
    sigs[a.name.slice(0, -4)] = await res.text();
  }
  if (!release.body || release.body.trim() === '') {
    throw new Error(`Release ${tag} has no notes`);
  }
  const manifest = buildManifest({
    version: tag.replace(/^v/, ''),
    notes: release.body,
    pubDate: new Date().toISOString(),
    assets,
    sigs,
    assetUrl: (id) => `${api}/repos/${repo}/releases/assets/${id}`,
  });
  const json = JSON.stringify(manifest, null, 2);
  if (dryRun) {
    console.log(json);
    return;
  }
  for (const old of release.assets.filter((a) => a.name === 'latest.json')) {
    await call(`${api}/repos/${repo}/releases/assets/${old.id}`, { method: 'DELETE' });
  }
  await call(
    `https://uploads.github.com/repos/${repo}/releases/${release.id}/assets?name=latest.json`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: json,
    },
  );
  console.log(
    `Uploaded latest.json for ${tag} with ${Object.keys(manifest.platforms).length} platforms`,
  );
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  main().catch((err) => {
    console.error(err.message);
    process.exit(1);
  });
}

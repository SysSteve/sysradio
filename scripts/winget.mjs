// Writes the winget manifests for a published release into winget/<version>/:
//   node scripts/winget.mjs 0.3.2
// Downloads the Windows setup from the GitHub release to compute its SHA-256.
//
// Opens the winget-pkgs pull request for a published release:
//   node scripts/winget.mjs --submit v1.2.0 [--dry-run]
// Env: WINGET_TOKEN (write access to the fork and PR creation, not needed with
// --dry-run), WINGET_FORK_OWNER (owner of the winget-pkgs fork), GH_TOKEN
// (optional, raises the rate limit when reading the release).
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const ID = 'SysSteve.SysRadio';
const SCHEMA = '1.12.0';
const REPO = 'https://github.com/SysSteve/sysradio';
const SOURCE_REPO = 'SysSteve/sysradio';
const UPSTREAM = 'microsoft/winget-pkgs';
const MANIFEST_DIR = 'manifests/s/SysSteve/SysRadio';

export function manifests(version, sha256, { arpPublisher = 'SysSteve', releaseDate } = {}) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(releaseDate ?? ''))
    throw new Error('releaseDate (YYYY-MM-DD) is required');
  const head = (kind) =>
    `# yaml-language-server: $schema=https://aka.ms/winget-manifest.${kind}.${SCHEMA}.schema.json\n\n`;
  const url = `${REPO}/releases/download/v${version}/SysRadio_${version}_x64-setup.exe`;
  return {
    [`${ID}.yaml`]: `${head('version')}PackageIdentifier: ${ID}
PackageVersion: ${version}
DefaultLocale: en-US
ManifestType: version
ManifestVersion: ${SCHEMA}
`,
    [`${ID}.installer.yaml`]: `${head('installer')}PackageIdentifier: ${ID}
PackageVersion: ${version}
InstallerType: nullsoft
Scope: user
UpgradeBehavior: install
ProductCode: SysRadio
ReleaseDate: ${releaseDate}
AppsAndFeaturesEntries:
- DisplayName: SysRadio
  Publisher: ${arpPublisher}
  ProductCode: SysRadio
Dependencies:
  PackageDependencies:
  - PackageIdentifier: Microsoft.EdgeWebView2Runtime
Installers:
- Architecture: x64
  InstallerUrl: ${url}
  InstallerSha256: ${sha256.toUpperCase()}
ManifestType: installer
ManifestVersion: ${SCHEMA}
`,
    [`${ID}.locale.en-US.yaml`]: `${head('defaultLocale')}PackageIdentifier: ${ID}
PackageVersion: ${version}
PackageLocale: en-US
Publisher: SysSteve
PublisherUrl: https://github.com/SysSteve
PublisherSupportUrl: ${REPO}/issues
PrivacyUrl: ${REPO}/blob/main/PRIVACY.md
PackageName: SysRadio
PackageUrl: ${REPO}
License: MIT
LicenseUrl: ${REPO}/blob/main/LICENSE
ShortDescription: A fast, private internet radio player.
Description: SysRadio plays tens of thousands of internet radio stations from the free radio-browser.info directory. It shows live song titles and offers favorites, search by country, region, language and genre, your own stream URLs, an equalizer, an animated spectrum, a floating mini player, customizable shortcuts, tray and media keys. No account, no ads, no tracking.
Moniker: sysradio
Tags:
- equalizer
- internet-radio
- music
- open-source
- radio
- streaming
ReleaseNotesUrl: ${REPO}/releases/tag/v${version}
ManifestType: defaultLocale
ManifestVersion: ${SCHEMA}
`,
  };
}

export function prTitle(version) {
  return `New version: ${ID} version ${version}`;
}

// Template of microsoft/winget-pkgs (.github/PULL_REQUEST_TEMPLATE.md), CLA box checked.
const PR_TEMPLATE = `<!-- PR Title Format: "New package: Publisher.Name version X.Y.Z" or "Update: Publisher.Name to X.Y.Z" -->

## \u{1F4D6} Description
<!-- Describe what this PR changes. For manifest submissions, include the package name and version. -->

## \u2705 Checklist
<!-- Place an "x" between the brackets to check an item. e.g: [x] -->

- [x] Signed the [Contributor License Agreement](https://cla.opensource.microsoft.com)
- [ ] Linked to an issue (if applicable)
  <!-- Example: Resolves #328283 -->
  - Resolves #[Issue Number]

## \u{1F4E6} Manifest Checklist

- [ ] Checked that there aren't other open [pull requests](https://github.com/microsoft/winget-pkgs/pulls) for the same manifest update/change
- [ ] This PR only modifies one (1) manifest
- [ ] Validated manifest locally with \`winget validate --manifest <path>\` ([validation guide](https://github.com/microsoft/winget-pkgs/blob/master/doc/ValidationFailureGuide.md))
- [ ] Tested manifest locally with \`winget install --manifest <path>\`
- [ ] Manifest conforms to the [1.28 schema](https://github.com/microsoft/winget-pkgs/tree/master/doc/manifest/schema/1.28.0)

> **Note:** \`<path>\` is the directory containing the manifest you're submitting.
`;

export function prBody({ version, supersedes = [] } = {}) {
  const lines = supersedes.map((n) => `Supersedes #${n}`).join('\n');
  const text = PR_TEMPLATE.replace(
    /(## \u{1F4D6} Description\n.*\n)/u,
    `$1\n${ID} ${version}, manifests generated from the published GitHub release.\n`,
  );
  return lines ? `${text}\n${lines}\n` : text;
}

function titleVersion(title) {
  const m = /^New version: SysSteve\.SysRadio version (\d+(?:\.\d+)*)$/.exec(title);
  return m ? m[1] : null;
}

function compareVersions(a, b) {
  const pa = a.split('.').map(Number);
  const pb = b.split('.').map(Number);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d) return d;
  }
  return 0;
}

export function planSubmission(release, upstream, forkOwner) {
  const version = String(release.tag_name ?? '').replace(/^v/, '');
  if (release.draft) return { action: 'skip', reason: 'release is a draft', supersedes: [] };
  if (release.prerelease)
    return { action: 'skip', reason: 'release is a pre-release', supersedes: [] };
  if (upstream.versionExists)
    return { action: 'skip', reason: `version ${version} already exists upstream`, supersedes: [] };
  const title = prTitle(version);
  const same = upstream.openPrs.find((pr) => pr.title === title);
  if (same) {
    const author = String(same.author ?? '');
    if (forkOwner && author.toLowerCase() !== forkOwner.toLowerCase())
      return {
        action: 'fail',
        reason: `PR #${same.number} with the same title was opened by ${author || 'unknown'}, not by ${forkOwner}; check it by hand`,
        supersedes: [],
      };
    return {
      action: 'skip',
      reason: `PR #${same.number} with the same title is open`,
      supersedes: [],
    };
  }
  const supersedes = upstream.openPrs
    .filter((pr) => {
      const v = titleVersion(pr.title);
      return v !== null && compareVersions(v, version) < 0;
    })
    .map((pr) => pr.number);
  return { action: 'submit', reason: 'ready to submit', supersedes };
}

export function verifyDigest(assetDigest, sha256hex) {
  if (!assetDigest) throw new Error('release asset has no digest to verify against');
  if (assetDigest.toLowerCase() !== `sha256:${sha256hex.toLowerCase()}`)
    throw new Error('release asset digest does not match the downloaded file');
}

// Minimal GitHub API client. Errors carry method, path and status only, never the token.
async function api(f, path, { method = 'GET', body, token } = {}) {
  const res = await f(`https://api.github.com${path}`, {
    method,
    headers: {
      Accept: 'application/vnd.github+json',
      'User-Agent': 'sysradio-winget',
      ...(body ? { 'Content-Type': 'application/json' } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = res.status === 204 ? null : await res.json().catch(() => null);
  return { status: res.status, ok: res.ok, data };
}

async function apiOk(f, path, opts) {
  const r = await api(f, path, opts);
  if (!r.ok) {
    const err = new Error(`${opts?.method ?? 'GET'} ${path} failed: ${r.status}`);
    err.status = r.status;
    throw err;
  }
  return r.data;
}

async function downloadSha256(f, url) {
  const res = await f(url);
  if (!res.ok) throw new Error(`download failed: ${res.status} ${url}`);
  return createHash('sha256')
    .update(Buffer.from(await res.arrayBuffer()))
    .digest('hex');
}

export async function submit(
  tag,
  { dryRun = false, env = process.env, fetch: f = globalThis.fetch } = {},
) {
  const readToken = env.GH_TOKEN;
  const token = env.WINGET_TOKEN;
  const forkOwner = env.WINGET_FORK_OWNER;
  if (!dryRun && (!token || !forkOwner))
    throw new Error('WINGET_TOKEN and WINGET_FORK_OWNER are required (or use --dry-run)');

  if (!/^v\d+\.\d+\.\d+$/.test(String(tag))) throw new Error(`invalid tag: ${JSON.stringify(tag)}`);
  const release = await apiOk(f, `/repos/${SOURCE_REPO}/releases/tags/${encodeURIComponent(tag)}`, {
    token: readToken,
  });
  if (release.tag_name !== tag)
    throw new Error(`release tag mismatch: expected ${tag}, got ${release.tag_name}`);
  const version = release.tag_name.replace(/^v/, '');

  const probe = await api(f, `/repos/${UPSTREAM}/contents/${MANIFEST_DIR}/${version}`, {
    token: readToken,
  });
  if (probe.status !== 200 && probe.status !== 404)
    throw new Error(`GET upstream manifest directory failed: ${probe.status}`);
  const q = encodeURIComponent(`repo:${UPSTREAM} is:pr is:open "${ID}"`);
  const search = await apiOk(f, `/search/issues?q=${q}&per_page=100`, { token: readToken });
  const upstream = {
    versionExists: probe.status === 200,
    openPrs: search.items.map((i) => ({
      number: i.number,
      title: i.title,
      author: i.user?.login,
    })),
  };
  const plan = planSubmission(release, upstream, forkOwner);
  console.log(`${plan.action}: ${plan.reason}`);
  if (plan.action === 'fail') throw new Error(plan.reason);
  if (plan.action === 'skip' && !dryRun) return;

  const branch = `sysradio-${version}`;
  const head = `${forkOwner}:${branch}`;
  const existing = !forkOwner
    ? []
    : await apiOk(f, `/repos/${UPSTREAM}/pulls?head=${encodeURIComponent(head)}&state=open`, {
        token: readToken,
      });
  if (existing.length > 0) {
    console.log(`skip: PR #${existing[0].number} already open for this branch`);
    if (!dryRun) return;
  }

  const name = `SysRadio_${version}_x64-setup.exe`;
  const asset = release.assets.find((a) => a.name === name);
  if (!asset) throw new Error(`release ${tag} has no asset ${name}`);
  const sha256 = await downloadSha256(f, asset.browser_download_url);
  verifyDigest(asset.digest, sha256);
  const files = manifests(version, sha256, { releaseDate: release.published_at.slice(0, 10) });
  const title = prTitle(version);
  const body = prBody({ version, supersedes: plan.supersedes });

  if (dryRun) {
    const out = join(env.RUNNER_TEMP || mkdtempSync(join(tmpdir(), 'winget-')), version);
    mkdirSync(out, { recursive: true });
    for (const [file, text] of Object.entries(files)) writeFileSync(join(out, file), text);
    console.log(`manifests: ${out}\ntitle: ${title}\n\n${body}`);
    return;
  }

  const master = await apiOk(f, `/repos/${UPSTREAM}/git/ref/heads/master`, { token: readToken });
  const baseCommit = await apiOk(f, `/repos/${UPSTREAM}/git/commits/${master.object.sha}`, {
    token: readToken,
  });
  const fork = `/repos/${forkOwner}/winget-pkgs`;
  const treeBody = {
    base_tree: baseCommit.tree.sha,
    tree: Object.entries(files).map(([file, content]) => ({
      path: `${MANIFEST_DIR}/${version}/${file}`,
      mode: '100644',
      type: 'blob',
      content,
    })),
  };
  let tree = await api(f, `${fork}/git/trees`, { method: 'POST', body: treeBody, token });
  if (tree.status === 422) {
    // The fork does not have the upstream objects yet: sync it once and retry.
    await apiOk(f, `${fork}/merge-upstream`, { method: 'POST', body: { branch: 'master' }, token });
    tree = await api(f, `${fork}/git/trees`, { method: 'POST', body: treeBody, token });
  }
  if (!tree.ok) throw new Error(`POST ${fork}/git/trees failed: ${tree.status}`);
  const commit = await apiOk(f, `${fork}/git/commits`, {
    method: 'POST',
    body: { message: title, tree: tree.data.sha, parents: [master.object.sha] },
    token,
  });
  const created = await api(f, `${fork}/git/refs`, {
    method: 'POST',
    body: { ref: `refs/heads/${branch}`, sha: commit.sha },
    token,
  });
  if (created.status === 422) {
    await apiOk(f, `${fork}/git/refs/heads/${branch}`, {
      method: 'PATCH',
      body: { sha: commit.sha, force: true },
      token,
    });
  } else if (!created.ok) {
    throw new Error(`POST ${fork}/git/refs failed: ${created.status}`);
  }
  const pr = await api(f, `/repos/${UPSTREAM}/pulls`, {
    method: 'POST',
    body: { title, body, head, base: 'master' },
    token,
  });
  if (pr.status === 422 && /pull request already exists/i.test(JSON.stringify(pr.data))) {
    console.log('skip: a pull request already exists for this branch');
    return;
  }
  if (!pr.ok) throw new Error(`POST /repos/${UPSTREAM}/pulls failed: ${pr.status}`);
  console.log(`opened ${pr.data.html_url}`);
}

async function legacy(version, arpPublisher, f = globalThis.fetch) {
  let releaseDate = new Date().toISOString().slice(0, 10);
  try {
    const r = await api(f, `/repos/${SOURCE_REPO}/releases/tags/v${version}`, {
      token: process.env.GH_TOKEN,
    });
    if (r.ok && r.data?.published_at) releaseDate = r.data.published_at.slice(0, 10);
  } catch {
    // keep today's date
  }
  const url = `${REPO}/releases/download/v${version}/SysRadio_${version}_x64-setup.exe`;
  const sha256 = await downloadSha256(f, url);
  const dir = `winget/${version}`;
  mkdirSync(dir, { recursive: true });
  for (const [name, text] of Object.entries(
    manifests(version, sha256, { arpPublisher, releaseDate }),
  ))
    writeFileSync(`${dir}/${name}`, text);
  console.log(`${dir}: ${sha256}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2);
  if (args[0] === '--submit') {
    if (!args[1]) throw new Error('usage: winget.mjs --submit <tag> [--dry-run]');
    await submit(args[1], { dryRun: args.includes('--dry-run') });
  } else if (args[0]) {
    await legacy(args[0].replace(/^v/, ''), args[1] ?? 'SysSteve');
  }
}

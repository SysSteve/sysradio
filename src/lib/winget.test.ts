import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  manifests,
  planSubmission,
  prBody,
  prTitle,
  submit,
  verifyDigest,
  // @ts-expect-error plain JS module without types
} from '../../scripts/winget.mjs';

const dir = 'src/lib/fixtures/winget-1.1.2';
const files = [
  'SysSteve.SysRadio.yaml',
  'SysSteve.SysRadio.installer.yaml',
  'SysSteve.SysRadio.locale.en-US.yaml',
];
const read = (name: string) => readFileSync(`${dir}/${name}`, 'utf8');

const published = (v: string) => ({
  draft: false,
  prerelease: false,
  tag_name: `v${v}`,
});
const none = { versionExists: false, openPrs: [] };

describe('winget manifests', () => {
  it('reproduce the accepted 1.1.2 manifests', () => {
    const installer = read(files[1] as string);
    const sha = /InstallerSha256: ([0-9A-F]{64})/.exec(installer)![1] as string;
    const releaseDate = /ReleaseDate: (\d{4}-\d{2}-\d{2})/.exec(installer)![1] as string;
    const out = manifests('1.1.2', sha.toLowerCase(), { releaseDate });
    expect(Object.keys(out).sort()).toEqual([...files].sort());
    for (const f of files) expect(out[f]).toBe(read(f));
  });
});

describe('planSubmission', () => {
  it('skips drafts and pre-releases', () => {
    const d = planSubmission({ ...published('1.2.0'), draft: true }, none);
    expect(d.action).toBe('skip');
    expect(d.reason).toMatch(/draft/);
    const p = planSubmission({ ...published('1.2.0'), prerelease: true }, none);
    expect(p.action).toBe('skip');
    expect(p.reason).toMatch(/pre-?release/);
  });

  it('skips when the version already exists upstream', () => {
    const r = planSubmission(published('1.2.0'), { versionExists: true, openPrs: [] });
    expect(r.action).toBe('skip');
  });

  it('skips when a PR with the same title is open', () => {
    const r = planSubmission(published('1.2.0'), {
      versionExists: false,
      openPrs: [{ number: 9, title: prTitle('1.2.0') }],
    });
    expect(r.action).toBe('skip');
  });

  it('skips when the same-title PR is our own, ignoring case', () => {
    const upstream = {
      versionExists: false,
      openPrs: [{ number: 9, title: prTitle('1.2.0'), author: 'Bot' }],
    };
    expect(planSubmission(published('1.2.0'), upstream, 'bot').action).toBe('skip');
  });

  it('fails when the same-title PR was opened by someone else', () => {
    const r = planSubmission(
      published('1.2.0'),
      { versionExists: false, openPrs: [{ number: 9, title: prTitle('1.2.0'), author: 'eve' }] },
      'bot',
    );
    expect(r.action).toBe('fail');
    expect(r.reason).toBe(
      'PR #9 with the same title was opened by eve, not by bot; check it by hand',
    );
  });

  it('submits and supersedes open PRs for other versions', () => {
    const r = planSubmission(published('1.2.0'), {
      versionExists: false,
      openPrs: [{ number: 505291, title: prTitle('1.1.2') }],
    });
    expect(r.action).toBe('submit');
    expect(r.supersedes).toEqual([505291]);
  });
});

describe('prBody and prTitle', () => {
  it('formats the title', () => {
    expect(prTitle('1.2.0')).toBe('New version: SysSteve.SysRadio version 1.2.0');
  });
  it('lists superseded PRs and checks only the CLA box', () => {
    const body = prBody({ version: '1.2.0', supersedes: [505291, 7] });
    expect(body).toContain('Supersedes #505291');
    expect(body).toContain('Supersedes #7');
    expect(body).toMatch(/- \[x\] Signed the \[Contributor License Agreement\]/);
    expect(body).toContain(
      'SysSteve.SysRadio 1.2.0, manifests generated from the published GitHub release.',
    );
    expect(body).toMatch(/- \[ \] Validated manifest locally/);
  });
});

describe('edge cases', () => {
  it('prBody without supersedes has no Supersedes line', () => {
    expect(prBody({ version: '1.2.0' })).not.toContain('Supersedes');
  });
  it('ignores PRs with other titles and newer versions when superseding', () => {
    const r = planSubmission(published('1.2.0'), {
      versionExists: false,
      openPrs: [
        { number: 1, title: 'Something else' },
        { number: 2, title: 'New version: Other.Pkg version 1.0.0' },
        { number: 3, title: prTitle('1.3.0') },
        { number: 4, title: prTitle('1.1.9') },
        { number: 5, title: prTitle('1.10.0') },
      ],
    });
    expect(r.action).toBe('submit');
    expect(r.supersedes).toEqual([4]);
  });
  it('manifests rejects a malformed releaseDate', () => {
    expect(() => manifests('1.2.0', 'ab', { releaseDate: '13.12.2026' })).toThrow(/releaseDate/);
    expect(() => manifests('1.2.0', 'ab', {})).toThrow(/releaseDate/);
  });
});

describe('verifyDigest', () => {
  it('accepts a matching digest', () => {
    expect(() => verifyDigest('sha256:abc', 'abc')).not.toThrow();
  });
  it('rejects missing or different digests', () => {
    expect(() => verifyDigest(undefined, 'abc')).toThrow(/digest/);
    expect(() => verifyDigest('sha256:def', 'abc')).toThrow(/digest/);
  });
});

describe('submit', () => {
  const SETUP = Buffer.from('setup-bytes');
  const sha = createHash('sha256').update(SETUP).digest('hex');
  const TOKEN = 'secret-token-value';
  const env = { WINGET_TOKEN: TOKEN, WINGET_FORK_OWNER: 'bot', GH_TOKEN: '' };

  type Resp = [number, unknown] | Buffer;
  type Handler = (method: string, path: string, body: any) => Resp | undefined;

  function release(over: Record<string, unknown> = {}, digest = `sha256:${sha}`) {
    return {
      tag_name: 'v1.2.0',
      draft: false,
      prerelease: false,
      published_at: '2026-12-20T10:00:00Z',
      assets: [
        {
          name: 'SysRadio_1.2.0_x64-setup.exe',
          browser_download_url: 'https://dl.test/setup.exe',
          digest,
        },
      ],
      ...over,
    };
  }

  function scripted(extra: Handler = () => undefined, rel: unknown = release()) {
    const calls: { method: string; path: string; body: any }[] = [];
    const counts = new Map<string, number>();
    const fetch = async (url: string, init: any = {}) => {
      const method = init.method ?? 'GET';
      const path = url.replace('https://api.github.com', '');
      const body = init.body ? JSON.parse(init.body) : undefined;
      calls.push({ method, path, body });
      const key = `${method} ${path}`;
      counts.set(key, (counts.get(key) ?? 0) + 1);
      let r: Resp | undefined = extra(method, path, body);
      if (!r) {
        if (url === 'https://dl.test/setup.exe') r = SETUP;
        else if (path.includes('/releases/tags/')) r = [200, rel];
        else if (path.includes('/contents/')) r = [404, {}];
        else if (path.startsWith('/search/issues')) r = [200, { items: [] }];
        else if (path.includes('/pulls?head=')) r = [200, []];
        else if (path.endsWith('/git/ref/heads/master')) r = [200, { object: { sha: 'm1' } }];
        else if (path.endsWith('/git/commits/m1')) r = [200, { tree: { sha: 't0' } }];
        else if (path.endsWith('/git/trees')) r = [201, { sha: 't1' }];
        else if (path.endsWith('/git/commits')) r = [201, { sha: 'c1' }];
        else if (path.endsWith('/git/refs')) r = [201, {}];
        else if (method === 'POST' && path.endsWith('/pulls'))
          r = [201, { html_url: 'https://pr.test/1' }];
        else r = [500, {}];
      }
      if (Buffer.isBuffer(r))
        return { ok: true, status: 200, arrayBuffer: async () => new Uint8Array(r).buffer };
      const [status, data] = r;
      return { ok: status < 400, status, json: async () => data };
    };
    const writes = () => calls.filter((c) => c.method !== 'GET' && !c.path.startsWith('/search'));
    return { fetch, calls, counts, writes };
  }

  const run = (t: ReturnType<typeof scripted>, opts: Record<string, unknown> = {}) =>
    submit('v1.2.0', { env, fetch: t.fetch as any, ...opts });

  it('rejects a malformed tag before any fetch', async () => {
    const t = scripted();
    await expect(submit('v1.2.3\n/../../evil', { env, fetch: t.fetch as any })).rejects.toThrow(
      /invalid tag/,
    );
    expect(t.calls).toEqual([]);
  });

  it('throws when a foreign PR has the same title', async () => {
    const t = scripted((m, p) =>
      p.startsWith('/search/issues')
        ? [200, { items: [{ number: 7, title: prTitle('1.2.0'), user: { login: 'eve' } }] }]
        : undefined,
    );
    await expect(run(t)).rejects.toThrow(/opened by eve/);
    expect(t.writes()).toEqual([]);
  });

  it('skip plan makes no write call', async () => {
    const t = scripted((m, p) => (p.includes('/contents/') ? [200, []] : undefined));
    await run(t);
    expect(t.writes()).toEqual([]);
  });

  it('digest mismatch throws and makes no write call', async () => {
    const t = scripted(undefined, release({}, 'sha256:deadbeef'));
    await expect(run(t)).rejects.toThrow(/digest/);
    expect(t.writes()).toEqual([]);
  });

  it('opens the PR with head and base', async () => {
    const t = scripted();
    await run(t);
    const pr = t.writes().find((c) => c.path === '/repos/microsoft/winget-pkgs/pulls')!;
    expect(pr.body.head).toBe('bot:sysradio-1.2.0');
    expect(pr.body.base).toBe('master');
    expect(pr.body.title).toBe(prTitle('1.2.0'));
    const treeCall = t.writes().find((c) => c.path.endsWith('/git/trees'))!;
    expect(treeCall.body.base_tree).toBe('t0');
    expect(treeCall.body.tree).toHaveLength(3);
  });

  it("submit builds the branch on the fork's master", async () => {
    const FORK = 'fork-master-sha';
    const UP = 'upstream-master-sha';
    const t = scripted((m, p) => {
      if (p === '/repos/microsoft/winget-pkgs/git/ref/heads/master')
        return [200, { object: { sha: UP } }];
      if (p === '/repos/bot/winget-pkgs/git/ref/heads/master')
        return [200, { object: { sha: FORK } }];
      if (p === `/repos/bot/winget-pkgs/git/commits/${FORK}`)
        return [200, { tree: { sha: 'fork-tree' } }];
      if (p.endsWith('/merge-upstream')) return [409, {}];
    });
    await run(t);
    const order = t.calls
      .filter((c) => c.path.startsWith('/repos/bot/') || c.path.includes('/git/'))
      .map((c) => `${c.method} ${c.path}`);
    expect(order).toEqual([
      'POST /repos/bot/winget-pkgs/merge-upstream',
      'GET /repos/bot/winget-pkgs/git/ref/heads/master',
      `GET /repos/bot/winget-pkgs/git/commits/${FORK}`,
      'POST /repos/bot/winget-pkgs/git/trees',
      'POST /repos/bot/winget-pkgs/git/commits',
      'POST /repos/bot/winget-pkgs/git/refs',
    ]);
    const tree = t.calls.find((c) => c.path.endsWith('/git/trees'))!;
    expect(tree.body.base_tree).toBe('fork-tree');
    expect(tree.body.tree).toHaveLength(3);
    const commit = t.calls.find((c) => c.path.endsWith('/git/commits') && c.method === 'POST')!;
    expect(commit.body.parents).toEqual([FORK]);
    expect(JSON.stringify(t.calls.map((c) => c.body))).not.toContain(UP);
    expect(t.calls.some((c) => c.path.startsWith('/repos/microsoft/winget-pkgs/git/'))).toBe(false);
  });

  it('ignores a failing fork sync and still submits', async () => {
    const t = scripted((m, p) => (p.endsWith('/merge-upstream') ? [403, {}] : undefined));
    await run(t);
    expect(t.writes().some((c) => c.path === '/repos/microsoft/winget-pkgs/pulls')).toBe(true);
  });

  it('force-updates an existing branch', async () => {
    const t = scripted((m, p) =>
      m === 'POST' && p.endsWith('/git/refs')
        ? [422, {}]
        : p.includes('/git/refs/heads/')
          ? [200, {}]
          : undefined,
    );
    await run(t);
    const patch = t.writes().find((c) => c.method === 'PATCH')!;
    expect(patch.path).toBe('/repos/bot/winget-pkgs/git/refs/heads/sysradio-1.2.0');
    expect(patch.body).toEqual({ sha: 'c1', force: true });
  });

  it('skips when an open PR exists for the branch', async () => {
    const t = scripted((m, p) =>
      p.includes('/pulls?head=') ? [200, [{ number: 42 }]] : undefined,
    );
    await run(t);
    expect(t.writes()).toEqual([]);
  });

  it('treats "pull request already exists" on create as a skip', async () => {
    const t = scripted((m, p) =>
      m === 'POST' && p.endsWith('/pulls')
        ? [422, { errors: [{ message: 'A pull request already exists for bot:sysradio-1.2.0.' }] }]
        : undefined,
    );
    await expect(run(t)).resolves.toBeUndefined();
  });

  it('never leaks the token in error messages', async () => {
    const t = scripted((m, p) =>
      m === 'POST' && p.endsWith('/git/commits') ? [403, {}] : undefined,
    );
    const err = await run(t).catch((e: Error) => e);
    expect(err).toBeInstanceOf(Error);
    expect(String(err.message)).not.toContain(TOKEN);
    expect(String(err.message)).toMatch(/403/);
  });
});

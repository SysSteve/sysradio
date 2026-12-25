// Static checks of public/: metadata, accessibility basics, CSP rules, links and sitemap.
// Our own handwritten HTML is parsed with regular expressions on purpose (no dependencies).
import { readFile, readdir, stat } from 'node:fs/promises';
import { join, posix, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { TARGETS } from '../worker/downloads.js';

const ORIGIN = 'https://sysradio.org';
const NOT_FOUND_PAGE = '404.html';
// Wrangler's ignore file for the asset upload; the only dotfile public/ may hold.
const ASSETS_IGNORE = '.assetsignore';

async function walk(dir) {
  const files = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) files.push(...(await walk(path)));
    else files.push(path);
  }
  return files;
}

const exists = (path) =>
  stat(path).then(
    () => true,
    () => false,
  );

/** URL path of a page file: `index.html` is `/`, `x/index.html` is `/x/`. */
function pageUrl(file) {
  if (file === NOT_FOUND_PAGE) return `/${file}`;
  return `/${file.replace(/(^|\/)index\.html$/, '$1')}`;
}

function attributes(tag) {
  const result = {};
  for (const m of tag.matchAll(/([a-zA-Z-:]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) {
    result[m[1].toLowerCase()] = m[2] ?? m[3];
  }
  return result;
}

/** Host other than our own, e.g. `https://cdn.example.com/x` or `//cdn.example.com/x`. */
function isForeign(url) {
  const m = /^(?:https?:)?\/\/([^/?#]+)/i.exec(url.trim());
  return m !== null && m[1].toLowerCase() !== 'sysradio.org';
}

const isExternal = (url) => /^(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(url);

function ids(html) {
  return new Set(
    [...html.matchAll(/\sid\s*=\s*(?:"([^"]*)"|'([^']*)')/g)].map((m) => m[1] ?? m[2]),
  );
}

export async function checkSite(dir) {
  const root = resolve(dir);
  const messages = [];
  const files = (await walk(root)).map((f) => relative(root, f).split(sep).join('/'));
  for (const file of files) {
    if (file !== ASSETS_IGNORE && file.split('/').some((part) => part.startsWith('.'))) {
      messages.push(`${file}: dotfile in public/ (would be uploaded)`);
    }
  }
  const htmlFiles = files.filter((f) => f.endsWith('.html'));
  const pages = new Map(); // url path -> { file, html }
  for (const file of htmlFiles) {
    pages.set(pageUrl(file), { file, html: await readFile(join(root, file), 'utf8') });
  }
  const idsByUrl = new Map([...pages].map(([url, { html }]) => [url, ids(html)]));

  /** Does the internal URL (already without query) point at something real? */
  async function resolveTarget(path, from) {
    const absolute = path.startsWith('/') ? path : posix.join(posix.dirname(from), path);
    const url = posix.normalize(absolute) + (absolute.endsWith('/') ? '/' : '');
    const clean = url.replace(/\/\/+/g, '/');
    if (clean === '/download' || clean.startsWith('/download/')) {
      const key = clean.slice('/download/'.length);
      return Object.hasOwn(TARGETS, key) ? { ok: true } : { ok: false };
    }
    if (pages.has(clean)) return { ok: true, pageUrl: clean };
    if (clean.endsWith('/')) return { ok: false };
    if (files.includes(clean.slice(1))) return { ok: true };
    // A directory without the slash is redirected by the platform.
    if (pages.has(`${clean}/`)) return { ok: true, pageUrl: `${clean}/` };
    if (await exists(join(root, clean)).catch(() => false)) return { ok: true };
    return { ok: false };
  }

  for (const [url, { file, html }] of pages) {
    const problem = (text) => messages.push(`${file}: ${text}`);
    const isNotFound = file === NOT_FOUND_PAGE;
    const stripped = html.replace(/<!--[\s\S]*?-->/g, '');

    if (!/<html\b[^>]*\slang\s*=\s*["']en["']/i.test(stripped)) problem('missing lang="en"');

    const title = /<title>([\s\S]*?)<\/title>/i.exec(stripped)?.[1].trim() ?? '';
    if (title.length < 10) problem('<title> shorter than 10 characters');

    const metas = [...stripped.matchAll(/<meta\b[^>]*>/gi)].map((m) => attributes(m[0]));
    const description = metas.find((a) => a.name?.toLowerCase() === 'description')?.content ?? '';
    if (description.length < 50) problem('meta description shorter than 50 characters');

    const links = [...stripped.matchAll(/<link\b[^>]*>/gi)].map((m) => attributes(m[0]));
    if (isNotFound) {
      const noindex = metas.some(
        (a) => a.name?.toLowerCase() === 'robots' && /noindex/i.test(a.content ?? ''),
      );
      if (!noindex) problem('missing <meta name="robots" content="noindex">');
    } else {
      const canonical = links.find((a) => a.rel?.toLowerCase() === 'canonical')?.href ?? '';
      if (!canonical.startsWith(`${ORIGIN}/`)) problem(`no canonical link to ${ORIGIN}/…`);
    }

    const h1 = (stripped.match(/<h1\b/gi) ?? []).length;
    if (h1 !== 1) problem(`expected exactly one <h1>, found ${h1}`);

    const main = [...stripped.matchAll(/<main\b[^>]*>/gi)].map((m) => attributes(m[0]));
    if (!main.some((a) => a.id === 'main' && a.tabindex === '-1')) {
      problem('missing <main id="main" tabindex="-1">');
    }
    if (!/<a\b[^>]*\shref\s*=\s*["']#main["']/i.test(stripped)) {
      problem('missing skip link href="#main"');
    }

    for (const m of stripped.matchAll(/<[a-z][^>]*\ssrc\s*=\s*(?:"([^"]*)"|'([^']*)')/gi)) {
      const value = m[1] ?? m[2];
      if (isForeign(value)) problem(`foreign host in src: ${value}`);
    }
    for (const a of links) {
      if (a.href && isForeign(a.href)) problem(`foreign host in link href: ${a.href}`);
    }
    for (const m of stripped.matchAll(/\ssrcset\s*=\s*(?:"([^"]*)"|'([^']*)')/gi)) {
      for (const candidate of (m[1] ?? m[2]).split(',')) {
        const value = candidate.trim().split(/\s+/)[0];
        if (value && isForeign(value)) problem(`foreign host in srcset: ${value}`);
      }
    }

    for (const m of stripped.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)) {
      const a = attributes(m[1]);
      if (a.type?.toLowerCase() === 'application/ld+json') {
        try {
          JSON.parse(m[2]);
        } catch {
          problem('invalid JSON-LD');
        }
      } else if (!a.src) {
        problem('inline <script> without src');
      }
    }
    if (/<style\b/i.test(stripped)) problem('inline <style> element (blocked by the CSP)');
    if (/<[a-z][^>]*\sstyle\s*=/i.test(stripped)) {
      problem('style attribute (blocked by the CSP)');
    }

    const targets = [
      ...[...stripped.matchAll(/<a\b[^>]*>/gi)].map((m) => attributes(m[0]).href),
      ...links.map((a) => a.href),
      ...[...stripped.matchAll(/<[a-z][^>]*\ssrc\s*=\s*(?:"([^"]*)"|'([^']*)')/gi)].map(
        (m) => m[1] ?? m[2],
      ),
    ];
    for (const href of targets) {
      if (!href || isExternal(href)) continue;
      const cut = href.indexOf('#');
      const hash = cut === -1 ? '' : href.slice(cut + 1);
      const path = (cut === -1 ? href : href.slice(0, cut)).split('?')[0];
      if (path === '' && hash === '') continue;
      const target = path === '' ? { ok: true, pageUrl: url } : await resolveTarget(path, url);
      if (!target.ok) {
        problem(`dead link ${href}`);
      } else if (hash !== '' && target.pageUrl && !idsByUrl.get(target.pageUrl)?.has(hash)) {
        problem(`dead anchor ${href}`);
      }
    }
  }

  const sitemap = files.includes('sitemap.xml')
    ? await readFile(join(root, 'sitemap.xml'), 'utf8')
    : null;
  if (sitemap === null) {
    messages.push('sitemap.xml: missing');
  } else {
    for (const m of sitemap.matchAll(/<loc>\s*([^<]*?)\s*<\/loc>/g)) {
      const loc = m[1];
      const path = loc.startsWith(`${ORIGIN}/`) ? loc.slice(ORIGIN.length) : null;
      if (path === null) messages.push(`sitemap.xml: URL ${loc} is not on ${ORIGIN}/`);
      else if (!pages.has(path) || path === `/${NOT_FOUND_PAGE}`) {
        messages.push(`sitemap.xml: URL ${loc} has no page`);
      }
    }
  }

  for (const file of files.filter((f) => /^assets\/.*\.css$/.test(f))) {
    const css = await readFile(join(root, file), 'utf8');
    for (const m of css.matchAll(/url\(\s*(?:"([^"]*)"|'([^']*)'|([^)\s]*))\s*\)/gi)) {
      const value = m[1] ?? m[2] ?? m[3];
      if (isForeign(value)) messages.push(`${file}: foreign host in url(): ${value}`);
    }
  }

  return messages;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  const dir = fileURLToPath(new URL('../public/', import.meta.url));
  const messages = await checkSite(dir);
  for (const message of messages) console.error(message);
  if (messages.length > 0) {
    console.error(`${messages.length} problem(s) in website/public`);
    process.exit(1);
  }
  console.log('website/public: OK');
}

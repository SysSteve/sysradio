// @vitest-environment node
import { readFileSync } from 'node:fs';
import { deflateRawSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
// @ts-expect-error plain JS build script without type declarations
import { crlHosts, readZipEntry, render } from '../../scripts/android-nsc.mjs';

const library = (domains: string, base = 'false') => `<?xml version="1.0" encoding="utf-8"?>
<network-security-config>
  <base-config cleartextTrafficPermitted="${base}" />
  <!-- comment -->
  <domain-config cleartextTrafficPermitted="true">
${domains}
  </domain-config>
</network-security-config>
`;

describe('crlHosts', () => {
  it('reads the CRL hosts of the library config', () => {
    const xml = library(
      '    <domain includeSubdomains="true">yr2.c.lencr.org</domain>\n' +
        '    <domain includeSubdomains="true">c.pki.goog</domain>',
    );
    expect(crlHosts(xml)).toEqual(['c.pki.goog', 'yr2.c.lencr.org']);
  });

  it('refuses a config it does not fully understand', () => {
    const host = '    <domain includeSubdomains="true">c.pki.goog</domain>';
    // Cleartext everywhere, trust anchors, pins or odd host names need a human look.
    expect(() => crlHosts(library(host, 'true'))).toThrow();
    expect(() =>
      crlHosts(library(`${host}\n    <trust-anchors><certificates src="user" /></trust-anchors>`)),
    ).toThrow();
    expect(() =>
      crlHosts(library('    <domain includeSubdomains="true">evil.example/x</domain>')),
    ).toThrow();
    expect(() => crlHosts(library(''))).toThrow();
  });
});

describe('render', () => {
  const xml: string = render(['c.pki.goog', 'yr2.c.lencr.org']);

  it('keeps cleartext off by default and allows it for the loopback proxy and the CRL hosts', () => {
    expect(xml).toContain('<base-config cleartextTrafficPermitted="false" />');
    expect(xml).toMatch(
      /<domain-config cleartextTrafficPermitted="true">\s*<domain includeSubdomains="false">127\.0\.0\.1<\/domain>\s*<\/domain-config>/,
    );
    expect(xml).toContain('<domain includeSubdomains="true">yr2.c.lencr.org</domain>');
    expect(xml).toContain('rustls-platform-verifier/issues/221');
  });
});

it('the release network security config is generated (run `node scripts/android-nsc.mjs`)', () => {
  const file = readFileSync(
    new URL(
      '../../src-tauri/gen/android/app/src/main/res/xml/network_security_config.xml',
      import.meta.url,
    ),
    'utf8',
  );
  const hosts = [...file.matchAll(/<domain includeSubdomains="true">([^<]+)<\/domain>/g)].map(
    (m) => m[1],
  );
  expect(hosts).toContain('yr2.c.lencr.org');
  expect(file).toBe(render(hosts));
});

// A zip with one stored and one deflated entry, as an AAR may hold either.
function zip(entries: [string, string, boolean][]): Buffer {
  const locals: Buffer[] = [];
  const central: Buffer[] = [];
  let offset = 0;
  for (const [name, text, deflate] of entries) {
    const raw = Buffer.from(text);
    const data = deflate ? deflateRawSync(raw) : raw;
    const nameBuf = Buffer.from(name);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(deflate ? 8 : 0, 8);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(raw.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    const head = Buffer.alloc(46);
    head.writeUInt32LE(0x02014b50, 0);
    head.writeUInt16LE(deflate ? 8 : 0, 10);
    head.writeUInt32LE(data.length, 20);
    head.writeUInt32LE(raw.length, 24);
    head.writeUInt16LE(nameBuf.length, 28);
    head.writeUInt32LE(offset, 42);
    locals.push(local, nameBuf, data);
    central.push(head, nameBuf);
    offset += local.length + nameBuf.length + data.length;
  }
  const dir = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(dir.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, dir, end]);
}

it('reads stored and deflated entries from an AAR', () => {
  const aar = zip([
    ['AndroidManifest.xml', '<manifest />', false],
    ['res/xml/network_security_config.xml', '<network-security-config />', true],
  ]);
  expect(readZipEntry(aar, 'res/xml/network_security_config.xml').toString()).toBe(
    '<network-security-config />',
  );
  expect(readZipEntry(aar, 'AndroidManifest.xml').toString()).toBe('<manifest />');
  expect(() => readZipEntry(aar, 'missing.xml')).toThrow();
});

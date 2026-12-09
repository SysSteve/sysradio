// @vitest-environment node
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/** The generated Xcode project is public: it must never carry a personal Apple team id. */
const APPLE = join(__dirname, '../../src-tauri/gen/apple');
const SKIP = new Set(['build', 'Externals', 'Pods', 'DerivedData', 'xcuserdata', 'node_modules']);

function projectFiles(dir: string): string[] {
  const found: string[] = [];
  for (const name of readdirSync(dir)) {
    if (SKIP.has(name)) continue;
    const path = join(dir, name);
    if (statSync(path).isDirectory()) found.push(...projectFiles(path));
    else if (name === 'project.pbxproj' || name === 'project.yml') found.push(path);
  }
  return found;
}

// A team id is ten upper-case letters or digits, set directly or through a signing override.
const TEAM = /DEVELOPMENT_TEAM\s*(=|:)\s*"?[A-Z0-9]{10}\b/;

describe('iOS project hygiene', () => {
  it('the guard pattern detects a team id and ignores empty or variable values', () => {
    expect(TEAM.test('DEVELOPMENT_TEAM = AB12CD34EF;')).toBe(true);
    expect(TEAM.test('DEVELOPMENT_TEAM: "AB12CD34EF"')).toBe(true);
    expect(TEAM.test('DEVELOPMENT_TEAM = "";')).toBe(false);
    expect(TEAM.test('DEVELOPMENT_TEAM = "$(SYSRADIO_TEAM_ID)";')).toBe(false);
  });

  it('the generated project is tracked and carries no development team', () => {
    expect(existsSync(APPLE), 'run `pnpm tauri ios init`').toBe(true);
    const files = projectFiles(APPLE);
    expect(files.some((f) => f.endsWith('project.pbxproj'))).toBe(true);
    for (const file of files) {
      expect(TEAM.test(readFileSync(file, 'utf8')), file).toBe(false);
    }
  });
});

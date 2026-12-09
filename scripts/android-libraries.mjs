// Lists the libraries that end up in the Android APK, for the licence dialog.
//   node scripts/android-libraries.mjs [path/to/gradle-dependencies-output]
// Without an argument it runs Gradle in src-tauri/gen/android (after `sh scripts/android.sh
// build`, which generates the Gradle settings) and rewrites scripts/licenses/android-libraries.json.
// Commit the result when the dependencies change; src/lib/licenses.test.ts fails for libraries
// whose group has no licence in scripts/licenses.mjs.
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const CONFIGURATION = 'universalReleaseRuntimeClasspath';
export const LIST = new URL('./licenses/android-libraries.json', import.meta.url);

/** "group:artifact:version" for every library in `gradlew :app:dependencies` output. */
export function parseDependencies(output) {
  const found = new Set();
  for (const line of output.split('\n')) {
    const m = line.match(/^[| ]*[+\\]--- (.+)$/);
    if (!m) continue;
    const text = m[1].replace(/ \((\*|c|n)\)$/, '');
    if (text.startsWith('project ')) continue;
    // "g:a:1.0 -> 2.0" resolves to 2.0; "g:a -> 2.0" and "g:a:1.0 -> g:b:2.0" are covered too.
    const [from, to] = text.split(' -> ');
    const parts = from.split(':');
    const group = parts[0];
    const artifact = parts[1];
    let version = parts[2] ?? '';
    if (to !== undefined) {
      const target = to.split(':');
      if (target.length >= 3) found.add(target.slice(0, 3).join(':'));
      else version = target[0];
      if (target.length >= 3) continue;
    }
    if (artifact && version) found.add(`${group}:${artifact}:${version}`);
  }
  // Constraints and BOMs resolve to the same artifact; keep one entry per artifact and version.
  return [...found].sort();
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  const file = process.argv[2];
  const output = file
    ? readFileSync(file, 'utf8')
    : execFileSync(
        './gradlew',
        ['--offline', '-q', ':app:dependencies', '--configuration', CONFIGURATION],
        { cwd: 'src-tauri/gen/android', encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 },
      );
  const libraries = parseDependencies(output);
  if (libraries.length < 20) throw new Error(`only ${libraries.length} libraries found`);
  writeFileSync(LIST, `${JSON.stringify(libraries, null, 2)}\n`);
  console.log(`${libraries.length} libraries written`);
}

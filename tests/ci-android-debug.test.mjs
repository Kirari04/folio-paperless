import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const script = fileURLToPath(new URL('../scripts/ci-android-debug.sh', import.meta.url));
const resolver = 'plugins { id("org.gradle.toolchains.foojay-resolver-convention").version("1.0.0") }';

function run(t, failure, failures, jdk = '17.0.17') {
  const cwd = mkdtempSync(join(tmpdir(), 'folio-ci-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const plugin = 'node_modules/@react-native/gradle-plugin';
  mkdirSync(join(cwd, plugin), { recursive: true });
  mkdirSync(join(cwd, 'android'));
  const settings = join(cwd, plugin, 'settings.gradle.kts');
  const original = [resolver, 'include(":settings-plugin")', ''].join('\n');
  writeFileSync(settings, original);
  writeFileSync(join(cwd, 'release'), `JAVA_VERSION="${jdk}"\n`);
  writeFileSync(join(cwd, 'sleep'), '#!/bin/bash\necho "sleep $1" >> calls\n', { mode: 0o755 });
  writeFileSync(join(cwd, 'calls'), '');
  writeFileSync(join(cwd, 'android/gradlew'), `#!/bin/bash
set -eu
[[ "$1" == ':app:assembleDebug' ]]
[[ "$(cat ../${plugin}/settings.gradle.kts)" == 'include(":settings-plugin")' ]]
echo build >> ../calls
if (( $(grep -c build ../calls) <= FAILURES )); then
  echo "$FAILURE" >&2
  exit 23
fi
`, { mode: 0o755 });
  const result = spawnSync('bash', [script], {
    cwd, encoding: 'utf8',
    env: { ...process.env, PATH: cwd + ':' + process.env.PATH, JAVA_HOME: cwd, FAILURE: failure, FAILURES: String(failures) },
  });
  assert.equal(readFileSync(settings, 'utf8'), original);
  return { ...result, calls: readFileSync(join(cwd, 'calls'), 'utf8').trim() };
}

const options = { skip: process.platform === 'win32' };
const transient = "Could not GET 'https://example.invalid/a.jar'. Received status code 503 from server";

test('Android CI retries a transient download with backoff and restores Gradle settings', options, t => {
  const result = run(t, transient, 2);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.calls, 'build\nsleep 10\nbuild\nsleep 20\nbuild');
  assert.match(result.stdout, /status code 503/);
});

test('Android CI preserves failure after three attempts', options, t => {
  const result = run(t, 'Could not download a.jar\njava.net.SocketTimeoutException: Read timed out', 3);
  assert.equal(result.status, 23);
  assert.equal(result.calls, 'build\nsleep 10\nbuild\nsleep 20\nbuild');
});

test('Android CI stops immediately for compilation and permanent dependency failures', options, t => {
  for (const error of ['Compilation error', 'Could not GET artifact. Received status code 404', 'Could not resolve plugin']) {
    const result = run(t, error, 1);
    assert.equal(result.status, 23);
    assert.equal(result.calls, 'build');
  }
});

test('Android CI requires the requested JDK before removing its resolver', options, t => {
  const result = run(t, '', 0, '21.0.1');
  assert.equal(result.status, 1);
  assert.equal(result.calls, '');
});

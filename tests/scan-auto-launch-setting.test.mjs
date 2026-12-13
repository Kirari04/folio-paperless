import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { scheduleScannerLaunch } from '../src/lib/scan-auto-launch.ts';

const scanSource = readFileSync(new URL('../src/app/scan.tsx', import.meta.url), 'utf8');
const contextSource = readFileSync(new URL('../src/context/app-context.tsx', import.meta.url), 'utf8');
const settingsSource = readFileSync(new URL('../src/app/settings.tsx', import.meta.url), 'utf8');
const catalogs = readFileSync(new URL('../src/i18n/catalogs.ts', import.meta.url), 'utf8');

const eligible = {
  platform: 'android', ready: true, enabled: true, profileCount: 1,
  focused: true, appActive: true, locked: false,
};

test('only a visible, unlocked Android screen with one profile can auto-launch', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  for (const change of [
    { platform: 'ios' }, { platform: 'web' }, { ready: false }, { enabled: false },
    { enabled: 'false' }, { profileCount: 0 }, { profileCount: 2 }, { focused: false },
    { appActive: false }, { locked: true },
  ]) {
    assert.equal(scheduleScannerLaunch({ ...eligible, ...change }, { current: false }, assert.fail), undefined);
  }
  t.mock.timers.tick(500);
  assert.match(scanSource, /ready: preferencesReady && !isBootstrapping/);
  assert.match(scanSource, /enabled: preferences.autoLaunchScanner/);
});

test('a cancelled render can reschedule, but returning from the scanner cannot launch twice', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const handled = { current: false };
  const launch = t.mock.fn();
  const cancel = scheduleScannerLaunch(eligible, handled, launch);
  t.mock.timers.tick(100);
  cancel();
  scheduleScannerLaunch(eligible, handled, launch);
  t.mock.timers.tick(219);
  assert.equal(launch.mock.callCount(), 0);
  t.mock.timers.tick(1);
  assert.equal(launch.mock.callCount(), 1);
  scheduleScannerLaunch(eligible, handled, launch);
  t.mock.timers.tick(500);
  assert.equal(launch.mock.callCount(), 1);
});

test('an explicit action during the delay takes precedence', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const handled = { current: false };
  scheduleScannerLaunch(eligible, handled, assert.fail);
  handled.current = true;
  t.mock.timers.tick(500);
});

test('the preference defaults to the historical behaviour and has a settings row on Android', () => {
  assert.match(contextSource, /autoLaunchScanner: true,/);
  assert.match(settingsSource, /Platform\.OS === 'android' && \(\s*\n\s*<SettingRow\s*\n\s*icon=\{ScanLine\}/);
  assert.match(settingsSource, /togglePreference\('autoLaunchScanner', value\)/);
  for (const key of ['settings.autoLaunchScannerTitle', 'settings.autoLaunchScannerSubtitle']) {
    assert.equal(catalogs.split(`'${key}':`).length - 1, 3, `${key} present in en, de and fr`);
  }
});

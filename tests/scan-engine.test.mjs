import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import test from 'node:test';

import {
  DEFAULT_SCAN_ENGINE_PREFERENCE,
  SCAN_ENGINE_PREFERENCES,
  bundlesBuiltInScanner,
  chooseScanEngine,
  fallbackScanEngine,
  isScanEnginePreference,
  restoreScanEnginePreference,
  supportsFairScan,
} from '../src/lib/scan-engine.ts';
import {
  FAIRSCAN_FDROID_URL,
  FAIRSCAN_FILE_PROVIDER_AUTHORITY,
  FAIRSCAN_INTENT_ACTION,
  FAIRSCAN_MAX_SCAN_BYTES,
  FAIRSCAN_NATIVE_ERROR_REASONS,
  FAIRSCAN_PACKAGE_NAME,
  FAIRSCAN_PLAY_URL,
  FAIRSCAN_UNAVAILABLE_CODE,
  FairScanError,
  fairScanErrorFromRejection,
  fairScanInstallTarget,
  isFairScanAvailabilityFailure,
  parseFairScanResult,
} from '../src/lib/fairscan-contract.ts';
import { folioDistributionChannel } from '../src/lib/distribution.ts';
import { DEFAULT_MAX_INTAKE_BYTES } from '../src/lib/intake.ts';

const require = createRequire(import.meta.url);
const platformPlugin = require('../plugins/withFolioPlatformIntegrations.js');

const read = (path) => fs.readFileSync(new URL(path, import.meta.url), 'utf8');
const nativeSource = read(
  '../modules/folio-platform/android/src/main/java/app/folio/platform/FolioFairScanScanner.kt',
);
const moduleSource = read(
  '../modules/folio-platform/android/src/main/java/app/folio/platform/FolioPlatformModule.kt',
);
const scanSource = read('../src/app/scan.tsx');
const settingsSource = read('../src/app/settings.tsx');
const scannerSource = read('../src/lib/document-scanner.ts');
const appContextSource = read('../src/context/app-context.tsx');

const PRIVATE_SCAN = 'file:///data/user/0/app.folio.paperless/cache/folio-scans/fairscan-0f8fad5b-d9cb-469f-a165-70867728950e.pdf';

function decide(overrides) {
  return chooseScanEngine({
    platform: 'android',
    preference: 'auto',
    fairScanAvailable: false,
    ...overrides,
  });
}

test('missing or unknown preferences keep the built-in scanner after an update', () => {
  assert.equal(DEFAULT_SCAN_ENGINE_PREFERENCE, 'builtin');
  assert.deepEqual([...SCAN_ENGINE_PREFERENCES].sort(), ['auto', 'builtin', 'fairscan']);
  for (const preference of SCAN_ENGINE_PREFERENCES) {
    assert.equal(isScanEnginePreference(preference), true);
    assert.equal(restoreScanEnginePreference(preference), preference);
  }
  for (const value of ['mlkit', '', null, undefined, 0, {}]) {
    assert.equal(isScanEnginePreference(value), false);
    assert.equal(restoreScanEnginePreference(value), 'builtin');
  }
  // The default applies even when FairScan is installed.
  assert.deepEqual(
    decide({ preference: DEFAULT_SCAN_ENGINE_PREFERENCE, fairScanAvailable: true }),
    { engine: 'builtin' },
  );
  assert.match(appContextSource, /scanEngine: restoreScanEnginePreference\(mergedPreferences\.scanEngine\)/);
});

test('an explicit Automatic choice prefers an installed FairScan, then the built-in scanner', () => {
  assert.deepEqual(decide({ fairScanAvailable: true }), { engine: 'fairscan' });
  assert.deepEqual(decide({}), { engine: 'builtin' });
});

test('an explicit FairScan choice never opens another engine', () => {
  assert.deepEqual(
    decide({ preference: 'fairscan' }),
    { engine: null, reason: 'fairscan-not-installed' },
  );
  assert.deepEqual(decide({ preference: 'fairscan', fairScanAvailable: true }), { engine: 'fairscan' });
  for (const failure of ['unavailable', 'failed']) {
    assert.equal(
      fallbackScanEngine({ platform: 'android', preference: 'fairscan', attempted: 'fairscan', failure }),
      null,
    );
  }
});

test('an explicit built-in choice ignores an installed FairScan', () => {
  assert.deepEqual(decide({ preference: 'builtin', fairScanAvailable: true }), { engine: 'builtin' });
});

test('Automatic retries the built-in scanner only when FairScan could not be reached', () => {
  assert.equal(
    fallbackScanEngine({ platform: 'android', preference: 'auto', attempted: 'fairscan', failure: 'unavailable' }),
    'builtin',
  );
  // A started scan that failed, was cancelled, or returned a bad PDF is
  // reported, not silently repeated in another engine.
  assert.equal(
    fallbackScanEngine({ platform: 'android', preference: 'auto', attempted: 'fairscan', failure: 'failed' }),
    null,
  );
  assert.equal(
    fallbackScanEngine({ platform: 'android', preference: 'auto', attempted: 'builtin', failure: 'unavailable' }),
    null,
  );
  for (const reason of ['bridge-missing', 'not-installed']) {
    assert.equal(isFairScanAvailabilityFailure(reason), true);
  }
  for (const reason of ['busy', 'launch-failed', 'invalid-result', 'too-large', 'copy-failed', 'interrupted']) {
    assert.equal(isFairScanAvailabilityFailure(reason), false);
  }
  // Cancellation is a result, not an exception, so it can never reach the
  // fallback path.
  assert.match(scannerSource, /if \(!document\) return \{ kind: 'cancelled' \};/);
});

test('the preference only exists on Android; iOS keeps its built-in route', () => {
  assert.equal(supportsFairScan('ios'), false);
  assert.equal(supportsFairScan('web'), false);
  assert.equal(supportsFairScan('android'), true);
  for (const preference of SCAN_ENGINE_PREFERENCES) {
    assert.deepEqual(
      decide({ platform: 'ios', preference, fairScanAvailable: true }),
      { engine: 'builtin' },
    );
    assert.equal(
      fallbackScanEngine({ platform: 'ios', preference, attempted: 'fairscan', failure: 'unavailable' }),
      null,
    );
  }
  assert.equal(bundlesBuiltInScanner('web'), false);
  assert.deepEqual(decide({ platform: 'web' }), { engine: null, reason: 'no-scan-engine' });
  assert.match(settingsSource, /const scanEngineChoiceAvailable = supportsFairScan\(Platform\.OS\)/);
});

test('a cancelled FairScan scan is an empty result, not a failure', () => {
  assert.equal(parseFairScanResult(null), null);
  assert.equal(parseFairScanResult(undefined), null);
});

test('only a PDF already copied into Folio’s private scan cache is accepted', () => {
  assert.deepEqual(parseFairScanResult({ uri: PRIVATE_SCAN, pageCount: 3 }), { uri: PRIVATE_SCAN, pageCount: 3 });
  for (const uri of [
    `content://${FAIRSCAN_FILE_PROVIDER_AUTHORITY}/pdfs/scan.pdf`,
    'file:///data/user/0/app.folio.paperless/cache/other/fairscan-0f8fad5b-d9cb-469f-a165-70867728950e.pdf',
    'file:///data/user/0/app.folio.paperless/cache/folio-scans/../fairscan-0f8fad5b-d9cb-469f-a165-70867728950e.pdf',
    'file:///data/user/0/app.folio.paperless/cache/folio-scans/fairscan-x.pdf',
    '',
  ]) {
    assert.throws(
      () => parseFairScanResult({ uri, pageCount: 1 }),
      (error) => error instanceof FairScanError && error.reason === 'invalid-result',
    );
  }
});

test('an unreadable page count only falls back for a PDF the native side recognised', () => {
  for (const pageCount of [null, undefined, 0, -2, 1.5, Number.NaN, 'many']) {
    assert.deepEqual(parseFairScanResult({ uri: PRIVATE_SCAN, pageCount }), { uri: PRIVATE_SCAN, pageCount: null });
  }
  // Recognition happens before the page count is read, and a failed check
  // rejects the scan instead of reaching the fallback.
  const recognise = nativeSource.indexOf('requireRecognizablePdf(copy)');
  const count = nativeSource.indexOf('"pageCount" to readPageCount(copy)');
  assert.ok(recognise > 0 && count > recognise);
  assert.match(nativeSource, /"%PDF-"/);
  assert.match(nativeSource, /"%%EOF"/);
});

test('native rejections become fixed reasons and never carry provider text', () => {
  const nativeCodes = [...nativeSource.matchAll(/const val FAIRSCAN_ERROR_[A-Z_]+ = "(ERR_FAIRSCAN_[A-Z_]+)"/g)]
    .map((match) => match[1])
    .sort();
  assert.deepEqual(nativeCodes, Object.keys(FAIRSCAN_NATIVE_ERROR_REASONS).sort());
  assert.equal(FAIRSCAN_NATIVE_ERROR_REASONS[FAIRSCAN_UNAVAILABLE_CODE], 'not-installed');

  const leaked = Object.assign(new Error('/data/user/0/org.fairscan.app/cache/pdfs/secret.pdf'), {
    code: 'ERR_FAIRSCAN_COPY',
  });
  const mapped = fairScanErrorFromRejection(leaked);
  assert.equal(mapped.reason, 'copy-failed');
  assert.doesNotMatch(mapped.message, /data|secret|pdfs/);
  assert.equal(fairScanErrorFromRejection(new Error('boom')).reason, 'launch-failed');
  assert.equal(fairScanErrorFromRejection(null).reason, 'launch-failed');

  // Native rejections never forward an exception's text or cause.
  assert.doesNotMatch(nativeSource, /error\.message/);
  assert.match(nativeSource, /promise\.reject\(code, message, null\)/);
  // The screen shows FairScan failures through fixed, localized copy only.
  assert.match(scanSource, /message: t\(fairScanErrorKeys\[error\.reason\]\)/);
});

test('FairScan is reached only through the official package and a granted FileProvider URI', () => {
  assert.equal(FAIRSCAN_PACKAGE_NAME, 'org.fairscan.app');
  assert.equal(FAIRSCAN_INTENT_ACTION, 'org.fairscan.app.action.SCAN_TO_PDF');
  assert.equal(FAIRSCAN_FILE_PROVIDER_AUTHORITY, 'org.fairscan.app.fileprovider');
  assert.equal(platformPlugin.FAIRSCAN_SCAN_TO_PDF_ACTION, FAIRSCAN_INTENT_ACTION);

  assert.match(nativeSource, /FAIRSCAN_SCAN_TO_PDF_ACTION = "org\.fairscan\.app\.action\.SCAN_TO_PDF"/);
  assert.match(nativeSource, /FAIRSCAN_PACKAGE_NAME = "org\.fairscan\.app"/);
  assert.match(nativeSource, /FAIRSCAN_FILE_PROVIDER_AUTHORITY = "org\.fairscan\.app\.fileprovider"/);
  assert.match(nativeSource, /Intent\(FAIRSCAN_SCAN_TO_PDF_ACTION\)\.setPackage\(FAIRSCAN_PACKAGE_NAME\)/);
  assert.match(nativeSource, /PackageManager\.MATCH_DEFAULT_ONLY/);
  assert.match(nativeSource, /startActivityForResult\(scanIntent\(\), FAIRSCAN_REQUEST_CODE\)/);
  assert.doesNotMatch(nativeSource, /startActivityForResult\(Intent\(/);
  assert.match(nativeSource, /data\.flags and Intent\.FLAG_GRANT_READ_URI_PERMISSION/);
  assert.match(nativeSource, /uri\.authority != FAIRSCAN_FILE_PROVIDER_AUTHORITY/);
  assert.match(nativeSource, /checkUriPermission\(/);
  assert.match(nativeSource, /Activity\.RESULT_CANCELED/);
});

test('the copy is bounded like intake and runs off the UI thread', () => {
  assert.equal(FAIRSCAN_MAX_SCAN_BYTES, DEFAULT_MAX_INTAKE_BYTES);
  assert.match(nativeSource, /MAX_SCAN_BYTES = 250L \* 1024L \* 1024L/);
  assert.equal(250 * 1024 * 1024, FAIRSCAN_MAX_SCAN_BYTES);
  assert.match(nativeSource, /worker\.execute \{ receive\(/);
  assert.match(nativeSource, /context\.cacheDir, SCAN_CACHE_DIRECTORY/);
  assert.match(moduleSource, /AsyncFunction\("scanWithFairScanAsync"\)[\s\S]*?\.runOnQueue\(Queues\.MAIN\)/);
  assert.match(moduleSource, /OnDestroy \{\s*fairScanScanner\.abandon\(\)/);
  // A copy that finishes after its request settled deletes itself.
  assert.match(nativeSource, /if \(!request\.resolve\(result\)\) copy\.delete\(\)/);
});

test('the scan screen cleans late files and keeps failed hand-offs for a stable retry', () => {
  // A scanner that returns after the screen is gone leaves nothing behind.
  assert.match(scanSource, /if \(!mountedRef\.current\) \{[\s\S]*?discardLaunchResult\(result\)/);
  // A failed save keeps the PDF bound to the destination of the scan.
  assert.match(scanSource, /const pending: ScanHandoff = \{ file: result\.file, profileId \}/);
  assert.match(scanSource, /pending\.profileId !== activeProfileIdRef\.current/);
  assert.match(scanSource, /depositScanFile\(pending\.file, pending\.profileId\)/);
  assert.match(appContextSource, /options\.expectedProfileId !== profileId[\s\S]*?throw new Error\(translateRuntime\('scan\.handoffDestinationChanged'\)\)[\s\S]*?await stageIntakeBatch/);
  assert.match(appContextSource, /await folioRepository\.writeTasks\(durableTasks\)[\s\S]*?options\.expectedProfileId !== undefined && activeProfileIdRef\.current !== profileId[\s\S]*?return \{ \.\.\.staged, accepted, batchId \}/);
  assert.match(scanSource, /\/\/ Keep the PDF for a retry to the same destination\./);
  // Leaving or discarding removes the kept PDF.
  assert.match(scanSource, /abandonedHandoff && !stagingRef\.current/);
  assert.match(scanSource, /const discardHandoff = useCallback/);
  // Destination changes and navigation wait for launches and saves.
  assert.match(scanSource, /const destinationLocked = navigationLocked \|\| !!switchingProfileId \|\| !!handoff/);
  assert.match(scanSource, /addListener\('beforeRemove'/);
  assert.match(scanSource, /if \(navigation\.isFocused\(\) && pending\.profileId === activeProfileIdRef\.current\) \{\s*routeAfterDeposit\(intake\?\.batchId\)/);
  assert.match(scanSource, /smartLaunchRef\.current\s*\|\| stagingRef\.current\s*\|\| handoffRef\.current/);
  // The automatic launch only counts once its timer actually fires.
  assert.match(
    scanSource,
    /setTimeout\(\(\) => \{\s*\/\/[^\n]*\n\s*\/\/[^\n]*\n\s*if \(autoLaunchRef\.current\) return;\s*autoLaunchRef\.current = true;/,
  );
});

test('install links follow the distribution channel', () => {
  assert.deepEqual(fairScanInstallTarget('store'), { store: 'play', url: FAIRSCAN_PLAY_URL });
  assert.deepEqual(fairScanInstallTarget('github'), { store: 'fdroid', url: FAIRSCAN_FDROID_URL });
  assert.equal(FAIRSCAN_FDROID_URL, 'https://f-droid.org/packages/org.fairscan.app/');
  assert.equal(FAIRSCAN_PLAY_URL, 'https://play.google.com/store/apps/details?id=org.fairscan.app');
  assert.equal(folioDistributionChannel({ folioDistribution: 'store' }), 'store');
  assert.equal(folioDistributionChannel({ folioDistribution: 'github' }), 'github');
  for (const extra of [undefined, null, [], {}, { folioDistribution: 'play' }]) {
    assert.equal(folioDistributionChannel(extra), 'github');
  }
});

test('the Android manifest declares the intent package visibility needs', () => {
  const manifest = platformPlugin.addAndroidScanEngineQueries({
    manifest: { $: { 'xmlns:android': 'http://schemas.android.com/apk/res/android' } },
  });
  assert.deepEqual(manifest.manifest.queries, [{
    intent: [{ action: [{ $: { 'android:name': FAIRSCAN_INTENT_ACTION } }] }],
  }]);

  // Prebuild runs the mod on every `expo prebuild`, so it has to be idempotent.
  const again = platformPlugin.addAndroidScanEngineQueries(manifest);
  assert.equal(again.manifest.queries[0].intent.length, 1);

  const existing = platformPlugin.addAndroidScanEngineQueries({
    manifest: {
      $: { 'xmlns:android': 'http://schemas.android.com/apk/res/android' },
      queries: [{ intent: [{ action: [{ $: { 'android:name': 'android.intent.action.VIEW' } }] }] }],
    },
  });
  assert.equal(existing.manifest.queries[0].intent.length, 2);
});

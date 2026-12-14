import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import test from 'node:test';
import { createElement } from 'react';
import { act, create } from 'react-test-renderer';
import ts from 'typescript';

const screenUrl = new URL('../src/app/scan.tsx', import.meta.url);
const editorUrl = new URL('../src/components/scan-page-editor.tsx', import.meta.url);
const privacyUrl = new URL('../src/context/app-privacy-context.tsx', import.meta.url);
const i18nCoreUrl = new URL('../src/i18n/core.ts', import.meta.url);
const schedulerUrl = new URL('../src/lib/scan-auto-launch.ts', import.meta.url);
const sourceUrls = new Map([screenUrl, editorUrl, privacyUrl, schedulerUrl].map((url) => [url.href, url]));
const localImports = {
  '@/lib/scan-auto-launch': schedulerUrl,
  '@/components/scan-page-editor': editorUrl,
  '@/context/app-privacy-context': privacyUrl,
};
const reactUrl = import.meta.resolve('react');
const host = (...names) => names.map((name) => `export const ${name} = '${name}';`).join('\n');
const stubs = {
  '@react-navigation/native': `
    export { useEffect as useFocusEffect } from '${reactUrl}';
    export function useIsFocused() { return true; }
    export function useNavigation() { return { setOptions() {} }; }
  `,
  '@shopify/flash-list': `
    import { Fragment, createElement } from '${reactUrl}';
    export const FlashList = (props) => createElement('FlashList', props,
      props.data.map((item, index) => createElement(Fragment, { key: props.keyExtractor(item, index) },
        props.renderItem({ item, index }))));
  `,
  'expo-camera': `
    import { createElement, forwardRef, useImperativeHandle } from '${reactUrl}';
    export function useCameraPermissions() { return [{ granted: true }]; }
    export const CameraView = forwardRef((props, ref) => {
      useImperativeHandle(ref, () => ({
        takePictureAsync: async () => ({
          uri: 'file:///camera-' + (++globalThis.scanProbe.nextPhoto) + '.jpg',
          width: 1080,
          height: 1920,
        }),
      }), []);
      return createElement('CameraView', props);
    });
  `,
  'expo-document-picker': 'export const getDocumentAsync = () => globalThis.scanProbe.pick();',
  'expo-image': host('Image'),
  'lucide-react-native': host(
    'ArrowLeft', 'ArrowRight', 'ChevronRight', 'Camera', 'Check', 'ChevronLeft', 'ChevronDown',
    'CircleAlert', 'Crop', 'FileUp', 'Images', 'Layers3', 'Plus', 'RotateCcw',
    'RotateCw', 'ScanLine', 'Server', 'Sparkles', 'Trash2', 'WandSparkles', 'X', 'Zap', 'ZapOff',
  ),
  'react-native': `
    ${host('ActivityIndicator', 'Modal', 'ScrollView', 'Text', 'View')}
    export const Platform = { OS: 'android' };
    export const Linking = {};
    export const AccessibilityInfo = { announceForAccessibility() {} };
    export const StyleSheet = { absoluteFill: {} };
    export const BackHandler = { addEventListener: () => ({ remove() {} }) };
  `,
  'react-native-safe-area-context': host('SafeAreaView'),
  'react-native-svg': `export default 'Svg'; ${host('Polygon')}`,
  '@/components/motion': `
    export const MotionPressable = 'Pressable';
    export function animateLayout() {}
    export async function hapticFeedback() {}
  `,
  '@/constants/theme': `
    export const fonts = {}, palette = {}, radii = {}, shadows = {};
    export const createThemedStyleSheet = (styles) => styles;
  `,
  '@/context/app-context': `
    export function useApp() { return globalThis.scanProbe.app; }
  `,
  '@/i18n': `
    import { translate } from '${i18nCoreUrl.href}';
    const t = (key, values) => key === 'scan.cornerPosition' ? translate('en', key, values) : key;
    export function useI18n() { return { t, formatNumber: String }; }
  `,
  '@/i18n/error-presentation': `
    export function presentRuntimeError(error, fallback) { return error?.message || fallback; }
  `,
  '@/lib/document-scanner': `
    export const MAX_MANUAL_SCAN_PAGES = 20;
    export const FULL_SCAN_PAGE = [0, 0, 1, 0, 1, 1, 0, 1];
    export const androidManualScanner = { hasGooglePlayServices: () => globalThis.scanProbe.playServices };
    export const launchSmartScanner = () => globalThis.scanProbe.launch();
    export const prepareScan = (session, kind) => globalThis.scanProbe.prepare(session, kind);
    export const discardScan = (session) => globalThis.scanProbe.discards.push(session);
    export async function discardTemporaryFiles(uris) {
      globalThis.scanProbe.deleted.push(...new Set(uris.filter(Boolean)));
    }
    export async function pruneStaleScanFiles() {}
    export async function retainManualScanPhoto(uri) { return uri; }
    export async function editManualScanPage() {}
    export class SmartScannerUnavailableError extends Error {}
  `,
  '@/lib/router': `
    export function useRouter() { return globalThis.scanProbe.router; }
  `,
};

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (!sourceUrls.has(context.parentURL)) return nextResolve(specifier, context);
    if (Object.hasOwn(localImports, specifier)) {
      return { shortCircuit: true, url: localImports[specifier].href };
    }
    if (Object.hasOwn(stubs, specifier)) {
      return {
        shortCircuit: true,
        url: `data:text/javascript;base64,${Buffer.from(stubs[specifier]).toString('base64')}`,
      };
    }
    return nextResolve(specifier, context);
  },
  load(url, context, nextLoad) {
    const source = sourceUrls.get(url);
    if (!source) return nextLoad(url, context);
    const { outputText } = ts.transpileModule(readFileSync(source, 'utf8'), {
      compilerOptions: {
        module: ts.ModuleKind.ESNext,
        target: ts.ScriptTarget.ES2022,
        jsx: ts.JsxEmit.ReactJSX,
      },
      fileName: source.pathname,
    });
    return { format: 'module', shortCircuit: true, source: outputText };
  },
});

const { default: ScanScreen } = await import(screenUrl.href);
const { ScanPageEditor } = await import(editorUrl.href);
const { AppPrivacyProvider } = await import(privacyUrl.href);
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

async function mountScanner(t, { playServices = true, autoLaunchScanner = true } = {}) {
  const probe = {
    playServices,
    discards: [],
    deleted: [],
    nextPhoto: 0,
    launch: t.mock.fn(async () => null),
    pick: t.mock.fn(async () => ({ canceled: true })),
    prepare: t.mock.fn(async (session) => ({
      name: 'Scan.pdf',
      uri: session.pdfUri ?? 'file:///scan.pdf',
      mimeType: 'application/pdf',
    })),
    router: { replace: t.mock.fn(), back() {} },
    app: {
      activeProfile: { id: 'profile-1', displayName: 'Archive' },
      profiles: [{ id: 'profile-1', displayName: 'Archive' }],
      profileConfigured: true,
      isBootstrapping: false,
      preferencesReady: true,
      preferences: { autoLaunchScanner },
      prepareDocuments: t.mock.fn(),
    },
  };
  globalThis.scanProbe = probe;
  let renderer;
  const screen = (appActive, locked) => createElement(
    AppPrivacyProvider,
    { value: { appActive, locked } },
    createElement(ScanScreen),
  );
  await act(async () => { renderer = create(screen(true, false)); });
  t.after(async () => {
    await act(async () => renderer.unmount());
    delete globalThis.scanProbe;
  });
  return {
    ...probe,
    renderer,
    setPrivacy: (active, locked) => act(async () => renderer.update(screen(active, locked))),
    press: async (label) => act(async () => findButton(renderer, label).props.onPress()),
  };
}

function findButton(renderer, label) {
  return renderer.root.findAllByType('Pressable').find((button) => (
    button.props.accessibilityLabel === label
    || button.findAllByType('Text').some((text) => text.props.children === label)
  ));
}

for (const options of [{ autoLaunchScanner: false }, { playServices: false }]) {
  test('no automatic smart scan with ' + JSON.stringify(options), async (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const { launch, press } = await mountScanner(t, options);
    await act(async () => t.mock.timers.tick(500));
    assert.equal(launch.mock.callCount(), 0);
    await press('scan.manualCamera');
    assert.equal(launch.mock.callCount(), 0);
  });
}

test('manual camera releases the preview while inactive or locked and waits for readiness on return', async (t) => {
  const { renderer, press, setPrivacy } = await mountScanner(t, { autoLaunchScanner: false });
  await press('scan.manualCamera');
  await act(async () => renderer.root.findByType('CameraView').props.onCameraReady());
  assert.equal(findButton(renderer, 'scan.takePicture').props.disabled, false);
  await setPrivacy(false, false);
  assert.equal(renderer.root.findAllByType('CameraView').length, 0);
  await setPrivacy(true, true);
  assert.equal(renderer.root.findAllByType('CameraView').length, 0);
  await setPrivacy(true, false);
  assert.equal(renderer.root.findAllByType('CameraView').length, 1);
  assert.equal(findButton(renderer, 'scan.takePicture').props.disabled, true);
});

test('choosing manual capture cancels smart auto-launch and leaves explicit smart scan available', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { renderer, launch, press } = await mountScanner(t);

  await press('scan.manualCamera');
  await act(async () => t.mock.timers.tick(500));
  assert.equal(renderer.root.findAllByType('CameraView').length, 1);
  assert.equal(launch.mock.callCount(), 0);

  await press('scan.backOptions');
  await act(async () => t.mock.timers.tick(500));
  assert.equal(launch.mock.callCount(), 0);
  await press('scan.startSmart');
  assert.equal(launch.mock.callCount(), 1);
});

test('file selection prevents auto-launch, recovers from picker errors and allows retry', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { renderer, launch, pick, press, app } = await mountScanner(t);
  pick.mock.mockImplementationOnce(async () => { throw new Error('Picker unavailable'); });
  await press('scan.importFile');
  assert.ok(renderer.root.findAllByType('Text').some((node) => node.props.children === 'Picker unavailable'));
  assert.equal(findButton(renderer, 'scan.importFile').props.disabled, false);
  await press('scan.importFile');
  await act(async () => t.mock.timers.tick(500));
  assert.equal(launch.mock.callCount(), 0);
  assert.equal(pick.mock.callCount(), 2);
  assert.equal(app.prepareDocuments.mock.callCount(), 0);
  assert.equal(findButton(renderer, 'scan.manualCamera').props.disabled, false);
});

test('an in-flight smart launch excludes a manual tap before the UI updates', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { renderer, launch } = await mountScanner(t);
  const smartResult = Promise.withResolvers();
  launch.mock.mockImplementation(() => smartResult.promise);
  const openManual = findButton(renderer, 'scan.manualCamera').props.onPress;

  await act(async () => {
    t.mock.timers.tick(220);
    openManual();
  });
  assert.equal(launch.mock.callCount(), 1);
  assert.equal(renderer.root.findAllByType('CameraView').length, 0);
  await act(async () => smartResult.resolve(null));
});

test('a rejected PDF stays in review and a successful retry stages the same scan', async (t) => {
  const { renderer, app, discards, router, prepare, press } = await mountScanner(t, { playServices: false });
  const rejected = { error: { message: 'The private copy could not be saved.' } };
  app.prepareDocuments.mock.mockImplementationOnce(async () => ({
    accepted: [], rejected: [rejected],
  }));
  app.prepareDocuments.mock.mockImplementation(async () => ({
    accepted: [{ id: 'staged-scan' }], rejected: [], batchId: 'accepted-batch',
  }));
  await press('scan.manualCamera');
  await act(async () => renderer.root.findByType('CameraView').props.onCameraReady());
  await press('scan.takePicture');
  await press('scan.uploadOne');

  assert.equal(router.replace.mock.callCount(), 0);
  assert.deepEqual(discards, []);
  assert.deepEqual(app.prepareDocuments.mock.calls[0].arguments.slice(1), [
    'camera', { recordFullyRejectedBatch: false },
  ]);
  assert.ok(renderer.root.findAllByType('Text').some((node) => node.props.children === rejected.error.message));
  await press('scan.retryUpload');

  assert.equal(prepare.mock.calls[1].arguments[0].pdfUri, 'file:///scan.pdf');
  assert.equal(discards.length, 1);
  assert.deepEqual(router.replace.mock.calls.map((call) => call.arguments[0]), [
    { pathname: '/intake', params: { batchId: 'accepted-batch' } },
  ]);
});

test('retake and removal release page files and thumbnails cannot change during a save', async (t) => {
  const { renderer, app, deleted, prepare, press } = await mountScanner(t, { playServices: false });
  const result = Promise.withResolvers();
  app.prepareDocuments.mock.mockImplementation(() => result.promise);
  const takePicture = async () => {
    await act(async () => renderer.root.findByType('CameraView').props.onCameraReady());
    await press('scan.takePicture');
  };

  await press('scan.manualCamera');
  await takePicture();
  await press('scan.addPage');
  await takePicture();
  await press('scan.movePageEarlier');
  await press('scan.retakePage');
  await takePicture();
  await press('scan.addPage');
  await takePicture();
  await press('scan.removePage');
  assert.deepEqual(deleted, ['file:///camera-2.jpg', 'file:///camera-4.jpg']);

  const flashList = () => renderer.root.findByType('FlashList');
  const thumbnails = () => flashList().findAllByType('Pressable');
  const originalExtraData = flashList().props.extraData;
  const selectFirst = thumbnails()[0].props.onPress;
  await act(async () => {
    void findButton(renderer, 'scan.uploadMany').props.onPress();
    selectFirst();
  });
  assert.notEqual(flashList().props.extraData, originalExtraData);
  assert.ok(thumbnails().every((thumbnail) => thumbnail.props.accessibilityState.disabled));
  assert.equal(thumbnails()[1].props.accessibilityState.selected, true);
  assert.deepEqual(
    prepare.mock.calls[0].arguments[0].pages.map(({ uri }) => uri),
    ['file:///camera-3.jpg', 'file:///camera-1.jpg'],
  );
  await act(async () => result.resolve({ accepted: [], rejected: [] }));
});

test('the crop editor hides its native modal behind the privacy curtain and biometric lock', async (t) => {
  const onApply = t.mock.fn();
  const editor = (appActive, locked) => createElement(
    AppPrivacyProvider,
    { value: { appActive, locked } },
    createElement(ScanPageEditor, {
      source: { uri: 'file:///camera.jpg', width: 1080, height: 1920 },
      saving: false,
      error: null,
      onApply,
      onClose() {},
    }),
  );
  let renderer;
  await act(async () => { renderer = create(editor(true, false)); });
  t.after(async () => act(async () => renderer.unmount()));
  const stage = renderer.root.findAllByType('View').find((node) => node.props.onLayout);
  await act(async () => stage.props.onLayout({ nativeEvent: { layout: { width: 300, height: 500 } } }));
  const corner = renderer.root.findAllByType('View')
    .find((node) => node.props.accessibilityLabel === 'scan.cornerTopLeft');
  assert.equal(corner.props.accessibilityValue.text, '0% from the left, 0% from the top');
  await act(async () => corner.props.onAccessibilityAction({ nativeEvent: { actionName: 'right' } }));
  assert.equal(corner.props.accessibilityValue.text, '2% from the left, 0% from the top');

  await act(async () => renderer.update(editor(false, false)));
  assert.equal(renderer.root.findAllByType('Modal').length, 0);
  await act(async () => renderer.update(editor(true, true)));
  assert.equal(renderer.root.findAllByType('Modal').length, 0);
  await act(async () => renderer.update(editor(true, false)));
  assert.equal(renderer.root.findAllByType('Modal').length, 1);
  await act(async () => findButton(renderer, 'scan.applyCrop').props.onPress());
  assert.deepEqual(onApply.mock.calls[0].arguments[0], [0.02, 0, 1, 0, 1, 1, 0, 1]);
});

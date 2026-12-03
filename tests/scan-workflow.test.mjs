import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import test from 'node:test';
import { createElement } from 'react';
import { act, create } from 'react-test-renderer';
import ts from 'typescript';

const screenUrl = new URL('../src/app/scan.tsx', import.meta.url);
const reactUrl = import.meta.resolve('react');
const host = (...names) => names.map((name) => `export const ${name} = '${name}';`).join('\n');
const stubs = {
  '@react-navigation/native': `
    export { useEffect as useFocusEffect } from '${reactUrl}';
    export function useNavigation() { return { setOptions() {} }; }
  `,
  '@shopify/flash-list': host('FlashList'),
  'expo-camera': `
    import { createElement, forwardRef, useImperativeHandle } from '${reactUrl}';
    export function useCameraPermissions() { return [{ granted: true }]; }
    export const CameraView = forwardRef((props, ref) => {
      useImperativeHandle(ref, () => ({
        takePictureAsync: async () => ({ uri: 'file:///camera.jpg', width: 1080, height: 1920 }),
      }));
      return createElement('CameraView', props);
    });
  `,
  'expo-document-picker': '',
  'expo-image': host('Image'),
  'lucide-react-native': host(
    'ArrowLeft', 'ArrowRight', 'Camera', 'Check', 'ChevronLeft', 'ChevronDown',
    'CircleAlert', 'Crop', 'FileUp', 'Images', 'Layers3', 'Plus', 'RotateCcw',
    'RotateCw', 'ScanLine', 'Server', 'Sparkles', 'Trash2', 'WandSparkles', 'X', 'Zap', 'ZapOff',
  ),
  'react-native': `
    ${host('ActivityIndicator', 'Modal', 'ScrollView', 'Text', 'View')}
    export const Platform = { OS: 'android' };
    export const Linking = {};
    export const StyleSheet = { absoluteFill: {} };
    export const BackHandler = { addEventListener: () => ({ remove() {} }) };
  `,
  'react-native-safe-area-context': host('SafeAreaView'),
  '@/components/motion': `
    export const MotionPressable = 'Pressable';
    export function animateLayout() {}
    export async function hapticFeedback() {}
  `,
  '@/components/scan-page-editor': host('ScanPageEditor'),
  '@/constants/theme': `
    export const fonts = {}, palette = {}, radii = {}, shadows = {};
    export const createThemedStyleSheet = (styles) => styles;
  `,
  '@/context/app-context': `
    export function useApp() { return globalThis.scanProbe.app; }
  `,
  '@/i18n': `
    const t = (key) => key;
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
    export async function discardTemporaryFiles() {}
    export async function editManualScanPage() {}
    export class SmartScannerUnavailableError extends Error {}
  `,
  '@/lib/router': `
    export function useRouter() { return globalThis.scanProbe.router; }
  `,
};

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (context.parentURL === screenUrl.href && Object.hasOwn(stubs, specifier)) {
      return {
        shortCircuit: true,
        url: `data:text/javascript;base64,${Buffer.from(stubs[specifier]).toString('base64')}`,
      };
    }
    return nextResolve(specifier, context);
  },
  load(url, context, nextLoad) {
    if (url !== screenUrl.href) return nextLoad(url, context);
    const { outputText } = ts.transpileModule(readFileSync(screenUrl, 'utf8'), {
      compilerOptions: {
        module: ts.ModuleKind.ESNext,
        target: ts.ScriptTarget.ES2022,
        jsx: ts.JsxEmit.ReactJSX,
      },
      fileName: screenUrl.pathname,
    });
    return { format: 'module', shortCircuit: true, source: outputText };
  },
});

const { default: ScanScreen } = await import(screenUrl.href);
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

async function mountScanner(t, { playServices = true } = {}) {
  const probe = {
    playServices,
    discards: [],
    launch: t.mock.fn(async () => null),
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
      prepareDocuments: t.mock.fn(),
    },
  };
  globalThis.scanProbe = probe;
  let renderer;
  await act(async () => { renderer = create(createElement(ScanScreen)); });
  t.after(async () => {
    await act(async () => renderer.unmount());
    delete globalThis.scanProbe;
  });
  return {
    ...probe,
    renderer,
    press: async (label) => act(async () => findButton(renderer, label).props.onPress()),
  };
}

function findButton(renderer, label) {
  return renderer.root.findAllByType('Pressable').find((button) => (
    button.props.accessibilityLabel === label
    || button.findAllByType('Text').some((text) => text.props.children === label)
  ));
}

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
    accepted: [], rejected: [rejected], batchId: 'rejected-batch',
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
  assert.ok(renderer.root.findAllByType('Text').some((node) => node.props.children === rejected.error.message));
  await press('scan.retryUpload');

  assert.equal(prepare.mock.calls[1].arguments[0].pdfUri, 'file:///scan.pdf');
  assert.equal(discards.length, 1);
  assert.deepEqual(router.replace.mock.calls.map((call) => call.arguments[0]), [
    { pathname: '/intake', params: { batchId: 'accepted-batch' } },
  ]);
});

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import test from 'node:test';
import { createElement } from 'react';
import { act, create } from 'react-test-renderer';
import ts from 'typescript';

const picker = new URL('../src/components/document-pdf-merge-selection.tsx', import.meta.url);
const mocks = {
  'expo-crypto': 'export const CryptoDigestAlgorithm={}, digestStringAsync=null;',
  'expo-file-system': 'export const File=null, Paths=null;',
  'expo-image': "export const Image='image';",
  'lucide-react-native': "export const Check='check', FileStack='stack', Search='search', X='clear';",
  'react-native': `
    export const ActivityIndicator='spinner', Text='text', TextInput='input', View='view';
    import { cloneElement } from 'react';
    export const FlatList = ({data, renderItem, keyExtractor}) => data.map(item => cloneElement(renderItem({item}), { key: keyExtractor(item) }));
  `,
  '@/components/motion': "export const MotionPressable='press';",
  '@/constants/theme': 'export const createThemedStyleSheet=s=>s, fonts={}, palette={}, radii={};',
  '@/i18n': 'export const useI18n=()=>({t:key=>key,formatNumber:String,formatDate:String});',
  '@/i18n/runtime': 'export const translateRuntime=String;',
  '@/lib/paperless': `
    export const usesNativeMutualTls=()=>false, getPaperlessDocumentUrl=()=>'/thumb',
      paperlessCredentialFileHeaders=()=>({}), downloadPaperlessFileWithCredentials=null;
  `,
  '@/lib/download-policy': 'export const MAX_THUMBNAIL_DOWNLOAD_BYTES=100;',
};
const hooks = registerHooks({
  resolve(name, context, next) {
    if (name === 'react' && context.parentURL?.startsWith('data:')) return next(name, { ...context, parentURL: import.meta.url });
    if (name === '@/lib/paperless-advanced') return next('../lib/paperless-advanced.ts', context);
    if (!(name in mocks)) return next(name, context);
    return { shortCircuit: true, url: 'data:text/javascript,' + encodeURIComponent(mocks[name]) };
  },
  load(url, context, next) {
    if (url !== picker.href) return next(url, context);
    const { outputText } = ts.transpileModule(readFileSync(picker, 'utf8'), {
      compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
      fileName: picker.pathname,
    });
    return { shortCircuit: true, format: 'module', source: outputText };
  },
});
const { DocumentPdfMergeSelection } = await import(picker.href);
hooks.deregister();

test('merge selection survives search, allows retry on failure and blocks duplicates after acceptance', async t => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  const documents = ['Cover', 'École', 'Reçu'].map((title, index) => ({
    title, remoteId: index + 1, canEdit: true, status: 'archived', source: 'remote', mimeType: 'application/pdf',
  }));
  const requests = [];
  let tree;
  t.after(async () => {
    await act(async () => tree?.unmount());
    delete globalThis.IS_REACT_ACT_ENVIRONMENT;
  });
  await act(async () => {
    tree = create(createElement(DocumentPdfMergeSelection, {
      credentials: { profileId: 'test' }, currentDocument: documents[0], documents, enabled: true,
      onMerge: async ids => { requests.push(ids); return requests.length > 1; },
    }));
  });
  const search = query => act(async () => tree.root.findByType('input').props.onChangeText(query));
  const cards = () => tree.root.findAllByProps({ accessibilityRole: 'checkbox' });
  const submit = () => tree.root.findByProps({ accessibilityRole: 'button' }).props;
  await search('recu');
  await act(async () => cards()[1].props.onPress());
  await search('ecole');
  await act(async () => cards()[2].props.onPress());
  await search('absent');
  assert.equal(cards().length, 3);
  await act(async () => submit().onPress());
  assert.equal(submit().disabled, false);
  await act(async () => submit().onPress());
  await search('');
  assert.equal(submit().disabled, true);
  await act(async () => submit().onPress());
  assert.deepEqual(requests, [[1, 3, 2], [1, 3, 2]]);
  await act(async () => cards()[1].props.onPress());
  assert.equal(submit().disabled, false);
});

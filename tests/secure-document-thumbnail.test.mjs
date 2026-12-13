import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import test from 'node:test';
import { createElement } from 'react';
import { act, create } from 'react-test-renderer';
import ts from 'typescript';

const component = new URL('../src/components/secure-document-thumbnail.tsx', import.meta.url);
const mocks = {
  '@/context/document-thumbnail-context': 'export const useDocumentThumbnailAccess=()=>globalThis.thumbnailAccess;',
  'expo-crypto': 'export const CryptoDigestAlgorithm={}, digestStringAsync=null;',
  'expo-file-system': 'export const File=null, Paths=null;',
  'expo-image': "export const Image='image';",
  'react-native': "export const StyleSheet={}, View='view';",
  '@/constants/theme': 'export const createThemedStyleSheet=s=>s, fonts={}, palette={}, radii={};',
  '@/i18n/runtime': 'export const translateRuntime=String;',
  '@/lib/paperless': `
    export const usesNativeMutualTls=()=>false, getPaperlessDocumentUrl=c=>c.serverUrl+'/thumb',
      paperlessCredentialFileHeaders=()=>({}), downloadPaperlessFileWithCredentials=null;
  `,
  '@/lib/download-policy': 'export const MAX_THUMBNAIL_DOWNLOAD_BYTES=100;',
};
const hooks = registerHooks({
  resolve(name, context, next) {
    if (name === 'react' && context.parentURL?.startsWith('data:')) return next(name, { ...context, parentURL: import.meta.url });
    if (name === '@/lib/document-thumbnail-policy') return next('../lib/document-thumbnail-policy.ts', context);
    if (!(name in mocks)) return next(name, context);
    return { shortCircuit: true, url: 'data:text/javascript,' + encodeURIComponent(mocks[name]) };
  },
  load(url, context, next) {
    if (url !== component.href) return next(url, context);
    const { outputText } = ts.transpileModule(readFileSync(component, 'utf8'), {
      compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
      fileName: component.pathname,
    });
    return { shortCircuit: true, format: 'module', source: outputText };
  },
});
const { SecureDocumentThumbnail } = await import(component.href);
hooks.deregister();

test('a recycled thumbnail ignores stale callbacks and removes the image when private', async t => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  let tree;
  t.after(async () => {
    await act(async () => tree?.unmount());
    delete globalThis.IS_REACT_ACT_ENVIRONMENT;
    delete globalThis.thumbnailAccess;
  });
  async function render(serverUrl, enabled = true, contentPrivate = false) {
    globalThis.thumbnailAccess = { enabled, contentPrivate };
    const element = createElement(SecureDocumentThumbnail, {
      credentials: { profileId: 'same-profile', serverUrl },
      documentId: 1, title: 'Preview', fallback: createElement('illustration'),
    });
    await act(async () => {
      if (tree) tree.update(element);
      else tree = create(element);
    });
  }
  const images = () => tree.root.findAllByType('image');
  const illustrations = () => tree.root.findAllByType('illustration');
  await render('https://one.example');
  const first = images()[0].props;
  await act(async () => first.onLoad());
  assert.equal(illustrations().length, 0);
  await render('https://two.example');
  assert.notEqual(images()[0].props.source.cacheKey, first.source.cacheKey);
  await act(async () => first.onLoad());
  assert.equal(illustrations().length, 1);
  await act(async () => images()[0].props.onError());
  assert.equal(images().length, 0);
  assert.equal(illustrations().length, 1);
  await render('https://one.example', false);
  assert.equal(images().length, 0);
  await render('https://one.example', true, true);
  assert.equal(images().length, 0);
  await render('https://one.example');
  assert.equal(images().length, 1);
});

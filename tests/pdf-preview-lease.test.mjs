import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import test from 'node:test';
import { pdfPageThumbnailDirectoryUri } from '../src/lib/pdf-page-thumbnails.ts';

test('reopening a PDF while its previous preview is alive isolates both leases and thumbnail directories', async () => {
  const modules = {
    'expo-crypto': `
      export { randomUUID } from 'node:crypto';
      export const CryptoDigestAlgorithm = { SHA256: 'sha256' };
      export const digestStringAsync = async () => 'abcdef';
    `,
    'expo-file-system': `
      export const Paths = { cache: 'file:///cache' };
      export class Directory {
        constructor(root, name) { this.uri = root + '/' + name; }
        create() {}
      }
      export class File {
        constructor(root, name) { this.uri = root.uri + '/' + name; this.exists = false; }
        move(destination) { destination.exists = true; this.exists = false; }
        delete() { this.exists = false; }
      }
    `,
    './paperless': `
      export const assertPaperlessResourceUrl = (_, uri) => uri;
      export const usesNativeMutualTls = () => false;
      export const paperlessCredentialFileHeaders = () => ({});
      export const downloadPaperlessFileWithCredentials = () => {};
    `,
    './bounded-file-download.ts': `
      export const assertSafePdfFile = file => file;
      export const downloadFileWithinLimit = async ({ destination }) => destination;
    `,
    './profile-file-path-policy.ts': `
      export const profileDirectoryName = id => id;
      export const ensureOwnedProfileRoot = (root, id) => root + '/' + id;
    `,
    './native-profile-root-storage.ts': `
      export const assertNativeProfileRootAllocationAllowed = () => {};
      export const nativeProfileRootStorage = {};
    `,
  };
  const hooks = registerHooks({
    resolve(name, context, next) {
      if (!(name in modules)) return next(name, context);
      return { shortCircuit: true, url: 'data:text/javascript,' + encodeURIComponent(modules[name]) };
    },
  });
  try {
    const { prepareSecurePdfPreview } = await import('../src/lib/secure-pdf-preview-cache.ts');
    const request = {
      credentials: { profileId: 'profile-a', serverUrl: 'https://example.org', token: 'private-token' },
      documentId: 7,
      uri: 'https://example.org/api/documents/7/preview/',
    };
    const [first, second] = await Promise.all([prepareSecurePdfPreview(request), prepareSecurePdfPreview(request)]);
    assert.notEqual(first.uri, second.uri);
    assert.notEqual(pdfPageThumbnailDirectoryUri(first.uri), pdfPageThumbnailDirectoryUri(second.uri));
    assert.doesNotMatch(second.uri, /private-token|example\.org/);
    first.dispose();
    second.dispose();
  } finally {
    hooks.deregister();
  }
});

import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import test, { mock } from 'node:test';

import ts from 'typescript';

const stub = (source) => `data:text/javascript;base64,${Buffer.from(source).toString('base64')}`;
const srcRoot = new URL('../src/', import.meta.url);
const stubs = {
  'react-native': stub("export const Platform = { OS: 'android', select: (options) => options.android ?? options.default };"),
  'expo-file-system': stub('export class File {} export class Directory {} export const Paths = {};'),
  'expo/fetch': stub('export const fetch = (...args) => globalThis.fetch(...args);'),
  expo: stub(`
    export class NativeModule {}
    export function requireOptionalNativeModule(name) {
      return name === 'FolioMtls' ? globalThis.__folioMtlsNative ?? null : null;
    }
  `),
};

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (stubs[specifier]) return { shortCircuit: true, url: stubs[specifier] };
    if (specifier.startsWith('@/')) {
      const base = new URL(specifier.slice(2), srcRoot);
      for (const suffix of ['.ts', '.tsx', '/index.ts']) {
        const candidate = new URL(`${base.href}${suffix}`);
        if (existsSync(candidate)) return { shortCircuit: true, url: candidate.href };
      }
    }
    try {
      return nextResolve(specifier, context);
    } catch (error) {
      if (
        context.parentURL?.endsWith('.ts')
        && (specifier.startsWith('./') || specifier.startsWith('../'))
        && !specifier.endsWith('.ts')
      ) {
        return nextResolve(`${specifier}.ts`, context);
      }
      throw error;
    }
  },
  load(url, context, nextLoad) {
    if (!url.startsWith(srcRoot.href) || !/\.tsx?$/.test(url)) return nextLoad(url, context);
    // The app sources rely on the bundler to elide type-only named imports,
    // which Node's type stripping cannot do; transpile them the same way.
    const { outputText } = ts.transpileModule(readFileSync(new URL(url), 'utf8'), {
      compilerOptions: {
        module: ts.ModuleKind.ESNext,
        target: ts.ScriptTarget.ES2022,
        jsx: ts.JsxEmit.ReactJSX,
      },
      fileName: new URL(url).pathname,
    });
    return { format: 'module', shortCircuit: true, source: outputText };
  },
});

// The native mutual-TLS module is resolved once at import time, so the stub
// delegates each request to whatever the current test installs.
let nativeRequest = async () => {
  throw new Error('No native request handler installed.');
};
const canceledNativeRequests = new Set();
globalThis.__folioMtlsNative = {
  async getCapabilitiesAsync() {
    return { available: true };
  },
  async describeClientIdentityAsync(identityId) {
    return {
      identityId,
      subject: 'CN=Folio test',
      issuer: 'CN=Folio test CA',
      expiresAt: '2999-01-01T00:00:00.000Z',
      hasPrivateKey: true,
      source: 'os-credential-store',
    };
  },
  async cancelRequestAsync(requestId) {
    canceledNativeRequests.add(requestId);
  },
  addListener() {
    return { remove() {} };
  },
  requestAsync(input) {
    return nativeRequest(input);
  },
};

const { requestPaperlessResponse } = await import('../src/lib/paperless.ts');
const { canServeCachedLibraryResults } = await import('../src/lib/library-search-policy.ts');

const tokenCredentials = { serverUrl: 'https://paperless.example', token: 'token', profileId: 'profile-1' };
const mtlsCredentials = { ...tokenCredentials, clientIdentityRef: 'identity-1' };
const originalFetch = globalThis.fetch;

function respondWith(status, body = {}) {
  globalThis.fetch = async () => new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

/** A fetch that only settles when its signal aborts, like a stalled server. */
function stallFetch() {
  globalThis.fetch = (_url, init) => new Promise((_resolve, reject) => {
    init.signal.addEventListener('abort', () => {
      reject(Object.assign(new Error('The operation was aborted.'), { name: 'AbortError' }));
    }, { once: true });
  });
}

/** A native request that only settles once Folio cancels it, as the module does. */
function stallNativeRequest() {
  nativeRequest = (input) => new Promise((_resolve, reject) => {
    const poll = setInterval(() => {
      if (!canceledNativeRequests.has(input.requestId)) return;
      clearInterval(poll);
      reject(Object.assign(new Error('canceled'), { code: 'ERR_FOLIO_MTLS_CANCELED' }));
    }, 1);
  });
}

async function settle() {
  for (let index = 0; index < 20; index += 1) await new Promise((resolve) => setImmediate(resolve));
}

async function rejection(promise) {
  try {
    await promise;
  } catch (error) {
    return error;
  }
  assert.fail('Expected the Paperless request to reject.');
}

test.afterEach(() => {
  globalThis.fetch = originalFetch;
  mock.timers.reset();
});

test('deterministic HTTP refusals reject the search instead of serving the cache', async () => {
  for (const status of [400, 401, 403, 404, 406, 410, 413]) {
    respondWith(status, { detail: 'Refused.' });
    const error = await rejection(requestPaperlessResponse(tokenCredentials, '/api/documents/'));
    assert.equal(error.status, status);
    assert.equal(canServeCachedLibraryResults(error), false, `HTTP ${status} must not reach the cache`);
  }
});

test('request timeout, rate limiting, and server failures keep the cached fallback', async () => {
  for (const status of [408, 429, 500, 502, 503, 504]) {
    respondWith(status);
    const error = await rejection(requestPaperlessResponse(tokenCredentials, '/api/documents/'));
    assert.equal(error.status, status);
    assert.equal(canServeCachedLibraryResults(error), true, `HTTP ${status} must keep the cache`);
  }
});

test('an unreachable server is a network failure that keeps the cached fallback', async () => {
  globalThis.fetch = async () => {
    throw new TypeError('Network request failed');
  };
  const error = await rejection(requestPaperlessResponse(tokenCredentials, '/api/documents/'));
  assert.equal(error.code, 'network');
  assert.equal(error.status, undefined);
  assert.equal(canServeCachedLibraryResults(error), true);
});

test('a stalled server times out as a timeout failure that keeps the cached fallback', async () => {
  mock.timers.enable({ apis: ['setTimeout'] });
  stallFetch();
  const pending = rejection(requestPaperlessResponse(tokenCredentials, '/api/documents/'));
  mock.timers.tick(20_000);
  const error = await pending;
  assert.equal(error.code, 'timeout');
  assert.equal(error.message, 'The Paperless server took too long to respond. Try again.');
  assert.equal(canServeCachedLibraryResults(error), true);
});

test('a caller cancellation stays an AbortError and is not treated as a timeout', async () => {
  stallFetch();
  const controller = new AbortController();
  const pending = rejection(
    requestPaperlessResponse(tokenCredentials, '/api/documents/', { signal: controller.signal }),
  );
  controller.abort();
  const error = await pending;
  assert.equal(error.name, 'AbortError');
  assert.equal(error.code, undefined);
  assert.equal(canServeCachedLibraryResults(error), false);
});

test('a stalled mutual-TLS request times out instead of reporting a cancellation', async () => {
  mock.timers.enable({ apis: ['setTimeout'] });
  stallNativeRequest();
  const pending = rejection(requestPaperlessResponse(mtlsCredentials, '/api/documents/'));
  await settle();
  mock.timers.tick(20_000);
  const error = await pending;
  assert.equal(error.code, 'timeout');
  assert.equal(error.message, 'The Paperless server took too long to respond. Try again.');
  assert.equal(canServeCachedLibraryResults(error), true);
});

test('a canceled mutual-TLS request stays an AbortError', async () => {
  stallNativeRequest();
  const controller = new AbortController();
  const pending = rejection(
    requestPaperlessResponse(mtlsCredentials, '/api/documents/', { signal: controller.signal }),
  );
  await settle();
  controller.abort();
  const error = await pending;
  assert.equal(error.name, 'AbortError');
  assert.equal(canServeCachedLibraryResults(error), false);
});

test('client identity and TLS refusals keep their specific message and never reach the cache', async () => {
  for (const [nativeCode, message] of [
    ['ERR_FOLIO_MTLS_IDENTITY_EXPIRED', 'The saved client certificate has expired. Select a replacement in connection settings.'],
    ['ERR_FOLIO_MTLS_IDENTITY_NOT_FOUND', 'The saved client identity is no longer available. Select or import a replacement in connection settings.'],
    ['ERR_FOLIO_MTLS_TLS', 'The certificate-aware request failed. Check the client identity and server TLS configuration.'],
  ]) {
    nativeRequest = async () => {
      throw Object.assign(new Error('native failure'), { code: nativeCode });
    };
    const error = await rejection(requestPaperlessResponse(mtlsCredentials, '/api/documents/'));
    assert.equal(error.message, message);
    assert.equal(canServeCachedLibraryResults(error), false, `${nativeCode} must not reach the cache`);
  }
});

test('a mutual-TLS HTTP refusal is classified by its status like any other reply', async () => {
  nativeRequest = async (input) => ({
    status: 401,
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ detail: 'Invalid token.' }),
    responseUrl: input.url,
  });
  const error = await rejection(requestPaperlessResponse(mtlsCredentials, '/api/documents/'));
  assert.equal(error.status, 401);
  assert.equal(canServeCachedLibraryResults(error), false);
});

test('native mutual-TLS DNS, connect, and offline failures are network failures that keep the cache', async () => {
  nativeRequest = async () => {
    throw Object.assign(new Error('unreachable'), { code: 'ERR_FOLIO_MTLS_NETWORK' });
  };
  const error = await rejection(requestPaperlessResponse(mtlsCredentials, '/api/documents/'));
  assert.equal(error.code, 'network');
  assert.equal(error.status, undefined);
  assert.equal(canServeCachedLibraryResults(error), true);
});

test('a native mutual-TLS socket timeout is a timeout failure that keeps the cache', async () => {
  nativeRequest = async () => {
    throw Object.assign(new Error('timed out'), { code: 'ERR_FOLIO_MTLS_TIMEOUT' });
  };
  const error = await rejection(requestPaperlessResponse(mtlsCredentials, '/api/documents/'));
  assert.equal(error.code, 'timeout');
  assert.equal(error.message, 'The Paperless server took too long to respond. Try again.');
  assert.equal(canServeCachedLibraryResults(error), true);
});

test('generic and invalid native mutual-TLS failures stay non-transient', async () => {
  for (const reply of [
    async () => { throw Object.assign(new Error('failed'), { code: 'ERR_FOLIO_MTLS_REQUEST' }); },
    async () => { throw new Error('no code'); },
    async () => ({ status: 'nope' }),
  ]) {
    nativeRequest = reply;
    const error = await rejection(requestPaperlessResponse(mtlsCredentials, '/api/documents/'));
    assert.equal(error.code, undefined);
    assert.equal(canServeCachedLibraryResults(error), false);
  }
});

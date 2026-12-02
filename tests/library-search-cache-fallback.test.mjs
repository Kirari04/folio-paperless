import assert from 'node:assert/strict';
import test from 'node:test';

import {
  canServeCachedLibraryResults,
  librarySearchFailureKey,
  librarySearchRefusal,
  presentLibraryResults,
} from '../src/lib/library-search-policy.ts';

// Transport-produced errors are covered end to end in
// library-search-transport.test.mjs; these pin the decision itself.

test('only transient failures may be answered from the cache', () => {
  assert.equal(canServeCachedLibraryResults({ status: 401 }), false);
  assert.equal(canServeCachedLibraryResults({ status: 408 }), true);
  assert.equal(canServeCachedLibraryResults({ status: 429 }), true);
  assert.equal(canServeCachedLibraryResults({ status: 503 }), true);
  assert.equal(canServeCachedLibraryResults({ code: 'network' }), true);
  assert.equal(canServeCachedLibraryResults({ code: 'timeout' }), true);
});

test('the HTTP status decides even when a transport code is also present', () => {
  assert.equal(canServeCachedLibraryResults({ status: 403, code: 'network' }), false);
});

test('message text alone never grants the cached fallback', () => {
  for (const message of ['Network request failed', 'The request timed out.', 'AbortError', 'connection reset']) {
    assert.equal(canServeCachedLibraryResults(new Error(message)), false, message);
  }
  assert.equal(canServeCachedLibraryResults(Object.assign(new Error('x'), { name: 'AbortError' })), false);
  assert.equal(canServeCachedLibraryResults(null), false);
  assert.equal(canServeCachedLibraryResults(undefined), false);
});

const base = { remoteRequired: true, remote: null, failed: false, hasOpaqueRules: false };

test('an unfiltered library renders local documents without a banner', () => {
  assert.deepEqual(
    presentLibraryResults({ ...base, remoteRequired: false, failed: true }),
    { rendered: 'local', banner: null },
  );
});

test('a live server answer renders without a banner', () => {
  assert.deepEqual(
    presentLibraryResults({ ...base, remote: { source: 'server' } }),
    { rendered: 'remote', banner: null },
  );
});

test('a refusal never keeps earlier server rows, even if the caller still passes them', () => {
  assert.deepEqual(
    presentLibraryResults({ ...base, remote: { source: 'server' }, failed: true }),
    { rendered: 'local', banner: 'local-matches' },
  );
  assert.deepEqual(
    presentLibraryResults({ ...base, hasOpaqueRules: true, remote: { source: 'cache' }, failed: true }),
    { rendered: 'none', banner: 'unavailable' },
  );
});

test('a cache fallback is labeled as local matches even though the request resolved', () => {
  assert.deepEqual(
    presentLibraryResults({ ...base, remote: { source: 'cache' } }),
    { rendered: 'remote', banner: 'local-matches' },
  );
});

test('a saved-view snapshot is labeled as the last server evaluation', () => {
  assert.deepEqual(
    presentLibraryResults({ ...base, hasOpaqueRules: true, remote: { source: 'cache' } }),
    { rendered: 'remote', banner: 'cached-view' },
  );
});

test('a rejected search without an earlier answer falls back to labeled local matches', () => {
  assert.deepEqual(
    presentLibraryResults({ ...base, failed: true }),
    { rendered: 'local', banner: 'local-matches' },
  );
});

test('opaque saved-view rules never render local matches that ignore them', () => {
  assert.deepEqual(
    presentLibraryResults({ ...base, hasOpaqueRules: true, failed: true }),
    { rendered: 'none', banner: 'unavailable' },
  );
});

test('a pending request keeps the local list and shows no banner yet', () => {
  assert.deepEqual(presentLibraryResults(base), { rendered: 'local', banner: null });
});

test('a pending opaque saved view shows a loading state instead of local guesses', () => {
  assert.deepEqual(
    presentLibraryResults({ ...base, hasOpaqueRules: true }),
    { rendered: 'loading', banner: null },
  );
});

test('only 401, 403, and 406 get dedicated refusal guidance', () => {
  assert.equal(librarySearchRefusal({ status: 401 }), 'authentication');
  assert.equal(librarySearchRefusal({ status: 403 }), 'permission');
  assert.equal(librarySearchRefusal({ status: 406 }), 'version');
  for (const error of [{ status: 404 }, { status: 500 }, { code: 'network' }, new Error('401'), null]) {
    assert.equal(librarySearchRefusal(error), null);
  }
});

test('the same refusal yields the same failure key across attempts', () => {
  assert.equal(
    librarySearchFailureKey(Object.assign(new Error('Invalid token.'), { status: 401 })),
    librarySearchFailureKey(Object.assign(new Error('Token expired.'), { status: 401 })),
  );
  assert.notEqual(librarySearchFailureKey({ status: 401 }), librarySearchFailureKey({ status: 403 }));
  assert.equal(librarySearchFailureKey({ code: 'network' }), 'code:network');
});

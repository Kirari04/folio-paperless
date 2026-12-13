import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

import { credentialsForPublication, sameCredentialContext } from '../src/lib/credential-context.ts';

const base = {
  serverUrl: 'https://paperless.example.org',
  token: 'secret-token',
  profileId: 'profile-1',
  clientIdentityRef: 'keychain-ref',
  authorizationScheme: 'Token',
  customHeaders: { 'X-Custom': 'a' },
};

test('sameCredentialContext compares the authority and secrets, not object identity', () => {
  assert.equal(sameCredentialContext(base, { ...base }), true);
  assert.equal(sameCredentialContext(base, { ...base, serverUrl: 'https://paperless.example.org/' }), true);
  assert.equal(sameCredentialContext(base, { ...base, customHeaders: { 'x-custom': 'a' } }), true);
  assert.equal(sameCredentialContext({ ...base, authorizationScheme: undefined }, { ...base, authorizationScheme: 'Token' }), true);

  assert.equal(sameCredentialContext(base, { ...base, token: 'other' }), false);
  assert.equal(sameCredentialContext(base, { ...base, profileId: 'profile-2' }), false);
  assert.equal(sameCredentialContext(base, { ...base, serverUrl: 'https://other.example.org' }), false);
  assert.equal(sameCredentialContext(base, { ...base, clientIdentityRef: undefined }), false);
  assert.equal(sameCredentialContext(base, { ...base, authorizationScheme: 'Bearer' }), false);
  assert.equal(sameCredentialContext(base, { ...base, customHeaders: { 'X-Custom': 'b' } }), false);

  assert.equal(sameCredentialContext(null, null), true);
  assert.equal(sameCredentialContext(base, null), false);
  assert.equal(sameCredentialContext(base, { ...base, serverUrl: 'not a url' }), false);
});

test('the advanced workspace keeps its session across an equal credentials object', async () => {
  const hook = await readFile(new URL('../src/lib/use-paperless-advanced.ts', import.meta.url), 'utf8');
  const workspace = await readFile(new URL('../src/components/document-paperless3-workspace.tsx', import.meta.url), 'utf8');
  // The client, cache and capabilities are bound to the credential context.
  assert.match(hook, /sameCredentialContext\(binding\.credentials, credentials\)/);
  // Re-checking capabilities for the same client never drops back to 'loading'.
  assert.match(hook, /current\.phase === 'ready' && current\.api\.client === client\s*\?\s*current/);
  // The workspace shows its loader before the first load only, and keeps the
  // PDF access snapshot while refreshing.
  assert.match(workspace, /\(loading && !loadedOnce\)/);
  assert.doesNotMatch(workspace, /setLoading\(true\);\s*setPdfAccess\(null\);/);
});

test('publishing only reuses credentials within the same session', () => {
  const restored = { ...base, serverUrl: base.serverUrl + '/', customHeaders: { 'x-custom': 'a' } };
  assert.equal(credentialsForPublication(base, restored), base);
  for (const change of [
    { profileId: 'other' },
    { serverUrl: 'https://other.example.org' },
    { token: 'renewed' },
    { clientIdentityRef: 'new-ref' },
    { authorizationScheme: 'Bearer' },
    { customHeaders: { 'X-Custom': 'changed' } },
  ]) {
    const next = { ...base, ...change };
    assert.equal(credentialsForPublication(base, next), next);
  }
  const signedOut = credentialsForPublication(base, null);
  assert.equal(signedOut, null);
  assert.equal(credentialsForPublication(signedOut, restored), restored);
});

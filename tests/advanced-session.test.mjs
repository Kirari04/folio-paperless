import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { createElement } from 'react';
import { act, create } from 'react-test-renderer';

const modules = {
  '@/context/app-context': 'export const useApp = () => globalThis.sessionApp;',
  '@/i18n/runtime': 'export const translateRuntime = key => key;',
  '@/lib/paperless': `
    export const normalizeServerUrl = url => url;
    export const paperlessRequestHeaders = () => ({});
    export const requestPaperlessRawResponse = () => {};
    export const usesNativeMutualTls = () => false;
  `,
  '@/lib/paperless-client': 'export class PaperlessClient { constructor(options) { Object.assign(this, options); } }',
  '@/lib/paperless-advanced': 'export class PaperlessAdvancedApi { constructor(client) { this.client = client; } }',
  '@/lib/paperless-capabilities': `
    export class PaperlessCapabilityCache { get() {} set() {} invalidate() {} }
    export const discoverPaperlessCapabilities = () => globalThis.discoverSession();
  `,
};
const hooks = registerHooks({
  resolve(name, context, next) {
    if (name === '@/lib/credential-context') return next('./credential-context.ts', context);
    if (!(name in modules)) return next(name, context);
    return { shortCircuit: true, url: 'data:text/javascript,' + encodeURIComponent(modules[name]) };
  },
});
const { usePaperlessAdvanced } = await import('../src/lib/use-paperless-advanced.ts');
hooks.deregister();

test('preserves a session, hides replaced credentials immediately and recovers after sync', async (t) => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  const credentials = { profileId: 'same', serverUrl: 'https://example.org', token: 'one' };
  globalThis.sessionApp = { credentials, online: true, lastSynced: '' };
  let calls = 0;
  let fail = false;
  globalThis.discoverSession = async () => {
    calls++;
    if (fail) throw new Error('unavailable');
    return {};
  };
  let current;
  const renders = [];
  function Probe() {
    current = usePaperlessAdvanced();
    renders.push(current);
    return null;
  }
  let root;
  t.after(async () => {
    await act(async () => root?.unmount());
    delete globalThis.sessionApp;
    delete globalThis.discoverSession;
    delete globalThis.IS_REACT_ACT_ENVIRONMENT;
  });
  async function render(changes) {
    Object.assign(globalThis.sessionApp, changes);
    renders.length = 0;
    await act(async () => {
      if (root) root.update(createElement(Probe));
      else root = create(createElement(Probe));
    });
    await act(async () => { await delay(10); });
  }
  await render({});
  assert.equal(current.phase, 'ready');
  const original = current.api;
  await render({ credentials: { ...credentials } });
  assert.equal(current.api, original);
  assert.equal(calls, 1);
  fail = true;
  await render({ credentials: { ...credentials, token: 'two' } });
  assert.ok(renders.every(state => state.api !== original));
  assert.equal(current.phase, 'error');
  assert.equal(calls, 2);
  fail = false;
  await render({ lastSynced: '2026-12-12T12:00:00Z' });
  assert.equal(current.phase, 'ready');
  assert.notEqual(current.api, original);
  assert.equal(calls, 3);
  await render({ lastSynced: '2026-12-12T12:01:00Z' });
  assert.equal(calls, 3);
  await render({ credentials: null });
  assert.ok(renders.every(state => state.api === null));
});

test('a late discovery cannot replace the active profile or restore a signed-out session', async (t) => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  const credentials = { profileId: 'first', serverUrl: 'https://example.org', token: 'one' };
  globalThis.sessionApp = { credentials, online: true, lastSynced: '' };
  const pending = [];
  globalThis.discoverSession = () => new Promise(resolve => pending.push(resolve));
  let current;
  function Probe() {
    current = usePaperlessAdvanced();
    return null;
  }
  let root;
  t.after(async () => {
    await act(async () => root?.unmount());
    delete globalThis.sessionApp;
    delete globalThis.discoverSession;
    delete globalThis.IS_REACT_ACT_ENVIRONMENT;
  });
  await act(async () => { root = create(createElement(Probe)); });
  globalThis.sessionApp.credentials = { ...credentials, profileId: 'second' };
  await act(async () => root.update(createElement(Probe)));
  assert.equal(pending.length, 2);
  await act(async () => pending[1]({ profileId: 'second' }));
  const active = current.api;
  assert.equal(active.client.profileId, 'second');
  await act(async () => pending[0]({ profileId: 'first' }));
  assert.equal(current.api, active);

  await act(async () => current.reload());
  await act(async () => { await delay(10); });
  assert.equal(current.api, active);
  globalThis.sessionApp.credentials = null;
  await act(async () => root.update(createElement(Probe)));
  await act(async () => pending[2]({ profileId: 'second' }));
  assert.equal(current.phase, 'disconnected');
  assert.equal(current.api, null);
});

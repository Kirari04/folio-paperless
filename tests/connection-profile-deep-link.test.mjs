import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

import {
  parseExternalUrl,
  resolveExternalNavigation,
  serializeExternalRoute,
} from '../src/lib/external-routing.ts';
import { ExternalRoutingRuntime } from '../src/lib/external-routing-runtime.ts';
import { consumeCachedLinkingUrl } from '../src/lib/consumable-linking.ts';
import {
  connectionLinkQueryValues,
  connectionLinkRejectionReason,
  isConnectionLinkSecretParameter,
  isPrivateConnectionHost,
  parseConnectionLinkParameters,
} from '../src/lib/auth/connection-link.ts';
import {
  ConnectionLinkRequestInbox,
  connectionLinkRequests,
} from '../src/lib/auth/connection-link-requests.ts';
import {
  INITIAL_CONNECTION_LINK_INTAKE,
  canApplyConnectionLinkDirectly,
  isProfileAuthKindAvailable,
  reduceConnectionLinkIntake,
  profileSheetPresentation,
} from '../src/lib/auth/connection-link-intake.ts';
import { en, de, fr } from '../src/i18n/catalogs.ts';

const settingsSource = fs.readFileSync(
  new URL('../src/app/settings.tsx', import.meta.url),
  'utf8',
);
const profileManagerSource = fs.readFileSync(
  new URL('../src/components/profile-manager-sheet.tsx', import.meta.url),
  'utf8',
);
const gatewaySource = fs.readFileSync(
  new URL('../src/components/external-routing-gateway.tsx', import.meta.url),
  'utf8',
);
const appSource = fs.readFileSync(new URL('../src/App.tsx', import.meta.url), 'utf8');

/** A first run: no profile exists yet, so a connect link must still resolve. */
const UNCONFIGURED = {
  bootstrap: 'ready',
  profileSelection: 'ready',
  biometric: 'unlocked',
  authenticated: false,
  activeProfileId: null,
  knownProfileIds: [],
};

function prefillFor(url) {
  const result = parseExternalUrl(url);
  assert.equal(result.accepted, true, `${url} → ${result.code ?? 'accepted'}`);
  assert.equal(result.route.kind, 'connect');
  return result.route.prefill;
}

function rejectionFor(url) {
  const result = parseExternalUrl(url);
  assert.equal(result.accepted, false, url);
  return result.code;
}

test('a connect link prefills public connection settings and defaults to token auth', () => {
  assert.deepEqual(
    prefillFor('folio-paperless://connect?server=https%3A%2F%2Fpaperless.example.com%2F'),
    { serverUrl: 'https://paperless.example.com', authKind: 'token' },
  );
  assert.deepEqual(
    prefillFor(
      'folio-paperless://connect?server=https%3A%2F%2Fpaperless.example.com%2Fpaperless%2F' +
        '&auth=password&name=Household%20Paperless',
    ),
    {
      serverUrl: 'https://paperless.example.com/paperless',
      authKind: 'paperless-credentials',
      displayName: 'Household Paperless',
    },
  );
});

test('an OIDC connect link carries the issuer, the client registration, and scopes', () => {
  assert.deepEqual(
    prefillFor(
      'folio-paperless://connect?server=https%3A%2F%2Fpaperless.example.com&auth=oidc' +
        '&issuer=https%3A%2F%2Fidentity.example.com%2Frealms%2Ffolio%2F' +
        '&client_id=folio-mobile&scopes=openid%20profile%20email&name=Team',
    ),
    {
      serverUrl: 'https://paperless.example.com',
      authKind: 'oidc',
      displayName: 'Team',
      issuer: 'https://identity.example.com/realms/folio',
      clientId: 'folio-mobile',
      scopes: ['openid', 'profile', 'email'],
    },
  );
});

test('a connect link never carries a secret', () => {
  const secretLinks = [
    'folio-paperless://connect?server=https%3A%2F%2Fpaperless.example.com&token=abcdef',
    'folio-paperless://connect?server=https%3A%2F%2Fpaperless.example.com&password=hunter2',
    'folio-paperless://connect?server=https%3A%2F%2Fpaperless.example.com&Api_Key=abcdef',
    'folio-paperless://connect?server=https%3A%2F%2Fpaperless.example.com&auth=oidc' +
      '&issuer=https%3A%2F%2Fidentity.example.com&client_id=folio&client_secret=shhh',
    'folio-paperless://connect?server=https%3A%2F%2Fpaperless.example.com&otp=123456',
    'folio-paperless://connect?server=https%3A%2F%2Fpaperless.example.com&authorization=Bearer%20x',
  ];
  for (const link of secretLinks) {
    assert.equal(rejectionFor(link), 'connect-secret-in-link', link);
  }
  // The refusal also holds when the parser is called with the values directly.
  assert.deepEqual(
    parseConnectionLinkParameters({ server: 'https://paperless.example.com', secret: 'x' }),
    { accepted: false, code: 'connect-secret-in-link' },
  );
});

test('a connect link requires a usable server address', () => {
  assert.equal(rejectionFor('folio-paperless://connect'), 'connect-server-required');
  assert.equal(rejectionFor('folio-paperless://connect?server='), 'connect-server-required');
  assert.equal(
    rejectionFor('folio-paperless://connect?server=not%20a%20url'),
    'connect-invalid-server',
  );
  assert.equal(
    rejectionFor('folio-paperless://connect?server=ftp%3A%2F%2Fpaperless.example.com'),
    'connect-invalid-server',
  );
  assert.equal(
    rejectionFor('folio-paperless://connect?server=https%3A%2F%2Fuser%3Apass%40paperless.example.com'),
    'connect-secret-in-link',
  );
  assert.equal(
    rejectionFor('folio-paperless://connect?server=http%3A%2F%2Fpaperless.example.com'),
    'connect-insecure-server',
  );
});

test('plain HTTP survives only for loopback and private-network servers', () => {
  assert.equal(
    prefillFor('folio-paperless://connect?server=http%3A%2F%2F192.168.1.10%3A8000').serverUrl,
    'http://192.168.1.10:8000',
  );
  assert.equal(
    prefillFor('folio-paperless://connect?server=http%3A%2F%2Flocalhost%3A8000').serverUrl,
    'http://localhost:8000',
  );
  assert.equal(
    prefillFor('folio-paperless://connect?server=http%3A%2F%2Fpaperless.home.lan').serverUrl,
    'http://paperless.home.lan',
  );
  for (const host of ['localhost', '127.0.0.1', '10.0.0.4', '172.16.0.9', 'nas.local']) {
    assert.equal(isPrivateConnectionHost(host), true, host);
  }
  for (const host of ['paperless.example.com', '8.8.8.8', '172.32.0.1', 'local']) {
    assert.equal(isPrivateConnectionHost(host), false, host);
  }
});

test('an OIDC connect link is refused without a verifiable issuer and client', () => {
  const base = 'folio-paperless://connect?server=https%3A%2F%2Fpaperless.example.com&auth=oidc';
  assert.equal(rejectionFor(base), 'connect-issuer-required');
  assert.equal(
    rejectionFor(`${base}&issuer=http%3A%2F%2Fidentity.example.com&client_id=folio`),
    'connect-invalid-issuer',
  );
  assert.equal(
    rejectionFor(`${base}&issuer=https%3A%2F%2Fidentity.example.com%3Ffoo%3Dbar&client_id=folio`),
    'connect-invalid-issuer',
  );
  assert.equal(
    rejectionFor(`${base}&issuer=https%3A%2F%2Fidentity.example.com`),
    'connect-client-required',
  );
  assert.equal(
    rejectionFor(`${base}&issuer=https%3A%2F%2Fidentity.example.com&client_id=folio%20mobile`),
    'connect-invalid-client',
  );
  assert.equal(
    rejectionFor(
      `${base}&issuer=https%3A%2F%2Fidentity.example.com&client_id=folio&scopes=open%22id`,
    ),
    'connect-invalid-scopes',
  );
});

test('connect parameters are strictly allowlisted and single-valued', () => {
  assert.equal(
    rejectionFor('folio-paperless://connect?server=https%3A%2F%2Fpaperless.example.com&profile=a'),
    'connect-unexpected-parameter',
  );
  assert.equal(
    rejectionFor(
      'folio-paperless://connect?server=https%3A%2F%2Fa.example.com&server=https%3A%2F%2Fb.example.com',
    ),
    'connect-duplicate-parameter',
  );
  // A repeated parameter is refused even when both copies are identical.
  assert.equal(
    rejectionFor('folio-paperless://connect?server=https%3A%2F%2Fa.example.com&auth=token&auth=token'),
    'connect-duplicate-parameter',
  );
  assert.equal(
    rejectionFor('folio-paperless://connect?server=https%3A%2F%2Fpaperless.example.com&auth=saml'),
    'connect-unsupported-auth',
  );
  // OIDC configuration is meaningless for the other sign-in methods.
  assert.equal(
    rejectionFor(
      'folio-paperless://connect?server=https%3A%2F%2Fpaperless.example.com&client_id=folio',
    ),
    'connect-unsupported-auth',
  );
  assert.equal(
    rejectionFor(
      `folio-paperless://connect?server=https%3A%2F%2Fpaperless.example.com&name=${'n'.repeat(65)}`,
    ),
    'connect-invalid-name',
  );
  assert.equal(rejectionFor('folio-paperless://connect/extra'), 'connect-malformed-link');
  assert.equal(rejectionFor('folio-paperless://connect#server'), 'connect-malformed-link');
  assert.equal(
    rejectionFor('folio-paperless://connect:8080?server=https%3A%2F%2Fpaperless.example.com'),
    'connect-malformed-link',
  );
  // Every refusal of a recognizable connect link carries a connect-* code, so
  // the gateway explains it instead of silently routing Home.
  assert.equal(rejectionFor('folio-paperless://CONNECT?server=https%3A%2F%2Fp.example.com&x=1'),
    'connect-unexpected-parameter');
});

test('an accepted connect route fingerprints to a canonical link', () => {
  const link =
    'folio-paperless://connect?server=https%3A%2F%2Fpaperless.example.com&auth=oidc' +
    '&issuer=https%3A%2F%2Fidentity.example.com&client_id=folio-mobile&name=Team' +
    '&scopes=openid+profile';
  const route = parseExternalUrl(link).route;
  const canonical = serializeExternalRoute(route);
  assert.equal(
    canonical,
    'folio-paperless://connect?server=https%3A%2F%2Fpaperless.example.com&auth=oidc' +
      '&issuer=https%3A%2F%2Fidentity.example.com&client_id=folio-mobile&name=Team' +
      '&scopes=openid+profile',
  );
  assert.deepEqual(parseExternalUrl(canonical).route.prefill, route.prefill);
  assert.deepEqual(connectionLinkQueryValues(route.prefill), {
    server: 'https://paperless.example.com',
    auth: 'oidc',
    issuer: 'https://identity.example.com',
    client_id: 'folio-mobile',
    name: 'Team',
    scopes: 'openid profile',
  });
});

test('a connect route reaches Settings without a configured profile', async () => {
  const route = parseExternalUrl('folio-paperless://connect?server=https%3A%2F%2Fp.example.com').route;
  // The prefill travels as a structured value next to the target; it is never
  // re-serialized into a URL for Settings to re-parse.
  assert.deepEqual(await resolveExternalNavigation(route, UNCONFIGURED), {
    kind: 'navigate',
    target: { pathname: '/settings' },
    connect: { serverUrl: 'https://p.example.com', authKind: 'token' },
  });
  assert.deepEqual(
    await resolveExternalNavigation(route, { ...UNCONFIGURED, bootstrap: 'pending' }),
    { kind: 'defer', reason: 'bootstrap' },
  );
  assert.deepEqual(
    await resolveExternalNavigation(route, { ...UNCONFIGURED, biometric: 'locked' }),
    { kind: 'defer', reason: 'biometric-lock' },
  );
});

test('a cold-start connect link is consumed once and drains to Settings', async () => {
  let cachedUrl =
    'folio-paperless://connect?server=https%3A%2F%2Fpaperless.example.com&auth=oidc' +
    '&issuer=https%3A%2F%2Fidentity.example.com&client_id=folio-mobile';
  const cache = {
    getLinkingURL: () => cachedUrl,
    clearInitialURL: () => {
      cachedUrl = null;
    },
  };
  const runtime = new ExternalRoutingRuntime();
  assert.equal(
    consumeCachedLinkingUrl(cache, (url) => {
      // Expo's process-wide cache is cleared before the URL gains authority.
      assert.equal(cachedUrl, null);
      assert.equal(runtime.acceptUrl(url, 'deep-link').accepted, true);
    }),
    true,
  );
  const decisions = await runtime.drain(UNCONFIGURED);
  assert.equal(decisions.length, 1);
  assert.equal(decisions[0].kind, 'navigate');
  assert.equal(decisions[0].target.pathname, '/settings');
  assert.equal(decisions[0].connect.issuer, 'https://identity.example.com');
  assert.equal(runtime.pending().length, 0);
  assert.equal(consumeCachedLinkingUrl(cache, () => assert.fail('replayed cold link')), false);
});

test('the runtime reports why a connection link was refused', () => {
  const runtime = new ExternalRoutingRuntime();
  assert.deepEqual(
    runtime.acceptUrl('folio-paperless://connect?server=https%3A%2F%2Fp.example.com&token=x'),
    { accepted: false, reason: 'invalid-url', code: 'connect-secret-in-link' },
  );
  assert.deepEqual(
    runtime.acceptUrl('folio-paperless://connect?server=http%3A%2F%2Fp.example.com'),
    { accepted: false, reason: 'invalid-url', code: 'connect-insecure-server' },
  );
  assert.equal(runtime.pending().length, 0);
});

test('the existing external routes are unchanged by the connect route', () => {
  const unchanged = [
    ['folio-paperless://home', 'home'],
    ['folio-paperless://settings', 'settings'],
    ['folio-paperless://scan', 'scanner'],
    ['folio-paperless://inbox?profile=profile-a', 'inbox'],
    ['folio-paperless://library', 'library'],
    ['folio-paperless://search?q=invoices', 'search'],
    ['folio-paperless://document/doc-42?profile=profile-a', 'document'],
  ];
  for (const [url, kind] of unchanged) {
    const result = parseExternalUrl(url);
    assert.equal(result.accepted, true, url);
    assert.equal(result.route.kind, kind, url);
  }
  assert.equal(parseExternalUrl('folio-paperless://connection').accepted, false);
  assert.equal(parseExternalUrl('https://folio.example/connect').accepted, false);
  assert.deepEqual(
    serializeExternalRoute({ kind: 'search', source: 'deep-link', scope: { kind: 'active-profile' }, query: 'invoices' }),
    'folio-paperless://search?q=invoices',
  );
});



const SERVER = 'server=https%3A%2F%2Fpaperless.example.com';
const OIDC = `${SERVER}&auth=oidc&issuer=https%3A%2F%2Fidentity.example.com&client_id=folio`;

test('connect values with controls, bidi overrides, or invisible characters are refused', () => {
  const unsafe = [
    '%00', '%09', '%0A', '%7F', '%C2%85', // C0, tab, line feed, DEL, C1 (NEL)
    '%E2%80%AE', '%E2%80%8F', '%E2%81%A6', '%D8%9C', // RLO, RLM, LRI, ALM
    '%E2%80%8B', '%EF%BB%BF', '%E2%80%A8', '%C2%AD', // ZWSP, BOM, LINE SEPARATOR, soft hyphen
  ];
  for (const char of unsafe) {
    assert.equal(
      rejectionFor(`folio-paperless://connect?${SERVER}&name=Team${char}Paperless`),
      'connect-malformed-link',
      `name with ${char}`,
    );
    assert.equal(
      rejectionFor(`folio-paperless://connect?${OIDC}${char}`),
      'connect-malformed-link',
      `client_id with ${char}`,
    );
  }
  // A broken percent escape decodes to U+FFFD and is refused as damaged.
  assert.equal(
    rejectionFor(`folio-paperless://connect?${SERVER}&name=Team%E0%A4%A`),
    'connect-malformed-link',
  );
  // The guarantee also holds for direct callers of the value parser.
  assert.deepEqual(
    parseConnectionLinkParameters({
      server: 'https://paperless.example.com',
      name: 'Bank‮gnp.exe',
    }),
    { accepted: false, code: 'connect-malformed-link' },
  );
  // Ordinary non-ASCII display names stay allowed.
  assert.equal(
    prefillFor(`folio-paperless://connect?${SERVER}&name=B%C3%BCro%20%E6%BC%A2`).displayName,
    'Büro 漢',
  );
});

test('credential-like aliases, user information, and secret-bearing components are refused', () => {
  for (const alias of [
    'access-token', 'accessToken', 'X-Api-Key', 'session_id', 'client-secret',
    'PASSWORD', 'pwd', 'id.token', 'Authorization', 'cookie', 'private_key', 'jwt',
  ]) {
    assert.equal(isConnectionLinkSecretParameter(alias), true, alias);
    assert.equal(
      rejectionFor(`folio-paperless://connect?${SERVER}&${encodeURIComponent(alias)}=x`),
      'connect-secret-in-link',
      alias,
    );
  }
  for (const allowed of ['server', 'auth', 'issuer', 'client_id', 'name', 'scopes']) {
    assert.equal(isConnectionLinkSecretParameter(allowed), false, allowed);
  }
  const secretLinks = [
    `folio-paperless://admin:hunter2@connect?${SERVER}`,
    `folio-paperless://admin@connect?${SERVER}`,
    `folio-paperless://connect?${SERVER}#access_token=abc`,
    'folio-paperless://connect?server=https%3A%2F%2Fadmin%3Ahunter2%40paperless.example.com',
    'folio-paperless://connect?server=https%3A%2F%2Fpaperless.example.com%2F%3Ftoken%3Dabc',
    'folio-paperless://connect?server=https%3A%2F%2Fpaperless.example.com%2F%23api_key%3Dabc',
    `folio-paperless://connect?${SERVER}&auth=oidc&issuer=https%3A%2F%2Fu%3Ap%40identity.example.com&client_id=folio`,
    `folio-paperless://connect?${SERVER}&auth=oidc&issuer=https%3A%2F%2Fidentity.example.com%3Fclient_secret%3Dx&client_id=folio`,
  ];
  for (const link of secretLinks) {
    assert.equal(rejectionFor(link), 'connect-secret-in-link', link);
  }
  // A query or fragment that carries no credential is still not a server URL.
  assert.equal(
    rejectionFor('folio-paperless://connect?server=https%3A%2F%2Fpaperless.example.com%2F%3Fa%3D1'),
    'connect-invalid-server',
  );
});

test('OIDC scopes split on ASCII spaces only and keep a literal plus sign', () => {
  // A form-encoded `+` and %20 are both spaces.
  assert.deepEqual(
    prefillFor(`folio-paperless://connect?${OIDC}&scopes=openid+profile%20email`).scopes,
    ['openid', 'profile', 'email'],
  );
  // %2B is a literal plus and stays part of its scope token.
  assert.deepEqual(
    prefillFor(`folio-paperless://connect?${OIDC}&scopes=openid%20paperless%2Bread`).scopes,
    ['openid', 'paperless+read'],
  );
  // Repeated spaces collapse, duplicates are dropped.
  assert.deepEqual(
    prefillFor(`folio-paperless://connect?${OIDC}&scopes=openid%20%20openid%20email`).scopes,
    ['openid', 'email'],
  );
  // Tabs and line breaks are controls; a non-ASCII space is not a separator.
  assert.equal(rejectionFor(`folio-paperless://connect?${OIDC}&scopes=openid%09email`), 'connect-malformed-link');
  assert.equal(rejectionFor(`folio-paperless://connect?${OIDC}&scopes=openid%0Aemail`), 'connect-malformed-link');
  assert.equal(rejectionFor(`folio-paperless://connect?${OIDC}&scopes=openid%C2%A0email`), 'connect-invalid-scopes');
  assert.equal(rejectionFor(`folio-paperless://connect?${OIDC}&scopes=`), 'connect-invalid-scopes');
  assert.equal(rejectionFor(`folio-paperless://connect?${OIDC}&scopes=%20%20`), 'connect-invalid-scopes');
  assert.equal(
    rejectionFor(`folio-paperless://connect?${OIDC}&scopes=${Array.from({ length: 13 }, (_, i) => `s${i}`).join('%20')}`),
    'connect-invalid-scopes',
  );
  // A literal plus survives the canonical fingerprint round trip.
  const route = parseExternalUrl(`folio-paperless://connect?${OIDC}&scopes=openid%20paperless%2Bread`).route;
  assert.deepEqual(parseExternalUrl(serializeExternalRoute(route)).route.prefill, route.prefill);
});

test('an empty or unknown auth value is refused instead of defaulting to token', () => {
  assert.equal(rejectionFor(`folio-paperless://connect?${SERVER}&auth=`), 'connect-unsupported-auth');
  assert.equal(rejectionFor(`folio-paperless://connect?${SERVER}&auth=%20`), 'connect-unsupported-auth');
  assert.equal(rejectionFor(`folio-paperless://connect?${SERVER}&auth=mutual-tls`), 'connect-unsupported-auth');
  assert.equal(prefillFor(`folio-paperless://connect?${SERVER}&auth=TOKEN`).authKind, 'token');
  assert.equal(prefillFor(`folio-paperless://connect?${SERVER}`).authKind, 'token');
});

test('a too-long or unparseable connect link is explained, other junk still falls back', () => {
  const tooLong = `folio-paperless://connect?${SERVER}&name=${'a'.repeat(2_100)}`;
  assert.equal(rejectionFor(tooLong), 'connect-malformed-link');
  assert.equal(
    rejectionFor(`folio-paperless://connect?server=https%3A%2F%2F${'a'.repeat(520)}.example.com`),
    'connect-invalid-server',
  );
  assert.equal(rejectionFor(`folio-paperless://library?q=${'a'.repeat(2_100)}`), 'url-too-long');
  assert.equal(rejectionFor('folio-paperless://connection'), 'route-not-allowed');
});

test('every refusal maps to a localized explanation that never repeats the link', () => {
  const codes = [
    'connect-malformed-link', 'connect-unexpected-parameter', 'connect-duplicate-parameter',
    'connect-secret-in-link', 'connect-server-required', 'connect-invalid-server',
    'connect-insecure-server', 'connect-unsupported-auth', 'connect-issuer-required',
    'connect-invalid-issuer', 'connect-client-required', 'connect-invalid-client',
    'connect-invalid-name', 'connect-invalid-scopes',
  ];
  const keyByReason = Object.fromEntries(
    [...gatewaySource.matchAll(/^\s+'?([a-z-]+)'?: '(routing\.connect\w+)',$/gm)]
      .map((match) => [match[1], match[2]]),
  );
  for (const code of codes) {
    const reason = connectionLinkRejectionReason(code);
    const key = keyByReason[reason];
    assert.ok(key, `${code} → ${reason} has a message`);
    for (const catalog of [en, de, fr]) {
      assert.ok(catalog[key]?.length > 20, `${key} is translated`);
      assert.doesNotMatch(catalog[key], /folio-paperless:|\{\{/, `${key} repeats no link`);
    }
  }
  assert.match(gatewaySource, /connectionLinkRejectionReason\(accepted\.code\)/);
  assert.doesNotMatch(gatewaySource, /Alert\.alert\([^)]*\binput\b/);
});

test('a long but valid link reaches Settings without a lossy URL round trip', async () => {
  // Raw `:` and `/` in values and multi-byte names expand when re-encoded. The
  // old canonical-URL hand-off could exceed the 2,048-character cap and drop
  // the link silently; the structured hand-off carries it unchanged.
  const path = 'a/'.repeat(240);
  const name = '漢'.repeat(64);
  const scopes = Array.from({ length: 12 }, (_, i) => `scope${i}-${'x'.repeat(7)}`).join(' ');
  const link = `folio-paperless://connect?server=https://paperless.example.com/${path}` +
    `&auth=oidc&issuer=https://identity.example.com/${path}&client_id=${'c'.repeat(128)}` +
    `&name=${name}&scopes=${encodeURIComponent(scopes)}`;
  assert.ok(link.length < 2_048, String(link.length));
  const route = parseExternalUrl(link).route;
  assert.ok(serializeExternalRoute(route).length > 2_048, 'canonical form is longer than the cap');
  const decision = await resolveExternalNavigation(route, UNCONFIGURED);
  assert.equal(decision.kind, 'navigate');
  const inbox = new ConnectionLinkRequestInbox();
  const id = inbox.stage(decision.connect);
  assert.deepEqual(inbox.take(id).prefill, route.prefill);
  assert.equal(route.prefill.displayName, name);
});

test('staged connection-link requests are one-shot, unique, and bounded', () => {
  const inbox = new ConnectionLinkRequestInbox(2);
  const prefill = { serverUrl: 'https://p.example.com', authKind: 'token' };
  const first = inbox.stage(prefill);
  const again = inbox.stage(prefill);
  assert.notEqual(first, again, 'opening the same link twice is two requests');
  assert.deepEqual(inbox.peek(first), { id: first, prefill });
  assert.deepEqual(inbox.peek(first), { id: first, prefill }, 'peek does not consume');
  assert.deepEqual(inbox.take(first), { id: first, prefill });
  assert.equal(inbox.take(first), null, 'take consumes');
  assert.equal(inbox.peek(first), null);
  assert.equal(inbox.take('connect-999'), null, 'a forged id opens nothing');
  assert.equal(inbox.take(undefined), null);
  assert.equal(inbox.take({ id: again }), null);
  const third = inbox.stage(prefill);
  const fourth = inbox.stage(prefill);
  assert.equal(inbox.size(), 2);
  assert.equal(inbox.peek(again), null, 'the oldest unclaimed request is evicted');
  assert.ok(inbox.peek(third) && inbox.peek(fourth));
  assert.throws(() => new ConnectionLinkRequestInbox(0));
  assert.equal(typeof connectionLinkRequests.stage, 'function');
});

function request(id, server = 'https://p.example.com') {
  return { id, prefill: { serverUrl: server, authKind: 'token' } };
}

function run(events, state = INITIAL_CONNECTION_LINK_INTAKE) {
  const applied = [];
  for (const event of events) {
    const transition = reduceConnectionLinkIntake(state, event);
    state = transition.state;
    if (transition.apply) applied.push(transition.apply.id);
  }
  return { state, applied };
}

const IDLE_LIST = { screen: 'list', busy: false };
const OPEN_FORM = { screen: 'form', busy: false };
const BUSY_FORM = { screen: 'form', busy: true };

test('a link fills the form directly only from an idle profile list', () => {
  assert.equal(canApplyConnectionLinkDirectly(IDLE_LIST), true);
  assert.equal(canApplyConnectionLinkDirectly(OPEN_FORM), false);
  assert.equal(canApplyConnectionLinkDirectly({ screen: 'list', busy: true }), false);
  const { state, applied } = run([{ type: 'arrived', request: request('a'), activity: IDLE_LIST }]);
  assert.deepEqual(applied, ['a']);
  assert.equal(state.pending, null);
});

test('a warm link never overwrites an open manual draft, edit, or in-flight action', () => {
  for (const activity of [OPEN_FORM, BUSY_FORM, { screen: 'list', busy: true }]) {
    const { state, applied } = run([{ type: 'arrived', request: request('a'), activity }]);
    assert.deepEqual(applied, [], JSON.stringify(activity));
    assert.equal(state.pending?.id, 'a', 'the link waits for an explicit choice');
  }
});

test('replacing an open form needs an explicit choice and waits for in-flight work', () => {
  const pending = run([{ type: 'arrived', request: request('a'), activity: BUSY_FORM }]).state;
  // A test or save is still running: the prompt stays and nothing is applied.
  const blocked = run([{ type: 'replace', activity: BUSY_FORM }], pending);
  assert.deepEqual(blocked.applied, []);
  assert.equal(blocked.state.pending?.id, 'a');
  // Once idle, confirming applies the link exactly once.
  const replaced = run([
    { type: 'replace', activity: OPEN_FORM },
    { type: 'replace', activity: OPEN_FORM },
  ], pending);
  assert.deepEqual(replaced.applied, ['a']);
  assert.equal(replaced.state.pending, null);
  // Keeping the form discards the link and leaves the draft alone.
  const kept = run([{ type: 'keep' }, { type: 'replace', activity: OPEN_FORM }], pending);
  assert.deepEqual(kept.applied, []);
  assert.equal(kept.state.pending, null);
});

test('a second link is surfaced, not dropped, and the newest one wins', () => {
  const { state, applied } = run([
    { type: 'arrived', request: request('a', 'https://a.example.com'), activity: IDLE_LIST },
    // The first link opened the form; the second must not vanish silently.
    { type: 'arrived', request: request('b', 'https://b.example.com'), activity: OPEN_FORM },
    { type: 'arrived', request: request('c', 'https://c.example.com'), activity: OPEN_FORM },
  ]);
  assert.deepEqual(applied, ['a']);
  assert.equal(state.pending?.prefill.serverUrl, 'https://c.example.com');
});

test('a delivered request is never re-applied, but the same link reopens after dismissal', () => {
  const opened = run([
    { type: 'arrived', request: request('a'), activity: IDLE_LIST },
    // Re-renders re-deliver the same request object; nothing happens.
    { type: 'arrived', request: request('a'), activity: IDLE_LIST },
  ]);
  assert.deepEqual(opened.applied, ['a']);
  const pendingTwice = run([
    { type: 'arrived', request: request('b'), activity: OPEN_FORM },
    { type: 'arrived', request: request('b'), activity: OPEN_FORM },
  ], opened.state);
  assert.equal(pendingTwice.state.pending?.id, 'b');
  // Closing the sheet drops the pending prompt; opening the same link again
  // stages a fresh request id, which applies normally.
  const closed = run([{ type: 'closed' }], pendingTwice.state);
  assert.equal(closed.state.pending, null);
  const reopened = run([{ type: 'arrived', request: request('a2'), activity: IDLE_LIST }], closed.state);
  assert.deepEqual(reopened.applied, ['a2']);
});

test('inactive profile sheets expose no content and preserve external presenters', () => {
  const cases = [
    // [appActive, locked, externalFlowInFlight, presentation]
    [true, false, false, 'visible'],
    [true, false, true, 'visible'],
    [true, true, false, 'hidden'],
    [true, true, true, 'covered'], // keep the browser presenter through a biometric relock
    [false, false, false, 'hidden'],
    [false, true, false, 'hidden'],
    [false, false, true, 'covered'],
    [false, true, true, 'covered'],
  ];
  for (const [appActive, locked, externalFlowInFlight, presentation] of cases) {
    assert.equal(
      profileSheetPresentation({ appActive, locked, externalFlowInFlight }),
      presentation,
      JSON.stringify({ appActive, locked, externalFlowInFlight }),
    );
  }
});

test('a link cannot select a sign-in method the build does not offer', () => {
  const native = { web: false, oidcVerifierAvailable: true };
  const noVerifier = { web: false, oidcVerifierAvailable: false };
  const web = { web: true, oidcVerifierAvailable: true };
  for (const kind of ['token', 'paperless-credentials', 'oidc', 'mutual-tls', 'custom-headers']) {
    assert.equal(isProfileAuthKindAvailable(kind, native), true, kind);
    assert.equal(isProfileAuthKindAvailable(kind, web), kind === 'token', `web ${kind}`);
  }
  assert.equal(isProfileAuthKindAvailable('oidc', noVerifier), false);
  assert.equal(isProfileAuthKindAvailable('paperless-credentials', noVerifier), true);
});

test('the routing gateway stages a structured request and Settings latches it once', () => {
  assert.match(gatewaySource, /decision\.kind === 'navigate' && decision\.connect/);
  assert.match(gatewaySource, /params: \{ connect: connectionLinkRequests\.stage\(decision\.connect\) \}/);
  assert.doesNotMatch(settingsSource, /parseExternalUrl/);
  assert.match(settingsSource, /connectionLinkRequests\.peek\(connectRequestId\)/);
  assert.match(settingsSource, /connectionLinkRequests\.take\(connectRequestId\)/);
  assert.match(settingsSource, /connectRequestId !== seenConnectRequestId/);
  // The request stays latched until the sheet itself is dismissed.
  assert.match(settingsSource, /visible=\{profileManagerVisible \|\| connectRequest !== null\}/);
  assert.match(settingsSource, /setConnectRequest\(null\);/);
});

test('the profile sheet keeps Test and Save explicit and releases every prepared test', () => {
  // Save stays gated on a successful connection test, prefilled or not.
  assert.match(profileManagerSource, /if \(!testResult\) return;/);
  assert.match(profileManagerSource, /disabled=\{!testResult \|\| isBusy\}/);
  assert.doesNotMatch(profileManagerSource, /handleTest\(\)[^;]*applyPrefill|applyPrefill[^}]*handleTest/);
  // A prefill can never fill a secret field.
  assert.doesNotMatch(profileManagerSource, /setToken\(prefill/);
  assert.doesNotMatch(profileManagerSource, /setPassword\(prefill/);
  // Applying a link invalidates and discards any prepared test first.
  assert.match(profileManagerSource, /function applyPrefill\(prefill: ConnectionProfilePrefill\) \{\n\s+invalidateTest\(\);/);
  // Links go through the intake reducer instead of overwriting the form.
  assert.match(profileManagerSource, /reduceConnectionLinkIntake\(intake\.current, event\)/);
  assert.match(profileManagerSource, /type: 'arrived',\n\s+request,\n\s+activity: \{ screen, busy: busy !== null \}/);
  // Dismissal, an external hide, and unmount all release the prepared test.
  assert.match(profileManagerSource, /onDismiss=\{\(\) => \{\n\s+releaseSheetState\(\);\n\s+onDismiss\(\);/);
  assert.match(profileManagerSource, /if \(wasVisible\.current && !visible\) onVisibilityLost\(\);/);
  assert.match(profileManagerSource, /return \(\) => \{\n\s+controller\.current\?\.abort\(\);[\s\S]*discard\.current\(preparationId\)/);
  // The native modal is concealed for privacy without unmounting the draft.
  assert.match(profileManagerSource, /visible=\{visible && presentation !== 'hidden'\}/);
  assert.match(profileManagerSource, /covered=\{presentation === 'covered'\}/);
  assert.match(profileManagerSource, /externalFlowInFlight: busy === 'revoke'\s*\|\| \(busy === 'test' && \(authKind === 'oidc' \|\| authKind === 'mutual-tls'\)\)/);
  assert.match(appSource, /<AppPrivacyProvider value=\{privacyState\}>/);
  // The form shares the link's sign-in capability rule.
  assert.match(profileManagerSource, /const disabled = !isProfileAuthKindAvailable\(kind, authCapabilities\);/);
  // The person is asked to verify the target before entering credentials.
  assert.match(profileManagerSource, /<LinkTargetCard/);
  assert.match(profileManagerSource, /server=\{serverUrl\.trim\(\)\}/);
  assert.match(profileManagerSource, /issuer=\{authKind === 'oidc' \? oidcIssuer\.trim\(\) : ''\}/);
});

test('connection-link strings exist in every shipped catalog', () => {
  const keys = [
    'routing.connectLinkTitle',
    'routing.connectSecretRejected',
    'routing.connectLinkRejected',
    'routing.connectInsecureServer',
    'routing.connectInvalidServer',
    'routing.connectUnsupportedAuth',
    'routing.connectOidcRejected',
    'profiles.prefilledFromLink',
    'profiles.verifyTargetTitle',
    'profiles.verifyTargetBody',
    'profiles.verifyTargetBodyOidc',
    'profiles.verifyServer',
    'profiles.verifyIssuer',
    'profiles.linkAuthUnavailable',
    'profiles.pendingLinkTitle',
    'profiles.pendingLinkBodyForm',
    'profiles.pendingLinkBodyList',
    'profiles.pendingLinkBusy',
    'profiles.pendingLinkUse',
    'profiles.pendingLinkIgnore',
    'settings.connectLinkHint',
  ];
  for (const [locale, catalog] of Object.entries({ en, de, fr })) {
    for (const key of keys) {
      assert.equal(typeof catalog[key], 'string', `${locale} ${key}`);
      assert.ok(catalog[key].length > 0, `${locale} ${key}`);
      assert.match(profileManagerSource + settingsSource + gatewaySource, new RegExp(key.replace('.', '\\.')), `${key} is used`);
    }
  }
  // The Settings hint is readable prose, not a raw URL template.
  for (const catalog of [en, de, fr]) {
    assert.doesNotMatch(catalog['settings.connectLinkHint'], /folio-paperless:|\?…/);
  }
  assert.match(fr['profiles.pendingLinkBodyForm'], /formulaire \?/);
});

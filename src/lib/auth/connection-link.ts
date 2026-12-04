import { normalizeServerBaseUrl } from './profile-store.ts';
import { parseOidcIssuer } from './session.ts';

/**
 * `folio-paperless://connect` prefills the add-profile form from a link or QR
 * code an administrator distributes. The link carries public configuration
 * only: a server address, a sign-in method, and the OIDC client registration.
 * No secret is ever accepted, and nothing is stored until the person confirms
 * the form and the existing connection test succeeds.
 */
export const CONNECTION_LINK_HOSTNAME = 'connect' as const;

export const CONNECTION_LINK_QUERY_PARAMETERS = [
  'server',
  'auth',
  'issuer',
  'client_id',
  'name',
  'scopes',
] as const;

/**
 * Query names that would carry a credential. Names are compared after
 * lowercasing and dropping every character that is not a letter or a digit,
 * so `access-token`, `Access_Token`, and `accessToken` are the same alias.
 * They are rejected with a dedicated code so the person is told why instead of
 * seeing a generic "unsupported link" fallback.
 */
export const CONNECTION_LINK_SECRET_PARAMETERS = [
  'access_token',
  'api_key',
  'apikey',
  'api_token',
  'authorization',
  'bearer',
  'client_secret',
  'code',
  'cookie',
  'credential',
  'credentials',
  'id_token',
  'jwt',
  'key',
  'otp',
  'pass',
  'passcode',
  'password',
  'passwd',
  'pin',
  'private_key',
  'pwd',
  'refresh_token',
  'secret',
  'session',
  'token',
  'totp',
] as const;

/** Fragments that mark a normalized parameter name as credential-shaped. */
const SECRET_NAME_FRAGMENTS = [
  'token',
  'secret',
  'passw',
  'apikey',
  'credential',
  'bearer',
  'authorization',
  'cookie',
  'session',
  'privatekey',
] as const;

export const MAX_CONNECTION_LINK_NAME_LENGTH = 64;
export const MAX_CONNECTION_LINK_URL_LENGTH = 512;
export const MAX_CONNECTION_LINK_CLIENT_ID_LENGTH = 128;
export const MAX_CONNECTION_LINK_SCOPES_LENGTH = 200;
export const MAX_CONNECTION_LINK_SCOPES = 12;

export type ConnectionLinkAuthKeyword = 'token' | 'password' | 'oidc';

export type ConnectionLinkAuthKind = 'token' | 'paperless-credentials' | 'oidc';

export type ConnectionProfilePrefill = {
  serverUrl: string;
  authKind: ConnectionLinkAuthKind;
  displayName?: string;
  issuer?: string;
  clientId?: string;
  scopes?: readonly string[];
};

export type ConnectionLinkRejectionCode =
  | 'connect-malformed-link'
  | 'connect-unexpected-parameter'
  | 'connect-duplicate-parameter'
  | 'connect-secret-in-link'
  | 'connect-server-required'
  | 'connect-invalid-server'
  | 'connect-insecure-server'
  | 'connect-unsupported-auth'
  | 'connect-issuer-required'
  | 'connect-invalid-issuer'
  | 'connect-client-required'
  | 'connect-invalid-client'
  | 'connect-invalid-name'
  | 'connect-invalid-scopes';

export type ConnectionLinkParseResult =
  | { accepted: true; prefill: ConnectionProfilePrefill }
  | { accepted: false; code: ConnectionLinkRejectionCode };

/**
 * The person-facing explanation for a refused link. Several codes share one
 * explanation, because the fix is always the same: ask for a corrected link.
 * No explanation ever repeats the link, so nothing from it reaches the screen.
 */
export type ConnectionLinkRejectionReason =
  | 'secret'
  | 'insecure-server'
  | 'invalid-server'
  | 'unsupported-auth'
  | 'oidc'
  | 'malformed';

const AUTH_KEYWORDS: Record<ConnectionLinkAuthKeyword, ConnectionLinkAuthKind> = {
  token: 'token',
  password: 'paperless-credentials',
  oidc: 'oidc',
};

const AUTH_KEYWORD_BY_KIND: Record<ConnectionLinkAuthKind, ConnectionLinkAuthKeyword> = {
  token: 'token',
  'paperless-credentials': 'password',
  oidc: 'oidc',
};

/**
 * C0 and C1 controls, DEL, bidirectional overrides and isolates, zero-width
 * and other invisible formatting characters, line and paragraph separators,
 * the byte-order mark, and the replacement character a broken percent
 * escape decodes to. None of them belongs in a server address, a client ID, or
 * a display name, and the bidi and invisible ones can make a hostile name read
 * like a trusted one.
 */
const UNSAFE_TEXT_PATTERN =
  /[\u0000-\u001f\u007f-\u009f\u00ad\u061c\u115f\u1160\u180e\u200b-\u200f\u202a-\u202e\u2028\u2029\u2060-\u206f\u3164\ufeff\ufff9-\ufffd]/;
/** RFC 6749 scope-token: printable ASCII without space, quote, or backslash. */
const SCOPE_TOKEN_PATTERN = /^[\x21\x23-\x5b\x5d-\x7e]+$/;
const CLIENT_ID_PATTERN = /^[\x21-\x7e]+$/;

/**
 * Plain HTTP stays available for the loopback and private-network addresses a
 * self-hosted Paperless uses during setup. Every routable host must use HTTPS,
 * because a link is an untrusted channel and a downgraded address would send
 * the credential the person types next over clear text.
 */
const PRIVATE_HOST_PATTERN = new RegExp(
  '^(?:' +
    'localhost' +
    '|127(?:\\.\\d{1,3}){3}' +
    '|10(?:\\.\\d{1,3}){3}' +
    '|192\\.168\\.\\d{1,3}\\.\\d{1,3}' +
    '|172\\.(?:1[6-9]|2\\d|3[01])\\.\\d{1,3}\\.\\d{1,3}' +
    '|\\[?::1\\]?' +
    '|(?:[a-z0-9-]+\\.)+(?:local|internal|home|lan)' +
  ')$',
  'i',
);

export function isPrivateConnectionHost(hostname: string): boolean {
  return PRIVATE_HOST_PATTERN.test(hostname);
}

export function containsUnsafeConnectionLinkText(value: string): boolean {
  return UNSAFE_TEXT_PATTERN.test(value);
}

function normalizedParameterName(key: string): string {
  return key.toLowerCase().replace(/[^a-z0-9]/g, '');
}

const SECRET_PARAMETER_NAMES = new Set<string>(
  CONNECTION_LINK_SECRET_PARAMETERS.map(normalizedParameterName),
);

export function isConnectionLinkSecretParameter(key: string): boolean {
  const normalized = normalizedParameterName(key);
  if (!normalized) return false;
  return SECRET_PARAMETER_NAMES.has(normalized)
    || SECRET_NAME_FRAGMENTS.some((fragment) => normalized.includes(fragment));
}

export function findConnectionLinkSecretParameter(
  keys: Iterable<string>,
): string | null {
  for (const key of keys) {
    if (isConnectionLinkSecretParameter(key)) return key;
  }
  return null;
}

/**
 * True when a query or fragment, for example the one embedded in a `server`
 * value or trailing a link, carries a credential-shaped parameter.
 */
export function componentCarriesSecret(component: string): boolean {
  const body = component.replace(/^[?#]/, '');
  if (!body) return false;
  let params: URLSearchParams;
  try {
    params = new URLSearchParams(body);
  } catch {
    return false;
  }
  return findConnectionLinkSecretParameter(params.keys()) !== null;
}

/** Maps a refusal code to the explanation shown to the person. */
export function connectionLinkRejectionReason(
  code: ConnectionLinkRejectionCode,
): ConnectionLinkRejectionReason {
  switch (code) {
    case 'connect-secret-in-link':
      return 'secret';
    case 'connect-insecure-server':
      return 'insecure-server';
    case 'connect-server-required':
    case 'connect-invalid-server':
      return 'invalid-server';
    case 'connect-unsupported-auth':
      return 'unsupported-auth';
    case 'connect-issuer-required':
    case 'connect-invalid-issuer':
    case 'connect-client-required':
    case 'connect-invalid-client':
    case 'connect-invalid-scopes':
      return 'oidc';
    case 'connect-malformed-link':
    case 'connect-unexpected-parameter':
    case 'connect-duplicate-parameter':
    case 'connect-invalid-name':
      return 'malformed';
  }
}

export function isConnectionLinkRejectionCode(
  code: unknown,
): code is ConnectionLinkRejectionCode {
  return typeof code === 'string' && code.startsWith('connect-');
}

function parseScopes(raw: string): readonly string[] | ConnectionLinkRejectionCode {
  if (raw.length > MAX_CONNECTION_LINK_SCOPES_LENGTH) return 'connect-invalid-scopes';
  // The query is already percent-decoded, and URLSearchParams has turned a
  // form-encoded `+` into a space. Only an ASCII space separates scopes, so a
  // literal `+` (sent as %2B) stays part of its scope token, and a tab, a line
  // break, or a non-ASCII space is refused instead of silently splitting.
  const scopes = [...new Set(raw.split(' ').filter(Boolean))];
  if (!scopes.length || scopes.length > MAX_CONNECTION_LINK_SCOPES) {
    return 'connect-invalid-scopes';
  }
  if (scopes.some((scope) => !SCOPE_TOKEN_PATTERN.test(scope))) {
    return 'connect-invalid-scopes';
  }
  return scopes;
}

function parseServer(raw: string): string | ConnectionLinkRejectionCode {
  if (raw.length > MAX_CONNECTION_LINK_URL_LENGTH) return 'connect-invalid-server';
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return 'connect-invalid-server';
  }
  // A credential smuggled into the address is called out as a credential, not
  // as a typo, so the person knows the link itself is the problem.
  if (url.username || url.password) return 'connect-secret-in-link';
  if (componentCarriesSecret(url.search) || componentCarriesSecret(url.hash)) {
    return 'connect-secret-in-link';
  }
  let serverUrl: string;
  try {
    serverUrl = normalizeServerBaseUrl(raw);
  } catch {
    return 'connect-invalid-server';
  }
  const server = new URL(serverUrl);
  if (server.protocol === 'http:' && !isPrivateConnectionHost(server.hostname)) {
    return 'connect-insecure-server';
  }
  return serverUrl;
}

function parseIssuer(raw: string): string | ConnectionLinkRejectionCode {
  if (raw.length > MAX_CONNECTION_LINK_URL_LENGTH) return 'connect-invalid-issuer';
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return 'connect-invalid-issuer';
  }
  if (url.username || url.password) return 'connect-secret-in-link';
  if (componentCarriesSecret(url.search) || componentCarriesSecret(url.hash)) {
    return 'connect-secret-in-link';
  }
  try {
    return parseOidcIssuer(raw, 'OIDC issuer').toString().replace(/\/$/, '');
  } catch {
    return 'connect-invalid-issuer';
  }
}

/**
 * Validates the query of a `folio-paperless://connect` link. The caller has
 * already restricted the query to {@link CONNECTION_LINK_QUERY_PARAMETERS} and
 * rejected duplicates, so mostly the values are checked here. The secret and
 * unsafe-text checks are repeated so a direct caller gets the same guarantee.
 */
export function parseConnectionLinkParameters(
  values: Readonly<Record<string, string>>,
): ConnectionLinkParseResult {
  const secret = findConnectionLinkSecretParameter(Object.keys(values));
  if (secret) return { accepted: false, code: 'connect-secret-in-link' };
  for (const [key, value] of Object.entries(values)) {
    if (containsUnsafeConnectionLinkText(key) || containsUnsafeConnectionLinkText(value)) {
      return { accepted: false, code: 'connect-malformed-link' };
    }
  }

  const rawServer = values.server?.trim();
  if (!rawServer) return { accepted: false, code: 'connect-server-required' };
  const serverUrl = parseServer(rawServer);
  if (serverUrl.startsWith('connect-')) {
    return { accepted: false, code: serverUrl as ConnectionLinkRejectionCode };
  }

  let authKind: ConnectionLinkAuthKind = 'token';
  if (values.auth !== undefined) {
    // An explicitly empty `auth=` is a broken link, not a request for the
    // default, so it is refused rather than quietly treated as a token link.
    const keyword = values.auth.trim().toLowerCase();
    if (!Object.prototype.hasOwnProperty.call(AUTH_KEYWORDS, keyword)) {
      return { accepted: false, code: 'connect-unsupported-auth' };
    }
    authKind = AUTH_KEYWORDS[keyword as ConnectionLinkAuthKeyword];
  }

  const rawName = values.name?.trim();
  if (
    rawName !== undefined &&
    (!rawName || rawName.length > MAX_CONNECTION_LINK_NAME_LENGTH)
  ) {
    return { accepted: false, code: 'connect-invalid-name' };
  }

  const prefill: ConnectionProfilePrefill = {
    serverUrl,
    authKind,
    ...(rawName ? { displayName: rawName } : {}),
  };

  if (authKind !== 'oidc') {
    if (values.issuer !== undefined || values.client_id !== undefined) {
      return { accepted: false, code: 'connect-unsupported-auth' };
    }
    if (values.scopes !== undefined) return { accepted: false, code: 'connect-invalid-scopes' };
    return { accepted: true, prefill };
  }

  const rawIssuer = values.issuer?.trim();
  if (!rawIssuer) return { accepted: false, code: 'connect-issuer-required' };
  const issuer = parseIssuer(rawIssuer);
  if (issuer.startsWith('connect-')) {
    return { accepted: false, code: issuer as ConnectionLinkRejectionCode };
  }

  const clientId = values.client_id?.trim();
  if (!clientId) return { accepted: false, code: 'connect-client-required' };
  if (
    clientId.length > MAX_CONNECTION_LINK_CLIENT_ID_LENGTH ||
    !CLIENT_ID_PATTERN.test(clientId)
  ) {
    return { accepted: false, code: 'connect-invalid-client' };
  }

  if (values.scopes === undefined) {
    return { accepted: true, prefill: { ...prefill, issuer, clientId } };
  }
  const scopes = parseScopes(values.scopes);
  if (typeof scopes === 'string') return { accepted: false, code: scopes };
  return { accepted: true, prefill: { ...prefill, issuer, clientId, scopes } };
}

/**
 * Parses a URL already identified as a connect link (scheme and host checked
 * by the caller). Every refusal carries a `connect-*` code, so a malformed,
 * repeated, or unknown parameter is explained instead of silently routed Home.
 */
export function parseConnectionLinkUrl(url: URL): ConnectionLinkParseResult {
  if (url.username || url.password) return { accepted: false, code: 'connect-secret-in-link' };
  if (url.hash) {
    return {
      accepted: false,
      code: componentCarriesSecret(url.hash) ? 'connect-secret-in-link' : 'connect-malformed-link',
    };
  }
  if (url.port) return { accepted: false, code: 'connect-malformed-link' };
  const path = url.pathname;
  if (path && path !== '/') return { accepted: false, code: 'connect-malformed-link' };

  const keys = [...url.searchParams.keys()];
  // A credential-shaped parameter is refused before the allowlist so the
  // person is told that Folio never takes a secret from a link.
  if (findConnectionLinkSecretParameter(keys)) {
    return { accepted: false, code: 'connect-secret-in-link' };
  }
  const allowed = new Set<string>(CONNECTION_LINK_QUERY_PARAMETERS);
  const values: Record<string, string> = {};
  for (const key of keys) {
    if (containsUnsafeConnectionLinkText(key)) {
      return { accepted: false, code: 'connect-malformed-link' };
    }
    if (!allowed.has(key)) return { accepted: false, code: 'connect-unexpected-parameter' };
    if (Object.prototype.hasOwnProperty.call(values, key)) {
      return { accepted: false, code: 'connect-duplicate-parameter' };
    }
    values[key] = url.searchParams.get(key) ?? '';
  }
  return parseConnectionLinkParameters(values);
}

/**
 * Cheap recognition of a connect link from its raw text, used when the text
 * is too long or too broken to parse, so even that refusal is explained.
 */
export function looksLikeConnectionLink(raw: string): boolean {
  return /^folio-paperless:\/\/(?:[^/?#@]*@)?connect(?::[^/?#]*)?(?:[/?#]|$)/i.test(raw);
}

/** Canonical query of a prefill, used to fingerprint the route. */
export function connectionLinkQueryValues(
  prefill: ConnectionProfilePrefill,
): Record<string, string> {
  return {
    server: prefill.serverUrl,
    auth: AUTH_KEYWORD_BY_KIND[prefill.authKind],
    ...(prefill.issuer ? { issuer: prefill.issuer } : {}),
    ...(prefill.clientId ? { client_id: prefill.clientId } : {}),
    ...(prefill.displayName ? { name: prefill.displayName } : {}),
    ...(prefill.scopes?.length ? { scopes: [...prefill.scopes].join(' ') } : {}),
  };
}

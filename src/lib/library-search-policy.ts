// Library search answers a filtered request from Paperless when it can, and
// from the synchronized device cache only when the server is momentarily out
// of reach. These helpers keep both decisions — when the cache may answer, and
// how the screen labels what it ends up rendering — in one testable place.

/** Where a filtered library result came from. */
export type LibraryResultSource = 'server' | 'cache';

function numericField(error: unknown, field: 'status') {
  const value = (error as Record<string, unknown> | null | undefined)?.[field];
  return typeof value === 'number' ? value : undefined;
}

function stringField(error: unknown, field: 'code') {
  const value = (error as Record<string, unknown> | null | undefined)?.[field];
  return typeof value === 'string' ? value : undefined;
}

/**
 * Only a momentary connectivity or server failure may be answered from the
 * synchronized cache. Authentication, authorization, API-version, and other
 * deterministic refusals have to reach the screen, because cached documents
 * would otherwise be presented as if they were live filtered results.
 *
 * The decision uses the machine-readable fields the Paperless transport sets
 * (`status` for HTTP replies, `code` for transport failures), never message
 * text, so rewording or localizing a message cannot change it.
 */
export function canServeCachedLibraryResults(error: unknown) {
  const status = numericField(error, 'status');
  if (status !== undefined) {
    // 408 and 429 ask the client to come back later; 5xx is the server's
    // own failure. Every other HTTP reply is a deliberate answer.
    return status === 408 || status === 429 || status >= 500;
  }
  const code = stringField(error, 'code');
  return code === 'network' || code === 'timeout';
}

/**
 * A deterministic refusal the library explains with its own guidance instead
 * of the transport message. Keyed by HTTP status only.
 */
export type LibrarySearchRefusal = 'authentication' | 'permission' | 'version';

export function librarySearchRefusal(error: unknown): LibrarySearchRefusal | null {
  switch (numericField(error, 'status')) {
    case 401:
      return 'authentication';
    case 403:
      return 'permission';
    case 406:
      return 'version';
    default:
      return null;
  }
}

/**
 * Identifies "the same failure" so repeated keystrokes that hit an unchanged
 * refusal do not repeat its haptic.
 */
export function librarySearchFailureKey(error: unknown) {
  const status = numericField(error, 'status');
  if (status !== undefined) return `status:${status}`;
  const code = stringField(error, 'code');
  if (code) return `code:${code}`;
  return `message:${error instanceof Error ? error.message : String(error)}`;
}

export type LibraryResultBanner =
  /** Rendered documents were matched on this device, not by Paperless. */
  | 'local-matches'
  /** Rendered documents are the last server evaluation of a saved view. */
  | 'cached-view'
  /** Nothing trustworthy can be rendered for this request. */
  | 'unavailable';

export type LibraryResultPresentation = {
  /**
   * Which list the screen renders. `loading` and `none` both render no
   * documents; `loading` waits for an answer, `none` has given up.
   */
  rendered: 'remote' | 'local' | 'loading' | 'none';
  banner: LibraryResultBanner | null;
};

/**
 * Chooses what the library renders for a filtered request and how it is
 * labeled, so the banner always describes the documents actually on screen.
 *
 * - `remote` is the answer stored for exactly this request, if any. The screen
 *   discards it when a later attempt for the same request is refused, so a
 *   refusal never leaves server rows (and their stale permissions) actionable.
 * - `failed` reports that the latest attempt for this request was rejected.
 * - `hasOpaqueRules` marks saved-view rules Folio cannot evaluate on the
 *   device; local matching would silently ignore them.
 */
export function presentLibraryResults(input: {
  remoteRequired: boolean;
  remote: { source: LibraryResultSource } | null;
  failed: boolean;
  hasOpaqueRules: boolean;
}): LibraryResultPresentation {
  if (!input.remoteRequired) return { rendered: 'local', banner: null };
  if (input.failed) {
    // Local matching cannot apply opaque saved-view rules, so its output would
    // be a different, larger set presented under the view's name.
    return input.hasOpaqueRules
      ? { rendered: 'none', banner: 'unavailable' }
      : { rendered: 'local', banner: 'local-matches' };
  }
  if (input.remote) {
    if (input.remote.source === 'server') return { rendered: 'remote', banner: null };
    return { rendered: 'remote', banner: input.hasOpaqueRules ? 'cached-view' : 'local-matches' };
  }
  // Still waiting (including the debounce before the request is sent).
  // Ordinary filters show local matches meanwhile; an opaque view shows no
  // guess at all until Paperless or its saved snapshot answers.
  return input.hasOpaqueRules
    ? { rendered: 'loading', banner: null }
    : { rendered: 'local', banner: null };
}

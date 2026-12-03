import type { ConnectionLinkRequest } from './connection-link-requests.ts';
import type { ConnectionProfileAuthDraft } from './profile-management.ts';

/**
 * Lifecycle of connection-link requests inside the profile manager.
 *
 * A link may arrive while the sheet is closed, while it shows the profile list,
 * or while the person is halfway through a manual draft, an edit, a connection
 * test, or a save. Only the first two may be filled in directly. Anything else
 * keeps the current form untouched and parks the newest link as `pending`, so
 * the person explicitly chooses to replace the form or to keep it. A link is
 * never dropped silently and never overwrites work in progress.
 */
export type ConnectionLinkIntakeState = {
  /** Most recent request already seen, so a re-render cannot re-apply it. */
  handledRequestId: string | null;
  /** Link waiting for the person to replace the open form or keep it. */
  pending: ConnectionLinkRequest | null;
};

export const INITIAL_CONNECTION_LINK_INTAKE: ConnectionLinkIntakeState = {
  handledRequestId: null,
  pending: null,
};

export type ConnectionLinkFormActivity = {
  screen: 'list' | 'form';
  /** A test, save, rename, switch, removal, or revocation is in flight. */
  busy: boolean;
};

export type ConnectionLinkIntakeEvent =
  | { type: 'arrived'; request: ConnectionLinkRequest; activity: ConnectionLinkFormActivity }
  | { type: 'replace'; activity: ConnectionLinkFormActivity }
  | { type: 'keep' }
  | { type: 'closed' };

export type ConnectionLinkIntakeTransition = {
  state: ConnectionLinkIntakeState;
  /** Request whose prefill must now replace the form, if any. */
  apply: ConnectionLinkRequest | null;
};

export function canApplyConnectionLinkDirectly(activity: ConnectionLinkFormActivity): boolean {
  return activity.screen === 'list' && !activity.busy;
}

export function reduceConnectionLinkIntake(
  state: ConnectionLinkIntakeState,
  event: ConnectionLinkIntakeEvent,
): ConnectionLinkIntakeTransition {
  switch (event.type) {
    case 'arrived': {
      if (
        event.request.id === state.handledRequestId ||
        event.request.id === state.pending?.id
      ) {
        return { state, apply: null };
      }
      if (canApplyConnectionLinkDirectly(event.activity)) {
        return {
          state: { handledRequestId: event.request.id, pending: null },
          apply: event.request,
        };
      }
      // The newest link supersedes an older pending one: it is what the
      // person just opened, and the prompt names its server.
      return {
        state: { handledRequestId: event.request.id, pending: event.request },
        apply: null,
      };
    }
    case 'replace':
      // Replacing is refused while an action is in flight. The prompt stays,
      // so the person can confirm once the test or save has finished.
      if (!state.pending || event.activity.busy) return { state, apply: null };
      return { state: { ...state, pending: null }, apply: state.pending };
    case 'keep':
    case 'closed':
      return state.pending ? { state: { ...state, pending: null }, apply: null } : { state, apply: null };
  }
}

/**
 * Whether the native profile sheet has to be hidden for privacy. A React
 * Native `Modal` is its own native window, so it would otherwise stay on top
 * of the biometric lock screen and of the privacy curtain shown while Folio is
 * in the background or the app switcher.
 *
 * Hiding never unmounts the sheet's owner, so the draft survives. While an
 * external flow the sheet started is in flight (the OIDC system browser, the
 * Android certificate picker, the document picker for a certificate), the app
 * is inactive or in the background *because of that flow*; tearing the sheet
 * down then could cancel the iOS authentication session and lose PKCE state,
 * so it stays mounted until Folio is active again. Once Folio is active and
 * locked, the lock always wins.
 */
export function shouldConcealProfileSheet(input: {
  appActive: boolean;
  locked: boolean;
  externalFlowInFlight: boolean;
}): boolean {
  if (input.appActive) return input.locked;
  return !input.externalFlowInFlight;
}

export type ProfileAuthKind = ConnectionProfileAuthDraft['kind'];

/**
 * Sign-in methods this build can actually offer. Web exposes API tokens only,
 * and OIDC needs a trusted signature verifier. The form and link prefills use
 * the same rule, so a link can never select a method the form disables.
 */
export function isProfileAuthKindAvailable(
  kind: ProfileAuthKind,
  capabilities: { web: boolean; oidcVerifierAvailable: boolean },
): boolean {
  if (capabilities.web && kind !== 'token') return false;
  if (kind === 'oidc' && !capabilities.oidcVerifierAvailable) return false;
  return true;
}

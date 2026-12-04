import { createContext, useContext } from 'react';

/**
 * Privacy state of the protected app runtime. Native modals render in their
 * own window above the lock screen and the background privacy curtain, so a
 * modal that can hold connection details reads this to hide itself while Folio
 * is locked or not in the foreground.
 */
export type AppPrivacyState = {
  /** Folio is the foreground, active app. */
  appActive: boolean;
  /** The biometric lock is engaged (it may engage while Folio is inactive). */
  locked: boolean;
};

const AppPrivacyContext = createContext<AppPrivacyState>({ appActive: true, locked: false });

export const AppPrivacyProvider = AppPrivacyContext.Provider;

export function useAppPrivacy(): AppPrivacyState {
  return useContext(AppPrivacyContext);
}

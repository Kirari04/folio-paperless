/** A cancelled timer must leave the next eligible render free to try again. */
export function scheduleScannerLaunch(
  state: {
    platform: string;
    ready: boolean;
    enabled: boolean;
    profileCount: number;
    focused: boolean;
    appActive: boolean;
    locked: boolean;
  },
  handled: { current: boolean },
  launch: () => void,
) {
  if (
    handled.current || state.platform !== 'android' || !state.ready || state.enabled !== true
    || state.profileCount !== 1 || !state.focused || !state.appActive || state.locked
  ) return;

  const timer = setTimeout(() => {
    // A manual scan, import or destination selection wins during the delay.
    if (handled.current) return;
    handled.current = true;
    launch();
  }, 220);
  return () => clearTimeout(timer);
}

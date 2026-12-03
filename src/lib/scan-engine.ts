/**
 * Folio can reach a paper document through more than one scanner.
 *
 * - `builtin` is the bundled ML Kit document scanner (`expo-document-scanner`)
 *   on Android, and VisionKit on iOS. On Android it needs Google Play
 *   Services; when they are missing, launching it fails and the scan screen
 *   says so.
 * - `fairscan` delegates to the official FairScan app (GPL-3,
 *   https://github.com/pynicolas/FairScan) through its documented, experimental
 *   `SCAN_TO_PDF` intent. Android only, and only when FairScan is installed.
 *
 * The preference is Android only. Product rules:
 *
 * - A missing or unknown stored preference means `builtin`, so updating Folio
 *   never changes which scanner opens.
 * - `auto` (chosen explicitly) prefers an installed FairScan and otherwise the
 *   built-in scanner. When FairScan turns out to be unreachable at launch, it
 *   retries with the built-in scanner. A cancelled scan or a bad result from
 *   FairScan is never retried with another engine.
 * - `fairscan` never tries another engine; the screen offers to install it.
 * - iOS ignores the preference and keeps its built-in route.
 *
 * This module holds the choice itself, with no platform or native dependency,
 * so the decision stays testable off-device.
 */

export const SCAN_ENGINE_PREFERENCES = ['auto', 'fairscan', 'builtin'] as const;

export type ScanEnginePreference = (typeof SCAN_ENGINE_PREFERENCES)[number];

export const DEFAULT_SCAN_ENGINE_PREFERENCE: ScanEnginePreference = 'builtin';

export type ScanEngine = 'fairscan' | 'builtin';

export type ScanEngineUnavailableReason = 'fairscan-not-installed' | 'no-scan-engine';

export type ScanEngineDecision =
  | { engine: ScanEngine }
  | { engine: null; reason: ScanEngineUnavailableReason };

export function isScanEnginePreference(value: unknown): value is ScanEnginePreference {
  return SCAN_ENGINE_PREFERENCES.includes(value as ScanEnginePreference);
}

/** A stored value from any earlier or later build, made safe to use. */
export function restoreScanEnginePreference(value: unknown): ScanEnginePreference {
  return isScanEnginePreference(value) ? value : DEFAULT_SCAN_ENGINE_PREFERENCE;
}

/** FairScan is an Android application; no other platform can host it. */
export function supportsFairScan(platform: string): boolean {
  return platform === 'android';
}

/** The built-in scanner ships in the native iOS and Android builds only. */
export function bundlesBuiltInScanner(platform: string): boolean {
  return platform === 'android' || platform === 'ios';
}

export function chooseScanEngine(input: {
  platform: string;
  preference: ScanEnginePreference;
  fairScanAvailable: boolean;
}): ScanEngineDecision {
  const builtIn = bundlesBuiltInScanner(input.platform);
  if (!supportsFairScan(input.platform)) {
    // The preference only exists on Android; elsewhere the built-in route
    // stays exactly as it was.
    return builtIn ? { engine: 'builtin' } : { engine: null, reason: 'no-scan-engine' };
  }

  const fairScan = input.fairScanAvailable;

  if (input.preference === 'fairscan') {
    // An explicit choice never falls back: the caller tells the person that
    // FairScan is missing and where to install it.
    return fairScan ? { engine: 'fairscan' } : { engine: null, reason: 'fairscan-not-installed' };
  }

  if (input.preference === 'auto' && fairScan) return { engine: 'fairscan' };

  return builtIn ? { engine: 'builtin' } : { engine: null, reason: 'no-scan-engine' };
}

/** How an attempted engine ended, as far as the fallback rule cares. */
export type ScanLaunchFailure = 'unavailable' | 'failed';

/**
 * Which engine to try after `attempted` failed to launch, or null to report
 * the failure. Only Automatic retries, only from FairScan to the built-in
 * scanner, and only when FairScan could not be reached at all.
 */
export function fallbackScanEngine(input: {
  platform: string;
  preference: ScanEnginePreference;
  attempted: ScanEngine;
  failure: ScanLaunchFailure;
}): ScanEngine | null {
  return input.preference === 'auto'
    && input.attempted === 'fairscan'
    && input.failure === 'unavailable'
    && supportsFairScan(input.platform)
    && bundlesBuiltInScanner(input.platform)
    ? 'builtin'
    : null;
}

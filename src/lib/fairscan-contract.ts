/**
 * FairScan's scan-to-PDF intent contract, with no platform dependency.
 *
 * FairScan (GPL-3, https://github.com/pynicolas/FairScan) is a libre Android
 * document scanner. Its README documents this integration under
 * "Experimental: Scan to PDF via intent", and warns that the contract may
 * change between versions, so everything Folio relies on is stated here:
 *
 *  - Folio starts the action below pinned to the official package
 *    `org.fairscan.app`, for a result, and sends no extras.
 *  - `RESULT_OK` returns the PDF in `Intent.getData()`, mirrored in `clipData`,
 *    as a `content://org.fairscan.app.fileprovider/...` URI behind a temporary
 *    read grant. The native side checks the grant and the authority, copies at
 *    most `FAIRSCAN_MAX_SCAN_BYTES` into Folio's private cache off the UI
 *    thread, checks that the copy looks like a PDF, and hands back a `file://`
 *    URI. A URI outside that cache is refused here: it would mean the copy
 *    never happened.
 *  - `RESULT_CANCELED` means the person backed out; that is not an error.
 *  - Native rejections carry stable codes only. They are mapped to reasons
 *    below and shown with localized copy; their messages are never displayed.
 */

export const FAIRSCAN_PACKAGE_NAME = 'org.fairscan.app';
export const FAIRSCAN_INTENT_ACTION = 'org.fairscan.app.action.SCAN_TO_PDF';
export const FAIRSCAN_FILE_PROVIDER_AUTHORITY = 'org.fairscan.app.fileprovider';
export const FAIRSCAN_FDROID_URL = `https://f-droid.org/packages/${FAIRSCAN_PACKAGE_NAME}/`;
export const FAIRSCAN_PLAY_URL =
  `https://play.google.com/store/apps/details?id=${FAIRSCAN_PACKAGE_NAME}`;

/** Matches `DEFAULT_MAX_INTAKE_BYTES`; intake would refuse anything larger. */
export const FAIRSCAN_MAX_SCAN_BYTES = 250 * 1024 * 1024;

/** What the native module resolves with; null when the scan was cancelled. */
export type NativeFairScanResult = {
  uri: string;
  pageCount: number | null;
};

export type FairScanDocument = {
  uri: string;
  pageCount: number | null;
};

export type FairScanErrorReason =
  /** This Folio build has no FairScan bridge. */
  | 'bridge-missing'
  /** The official FairScan app is not installed (or cannot take the intent). */
  | 'not-installed'
  /** Another FairScan request has not finished yet. */
  | 'busy'
  /** Android refused to start FairScan. */
  | 'launch-failed'
  /** FairScan answered, but not with a readable, granted PDF. */
  | 'invalid-result'
  /** The PDF is larger than Folio's intake accepts. */
  | 'too-large'
  /** The PDF could not be copied into Folio's private storage. */
  | 'copy-failed'
  /** Folio stopped waiting, for example because its runtime restarted. */
  | 'interrupted';

/**
 * A FairScan failure. Its message is fixed and never includes provider
 * details; screens present `reason` with localized copy instead.
 */
export class FairScanError extends Error {
  readonly reason: FairScanErrorReason;

  constructor(reason: FairScanErrorReason) {
    super(`FairScan scan failed (${reason}).`);
    this.name = 'FairScanError';
    this.reason = reason;
  }
}

/** Codes raised by `FolioFairScanScanner.kt`. */
export const FAIRSCAN_NATIVE_ERROR_REASONS: Readonly<Record<string, FairScanErrorReason>> = {
  ERR_FAIRSCAN_UNAVAILABLE: 'not-installed',
  ERR_FAIRSCAN_NO_ACTIVITY: 'launch-failed',
  ERR_FAIRSCAN_BUSY: 'busy',
  ERR_FAIRSCAN_LAUNCH: 'launch-failed',
  ERR_FAIRSCAN_INVALID_RESULT: 'invalid-result',
  ERR_FAIRSCAN_TOO_LARGE: 'too-large',
  ERR_FAIRSCAN_COPY: 'copy-failed',
  ERR_FAIRSCAN_ABANDONED: 'interrupted',
};

export const FAIRSCAN_UNAVAILABLE_CODE = 'ERR_FAIRSCAN_UNAVAILABLE';

export function nativeErrorCode(error: unknown): string {
  return typeof error === 'object' && error !== null && 'code' in error
    ? String((error as { code?: unknown }).code ?? '')
    : '';
}

/** Turns any native rejection into a FairScanError without keeping its text. */
export function fairScanErrorFromRejection(error: unknown): FairScanError {
  if (error instanceof FairScanError) return error;
  return new FairScanError(FAIRSCAN_NATIVE_ERROR_REASONS[nativeErrorCode(error)] ?? 'launch-failed');
}

/**
 * True when FairScan could not be reached at all, as opposed to a scan that
 * started and then failed. Only these failures let Automatic try another
 * engine.
 */
export function isFairScanAvailabilityFailure(reason: FairScanErrorReason): boolean {
  return reason === 'bridge-missing' || reason === 'not-installed';
}

// `FolioFairScanScanner.kt` writes `cacheDir/folio-scans/fairscan-<uuid>.pdf`.
const PRIVATE_SCAN_URI = /^file:\/\/\/[^?#]*\/folio-scans\/fairscan-[0-9a-f-]{36}\.pdf$/i;

export function parseFairScanResult(
  result: NativeFairScanResult | null | undefined,
): FairScanDocument | null {
  if (result === null || result === undefined) return null;
  if (
    typeof result !== 'object'
    || typeof result.uri !== 'string'
    || !PRIVATE_SCAN_URI.test(result.uri)
    || result.uri.includes('/../')
  ) {
    throw new FairScanError('invalid-result');
  }
  const pageCount = typeof result.pageCount === 'number'
    && Number.isSafeInteger(result.pageCount)
    && result.pageCount > 0
    ? result.pageCount
    : null;
  return { uri: result.uri, pageCount };
}

export type FairScanInstallStore = 'play' | 'fdroid';

/**
 * Store builds link FairScan's Google Play listing; GitHub (sideloaded) builds
 * link F-Droid, which needs no Google account.
 */
export function fairScanInstallTarget(
  distribution: 'github' | 'store',
): { store: FairScanInstallStore; url: string } {
  return distribution === 'store'
    ? { store: 'play', url: FAIRSCAN_PLAY_URL }
    : { store: 'fdroid', url: FAIRSCAN_FDROID_URL };
}

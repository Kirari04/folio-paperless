import { Platform } from 'react-native';

import {
  FairScanError,
  fairScanErrorFromRejection,
  parseFairScanResult,
  type FairScanDocument,
} from '@/lib/fairscan-contract';
import { getFolioFairScanNativeModule } from '@/lib/folio-platform-native';

export {
  FAIRSCAN_FDROID_URL,
  FAIRSCAN_INTENT_ACTION,
  FAIRSCAN_PACKAGE_NAME,
  FAIRSCAN_PLAY_URL,
  FairScanError,
  type FairScanDocument,
  type FairScanErrorReason,
} from '@/lib/fairscan-contract';

/**
 * The Android side of FairScan's experimental scan-to-PDF intent; see
 * `src/lib/fairscan-contract.ts` for the contract itself and
 * `modules/folio-platform/.../FolioFairScanScanner.kt` for the native half.
 */
export type FairScanStatus =
  /** Not Android: FairScan cannot exist here. */
  | 'unsupported'
  /** This Folio build has no FairScan bridge. */
  | 'bridge-missing'
  | 'installed'
  | 'not-installed';

export async function getFairScanStatus(): Promise<FairScanStatus> {
  if (Platform.OS !== 'android') return 'unsupported';
  const native = getFolioFairScanNativeModule();
  if (!native?.isFairScanAvailableAsync || !native.scanWithFairScanAsync) return 'bridge-missing';
  try {
    return (await native.isFairScanAvailableAsync()) ? 'installed' : 'not-installed';
  } catch {
    // An unreadable package list means Folio cannot promise FairScan.
    return 'not-installed';
  }
}

/**
 * Resolves to null when the person cancelled the scan inside FairScan. Every
 * failure is a FairScanError whose message carries no provider details.
 */
export async function scanWithFairScan(): Promise<FairScanDocument | null> {
  if (Platform.OS !== 'android') throw new FairScanError('not-installed');
  const native = getFolioFairScanNativeModule();
  if (!native?.scanWithFairScanAsync) throw new FairScanError('bridge-missing');
  let result: Awaited<ReturnType<typeof native.scanWithFairScanAsync>>;
  try {
    result = await native.scanWithFairScanAsync();
  } catch (error) {
    throw fairScanErrorFromRejection(error);
  }
  return parseFairScanResult(result);
}

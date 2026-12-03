import Constants from 'expo-constants';

import { allowsInAppApkUpdates, folioDistributionChannel } from './distribution';

export const IN_APP_APK_UPDATES_ENABLED = allowsInAppApkUpdates(
  Constants.expoConfig?.extra,
);

export const FOLIO_DISTRIBUTION_CHANNEL = folioDistributionChannel(
  Constants.expoConfig?.extra,
);

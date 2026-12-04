import * as FileSystem from 'expo-file-system/legacy';
import { Platform } from 'react-native';

import type { ScanResult } from 'expo-document-scanner';

import { createIOSScanPdf } from '@/lib/folio-ios-support-native';
import { getFolioScanNativeModule } from '@/lib/folio-platform-native';

export const MAX_MANUAL_SCAN_PAGES = 20;
export const FULL_SCAN_PAGE = [0, 0, 1, 0, 1, 1, 0, 1];
const SCAN_CACHE_PREFIX = 'folio-scan-';
const SCAN_CACHE_RETENTION_SECONDS = 24 * 60 * 60;

export type ScanPageSource = {
  uri: string;
  width: number;
  height: number;
  corners?: number[];
  turns?: number;
};

export type ScanPage = {
  uri: string;
  source?: ScanPageSource;
};

export type ScanSession = {
  pages: ScanPage[];
  pdfUri?: string;
};

export type PreparedScanFile = {
  uri: string;
  name: string;
  mimeType: string;
  pageCount: number;
};

export async function discardTemporaryFiles(uris: (string | undefined)[]) {
  const localUris = [...new Set(uris.filter((uri): uri is string => Boolean(uri?.startsWith('file://'))))];
  await Promise.all(
    localUris.map((uri) => FileSystem.deleteAsync(uri, { idempotent: true }).catch(() => undefined)),
  );
}

export async function discardScan(session: ScanSession) {
  await discardTemporaryFiles([
    ...session.pages.flatMap((page) => [page.uri, page.source?.uri]),
    session.pdfUri,
  ]);
}

export const androidManualScanner = Platform.OS === 'android' ? getFolioScanNativeModule() : null;

export async function retainManualScanPhoto(uri: string) {
  const directory = FileSystem.cacheDirectory;
  const filename = uri.split('/').at(-1);
  if (!directory || !filename || !androidManualScanner) return uri;
  const destination = directory + SCAN_CACHE_PREFIX + filename;
  await FileSystem.moveAsync({ from: uri, to: destination });
  return destination;
}

export async function pruneStaleScanFiles() {
  const directory = FileSystem.cacheDirectory;
  if (!directory || !androidManualScanner) return;
  const cutoff = Date.now() / 1000 - SCAN_CACHE_RETENTION_SECONDS;
  const names = await FileSystem.readDirectoryAsync(directory).catch(() => []);
  const scanFiles = names.filter((name) => name.startsWith(SCAN_CACHE_PREFIX) && /\.(jpg|pdf)$/.test(name));
  const stale = await Promise.all(scanFiles.map(async (name) => {
    const uri = directory + name;
    const info = await FileSystem.getInfoAsync(uri).catch(() => null);
    return info?.exists && !info.isDirectory && info.modificationTime < cutoff ? uri : undefined;
  }));
  await discardTemporaryFiles(stale);
}

export async function editManualScanPage(source: ScanPageSource, corners: number[], turns: number) {
  if (!androidManualScanner) throw new SmartScannerUnavailableError();
  const isOriginal = turns === 0 && corners.length === FULL_SCAN_PAGE.length
    && corners.every((value, index) => value === FULL_SCAN_PAGE[index]);
  return {
    uri: isOriginal ? source.uri : await androidManualScanner.editScanPageAsync(source.uri, corners, turns),
    source: { ...source, corners, turns },
  };
}

export class SmartScannerUnavailableError extends Error {
  constructor(message = 'Smart scanning is not available in this build.') {
    super(message);
    this.name = 'SmartScannerUnavailableError';
  }
}

function messageFrom(error: unknown) {
  return error instanceof Error ? error.message : String(error);
}

function isCancellation(message: string) {
  return /cancel(?:led|ed)?/i.test(message);
}

function isUnavailable(message: string) {
  return /not supported|not available|hybrid object|nitro|native module|play services|no activity/i.test(
    message,
  );
}

function imageMimeType(uri: string) {
  return /\.png(?:$|[?#])/i.test(uri) ? 'image/png' : 'image/jpeg';
}

function imageExtension(uri: string) {
  return imageMimeType(uri) === 'image/png' ? 'png' : 'jpg';
}

function scanName(extension: string) {
  const now = new Date();
  const day = now.toISOString().slice(0, 10);
  const time = now.toTimeString().slice(0, 5).replace(':', '-');
  return `Scan ${day} ${time}.${extension}`;
}

export async function launchSmartScanner(): Promise<ScanSession | null> {
  let scanDocument: (options: {
    quality?: number;
    includeBase64?: boolean;
    maxNumDocuments?: number;
    galleryImportAllowed?: boolean;
    includePdf?: boolean;
    scannerMode?: 'full' | 'base' | 'base_with_filter';
  }) => Promise<ScanResult>;

  try {
    ({ scanDocument } = await import('expo-document-scanner'));
  } catch (error) {
    throw new SmartScannerUnavailableError(messageFrom(error));
  }

  try {
    const result = await scanDocument({
      quality: 0.9,
      includeBase64: false,
      galleryImportAllowed: true,
      includePdf: Platform.OS === 'android',
      scannerMode: 'full',
    });

    if (!result.pages.length) throw new Error('The scanner did not return any pages.');
    return {
      pages: result.pages.map((page) => ({ uri: page.uri })),
      pdfUri: result.pdfUri,
    };
  } catch (error) {
    const message = messageFrom(error);
    if (isCancellation(message)) return null;
    if (isUnavailable(message)) throw new SmartScannerUnavailableError(message);
    throw new Error(message || 'The document scanner could not finish this scan.');
  }
}

async function createPdfFromPages(pages: ScanPage[]) {
  if (Platform.OS !== 'ios') {
    throw new Error('The document scanner did not return its expected multi-page PDF.');
  }
  return createIOSScanPdf(pages.map((page) => page.uri));
}

export async function prepareScan(
  session: ScanSession,
  captureKind: 'smart' | 'manual' = 'smart',
): Promise<PreparedScanFile> {
  const pageCount = session.pages.length;

  if (session.pdfUri) {
    return {
      uri: session.pdfUri,
      name: scanName('pdf'),
      mimeType: 'application/pdf',
      pageCount,
    };
  }

  if (captureKind === 'manual' && androidManualScanner) {
    return {
      uri: await androidManualScanner.createScanPdfAsync(session.pages.map((page) => page.uri)),
      name: scanName('pdf'),
      mimeType: 'application/pdf',
      pageCount,
    };
  }

  if (Platform.OS === 'ios') {
    return {
      uri: await createPdfFromPages(session.pages),
      name: scanName('pdf'),
      mimeType: 'application/pdf',
      pageCount,
    };
  }

  if (pageCount === 1) {
    const page = session.pages[0];
    const extension = imageExtension(page.uri);
    return {
      uri: page.uri,
      name: scanName(extension),
      mimeType: imageMimeType(page.uri),
      pageCount,
    };
  }

  throw new Error('The document scanner did not return its expected multi-page PDF.');
}

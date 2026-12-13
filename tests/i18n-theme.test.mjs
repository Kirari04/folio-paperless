import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import test from 'node:test';
import { createElement, useCallback, useState } from 'react';
import { act, create } from 'react-test-renderer';

import { de, en, fr } from '../src/i18n/catalogs.ts';
import {
  formatFileSizeForLocale,
  formatListForLocale,
  formatNumberForLocale,
  resolveColorScheme,
  resolveSupportedLocale,
  translate,
} from '../src/i18n/core.ts';
import { parseStoredUiPreferences } from '../src/i18n/preferences-policy.ts';
import { commitNativeAppearanceTransition } from '../src/i18n/appearance-transition.ts';
import { I18nRenderProvider, useI18n } from '../src/i18n/react-provider.ts';
import {
  formatRuntimeList,
  formatRuntimeNumber,
  setRuntimeLocale,
  translateRuntime,
} from '../src/i18n/runtime.ts';
import { themeHex } from '../src/constants/theme-colors.ts';
import { presentAuthError } from '../src/lib/auth/error-presentation.ts';
import {
  folioDiagnosticKeys,
  presentRuntimeMessage,
} from '../src/i18n/error-presentation.ts';
import { createNotificationContent } from '../src/lib/platform-notifications.ts';
import { createWidgetLabels } from '../src/lib/widget-privacy.ts';

const require = createRequire(import.meta.url);
const fixedNow = new Date('2026-08-02T10:15:00.000Z');
const englishLocales = [{ languageCode: 'en', languageTag: 'en-US' }];
const germanLocales = [{ languageCode: 'de', languageTag: 'de-DE' }];
const swissGermanLocales = [{ languageCode: 'de', languageTag: 'de-CH' }];
const frenchLocales = [{ languageCode: 'fr', languageTag: 'fr-FR' }];
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

function I18nProbe() {
  const context = useI18n();
  return createElement(
    'folio-i18n-probe',
    {
      appearance: context.appearance,
      colorScheme: context.colorScheme,
      date: context.formatDate(fixedNow, { dateStyle: 'medium', timeZone: 'UTC' }),
      documentDate: context.formatDocumentDate(fixedNow),
      fileSize: context.formatFileSize(1.5 * 1024 * 1024),
      language: context.language,
      list: context.formatList(['Alpha', 'Beta', 'Gamma']),
      locale: context.locale,
      localeTag: context.localeTag,
      navigationLabel: context.t('nav.library'),
      number: context.formatNumber(12_345.6),
      runtimeDiagnostic: translateRuntime('syncStatus.error'),
      runtimeList: formatRuntimeList(['Alpha', 'Beta', 'Gamma']),
      runtimeNumber: formatRuntimeNumber(12_345.6),
      setAppearance: context.setAppearance,
      setLanguage: context.setLanguage,
    },
    context.t('home.taskCenterSummary', {
      active: context.formatNumber(12_345),
      failed: context.formatNumber(2),
    }),
  );
}

let nativeSchemeProbeRenders = 0;

function NativeSchemeProbe() {
  const { colorScheme } = useI18n();
  nativeSchemeProbeRenders += 1;
  return createElement('folio-native-scheme-probe', { colorScheme });
}

function StatefulI18nHarness({ systemLocales, systemScheme }) {
  const [settings, setSettings] = useState({ appearance: 'system', language: 'system' });
  const setAppearance = useCallback(async (appearance) => {
    setSettings((current) => ({ ...current, appearance }));
  }, []);
  const setLanguage = useCallback(async (language) => {
    setSettings((current) => ({ ...current, language }));
  }, []);
  return createElement(
    I18nRenderProvider,
    {
      now: () => fixedNow,
      ready: true,
      settings,
      setAppearance,
      setLanguage,
      systemLocales,
      systemScheme,
    },
    createElement(I18nProbe),
  );
}

function StartupI18nHarness({ ready, settings }) {
  return createElement(
    I18nRenderProvider,
    {
      now: () => fixedNow,
      ready,
      settings,
      setAppearance: async () => {},
      setLanguage: async () => {},
      systemLocales: englishLocales,
      systemScheme: 'light',
    },
    createElement(I18nProbe),
  );
}

function placeholders(message) {
  return [...message.matchAll(/{{(\w+)}}/g)].map((match) => match[1]).sort();
}

test('every translated catalog has the same non-empty keys and placeholders as English', () => {
  for (const [locale, catalog] of Object.entries({ de, fr })) {
    assert.deepEqual(Object.keys(catalog).sort(), Object.keys(en).sort(), `${locale} keys differ`);
    for (const key of Object.keys(en)) {
      assert.ok(en[key].trim(), `${key} is empty in English`);
      assert.ok(catalog[key].trim(), `${key} is empty in ${locale}`);
      assert.deepEqual(
        placeholders(catalog[key]),
        placeholders(en[key]),
        `${key} uses different interpolation placeholders in ${locale}`,
      );
    }
  }
});

test('offline queue and coordinator fallbacks are localized in every catalog', () => {
  assert.equal(en['taskRuntime.syncFailed'], 'Workspace synchronization failed.');
  assert.equal(de['taskRuntime.syncFailed'], 'Die Arbeitsbereichssynchronisierung ist fehlgeschlagen.');
  assert.equal(fr['taskRuntime.syncFailed'], 'La synchronisation de l’espace de travail a échoué.');
  assert.match(en['appError.offlineMetadataMissing'], /filename and file type/);
  assert.match(de['appError.offlineMetadataMissing'], /Dateinamen und Dateityp/);
  assert.match(fr['appError.offlineMetadataMissing'], /nom de fichier et le type de fichier/);
});

test('system locale selection falls back to English and honors every supported language', () => {
  assert.equal(resolveSupportedLocale('system', ['it', 'ja']), 'en');
  assert.equal(resolveSupportedLocale('system', ['it', 'de']), 'de');
  assert.equal(resolveSupportedLocale('system', ['it', 'en', 'de']), 'en');
  assert.equal(resolveSupportedLocale('system', ['it', 'de', 'en']), 'de');
  assert.equal(resolveSupportedLocale('system', ['de-CH']), 'de');
  assert.equal(resolveSupportedLocale('system', ['it', 'fr']), 'fr');
  assert.equal(resolveSupportedLocale('system', ['fr-CH', 'de', 'en']), 'fr');
  assert.equal(resolveSupportedLocale('system', ['de', 'fr']), 'de');
  assert.equal(resolveSupportedLocale('en', ['de']), 'en');
  assert.equal(resolveSupportedLocale('de', ['en']), 'de');
  assert.equal(resolveSupportedLocale('fr', ['en']), 'fr');
});

test('native formatting stays usable when optional Intl constructors are absent', () => {
  const NumberFormat = Intl.NumberFormat;
  const ListFormat = Intl.ListFormat;
  try {
    Intl.NumberFormat = undefined;
    Intl.ListFormat = undefined;
    assert.equal(formatNumberForLocale(12_345.6, 'en-US'), '12345.6');
    assert.equal(formatNumberForLocale(0.125, 'en-US', { style: 'percent' }), '12.5%');
    assert.equal(formatListForLocale(['Alpha', 'Beta'], 'en-US'), 'Alpha, Beta');
    assert.equal(formatFileSizeForLocale(1.5 * 1024 * 1024, 'en-US'), '1.5 MB');
    assert.equal(formatRuntimeNumber(3), '3');
    assert.equal(formatRuntimeList(['one', 'two']), 'one, two');
  } finally {
    Intl.NumberFormat = NumberFormat;
    Intl.ListFormat = ListFormat;
  }
});

test('representative screen copy interpolates in every supported language', () => {
  assert.equal(
    translate('en', 'home.taskCenterSummary', { active: 3, failed: 1 }),
    '3 active · 1 failed',
  );
  assert.equal(
    translate('de', 'viewer.pageOf', { page: 2, count: 12 }),
    'Seite 2 von 12',
  );
  assert.equal(
    translate('de', 'detail.openPreviewOf', { title: 'Rechnung' }),
    'Vollständige Vorschau von Rechnung öffnen',
  );
  assert.equal(
    translate('fr', 'viewer.pageOf', { page: 2, count: 12 }),
    'Page 2 sur 12',
  );
  assert.equal(
    translate('fr', 'detail.openPreviewOf', { title: 'Facture' }),
    'Ouvrir l’aperçu complet de Facture',
  );
});

test('the real provider reactively follows system theme and locale, then honors independent overrides', async () => {
  let renderer;
  await act(async () => {
    renderer = create(createElement(StatefulI18nHarness, {
      systemLocales: englishLocales,
      systemScheme: 'light',
    }));
  });

  let probe = renderer.root.findByType('folio-i18n-probe');
  assert.equal(probe.props.colorScheme, 'light');
  assert.equal(probe.props.locale, 'en');
  assert.equal(probe.props.localeTag, 'en-US');
  assert.equal(probe.props.navigationLabel, 'Library');
  assert.equal(probe.props.runtimeDiagnostic, 'Sync failed · no synchronized cache yet');
  assert.equal(probe.props.runtimeNumber, new Intl.NumberFormat('en-US').format(12_345.6));
  assert.equal(
    probe.props.runtimeList,
    new Intl.ListFormat('en-US').format(['Alpha', 'Beta', 'Gamma']),
  );
  assert.equal(probe.props.number, new Intl.NumberFormat('en-US').format(12_345.6));
  assert.equal(
    probe.props.date,
    new Intl.DateTimeFormat('en-US', { dateStyle: 'medium', timeZone: 'UTC' }).format(fixedNow),
  );
  assert.match(probe.props.documentDate, /^Today, /);
  assert.equal(probe.props.list, new Intl.ListFormat('en-US').format(['Alpha', 'Beta', 'Gamma']));
  assert.equal(probe.props.fileSize, '1.5 MB');
  assert.match(probe.children.join(''), /12,345 active · 2 failed/);

  await act(async () => {
    renderer.update(createElement(StatefulI18nHarness, {
      systemLocales: germanLocales,
      systemScheme: 'dark',
    }));
  });
  probe = renderer.root.findByType('folio-i18n-probe');
  assert.equal(probe.props.colorScheme, 'dark');
  assert.equal(probe.props.locale, 'de');
  assert.equal(probe.props.localeTag, 'de-DE');
  assert.equal(probe.props.navigationLabel, 'Bibliothek');
  assert.equal(
    probe.props.runtimeDiagnostic,
    'Synchronisierung fehlgeschlagen · noch kein synchronisierter Cache',
  );
  assert.equal(probe.props.runtimeNumber, new Intl.NumberFormat('de-DE').format(12_345.6));
  assert.equal(
    probe.props.runtimeList,
    new Intl.ListFormat('de-DE').format(['Alpha', 'Beta', 'Gamma']),
  );
  assert.equal(probe.props.number, new Intl.NumberFormat('de-DE').format(12_345.6));
  assert.equal(
    probe.props.date,
    new Intl.DateTimeFormat('de-DE', { dateStyle: 'medium', timeZone: 'UTC' }).format(fixedNow),
  );
  assert.match(probe.props.documentDate, /^Heute, /);
  assert.equal(probe.props.list, new Intl.ListFormat('de-DE').format(['Alpha', 'Beta', 'Gamma']));
  assert.equal(probe.props.fileSize, '1,5 MB');
  assert.match(probe.children.join(''), /12\.345 aktiv · 2 fehlgeschlagen/);

  await act(async () => {
    renderer.update(createElement(StatefulI18nHarness, {
      systemLocales: swissGermanLocales,
      systemScheme: 'dark',
    }));
  });
  probe = renderer.root.findByType('folio-i18n-probe');
  assert.equal(probe.props.locale, 'de');
  assert.equal(probe.props.localeTag, 'de-CH');
  assert.equal(probe.props.runtimeNumber, new Intl.NumberFormat('de-CH').format(12_345.6));
  assert.equal(
    probe.props.runtimeList,
    new Intl.ListFormat('de-CH').format(['Alpha', 'Beta', 'Gamma']),
  );

  await act(async () => {
    await probe.props.setAppearance('light');
    await probe.props.setLanguage('en');
  });
  probe = renderer.root.findByType('folio-i18n-probe');
  assert.equal(probe.props.appearance, 'light');
  assert.equal(probe.props.language, 'en');
  assert.equal(probe.props.colorScheme, 'light');
  assert.equal(probe.props.locale, 'en');

  await act(async () => {
    renderer.update(createElement(StatefulI18nHarness, {
      systemLocales: germanLocales,
      systemScheme: 'dark',
    }));
  });
  probe = renderer.root.findByType('folio-i18n-probe');
  assert.equal(probe.props.colorScheme, 'light');
  assert.equal(probe.props.locale, 'en');

  await act(async () => renderer.unmount());
});

test('a French system locale renders French copy and French formatting', async () => {
  let renderer;
  await act(async () => {
    renderer = create(createElement(StatefulI18nHarness, {
      systemLocales: frenchLocales,
      systemScheme: 'light',
    }));
  });

  const probe = renderer.root.findByType('folio-i18n-probe');
  assert.equal(probe.props.locale, 'fr');
  assert.equal(probe.props.localeTag, 'fr-FR');
  assert.equal(probe.props.navigationLabel, 'Bibliothèque');
  assert.equal(
    probe.props.runtimeDiagnostic,
    'Synchronisation échouée · aucun cache synchronisé pour l’instant',
  );
  assert.equal(probe.props.number, new Intl.NumberFormat('fr-FR').format(12_345.6));
  assert.equal(probe.props.list, new Intl.ListFormat('fr-FR').format(['Alpha', 'Beta', 'Gamma']));
  assert.equal(probe.props.fileSize, '1,5\u00a0Mo');
  assert.match(probe.props.documentDate, /^Aujourd’hui, /);

  await act(async () => renderer.unmount());
});

test('appearance resolution covers system, light, and dark rendering modes', () => {
  assert.equal(resolveColorScheme('system', 'dark'), 'dark');
  assert.equal(resolveColorScheme('system', null), 'light');
  assert.equal(resolveColorScheme('light', 'dark'), 'light');
  assert.equal(resolveColorScheme('dark', 'light'), 'dark');
});

test('stored appearance and language survive restart and corrupt values fail safe', () => {
  assert.deepEqual(parseStoredUiPreferences('{"appearance":"dark","language":"de"}'), {
    appearance: 'dark',
    language: 'de',
  });
  assert.deepEqual(parseStoredUiPreferences('{"appearance":"light","language":"fr"}'), {
    appearance: 'light',
    language: 'fr',
  });
  assert.deepEqual(parseStoredUiPreferences('{"appearance":"sepia","language":"it"}'), {
    appearance: 'system',
    language: 'system',
  });
  assert.deepEqual(parseStoredUiPreferences('{'), {
    appearance: 'system',
    language: 'system',
  });
});

function relativeLuminance(hex) {
  const channels = [1, 3, 5].map((index) => Number.parseInt(hex.slice(index, index + 2), 16) / 255);
  const [red, green, blue] = channels.map((value) => (
    value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
  ));
  return red * 0.2126 + green * 0.7152 + blue * 0.0722;
}

function contrast(left, right) {
  const [bright, dark] = [relativeLuminance(left), relativeLuminance(right)].sort((a, b) => b - a);
  return (bright + 0.05) / (dark + 0.05);
}

test('semantic accent surfaces retain WCAG AA text contrast in both themes', () => {
  for (const mode of ['light', 'dark']) {
    for (const accent of ['mint', 'apricot', 'lavender', 'sky', 'rose']) {
      assert.ok(
        contrast(themeHex[mode].ink, themeHex[mode][accent]) >= 4.5,
        `${mode} ink on ${accent} must retain 4.5:1 contrast`,
      );
    }
  }
});

test('bright lime actions retain a stable dark foreground in both themes', async () => {
  const homeSource = await readFile(new URL('../src/app/index.tsx', import.meta.url), 'utf8');
  const accentInk = '#111713';

  for (const mode of ['light', 'dark']) {
    assert.ok(
      contrast(accentInk, themeHex[mode].lime) >= 4.5,
      `${mode} on-accent text must retain 4.5:1 contrast on lime`,
    );
  }

  assert.match(homeSource, /inboxPillText:\s*\{\s*color: palette\.accentInk/);
  assert.match(homeSource, /onAccentTitle:\s*\{\s*color: palette\.accentInk/);
  assert.match(homeSource, /onAccentSubtitle:\s*\{\s*color: palette\.accentInk/);
  assert.match(homeSource, /<Sparkles color=\{palette\.accentInk\}/);
});

test('library header adapts before compact Android content can overflow', async () => {
  const documentsSource = await readFile(new URL('../src/app/documents.tsx', import.meta.url), 'utf8');

  assert.match(documentsSource, /const compactHeader = width < 600;/);
  assert.match(documentsSource, /style=\{\[styles\.header, compactHeader && styles\.headerCompact\]\}/);
  assert.match(documentsSource, /headerCompact:\s*\{[\s\S]*?flexDirection: 'column'/);
  assert.match(documentsSource, /headerToolsCompact:\s*\{[\s\S]*?justifyContent: 'flex-end'/);
  assert.match(documentsSource, /accessibilityLabel=\{t\('library\.searchLabel'\)\}\s*numberOfLines=\{1\}/);
  assert.match(documentsSource, /searchInput:\s*\{[\s\S]*?minWidth: 0/);
});

test('semantic application surfaces, statuses, and control boundaries retain AA contrast', () => {
  for (const mode of ['light', 'dark']) {
    for (const surface of ['canvas', 'paper', 'paperStrong']) {
      assert.ok(contrast(themeHex[mode].ink, themeHex[mode][surface]) >= 4.5);
    }
    for (const surface of ['canvas', 'paper']) {
      assert.ok(contrast(themeHex[mode].muted, themeHex[mode][surface]) >= 4.5);
    }
    assert.ok(contrast(themeHex[mode].faint, themeHex[mode].paper) >= 4.5);
    assert.ok(contrast(themeHex[mode].danger, themeHex[mode].dangerSurface) >= 4.5);
    assert.ok(contrast(themeHex[mode].limeDark, themeHex[mode].limeSurface) >= 4.5);
    assert.ok(
      contrast(themeHex[mode].lineStrong, themeHex[mode].paper) >= 3,
      `${mode} control boundary must retain 3:1 non-text contrast`,
    );
  }
});

test('Android semantic colors have exact light and night resources', async () => {
  const integrations = require('../plugins/withFolioPlatformIntegrations.js');
  const themeSource = await readFile(new URL('../src/constants/theme.ts', import.meta.url), 'utf8');
  assert.match(themeSource, /return PlatformColor\([\s\S]*'@color\/folio_light_'/);
  assert.match(themeSource, /androidSemanticColorCache = new WeakMap/);
  assert.match(themeSource, /export function createThemedStyleSheet<[\s\S]*const proxied = new Proxy\(created/);
  assert.match(themeSource, /export function useThemedStyles<[\s\S]*androidStyleSheetCache\.get\(styles\)\?\.\[colorScheme\]/);
  assert.doesNotMatch(themeSource, /color\.resource_paths\s*=/);
  assert.doesNotMatch(themeSource, /\?(?:android:)?attr\//);

  for (const mode of ['light', 'dark']) {
    const expected = Object.fromEntries(Object.entries(integrations.ANDROID_THEME_COLORS[mode])
      .map(([name, value]) => [name.replaceAll('_', ''), value]));
    const actual = Object.fromEntries([
      'canvas', 'paper', 'paperStrong', 'ink', 'inkSoft', 'muted', 'faint', 'line',
      'lineStrong', 'lime', 'limeSurface', 'limeDark', 'mint', 'apricot', 'lavender',
      'sky', 'rose', 'danger', 'dangerSurface', 'viewerSurface',
    ].map((name) => [name.replaceAll('_', '').toLocaleLowerCase(), themeHex[mode][name]]));
    assert.deepEqual(
      Object.fromEntries(Object.entries(expected).map(([name, value]) => [name.toLocaleLowerCase(), value])),
      actual,
    );
    const xml = integrations.createAndroidThemeColorsXml(integrations.ANDROID_THEME_COLORS[mode]);
    for (const [name, value] of Object.entries(integrations.ANDROID_THEME_COLORS[mode])) {
      assert.match(xml, new RegExp(`<color name="folio_${name}">${value}</color>`));
    }
  }
  const explicitXml = integrations.createAndroidThemeColorsXml(
    integrations.ANDROID_THEME_COLORS.light,
    integrations.ANDROID_THEME_COLORS,
  );
  assert.match(explicitXml, /<color name="folio_light_ink">#17231B<\/color>/);
  assert.match(explicitXml, /<color name="folio_dark_ink">#F4F1E9<\/color>/);
});

test('known Folio authentication errors localize while unknown server text stays unchanged', () => {
  setRuntimeLocale('de');
  assert.equal(
    presentAuthError(Object.assign(new Error('English implementation detail'), { code: 'otp-required' })),
    'Dieses Paperless-Konto benötigt einen Einmalcode.',
  );
  assert.equal(
    presentAuthError(Object.assign(new Error('English headless detail'), { code: 'headless-unavailable' })),
    'Dieser Paperless-Server unterstützt keine OIDC-Anmeldung für Apps. Verwende ein API-Token oder aktualisiere Paperless.',
  );
  assert.equal(presentAuthError(new Error('Paperless custom policy response')), 'Paperless custom policy response');
  setRuntimeLocale('en');
});

test('known Folio service diagnostics localize while Paperless text stays unchanged', () => {
  setRuntimeLocale('de');
  const diagnostics = [
    [
      'Paperless returned a malformed PDF preview.',
      'Paperless hat eine fehlerhafte PDF-Vorschau zurückgegeben.',
    ],
    [
      'The connection profile changed during upload reconciliation.',
      'Das Verbindungsprofil hat sich während des Upload-Abgleichs geändert.',
    ],
    [
      'The connection profile changed before the bulk operation started.',
      'Das Verbindungsprofil hat sich vor Beginn der Sammelaktion geändert.',
    ],
    [
      'The selected representation could not be downloaded.',
      'Die ausgewählte Darstellung konnte nicht geladen werden.',
    ],
    [
      'The system share sheet could not be opened.',
      'Das Teilen-Menü des Systems konnte nicht geöffnet werden.',
    ],
    [
      'Paperless is still processing this document. Pull to refresh in a moment.',
      'Paperless verarbeitet dieses Dokument noch. Aktualisiere die Ansicht in Kürze.',
    ],
    [
      'This document is still processing in Paperless. Wait until it is ready before making changes.',
      'Dieses Dokument wird noch in Paperless verarbeitet. Warte, bis es bereit ist, bevor du Änderungen vornimmst.',
    ],
    [
      'The active profile has no cached workspace for bulk reconciliation.',
      'Das aktive Profil hat keinen zwischengespeicherten Arbeitsbereich für den Sammelabgleich.',
    ],
  ];
  for (const [message, expected] of diagnostics) {
    assert.equal(presentRuntimeMessage(message), expected);
  }
  assert.equal(
    translate('de', 'fileActions.shareDialogTitle', { filename: 'Q3_report.pdf' }),
    'Q3_report.pdf teilen',
  );
  assert.equal(
    translate('de', 'fileActions.saveDialogTitle', { filename: 'Q3_report.pdf' }),
    'Q3_report.pdf speichern',
  );
  assert.equal(
    presentRuntimeMessage('Suggestion exceeds 128 characters.'),
    'Der Vorschlag überschreitet 128 Zeichen.',
  );
  assert.equal(
    presentRuntimeMessage('Parent tag 42 is not visible in this response.'),
    'Das übergeordnete Schlagwort 42 ist in dieser Antwort nicht sichtbar.',
  );
  assert.equal(
    presentRuntimeMessage('Correspondent suggestions 7, 9 are not visible to this account and cannot be accepted.'),
    'Vorschläge für Korrespondenzpartner 7, 9 sind für dieses Konto nicht sichtbar und können nicht akzeptiert werden.',
  );
  assert.equal(
    presentRuntimeMessage('The document download failed with status 403.'),
    'Der Dokumentdownload ist mit Status 403 fehlgeschlagen.',
  );
  assert.equal(
    presentRuntimeMessage('Document type name must be text.'),
    'Dokumenttypname muss Text enthalten.',
  );
  assert.equal(
    presentRuntimeMessage('This saved view uses unsupported Paperless rule 42; Folio refused to show broader results.'),
    'Diese gespeicherte Ansicht verwendet die nicht unterstützte Paperless-Regel 42; Folio hat es abgelehnt, umfassendere Ergebnisse anzuzeigen.',
  );
  assert.equal(
    presentRuntimeMessage('Paperless administrator-defined response'),
    'Paperless administrator-defined response',
  );
  setRuntimeLocale('en');
});

test('every registered Folio-owned diagnostic resolves through both complete catalogs', () => {
  assert.ok(Object.keys(folioDiagnosticKeys).length >= 100);
  for (const locale of ['en', 'de', 'fr']) {
    setRuntimeLocale(locale);
    for (const [diagnostic, key] of Object.entries(folioDiagnosticKeys)) {
      const expected = translate(locale, key);
      assert.ok(expected.trim(), `${locale} ${key} must not be empty`);
      assert.equal(
        presentRuntimeMessage(diagnostic),
        expected,
        `${locale} does not present ${key} through the active runtime catalog`,
      );
    }
  }
  setRuntimeLocale('en');
});

test('app-generated notification copy follows the active locale', () => {
  setRuntimeLocale('de');
  const notification = createNotificationContent({
    kind: 'inbox',
    profileId: 'profile-one',
    inboxCount: 12,
    issuedAt: '2026-08-02T10:00:00.000Z',
  }, 'document-title');
  assert.equal(notification.title, 'Eingang aktualisiert');
  assert.equal(notification.body, '12 Elemente in deinem Eingang.');
  setRuntimeLocale('en');
});

test('privacy-bounded iOS widget labels follow the active locale', () => {
  setRuntimeLocale('de');
  assert.deepEqual(createWidgetLabels(), {
    locked: 'Gesperrt',
    inbox: 'Eingang',
    openScan: 'Folio öffnen · Schnellscan',
    inboxItem: 'Eingangselement · Schnellscan',
    inboxItems: 'Eingangselemente · Schnellscan',
  });
  setRuntimeLocale('en');
});

test('Android widget resources have complete label parity in every locale', async () => {
  const paths = ['values', 'values-de', 'values-fr'].map((directory) =>
    new URL(`../modules/folio-platform/android/src/main/res/${directory}/folio_widget_strings.xml`, import.meta.url));
  const [english, german, french] = await Promise.all(paths.map((path) => readFile(path, 'utf8')));
  const names = (source) => [...source.matchAll(/<string name="([^"]+)"/g)].map((match) => match[1]).sort();
  assert.deepEqual(names(german), names(english));
  assert.deepEqual(names(french), names(english));
  assert.match(german, /Entsperren/);
  assert.match(german, /Schnellscan/);
  assert.match(french, /Déverrouiller/);
  assert.match(french, /Scan rapide/);
});

test('Android widget copy remains visible under large text and longer translations', async () => {
  const layout = await readFile(
    new URL('../modules/folio-platform/android/src/main/res/layout/folio_inbox_widget.xml', import.meta.url),
    'utf8',
  );
  for (const id of ['folio_widget_primary', 'folio_widget_secondary']) {
    const field = layout.match(new RegExp(`<TextView\\s+android:id="@\\+id/${id}"[\\s\\S]*?\\/>`))?.[0] ?? '';
    assert.match(field, /android:layout_width="match_parent"/);
    assert.match(field, /android:autoSizeTextType="uniform"/);
    assert.match(field, /android:maxLines="2"/);
    assert.doesNotMatch(field, /android:maxLines="1"/);
  }
  assert.match(layout, /android:id="@\+id\/folio_widget_inbox_action"/);
  assert.match(layout, /android:id="@\+id\/folio_widget_scan_action"/);
  assert.match(layout, /android:background="@drawable\/folio_widget_scan_background"/);
  assert.match(layout, /android:layout_height="52dp"/);
});

test('Android widget provides separate Inbox and Quick Scan actions', async () => {
  const provider = await readFile(
    new URL(
      '../modules/folio-platform/android/src/main/java/app/folio/platform/FolioInboxWidgetProvider.kt',
      import.meta.url,
    ),
    'utf8',
  );
  assert.match(provider, /WIDGET_INBOX_ROUTE = "folio-paperless:\/\/inbox"/);
  assert.match(provider, /WIDGET_QUICK_SCAN_ROUTE = "folio-paperless:\/\/scan"/);
  assert.match(
    provider,
    /setOnClickPendingIntent\(R\.id\.folio_widget_inbox_action, inboxIntent\)/,
  );
  assert.match(
    provider,
    /setOnClickPendingIntent\(R\.id\.folio_widget_scan_action, scanIntent\)/,
  );
});

test('settings storage rows present explicit actions instead of navigation affordances', async () => {
  const source = await readFile(new URL('../src/app/settings.tsx', import.meta.url), 'utf8');
  assert.match(source, /actionLabel=\{t\('settings\.clearCacheAction'\)\}/);
  assert.match(source, /actionLabel=\{t\('common\.remove'\)\}/);
  const storageAction = source.match(
    /function StorageAction[\s\S]*?function UpdateStatusTrailing/,
  )?.[0] ?? '';
  assert.match(storageAction, /accessibilityState=\{\{ busy: loading, disabled \}\}/);
  assert.match(storageAction, /styles\.storageActionAffordance/);
  assert.doesNotMatch(storageAction, /<ChevronRight/);
  assert.equal(en['settings.clearCacheAction'], 'Clear now');
  assert.equal(de['settings.clearCacheAction'], 'Jetzt leeren');
});

test('native shortcut and widget metadata have complete catalogs in every locale', async () => {
  const [english, german, french] = await Promise.all(
    ['en', 'de', 'fr'].map((locale) => readFile(
      new URL(`../assets/locales/${locale}.json`, import.meta.url),
      'utf8',
    ).then(JSON.parse)),
  );
  for (const platform of ['ios', 'android']) {
    assert.deepEqual(Object.keys(german[platform]).sort(), Object.keys(english[platform]).sort());
    assert.deepEqual(Object.keys(french[platform]).sort(), Object.keys(english[platform]).sort());
  }
  for (const catalog of [german, french]) {
    assert.deepEqual(
      Object.keys(catalog.ios['Localizable.strings']).sort(),
      Object.keys(english.ios['Localizable.strings']).sort(),
    );
  }
  const appConfig = JSON.parse(
    await readFile(new URL('../app.json', import.meta.url), 'utf8'),
  ).expo;
  // Android's launcher and Settings label resolve @string/app_name, so every
  // locale must translate it; iOS uses CFBundleDisplayName.
  assert.equal(english.android.app_name, appConfig.name);
  assert.equal(german.android.app_name, 'Folio für Paperless');
  assert.equal(french.android.app_name, 'Folio pour Paperless');
  for (const catalog of [english, german, french]) {
    assert.equal(catalog.android.app_name, catalog.ios.CFBundleDisplayName);
    assert.equal(catalog.android.app_name, catalog.android.CFBundleDisplayName);
  }
  // The local-network permission prompt is localized through InfoPlist.strings.
  assert.equal(
    english.ios.NSLocalNetworkUsageDescription,
    appConfig.ios.infoPlist.NSLocalNetworkUsageDescription,
  );
  assert.match(german.ios.NSLocalNetworkUsageDescription, /lokalen Netzwerk/);
  assert.match(french.ios.NSLocalNetworkUsageDescription, /réseau local/);
  assert.equal(french.android.folio_quick_scan_short, 'Scan rapide');
  assert.equal(french.ios['Localizable.strings'].folio_widget_display_name, 'Réception Folio');
  assert.equal(german.android.folio_quick_scan_short, 'Schnellscan');
  assert.equal(german.ios['Localizable.strings'].folio_search_long, 'Dokumente durchsuchen');
  assert.equal(german.ios['Localizable.strings'].folio_widget_display_name, 'Folio-Eingang');
  const integrations = require('../plugins/withFolioPlatformIntegrations.js');
  const appleStrings = integrations.createAppleStringsFile(
    german.ios['Localizable.strings'],
  );
  assert.match(appleStrings, /"folio_widget_display_name" = "Folio-Eingang";/);
  assert.match(appleStrings, /"folio_quick_scan_short" = "Schnellscan";/);
});

test('high-risk presentation paths do not regress to known hard-coded English copy', async () => {
  const paths = [
    '../src/app/intake.tsx',
    '../src/components/choice-sheet.tsx',
    '../src/components/document-pdf-merge-selection.tsx',
    '../src/components/library-filter-sheet.tsx',
    '../src/lib/platform-notifications.ts',
    '../src/context/update-context.tsx',
    '../src/context/app-context.tsx',
    '../src/lib/bulk-document-controller.ts',
    '../src/lib/document-platform-actions.ts',
    '../src/lib/paperless.ts',
  ];
  const sources = await Promise.all(paths.map((path) => readFile(new URL(path, import.meta.url), 'utf8')));
  const source = sources.join('\n');
  for (const literal of [
    ' · Inherited:',
    ' · Manual overrides:',
    "'Inbox tag'",
    "'Import complete'",
    "'Sync complete'",
    "'The update could not be completed. Try again.'",
    "'The connection profile changed during upload reconciliation.'",
    "'The connection profile changed before upload.'",
    "'The connection profile changed before task polling.'",
    "'The connection profile changed before the bulk operation started.'",
    "'The connection profile changed before the bulk retry.'",
    "'The selected representation could not be downloaded.'",
    "'The system share sheet could not be opened.'",
    "'Paperless is still processing this document. Pull to refresh in a moment.'",
    "'Paperless did not return a document thumbnail.'",
  ]) {
    assert.equal(source.includes(literal), false, `presentation source contains ${literal}`);
  }
});

test('human-facing counts and page numbers flow through the active locale formatter', async () => {
  const paths = [
    '../src/components/bulk-action-sheet.tsx',
    '../src/app/saved-views.tsx',
    '../src/app/paperless-metadata.tsx',
    '../src/components/document-card.tsx',
    '../src/components/saved-view-editor-sheet.tsx',
    '../src/app/inbox.tsx',
    '../src/components/document-pdf-page-editor.tsx',
  ];
  const source = (await Promise.all(
    paths.map((path) => readFile(new URL(path, import.meta.url), 'utf8')),
  )).join('\n');
  for (const unformatted of [
    'count: selection.selected',
    'count: result.succeeded.length',
    'count: result.pending.length',
    'count: result.failed.length',
    'count: result.skipped.length',
    'count: view.filterRules.length',
    'count: item.documentCount',
    'count: document.duplicateDocumentIds.length',
    'count: activeDocument.duplicateDocumentIds.length',
    'count: initialPresentation.displayFieldCount',
    'page: item.sourcePage',
    'document: outputDocument',
  ]) {
    assert.equal(source.includes(unformatted), false, `presentation source contains ${unformatted}`);
  }
  const germanCount = new Intl.NumberFormat('de').format(12_345);
  assert.equal(translate('de', 'bulk.selection', { count: germanCount }), '12.345 ausgewählt');
  assert.equal(
    translate('de', 'metadata.usageCount', { count: germanCount }),
    'Dieser Eintrag wird derzeit von 12.345 Dokumenten verwendet.',
  );
});

test('stored appearance and locale are the first visible provider render before splash hiding', async () => {
  let renderer;
  await act(async () => {
    renderer = create(createElement(StartupI18nHarness, {
      ready: false,
      settings: { appearance: 'system', language: 'system' },
    }));
  });
  assert.equal(renderer.toJSON(), null, 'pre-hydration application content must stay hidden');

  await act(async () => {
    renderer.update(createElement(StartupI18nHarness, {
      ready: true,
      settings: { appearance: 'dark', language: 'de' },
    }));
  });
  const firstVisibleProbe = renderer.root.findByType('folio-i18n-probe');
  assert.equal(firstVisibleProbe.props.colorScheme, 'dark');
  assert.equal(firstVisibleProbe.props.locale, 'de');
  assert.equal(firstVisibleProbe.props.navigationLabel, 'Bibliothek');
  assert.equal(
    firstVisibleProbe.props.runtimeDiagnostic,
    'Synchronisierung fehlgeschlagen · noch kein synchronisierter Cache',
  );
  await act(async () => renderer.unmount());

  const providerSource = await readFile(
    new URL('../src/context/ui-preferences-context.tsx', import.meta.url),
    'utf8',
  );
  const appSource = await readFile(new URL('../src/App.tsx', import.meta.url), 'utf8');
  const applyStoredAppearance = providerSource.indexOf('await applyNativeAppearance(stored)');
  const publishReadyPreferences = providerSource.indexOf(
    'setHydratedSettings(stored)',
    applyStoredAppearance,
  );
  assert.ok(applyStoredAppearance >= 0);
  assert.ok(publishReadyPreferences > applyStoredAppearance);
  assert.match(providerSource, /useState<UISettings \| null>\(loadInitialSettings\)/);
  assert.match(providerSource, /useLayoutEffect\(\(\) => \{[\s\S]*dataset\.folioTheme/);
  assert.match(appSource, /SplashScreen\.preventAutoHideAsync\(\)/);
  assert.match(appSource, /if \(ready\) SplashScreen\.hide\(\)/);
});

test('Android palette follows the resolved scheme without remounting the presentation tree', async () => {
  const setAppearance = async () => {};
  const setLanguage = async () => {};
  const child = createElement(NativeSchemeProbe);
  const renderProvider = (settings) => createElement(
    I18nRenderProvider,
    {
      ready: true,
      settings,
      setAppearance,
      setLanguage,
      systemLocales: englishLocales,
      systemScheme: 'dark',
    },
    child,
  );

  nativeSchemeProbeRenders = 0;
  let renderer;
  await act(async () => {
    renderer = create(renderProvider({ appearance: 'dark', language: 'system' }));
  });
  assert.equal(nativeSchemeProbeRenders, 1);
  assert.equal(renderer.root.findByType('folio-native-scheme-probe').props.colorScheme, 'dark');

  await act(async () => {
    renderer.update(renderProvider({ appearance: 'light', language: 'system' }));
  });
  assert.equal(nativeSchemeProbeRenders, 2);
  assert.equal(renderer.root.findByType('folio-native-scheme-probe').props.colorScheme, 'light');
  await act(async () => renderer.unmount());

  const appSource = await readFile(
    new URL('../src/App.tsx', import.meta.url),
    'utf8',
  );
  assert.doesNotMatch(appSource, /nativePaletteKey/);
  assert.doesNotMatch(appSource, /key=\{(?:colorScheme|nativePalette)/);
  assert.match(appSource, /pathname === '\/settings'[\s\S]*\? 'reactive'[\s\S]*<Screen key=\{`\$\{pathname\}:\$\{mountedScheme\}`\}/);
});

test('explicit appearance publishes before native work and restores on transition failure', async () => {
  const previous = { appearance: 'dark', language: 'system' };
  const next = { appearance: 'light', language: 'system' };
  const events = [];
  let resumePresentation;

  const transition = commitNativeAppearanceTransition({
    previous,
    next,
    applyNative: async (settings) => events.push(`apply:${settings.appearance}`),
    publish: (settings) => events.push(`publish:${settings.appearance}`),
    persist: async (settings) => events.push(`persist:${settings.appearance}`),
    yieldToPresentation: () => {
      events.push('yield:presentation');
      return new Promise((resolve) => {
        resumePresentation = resolve;
      });
    },
  });
  assert.deepEqual(events, ['publish:light', 'yield:presentation']);
  resumePresentation();
  await transition;
  assert.deepEqual(events, [
    'publish:light',
    'yield:presentation',
    'apply:light',
    'persist:light',
  ]);

  events.length = 0;
  const persistenceError = new Error('protected storage failed');
  await assert.rejects(
    commitNativeAppearanceTransition({
      previous,
      next,
      applyNative: async (settings) => events.push(`apply:${settings.appearance}`),
      publish: (settings) => events.push(`publish:${settings.appearance}`),
      persist: async (settings) => {
        events.push(`persist:${settings.appearance}`);
        throw persistenceError;
      },
    }),
    persistenceError,
  );
  assert.deepEqual(events, [
    'publish:light',
    'apply:light',
    'persist:light',
    'apply:dark',
    'publish:dark',
  ]);

  const providerSource = await readFile(
    new URL('../src/context/ui-preferences-context.tsx', import.meta.url),
    'utf8',
  );
  const themeSource = await readFile(
    new URL('../src/constants/theme.ts', import.meta.url),
    'utf8',
  );
  assert.ok(
    providerSource.indexOf('Appearance.setColorScheme(')
      < providerSource.indexOf('const colorScheme = resolveColorScheme('),
    'the native override must be applied before its resolved root background is selected',
  );
  assert.match(
    providerSource,
    /Appearance\.addChangeListener\([\s\S]*Appearance\.setColorScheme\(requestedScheme\)/,
    'Android must still await its configuration-change signal before resolving the transition',
  );
  assert.match(
    themeSource,
    /resource\.replace\('@color\/folio_', `@color\/folio_\$\{colorScheme\}_`\)/,
    'Android semantic colors must cache explicit resources without mutating frozen values',
  );
  assert.doesNotMatch(themeSource, /\.resource_paths\s*=/);
  assert.match(
    providerSource,
    /const colorScheme = resolveColorScheme[\s\S]*prepareAndroidSemanticColors\(colorScheme\)/,
    'the cache-buster must run before the presentation tree receives the resolved scheme',
  );
  assert.match(providerSource, /commitNativeAppearanceTransition\(\{[\s\S]*publish: setHydratedSettings/);
  assert.match(providerSource, /yieldToPresentation: yieldToPresentationFrame/);
});

test('file sizes use locale-aware decimal separators and units', () => {
  assert.equal(formatFileSizeForLocale(1.5 * 1024 * 1024, 'en'), '1.5 MB');
  assert.equal(formatFileSizeForLocale(1.5 * 1024 * 1024, 'de'), '1,5 MB');
  assert.equal(formatFileSizeForLocale(0, 'en-US'), '0 B');
  assert.equal(formatFileSizeForLocale(512, 'de-DE'), '512 B');
  // French uses octet symbols (o, Ko, Mo, Go) with a non-breaking space.
  assert.equal(formatFileSizeForLocale(1.5 * 1024 * 1024, 'fr'), '1,5\u00a0Mo');
  assert.equal(formatFileSizeForLocale(1.5 * 1024 * 1024, 'fr-CA'), '1,5\u00a0Mo');
  assert.equal(formatFileSizeForLocale(0, 'fr-FR'), '0\u00a0o');
  assert.equal(formatFileSizeForLocale(2048, 'fr-FR'), '2\u00a0Ko');
  assert.equal(formatFileSizeForLocale(3 * 1024 ** 3, 'fr-FR'), '3\u00a0Go');
  for (const key of ['appError.cacheLimitMin', 'intakeRuntime.overLimit']) {
    assert.match(en[key], / MB\b/);
    assert.match(de[key], / MB\b/);
    assert.match(fr[key], /\u00a0Mo\b/);
    assert.doesNotMatch(fr[key], /MB/);
  }
});

test('remote document details retain raw bytes for locale-aware file-size display', async () => {
  const paperlessSource = await readFile(
    new URL('../src/lib/paperless.ts', import.meta.url),
    'utf8',
  );
  const detailSource = await readFile(
    new URL('../src/app/document/[id].tsx', import.meta.url),
    'utf8',
  );
  assert.match(paperlessSource, /\.\.\.\(fileSizeBytes \? \{ fileSizeBytes \} : \{\}\)/);
  assert.match(detailSource, /formatFileSize\(document\.fileSizeBytes\)/);
});

test('Expo config declares automatic appearance, native locales, and incoming share support', async () => {
  const staticConfig = JSON.parse(await readFile(new URL('../app.json', import.meta.url), 'utf8')).expo;
  const dynamicConfig = require('../app.config.js')();
  const pluginNames = dynamicConfig.plugins.map((plugin) => Array.isArray(plugin) ? plugin[0] : plugin);
  const sharing = dynamicConfig.plugins.find(
    (plugin) => Array.isArray(plugin) && plugin[0] === 'expo-sharing',
  );
  const splash = dynamicConfig.plugins.find(
    (plugin) => Array.isArray(plugin) && plugin[0] === 'expo-splash-screen',
  );
  const widgets = dynamicConfig.plugins.find(
    (plugin) => Array.isArray(plugin) && plugin[0] === 'expo-widgets',
  );

  assert.equal(staticConfig.userInterfaceStyle, 'automatic');
  assert.equal(staticConfig.ios.infoPlist.CFBundleAllowMixedLocalizations, true);
  assert.deepEqual(Object.keys(staticConfig.locales).sort(), ['de', 'en', 'fr']);
  const localization = dynamicConfig.plugins.find(
    (plugin) => Array.isArray(plugin) && plugin[0] === 'expo-localization',
  );
  assert.deepEqual(localization[1].supportedLocales.ios, ['en', 'de', 'fr']);
  assert.deepEqual(localization[1].supportedLocales.android, ['en', 'de', 'fr']);
  assert.ok(pluginNames.includes('expo-localization'));
  assert.ok(pluginNames.includes('expo-system-ui'));
  assert.ok(pluginNames.includes('expo-sqlite'));
  assert.ok(pluginNames.includes('expo-background-task'));
  assert.ok(pluginNames.includes('expo-widgets'));
  // A theme-neutral dark brand splash avoids a light launch frame when the
  // saved Folio override is Dark but the OS itself is Light. React content is
  // still withheld until the exact persisted theme has been restored.
  assert.equal(splash[1].backgroundColor, themeHex.dark.canvas);
  assert.equal(splash[1].dark.backgroundColor, themeHex.dark.canvas);
  assert.equal(sharing[1].ios.activationRule.supportsFileWithMaxCount, 20);
  assert.equal(sharing[1].ios.activationRule.supportsImageWithMaxCount, 20);
  assert.equal(sharing[1].ios.activationRule.supportsText, true);
  assert.deepEqual(sharing[1].android.singleShareMimeTypes, sharing[1].android.multipleShareMimeTypes);
  assert.ok(sharing[1].android.singleShareMimeTypes.includes('text/plain'));
  assert.equal(widgets[1].widgets[0].displayName, 'folio_widget_display_name');
  assert.equal(widgets[1].widgets[0].description, 'folio_widget_description');
});

test('tag bulk validation names the action in the active language instead of a raw mode', async () => {
  const documentsSource = await readFile(new URL('../src/app/documents.tsx', import.meta.url), 'utf8');
  assert.doesNotMatch(documentsSource, /\{ mode: request\.mode \}/);
  assert.match(
    documentsSource,
    /t\(request\.mode === 'remove' \? 'library\.chooseTagRemove' : 'library\.chooseTagAdd'\)/,
  );
  assert.equal(en['library.chooseTagAdd'], 'Choose at least one tag to add.');
  assert.equal(en['library.chooseTagRemove'], 'Choose at least one tag to remove.');
  for (const catalog of [en, de, fr]) {
    for (const key of ['library.chooseTagAdd', 'library.chooseTagRemove']) {
      assert.doesNotMatch(catalog[key], /\{\{mode\}\}|\badd\b.*\bremove\b/);
    }
  }
  assert.equal(fr['library.chooseTagAdd'], 'Choisissez au moins une étiquette à ajouter.');
  assert.equal(fr['library.chooseTagRemove'], 'Choisissez au moins une étiquette à retirer.');
});

test('French count and noun templates read correctly for every interpolated value', () => {
  // Counts arrive pre-formatted, so French copy uses number-neutral phrasing
  // instead of a plural adjective that would be wrong for a single item.
  for (const key of [
    'library.selectedCount',
    'library.shownCount',
    'library.shownHidden',
    'library.shownSearching',
    'library.eligibleShort',
    'bulk.selection',
    'bulk.selectionHidden',
    'bulk.succeeded',
    'bulk.skipped',
    'filter.selected',
    'choice.selected',
    'choice.applySelected',
    'inbox.remaining',
    'document.duplicateCount',
    'document.duplicatesBadge',
  ]) {
    assert.doesNotMatch(
      fr[key],
      /sélectionnés|affichés|masqués|éligibles|réussis|ignorés|restants|doublons/iu,
      `${key} pluralizes its count: ${fr[key]}`,
    );
  }
  assert.equal(translate('fr', 'library.oneSelected'), 'Sélection : 1');
  // Gendered or article-less templates no longer depend on the noun inserted.
  assert.doesNotMatch(fr['catalogEditor.newTitle'], /^Nouveau /);
  assert.doesNotMatch(fr['metadata.resourceLoadError'], /chargés/);
  for (const key of [
    'taskRuntime.pdfUncorrelated',
    'taskRuntime.pdfAccepted',
    'taskRuntime.bulkAccepted',
  ]) {
    assert.match(fr[key], /^L’opération « \{\{operation\}\} » a été acceptée/);
  }
  for (const key of ['fileActions.downloadBeforeOffline', 'fileActions.removedOffline']) {
    assert.match(fr[key], /eprésentation « \{\{representation\}\} »/);
  }
  assert.equal(
    fr['syncStatus.offlineLastSuccess'],
    'Hors ligne · dernière synchronisation réussie le {{time}}',
  );
  assert.match(fr['savedViews.emptyCopy'], /Bibliothèque/);
  assert.match(fr['savedViews.introCopy'], /Bibliothèque/);
});

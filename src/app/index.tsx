import * as DocumentPicker from 'expo-document-picker';
import { ArrowRight, CheckCircle2, FileUp, Inbox, ListChecks, Search, X } from 'lucide-react-native';
import { useMemo, useState } from 'react';
import { ActivityIndicator, Text, TextInput, View } from 'react-native';

import { AppShell } from '@/components/app-shell';
import { MotionPressable as Pressable, hapticFeedback } from '@/components/motion';
import { DocumentCard } from '@/components/document-card';
import { FolioLogo } from '@/components/folio-logo';
import { DemoModeBanner } from '@/components/demo-mode-banner';
import { summarizeBatch } from '@/lib/task-policy';
import { SectionHeading } from '@/components/section-heading';
import { createThemedStyleSheet, fonts, palette, radii } from '@/constants/theme';
import { useApp } from '@/context/app-context';
import { useI18n } from '@/context/ui-preferences-context';
import { presentRuntimeError } from '@/i18n/error-presentation';
import { sortLibraryDocuments } from '@/lib/library-filters';
import { reviewableCount } from '@/lib/inbox-queue';
import { useRouter } from '@/lib/router';
import { presentSyncStatus, type SyncStatusTone } from '@/lib/sync-status-presentation';

function syncToneColor(tone: SyncStatusTone) {
  if (tone === 'success') return palette.limeDark;
  if (tone === 'progress') return palette.inkSoft;
  if (tone === 'warning') return palette.apricot;
  if (tone === 'danger') return palette.danger;
  return palette.faint;
}

export default function HomeScreen() {
  const { activeProfile } = useApp();
  return <WorkspaceHome key={activeProfile?.id ?? 'demo'} />;
}

function WorkspaceHome() {
  const router = useRouter();
  const { t, formatDate, formatNumber } = useI18n();
  const {
    activeProfile,
    documents,
    totalDocuments,
    inboxDocuments,
    profileConfigured,
    isSyncing,
    lastSynced,
    syncState,
    online,
    refresh,
    importDocuments,
    prepareDocuments,
    connectionError,
    tasks,
  } = useApp();
  const [query, setQuery] = useState('');
  const [isImporting, setIsImporting] = useState(false);
  const [importError, setImportError] = useState<string | null>(null);
  const syncStatus = presentSyncStatus({
    connected: profileConfigured,
    lastSynced,
    online,
    syncState,
  });
  const syncStatusText = t(
    syncStatus.messageKey,
    syncStatus.lastSuccessfulSyncAt
      ? { time: formatDate(syncStatus.lastSuccessfulSyncAt, { dateStyle: 'short', timeStyle: 'short' }) }
      : undefined,
  );

  async function pickDocument() {
    if (isImporting) return;
    setImportError(null);
    setIsImporting(true);
    try {
      const result = await DocumentPicker.getDocumentAsync({
        copyToCacheDirectory: true,
        multiple: true,
        type: ['application/pdf', 'image/*', 'text/*'],
      });
      if (result.canceled) return;
      const files = result.assets.map((file) => ({
        uri: file.uri,
        name: file.name,
        mimeType: file.mimeType,
        size: file.size,
      }));
      const intake = profileConfigured
        ? await prepareDocuments(files, 'picker')
        : await importDocuments(files, { source: 'picker' });
      await hapticFeedback('confirm');
      if (profileConfigured && intake.batchId) {
        router.push({ pathname: '/intake', params: { batchId: intake.batchId } });
      } else {
        router.push('/inbox');
      }
    } catch (error) {
      setImportError(presentRuntimeError(error, t('home.importError')));
      await hapticFeedback('error');
    } finally {
      setIsImporting(false);
    }
  }

  function openLibrary(q = '') {
    router.push({ pathname: '/documents', params: { q } });
  }

  const { active, failed } = summarizeBatch(tasks);
  const taskSummary = t('home.taskCenterSummary', {
    active: formatNumber(active), failed: formatNumber(failed),
  });
  const hasInbox = inboxDocuments.length > 0;
  const count = reviewableCount(inboxDocuments);
  const inboxTitle = !hasInbox ? t('home.inboxClear')
    : count === 0 ? t(inboxDocuments.some((item) => item.processingError) ? 'inbox.processingIssue' : 'inbox.processing')
    : count === 1 ? t('home.inboxOne') : t('home.inboxMany', { count: formatNumber(count) });
  const recentDocuments = useMemo(
    () => sortLibraryDocuments(documents, 'added-desc').slice(0, 6),
    [documents],
  );
  const libraryCount = profileConfigured ? totalDocuments : documents.length;

  return (
    <AppShell showDemoBanner={false} onRefresh={() => void refresh().catch(() => {})} refreshing={isSyncing}>
      <View style={styles.topbar}>
        <FolioLogo size={34} />
        <Text accessibilityRole="header" style={styles.brand}>Folio</Text>
        <Pressable
          accessibilityLabel={t('home.taskCenter')}
          accessibilityValue={{ text: taskSummary }}
          onPress={() => router.push('/tasks')}
          style={styles.tool}>
          <ListChecks color={palette.ink} size={23} />
          {!!(active || failed) && <View style={[styles.dot, failed > 0 && styles.failed]} />}
        </Pressable>
        <Pressable
          accessibilityLabel={t('home.importFile')}
          accessibilityState={{ busy: isImporting, disabled: isImporting }}
          disabled={isImporting}
          onPress={pickDocument}
          style={styles.import}>
          {isImporting ? <ActivityIndicator color={palette.limeDark} /> : <FileUp color={palette.limeDark} size={18} />}
          <Text style={styles.link}>{t('home.importFile')}</Text>
        </Pressable>
      </View>

      {!profileConfigured ? <DemoModeBanner /> : (
        <Pressable
          accessibilityHint={t('home.openSettings')}
          onPress={() => router.push('/settings')}
          style={styles.profile}>
          <View style={[styles.syncDot, { backgroundColor: syncToneColor(syncStatus.tone) }]} />
          <Text style={styles.profileName} numberOfLines={1}>{activeProfile?.displayName}</Text>
          <Text style={styles.syncText} accessibilityLiveRegion="polite">{syncStatusText}</Text>
        </Pressable>
      )}

      <View style={styles.search}>
        <Search color={palette.muted} size={20} />
        <TextInput
          accessibilityLabel={t('home.searchLabel')}
          autoCapitalize="none"
          autoCorrect={false}
          onChangeText={setQuery}
          onSubmitEditing={() => openLibrary(query.trim())}
          placeholder={t('home.searchPlaceholder')}
          placeholderTextColor={palette.faint}
          returnKeyType="search"
          style={styles.searchInput}
          value={query}
        />
        {!!query && (
          <Pressable accessibilityLabel={t('library.clearSearch')} onPress={() => setQuery('')} style={styles.tool}>
            <X size={18} color={palette.muted} />
          </Pressable>
        )}
      </View>
      {!!(importError || (profileConfigured && connectionError)) && (
        <Text accessibilityRole="alert" style={styles.error}>{importError || connectionError}</Text>
      )}

      <Pressable
        onPress={() => hasInbox ? router.push({ pathname: '/inbox', params: { review: '1' } }) : openLibrary()}
        style={styles.inbox}>
        <View style={styles.icon}>
          {hasInbox ? <Inbox color={palette.limeDark} size={23} /> : <CheckCircle2 color={palette.limeDark} size={23} />}
        </View>
        <View style={styles.inboxCopy}>
          <Text style={styles.inboxTitle}>{inboxTitle}</Text>
          <Text style={styles.link}>{t(count ? 'home.reviewNow' : hasInbox ? 'home.openInbox' : 'home.seeArchive')}</Text>
        </View>
        <ArrowRight color={palette.limeDark} size={20} />
      </Pressable>

      {!!(active || failed) && (
        <Pressable onPress={() => router.push('/tasks')} style={styles.taskRow}>
          <ListChecks size={18} color={failed ? palette.danger : palette.muted} />
          <Text style={styles.taskLabel}>{t('home.taskCenter')}</Text>
          <Text style={[styles.syncText, failed > 0 && styles.issue]}>{taskSummary}</Text>
        </Pressable>
      )}
      <SectionHeading
        title={t('home.recentlyAdded')}
        action={
          <Pressable style={styles.seeAll} onPress={() => openLibrary()}>
            <Text style={styles.link}>{t('home.seeAll')}</Text>
          </Pressable>
        }
      />
      {documents.length ? (
        <>
          {recentDocuments.map((document) => <DocumentCard document={document} key={document.id} />)}
          <Text style={styles.total}>
            {libraryCount === 1 ? t('library.countOne') : formatNumber(libraryCount) + ' ' + t(profileConfigured ? 'home.libraryDocuments' : 'home.sampleDocuments')}
          </Text>
        </>
      ) : (
        <Pressable style={styles.empty} onPress={() => router.push('/scan')}>
          <Text style={styles.link}>{t('inbox.scanNew')}</Text>
        </Pressable>
      )}
    </AppShell>
  );
}

const styles = createThemedStyleSheet({
  topbar: { flexDirection: 'row', alignItems: 'center', gap: 9, minHeight: 48 },
  brand: { flex: 1, color: palette.ink, fontFamily: fonts.sans, fontSize: 29, fontWeight: '700', letterSpacing: -1 },
  tool: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  import: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7, minHeight: 44, maxWidth: '46%' },
  link: { color: palette.limeDark, fontSize: 14, fontWeight: '600', flexShrink: 1 },
  dot: { position: 'absolute', top: 7, right: 6, width: 10, height: 10, borderRadius: 5, backgroundColor: palette.limeDark, borderWidth: 1, borderColor: palette.canvas },
  failed: { backgroundColor: palette.danger },
  profile: { flexDirection: 'row', gap: 7, minHeight: 44, alignItems: 'center' },
  profileName: { color: palette.inkSoft, fontWeight: '600', fontSize: 13, maxWidth: '40%' },
  syncDot: { width: 7, height: 7, borderRadius: 4 },
  syncText: { flexShrink: 1, color: palette.muted, fontSize: 12 },
  search: { minHeight: 50, paddingLeft: 15, paddingRight: 6, flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: palette.paper, borderRadius: radii.md, borderColor: palette.line, borderWidth: 1 },
  searchInput: { flex: 1, minWidth: 0, fontSize: 16, minHeight: 46, color: palette.ink },
  error: { marginTop: 12, fontSize: 14, color: palette.danger, lineHeight: 20 },
  inbox: { marginTop: 16, marginBottom: 14, padding: 16, minHeight: 84, gap: 13, flexDirection: 'row', alignItems: 'center', backgroundColor: palette.limeSurface, borderRadius: radii.lg },
  icon: { width: 42, height: 42, alignItems: 'center', justifyContent: 'center', backgroundColor: palette.paper, borderRadius: radii.md },
  inboxCopy: { flex: 1, gap: 4 },
  inboxTitle: { fontSize: 16, fontWeight: '600', color: palette.ink, lineHeight: 21 },
  taskRow: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 46, marginBottom: 6 },
  taskLabel: { flex: 1, fontSize: 14, fontWeight: '600', color: palette.ink },
  issue: { color: palette.danger },
  seeAll: { minHeight: 44, justifyContent: 'center' },
  total: { marginTop: 18, textAlign: 'center', color: palette.muted, fontSize: 13 },
  empty: { paddingVertical: 28, alignItems: 'center' },
});

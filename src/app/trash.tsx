import { RefreshCw, RotateCcw, Trash2 } from 'lucide-react-native';
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ScreenHeader } from '@/components/screen-header';
import { AppShell } from '@/components/app-shell';
import { MotionPressable as Pressable, animateLayout, hapticFeedback } from '@/components/motion';
import { PaperThumbnail } from '@/components/paper-thumbnail';
import { createThemedStyleSheet, fonts, palette, radii } from '@/constants/theme';
import { useApp } from '@/context/app-context';
import { useI18n } from '@/context/ui-preferences-context';
import { presentRuntimeError } from '@/i18n/error-presentation';
import { useRouter } from '@/lib/router';
import { DocumentItem } from '@/types/document';

export default function TrashScreen() {
  const { activeProfile, credentials } = useApp();
  return <TrashContent key={activeProfile?.id ?? credentials?.profileId ?? 'no-profile'} />;
}

function TrashContent() {
  const router = useRouter();
  const { t, formatDate, formatNumber } = useI18n();
  const { connected, loadTrash, restoreTrash, emptyTrash } = useApp();
  const [documents, setDocuments] = useState<DocumentItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const reload = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const result = await loadTrash();
      setDocuments(result.documents);
    } catch (nextError) {
      setError(presentRuntimeError(nextError, t('trash.loadError')));
      await hapticFeedback('error');
    } finally {
      setLoading(false);
    }
  }, [loadTrash, t]);

  useEffect(() => {
    const timer = setTimeout(() => void reload(), 0);
    return () => clearTimeout(timer);
  }, [reload]);

  async function restore(document: DocumentItem) {
    setBusyId(document.id);
    setError(null);
    try {
      await restoreTrash([document.id]);
      animateLayout();
      setDocuments((current) => current.filter((item) => item.id !== document.id));
      await hapticFeedback('confirm');
    } catch (nextError) {
      setError(presentRuntimeError(nextError, t('trash.restoreError')));
      await hapticFeedback('error');
    } finally {
      setBusyId(null);
    }
  }

  function confirmEmpty(ids?: string[]) {
    const count = ids?.length || documents.length;
    Alert.alert(
      count === 1 ? t('trash.deleteOneTitle') : t('trash.deleteManyTitle', { count: formatNumber(count) }),
      t('trash.deleteBody'),
      [
        { text: t('common.cancel'), style: 'cancel' },
        {
          text: t('trash.deleteForever'),
          style: 'destructive',
          onPress: () => {
            setBusyId(ids?.[0] || 'all');
            emptyTrash(ids)
              .then(async () => {
                animateLayout();
                setDocuments((current) => ids
                  ? current.filter((item) => !ids.includes(item.id))
                  : []);
                await hapticFeedback('warning');
              })
              .catch(async (nextError) => {
                setError(presentRuntimeError(nextError, t('trash.emptyError')));
                await hapticFeedback('error');
              })
              .finally(() => setBusyId(null));
          },
        },
      ],
    );
  }

  return (
    <View style={styles.root}>
      <SafeAreaView edges={['top']} style={styles.safe}>
        <ScreenHeader title={t('trash.recentlyDeleted')} backLabel={t('trash.goBack')} onBack={router.back}>
          <Pressable accessibilityLabel={t('trash.refresh')} disabled={loading || !!busyId} onPress={reload} style={styles.headerButton}>
            <RefreshCw color={palette.ink} size={19} />
          </Pressable>
      </ScreenHeader>
      </SafeAreaView>

      <AppShell contentStyle={styles.content} safeTop={false} showNav={false} showDemoBanner={false}>
        {connected && !!documents.length && <Text style={styles.copy}>{t('trash.intro')}</Text>}
        {!connected ? (
          <View style={styles.empty}>
            <Trash2 color={palette.ink} size={28} />
            <Text style={styles.emptyTitle}>{t('trash.needsServer')}</Text>
            <Text style={styles.emptyCopy}>{t('trash.connectServer')}</Text>
          </View>
        ) : loading ? (
          <View style={styles.loading}>
            <ActivityIndicator color={palette.ink} />
            <Text style={styles.loadingText}>{t('trash.checking')}</Text>
          </View>
        ) : documents.length ? (
          <>
            <View style={styles.summary}>
              <Text style={styles.summaryText}>
                {documents.length === 1
                  ? t('trash.summaryOne')
                  : t('trash.summaryMany', { count: formatNumber(documents.length) })}
              </Text>
              <Pressable disabled={!!busyId} style={styles.emptyButton} haptic="warning" onPress={() => confirmEmpty()}>
                <Text style={styles.emptyAll}>{t('trash.empty')}</Text>
              </Pressable>
            </View>
            <View style={styles.list}>
              {documents.map((document) => (
                <View key={document.id} style={styles.documentRow}>
                  <PaperThumbnail document={document} width={58} />
                  <View style={styles.documentCopy}>
                    <Text numberOfLines={2} style={styles.documentTitle}>{document.title}</Text>
                    <Text numberOfLines={1} style={styles.documentMeta}>
                      {document.correspondent} · {document.deletedAt
                        ? formatDate(document.deletedAt)
                        : t('trash.recentlyDeleted')}
                    </Text>
                    <View style={styles.actions}>
                      <Pressable
                        disabled={!!busyId}
                        haptic="confirm"
                        onPress={() => restore(document)}
                        style={styles.restoreButton}>
                        {busyId === document.id
                          ? <ActivityIndicator color={palette.accentInk} size="small" />
                          : <RotateCcw color={palette.accentInk} size={15} />}
                        <Text style={styles.restoreText}>{t('trash.restore')}</Text>
                      </Pressable>
                      <Pressable
                        disabled={!!busyId}
                        haptic="warning"
                        onPress={() => confirmEmpty([document.id])}
                        style={styles.eraseButton}>
                        <Trash2 color={palette.danger} size={15} />
                        <Text style={styles.eraseText}>{t('trash.erase')}</Text>
                      </Pressable>
                    </View>
                  </View>
                </View>
              ))}
            </View>
          </>
        ) : (
          <View style={styles.empty}>
            <Trash2 color={palette.ink} size={28} />
            <Text style={styles.emptyTitle}>{t('trash.nothing')}</Text>
            <Text style={styles.emptyCopy}>{t('trash.nothingCopy')}</Text>
          </View>
        )}

        {!!error && <Text accessibilityLiveRegion="polite" style={styles.error}>{error}</Text>}
      </AppShell>
    </View>
  );
}

const styles = createThemedStyleSheet({
  root: { flex: 1, backgroundColor: palette.canvas },
  safe: { backgroundColor: palette.canvas },
  headerButton: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  content: { paddingTop: 14 },
  copy: { marginBottom: 14, color: palette.muted, fontFamily: fonts.sans, fontSize: 13, lineHeight: 20, marginTop: 6 },
  summary: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 11 },
  summaryText: { color: palette.muted, fontFamily: fonts.sans, fontSize: 13, fontWeight: '700' },
  emptyButton: { minHeight: 44, justifyContent: 'center' },
  emptyAll: { color: palette.danger, fontFamily: fonts.sans, fontSize: 13, fontWeight: '600' },
  list: { gap: 9 },
  documentRow: { flexDirection: 'row', gap: 13, paddingVertical: 13, borderBottomWidth: 1, borderBottomColor: palette.line },
  documentCopy: { flex: 1, minWidth: 0 },
  documentTitle: { color: palette.ink, fontFamily: fonts.sans, fontSize: 17, lineHeight: 21, fontWeight: '600' },
  documentMeta: { color: palette.muted, fontFamily: fonts.sans, fontSize: 13, marginTop: 4 },
  actions: { flexWrap: 'wrap', flexDirection: 'row', gap: 7, marginTop: 11 },
  restoreButton: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 11, borderRadius: radii.sm, backgroundColor: palette.lime },
  restoreText: { color: palette.accentInk, fontFamily: fonts.sans, fontSize: 13, fontWeight: '600' },
  eraseButton: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 11, borderRadius: radii.sm, backgroundColor: palette.rose },
  eraseText: { color: palette.danger, fontFamily: fonts.sans, fontSize: 13, fontWeight: '600' },
  empty: { alignItems: 'center', paddingHorizontal: 30, paddingVertical: 52 },
  emptyTitle: { color: palette.ink, fontFamily: fonts.sans, fontSize: 23, fontWeight: '600', marginTop: 13 },
  emptyCopy: { maxWidth: 300, color: palette.muted, fontFamily: fonts.sans, fontSize: 13, lineHeight: 18, textAlign: 'center', marginTop: 6 },
  loading: { alignItems: 'center', paddingVertical: 56 },
  loadingText: { color: palette.muted, fontFamily: fonts.sans, fontSize: 13, marginTop: 11 },
  error: { color: palette.danger, fontFamily: fonts.sans, fontSize: 13, lineHeight: 16, marginTop: 14 },
});

import { Check, CheckCircle2, ChevronRight, CircleAlert, Clock3 } from 'lucide-react-native';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, FlatList, Text, View } from 'react-native';

import { useTabScrollToTop } from '@/components/tab-scroll';
import { AppShell } from '@/components/app-shell';
import { DemoModeBanner } from '@/components/demo-mode-banner';
import { DocumentCard } from '@/components/document-card';
import { DocumentThumbnail } from '@/components/document-thumbnail';
import { MotionPressable as Pressable, animateLayout, hapticFeedback } from '@/components/motion';
import { bottomNavHeight, createThemedStyleSheet, maxContentWidth, palette, radii } from '@/constants/theme';
import { useApp } from '@/context/app-context';
import { useI18n } from '@/context/ui-preferences-context';
import { presentRuntimeError } from '@/i18n/error-presentation';
import { isPendingDocument } from '@/lib/document-routing';
import { reviewQueue } from '@/lib/inbox-queue';
import { useNavigationRoute, useRouter } from '@/lib/router';
import type { DocumentItem } from '@/types/document';

export default function InboxScreen() {
  const { activeProfile } = useApp();
  return <ReviewInbox key={activeProfile?.id ?? 'demo'} />;
}

function ReviewInbox() {
  const router = useRouter();
  const route = useNavigationRoute();
  const list = useRef<FlatList<DocumentItem>>(null);
  const lastReview = useRef<number | null>(null);
  useTabScrollToTop((animated) => list.current?.scrollToOffset({ offset: 0, animated }));

  // Review now opens the current document. Switching tabs or returning from
  // document details should preserve the position in Up next.
  useEffect(() => {
    if (route.pathname !== '/inbox' || !route.params.review || route.key === lastReview.current) return;
    lastReview.current = route.key;
    list.current?.scrollToOffset({ offset: 0, animated: false });
  }, [route]);
  const { t, formatNumber, formatDocumentDate } = useI18n();
  const { profileConfigured, inboxDocuments, approveDocument, isSyncing, refresh } = useApp();
  const [notice, setNotice] = useState<{ message: string; error?: boolean } | null>(null);
  const [filing, setFiling] = useState(false);
  const busy = useRef(false);
  const [deferred, setDeferred] = useState<string[]>([]);
  const [document, ...upNext] = reviewQueue(inboxDocuments, deferred);
  const pending = document && isPendingDocument(document);
  const target = { pathname: '/document/[id]' as const, params: { id: document?.id, from: 'inbox' } };

  useEffect(() => {
    if (!notice || notice.error) return;
    const timer = setTimeout(() => setNotice(null), 3000);
    return () => clearTimeout(timer);
  }, [notice]);

  async function approve() {
    if (!document || pending || document.canEdit === false || busy.current) return;
    busy.current = true;
    setFiling(true);
    setNotice(null);
    try {
      await approveDocument(document.id);
      setDeferred((ids) => ids.filter((id) => id !== document.id));
      setNotice({ message: t('inbox.filed', { title: document.title }) });
      await hapticFeedback('confirm');
    } catch (error) {
      setNotice({ message: presentRuntimeError(error, t('inbox.fileError')), error: true });
      await hapticFeedback('error');
    } finally {
      busy.current = false;
      setFiling(false);
    }
  }

  function defer() {
    if (!document || !upNext.length || busy.current) return;
    animateLayout();
    setDeferred((ids) => [...ids.filter((id) => id !== document.id), document.id]);
    setNotice({ message: t('inbox.deferred', { title: document.title }) });
  }

  const header = (
    <>
      <View style={styles.header}>
        <Text accessibilityRole="header" style={styles.title}>{t('inbox.title')}</Text>
        {!!document && (
          <Text accessibilityLiveRegion="polite" style={styles.remaining}>
            {t('inbox.remaining', { count: formatNumber(inboxDocuments.length) })}
          </Text>
        )}
      </View>
      {!profileConfigured && <DemoModeBanner />}

      {document ? (
        <>
          <View style={styles.review}>
            <Pressable
              accessibilityHint={t(document.processingError ? 'inbox.problemHint' : pending ? 'inbox.processingHint' : 'inbox.openHint')}
              accessibilityLabel={t(pending ? 'inbox.viewProcessing' : 'document.open', { title: document.title })}
              onPressIn={() => router.preload(target)}
              onPress={() => router.push(target)}
              style={styles.preview}>
              <DocumentThumbnail document={document} width={78} />
              <View style={styles.copy}>
                <Text style={styles.documentTitle} numberOfLines={3}>{document.title}</Text>
                <Text style={styles.meta}>{formatDocumentDate(document.created)} · {t('library.pagesShort', { count: formatNumber(document.pageCount) })}</Text>
                {!!document.duplicateDocumentIds?.length && (
                  <Text style={styles.alert}>{t('document.duplicatesBadge', { count: formatNumber(document.duplicateDocumentIds.length) })}</Text>
                )}
              </View>
              <ChevronRight size={18} color={palette.muted} />
            </Pressable>
            {!!document.excerpt && <Text style={styles.excerpt} numberOfLines={3}>{document.excerpt}</Text>}
            <View style={styles.metadata}>
              <MetadataRow label={t('inbox.from')} value={document.correspondent} />
              <MetadataRow label={t('inbox.type')} value={document.documentType} />
              <MetadataRow label={t('inbox.tags')} value={document.tags.join(', ') || t('inbox.noTags')} />
            </View>
            {!!document.suggestion && <Text style={styles.suggestion}>{document.suggestion}</Text>}
            <View style={styles.actions}>
              {!!upNext.length && (
                <Pressable disabled={filing} accessibilityLabel={t('inbox.reviewLater', { title: document.title })} onPress={defer} style={styles.later}>
                  <Clock3 color={palette.inkSoft} size={17} />
                  <Text style={styles.laterText}>{t('inbox.later')}</Text>
                </Pressable>
              )}
              {!pending && document.canEdit === false ? (
                <Text style={styles.readOnly}>{t('metadata.readOnly')}</Text>
              ) : (
                <Pressable
                  accessibilityLabel={t(pending ? 'inbox.viewProcessing' : 'inbox.fileLabel', { title: document.title })}
                  accessibilityState={{ busy: filing, disabled: filing }}
                  disabled={filing}
                  onPress={pending ? () => router.push(target) : approve}
                  style={[styles.file, pending && styles.pending]}>
                  {filing ? <ActivityIndicator color={palette.accentInk} /> : pending ? (
                    <ChevronRight color={palette.ink} size={18} />
                  ) : <Check color={palette.accentInk} size={19} strokeWidth={2.4} />}
                  <Text style={[styles.fileText, pending && styles.laterText]}>
                    {t(pending ? document.processingError ? 'inbox.processingIssue' : 'inbox.processing' : 'inbox.fileIt')}
                  </Text>
                </Pressable>
              )}
            </View>
          </View>
          {!!notice && <Feedback {...notice} />}
          {!!upNext.length && <Text style={styles.upNext} accessibilityRole="header">{t('inbox.upNext')}</Text>}
        </>
      ) : (
        <>
          {!!notice && <Feedback {...notice} />}
          <View style={styles.empty}>
            <CheckCircle2 color={palette.limeDark} size={40} />
            <Text style={styles.documentTitle}>{t('inbox.allClear')}</Text>
            <Text style={styles.emptyCopy}>{t('inbox.emptyCopy')}</Text>
            <Pressable onPress={() => router.push('/scan')} style={styles.scanButton}>
              <Text style={styles.fileText}>{t('inbox.scanNew')}</Text>
            </Pressable>
          </View>
        </>
      )}
    </>
  );

  return (
    <AppShell showDemoBanner={false} scrollable={false}>
      <FlatList
        ref={list}
        contentContainerStyle={styles.content}
        data={upNext}
        keyExtractor={(item) => item.id}
        ListHeaderComponent={header}
        onRefresh={() => void refresh().catch(() => {})}
        refreshing={isSyncing}
        renderItem={({ item }) => <DocumentCard document={item} from="inbox" />}
        showsVerticalScrollIndicator={false}
      />
    </AppShell>
  );
}

function Feedback({ message, error }: { message: string; error?: boolean }) {
  return (
    <View style={styles.feedback} accessibilityLiveRegion="polite">
      {error ? <CircleAlert color={palette.danger} size={17} /> : <CheckCircle2 color={palette.limeDark} size={17} />}
      <Text style={[styles.copy, styles.meta, error && styles.alert]}>{message}</Text>
    </View>
  );
}

function MetadataRow({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.metadataRow}>
      <Text style={styles.label}>{label}</Text>
      <Text style={styles.value}>{value || '—'}</Text>
    </View>
  );
}

const styles = createThemedStyleSheet({
  content: {
    width: '100%', maxWidth: maxContentWidth, alignSelf: 'center',
    paddingHorizontal: 20, paddingTop: 12, paddingBottom: bottomNavHeight + 34,
  },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10, minHeight: 48, marginBottom: 6 },
  title: { flexShrink: 1, color: palette.ink, fontSize: 30, fontWeight: '700', letterSpacing: -0.7 },
  remaining: { color: palette.muted, fontSize: 14, maxWidth: '40%' },
  review: { padding: 16, gap: 15, backgroundColor: palette.paper, borderColor: palette.line, borderWidth: 1, borderRadius: radii.lg },
  preview: { flexDirection: 'row', gap: 13, alignItems: 'center' },
  copy: { flex: 1, gap: 6 },
  documentTitle: { color: palette.ink, fontSize: 19, lineHeight: 24, fontWeight: '600', letterSpacing: -0.4 },
  meta: { color: palette.muted, fontSize: 13, lineHeight: 18 },
  alert: { color: palette.danger, fontSize: 13, lineHeight: 18 },
  excerpt: { color: palette.inkSoft, fontSize: 14, lineHeight: 21 },
  metadata: { gap: 10, paddingTop: 14, borderTopWidth: 1, borderColor: palette.line },
  metadataRow: { flexDirection: 'row', gap: 12 },
  label: { width: '30%', color: palette.muted, fontSize: 14, lineHeight: 19 },
  value: { flex: 1, color: palette.ink, fontSize: 14, lineHeight: 19, fontWeight: '500' },
  suggestion: { color: palette.muted, fontSize: 13, lineHeight: 18 },
  actions: { flexDirection: 'row', gap: 10, marginTop: 3 },
  later: { maxWidth: '42%', minHeight: 48, paddingHorizontal: 14, borderRadius: radii.md, borderWidth: 1, borderColor: palette.line, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 6 },
  laterText: { color: palette.inkSoft, fontWeight: '600', fontSize: 14, flexShrink: 1 },
  file: { flex: 1, minHeight: 48, padding: 10, borderRadius: radii.md, backgroundColor: palette.lime, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6 },
  readOnly: { flex: 1, alignSelf: 'center', fontSize: 14, color: palette.muted },
  pending: { backgroundColor: palette.canvas },
  fileText: { color: palette.accentInk, fontSize: 15, fontWeight: '600', flexShrink: 1, textAlign: 'center' },
  upNext: { color: palette.ink, fontWeight: '700', fontSize: 20, marginTop: 24, marginBottom: 2, letterSpacing: -0.3 },
  feedback: { marginTop: 12, gap: 7, flexDirection: 'row', alignItems: 'center' },
  empty: { alignItems: 'center', paddingHorizontal: 22, paddingVertical: 60, gap: 12 },
  emptyCopy: { color: palette.muted, fontSize: 15, lineHeight: 22, textAlign: 'center' },
  scanButton: { backgroundColor: palette.lime, paddingHorizontal: 18, paddingVertical: 14, marginTop: 10, borderRadius: radii.md },
});

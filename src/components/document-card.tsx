import { ChevronRight } from 'lucide-react-native';
import { Text, View } from 'react-native';

import { DocumentThumbnail } from '@/components/document-thumbnail';
import { MotionPressable as Pressable } from '@/components/motion';
import { createThemedStyleSheet, palette, useThemedStyles, resolveThemedPalette } from '@/constants/theme';
import { useI18n } from '@/context/ui-preferences-context';
import { isPendingDocument } from '@/lib/document-routing';
import { useRouter } from '@/lib/router';
import type { DocumentItem } from '@/types/document';

export function DocumentCard({ document, from }: { document: DocumentItem; from?: 'inbox' }) {
  const router = useRouter();
  const { t, colorScheme } = useI18n();
  const styles = useThemedStyles(themedStyles, colorScheme);
  const target = { pathname: '/document/[id]' as const, params: { id: document.id, from } };
  return (
    <Pressable
      accessibilityLabel={t(isPendingDocument(document) ? 'inbox.viewProcessing' : 'document.open', { title: document.title })}
      onPressIn={() => router.preload(target)}
      onPress={() => router.push(target)}
      style={styles.row}>
      <DocumentRowContent document={document} />
      <ChevronRight color={resolveThemedPalette(colorScheme).faint} size={17} />
    </Pressable>
  );
}

export function DocumentRowContent({ document, detailed = false }: { document: DocumentItem; detailed?: boolean }) {
  const { formatDocumentDate, formatNumber, t, colorScheme } = useI18n();
  const styles = useThemedStyles(themedStyles, colorScheme);
  const date = formatDocumentDate(document.addedAt ?? document.created);
  const duplicates = document.duplicateDocumentIds?.length ?? 0;
  return (
    <>
      <DocumentThumbnail document={document} width={48} />
      <View style={styles.body}>
        <Text numberOfLines={2} style={styles.title}>{document.title}</Text>
        <Text numberOfLines={1} style={styles.meta}>
          {[document.correspondent, detailed && document.documentType].filter(Boolean).join(' · ')}
        </Text>
        <View style={styles.footer}>
          <Text style={styles.date}>{date}</Text>
          {document.processingError ? (
            <Text numberOfLines={1} style={styles.alert}>{t('inbox.processingIssue')}</Text>
          ) : isPendingDocument(document) ? (
            <Text numberOfLines={1} style={styles.status}>{t('inbox.processing')}</Text>
          ) : duplicates ? (
            <Text numberOfLines={1} style={styles.alert}>{t('document.duplicatesBadge', { count: formatNumber(duplicates) })}</Text>
          ) : detailed && document.tags.length > 0 ? (
            <Text numberOfLines={1} style={styles.status}>{document.tags.slice(0, 2).join(' · ')}</Text>
          ) : null}
        </View>
      </View>
      {detailed && <Text style={styles.pages}>{t('library.pagesShort', { count: formatNumber(document.pageCount) })}</Text>}
    </>
  );
}

const themedStyles = createThemedStyleSheet({
  row: { flexDirection: 'row', alignItems: 'center', gap: 13, paddingVertical: 14, borderBottomWidth: 1, borderBottomColor: palette.line },
  body: { flex: 1, minWidth: 0, gap: 3 },
  title: { color: palette.ink, fontSize: 16, lineHeight: 21, fontWeight: '600', letterSpacing: -0.2 },
  meta: { color: palette.inkSoft, fontSize: 14, lineHeight: 18 },
  footer: { flexDirection: 'row', alignItems: 'center', gap: 9 },
  date: { color: palette.faint, fontSize: 12, lineHeight: 16 },
  pages: { color: palette.muted, fontSize: 12, maxWidth: '22%' },
  alert: { color: palette.danger, fontSize: 12, fontWeight: '600', flexShrink: 1 },
  status: { color: palette.limeDark, fontSize: 12, flexShrink: 1 },
});

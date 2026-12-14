import { View } from 'react-native';
import { createThemedStyleSheet } from '@/constants/theme';
import type { DocumentItem } from '@/types/document';

export const PAPER_THUMBNAIL_ASPECT_RATIO = 1.24;

export function PaperThumbnail({ document, width = 74 }: { document: DocumentItem; width?: number }) {
  const height = width * PAPER_THUMBNAIL_ASPECT_RATIO;
  return (
    <View
      importantForAccessibility="no-hide-descendants"
      style={[styles.backdrop, { width, height, borderRadius: width * 0.14, backgroundColor: document.color }]}>
      <View style={[styles.paper, { borderRadius: width * 0.04, gap: width * 0.05 }]}>
        <View style={[styles.heading, { backgroundColor: document.accent }]} />
        <View style={styles.line} />
        <View style={styles.line} />
        <View style={[styles.line, styles.short]} />
        <View style={[styles.signature, { backgroundColor: document.accent }]} />
      </View>
    </View>
  );
}

const styles = createThemedStyleSheet({
  backdrop: { alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  paper: { width: '68%', height: '74%', backgroundColor: '#FFFFFF', padding: '10%' },
  heading: { width: '57%', height: '14%', borderRadius: 2, marginBottom: '8%' },
  line: { height: '7%', backgroundColor: '#CDD6D4', borderRadius: 2 },
  short: { width: '72%' },
  signature: { alignSelf: 'flex-end', width: '36%', height: '8%', marginTop: 'auto', borderRadius: 2 },
});

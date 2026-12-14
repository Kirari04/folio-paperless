import { ChevronRight } from 'lucide-react-native';
import { Text } from 'react-native';

import { MotionPressable as Pressable } from '@/components/motion';
import { createThemedStyleSheet, palette, useThemedStyles, resolveThemedPalette } from '@/constants/theme';
import { useI18n } from '@/context/ui-preferences-context';
import { useRouter } from '@/lib/router';

export function DemoModeBanner() {
  const router = useRouter();
  const { t, colorScheme } = useI18n();
  const styles = useThemedStyles(themedStyles, colorScheme);
  return (
    <Pressable
      accessibilityLabel={t('demo.accessibility')}
      onPress={() => router.push({ pathname: '/settings', params: { connections: 'open' } })}
      style={styles.banner}>
      <Text style={styles.title}>{t('home.demoWorkspace')}</Text>
      <Text style={styles.action}>{t('demo.connect')}</Text>
      <ChevronRight color={resolveThemedPalette(colorScheme).limeDark} size={15} />
    </Pressable>
  );
}

const themedStyles = createThemedStyleSheet({
  banner: { flexDirection: 'row', alignItems: 'center', minHeight: 44, gap: 4 },
  title: { flex: 1, color: palette.muted, fontSize: 13 },
  action: { flexShrink: 1, color: palette.limeDark, fontSize: 13, fontWeight: '600' },
});

import { ArrowLeft } from 'lucide-react-native';
import type { ReactNode } from 'react';
import { Text, View } from 'react-native';

import { MotionPressable as Pressable } from '@/components/motion';
import { createThemedStyleSheet, maxContentWidth, palette, resolveThemedPalette, useThemedStyles } from '@/constants/theme';
import { useI18n } from '@/context/ui-preferences-context';

type ScreenHeaderProps = {
  title: string;
  subtitle?: string;
  backLabel: string;
  onBack: () => void;
  children?: ReactNode;
};

export function ScreenHeader({ title, subtitle, backLabel, onBack, children }: ScreenHeaderProps) {
  const { colorScheme } = useI18n();
  const styles = useThemedStyles(themedStyles, colorScheme);
  const colors = resolveThemedPalette(colorScheme);
  return (
    <View style={styles.header}>
      <Pressable accessibilityLabel={backLabel} accessibilityRole="button" onPress={onBack} style={styles.back}>
        <ArrowLeft color={colors.ink} size={22} />
      </Pressable>
      <View style={styles.copy}>
        <Text accessibilityRole="header" style={styles.title}>{title}</Text>
        {!!subtitle && <Text numberOfLines={1} style={styles.subtitle}>{subtitle}</Text>}
      </View>
      {children}
    </View>
  );
}

const themedStyles = createThemedStyleSheet({
  header: {
    width: '100%', maxWidth: maxContentWidth, alignSelf: 'center', minHeight: 60, paddingVertical: 8,
    paddingHorizontal: 10, flexDirection: 'row', alignItems: 'center', gap: 8,
  },
  back: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  copy: { flex: 1, minWidth: 0, gap: 2 },
  title: { fontSize: 21, fontWeight: '600', letterSpacing: -0.35, color: palette.ink },
  subtitle: { fontSize: 13, color: palette.muted },
});

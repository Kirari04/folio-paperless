import { ReactNode } from 'react';
import { Text, View } from 'react-native';

import { createThemedStyleSheet, fonts, palette } from '@/constants/theme';

export function SectionHeading({ title, action }: { title: string; action?: ReactNode }) {
  return (
    <View style={styles.row}>
      <Text accessibilityRole="header" style={styles.title}>{title}</Text>
      {action}
    </View>
  );
}

const styles = createThemedStyleSheet({
  row: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  title: {
    color: palette.ink,
    fontFamily: fonts.sans,
    flexShrink: 1,
    fontSize: 20,
    fontWeight: '700',
    letterSpacing: -0.3,
  },
});

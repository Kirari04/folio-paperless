import { Check } from 'lucide-react-native';
import { useRef } from 'react';
import { ScrollView, Text, View } from 'react-native';

import { KeyboardSheet, KeyboardSheetHandle } from '@/components/keyboard-sheet';
import { MotionPressable as Pressable, hapticFeedback } from '@/components/motion';
import { createThemedStyleSheet, fonts, palette, radii } from '@/constants/theme';
import { useI18n } from '@/context/ui-preferences-context';
import type { TranslationKey } from '@/i18n/catalogs';
import { LibrarySortOrder } from '@/types/document';

const sortOptions: Record<LibrarySortOrder, { label: TranslationKey; detail: TranslationKey }> = {
  'added-desc': { label: 'sort.addedDesc', detail: 'sort.addedDescDetail' },
  'added-asc': { label: 'sort.addedAsc', detail: 'sort.addedAscDetail' },
  'created-desc': { label: 'sort.createdDesc', detail: 'sort.createdDescDetail' },
  'created-asc': { label: 'sort.createdAsc', detail: 'sort.createdAscDetail' },
  'title-asc': { label: 'sort.titleAsc', detail: 'sort.titleAscDetail' },
  'title-desc': { label: 'sort.titleDesc', detail: 'sort.titleDescDetail' },
  'correspondent-asc': { label: 'sort.correspondent', detail: 'sort.correspondentDetail' },
  'document-type-asc': { label: 'sort.documentType', detail: 'sort.documentTypeDetail' },
};
const sortOrders = Object.keys(sortOptions) as LibrarySortOrder[];

export function librarySortLabel(t: (key: TranslationKey) => string, order: LibrarySortOrder) {
  return t(sortOptions[order].label);
}

export function LibrarySortSheet({
  onClose,
  onSelect,
  sortOrder,
  visible,
}: {
  onClose: () => void;
  onSelect: (sortOrder: LibrarySortOrder) => void;
  sortOrder: LibrarySortOrder;
  visible: boolean;
}) {
  const sheetRef = useRef<KeyboardSheetHandle>(null);
  const { t } = useI18n();

  return (
    <KeyboardSheet
      accessibilityLabel={t('sort.accessibility')}
      maxHeight="86%"
      onDismiss={onClose}
      ref={sheetRef}
      subtitle={t('sort.subtitle')}
      title={t('sort.title')}
      visible={visible}>
      <ScrollView
        accessibilityRole="radiogroup"
        contentContainerStyle={styles.options}
        showsVerticalScrollIndicator={false}>
        {sortOrders.map((id) => {
          const option = sortOptions[id];
          const active = id === sortOrder;
          return (
            <Pressable
              accessibilityRole="radio"
              accessibilityState={{ checked: active }}
              key={id}
              onPress={() => {
                onSelect(id);
                void hapticFeedback('selection');
                sheetRef.current?.close();
              }}
              style={[styles.option, active && styles.optionActive]}>
              <View style={styles.copy}>
                <Text style={styles.label}>{t(option.label)}</Text>
                <Text style={styles.detail}>{t(option.detail)}</Text>
              </View>
              {active && (
                <View style={styles.check}>
                  <Check color={palette.accentInk} size={17} />
                </View>
              )}
            </Pressable>
          );
        })}
      </ScrollView>
    </KeyboardSheet>
  );
}

const styles = createThemedStyleSheet({
  options: { paddingTop: 16, paddingBottom: 8 },
  option: {
    minHeight: 64,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginBottom: 7,
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: 'transparent',
    backgroundColor: palette.paper,
  },
  optionActive: { borderColor: palette.limeDark, backgroundColor: palette.mint },
  copy: { flex: 1, minWidth: 0 },
  label: { color: palette.ink, fontFamily: fonts.sans, fontSize: 13, fontWeight: '600' },
  detail: { marginTop: 3, color: palette.muted, fontFamily: fonts.sans, fontSize: 13 },
  check: { width: 30, height: 30, alignItems: 'center', justifyContent: 'center', borderRadius: 11, backgroundColor: palette.lime },
});

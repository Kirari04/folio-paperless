import {
  Archive,
  Home,
  Inbox,
  ScanLine,
  Settings,
  type LucideIcon,
} from 'lucide-react-native';
import type { SFSymbol } from 'expo-symbols';
import { useEffect, useState } from 'react';
import { Animated, Easing, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { createThemedStyleSheet, fonts, maxContentWidth, palette, radii, useThemedStyles } from '@/constants/theme';
import { MotionPressable as Pressable, useReducedMotion } from '@/components/motion';
import { PlatformIcon } from '@/components/platform-icon';
import { useI18n } from '@/context/ui-preferences-context';
import { usePathname, useRouter } from '@/lib/router';

type NavItem = {
  label: string;
  href: '/' | '/documents' | '/inbox' | '/settings';
  icon: LucideIcon;
  symbol: SFSymbol;
  selectedSymbol: SFSymbol;
};

type TabPathname = NavItem['href'];

function isActive(pathname: string, href: NavItem['href']) {
  if (href === '/') return pathname === '/';
  return pathname.startsWith(href);
}

export function BottomNav({
  activePathname,
  onTabNavigate,
  visible = true,
}: {
  activePathname?: TabPathname;
  onTabNavigate?: (pathname: TabPathname) => void;
  visible?: boolean;
}) {
  const currentPathname = usePathname();
  const pathname = activePathname || currentPathname;
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { t, colorScheme } = useI18n();
  const styles = useThemedStyles(themedStyles, colorScheme);
  const items: NavItem[] = [
    {
      label: t('nav.home'),
      href: '/',
      icon: Home,
      symbol: 'house',
      selectedSymbol: 'house.fill',
    },
    {
      label: t('nav.library'),
      href: '/documents',
      icon: Archive,
      symbol: 'archivebox',
      selectedSymbol: 'archivebox.fill',
    },
    {
      label: t('nav.inbox'),
      href: '/inbox',
      icon: Inbox,
      symbol: 'tray',
      selectedSymbol: 'tray.fill',
    },
    {
      label: t('nav.settings'),
      href: '/settings',
      icon: Settings,
      symbol: 'gearshape',
      selectedSymbol: 'gearshape.fill',
    },
  ];

  return (
    <View
      accessibilityElementsHidden={!visible}
      importantForAccessibility={visible ? 'auto' : 'no-hide-descendants'}
      pointerEvents={visible ? 'box-none' : 'none'}
      style={[
        styles.positioner,
        { paddingBottom: Math.max(insets.bottom, 4) },
      ]}>
      <View style={styles.nav}>
        {items.slice(0, 2).map((item) => (
          <NavButton
            key={item.href}
            {...item}
            active={isActive(pathname, item.href)}
            onPress={() => {
              if (!isActive(pathname, item.href)) {
                onTabNavigate?.(item.href);
                router.navigate(item.href);
              }
            }}
          />
        ))}

        <Pressable
          accessibilityLabel={t('nav.scan')}
          accessibilityRole="button"
          onPress={() => router.push('/scan')}
          style={styles.scanButton}>
          <PlatformIcon
            color={palette.accentInk}
            fallback={<ScanLine color={palette.accentInk} size={25} strokeWidth={2.2} />}
            iosName="doc.viewfinder"
            size={24}
            weight="bold"
          />
        </Pressable>

        {items.slice(2).map((item) => (
          <NavButton
            key={item.href}
            {...item}
            active={isActive(pathname, item.href)}
            onPress={() => {
              if (!isActive(pathname, item.href)) {
                onTabNavigate?.(item.href);
                router.navigate(item.href);
              }
            }}
          />
        ))}
      </View>
    </View>
  );
}

function NavButton({
  label,
  icon: Icon,
  symbol,
  selectedSymbol,
  active,
  onPress,
}: NavItem & { active: boolean; onPress: () => void }) {
  const { colorScheme } = useI18n();
  const styles = useThemedStyles(themedStyles, colorScheme);
  const reducedMotion = useReducedMotion();
  const [selection] = useState(() => new Animated.Value(active ? 1 : 0));

  useEffect(() => {
    selection.stopAnimation();
    if (reducedMotion) {
      selection.setValue(active ? 1 : 0);
      return;
    }
    Animated.timing(selection, {
      toValue: active ? 1 : 0,
      duration: 145,
      easing: Easing.bezier(0.16, 1, 0.3, 1),
      useNativeDriver: true,
    }).start();
  }, [active, reducedMotion, selection]);

  return (
    <Pressable
      accessibilityLabel={label}
      accessibilityRole="tab"
      accessibilityState={{ selected: active }}
      onPress={onPress}
      style={styles.navItem}>
      <View style={styles.iconWrap}>
        <Animated.View
          pointerEvents="none"
          style={[
            styles.activePill,
            {
              opacity: selection,
              transform: [
                {
                  scaleX: selection.interpolate({
                    inputRange: [0, 1],
                    outputRange: [0.7, 1],
                  }),
                },
                {
                  scaleY: selection.interpolate({
                    inputRange: [0, 1],
                    outputRange: [0.82, 1],
                  }),
                },
              ],
            },
          ]}
        />
        <PlatformIcon
          color={active ? palette.limeDark : palette.muted}
          fallback={(
            <Icon
              color={active ? palette.limeDark : palette.muted}
              size={22}
              strokeWidth={active ? 2.4 : 2}
            />
          )}
          iosName={active ? selectedSymbol : symbol}
          size={21}
          weight={active ? 'semibold' : 'regular'}
        />
      </View>
      <Text numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.85} style={[styles.navLabel, active && styles.navLabelActive]}>{label}</Text>
    </Pressable>
  );
}

const themedStyles = createThemedStyleSheet({
  positioner: {
    position: 'absolute',
    zIndex: 20,
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: 'center',
    backgroundColor: palette.paper,
    borderTopWidth: 1,
    borderTopColor: palette.line,
  },
  nav: {
    width: '100%', maxWidth: maxContentWidth, minHeight: 66, paddingVertical: 5,
    flexDirection: 'row', alignItems: 'center', paddingHorizontal: 4,
  },
  navItem: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 2, minHeight: 54 },
  iconWrap: { width: 46, height: 30, alignItems: 'center', justifyContent: 'center' },
  activePill: {
    position: 'absolute', top: 0, right: 0, bottom: 0, left: 0,
    backgroundColor: palette.limeSurface, borderRadius: radii.pill,
  },
  navLabel: { color: palette.muted, fontSize: 11, textAlign: 'center', fontFamily: fonts.sans, fontWeight: '500' },
  navLabelActive: { color: palette.limeDark, fontWeight: '700' },
  scanButton: {
    width: 48, height: 48, borderRadius: radii.lg, backgroundColor: palette.lime,
    alignItems: 'center', justifyContent: 'center', marginHorizontal: 6,
  },
});

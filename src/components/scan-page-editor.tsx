import { Image } from 'expo-image';
import { useRef, useState } from 'react';
import { AccessibilityInfo, ActivityIndicator, Modal, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Svg, { Polygon } from 'react-native-svg';

import { MotionPressable as Pressable } from '@/components/motion';
import { createThemedStyleSheet, fonts, palette, radii } from '@/constants/theme';
import { useAppPrivacy } from '@/context/app-privacy-context';
import { useI18n } from '@/i18n';
import { FULL_SCAN_PAGE, type ScanPageSource } from '@/lib/document-scanner';

const cornerLabels = [
  'scan.cornerTopLeft',
  'scan.cornerTopRight',
  'scan.cornerBottomRight',
  'scan.cornerBottomLeft',
] as const;

const directions = {
  left: [-0.02, 0],
  right: [0.02, 0],
  up: [0, -0.02],
  down: [0, 0.02],
} as const;

function CornerHandle({
  left, top, x, y, index, disabled, onMove,
}: {
  left: number;
  top: number;
  x: number;
  y: number;
  index: number;
  disabled: boolean;
  onMove: (index: number, dx: number, dy: number, first: boolean) => void;
}) {
  const { t, formatNumber } = useI18n();
  const touchOrigin = useRef({ x: 0, y: 0 });

  return (
    <View
      onStartShouldSetResponder={() => !disabled}
      onResponderGrant={({ nativeEvent }) => {
        touchOrigin.current = { x: nativeEvent.pageX, y: nativeEvent.pageY };
        onMove(index, 0, 0, true);
      }}
      onResponderMove={({ nativeEvent }) => {
        onMove(index, nativeEvent.pageX - touchOrigin.current.x, nativeEvent.pageY - touchOrigin.current.y, false);
      }}
      accessible
      accessibilityLabel={t(cornerLabels[index])}
      accessibilityState={{ disabled }}
      accessibilityValue={{ text: t('scan.cornerPosition', {
        horizontal: formatNumber(Math.round(x * 100)),
        vertical: formatNumber(Math.round(y * 100)),
      }) }}
      accessibilityActions={[
        { name: 'left', label: t('scan.moveLeft') },
        { name: 'right', label: t('scan.moveRight') },
        { name: 'up', label: t('scan.moveUp') },
        { name: 'down', label: t('scan.moveDown') },
      ]}
      onAccessibilityAction={({ nativeEvent }) => {
        const direction = directions[nativeEvent.actionName as keyof typeof directions];
        if (!direction || disabled) return;
        // Accessibility adjusts coordinates by a fraction of the view.
        onMove(index, direction[0], direction[1], true);
      }}
      style={[styles.handleTarget, { left: left - 22, top: top - 22 }]}>
      <View style={styles.handle} />
    </View>
  );
}

function validCrop(corners: number[]) {
  for (let index = 0; index < 8; index += 2) {
    const next = (index + 2) % 8;
    const after = (index + 4) % 8;
    const turn = (corners[next] - corners[index]) * (corners[after + 1] - corners[next + 1])
      - (corners[next + 1] - corners[index + 1]) * (corners[after] - corners[next]);
    if (turn <= 0.0001) return false;
  }
  return true;
}

export function ScanPageEditor({
  source, saving, error, onApply, onClose,
}: {
  source: ScanPageSource;
  saving: boolean;
  error: string | null;
  onApply: (corners: number[]) => void;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const { appActive, locked } = useAppPrivacy();
  const [corners, setCorners] = useState(() => source.corners ?? FULL_SCAN_PAGE);
  const [viewport, setViewport] = useState({ width: 0, height: 0 });
  const dragOrigin = useRef(corners);
  const scale = Math.max(0, Math.min(
    (viewport.width - 48) / source.width,
    (viewport.height - 48) / source.height,
  ));
  const width = source.width * scale;
  const height = source.height * scale;
  const left = (viewport.width - width) / 2;
  const top = (viewport.height - height) / 2;

  function moveCorner(index: number, dx: number, dy: number, first: boolean) {
    if (first) dragOrigin.current = corners;
    const next = [...dragOrigin.current];
    const x = first ? dx : dx / width;
    const y = first ? dy : dy / height;
    next[index * 2] = Math.min(1, Math.max(0, next[index * 2] + x));
    next[index * 2 + 1] = Math.min(1, Math.max(0, next[index * 2 + 1] + y));
    const moved = next[index * 2] !== corners[index * 2] || next[index * 2 + 1] !== corners[index * 2 + 1];
    if (moved && validCrop(next)) {
      setCorners(next);
    } else if (first && (dx !== 0 || dy !== 0)) {
      AccessibilityInfo.announceForAccessibility(t('scan.cornerLimit'));
    }
  }

  const points = cornerLabels.map((_, index) => ({
    x: left + corners[index * 2] * width,
    y: top + corners[index * 2 + 1] * height,
  }));

  // A native modal sits above the app's privacy curtain and biometric lock.
  if (!appActive || locked) return null;

  return (
    <Modal animationType="slide" visible onRequestClose={() => { if (!saving) onClose(); }}>
      <SafeAreaView style={styles.root}>
        <Text accessibilityRole="header" style={styles.title}>{t('scan.adjustCorners')}</Text>
        <Text style={styles.hint}>{t('scan.adjustCornersHint')}</Text>
        <View
          style={styles.stage}
          onLayout={({ nativeEvent: { layout } }) => setViewport(layout)}>
          {scale > 0 && (
            <>
              <Image
                source={{ uri: source.uri }}
                contentFit="fill"
                style={[styles.image, { width, height, left, top }]}
              />
              <Svg pointerEvents="none" style={StyleSheet.absoluteFill}>
                <Polygon
                  points={points.map(({ x, y }) => `${x},${y}`).join(' ')}
                  fill="none"
                  stroke={palette.lime}
                  strokeWidth={2}
                />
              </Svg>
              {points.map(({ x, y }, index) => (
                <CornerHandle
                  key={cornerLabels[index]}
                  index={index}
                  left={x}
                  top={y}
                  x={corners[index * 2]}
                  y={corners[index * 2 + 1]}
                  disabled={saving}
                  onMove={moveCorner}
                />
              ))}
            </>
          )}
        </View>
        {!!error && <Text accessibilityRole="alert" style={styles.error}>{error}</Text>}
        <View style={styles.actions}>
          <Pressable disabled={saving} onPress={onClose} style={styles.secondary}>
            <Text style={styles.label}>{t('common.cancel')}</Text>
          </Pressable>
          <Pressable disabled={saving} onPress={() => setCorners(FULL_SCAN_PAGE)} style={styles.secondary}>
            <Text style={styles.label}>{t('scan.resetCrop')}</Text>
          </Pressable>
          <Pressable disabled={saving} onPress={() => onApply(corners)} style={styles.primary}>
            {saving
              ? <ActivityIndicator color={palette.accentInk} size="small" />
              : <Text style={styles.primaryLabel}>{t('scan.applyCrop')}</Text>}
          </Pressable>
        </View>
      </SafeAreaView>
    </Modal>
  );
}

const styles = createThemedStyleSheet({
  root: { flex: 1, backgroundColor: palette.canvas, padding: 16 },
  title: { color: palette.ink, fontFamily: fonts.sans, fontWeight: '900', fontSize: 20 },
  hint: { color: palette.muted, fontFamily: fonts.sans, fontSize: 14, marginTop: 5, marginBottom: 12 },
  stage: { flex: 1, minHeight: 140, backgroundColor: palette.inverseSurface, borderRadius: radii.md },
  image: { position: 'absolute' },
  handleTarget: { position: 'absolute', width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  handle: { width: 22, height: 22, borderRadius: 11, borderWidth: 2, borderColor: palette.accentInk, backgroundColor: palette.lime },
  actions: { flexDirection: 'row', gap: 8, paddingTop: 12 },
  secondary: { flex: 1, minHeight: 48, alignItems: 'center', justifyContent: 'center', backgroundColor: palette.canvas, borderRadius: radii.md },
  primary: { flex: 1, minHeight: 48, alignItems: 'center', justifyContent: 'center', backgroundColor: palette.lime, borderRadius: radii.md },
  label: { color: palette.ink, fontFamily: fonts.sans, fontWeight: '800', textAlign: 'center' },
  primaryLabel: { color: palette.accentInk, fontFamily: fonts.sans, fontWeight: '800', textAlign: 'center' },
  error: { marginTop: 8, color: palette.danger, fontFamily: fonts.sans },
});

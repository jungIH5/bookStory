import React, { useState, useMemo } from 'react';
import { View, Text, Image, Pressable, StyleSheet } from 'react-native';
import Svg, { Defs, LinearGradient, Stop, Path } from 'react-native-svg';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  useSharedValue, useAnimatedStyle, runOnJS, withTiming,
} from 'react-native-reanimated';
import { Minus, Plus } from 'lucide-react-native';
import { Colors, Spacing, FontSize, BorderRadius } from '@/constants/theme';
import { ReadBook } from '@/services/api';
import { computeBookTreeLayout } from '@/utils/bookTreeLayout';

const stripHtml = (str?: string) => str?.replace(/<\/?[^>]+(>|$)/g, '') ?? '';

const MIN_ZOOM = 0.6;
const MAX_ZOOM = 2.5;

// 'worklet' 지시어 필수 — 이 함수는 핀치 제스처의 onUpdate(UI 스레드에서 도는 워클릿) 안에서도
// 호출되는데, 일반 함수 그대로면 Reanimated 바벨 플러그인이 자동으로 워클릿화해주지 않아
// UI 스레드에서 "Property 'clamp' doesn't exist" 런타임 에러가 난다.
const clamp = (v: number, lo: number, hi: number) => {
  'worklet';
  return Math.min(hi, Math.max(lo, v));
};

export default function BookTree({ books }: { books: ReadBook[] }) {
  const layout = useMemo(() => computeBookTreeLayout(books), [books]);
  const [activeLeaf, setActiveLeaf] = useState<number | null>(null);
  const [zoomPct, setZoomPct] = useState(150);

  const scale = useSharedValue(1.5);
  const savedScale = useSharedValue(1.5);
  const translateX = useSharedValue(0);
  const translateY = useSharedValue(0);
  const savedTranslateX = useSharedValue(0);
  const savedTranslateY = useSharedValue(0);

  const reportZoom = (v: number) => setZoomPct(Math.round(v * 100));

  const panGesture = Gesture.Pan()
    .onUpdate((e) => {
      translateX.value = savedTranslateX.value + e.translationX;
      translateY.value = savedTranslateY.value + e.translationY;
    })
    .onEnd(() => {
      savedTranslateX.value = translateX.value;
      savedTranslateY.value = translateY.value;
    });

  const pinchGesture = Gesture.Pinch()
    .onUpdate((e) => {
      scale.value = clamp(savedScale.value * e.scale, MIN_ZOOM, MAX_ZOOM);
    })
    .onEnd(() => {
      savedScale.value = scale.value;
      runOnJS(reportZoom)(scale.value);
    });

  const composedGesture = Gesture.Simultaneous(panGesture, pinchGesture);

  const animatedStyle = useAnimatedStyle(() => ({
    transform: [
      { translateX: translateX.value },
      { translateY: translateY.value },
      { scale: scale.value },
    ],
  }));

  const applyZoomStep = (delta: number) => {
    const next = clamp(+(savedScale.value + delta).toFixed(2), MIN_ZOOM, MAX_ZOOM);
    scale.value = withTiming(next, { duration: 150 });
    savedScale.value = next;
    setZoomPct(Math.round(next * 100));
  };

  if (books.length === 0) return null;

  return (
    <View style={{ flex: 1, width: '100%' }}>
      <View style={styles.zoomBadge}>
        <Pressable style={styles.zoomBtn} onPress={() => applyZoomStep(-0.15)}>
          <Minus size={11} color="white" />
        </Pressable>
        <Text style={styles.zoomText}>{zoomPct}%</Text>
        <Pressable style={styles.zoomBtn} onPress={() => applyZoomStep(0.15)}>
          <Plus size={11} color="white" />
        </Pressable>
      </View>

      <GestureDetector gesture={composedGesture}>
        <View style={styles.viewport}>
          <Animated.View style={animatedStyle}>
            <View style={{ width: layout.width, height: layout.svgH }}>
              <Svg
                width={layout.width}
                height={layout.svgH}
                style={{ position: 'absolute' }}
              >
                <Defs>
                  <LinearGradient id="treeTrunkFill" x1="0" y1="0" x2="1" y2="0">
                    <Stop offset="0%" stopColor="#3E2A1C" />
                    <Stop offset="45%" stopColor="#5C3D26" />
                    <Stop offset="100%" stopColor="#7A5233" />
                  </LinearGradient>
                </Defs>
                <Path d={layout.trunkPath} fill="url(#treeTrunkFill)" stroke="rgba(0,0,0,0.3)" strokeWidth={1} />
                {layout.branches.map(({ key, d }) => (
                  <Path key={key} d={d} fill="none" stroke="url(#treeTrunkFill)" strokeWidth={7} strokeLinecap="round" opacity={0.9} />
                ))}
                {layout.leaves.map(({ i, x, y, stemX, stemY, color }) => (
                  <Path
                    key={i}
                    d={`M ${x.toFixed(1)},${y.toFixed(1)} L ${stemX.toFixed(1)},${stemY.toFixed(1)}`}
                    fill="none"
                    stroke={color}
                    strokeWidth={2.5}
                    strokeLinecap="round"
                  />
                ))}
              </Svg>

              {layout.leaves.map((leaf) => (
                <Leaf
                  key={leaf.book.id ?? leaf.i}
                  leaf={leaf}
                  isActive={activeLeaf === leaf.i}
                  onPress={() => setActiveLeaf((cur) => (cur === leaf.i ? null : leaf.i))}
                />
              ))}
            </View>
          </Animated.View>
        </View>
      </GestureDetector>
    </View>
  );
}

function Leaf({ leaf, isActive, onPress }: {
  leaf: ReturnType<typeof computeBookTreeLayout>['leaves'][number];
  isActive: boolean;
  onPress: () => void;
}) {
  const { book, x, y, rot, color, i } = leaf;
  const fallbackColor = Colors.bookColors[i % Colors.bookColors.length];
  const title = stripHtml(book.title);

  return (
    <View style={[styles.leafWrap, { left: x - 21, top: y - 21, zIndex: isActive ? 999 : i + 1 }]}>
      <Pressable
        onPress={onPress}
        style={[
          styles.leafPressable,
          { transform: [{ rotate: `${rot}deg` }, { scale: isActive ? 1.4 : 1 }] },
        ]}
      >
        <View style={[styles.leafBlob, { borderColor: color }]}>
          {book.image ? (
            <Image source={{ uri: book.image }} style={styles.leafImage} />
          ) : (
            <View style={[styles.leafImage, { backgroundColor: fallbackColor, alignItems: 'center', justifyContent: 'center' }]}>
              <Text style={styles.leafInitial}>{(title || '?')[0]}</Text>
            </View>
          )}
        </View>
      </Pressable>
      {isActive && (
        <View style={styles.tooltip} pointerEvents="none">
          <Text style={styles.tooltipText} numberOfLines={1}>{title.slice(0, 20)}</Text>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  zoomBadge: {
    position: 'absolute', top: 14, right: 16, zIndex: 30,
    flexDirection: 'row', alignItems: 'center', gap: 2,
    backgroundColor: 'rgba(21,15,43,0.55)', borderRadius: BorderRadius.full,
    padding: 3, borderWidth: 1, borderColor: 'rgba(255,255,255,0.14)',
  },
  zoomBtn: {
    width: 22, height: 22, borderRadius: 11,
    backgroundColor: 'rgba(255,255,255,0.1)', alignItems: 'center', justifyContent: 'center',
  },
  zoomText: { fontSize: 10, fontWeight: '800', color: 'rgba(255,255,255,0.85)', width: 32, textAlign: 'center' },

  viewport: {
    flex: 1, width: '100%', overflow: 'hidden',
    alignItems: 'center', justifyContent: 'flex-end', paddingBottom: 12,
  },

  leafWrap: { position: 'absolute', width: 42, height: 42 },
  leafPressable: { width: '100%', height: '100%' },
  leafBlob: {
    width: '100%', height: '100%', overflow: 'hidden', backgroundColor: '#2D2456',
    borderTopLeftRadius: 15, borderTopRightRadius: 19,
    borderBottomRightRadius: 17, borderBottomLeftRadius: 21,
    borderWidth: 2,
  },
  leafImage: { width: '100%', height: '100%' },
  leafInitial: { color: 'white', fontSize: 13, fontWeight: '900' },

  tooltip: {
    position: 'absolute', bottom: '100%', left: -54, width: 150, marginBottom: 8,
    alignItems: 'center',
  },
  tooltipText: {
    color: 'white', fontSize: 10, fontWeight: '900',
    backgroundColor: 'rgba(15,23,42,0.95)', borderWidth: 1, borderColor: 'rgba(94,201,140,0.35)',
    paddingHorizontal: 11, paddingVertical: 6, borderRadius: 10,
  },
});

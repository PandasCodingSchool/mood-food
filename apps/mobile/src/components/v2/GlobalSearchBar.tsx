// "Search dishes or restaurants": always in reach on Home and in the matches, so when the picks don't land
// people can find food themselves. The bar only opens the search screen; typing happens there.
import { Pressable, View, type StyleProp, type ViewStyle } from 'react-native';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { space } from '@moodfood/tokens';
import { Icon, Text, useTheme } from '@moodfood/ui';

const PLACEHOLDER = 'Search dishes or restaurants';

export function GlobalSearchBar({ from, query, label = PLACEHOLDER, style }: { from: string; query?: string; label?: string; style?: StyleProp<ViewStyle> }) {
  const router = useRouter();
  const { colors } = useTheme();
  return (
    <Pressable
      onPress={() => router.push({ pathname: '/search', params: { from, ...(query ? { q: query } : {}) } })}
      accessibilityRole="search"
      accessibilityLabel={label}
      accessibilityHint="Opens search"
      style={({ pressed }) => [
        { marginHorizontal: space.gutter, height: 48, borderRadius: 24, paddingHorizontal: 16, flexDirection: 'row', alignItems: 'center', gap: 10,
          backgroundColor: colors.solid, borderWidth: 1, borderColor: colors.line, opacity: pressed ? 0.85 : 1 },
        style,
      ]}
    >
      <Icon name="search" size={21} tone="ink2" />
      <Text variant="body14" tone="ink2" numberOfLines={1} style={{ flex: 1 }}>{label}</Text>
    </Pressable>
  );
}

/** The same bar pinned under the status bar once the inline one has scrolled away (pass as Screen's overlay). */
export function FloatingSearchBar({ visible, from }: { visible: boolean; from: string }) {
  const { top } = useSafeAreaInsets();
  if (!visible) return null;
  return (
    <View pointerEvents="box-none" style={{ position: 'absolute', left: 0, right: 0, top: top + 6 }}>
      <GlobalSearchBar from={from} style={{ boxShadow: '0px 12px 28px -14px rgba(0,0,0,0.45)' }} />
    </View>
  );
}

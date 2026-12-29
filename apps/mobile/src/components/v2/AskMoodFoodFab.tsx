// Floating "Ask MoodFood" button above the tab bar (Home): opens the global food chat.
import { Pressable } from 'react-native';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Icon, Text, useTheme } from '@moodfood/ui';
import { trackEvent } from '../../utils/analytics';

/** Tab bar: 70 tall, max(22, inset + 8) from the bottom (packages/ui Layout). */
const TAB_BAR_HEIGHT = 70;

export function AskMoodFoodFab({ from, compact }: { from: string; compact?: boolean }) {
  const router = useRouter();
  const { colors } = useTheme();
  const { bottom } = useSafeAreaInsets();
  return (
    <Pressable
      onPress={() => {
        trackEvent('assistant_opened', { from });
        router.push('/ask');
      }}
      accessibilityRole="button"
      accessibilityLabel="Ask MoodFood: find food near you"
      style={({ pressed }) => ({
        position: 'absolute', right: 20, bottom: Math.max(22, bottom + 8) + TAB_BAR_HEIGHT + 14,
        height: 52, paddingLeft: compact ? 0 : 16, paddingRight: compact ? 0 : 18, width: compact ? 52 : undefined,
        borderRadius: 26, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8,
        backgroundColor: colors.acc, boxShadow: '0px 14px 28px -12px rgba(0,0,0,0.5)', transform: [{ scale: pressed ? 0.95 : 1 }],
      })}
    >
      <Icon name="auto_awesome" size={22} color={colors.onAcc} filled />
      {compact ? null : <Text variant="button13" color={colors.onAcc}>Ask MoodFood</Text>}
    </Pressable>
  );
}

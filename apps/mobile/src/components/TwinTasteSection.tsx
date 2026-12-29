import { useEffect, useState } from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import { useRouter } from 'expo-router';
import { space } from '@moodfood/tokens';
import { DishImage, Icon, SectionHeader, Surface, Text } from '@moodfood/ui';
import { fetchTwinTaste, type TwinDish } from '../services/signals';
import { trackEvent } from '../utils/analytics';

// 3.7 — Twin taste matching: light social proof without a social graph.
// Surfaces aggregates only ("people like you"), never named individuals.
// A card opens "where to order": the restaurants near you that have the dish.
export default function TwinTasteSection() {
  const router = useRouter();
  const [dishes, setDishes] = useState<TwinDish[]>([]);

  useEffect(() => {
    fetchTwinTaste().then((res) => setDishes(res.dishes));
  }, []);

  if (dishes.length === 0) return null;

  const open = (d: TwinDish, rank: number) => {
    trackEvent('twin_taste_opened', { rank });
    router.push({ pathname: '/order/choose', params: { dishName: d.dishName, dishId: d.dishId } });
  };

  return (
    <>
      <SectionHeader title="People like you are loving" />
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 10, paddingHorizontal: space.gutter }}>
        {dishes.map((d, i) => (
          <Pressable
            key={d.dishId}
            onPress={() => open(d, i)}
            accessibilityRole="button"
            accessibilityLabel={`${d.dishName}, loved by ${d.lovedBy} similar tastes. Find where to order it.`}
            style={({ pressed }) => ({ opacity: pressed ? 0.85 : 1, transform: [{ scale: pressed ? 0.98 : 1 }] })}
          >
            <Surface radius={20} padding={10} style={{ width: 200, flexDirection: 'row', alignItems: 'center', gap: 10 }}>
              <DishImage uri={d.imageUrl ?? undefined} height={48} radius={14} stripe={7} style={{ width: 48 }} />
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text variant="bodyStrong14" numberOfLines={1}>{d.dishName}</Text>
                <Text variant="caption12" tone="ink2" numberOfLines={1} style={{ marginTop: 3 }}>{`Loved by ${d.lovedBy} similar tastes`}</Text>
              </View>
              <Icon name="chevron_right" size={20} tone="ink2" />
            </Surface>
          </Pressable>
        ))}
      </ScrollView>
    </>
  );
}

// Live Swiggy result rows (search, Ask MoodFood): a dish with its restaurant, or a restaurant.
import { Image, Pressable, View } from 'react-native';
import { Icon, Surface, Text, useTheme, type IconName } from '@moodfood/ui';
import type { MenuSearchHit, RestaurantHit } from '../../services/swiggyOrder';

function Thumb({ uri, icon }: { uri?: string | null; icon: IconName }) {
  const { colors } = useTheme();
  return uri ? <Image source={{ uri }} style={{ width: 56, height: 56, borderRadius: 14 }} /> : (
    <View style={{ width: 56, height: 56, borderRadius: 14, backgroundColor: colors.accSoft, alignItems: 'center', justifyContent: 'center' }}>
      <Icon name={icon} size={22} tone="accText" />
    </View>
  );
}

export function DishRow({ hit: h, onPress }: { hit: MenuSearchHit; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button"
      accessibilityLabel={`${h.name} from ${h.restaurantName ?? 'a restaurant'}${h.price ? `, ₹${Math.round(h.price)}` : ''}`}>
      <Surface radius={20} padding={12} style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <Thumb uri={h.imageUrl} icon="restaurant" />
        <View style={{ flex: 1, gap: 2 }}>
          <Text variant="bodyStrong15" numberOfLines={1}>{h.name}</Text>
          <Text variant="caption13" tone="ink2" numberOfLines={1}>{h.restaurantName ?? 'Restaurant'}</Text>
          <Text variant="caption12" tone="ink2">
            {[h.price ? `₹${Math.round(h.price)}` : null, h.rating ? `★ ${h.rating.toFixed(1)}` : null, h.isVeg ? 'Veg' : null].filter(Boolean).join(' · ')}
          </Text>
        </View>
        <Icon name="chevron_right" size={20} tone="ink2" />
      </Surface>
    </Pressable>
  );
}

export function RestaurantRow({ hit: r, onPress }: { hit: RestaurantHit; onPress: () => void }) {
  const meta = [r.rating ? `★ ${r.rating.toFixed(1)}` : null, r.etaMin ? `${r.etaMin} min` : null, r.costForTwo ? `₹${r.costForTwo} for two` : null].filter(Boolean).join(' · ');
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={`${r.name}${r.isOpen ? '' : ', closed now'}. ${meta}`}>
      <Surface radius={20} padding={12} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, opacity: r.isOpen ? 1 : 0.6 }}>
        <Thumb uri={r.imageUrl} icon="storefront" />
        <View style={{ flex: 1, gap: 2 }}>
          <Text variant="bodyStrong15" numberOfLines={1}>{r.name}</Text>
          {r.cuisines.length ? <Text variant="caption13" tone="ink2" numberOfLines={1}>{r.cuisines.slice(0, 3).join(', ')}</Text> : null}
          <Text variant="caption12" tone="ink2">{r.isOpen ? meta : `Closed now${meta ? ` · ${meta}` : ''}`}</Text>
        </View>
        <Icon name="chevron_right" size={20} tone="ink2" />
      </Surface>
    </Pressable>
  );
}

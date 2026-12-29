// Where to order: the dish Haldi suggested, from the restaurants near you that have it (live Swiggy menu search),
// one best match per restaurant. Tapping one opens that restaurant's menu with the dish already in the cart.
import { useCallback, useEffect, useState } from 'react';
import { Image, Pressable, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { space } from '@moodfood/tokens';
import { Button, Icon, Screen, Surface, Text, useTheme } from '@moodfood/ui';
import { AddressRow, AddressSheet, ErrorBlock, LoadingBlock, TopBar } from '../../src/components/v2';
import { onAddressChange, useCurrentAddress, type SwiggyAddress } from '../../src/services/address';
import { fetchCurrentUser } from '../../src/services/auth';
import { resolveAddressId } from '../../src/services/orderFlow';
import { openSwiggyApp } from '../../src/services/swiggy';
import { bestPerRestaurant, searchMenu, type MenuSearchHit } from '../../src/services/swiggyOrder';
import { trackEvent } from '../../src/utils/analytics';

export default function ChooseRestaurantScreen() {
  const router = useRouter();
  const { colors, dark } = useTheme();
  const { dishName = '', dishId = '', rec } = useLocalSearchParams<{ dishName: string; dishId?: string; rec?: string }>();
  const [hits, setHits] = useState<MenuSearchHit[] | null>(null);
  const [addressId, setAddressId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    setHits(null);
    const user = await fetchCurrentUser();
    if (!user?.swiggyLinked) {
      router.replace('/swiggy-connect');
      return;
    }
    const address = await resolveAddressId();
    if (!address) {
      setError('Add a delivery address in Swiggy to see restaurants near you.');
      return;
    }
    setAddressId(address);
    const found = bestPerRestaurant(await searchMenu(dishName, address), dishName);
    setHits(found);
    trackEvent('restaurants_listed', { dish_id: dishId || null, count: found.length });
  }, [dishName, dishId, router]);
  useEffect(() => { void load(); }, [load]);
  // Another address means other restaurants nearby: search again.
  useEffect(() => onAddressChange(() => void load()), [load]);

  const { address, addresses, loading: addressLoading, refresh, select } = useCurrentAddress();
  const [addressOpen, setAddressOpen] = useState(false);
  const [addressRefreshing, setAddressRefreshing] = useState(false);
  const pickAddress = (a: SwiggyAddress) => {
    setAddressOpen(false);
    if (a.id === address?.id) return;
    trackEvent('address_changed', { from: 'choose' });
    void select(a);
  };

  const open = (h: MenuSearchHit) => {
    trackEvent('restaurant_chosen', { dish_id: dishId || null, rank: hits?.indexOf(h) ?? -1 });
    router.push({
      pathname: '/restaurant-menu',
      params: { restaurantId: h.restaurantId, addressId: addressId ?? '', restaurantName: h.restaurantName ?? '', dishId, dishName,
        initialMenuItemId: h.id, addInitial: '1' },
    });
  };

  return (
    <View style={{ flex: 1 }}>
      <StatusBar style={dark ? 'light' : 'dark'} />
      <Screen>
        <TopBar title={dishName || 'Where to order'} subtitle="Restaurants near you that have it" onBack={() => router.back()} />
        {addresses.length || addressLoading ? <AddressRow address={address} loading={addressLoading} onPress={() => setAddressOpen(true)} style={{ marginTop: 4 }} /> : null}
        {error ? (
          <ErrorBlock message={error} onRetry={load} />
        ) : !hits ? (
          <LoadingBlock label="Finding it near you" />
        ) : (
          <View style={{ paddingHorizontal: space.gutter, paddingBottom: 48, gap: 10, marginTop: 8 }}>
            {hits.length ? hits.map((h) => (
              <Pressable key={h.restaurantId} onPress={() => open(h)} accessibilityRole="button"
                accessibilityLabel={`${h.name} from ${h.restaurantName ?? 'a restaurant'}${h.price ? `, ₹${h.price}` : ''}${h.rating ? `, rated ${h.rating}` : ''}`}>
                <Surface radius={20} padding={12} style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                  {h.imageUrl ? <Image source={{ uri: h.imageUrl }} style={{ width: 56, height: 56, borderRadius: 14 }} /> : (
                    <View style={{ width: 56, height: 56, borderRadius: 14, backgroundColor: colors.accSoft, alignItems: 'center', justifyContent: 'center' }}>
                      <Icon name="restaurant" size={22} tone="accText" />
                    </View>
                  )}
                  <View style={{ flex: 1, gap: 2 }}>
                    <Text variant="bodyStrong15" numberOfLines={1}>{h.restaurantName ?? 'Restaurant'}</Text>
                    <Text variant="caption13" tone="ink2" numberOfLines={1}>{h.name}</Text>
                    <Text variant="caption12" tone="ink2">
                      {[h.price ? `₹${Math.round(h.price)}` : null, h.rating ? `★ ${h.rating.toFixed(1)}` : null, h.isVeg ? 'Veg' : null].filter(Boolean).join(' · ')}
                    </Text>
                  </View>
                  <Icon name="chevron_right" size={20} tone="ink2" />
                </Surface>
              </Pressable>
            )) : (
              <Surface radius={20} padding={18} style={{ alignItems: 'center', gap: 8 }}>
                <Text variant="body14" tone="ink2" align="center">{`Couldn't find ${dishName} near you right now.`}</Text>
              </Surface>
            )}
            <Button label="Search in Swiggy instead" size="sm" variant="glass" iconLeft="search" onPress={() => void openSwiggyApp(null, dishName)} />
            {rec ? <Button label="About this dish" size="sm" variant="glass" iconLeft="info"
              onPress={() => router.push({ pathname: '/meal-detail', params: { rec, rank: '0' } })} /> : null}
          </View>
        )}
      </Screen>
      <AddressSheet
        visible={addressOpen}
        addresses={addresses}
        currentId={address?.id}
        onSelect={pickAddress}
        onClose={() => setAddressOpen(false)}
        refreshing={addressRefreshing}
        onRefresh={() => { setAddressRefreshing(true); void refresh().finally(() => setAddressRefreshing(false)); }}
      />
    </View>
  );
}

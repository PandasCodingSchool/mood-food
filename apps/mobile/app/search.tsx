// Search: dishes and restaurants near the delivery address (live Swiggy). Opened from the search bar on Home and in
// the matches, or with a query from Haldi. Before typing: recent searches and the dishes in today's picks.
// A dish opens its restaurant's menu with the dish in the cart; a restaurant opens on its menu.
import { useCallback, useEffect, useRef, useState } from 'react';
import { Image, Keyboard, Pressable, ScrollView, TextInput, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { space } from '@moodfood/tokens';
import { Icon, IconButton, Screen, SegmentedControl, Surface, Text, useTheme, type IconName } from '@moodfood/ui';
import { AddressRow, AddressSheet, LoadingBlock } from '../src/components/v2';
import { QuickChip } from '../src/components/v2/RecCards';
import { useCurrentAddress, type SwiggyAddress } from '../src/services/address';
import { fetchCurrentUser } from '../src/services/auth';
import { cachedPickNames } from '../src/services/moodRecs';
import { MIN_QUERY, clearRecentSearches, normaliseQuery, recentSearches, rememberSearch, search, type SearchTab } from '../src/services/search';
import { openSwiggyApp } from '../src/services/swiggy';
import type { MenuSearchHit, RestaurantHit } from '../src/services/swiggyOrder';
import { trackEvent } from '../src/utils/analytics';

const DEBOUNCE_MS = 450;
const POPULAR = ['Biryani', 'Pizza', 'Masala dosa', 'Burger', 'Momos', 'Paneer'];

export default function SearchScreen() {
  const router = useRouter();
  const { colors, dark } = useTheme();
  const params = useLocalSearchParams<{ q?: string; from?: string; tab?: SearchTab }>();
  const input = useRef<TextInput>(null);
  const [query, setQuery] = useState(params.q ?? '');
  const [tab, setTab] = useState<SearchTab>(params.tab === 'restaurants' ? 'restaurants' : 'dishes');
  const [dishes, setDishes] = useState<MenuSearchHit[] | null>(null);
  const [restaurants, setRestaurants] = useState<RestaurantHit[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [recent, setRecent] = useState<string[]>([]);
  const [linked, setLinked] = useState<boolean | null>(null);
  const { address, addresses, loading: addressLoading, refresh, select } = useCurrentAddress();
  const [addressOpen, setAddressOpen] = useState(false);
  const [addressRefreshing, setAddressRefreshing] = useState(false);
  // Only the newest request may land (a slow answer for "bir" must not replace "biryani").
  const run = useRef(0);

  useEffect(() => {
    void recentSearches().then(setRecent);
    void fetchCurrentUser().then((u) => setLinked(!!u?.swiggyLinked)).catch(() => setLinked(false));
  }, []);

  const q = normaliseQuery(query);
  const ready = q.length >= MIN_QUERY && !!address;

  const runSearch = useCallback(async (which: SearchTab, text: string, addressId: string) => {
    const id = ++run.current;
    setSearching(true);
    const out = await search(which, text, addressId);
    if (id !== run.current) return;
    if (which === 'dishes') setDishes(out as MenuSearchHit[]);
    else setRestaurants(out as RestaurantHit[]);
    setSearching(false);
    trackEvent('search_submitted', { tab: which, results: out.length, from: params.from ?? null });
  }, [params.from]);

  // Search as they type (debounced), for the open tab only; switching tabs searches the other one.
  useEffect(() => {
    if (!ready || !address) {
      run.current += 1;
      setSearching(false);
      setDishes(null);
      setRestaurants(null);
      return;
    }
    const t = setTimeout(() => void runSearch(tab, q, address.id), DEBOUNCE_MS);
    return () => clearTimeout(t);
  }, [q, tab, ready, address, runSearch]);

  const submit = (text = query) => {
    const t = normaliseQuery(text);
    if (t.length < MIN_QUERY) return;
    setQuery(t);
    void rememberSearch(t).then(setRecent);
  };

  const openDish = (h: MenuSearchHit, rank: number) => {
    if (!address) return;
    Keyboard.dismiss();
    void rememberSearch(q).then(setRecent);
    trackEvent('search_result_opened', { tab: 'dishes', rank });
    router.push({
      pathname: '/restaurant-menu',
      params: { restaurantId: h.restaurantId, addressId: address.id, restaurantName: h.restaurantName ?? '', dishName: h.name,
        initialMenuItemId: h.id, addInitial: '1' },
    });
  };
  const openRestaurant = (r: RestaurantHit, rank: number) => {
    if (!address) return;
    Keyboard.dismiss();
    void rememberSearch(q).then(setRecent);
    trackEvent('search_result_opened', { tab: 'restaurants', rank });
    router.push({ pathname: '/restaurant-menu', params: { restaurantId: r.id, addressId: address.id, restaurantName: r.name, view: 'menu' } });
  };
  const pickAddress = (a: SwiggyAddress) => {
    setAddressOpen(false);
    if (a.id === address?.id) return;
    trackEvent('address_changed', { from: 'search' });
    void select(a);
  };

  const results = tab === 'dishes' ? dishes : restaurants;
  const suggestions = [...new Set([...cachedPickNames(4), ...POPULAR])].slice(0, 8);

  return (
    <View style={{ flex: 1 }}>
      <StatusBar style={dark ? 'light' : 'dark'} />
      <Screen keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag">
        <View style={{ paddingHorizontal: space.gutter, paddingTop: 4, flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <IconButton icon="arrow_back" label="Back" size={44} onPress={() => (router.canGoBack() ? router.back() : router.replace('/home'))} />
          <View style={{ flex: 1, height: 48, borderRadius: 24, paddingHorizontal: 14, flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: colors.solid, borderWidth: 1, borderColor: colors.line }}>
            <Icon name="search" size={20} tone="ink2" />
            <TextInput
              ref={input}
              value={query}
              onChangeText={setQuery}
              onSubmitEditing={() => submit()}
              autoFocus
              placeholder="Search dishes or restaurants"
              placeholderTextColor={colors.ink2}
              returnKeyType="search"
              autoCorrect={false}
              accessibilityLabel="Search dishes or restaurants"
              style={{ flex: 1, height: '100%', color: colors.ink, fontFamily: 'Geist_400Regular', fontSize: 15 }}
            />
            {query ? <IconButton icon="close" label="Clear search" size={32} onPress={() => { setQuery(''); input.current?.focus(); }} /> : null}
          </View>
        </View>

        {address || addressLoading ? (
          <AddressRow address={address} loading={addressLoading} onPress={() => setAddressOpen(true)} style={{ marginTop: 10 }} />
        ) : null}

        {linked === false ? (
          <Notice icon="link" text="Connect Swiggy to search restaurants that deliver to you." action="Connect" onAction={() => router.push('/swiggy-connect')} />
        ) : linked && !addressLoading && !address ? (
          <Notice icon="location_on" text="Add a delivery address in the Swiggy app, then refresh." action="Refresh" onAction={() => void refresh()} />
        ) : q.length < MIN_QUERY ? (
          <View style={{ paddingTop: 18, gap: 18 }}>
            {recent.length ? (
              <View style={{ gap: 10 }}>
                <View style={{ paddingHorizontal: space.gutter, flexDirection: 'row', alignItems: 'center' }}>
                  <Text variant="label" tone="ink2" style={{ flex: 1 }}>Recent</Text>
                  <Pressable onPress={() => { void clearRecentSearches(); setRecent([]); }} hitSlop={10} accessibilityRole="button">
                    <Text variant="button13" tone="accText">Clear</Text>
                  </Pressable>
                </View>
                <Chips items={recent} icon="history" onPick={(t) => submit(t)} />
              </View>
            ) : null}
            <View style={{ gap: 10 }}>
              <Text variant="label" tone="ink2" style={{ paddingHorizontal: space.gutter }}>Try</Text>
              <Chips items={suggestions} icon="restaurant" onPick={(t) => submit(t)} />
            </View>
          </View>
        ) : (
          <>
            <SegmentedControl
              style={{ marginHorizontal: space.gutter, marginTop: 14 }}
              value={tab}
              onChange={setTab}
              options={[{ value: 'dishes', label: 'Dishes' }, { value: 'restaurants', label: 'Restaurants' }]}
            />
            {!results || searching ? (
              <LoadingBlock label={tab === 'dishes' ? `Finding ${q} near you` : 'Finding restaurants near you'} />
            ) : results.length === 0 ? (
              <Surface radius={20} padding={18} style={{ marginHorizontal: space.gutter, marginTop: 14, alignItems: 'center', gap: 10 }}>
                <Text variant="body14" tone="ink2" align="center">{`Nothing for “${q}” near you right now.`}</Text>
                <Pressable onPress={() => void openSwiggyApp(null, q)} accessibilityRole="button">
                  <Text variant="button13" tone="accText">Search in Swiggy instead</Text>
                </Pressable>
              </Surface>
            ) : (
              <View style={{ paddingHorizontal: space.gutter, paddingTop: 12, gap: 10 }}>
                {tab === 'dishes'
                  ? (results as MenuSearchHit[]).map((h, i) => <DishRow key={`${h.restaurantId}:${h.id}`} hit={h} onPress={() => openDish(h, i)} />)
                  : (results as RestaurantHit[]).map((r, i) => <RestaurantRow key={r.id} hit={r} onPress={() => openRestaurant(r, i)} />)}
              </View>
            )}
          </>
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

function Chips({ items, icon, onPick }: { items: string[]; icon: IconName; onPick: (t: string) => void }) {
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: 8, paddingHorizontal: space.gutter }}>
      {items.map((t) => <QuickChip key={t} icon={icon} label={t} onPress={() => onPick(t)} />)}
    </ScrollView>
  );
}

function Notice({ icon, text, action, onAction }: { icon: IconName; text: string; action: string; onAction: () => void }) {
  return (
    <Surface radius={20} padding={16} style={{ marginHorizontal: space.gutter, marginTop: 18, flexDirection: 'row', alignItems: 'center', gap: 12 }}>
      <Icon name={icon} size={22} tone="accText" />
      <Text variant="body13" style={{ flex: 1 }}>{text}</Text>
      <Pressable onPress={onAction} hitSlop={10} accessibilityRole="button">
        <Text variant="button13" tone="accText">{action}</Text>
      </Pressable>
    </Surface>
  );
}

function Thumb({ uri, icon }: { uri?: string | null; icon: IconName }) {
  const { colors } = useTheme();
  return uri ? <Image source={{ uri }} style={{ width: 56, height: 56, borderRadius: 14 }} /> : (
    <View style={{ width: 56, height: 56, borderRadius: 14, backgroundColor: colors.accSoft, alignItems: 'center', justifyContent: 'center' }}>
      <Icon name={icon} size={22} tone="accText" />
    </View>
  );
}

function DishRow({ hit: h, onPress }: { hit: MenuSearchHit; onPress: () => void }) {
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

function RestaurantRow({ hit: r, onPress }: { hit: RestaurantHit; onPress: () => void }) {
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

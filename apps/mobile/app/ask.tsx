// Ask MoodFood (global): chat about what to eat; answers come with live dishes and restaurants near the delivery
// address (the floating button on Home opens it). A dish opens its restaurant with the dish in the cart; a restaurant
// opens on its menu. Optional ?q= sends a first question; ?restaurant= / ?dish= say where they asked from.
import { useEffect, useRef, useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, TextInput, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { space } from '@moodfood/tokens';
import { Button, IconButton, Screen, Surface, Text, useTheme } from '@moodfood/ui';
import { AddressRow, AddressSheet, TopBar } from '../src/components/v2';
import { DishRow, RestaurantRow } from '../src/components/v2/ResultRows';
import { useCurrentAddress, type SwiggyAddress } from '../src/services/address';
import { askMoodFood, type AssistantAnswer, type AssistantTurn } from '../src/services/assistant';
import type { MenuSearchHit, RestaurantHit } from '../src/services/swiggyOrder';
import { trackEvent } from '../src/utils/analytics';

type Message = { role: 'user'; text: string } | { role: 'assistant'; text: string; answer?: AssistantAnswer };

const STARTERS = ['Something spicy under ₹300', 'Best biryani near me', 'A light breakfast', 'Late-night snacks'];

export default function AskScreen() {
  const router = useRouter();
  const { colors, dark } = useTheme();
  const params = useLocalSearchParams<{ q?: string; restaurant?: string; dish?: string }>();
  const [messages, setMessages] = useState<Message[]>([]);
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const scroll = useRef<ScrollView>(null);
  const { address, addresses, loading: addressLoading, refresh, select } = useCurrentAddress();
  const [addressOpen, setAddressOpen] = useState(false);
  const [addressRefreshing, setAddressRefreshing] = useState(false);
  const sentFirst = useRef(false);

  const send = async (text: string) => {
    const message = text.trim().slice(0, 1000);
    if (!message || busy) return;
    const turns: AssistantTurn[] = [...messages.map((m) => ({ role: m.role, content: m.text })), { role: 'user', content: message }];
    setMessages((m) => [...m, { role: 'user', text: message }]);
    setDraft('');
    setBusy(true);
    const out = await askMoodFood(turns, address?.id, { restaurantName: params.restaurant ?? null, dishName: params.dish ?? null });
    setBusy(false);
    setMessages((m) => [...m, 'error' in out ? { role: 'assistant', text: out.error } : { role: 'assistant', text: out.reply, answer: out }]);
  };

  // A question handed over (e.g. from search) goes out once the address is known.
  useEffect(() => {
    if (sentFirst.current || !params.q || addressLoading) return;
    sentFirst.current = true;
    void send(params.q);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params.q, addressLoading]);

  const openDish = (h: MenuSearchHit, rank: number) => {
    if (!address) return;
    trackEvent('search_result_opened', { tab: 'dishes', rank, from: 'ask' });
    router.push({ pathname: '/restaurant-menu', params: { restaurantId: h.restaurantId, addressId: address.id, restaurantName: h.restaurantName ?? '',
      dishName: h.name, initialMenuItemId: h.id, addInitial: '1' } });
  };
  const openRestaurant = (r: RestaurantHit, rank: number) => {
    if (!address) return;
    trackEvent('search_result_opened', { tab: 'restaurants', rank, from: 'ask' });
    router.push({ pathname: '/restaurant-menu', params: { restaurantId: r.id, addressId: address.id, restaurantName: r.name, view: 'menu' } });
  };
  const pickAddress = (a: SwiggyAddress) => {
    setAddressOpen(false);
    if (a.id === address?.id) return;
    trackEvent('address_changed', { from: 'ask' });
    void select(a);
  };

  const bubble = (m: Message, i: number) => {
    const mine = m.role === 'user';
    const a = m.role === 'assistant' ? m.answer : undefined;
    const lastUser = [...messages.slice(0, i)].reverse().find((x) => x.role === 'user')?.text;
    return (
      <View key={i} style={{ alignItems: mine ? 'flex-end' : 'flex-start', gap: 8 }}>
        <View style={{ maxWidth: '88%', backgroundColor: mine ? colors.accSoft : colors.surf, borderRadius: 16, paddingHorizontal: 14, paddingVertical: 10,
          borderWidth: mine ? 0 : 1, borderColor: colors.line }}>
          <Text variant="body14">{m.text}</Text>
        </View>
        {a?.dishes.length ? (
          <View style={{ width: '100%', gap: 8 }}>{a.dishes.map((h, r) => <DishRow key={`${h.restaurantId}:${h.id}`} hit={h} onPress={() => openDish(h, r)} />)}</View>
        ) : null}
        {a?.restaurants.length ? (
          <View style={{ width: '100%', gap: 8 }}>{a.restaurants.map((h, r) => <RestaurantRow key={h.id} hit={h} onPress={() => openRestaurant(h, r)} />)}</View>
        ) : null}
        {a?.addressRequired ? <Button label="Choose delivery address" size="sm" variant="glass" iconLeft="location_on" onPress={() => setAddressOpen(true)} /> : null}
        {/* Nothing came back for what they asked: let them look themselves. */}
        {a && !a.dishes.length && !a.restaurants.length && !a.addressRequired && i === messages.length - 1 && lastUser ? (
          <Button label="Search for it yourself" size="sm" variant="glass" iconLeft="search"
            onPress={() => router.push({ pathname: '/search', params: { from: 'ask', q: lastUser.slice(0, 80) } })} />
        ) : null}
      </View>
    );
  };

  return (
    <View style={{ flex: 1 }}>
      <StatusBar style={dark ? 'light' : 'dark'} />
      {/* The page stays put; only the conversation scrolls, so the composer is always on screen. */}
      <Screen scrollEnabled={false} contentContainerStyle={{ flexGrow: 1 }}>
        <TopBar title="Ask MoodFood" subtitle="Finds real dishes near you" onBack={() => (router.canGoBack() ? router.back() : router.replace('/home'))} />
        <AddressRow address={address} loading={addressLoading} onPress={() => setAddressOpen(true)} style={{ marginTop: 2 }} />
        <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <ScrollView ref={scroll} contentContainerStyle={{ padding: space.gutter, gap: 12 }} keyboardShouldPersistTaps="handled"
            onContentSizeChange={() => scroll.current?.scrollToEnd({ animated: true })}>
            {!messages.length ? (
              <Surface radius={20} padding={18} style={{ gap: 10 }}>
                <Text variant="bodyStrong16">What are you hungry for?</Text>
                <Text variant="caption13" tone="ink2">Tell me a dish, a craving or a budget. I search Swiggy near you, and I know what you usually order and what you can't eat.</Text>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                  {STARTERS.map((s) => <Button key={s} label={s} size="sm" variant="glass" disabled={busy} onPress={() => void send(s)} />)}
                </View>
              </Surface>
            ) : null}
            {messages.map(bubble)}
            {busy ? <Text variant="caption13" tone="ink2" accessibilityLiveRegion="polite">Looking near you…</Text> : null}
          </ScrollView>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: space.gutter, paddingBottom: 12, paddingTop: 8,
            borderTopWidth: 1, borderTopColor: colors.line }}>
            <TextInput value={draft} onChangeText={setDraft} placeholder="e.g. paneer, not too spicy" placeholderTextColor={colors.ink2}
              accessibilityLabel="Message Ask MoodFood" onSubmitEditing={(e) => void send(e.nativeEvent.text)} returnKeyType="send" editable={!busy}
              style={{ flex: 1, borderWidth: 1, borderColor: colors.line, color: colors.ink, borderRadius: 20, paddingHorizontal: 14, paddingVertical: 10 }} />
            <IconButton icon="arrow_upward" label="Send" onPress={() => void send(draft)} disabled={busy || !draft.trim()} />
          </View>
        </KeyboardAvoidingView>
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

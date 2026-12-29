// 2.0 Home: live context header, "Suggested for you" (the preference brain's picks
// for right now, one stretch) with the mood-based picks as the fallback, house badge
// and reveal, decision games, mood streak, and the v1 learning prompts.
import { useCallback, useEffect, useRef, useState } from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { WEATHER_SPECS, palette, space } from '@moodfood/tokens';
import { Button, Icon, IconButton, IconTile, Screen, SectionHeader, Surface, Text, useTheme, useToast, type IconName } from '@moodfood/ui';
import { AddressRow, AddressSheet, AppTabBar, ErrorBlock, LoadingBlock, LogoPill, PoweredBySwiggy } from '../src/components/v2';
import { AskMoodFoodFab } from '../src/components/v2/AskMoodFoodFab';
import { FloatingSearchBar, GlobalSearchBar } from '../src/components/v2/GlobalSearchBar';
import { kitchenCircleEnabled } from '../src/features/kitchen-circle/api';
import { ModeSwitch } from '../src/features/kitchen-circle/components';
import { HeroPick, QuickChip, RailCard } from '../src/components/v2/RecCards';
import PostMealPrompt from '../src/components/PostMealPrompt';
import ConsentCard from '../src/components/ConsentCard';
import PushOptInCard from '../src/components/PushOptInCard';
import NostalgiaPrompt from '../src/components/NostalgiaPrompt';
import TwinTasteSection from '../src/components/TwinTasteSection';
import { GAMES } from '../src/constants/games';
import { MOOD_COPY, TIME_COPY, WEATHER_COPY } from '../src/constants/copy';
import { useLiveMood } from '../src/context/LiveMood';
import { getActiveOrder, isTerminal, type ActiveOrder } from '../src/services/activeOrder';
import { onAddressChange, useCurrentAddress, type SwiggyAddress } from '../src/services/address';
import { fetchCurrentUser } from '../src/services/auth';
import { fetchBrain, fetchSuggestions, refreshHistory, unseenHouseEvent, type Brain, type Suggestions } from '../src/services/brain';
import { hasCheckedInToday } from '../src/services/moodState';
import { readHomeHeader, writeHomeHeader, type HomeHeader } from '../src/services/homeHeaderCache';
import { getMoodRecommendations, resolveAddressId } from '../src/services/moodRecs';
import { fetchNotifications } from '../src/services/notifications';
import { markNostalgiaPromptShown, shouldShowNostalgiaPrompt } from '../src/services/nostalgiaGate';
import { openMeal, useStartOrder } from '../src/services/orderFlow';
import { fetchStreak } from '../src/services/quests';
import { fetchLearnedProfile, flushSignals } from '../src/services/signals';
import type { LearnedProfile, RecommendationResponse } from '../src/types';
import { trackEvent } from '../src/utils/analytics';
import { recView } from '../src/utils/recView';

// How long the hero waits for "Suggested for you" before showing the mood picks.
const SUGGEST_WAIT_MS = 10_000;

// Ask for today's check-in once per app session; "Skip" then sticks.
let promptedCheckinThisSession = false;

export default function HomeScreen() {
  const router = useRouter();
  const { order, ordering } = useStartOrder(router);
  const toast = useToast();
  const { colors, dark } = useTheme();
  const { time, weather, mood, temperature } = useLiveMood();
  const [name, setName] = useState<string | null>(null);
  const [streak, setStreak] = useState(0);
  const [unread, setUnread] = useState(0);
  const [profile, setProfile] = useState<LearnedProfile | null>(null);
  const [checkedIn, setCheckedIn] = useState(true);
  const [showNostalgia, setShowNostalgia] = useState(false);
  const [recs, setRecs] = useState<RecommendationResponse | null>(null);
  const [recsError, setRecsError] = useState<string | null>(null);
  const [allGames, setAllGames] = useState(false);
  const [liveOrder, setLiveOrder] = useState<ActiveOrder | null>(null);
  const [brain, setBrain] = useState<Brain | null>(null);
  const [suggested, setSuggested] = useState<Suggestions | null>(null);
  // Mood picks wait for "Suggested for you" so the hero doesn't paint one dish and swap to another.
  const [suggestDone, setSuggestDone] = useState(false);
  const loadedFor = useRef<string | null>(null);
  // KitchenCircle can be switched off server-side; then MoodFood shows no switch at all.
  const [kcEnabled, setKcEnabled] = useState(false);
  useEffect(() => { void kitchenCircleEnabled().then(setKcEnabled); }, []);
  // Top bar as it was last shown, until the live values land; hidden for the moment the cache takes to read.
  const [cached, setCached] = useState<HomeHeader | null>(null);
  const [linked, setLinked] = useState<boolean | null>(null);
  useEffect(() => { void readHomeHeader().then(setCached); }, []);
  useEffect(() => { if (temperature != null) void writeHomeHeader({ temperature }); }, [temperature]);

  // Where it delivers: shown under the bar (last time's until Swiggy answers), changed from the sheet.
  const swiggyOn = linked ?? cached?.linked ?? false;
  const { address: liveAddress, addresses, loading: addressLoading, refresh: refreshAddresses, select: selectAddress } = useCurrentAddress(swiggyOn);
  const [addressOpen, setAddressOpen] = useState(false);
  const [addressRefreshing, setAddressRefreshing] = useState(false);
  const [recsKey, setRecsKey] = useState(0);
  // Search stays in reach: once the inline bar scrolls off, the same bar floats under the status bar.
  const searchBottom = useRef(0);
  const [floatSearch, setFloatSearch] = useState(false);
  useEffect(() => { if (liveAddress) void writeHomeHeader({ address: liveAddress }); }, [liveAddress]);
  const shownAddress = liveAddress ?? (addressLoading ? cached?.address ?? null : null);

  // "Suggested for you" for the current address, capped so a slow brain falls back to the mood picks.
  const suggestRun = useRef(0);
  const loadSuggested = useCallback((isCancelled: () => boolean) => {
    const run = ++suggestRun.current;
    void Promise.race([
      resolveAddressId()
        .catch(() => undefined)
        .then((addressId) => fetchSuggestions({ addressId })),
      new Promise<'timeout'>((r) => setTimeout(() => r('timeout'), SUGGEST_WAIT_MS)),
    ]).then((sug) => {
      if (isCancelled() || run !== suggestRun.current) return;
      // A timeout keeps whatever was showing; a real answer (even "none") replaces it.
      if (sug !== 'timeout') setSuggested(sug?.recommendations.length ? sug : null);
      setSuggestDone(true);
    });
  }, []);

  useEffect(() => {
    trackEvent('landing_page_viewed');
    fetchCurrentUser()
      .then((u) => {
        const first = u?.name?.split(' ')[0] ?? null;
        setName(first);
        setLinked(!!u?.swiggyLinked);
        void writeHomeHeader({ name: first, linked: !!u?.swiggyLinked });
        if (u?.swiggyLinked) void refreshHistory(); // new orders before they leave Swiggy's short window
      })
      .catch(() => {});
  }, []);

  useFocusEffect(
    useCallback(() => {
      let cancelled = false;
      (async () => {
        void flushSignals();
        getActiveOrder().then((o) => !cancelled && setLiveOrder(o && !isTerminal(o.step) ? o : null));
        const done = await hasCheckedInToday();
        if (cancelled) return;
        setCheckedIn(done);
        if (!done && !promptedCheckinThisSession) {
          promptedCheckinThisSession = true;
          router.push({ pathname: '/mood-checkin', params: { next: '/home' } });
          return;
        }
        // Started before the other loads (it decides the hero); capped so a slow brain falls back to mood picks.
        loadSuggested(() => cancelled);
        const [learned, s, notifs, b] = await Promise.all([
          fetchLearnedProfile().catch(() => null),
          fetchStreak().catch(() => 0),
          fetchNotifications().catch(() => ({ unreadCount: 0 })),
          fetchBrain(),
        ]);
        if (cancelled) return;
        setProfile(learned);
        setBrain(b);
        if (await unseenHouseEvent(b?.house)) {
          router.push('/house-reveal');
          return;
        }
        setStreak(s);
        setUnread(notifs.unreadCount || 0);
        const sorted = b?.house?.status === 'sorted' ? b.house.house_info : null;
        void writeHomeHeader({ unread: notifs.unreadCount || 0, ...(b ? { house: sorted ? { name: sorted.name, crest: sorted.crest } : null } : {}) });
        if (await shouldShowNostalgiaPrompt()) setShowNostalgia(true);
      })();
      return () => {
        cancelled = true;
      };
    }, [router, loadSuggested]),
  );

  // Delivery address changed (here or at checkout): new restaurants, so new live picks (both caches key on it).
  useEffect(() => onAddressChange((a) => {
    if (a) void writeHomeHeader({ address: a });
    setSuggested(null);
    setSuggestDone(false);
    loadSuggested(() => false);
    loadedFor.current = null;
    setRecs(null);
    setRecsKey((k) => k + 1);
  }), [loadSuggested]);
  const onAddressPicked = (a: SwiggyAddress) => {
    setAddressOpen(false);
    if (a.id === liveAddress?.id) return;
    trackEvent('address_changed', { from: 'home' });
    void selectAddress(a); // saves first, then tells the listener above
  };

  const loadRecs = useCallback(async () => {
    setRecsError(null);
    try {
      setRecs(await getMoodRecommendations(mood));
    } catch (e) {
      setRecsError(e instanceof Error ? e.message : 'Could not load your picks');
    }
  }, [mood]);

  useEffect(() => {
    if (loadedFor.current === mood) return;
    loadedFor.current = mood;
    setRecs(null);
    void loadRecs();
  }, [mood, loadRecs, recsKey]);

  const t = TIME_COPY[time];
  const w = WEATHER_SPECS[weather];
  // Suggested for you (brain) when it has picks; otherwise the mood-based recommendations.
  const list = suggested?.recommendations ?? (suggestDone ? recs?.recommendations : null) ?? [];
  const top = list[0];
  const topV = top ? recView(top) : null;
  const reasonFor = (r: (typeof list)[number]) => (suggested && r.dish?.id ? suggested.reasons[r.dish.id] : undefined);
  const momentLabel = suggested ? `${suggested.daytype} ${suggested.slot.replace('_', ' ')}` : null;
  // Until the brain answers, keep last time's badge (a failed fetch also keeps it rather than flashing it away).
  const house = brain ? (brain.house?.status === 'sorted' ? brain.house.house_info : null) : (cached?.house ?? null);
  const shownName = name ?? cached?.name ?? null;
  const shownUnread = brain ? unread : Math.max(unread, cached?.unread ?? 0);
  const shownTemp = temperature ?? cached?.temperature ?? null;
  const games = allGames ? GAMES : GAMES.slice(0, 4);
  const openGame = (g: (typeof GAMES)[number]) => (g.comingSoon ? toast(`${g.title} is coming soon`) : router.push(g.route as never));

  const quick: Array<{ icon: IconName; label: string; go: () => void }> = [
    { icon: 'bolt', label: 'Quick pick', go: () => router.push('/games/wheel') },
    { icon: 'sentiment_satisfied', label: 'All my matches', go: () => router.replace('/recommendations') },
    ...(profile?.mode === 'mind_reader' ? [{ icon: 'auto_awesome' as IconName, label: 'Read my mind', go: () => router.push('/mind-reader') }] : []),
    { icon: 'history', label: 'Order again', go: () => router.push('/history') },
  ];

  return (
    <View style={{ flex: 1 }}>
      <StatusBar style={dark ? 'light' : 'dark'} />
      <Screen
        withTabBar
        overlay={<><FloatingSearchBar visible={floatSearch} from="home" /><AskMoodFoodFab from="home" compact={floatSearch} /><AppTabBar /></>}
        scrollEventThrottle={32}
        onScroll={(e) => {
          const past = searchBottom.current > 0 && e.nativeEvent.contentOffset.y > searchBottom.current;
          if (past !== floatSearch) setFloatSearch(past);
        }}
      >
        <View style={{ paddingHorizontal: space.gutter, paddingTop: 6, flexDirection: 'row', alignItems: 'center', gap: 8, opacity: cached ? 1 : 0 }}>
          <LogoPill />
          <Surface radius={20} style={{ height: 40, minWidth: 96, paddingLeft: 10, paddingRight: 14, flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <Icon name={w.icon as IconName} size={19} tone="accText" />
            <Text variant="caption13" style={{ fontFamily: 'Geist_500Medium' }}>
              {shownTemp != null ? `${Math.round(shownTemp)}° · ${w.label}` : w.label}
            </Text>
          </Surface>
          {house ? (
            <Pressable
              onPress={() => router.push('/house')}
              accessibilityRole="button"
              accessibilityLabel={`Your house: ${house.name}`}
              style={{ height: 40, paddingHorizontal: 12, borderRadius: 20, flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: colors.surf, borderWidth: 1, borderColor: colors.line }}
            >
              <Text variant="body15">{house.crest}</Text>
              <Text variant="caption13" numberOfLines={1} style={{ fontFamily: 'Geist_500Medium', maxWidth: 110 }}>{house.name}</Text>
            </Pressable>
          ) : null}
          <IconButton icon="notifications" label={shownUnread ? `Notifications, ${shownUnread} unread` : 'Notifications'} size={40} badge={shownUnread > 0} style={{ marginLeft: 'auto' }} onPress={() => router.push('/notifications')} />
          <Pressable
            onPress={() => router.replace('/profile')}
            accessibilityRole="button"
            accessibilityLabel="Your profile"
            style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: colors.acc, alignItems: 'center', justifyContent: 'center' }}
          >
            <Text variant="bodyStrong15" style={{ fontFamily: 'BricolageGrotesque_700Bold' }} color={colors.onAcc}>
              {(shownName?.[0] ?? '·').toUpperCase()}
            </Text>
          </Pressable>
        </View>

        {swiggyOn ? (
          <AddressRow address={shownAddress} loading={addressLoading} onPress={() => setAddressOpen(true)} style={{ marginTop: 10 }} />
        ) : linked === false ? (
          <Pressable onPress={() => router.push('/swiggy-connect')} accessibilityRole="button" style={{ marginHorizontal: space.gutter, marginTop: 10, flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 32 }}>
            <Icon name="location_on" size={18} tone="accText" />
            <Text variant="caption13" tone="accText" style={{ fontFamily: 'Geist_500Medium' }}>Connect Swiggy to order to your address</Text>
          </Pressable>
        ) : null}

        <View onLayout={(e) => { searchBottom.current = e.nativeEvent.layout.y + e.nativeEvent.layout.height; }}>
          <GlobalSearchBar from="home" style={{ marginTop: 12 }} />
        </View>

        {liveOrder ? <LiveOrderBanner order={liveOrder} onPress={() => router.push({ pathname: '/order/track', params: { orderId: liveOrder.orderId } })} /> : null}

        {kcEnabled ? <ModeSwitch value="moodfood" onChange={() => router.push('/kitchen-circle' as never)} style={{ paddingHorizontal: space.gutter, paddingTop: 18 }} /> : null}

        <View style={{ paddingHorizontal: space.page, paddingTop: 18 }}>
          <Text variant="body15" tone="ink2">{t.greet(shownName)}</Text>
          <Text variant="display40" style={{ marginTop: 6 }} accessibilityRole="header">{t.hero}</Text>
          <Pressable
            onPress={() => router.push({ pathname: '/mood-checkin', params: { next: '/home' } })}
            accessibilityRole="button"
            style={{ marginTop: 16, alignSelf: 'flex-start', height: 36, paddingLeft: 8, paddingRight: 14, borderRadius: 18, flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: colors.surf, borderWidth: 1, borderColor: colors.line }}
          >
            <View style={{ width: 20, height: 20, borderRadius: 10, backgroundColor: colors.acc }} />
            <Text variant="caption13" style={{ fontFamily: 'Geist_500Medium' }}>{checkedIn ? `Feeling ${MOOD_COPY[mood].lower}` : 'How are you feeling?'}</Text>
            <Text variant="button13" tone="accText">{checkedIn ? '· Re-check' : '· Check in'}</Text>
          </Pressable>
        </View>

        <ConsentCard />
        <PushOptInCard ready={checkedIn} />

        <Surface radius={18} style={{ marginHorizontal: space.gutter, marginTop: 20, paddingVertical: 12, paddingHorizontal: 14, flexDirection: 'row', gap: 12, alignItems: 'center' }}>
          <Icon name={w.icon as IconName} size={22} tone="accText" />
          <Text variant="body13" style={{ flex: 1 }}>{WEATHER_COPY[weather].insight}</Text>
        </Surface>

        <View style={{ marginTop: 14 }}>
          {topV && top ? (
            <HeroPick
              v={topV}
              height={410}
              eyebrow={momentLabel ? `Suggested for you · ${momentLabel}` : `Your ${t.meal} pick`}
              topFor={suggested ? (reasonFor(top)?.kind === 'stretch' ? '🧭 Something new' : undefined) : WEATHER_COPY[weather].topFor}
              why={reasonFor(top)?.text ?? topV.why}
              onOpen={() => openMeal(router, top, 0)}
              actions={
                <>
                  <Button label="Order now" size="md" style={{ flex: 1 }} loading={ordering} onPress={() => void order(top)} />
                  <Button label="See why" size="md" variant="photo" onPress={() => openMeal(router, top, 0)} />
                </>
              }
            />
          ) : recsError && suggestDone ? (
            <ErrorBlock message={recsError} onRetry={loadRecs} />
          ) : (
            <LoadingBlock label="Finding tonight's pick" />
          )}
        </View>
        <View style={{ paddingHorizontal: space.page, paddingTop: 10, flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <Icon name="tune" size={15} tone="ink2" />
          <Text variant="micro12" tone="ink2">
            {suggested ? 'Based on what you order, when you order it, and today' : 'Based on your mood, the weather and the time of day'}
          </Text>
        </View>

        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingHorizontal: space.gutter, paddingTop: 18, paddingBottom: 2 }}>
          {quick.map((q) => (
            <QuickChip key={q.label} icon={q.icon} label={q.label} onPress={q.go} />
          ))}
        </ScrollView>

        {list.length > 1 ? (
          <>
            <SectionHeader title={suggested ? 'Also suggested for you' : 'More for your mood'} action="See all" onAction={() => router.replace('/recommendations')} />
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 12, paddingHorizontal: space.gutter }}>
              {list.slice(1, 5).map((r, i) => (
                <RailCard
                  key={r.id}
                  v={recView(r)}
                  badge={reasonFor(r)?.kind === 'stretch' ? '🧭 Something new' : undefined}
                  note={reasonFor(r)?.text}
                  onOpen={() => openMeal(router, r, i + 1)}
                />
              ))}
            </ScrollView>
          </>
        ) : null}

        <PostMealPrompt />
        {showNostalgia ? (
          <NostalgiaPrompt
            onDismiss={() => {
              setShowNostalgia(false);
              void markNostalgiaPromptShown();
            }}
          />
        ) : null}

        <SectionHeader title="Can't decide? Play it out" action={allGames ? 'Fewer' : 'All games'} onAction={() => setAllGames(!allGames)} />
        <View style={{ paddingHorizontal: space.gutter, flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
          {games.map((g) => (
            <Pressable key={g.id} onPress={() => openGame(g)} accessibilityRole="button" accessibilityLabel={g.title} style={{ flexBasis: '47%', flexGrow: 1 }}>
              <Surface radius={24} padding={16} style={{ minHeight: 156, gap: 8 }}>
                <IconTile icon={g.icon} hue={g.hue} />
                <Text variant="title17" style={{ marginTop: 4 }}>{g.title}</Text>
                <Text variant="caption12" tone="ink2">{g.desc}</Text>
                <Text variant="labelSmall" tone="ink2" style={{ marginTop: 'auto' }}>{g.comingSoon ? 'Soon' : g.time}</Text>
              </Surface>
            </Pressable>
          ))}
        </View>

        <Pressable onPress={() => router.push('/quests')} accessibilityRole="button" accessibilityLabel={`Mood streak, ${streak} days`}>
          <Surface kind="solid" elevated radius={26} padding={18} style={{ marginHorizontal: space.gutter, marginTop: 14, gap: 14 }}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' }}>
              <View>
                <Text variant="label" tone="ink2">Mood streak</Text>
                <Text variant="display28" style={{ marginTop: 2 }}>{`${streak} ${streak === 1 ? 'day' : 'days'}`}</Text>
              </View>
              <Icon name="local_fire_department" size={30} tone="accText" filled={streak > 0} />
            </View>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
              {Array.from({ length: 7 }, (_, k) => (
                <View
                  key={k}
                  style={{ width: 30, height: 30, borderRadius: 10, backgroundColor: k < Math.min(streak, 7) ? colors.acc : colors.track, opacity: k < Math.min(streak, 7) ? 1 : 0.6 }}
                />
              ))}
            </View>
            <Text variant="caption13" tone="ink2">
              {checkedIn ? 'Checked in today. See your quests and badges.' : 'Check in today to keep your streak going.'}
            </Text>
          </Surface>
        </Pressable>

        <TwinTasteSection />
        <PoweredBySwiggy style={{ paddingTop: 28 }} />
      </Screen>
      <AddressSheet
        visible={addressOpen}
        addresses={addresses}
        currentId={liveAddress?.id}
        onSelect={onAddressPicked}
        onClose={() => setAddressOpen(false)}
        refreshing={addressRefreshing}
        onRefresh={() => { setAddressRefreshing(true); void refreshAddresses().finally(() => setAddressRefreshing(false)); }}
      />
    </View>
  );
}

const STAGE: Record<string, { label: string; progress: number }> = {
  placed: { label: 'Order confirmed', progress: 0.08 },
  preparing: { label: "Kitchen's on it", progress: 0.3 },
  on_the_way: { label: 'On the way', progress: 0.7 },
};

/** Dark "live order" strip at the top of home (design: home live banner). */
function LiveOrderBanner({ order, onPress }: { order: ActiveOrder; onPress: () => void }) {
  const { colors } = useTheme();
  const stage = STAGE[order.step] ?? STAGE.placed;
  const eta = order.liveEta || order.eta;
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`Live order from ${order.restaurant}. ${stage.label}. Open tracking.`}
      style={{ marginHorizontal: space.gutter, marginTop: 16, paddingVertical: 12, paddingHorizontal: 14, borderRadius: 20, backgroundColor: palette.night, gap: 10, boxShadow: '0px 16px 30px -16px rgba(0,0,0,0.6)' }}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <View style={{ width: 38, height: 38, borderRadius: 12, backgroundColor: colors.acc, alignItems: 'center', justifyContent: 'center' }}>
          <Icon name="two_wheeler" size={22} color={palette.onAccent} />
        </View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text variant="bodyStrong14" color={palette.white}>{eta ? `Arriving in ${eta}` : stage.label}</Text>
          <Text variant="micro12" color="rgba(255,255,255,0.65)" numberOfLines={1} style={{ marginTop: 2 }}>{`${stage.label} · ${order.restaurant}`}</Text>
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
          <View style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: palette.success }} />
          <Text variant="labelSmall" color={palette.success} style={{ fontFamily: 'GeistMono_500Medium' }}>LIVE</Text>
        </View>
      </View>
      <View style={{ height: 4, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.14)', overflow: 'hidden' }}>
        <View style={{ height: '100%', width: `${stage.progress * 100}%`, borderRadius: 2, backgroundColor: colors.acc }} />
      </View>
    </Pressable>
  );
}

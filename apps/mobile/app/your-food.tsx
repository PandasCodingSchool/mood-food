// Your Food: a calm picture of how you eat, month by month — variety, home vs ordered, cuisines, routines and
// favourites — from your orders and the home meals you confirmed. No calories, prices or judgement. The month's
// recap can be shared (no prices, no restaurant names).
import { useCallback, useEffect, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Share, View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { space } from '@moodfood/tokens';
import { Button, IconButton, ListRow, Screen, SectionHeader, Surface, Text, Toggle, useTheme } from '@moodfood/ui';
import { ErrorBlock, LoadingBlock, TopBar } from '../src/components/v2';
import { useFlag, useFlagState } from '../src/hooks/useFlags';
import { fetchYourFood, type YourFood } from '../src/services/yourFood';
import { trackEvent } from '../src/utils/analytics';

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const rupees = (n: number) => `₹${n.toLocaleString('en-IN')}`;
// Spend is opt-in and only for this person on this device (PRD §5.2).
const SPEND_KEY = 'yourfood_show_spend';

export default function YourFoodScreen() {
  const router = useRouter();
  const { colors, dark } = useTheme();
  const enabled = useFlagState('your_food');
  const journal = useFlag('mood_journal');
  const [data, setData] = useState<YourFood | null>(null);
  const [month, setMonth] = useState<string | undefined>(undefined);
  const [error, setError] = useState(false);
  const [showSpend, setShowSpend] = useState<boolean | null>(null);
  useEffect(() => {
    AsyncStorage.getItem(SPEND_KEY).then((v) => setShowSpend(v === '1')).catch(() => setShowSpend(false));
  }, []);

  const load = useCallback(async (m?: string) => {
    if (showSpend === null) return;
    setError(false);
    const out = await fetchYourFood(m, showSpend);
    if (!out) setError(true);
    else setData(out);
  }, [showSpend]);
  useFocusEffect(useCallback(() => void load(month), [load, month]));
  const toggleSpend = (on: boolean) => {
    setShowSpend(on);
    void AsyncStorage.setItem(SPEND_KEY, on ? '1' : '0').catch(() => {});
  };

  // `months` is newest first; step through the months that have meals (and this one).
  const at = data ? data.months.indexOf(data.month) : -1;
  const older = data && at >= 0 && at < data.months.length - 1 ? data.months[at + 1] : null;
  const newer = data && at > 0 ? data.months[at - 1] : null;

  const share = () => {
    if (!data) return;
    trackEvent('recap_shared', { month: data.month, lines: data.recap.lines.length });
    void Share.share({ message: [`${data.recap.title} 🍲`, ...data.recap.lines.map((l) => `• ${l}`), '', 'via MoodFood'].join('\n') });
  };

  const body = (d: YourFood) => {
    const { variety: v, home_vs_ordered: h, cuisines: c, routines, favourites: f } = d.cards;
    const most = Math.max(1, ...h.weeks.map((w) => w.home + w.ordered));
    return (
      <>
        <Surface radius={24} padding={18} style={{ marginHorizontal: space.gutter, marginTop: 12, gap: 8, backgroundColor: colors.accSoft }}>
          <Text variant="title19">{d.recap.title}</Text>
          {d.recap.lines.map((l) => <Text key={l} variant="body14">• {l}</Text>)}
          <Button label="Share your month" size="sm" variant="glass" iconLeft="ios_share" onPress={share} style={{ alignSelf: 'flex-start', marginTop: 4 }} />
        </Surface>

        <SectionHeader title="Variety" />
        <Surface radius={22} padding={16} style={{ marginHorizontal: space.gutter, gap: 6 }}>
          <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 8 }}>
            <Text variant="display36">{v.dishes}</Text>
            <Text variant="body14" tone="ink2">{`different dishes · ${plural(v.cuisines, 'cuisine')}`}</Text>
          </View>
          <Text variant="caption12" tone="ink2">{`Last month: ${plural(v.last_month.dishes, 'dish', 'dishes')}, ${plural(v.last_month.cuisines, 'cuisine')}`}</Text>
          {v.new_count ? <Text variant="body14">{`New for you: ${v.new_dishes.join(', ')}${v.new_count > v.new_dishes.length ? ` and ${v.new_count - v.new_dishes.length} more` : ''}`}</Text> : null}
        </Surface>

        <SectionHeader title="Home and ordered" />
        <Surface radius={22} padding={16} style={{ marginHorizontal: space.gutter, gap: 10 }}>
          <Text variant="body14">{`${plural(h.home, 'home-cooked meal')} · ${h.ordered} ordered in${h.eaten_out ? ` · ${h.eaten_out} eaten out` : ''}`}</Text>
          {h.weeks.map((w) => (
            <View key={w.week_start} style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <Text variant="caption12" tone="ink2" style={{ width: 52 }}>{new Date(`${w.week_start}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}</Text>
              <View style={{ flex: 1, flexDirection: 'row', height: 12, borderRadius: 6, overflow: 'hidden', backgroundColor: colors.line }}
                accessibilityLabel={`Week of ${w.week_start}: ${w.home} at home, ${w.ordered} ordered`}>
                <View style={{ width: `${(w.home / most) * 100}%`, backgroundColor: colors.acc }} />
                <View style={{ width: `${(w.ordered / most) * 100}%`, backgroundColor: colors.ink2 }} />
              </View>
            </View>
          ))}
          <View style={{ flexDirection: 'row', gap: 14 }}>
            <Text variant="caption12" tone="ink2"><Text variant="caption12" color={colors.acc}>■</Text> Home</Text>
            <Text variant="caption12" tone="ink2"><Text variant="caption12" color={colors.ink2}>■</Text> Ordered</Text>
          </View>
          {h.planned_unconfirmed ? (
            <Text variant="caption12" tone="ink2">{`${plural(h.planned_unconfirmed, 'planned home meal')} not counted yet — they count once someone confirms them in KitchenCircle.`}</Text>
          ) : null}
        </Surface>

        {c.top.length ? (
          <>
            <SectionHeader title="Cuisines" />
            <Surface radius={22} padding={16} style={{ marginHorizontal: space.gutter, gap: 6 }}>
              {c.top.map((x) => (
                <View key={x.cuisine} style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                  <Text variant="body14">{x.cuisine}</Text>
                  <Text variant="body14" tone="ink2">{`×${x.count}`}</Text>
                </View>
              ))}
              {c.first_time.length ? <Text variant="caption12" tone="accText">{`Explored for the first time: ${c.first_time.join(', ')}`}</Text> : null}
            </Surface>
          </>
        ) : null}

        {routines.length ? (
          <>
            <SectionHeader title="Your routines" />
            <Surface radius={22} padding={16} style={{ marginHorizontal: space.gutter, gap: 6 }}>
              {routines.map((r) => <Text key={r} variant="body14">{r}</Text>)}
            </Surface>
          </>
        ) : null}

        {f.loved_at_home.length || f.reordered.length ? (
          <>
            <SectionHeader title="Favourites" />
            <Surface radius={22} padding={16} style={{ marginHorizontal: space.gutter, gap: 6 }}>
              {f.loved_at_home.length ? <Text variant="body14">{`Loved at home: ${f.loved_at_home.join(', ')}`}</Text> : null}
              {f.reordered.map((r) => <Text key={r.name} variant="body14">{`${r.name} · ordered ${r.times}×`}</Text>)}
            </Surface>
          </>
        ) : null}
      </>
    );
  };

  return (
    <View style={{ flex: 1 }}>
      <StatusBar style={dark ? 'light' : 'dark'} />
      <Screen>
        <TopBar title="Your Food" subtitle="Only you can see this" onBack={() => router.back()} />
        {enabled === false ? (
          <ErrorBlock message="Your Food isn't available yet." />
        ) : error ? (
          <ErrorBlock message="Couldn't load your food" onRetry={() => void load(month)} />
        ) : !data || enabled === null ? (
          <LoadingBlock label="Adding it up" />
        ) : (
          <View style={{ paddingBottom: 48 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 12, paddingTop: 8 }}>
              <IconButton icon="chevron_left" label="Earlier month" size={36} disabled={!older} onPress={() => older && setMonth(older)} />
              <Text variant="bodyStrong16" style={{ minWidth: 140 }} align="center">{data.label}</Text>
              <IconButton icon="chevron_right" label="Later month" size={36} disabled={!newer} onPress={() => newer && setMonth(newer)} />
            </View>
            {journal ? (
              <Surface radius={22} padding={0} style={{ marginHorizontal: space.gutter, marginTop: 12 }}>
                <ListRow icon="mood" title="Mood & Food" meta="Your journal" onPress={() => router.push('/mood-journal')} />
              </Surface>
            ) : null}
            {data.has_data ? body(data) : (
              <Surface radius={24} padding={20} style={{ marginHorizontal: space.gutter, marginTop: 12, alignItems: 'center', gap: 6 }}>
                <Text variant="title19" align="center">{`Nothing for ${data.label} yet`}</Text>
                <Text variant="body14" tone="ink2" align="center">Orders and the home meals you confirm in KitchenCircle show up here.</Text>
              </Surface>
            )}
            <SectionHeader title="Spend" />
            <Surface radius={22} padding={16} style={{ marginHorizontal: space.gutter, gap: 8 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                <Text variant="bodyStrong14" style={{ flex: 1 }}>Show what I spent</Text>
                <Toggle label="Show what I spent" value={!!showSpend} onChange={toggleSpend} />
              </View>
              {showSpend && data.cards.spend ? (
                <>
                  <Text variant="body14">{`Food orders: ${rupees(data.cards.spend.food_orders)} (${plural(data.cards.spend.food_order_count, 'order')})`}</Text>
                  <Text variant="body14">{`Groceries: ${rupees(data.cards.spend.groceries)} (${plural(data.cards.spend.grocery_order_count, 'order')})`}</Text>
                </>
              ) : <Text variant="caption12" tone="ink2">Off by default. Only you see it, and it never goes in your shared recap.</Text>}
            </Surface>
            <Text variant="caption12" tone="ink2" align="center" style={{ marginTop: 18, paddingHorizontal: space.page }}>
              From your orders and confirmed home meals. No calories, no prices, no judgement.
            </Text>
          </View>
        )}
      </Screen>
    </View>
  );
}

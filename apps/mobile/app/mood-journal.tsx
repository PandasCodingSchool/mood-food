// Mood & Food journal: each day's check-in next to what you ate. Patterns ("On high-energy days you try new dishes
// more often") need your OK to use check-ins and 8+ check-ins in 30 days; they are about food choices only, never
// mood as a problem. You can pause patterns, delete a day, or delete all mood history.
import { useCallback, useState } from 'react';
import { View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { space } from '@moodfood/tokens';
import { Button, Icon, IconButton, Screen, SectionHeader, Surface, Text, Toggle, useTheme, useToast } from '@moodfood/ui';
import { ErrorBlock, LoadingBlock, TopBar } from '../src/components/v2';
import { MOOD_COPY } from '../src/constants/copy';
import { useLiveMood } from '../src/context/LiveMood';
import { useFlagState } from '../src/hooks/useFlags';
import { saveConsents } from '../src/services/memory';
import { today } from '../src/services/moodState';
import { deleteCheckins, fetchJournal, type Journal, type JournalDay } from '../src/services/yourFood';

// Same words as the check-in screen, by its 1–5 bars (levels are saved ×2).
const WORDS = {
  energy: ['Running on empty', 'Low', 'Steady', 'Good', 'Buzzing'],
  hunger: ['Snacky', 'Peckish', 'Hungry', 'Very hungry', 'Starving'],
  social: ['Solo', 'Duo', 'Small group', 'Friends over', 'Party'],
} as const;
const word = (k: keyof typeof WORDS, v: number | null) => (v == null ? null : WORDS[k][Math.min(4, Math.max(0, Math.round(v / 2) - 1))]);
const cap = (w: string) => w[0].toUpperCase() + w.slice(1);
const shift = (month: string, by: number) => {
  const [y, m] = month.split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 1 + by, 1));
  return d.toISOString().slice(0, 7);
};

export default function MoodJournalScreen() {
  const router = useRouter();
  const toast = useToast();
  const { colors, dark } = useTheme();
  const { refreshMood } = useLiveMood();
  const enabled = useFlagState('mood_journal');
  const [data, setData] = useState<Journal | null>(null);
  const [month, setMonth] = useState<string | undefined>(undefined);
  const [error, setError] = useState(false);
  const [busy, setBusy] = useState(false);
  // Inline confirms (Alert.alert is a no-op on web): the day being confirmed, or 'all'.
  const [confirming, setConfirming] = useState<string | null>(null);

  const load = useCallback(async (m?: string) => {
    setError(false);
    const out = await fetchJournal(m);
    if (!out) setError(true);
    else setData(out);
  }, []);
  useFocusEffect(useCallback(() => void load(month), [load, month]));

  const setPatterns = async (on: boolean) => {
    setBusy(true);
    const ok = await saveConsents({ mood: on });
    if (ok) await load(month);
    else toast("Couldn't save that — try again");
    setBusy(false);
  };

  const remove = async (day?: string) => {
    setBusy(true);
    const out = await deleteCheckins(day);
    setBusy(false);
    setConfirming(null);
    if (!out) return toast("Couldn't delete that — try again");
    await refreshMood();
    setData(day ? out : { ...out, month: data?.month ?? out.month, label: data?.label ?? out.label, days: (data?.days ?? []).map((d) => ({ ...d, checkin: null })).filter((d) => d.meals.length) });
    toast(day ? 'Deleted that day’s check-in' : 'Deleted all your mood history');
  };

  const dayCard = (d: JournalDay) => {
    const c = d.checkin;
    const date = new Date(`${d.day}T00:00:00`).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' });
    return (
      <Surface key={d.day} radius={20} padding={14} style={{ marginHorizontal: space.gutter, marginBottom: 10, gap: 8 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <Text variant="bodyStrong15" style={{ flex: 1 }}>{date}</Text>
          {c ? (
            <View style={{ paddingHorizontal: 10, height: 26, borderRadius: 13, justifyContent: 'center', backgroundColor: colors.accSoft }}>
              <Text variant="caption12" tone="accText">{cap(MOOD_COPY[c.mood].lower)}</Text>
            </View>
          ) : null}
          {c ? <IconButton icon="delete" label={`Delete the check-in for ${date}`} size={32} onPress={() => setConfirming(d.day)} /> : null}
        </View>
        {c ? (
          <Text variant="caption12" tone="ink2">
            {[`Energy: ${word('energy', c.energy)}`, `Hunger: ${word('hunger', c.hunger)}`, `Company: ${word('social', c.social)}`].join(' · ')}
          </Text>
        ) : <Text variant="caption12" tone="ink2">No check-in</Text>}
        {d.meals.map((m, i) => (
          <View key={`${m.name}-${i}`} style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <Icon name={m.source === 'order' ? 'shopping_bag' : 'kitchen'} size={16} tone="ink2" />
            <Text variant="body14" style={{ flex: 1 }}>{m.name}</Text>
            <Text variant="caption12" tone="ink2">{m.source === 'order' ? 'Ordered' : m.source === 'logged' ? 'You logged' : m.status === 'planned' ? 'Planned at home' : 'Home'}</Text>
          </View>
        ))}
        {confirming === d.day ? (
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <Button label="Delete check-in" size="sm" onPress={() => void remove(d.day)} loading={busy} style={{ flex: 1 }} />
            <Button label="Keep" size="sm" variant="glass" onPress={() => setConfirming(null)} style={{ flex: 1 }} />
          </View>
        ) : null}
      </Surface>
    );
  };

  const patterns = (j: Journal) => (
    <Surface radius={22} padding={16} style={{ marginHorizontal: space.gutter, marginTop: 12, gap: 10 }}>
      <Text variant="title19">Patterns</Text>
      {j.mood_consent !== true ? (
        <>
          <Text variant="body14" tone="ink2">Let MoodFood use your check-ins to spot food patterns, like what you pick on high-energy days. Only you see them.</Text>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
            <Text variant="bodyStrong14" style={{ flex: 1 }}>Use my check-ins for patterns</Text>
            <Toggle label="Use my check-ins for patterns" value={false} onChange={(v) => v && void setPatterns(true)} />
          </View>
        </>
      ) : j.patterns.length ? (
        j.patterns.map((p) => (
          <View key={p.id} style={{ gap: 2 }}>
            <Text variant="bodyStrong15">{p.text}</Text>
            <Text variant="caption12" tone="ink2">{p.evidence}</Text>
          </View>
        ))
      ) : (
        <Text variant="body14" tone="ink2">
          {j.checkins_30d < j.patterns_need
            ? `Patterns show up after ${j.patterns_need} check-ins in 30 days — you have ${j.checkins_30d}.`
            : 'Nothing clear yet. Patterns only show when your days really differ.'}
        </Text>
      )}
      {j.mood_consent === true ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <Text variant="caption13" tone="ink2" style={{ flex: 1 }}>Use my check-ins for patterns</Text>
          <Toggle label="Use my check-ins for patterns" value onChange={(v) => !v && void setPatterns(false)} />
        </View>
      ) : null}
    </Surface>
  );

  const current = data?.month ?? today().slice(0, 7);
  const hasCheckins = !!data?.days.some((d) => d.checkin);

  return (
    <View style={{ flex: 1 }}>
      <StatusBar style={dark ? 'light' : 'dark'} />
      <Screen>
        <TopBar title="Mood & Food" subtitle="Only you can see this" onBack={() => router.back()} />
        {enabled === false ? (
          <ErrorBlock message="The journal isn't available yet." />
        ) : error ? (
          <ErrorBlock message="Couldn't load your journal" onRetry={() => void load(month)} />
        ) : !data || enabled === null ? (
          <LoadingBlock label="Opening your journal" />
        ) : (
          <View style={{ paddingBottom: 48 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 12, paddingTop: 8 }}>
              <IconButton icon="chevron_left" label="Earlier month" size={36} onPress={() => setMonth(shift(current, -1))} />
              <Text variant="bodyStrong16" style={{ minWidth: 140 }} align="center">{data.label}</Text>
              <IconButton icon="chevron_right" label="Later month" size={36} disabled={current >= today().slice(0, 7)}
                onPress={() => setMonth(shift(current, 1))} />
            </View>
            {patterns(data)}
            <SectionHeader title="Your days" />
            {data.days.length ? data.days.map(dayCard) : (
              <Surface radius={20} padding={18} style={{ marginHorizontal: space.gutter, alignItems: 'center', gap: 10 }}>
                <Text variant="body14" tone="ink2" align="center">No check-ins or meals this month yet.</Text>
                <Button label="Check in now" size="sm" iconLeft="mood" onPress={() => router.push({ pathname: '/mood-checkin', params: { next: 'back' } })} />
              </Surface>
            )}
            {hasCheckins || data.mood_consent === true ? (
              <View style={{ paddingHorizontal: space.gutter, marginTop: 12, gap: 8 }}>
                {confirming === 'all' ? (
                  <>
                    <Text variant="body13" tone="ink2">This deletes every mood check-in you've saved, in every month. It can't be undone.</Text>
                    <View style={{ flexDirection: 'row', gap: 8 }}>
                      <Button label="Delete all" size="sm" onPress={() => void remove()} loading={busy} style={{ flex: 1 }} />
                      <Button label="Keep" size="sm" variant="glass" onPress={() => setConfirming(null)} style={{ flex: 1 }} />
                    </View>
                  </>
                ) : (
                  <Button label="Delete all mood history" size="sm" variant="glass" iconLeft="delete" onPress={() => setConfirming('all')} />
                )}
              </View>
            ) : null}
          </View>
        )}
      </Screen>
    </View>
  );
}

// One-time food-memory consent (PRD §9): for anyone with memory on who hasn't answered yet, new or existing users
// alike (onboarding runs before sign-in, so it can't be asked there). Every toggle starts off — a clear yes, never a
// pre-ticked box. "Not now" hides it on this device; Your Food Memory can change any answer later.
import { useEffect, useState } from 'react';
import { View } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { space } from '@moodfood/tokens';
import { Button, Surface, Text, Toggle, useToast } from '@moodfood/ui';
import { useFlag } from '../hooks/useFlags';
import { fetchConsents, saveConsents, type ConsentScope } from '../services/memory';

const DISMISSED = 'consent_card_dismissed';
const SCOPES: Array<{ scope: ConsentScope; title: string; body: string }> = [
  { scope: 'orders', title: 'What you order', body: 'Your Swiggy and in-app orders' },
  { scope: 'home_meals', title: 'What you cook at home', body: 'KitchenCircle meals you ate, loved or skipped' },
  { scope: 'mood', title: 'Your check-ins', body: 'To spot food patterns, only for you' },
  { scope: 'share_tastes_household', title: 'Share home tastes with your household', body: 'Dishes loved at home, never your orders' },
];

export default function ConsentCard() {
  const enabled = useFlag('memory_facts');
  const toast = useToast();
  const [show, setShow] = useState(false);
  const [draft, setDraft] = useState<Record<ConsentScope, boolean>>({ orders: false, home_meals: false, mood: false, share_tastes_household: false });
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!enabled) return;
    void (async () => {
      const dismissed = await AsyncStorage.getItem(DISMISSED).catch(() => null);
      const consents = dismissed ? null : await fetchConsents();
      setShow(!!consents && Object.values(consents).every((v) => v === null));
    })();
  }, [enabled]);

  if (!show) return null;
  const hide = () => {
    setShow(false);
    void AsyncStorage.setItem(DISMISSED, '1').catch(() => {});
  };
  const save = async () => {
    setBusy(true);
    const ok = await saveConsents(draft);
    setBusy(false);
    if (!ok) return toast("Couldn't save that — try again");
    toast('Saved · change it any time in Your food memory');
    hide();
  };

  return (
    <Surface radius={24} padding={18} style={{ marginHorizontal: space.gutter, marginTop: 16, gap: 12 }}>
      <Text variant="title19">Let MoodFood remember what you eat?</Text>
      <Text variant="body14" tone="ink2">It takes the daily decision off your plate and brings more variety. Pick what we may use — you can change it any time.</Text>
      {SCOPES.map((s) => (
        <View key={s.scope} style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <View style={{ flex: 1 }}>
            <Text variant="bodyStrong14">{s.title}</Text>
            <Text variant="caption12" tone="ink2">{s.body}</Text>
          </View>
          <Toggle label={s.title} value={draft[s.scope]} onChange={(v) => setDraft((d) => ({ ...d, [s.scope]: v }))} />
        </View>
      ))}
      <View style={{ flexDirection: 'row', gap: 8 }}>
        <Button label="Save" size="sm" style={{ flex: 1 }} loading={busy} onPress={() => void save()} />
        <Button label="Not now" size="sm" variant="glass" style={{ flex: 1 }} onPress={hide} />
      </View>
    </Surface>
  );
}

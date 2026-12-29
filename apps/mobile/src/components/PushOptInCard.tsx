// Home: asks for notifications in context (after a check-in), instead of a cold system prompt on launch.
// Only when meal_push is on and the phone can still ask; "Not now" hides it for two weeks.
import { useEffect, useState } from 'react';
import { View } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { space } from '@moodfood/tokens';
import { Button, Icon, Surface, Text } from '@moodfood/ui';
import { useFlag } from '../hooks/useFlags';
import { enablePush, pushPermission } from '../services/pushNotifications';
import { trackEvent } from '../utils/analytics';

const SNOOZE_KEY = 'moodfood.pushOptIn.snoozedAt';
const SNOOZE_MS = 14 * 86_400_000;

export default function PushOptInCard({ ready }: { ready: boolean }) {
  const on = useFlag('meal_push');
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!on || !ready) return;
    let alive = true;
    void (async () => {
      const [permission, snoozed] = await Promise.all([pushPermission(), AsyncStorage.getItem(SNOOZE_KEY).catch(() => null)]);
      const asked = snoozed && Date.now() - Number(snoozed) < SNOOZE_MS;
      if (alive) setShow((permission === 'undetermined' || permission === 'denied') && !asked);
    })();
    return () => { alive = false; };
  }, [on, ready]);

  if (!show) return null;

  const yes = async () => {
    setBusy(true);
    const now = await enablePush();
    setBusy(false);
    trackEvent('push_optin_answered', { granted: now === 'granted', from: 'home' });
    if (now !== 'granted') void AsyncStorage.setItem(SNOOZE_KEY, String(Date.now())).catch(() => undefined);
    setShow(false);
  };
  const later = () => {
    trackEvent('push_optin_answered', { granted: false, from: 'home' });
    void AsyncStorage.setItem(SNOOZE_KEY, String(Date.now())).catch(() => undefined);
    setShow(false);
  };

  return (
    <Surface radius={22} padding={16} style={{ marginHorizontal: space.gutter, marginTop: 16, gap: 12 }}>
      <View style={{ flexDirection: 'row', gap: 12, alignItems: 'flex-start' }}>
        <Icon name="notifications" size={24} tone="accText" />
        <View style={{ flex: 1, gap: 4 }}>
          <Text variant="bodyStrong15">Get your picks at meal times?</Text>
          <Text variant="caption13" tone="ink2">A breakfast idea in the morning and a dinner pick in the evening. Change the times or turn them off in Settings.</Text>
        </View>
      </View>
      <View style={{ flexDirection: 'row', gap: 8 }}>
        <Button label="Yes, notify me" size="sm" style={{ flex: 1 }} loading={busy} onPress={() => void yes()} />
        <Button label="Not now" size="sm" variant="glass" onPress={later} />
      </View>
    </Surface>
  );
}

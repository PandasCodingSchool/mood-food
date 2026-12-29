// Settings → Notifications (flag meal_push): the phone's permission, then each automatic push and its time.
// Push only: none of these show in the in-app notification list.
import { useCallback, useEffect, useState } from 'react';
import { AppState, ScrollView, View } from 'react-native';
import { space } from '@moodfood/tokens';
import { FilterChip, ListRow, Surface, Text, Toggle } from '@moodfood/ui';
import { getNotificationPrefs, setNotificationPrefs, type NotificationPrefs, type NotificationPrefsPatch } from '../services/notifications';
import { enablePush, pushPermission, type PushPermission } from '../services/pushNotifications';
import { trackEvent } from '../utils/analytics';

const MORNING = ['07:00', '07:30', '08:00', '08:30', '09:00', '09:30', '10:00'];
const EVENING = ['18:00', '18:30', '19:00', '19:30', '20:00', '20:30'];

const label = (hhmm: string) => {
  const [h, m] = hhmm.split(':').map(Number);
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${h < 12 ? 'am' : 'pm'}`;
};

export default function NotificationSettings() {
  const [prefs, setPrefs] = useState<NotificationPrefs | null>(null);
  const [permission, setPermission] = useState<PushPermission | null>(null);
  const [saveError, setSaveError] = useState(false);

  const checkPermission = useCallback(() => void pushPermission().then(setPermission), []);
  useEffect(() => {
    void getNotificationPrefs().then(setPrefs);
    checkPermission();
    // Back from the phone's settings: show what they chose there.
    const sub = AppState.addEventListener('change', (s) => s === 'active' && checkPermission());
    return () => sub.remove();
  }, [checkPermission]);

  const change = async (patch: NotificationPrefsPatch, optimistic: NotificationPrefs) => {
    const before = prefs;
    setPrefs(optimistic);
    setSaveError(false);
    const saved = await setNotificationPrefs(patch);
    if (saved) setPrefs(saved);
    else {
      setPrefs(before);
      setSaveError(true);
    }
  };

  const turnOn = async () => {
    const now = await enablePush();
    setPermission(now);
    trackEvent('push_optin_answered', { granted: now === 'granted', from: 'settings' });
  };

  if (!prefs || permission === 'unavailable') return null;
  const live = prefs.enabled && permission === 'granted';

  return (
    <Surface style={{ marginHorizontal: space.gutter, paddingHorizontal: 6, paddingVertical: 2 }}>
      {permission !== 'granted' ? (
        <ListRow
          title="Turn on notifications"
          subtitle={permission === 'blocked' ? 'They are off for MoodFood in your phone settings' : 'Get your picks at meal times'}
          meta={permission === 'blocked' ? 'Open settings' : 'Turn on'}
          onPress={() => void turnOn()}
          divider
        />
      ) : null}
      <ListRow title="Meal picks and reminders" subtitle="Sent to your phone, never more than one each morning and evening" divider
        right={<Toggle label="Meal picks and reminders" value={prefs.enabled} onChange={(on) => void change({ enabled: on }, { ...prefs, enabled: on })} />} />
      {prefs.enabled ? (
        <>
          <ListRow title="Morning pick" subtitle={prefs.morning.on ? `Around ${label(prefs.morning.time)}` : 'Off'} divider={!prefs.morning.on}
            right={<Toggle label="Morning pick" value={prefs.morning.on} onChange={(on) => void change({ morning: { on } }, { ...prefs, morning: { ...prefs.morning, on } })} />} />
          {prefs.morning.on || prefs.checkinReminder ? (
            <Times options={MORNING} value={prefs.morning.time} onPick={(time) => void change({ morning: { time } }, { ...prefs, morning: { ...prefs.morning, time } })} />
          ) : null}
          <ListRow title="Evening pick" subtitle={prefs.evening.on ? `Around ${label(prefs.evening.time)}` : 'Off'} divider={!prefs.evening.on}
            right={<Toggle label="Evening pick" value={prefs.evening.on} onChange={(on) => void change({ evening: { on } }, { ...prefs, evening: { ...prefs.evening, on } })} />} />
          {prefs.evening.on ? (
            <Times options={EVENING} value={prefs.evening.time} onPick={(time) => void change({ evening: { time } }, { ...prefs, evening: { ...prefs.evening, time } })} />
          ) : null}
          <ListRow title="Check-in reminder" subtitle="In the morning, when you haven't checked in yet" divider
            right={<Toggle label="Check-in reminder" value={prefs.checkinReminder} onChange={(on) => void change({ checkinReminder: on }, { ...prefs, checkinReminder: on })} />} />
          <ListRow title="Streak alerts" subtitle="At 8:30 pm, when your streak would end tonight"
            right={<Toggle label="Streak alerts" value={prefs.streak} onChange={(on) => void change({ streak: on }, { ...prefs, streak: on })} />} />
        </>
      ) : null}
      {saveError ? <Text variant="caption12" tone="accText" style={{ paddingHorizontal: 12, paddingBottom: 10 }}>Couldn't save that. Try again.</Text> : null}
      {prefs.enabled && !live && permission !== 'granted' ? (
        <Text variant="caption12" tone="ink2" style={{ paddingHorizontal: 12, paddingBottom: 10 }}>Nothing is sent until notifications are on for MoodFood.</Text>
      ) : null}
    </Surface>
  );
}

function Times({ options, value, onPick }: { options: string[]; value: string; onPick: (t: string) => void }) {
  // A saved time that isn't one of the chips (set elsewhere) still shows, selected.
  const all = options.includes(value) ? options : [...options, value].sort();
  return (
    <View style={{ paddingBottom: 10 }}>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingHorizontal: 12 }}>
        {all.map((t) => <FilterChip key={t} label={label(t)} selected={t === value} onPress={() => t !== value && onPick(t)} />)}
      </ScrollView>
    </View>
  );
}

// Ask Haldi: your own food agent in MoodFood (the centre tab button). Private to you; it knows your food memory and
// tonight's picks, recommends only from those, and can hand you a quick game when you can't decide. Today's mood
// can be set here too: a chip, or confirming the one Haldi proposes after you say how you feel.
import { useCallback, useEffect, useRef, useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, TextInput, View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { space, type Mood } from '@moodfood/tokens';
import { Button, IconButton, Screen, Surface, Text, useTheme, useToast } from '@moodfood/ui';
import { ErrorBlock, TopBar } from '../src/components/v2';
import { MOOD_COPY } from '../src/constants/copy';
import { useLiveMood } from '../src/context/LiveMood';
import { useFlag } from '../src/hooks/useFlags';
import { moodFromCheckin } from '../src/hooks/useLiveMoodContext';
import { applyHaldiAction, askHaldi, setTodaysFeeling, type HaldiAction, type HaldiAnswer, type HaldiTurn } from '../src/services/haldi';
import { getTodayCheckin } from '../src/services/moodState';

type Message = { role: 'user'; text: string } | { role: 'haldi'; text: string; answer?: HaldiAnswer };

const STARTERS = ['What should I eat tonight?', 'Something new for dinner', "I can't decide"];
const MOODS: Mood[] = ['happy', 'hungry', 'tired', 'stressed', 'adventurous'];
const cap = (w: string) => w[0].toUpperCase() + w.slice(1);
const actionLabel = (a: HaldiAction) =>
  a.type === 'remember' ? `Remember: “${a.statement}”`
    : a.type === 'forget' ? `Forget: “${a.statement}”`
      : `Log ${a.dish} · ${a.day === new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 10) ? 'today' : 'yesterday'} · ${a.where === 'home' ? 'at home' : 'out'}`;
const ACTION_DONE = { remember: 'Remembered', forget: 'Forgotten', log_meal: 'Logged' } as const;

export default function HaldiScreen() {
  const router = useRouter();
  const { colors, dark } = useTheme();
  const enabled = useFlag('haldi_personal');
  const { refreshMood } = useLiveMood();
  const toast = useToast();
  const [messages, setMessages] = useState<Message[]>([]);
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  /** Message indexes whose proposed action was applied. */
  const [applied, setApplied] = useState<Set<number>>(new Set());
  /** Today's check-in mood, or null before one is saved today. */
  const [feeling, setFeeling] = useState<Mood | null>(null);
  const scroll = useRef<ScrollView>(null);

  // Re-read on focus: the full check-in screen can change it and come back here.
  useFocusEffect(useCallback(() => {
    void getTodayCheckin().then((c) => setFeeling(c ? moodFromCheckin(c) : null));
  }, []));

  useEffect(() => {
    scroll.current?.scrollToEnd({ animated: true });
  }, [messages.length, busy]);

  const ask = async (message: string) => {
    const recent: HaldiTurn[] = messages.map((m) => ({ role: m.role, text: m.text }));
    setMessages((m) => [...m, { role: 'user', text: message }]);
    setDraft('');
    setBusy(true);
    const answer = await askHaldi(message, recent);
    setBusy(false);
    setMessages((m) => [...m, answer
      ? { role: 'haldi', text: answer.reply, answer }
      : { role: 'haldi', text: "I couldn't reach the kitchen just now. Try again in a moment." }]);
  };

  const send = async (text: string) => {
    const message = text.trim();
    if (!message || busy) return;
    await ask(message);
  };

  /** Save today's mood. From a chip, Haldi then answers with picks for it; a proposal it made is just confirmed. */
  const chooseFeeling = async (mood: Mood, source: 'haldi_chip' | 'haldi_suggested') => {
    if (busy) return;
    setBusy(true);
    await setTodaysFeeling(mood, source);
    await refreshMood();
    setFeeling(mood);
    setBusy(false);
    if (source === 'haldi_chip') await ask(`Feeling ${MOOD_COPY[mood].lower}. What should I eat?`);
    else toast(`Saved · feeling ${MOOD_COPY[mood].lower} today`);
  };

  const confirm = async (i: number, action: HaldiAction) => {
    if (busy) return;
    setBusy(true);
    const ok = await applyHaldiAction(action);
    setBusy(false);
    if (!ok) return toast("Couldn't do that — try again");
    setApplied((s) => new Set(s).add(i));
    toast(ACTION_DONE[action.type]);
  };

  const bubble = (m: Message, i: number) => {
    const mine = m.role === 'user';
    return (
      <View key={i} style={{ alignItems: mine ? 'flex-end' : 'flex-start', gap: 8 }}>
        <View style={{ maxWidth: '88%', backgroundColor: mine ? colors.accSoft : colors.surf, borderRadius: 16, paddingHorizontal: 14, paddingVertical: 10,
          borderWidth: mine ? 0 : 1, borderColor: colors.line }}>
          <Text variant="body14">{m.text}</Text>
        </View>
        {m.role === 'haldi' && m.answer?.recommendations.length ? (
          <View style={{ width: '88%', gap: 8 }}>
            {m.answer.recommendations.map((rec, r) => (
              <Pressable key={rec.id} accessibilityRole="button" accessibilityLabel={`Open ${rec.dish.name}`}
                onPress={() => router.push({ pathname: '/meal-detail', params: { rec: JSON.stringify(rec), rank: String(r) } })}>
                <Surface radius={16} padding={12} style={{ gap: 2 }}>
                  <Text variant="bodyStrong15">{rec.dish.name}</Text>
                  <Text variant="caption12" tone="ink2">
                    {[rec.dish.cuisine?.replace(/_/g, ' '), rec.dish.id ? m.answer?.reasons[rec.dish.id]?.text : null].filter(Boolean).join(' · ')}
                  </Text>
                </Surface>
              </Pressable>
            ))}
          </View>
        ) : null}
        {m.role === 'haldi' && m.answer?.game ? (
          <Button label={`Play ${m.answer.game.title}`} size="sm" variant="glass" iconLeft="casino" onPress={() => router.push(m.answer!.game!.route as never)} />
        ) : null}
        {m.role === 'haldi' && m.answer?.action ? (
          applied.has(i)
            ? <Text variant="caption12" tone="ink2">{`✓ ${ACTION_DONE[m.answer.action.type]}`}</Text>
            : <Button label={actionLabel(m.answer.action)} size="sm" variant="glass"
                iconLeft={m.answer.action.type === 'forget' ? 'delete' : m.answer.action.type === 'log_meal' ? 'restaurant' : 'bookmark'}
                disabled={busy} onPress={() => void confirm(i, m.answer!.action!)} />
        ) : null}
        {/* Only the latest reply's proposal: an older one would resurface whenever today's feeling changes. */}
        {m.role === 'haldi' && i === messages.length - 1 && m.answer?.mood && m.answer.mood !== feeling ? (
          <Button label={`Set today's feeling: ${cap(MOOD_COPY[m.answer.mood].lower)}`} size="sm" variant="glass" iconLeft="mood"
            disabled={busy} onPress={() => void chooseFeeling(m.answer!.mood!, 'haldi_suggested')} />
        ) : null}
      </View>
    );
  };

  return (
    <View style={{ flex: 1 }}>
      <StatusBar style={dark ? 'light' : 'dark'} />
      {/* The page stays put; only the conversation scrolls, so the composer is always on screen. */}
      <Screen scrollEnabled={false} contentContainerStyle={{ flexGrow: 1 }}>
        <TopBar title="Haldi" subtitle="Your food agent · only you see this" onBack={() => router.back()} />
        {!enabled ? (
          <ErrorBlock message="Haldi isn't available here yet." />
        ) : (
          <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
            <View style={{ paddingHorizontal: space.gutter, paddingTop: 4, gap: 6 }}>
              <Text variant="caption12" tone="ink2">{feeling ? `Feeling ${MOOD_COPY[feeling].lower} today` : 'How are you feeling?'}</Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }} keyboardShouldPersistTaps="handled">
                {MOODS.map((md) => {
                  const on = md === feeling;
                  return (
                    <Pressable key={md} accessibilityRole="button" accessibilityState={{ selected: on, disabled: busy }}
                      accessibilityLabel={`Feeling ${MOOD_COPY[md].lower}`} disabled={busy} onPress={() => void chooseFeeling(md, 'haldi_chip')}
                      style={{ height: 32, paddingHorizontal: 12, borderRadius: 16, justifyContent: 'center', borderWidth: 1,
                        borderColor: on ? colors.acc : colors.line, backgroundColor: on ? colors.accSoft : colors.surf }}>
                      <Text variant="caption13" tone={on ? 'accText' : undefined}>{cap(MOOD_COPY[md].lower)}</Text>
                    </Pressable>
                  );
                })}
                <Pressable accessibilityRole="button" accessibilityLabel="Fine-tune today's check-in"
                  onPress={() => router.push({ pathname: '/mood-checkin', params: { next: 'back' } })}
                  style={{ height: 32, paddingHorizontal: 12, borderRadius: 16, justifyContent: 'center' }}>
                  <Text variant="button13" tone="accText">Fine-tune</Text>
                </Pressable>
              </ScrollView>
            </View>
            <ScrollView ref={scroll} contentContainerStyle={{ padding: space.gutter, gap: 12 }} keyboardShouldPersistTaps="handled"
              onContentSizeChange={() => scroll.current?.scrollToEnd({ animated: true })}>
              {!messages.length ? (
                <Surface radius={20} padding={18} style={{ gap: 10 }}>
                  <Text variant="bodyStrong16">Hi, I'm Haldi. Tell me what you're in the mood for.</Text>
                  <Text variant="caption13" tone="ink2">I know your favourites and tonight's best picks, and I can hand you a quick game when you can't decide.</Text>
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                    {STARTERS.map((s) => <Button key={s} label={s} size="sm" variant="glass" onPress={() => void send(s)} />)}
                  </View>
                </Surface>
              ) : null}
              {messages.map(bubble)}
              {busy ? <Text variant="caption13" tone="ink2">Haldi is thinking…</Text> : null}
            </ScrollView>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: space.gutter, paddingBottom: 12, paddingTop: 8,
              borderTopWidth: 1, borderTopColor: colors.line }}>
              <TextInput value={draft} onChangeText={setDraft} placeholder="Ask Haldi — e.g. something new for dinner" placeholderTextColor={colors.ink2}
                accessibilityLabel="Message Haldi" onSubmitEditing={(e) => void send(e.nativeEvent.text)} returnKeyType="send" editable={!busy}
                style={{ flex: 1, borderWidth: 1, borderColor: colors.line, color: colors.ink, borderRadius: 20, paddingHorizontal: 14, paddingVertical: 10 }} />
              <IconButton icon="arrow_upward" label="Send to Haldi" onPress={() => void send(draft)} disabled={busy || !draft.trim()} />
            </View>
          </KeyboardAvoidingView>
        )}
      </Screen>
    </View>
  );
}

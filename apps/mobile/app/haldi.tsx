// Ask Haldi: your own food agent in MoodFood (the centre tab button). Private to you; it knows your food memory,
// tonight's picks and today's check-in, can search for what you ask ("something light and Middle Eastern"), asks a
// quick question or hands you a game when you're unsure, and listens (voice in). A dish opens "where to order":
// the restaurants near you that have it, then that restaurant with the dish in the cart. Today's mood can be set
// here too: a chip, or confirming the one Haldi proposes after you say how you feel.
import { useCallback, useEffect, useRef, useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, TextInput, View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { space, type Mood } from '@moodfood/tokens';
import { Button, Icon, IconButton, Screen, Surface, Text, useTheme, useToast } from '@moodfood/ui';
import { ErrorBlock, LoadingBlock, TopBar } from '../src/components/v2';
import { MOOD_COPY } from '../src/constants/copy';
import { useLiveMood } from '../src/context/LiveMood';
import { useFlagState } from '../src/hooks/useFlags';
import { moodFromCheckin } from '../src/hooks/useLiveMoodContext';
import { KcMicIcon } from '../src/features/kitchen-circle/components';
import { MAX_VOICE_SECONDS, useVoiceNote, type VoiceClip } from '../src/features/kitchen-circle/voice';
import { applyHaldiAction, askHaldi, askHaldiVoice, setTodaysFeeling, type HaldiAction, type HaldiAnswer, type HaldiTurn } from '../src/services/haldi';
import { getTodayCheckin } from '../src/services/moodState';

type Message = { role: 'user'; text: string } | { role: 'haldi'; text: string; answer?: HaldiAnswer };

const STARTERS = ['What should I eat tonight?', 'Something light and Middle Eastern', "I can't decide"];
const clock = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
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
  const enabled = useFlagState('haldi_personal');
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

  /** A voice message: shown as "🎙 what Haldi heard", answered like a typed one. */
  const sendVoice = async (clip: VoiceClip) => {
    const recent: HaldiTurn[] = messages.map((m) => ({ role: m.role, text: m.text }));
    setBusy(true);
    const out = await askHaldiVoice(clip, recent);
    setBusy(false);
    if ('error' in out) return toast(out.error);
    setMessages((m) => [...m, { role: 'user', text: `🎙 ${out.transcript}` }, { role: 'haldi', text: out.answer.reply, answer: out.answer }]);
  };
  const voice = useVoiceNote((clip) => void sendVoice(clip), 'Haldi');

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
              <Pressable key={rec.id} accessibilityRole="button" accessibilityLabel={`Order ${rec.dish.name}: see restaurants near you`}
                onPress={() => router.push({ pathname: '/order/choose', params: { dishName: rec.dish.name, dishId: rec.dish.id ?? '', rec: JSON.stringify(rec) } })}>
                <Surface radius={16} padding={12} style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                  <View style={{ flex: 1, gap: 2 }}>
                    <Text variant="bodyStrong15">{rec.dish.name}</Text>
                    <Text variant="caption12" tone="ink2">
                      {/* A searched dish's reason already says what it is ("Light, Middle Eastern"): no catalog cuisine beside it. */}
                      {(() => {
                        const reason = rec.dish.id ? m.answer?.reasons[rec.dish.id] : undefined;
                        return [reason?.kind === 'search' ? null : rec.dish.cuisine?.replace(/_/g, ' '), reason?.text].filter(Boolean).join(' · ');
                      })()}
                    </Text>
                  </View>
                  <Text variant="button13" tone="accText">Order</Text>
                  <Icon name="chevron_right" size={18} tone="accText" />
                </Surface>
              </Pressable>
            ))}
          </View>
        ) : null}
        {/* A clarifying question: its answers are tappable replies (only on the latest message). */}
        {m.role === 'haldi' && i === messages.length - 1 && m.answer && !m.answer.recommendations.length && !m.answer.question && !m.answer.action
          && messages[i - 1]?.role === 'user' ? (
          // No dish came back for what they asked: let them look for it themselves, with their words as the query.
          <Button label="Search for it yourself" size="sm" variant="glass" iconLeft="search"
            onPress={() => router.push({ pathname: '/search', params: { from: 'haldi', q: messages[i - 1].text.replace(/^🎙\s*/, '').slice(0, 80) } })} />
        ) : null}
        {m.role === 'haldi' && i === messages.length - 1 && m.answer?.question ? (
          <View style={{ width: '88%', gap: 6 }}>
            <Text variant="caption13" tone="ink2">{m.answer.question.text}</Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
              {m.answer.question.options.map((o) => <Button key={o} label={o} size="sm" variant="glass" disabled={busy} onPress={() => void send(o)} />)}
            </View>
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
        {enabled === false ? (
          <ErrorBlock message="Haldi isn't available here yet." />
        ) : enabled === null ? (
          <LoadingBlock label="Waking Haldi" />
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
            {voice.error ? <Pressable onPress={voice.clearError} style={{ paddingHorizontal: space.gutter, paddingBottom: 6 }}><Text variant="caption13" tone="accText">{voice.error}</Text></Pressable> : null}
            {voice.recording ? (
              <View style={{ flexDirection: 'row', gap: 10, alignItems: 'center', paddingHorizontal: space.gutter, paddingBottom: 12, paddingTop: 8,
                borderTopWidth: 1, borderTopColor: colors.line }} accessibilityLiveRegion="polite">
                <IconButton icon="close" label="Cancel voice message" onPress={() => void voice.cancel()} />
                <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: colors.accSoft, borderRadius: 20, paddingHorizontal: 14, paddingVertical: 10 }}>
                  <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: colors.acc }} />
                  <Text variant="bodyStrong15" style={{ flex: 1 }} numberOfLines={1}>Listening… say what you feel like</Text>
                  <Text variant="caption13" tone="ink2">{clock(voice.seconds)} / {clock(MAX_VOICE_SECONDS)}</Text>
                </View>
                <IconButton icon="arrow_upward" label="Send voice message" onPress={() => void voice.stop()} />
              </View>
            ) : (
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: space.gutter, paddingBottom: 12, paddingTop: 8,
                borderTopWidth: 1, borderTopColor: colors.line }}>
                <TextInput value={draft} onChangeText={setDraft} placeholder="Ask Haldi — e.g. something light tonight" placeholderTextColor={colors.ink2}
                  accessibilityLabel="Message Haldi" onSubmitEditing={(e) => void send(e.nativeEvent.text)} returnKeyType="send" editable={!busy}
                  style={{ flex: 1, borderWidth: 1, borderColor: colors.line, color: colors.ink, borderRadius: 20, paddingHorizontal: 14, paddingVertical: 10 }} />
                {/* Empty box: the button listens (voice). With text: it sends. */}
                {draft.trim() ? <IconButton icon="arrow_upward" label="Send to Haldi" onPress={() => void send(draft)} disabled={busy} />
                  : <Pressable onPress={() => void voice.start()} disabled={busy} accessibilityRole="button" accessibilityLabel="Talk to Haldi"
                      style={({ pressed }) => ({ width: 44, height: 44, borderRadius: 22, backgroundColor: colors.acc, opacity: busy ? 0.5 : 1,
                        alignItems: 'center', justifyContent: 'center', transform: [{ scale: pressed ? 0.94 : 1 }] })}>
                      <KcMicIcon size={22} color={colors.onAcc} />
                    </Pressable>}
              </View>
            )}
          </KeyboardAvoidingView>
        )}
      </Screen>
    </View>
  );
}

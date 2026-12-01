// Ask Haldi: your own food agent in MoodFood. Private to you; it knows your food memory and
// tonight's picks, recommends only from those, and can hand you a quick game when you can't decide.
import { useEffect, useRef, useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, TextInput, View } from 'react-native';
import { useRouter } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { space } from '@moodfood/tokens';
import { Button, IconButton, Screen, Surface, Text, useTheme } from '@moodfood/ui';
import { ErrorBlock, TopBar } from '../src/components/v2';
import { useFlag } from '../src/hooks/useFlags';
import { askHaldi, type HaldiAnswer, type HaldiTurn } from '../src/services/haldi';

type Message = { role: 'user'; text: string } | { role: 'haldi'; text: string; answer?: HaldiAnswer };

const STARTERS = ['What should I eat tonight?', 'Something new for dinner', "I can't decide"];

export default function HaldiScreen() {
  const router = useRouter();
  const { colors, dark } = useTheme();
  const enabled = useFlag('haldi_personal');
  const [messages, setMessages] = useState<Message[]>([]);
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const scroll = useRef<ScrollView>(null);

  useEffect(() => {
    scroll.current?.scrollToEnd({ animated: true });
  }, [messages.length, busy]);

  const send = async (text: string) => {
    const message = text.trim();
    if (!message || busy) return;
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

// Your food memory: what the app remembers about how you eat (picked and phrased by the
// memory curator agent from your orders and home meals), with the reason for each, and full
// control: allow sources, rewrite a memory in your words, forget one, keep one out of the
// household chat, pause memory, forget everything, or export all your data.
import { useCallback, useEffect, useRef, useState } from 'react';
import { Share, TextInput, View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { space } from '@moodfood/tokens';
import { Button, IconButton, Screen, SectionHeader, Surface, Text, Toggle, useTheme, useToast } from '@moodfood/ui';
import { ErrorBlock, LoadingBlock, TopBar } from '../src/components/v2';
import { useFlag } from '../src/hooks/useFlags';
import {
  correctMemory, exportMyData, fetchConsents, fetchMemory, fetchMemoryState, forgetEverything, forgetMemory, saveConsents,
  setHousehold, setPaused, type Consents, type MemoryFact, type MemoryState,
} from '../src/services/memory';

const GROUPS: Array<{ title: string; kinds: string[] }> = [
  { title: 'Loves', kinds: ['loves', 'craving'] },
  { title: 'Not keen on', kinds: ['not_keen'] },
  { title: 'Your routines', kinds: ['eat_out_night', 'order_day', 'rhythm'] },
  { title: 'Your style', kinds: ['cuisine', 'style'] },
];
const SOURCES: Array<{ scope: 'orders' | 'home_meals'; title: string; body: string }> = [
  { scope: 'orders', title: 'What you order', body: 'Your Swiggy and in-app orders' },
  { scope: 'home_meals', title: 'What you cook at home', body: 'KitchenCircle meals you ate, loved or skipped' },
];
const UNDO_MS = 5_000;

export default function FoodMemoryScreen() {
  const router = useRouter();
  const toast = useToast();
  const { colors, dark } = useTheme();
  const enabled = useFlag('memory_facts');
  const [facts, setFacts] = useState<MemoryFact[] | null>(null);
  const [paused, setPausedState] = useState(false);
  const [confirmForgetAll, setConfirmForgetAll] = useState(false);
  const [consents, setConsents] = useState<Consents | null>(null);
  // Off until the person turns a source on: consent is a clear yes, never a pre-ticked box.
  const [draftConsents, setDraftConsents] = useState({ orders: false, home_meals: false });
  const [error, setError] = useState(false);
  const [editing, setEditing] = useState<{ id: string; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState<MemoryFact | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const load = useCallback(async () => {
    setError(false);
    const [c, m] = await Promise.all([fetchConsents(), fetchMemoryState()]);
    if (!c || !m) setError(true);
    setConsents(c);
    setFacts(m?.facts ?? null);
    setPausedState(!!m?.paused);
  }, []);
  useFocusEffect(useCallback(() => void load(), [load]));

  // A forget that is still waiting for Undo goes through if the screen closes.
  const commitForget = useCallback(async (fact: MemoryFact) => {
    const next = await forgetMemory(fact.id);
    if (next) setFacts(next);
    else toast("Couldn't forget that — try again");
  }, [toast]);
  const pendingRef = useRef<MemoryFact | null>(null);
  pendingRef.current = pending;
  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
    if (pendingRef.current) void forgetMemory(pendingRef.current.id);
  }, []);

  const forget = (fact: MemoryFact) => {
    if (timer.current) clearTimeout(timer.current);
    if (pending) void commitForget(pending);
    setPending(fact);
    timer.current = setTimeout(() => {
      setPending(null);
      void commitForget(fact);
    }, UNDO_MS);
  };
  const undo = () => {
    if (timer.current) clearTimeout(timer.current);
    setPending(null);
  };

  const saveEdit = async () => {
    if (!editing || editing.text.trim().length < 2) return;
    setBusy(true);
    const next = await correctMemory(editing.id, editing.text.trim());
    setBusy(false);
    if (next) {
      setFacts(next);
      setEditing(null);
      toast('Got it — remembered your way');
    } else {
      toast("Couldn't save that — try again");
    }
  };

  const allow = async (patch: Partial<Record<'orders' | 'home_meals', boolean>>, refresh = true) => {
    setBusy(true);
    const c = await saveConsents(patch);
    if (c) {
      setConsents(c);
      setFacts((await fetchMemory(refresh)) ?? facts);
    } else {
      toast("Couldn't save that — try again");
    }
    setBusy(false);
  };

  // Household / pause / forget-all all return the fresh memory.
  const apply = async (call: Promise<MemoryState | null>, done?: string) => {
    setBusy(true);
    const m = await call;
    setBusy(false);
    if (!m) return toast("Couldn't save that — try again");
    setFacts(m.facts);
    setPausedState(m.paused);
    if (done) toast(done);
  };

  const exportData = async () => {
    setBusy(true);
    const data = await exportMyData();
    setBusy(false);
    if (!data) return toast("Couldn't export right now — try again");
    void Share.share({ title: 'My MoodFood data', message: JSON.stringify(data, null, 2) });
  };

  const unanswered = consents && (consents.orders === null || consents.home_meals === null);
  const nothingAllowed = consents && consents.orders !== true && consents.home_meals !== true;
  const visible = (facts ?? []).filter((f) => f.id !== pending?.id);

  const factCard = (f: MemoryFact, last: boolean) => (
    <View key={f.id} style={{ paddingVertical: 12, gap: 4, borderBottomWidth: last ? 0 : 1, borderBottomColor: colors.line }}>
      {editing?.id === f.id ? (
        <View style={{ gap: 8 }}>
          <TextInput
            value={editing.text}
            onChangeText={(text) => setEditing({ id: f.id, text })}
            autoFocus
            maxLength={120}
            accessibilityLabel="Rewrite this memory"
            onSubmitEditing={() => void saveEdit()}
            returnKeyType="done"
            style={{ borderWidth: 1, borderColor: colors.line, color: colors.ink, borderRadius: 14, paddingHorizontal: 12, paddingVertical: 10, fontSize: 15 }}
          />
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <Button label="Save" size="sm" onPress={() => void saveEdit()} loading={busy} style={{ flex: 1 }} />
            <Button label="Cancel" size="sm" variant="glass" onPress={() => setEditing(null)} style={{ flex: 1 }} />
          </View>
        </View>
      ) : (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <View style={{ flex: 1, gap: 3 }}>
            <Text variant="bodyStrong15">{f.statement}</Text>
            <Text variant="caption12" tone="ink2">
              {[f.why, f.corrected ? 'in your words' : null, f.scope === 'household' ? 'household' : null, f.household_ok ? null : 'only you'].filter(Boolean).join(' · ')}
            </Text>
          </View>
          <IconButton icon={f.household_ok ? 'groups' : 'lock'} label={f.household_ok ? `Keep out of the household: ${f.statement}` : `Let the household see: ${f.statement}`}
            size={36} onPress={() => void apply(setHousehold(f.id, !f.household_ok), f.household_ok ? 'Kept out of the household chat' : 'Back in the household chat')} />
          <IconButton icon="edit" label={`Rewrite: ${f.statement}`} size={36} onPress={() => setEditing({ id: f.id, text: f.statement })} />
          <IconButton icon="delete" label={`Forget: ${f.statement}`} size={36} onPress={() => forget(f)} />
        </View>
      )}
    </View>
  );

  return (
    <View style={{ flex: 1 }}>
      <StatusBar style={dark ? 'light' : 'dark'} />
      <Screen>
        <TopBar title="Your food memory" subtitle="Only you can see this" onBack={() => router.back()} />
        {!enabled ? (
          <ErrorBlock message="Food memory isn't available yet." />
        ) : error ? (
          <ErrorBlock message="Couldn't load your food memory" onRetry={load} />
        ) : !consents || !facts ? (
          <LoadingBlock label="Remembering" />
        ) : (
          <>
            {unanswered ? (
              <Surface radius={24} padding={18} style={{ marginHorizontal: space.gutter, marginTop: 12, gap: 12 }}>
                <Text variant="title19">What should we remember?</Text>
                <Text variant="body14" tone="ink2">
                  We use what you eat to take tonight's decision off your plate and bring more variety. You can rewrite or forget anything, any time.
                </Text>
                {SOURCES.map((s) => (
                  <View key={s.scope} style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                    <View style={{ flex: 1 }}>
                      <Text variant="bodyStrong14">{s.title}</Text>
                      <Text variant="caption12" tone="ink2">{s.body}</Text>
                    </View>
                    <Toggle label={s.title} value={draftConsents[s.scope]} onChange={(v) => setDraftConsents((d) => ({ ...d, [s.scope]: v }))} />
                  </View>
                ))}
                <Button label="Save" onPress={() => void allow(draftConsents)} loading={busy} />
              </Surface>
            ) : null}

            {paused ? (
              <Surface radius={22} padding={16} style={{ marginHorizontal: space.gutter, marginTop: 12, gap: 8 }}>
                <Text variant="title19">Memory is paused</Text>
                <Text variant="body14" tone="ink2">Haldi and your picks aren't using any of this, and nothing new is being remembered.</Text>
                <Button label="Resume memory" size="sm" onPress={() => void apply(setPaused(false), 'Memory is back on')} loading={busy} style={{ alignSelf: 'flex-start' }} />
              </Surface>
            ) : null}

            {!unanswered && visible.length === 0 ? (
              <Surface radius={24} padding={20} style={{ marginHorizontal: space.gutter, marginTop: 12, alignItems: 'center', gap: 6 }}>
                <Text variant="title19" align="center">{nothingAllowed ? 'Memory is off' : 'Still getting to know you'}</Text>
                <Text variant="body14" tone="ink2" align="center">
                  {nothingAllowed
                    ? 'Turn on a source below and we\'ll start remembering what you love.'
                    : 'A few more orders, home meals or games and your first memories will show up here.'}
                </Text>
              </Surface>
            ) : null}

            {GROUPS.map((g) => {
              const items = visible.filter((f) => g.kinds.includes(f.kind));
              return items.length ? (
                <View key={g.title}>
                  <SectionHeader title={g.title} />
                  <Surface radius={22} padding={0} style={{ marginHorizontal: space.gutter, paddingHorizontal: 16 }}>
                    {items.map((f, i) => factCard(f, i === items.length - 1))}
                  </Surface>
                </View>
              ) : null;
            })}

            {!unanswered ? (
              <>
                <SectionHeader title="What we use" />
                <Surface radius={22} padding={16} style={{ marginHorizontal: space.gutter, gap: 14, marginBottom: 24 }}>
                  {SOURCES.map((s) => (
                    <View key={s.scope} style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                      <View style={{ flex: 1 }}>
                        <Text variant="bodyStrong14">{s.title}</Text>
                        <Text variant="caption12" tone="ink2">{s.body}</Text>
                      </View>
                      <Toggle label={s.title} value={consents[s.scope] === true} onChange={(v) => void allow({ [s.scope]: v })} />
                    </View>
                  ))}
                  <Text variant="caption12" tone="ink2">Turning a source off stops new memories from it. Forget a memory to remove it for good.</Text>
                </Surface>
                <SectionHeader title="Your controls" />
                <Surface radius={22} padding={16} style={{ marginHorizontal: space.gutter, gap: 14, marginBottom: 24 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                    <View style={{ flex: 1 }}>
                      <Text variant="bodyStrong14">Pause memory</Text>
                      <Text variant="caption12" tone="ink2">Nothing is used or learned until you turn it back on</Text>
                    </View>
                    <Toggle label="Pause memory" value={paused} onChange={(v) => void apply(setPaused(v), v ? 'Memory paused' : 'Memory is back on')} />
                  </View>
                  <Button label="Export my data" size="sm" variant="glass" iconLeft="ios_share" onPress={() => void exportData()} loading={busy} />
                  {confirmForgetAll ? (
                    <View style={{ gap: 8 }}>
                      <Text variant="body13" tone="ink2">Forget every memory listed here, for good. New ones only form from what you eat next — pause memory to stop that too.</Text>
                      <View style={{ flexDirection: 'row', gap: 8 }}>
                        <Button label="Forget everything" size="sm" style={{ flex: 1 }} loading={busy}
                          onPress={() => { setConfirmForgetAll(false); void apply(forgetEverything(), 'Forgot everything'); }} />
                        <Button label="Keep" size="sm" variant="glass" style={{ flex: 1 }} onPress={() => setConfirmForgetAll(false)} />
                      </View>
                    </View>
                  ) : (
                    <Button label="Forget everything" size="sm" variant="glass" iconLeft="delete" onPress={() => setConfirmForgetAll(true)} />
                  )}
                </Surface>
              </>
            ) : null}
          </>
        )}
      </Screen>
      {pending ? (
        <Surface radius={18} padding={12} style={{ position: 'absolute', left: space.gutter, right: space.gutter, bottom: 28, flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          <Text variant="body14" style={{ flex: 1 }} numberOfLines={2}>Forgot “{pending.statement}”</Text>
          <Button label="Undo" size="sm" variant="glass" iconLeft="undo" onPress={undo} />
        </Surface>
      ) : null}
    </View>
  );
}

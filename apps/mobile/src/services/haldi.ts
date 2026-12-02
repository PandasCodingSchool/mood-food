// Personal Haldi: your own food agent in MoodFood. The agent lives in the intelligence service;
// this only sends a message (with the last few turns) and normalises the picks for the dish screens.
import type { Mood } from '@moodfood/tokens';
import type { Recommendation, RecommendationResponse } from '../types';
import { trackEvent } from '../utils/analytics';
import { normaliseRecommendations } from './aiRecommendations';
import { API_BASE_URL, getHeaders } from './apiBase';
import { getTodayCheckin, saveTodayCheckin, today } from './moodState';
import { bumpQuestProgress } from './quests';
import { flushSignals, logSignal } from './signals';

export interface HaldiTurn { role: 'user' | 'haldi'; text: string }
export interface HaldiAnswer {
  reply: string;
  recommendations: Recommendation[];
  reasons: Record<string, { kind: string; text: string }>;
  game: { id: string; title: string; route: string } | null;
  /** A check-in mood Haldi proposes after the person said how they feel; saved only if they tap it. */
  mood: Mood | null;
  /** Something Haldi offers to do (remember, forget, log a meal); applied only if they tap it. */
  action: HaldiAction | null;
  /** A short question with tappable answers, when they weren't sure what they wanted. */
  question: { text: string; options: string[] } | null;
}

export type HaldiAction =
  | { type: 'remember'; statement: string }
  | { type: 'forget'; fact_id: string; statement: string }
  | { type: 'log_meal'; dish: string; day: string; where: 'home' | 'out' };

/** Apply an action the person confirmed. */
export async function applyHaldiAction(action: HaldiAction): Promise<boolean> {
  const body = action.type === 'forget' ? { type: 'forget', fact_id: action.fact_id } : action;
  try {
    const res = await fetch(`${API_BASE_URL}/haldi/actions`, { method: 'POST', headers: await getHeaders(), body: JSON.stringify(body) });
    if (res.ok) trackEvent('haldi_action_confirmed', { type: action.type });
    return res.ok;
  } catch {
    return false;
  }
}

// Check-in levels (1–10, as the check-in screen saves them) that read back as each mood (moodFromCheckin).
const FEELING_LEVELS: Record<Mood, { energy: number; stress: number; hunger: number; social: number }> = {
  happy: { energy: 6, stress: 2, hunger: 6, social: 4 },
  hungry: { energy: 6, stress: 4, hunger: 8, social: 4 },
  tired: { energy: 2, stress: 4, hunger: 6, social: 4 },
  stressed: { energy: 6, stress: 8, hunger: 6, social: 4 },
  adventurous: { energy: 8, stress: 2, hunger: 6, social: 8 },
};

/** Save today's check-in from Haldi: the same check-in, signal and streak as the check-in screen, flushed now so
 *  Haldi's next picks already use it. Keeps today's occasion if one was set. */
export async function setTodaysFeeling(mood: Mood, source: 'haldi_chip' | 'haldi_suggested'): Promise<void> {
  const values = FEELING_LEVELS[mood];
  const occasion = (await getTodayCheckin())?.occasion;
  await saveTodayCheckin({ ...values, occasion });
  await logSignal('mood_checkin', values);
  await flushSignals();
  void bumpQuestProgress('mood_streak_7', 1, today());
  trackEvent('mood_checkin_saved', { mood, occasion: occasion ?? 'comfort', source });
}

function toAnswer(data: Record<string, any>): HaldiAnswer {
  const cards = normaliseRecommendations({ success: true, recommendations: data.recommendations ?? [] } as RecommendationResponse);
  return { reply: data.reply, recommendations: cards.recommendations, reasons: data.reasons ?? {}, game: data.game ?? null,
    mood: data.mood && data.mood in FEELING_LEVELS ? (data.mood as Mood) : null, action: data.action ?? null, question: data.question ?? null };
}

/** A spoken message: transcribed, then answered like a typed one. `transcript` is what Haldi heard. */
export async function askHaldiVoice(clip: { base64: string; mimeType: string; seconds: number }, recent: HaldiTurn[]):
  Promise<{ transcript: string; answer: HaldiAnswer } | { error: string }> {
  try {
    const res = await fetch(`${API_BASE_URL}/haldi/voice`, {
      method: 'POST', headers: await getHeaders(),
      body: JSON.stringify({ audio: clip.base64, mimeType: clip.mimeType, seconds: clip.seconds, recent: recent.slice(-6) }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) return { error: (data as { message?: string }).message ?? "Couldn't hear that. Try again, or type it." };
    return { transcript: String(data.transcript ?? ''), answer: toAnswer(data) };
  } catch {
    return { error: "Couldn't reach Haldi. Try again in a moment." };
  }
}

export async function askHaldi(message: string, recent: HaldiTurn[]): Promise<HaldiAnswer | null> {
  try {
    const res = await fetch(`${API_BASE_URL}/haldi`, {
      method: 'POST',
      headers: await getHeaders(),
      body: JSON.stringify({ message, recent: recent.slice(-6) }),
    });
    if (!res.ok) return null;
    const data = await res.json();
    return toAnswer(data);
  } catch {
    return null;
  }
}

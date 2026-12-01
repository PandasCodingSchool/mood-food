// Personal Haldi: your own food agent in MoodFood. The agent lives in the intelligence service;
// this only sends a message (with the last few turns) and normalises the picks for the dish screens.
import type { Recommendation, RecommendationResponse } from '../types';
import { normaliseRecommendations } from './aiRecommendations';
import { API_BASE_URL, getHeaders } from './apiBase';

export interface HaldiTurn { role: 'user' | 'haldi'; text: string }
export interface HaldiAnswer {
  reply: string;
  recommendations: Recommendation[];
  reasons: Record<string, { kind: string; text: string }>;
  game: { id: string; title: string; route: string } | null;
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
    const cards = normaliseRecommendations({ success: true, recommendations: data.recommendations ?? [] } as RecommendationResponse);
    return { reply: data.reply, recommendations: cards.recommendations, reasons: data.reasons ?? {}, game: data.game ?? null };
  } catch {
    return null;
  }
}

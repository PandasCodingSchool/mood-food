// Your Food (how you eat, month by month) and the Mood & Food journal. Everything is computed in the
// intelligence service from your own orders, home meals and check-ins; these calls only fetch and delete.
import type { Mood } from '@moodfood/tokens';
import { API_BASE_URL, getHeaders } from './apiBase';
import { forgetLocalCheckin } from './moodState';

export interface YourFood {
  month: string;
  label: string;
  has_data: boolean;
  months: string[];
  recap: { title: string; lines: string[] };
  cards: {
    variety: { dishes: number; cuisines: number; new_dishes: string[]; new_count: number; last_month: { dishes: number; cuisines: number } };
    home_vs_ordered: { home: number; ordered: number; eaten_out: number; planned_unconfirmed: number; weeks: Array<{ week_start: string; home: number; ordered: number }> };
    cuisines: { top: Array<{ cuisine: string; count: number }>; proteins: Array<{ protein: string; count: number }>; first_time: string[] };
    routines: string[];
    favourites: { loved_at_home: string[]; reordered: Array<{ name: string; times: number }> };
    /** Only when asked for (opt-in, off by default). Rupees. */
    spend?: { food_orders: number; food_order_count: number; groceries: number; grocery_order_count: number };
  };
}

export interface JournalDay {
  day: string;
  checkin: { energy: number | null; stress: number | null; hunger: number | null; social: number | null; mood: Mood } | null;
  meals: Array<{ name: string; source: 'order' | 'home' | 'logged'; status: 'confirmed' | 'planned' }>;
}

export interface Journal {
  month: string;
  label: string;
  days: JournalDay[];
  patterns: Array<{ id: string; text: string; evidence: string }>;
  /** `null` = not asked yet, which counts as "no". */
  mood_consent: boolean | null;
  checkins_30d: number;
  patterns_need: number;
}

async function call<T>(path: string, init: RequestInit = {}): Promise<T | null> {
  try {
    const res = await fetch(`${API_BASE_URL}${path}`, { ...init, headers: await getHeaders() });
    return res.ok ? ((await res.json()) as T) : null;
  } catch {
    return null;
  }
}

export const fetchYourFood = (month?: string, spend = false) => {
  const q = new URLSearchParams({ ...(month ? { month } : {}), ...(spend ? { spend: 'true' } : {}) }).toString();
  return call<YourFood>(`/your-food${q ? `?${q}` : ''}`);
};

export const fetchJournal = (month?: string) => call<Journal>(`/your-food/journal${month ? `?month=${month}` : ''}`);

/** Delete one day's check-ins (or all of them); also forgets today's on this device when it goes. */
export async function deleteCheckins(day?: string): Promise<Journal | null> {
  const out = await call<Journal>(`/your-food/journal${day ? `/${day}` : ''}`, { method: 'DELETE' });
  if (out) await forgetLocalCheckin(day);
  return out;
}

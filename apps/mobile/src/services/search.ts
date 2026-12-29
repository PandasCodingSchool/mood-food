// Global search (dishes and restaurants near the delivery address): recent searches, and a short per-query cache
// so typing back and forth or switching tabs doesn't ask Swiggy again (its MCP rate-limits quickly).
import AsyncStorage from '@react-native-async-storage/async-storage';
import { bestPerRestaurant, searchMenu, searchRestaurants, type MenuSearchHit, type RestaurantHit } from './swiggyOrder';

export type SearchTab = 'dishes' | 'restaurants';

const RECENT_KEY = 'moodfood.search.recent';
const MAX_RECENT = 8;
const CACHE_TTL_MS = 5 * 60_000;
const MAX_DISH_HITS = 30;

/** Shortest query worth sending. */
export const MIN_QUERY = 2;

export const normaliseQuery = (q: string) => q.trim().replace(/\s+/g, ' ');

export async function recentSearches(): Promise<string[]> {
  try {
    const raw = await AsyncStorage.getItem(RECENT_KEY);
    const list = raw ? (JSON.parse(raw) as unknown) : [];
    return Array.isArray(list) ? list.filter((x): x is string => typeof x === 'string').slice(0, MAX_RECENT) : [];
  } catch {
    return [];
  }
}

/** Newest first, no repeats (ignoring case). */
export function withRecent(list: string[], query: string): string[] {
  const q = normaliseQuery(query);
  if (q.length < MIN_QUERY) return list;
  return [q, ...list.filter((x) => x.toLowerCase() !== q.toLowerCase())].slice(0, MAX_RECENT);
}

export async function rememberSearch(query: string): Promise<string[]> {
  const next = withRecent(await recentSearches(), query);
  try {
    await AsyncStorage.setItem(RECENT_KEY, JSON.stringify(next));
  } catch {
    // best-effort
  }
  return next;
}

export async function clearRecentSearches(): Promise<void> {
  try {
    await AsyncStorage.removeItem(RECENT_KEY);
  } catch {
    // best-effort
  }
}

type Results = { dishes: MenuSearchHit[]; restaurants: RestaurantHit[] };
const cache = new Map<string, { at: number; value: MenuSearchHit[] | RestaurantHit[] }>();

/** Results for one tab, from the cache when the same query was asked for this address in the last few minutes. */
export async function search<T extends SearchTab>(tab: T, query: string, addressId: string): Promise<Results[T]> {
  const q = normaliseQuery(query);
  const key = `${tab}|${addressId}|${q.toLowerCase()}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < CACHE_TTL_MS) return hit.value as Results[T];
  const value = tab === 'dishes'
    // One best dish per restaurant, closest names first (as "where to order" ranks them).
    ? bestPerRestaurant(await searchMenu(q, addressId), q).slice(0, MAX_DISH_HITS)
    : await searchRestaurants(q, addressId);
  // An empty answer may be a failed call: don't keep it.
  if (value.length) cache.set(key, { at: Date.now(), value });
  if (cache.size > 40) cache.delete(cache.keys().next().value as string);
  return value as Results[T];
}

// Last values shown in Home's top bar (name initial, house badge, unread dot, temperature), so the next open
// paints the bar as it will end up instead of filling it in piece by piece while the fetches land.
import AsyncStorage from '@react-native-async-storage/async-storage';

const KEY = 'moodfood.homeHeader';

export interface HomeHeader {
  name: string | null;
  house: { name: string; crest: string } | null;
  unread: number;
  temperature: number | null;
  /** Delivery address shown under the bar; `linked` false shows "Connect Swiggy" instead. */
  address: { id: string; label: string; line: string } | null;
  linked: boolean | null;
}

export const EMPTY_HEADER: HomeHeader = { name: null, house: null, unread: 0, temperature: null, address: null, linked: null };

// Read once per app run; later Home mounts in the same run reuse it without waiting on storage.
let memo: HomeHeader | null = null;

export async function readHomeHeader(): Promise<HomeHeader> {
  if (memo) return memo;
  try {
    const raw = await AsyncStorage.getItem(KEY);
    memo = raw ? { ...EMPTY_HEADER, ...(JSON.parse(raw) as Partial<HomeHeader>) } : EMPTY_HEADER;
  } catch {
    memo = EMPTY_HEADER;
  }
  return memo;
}

/** Merge what just loaded into the cache (best-effort). */
export async function writeHomeHeader(patch: Partial<HomeHeader>): Promise<void> {
  memo = { ...(memo ?? (await readHomeHeader())), ...patch };
  try {
    await AsyncStorage.setItem(KEY, JSON.stringify(memo));
  } catch {
    // best-effort
  }
}

/** Sign-out: the next account must not see this one's name or house. */
export async function clearHomeHeader(): Promise<void> {
  memo = EMPTY_HEADER;
  try {
    await AsyncStorage.removeItem(KEY);
  } catch {
    // best-effort
  }
}

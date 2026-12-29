// The delivery address everything in MoodFood uses (picks, "where to order", menus, checkout): the one the person
// chose, else their first Swiggy address. One place for it, so changing it on Home or at checkout changes it
// everywhere, and screens that show it hear about the change.
import { useCallback, useEffect, useState } from 'react';
import { fetchAddresses, getSavedAddressId, saveAddressId, type SwiggyAddress } from './aiRecommendations';

export type { SwiggyAddress };

const LIST_TTL_MS = 10 * 60_000;

let list: { at: number; addresses: SwiggyAddress[] } | null = null;
let listInflight: Promise<SwiggyAddress[]> | null = null;
const listeners = new Set<(a: SwiggyAddress | null) => void>();

/** The account's Swiggy addresses (cached 10 min; `refresh` asks Swiggy again). Empty when not linked. */
export async function listAddresses(opts: { refresh?: boolean } = {}): Promise<SwiggyAddress[]> {
  if (!opts.refresh && list && Date.now() - list.at < LIST_TTL_MS) return list.addresses;
  if (!opts.refresh && listInflight) return listInflight;
  const p = fetchAddresses().then((addresses) => {
    // An empty answer is often a failed call: keep it only briefly-cached so a retry can still find them.
    list = { at: addresses.length ? Date.now() : Date.now() - LIST_TTL_MS + 30_000, addresses };
    return addresses;
  });
  listInflight = p;
  try {
    return await p;
  } finally {
    if (listInflight === p) listInflight = null;
  }
}

/**
 * The address id to use, fast: the chosen one without a network call, else the first Swiggy address
 * (remembered). Undefined when there is none.
 */
export async function resolveAddressId(): Promise<string | undefined> {
  const saved = await getSavedAddressId();
  if (saved) return saved;
  const [first] = await listAddresses();
  if (!first) return undefined;
  await saveAddressId(first.id);
  return first.id;
}

/** The current address with its label and line. A chosen address that's gone from Swiggy falls back to the first. */
export async function getCurrentAddress(opts: { refresh?: boolean } = {}): Promise<SwiggyAddress | null> {
  const [addresses, saved] = await Promise.all([listAddresses(opts), getSavedAddressId()]);
  const hit = addresses.find((a) => a.id === saved);
  if (hit) return hit;
  const first = addresses[0] ?? null;
  // Only replace the saved id when Swiggy answered with a list; an empty one may just be a failed call.
  if (first && first.id !== saved) await saveAddressId(first.id);
  return first;
}

/** Sign-out / unlink: the next account must not see this one's addresses. */
export function forgetAddresses(): void {
  list = null;
  listInflight = null;
}

/** Choose where to deliver; every screen listening (useCurrentAddress) updates. */
export async function setCurrentAddress(address: SwiggyAddress): Promise<void> {
  const before = await getSavedAddressId();
  await saveAddressId(address.id);
  if (before !== address.id) listeners.forEach((l) => l(address));
}

export function onAddressChange(fn: (a: SwiggyAddress | null) => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

/** The current address and the list to choose from, kept in step with changes made on other screens. */
export function useCurrentAddress(enabled = true) {
  const [address, setAddress] = useState<SwiggyAddress | null>(null);
  const [addresses, setAddresses] = useState<SwiggyAddress[]>([]);
  const [loading, setLoading] = useState(enabled);

  const load = useCallback(async (refresh = false) => {
    setLoading(true);
    try {
      const [current, all] = await Promise.all([getCurrentAddress({ refresh }), listAddresses()]);
      setAddress(current);
      setAddresses(all);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!enabled) return;
    void load();
    return onAddressChange((a) => setAddress(a));
  }, [enabled, load]);

  const select = useCallback(async (a: SwiggyAddress) => {
    setAddress(a);
    await setCurrentAddress(a);
  }, []);

  return { address, addresses, loading, refresh: () => load(true), select };
}

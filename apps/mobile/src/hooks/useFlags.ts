// Feature flags for this user (GET /flags). Off until the server says on, so a flagged
// feature never flashes in; refreshed at most once a minute, and per session (sign-in/out).
import { useEffect, useState } from 'react';
import { API_BASE_URL, getHeaders } from '../services/apiBase';
import { getSessionId } from '../services/session';

type Flags = Record<string, boolean>;
const TTL_MS = 60_000;
let cache: { at: number; session: string | null; flags: Flags } | null = null;
let inflight: Promise<Flags> | null = null;

export async function loadFlags(): Promise<Flags> {
  const session = await getSessionId();
  if (cache && cache.session === session && Date.now() - cache.at < TTL_MS) return cache.flags;
  inflight ??= (async () => {
    try {
      const res = await fetch(`${API_BASE_URL}/flags`, { headers: await getHeaders() });
      const flags = res.ok ? ((await res.json()) as { flags: Flags }).flags : {};
      cache = { at: Date.now(), session, flags };
      return flags;
    } catch {
      return cache?.session === session ? cache.flags : {};
    } finally {
      inflight = null;
    }
  })();
  return inflight;
}

export function useFlag(key: string): boolean {
  const [on, setOn] = useState(false);
  useEffect(() => {
    let live = true;
    void loadFlags().then((flags) => live && setOn(flags[key] === true));
    return () => {
      live = false;
    };
  }, [key]);
  return on;
}

/** Like useFlag, but `null` until the flags have loaded, so a gated screen can show a loading state instead of "off". */
export function useFlagState(key: string): boolean | null {
  const [on, setOn] = useState<boolean | null>(null);
  useEffect(() => {
    let live = true;
    void loadFlags().then((flags) => live && setOn(flags[key] === true));
    return () => {
      live = false;
    };
  }, [key]);
  return on;
}

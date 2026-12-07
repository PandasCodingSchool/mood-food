// Food memory (what the app remembers about how you eat) and the consents that allow it.
// The memory curator agent lives in the intelligence service; these calls only fetch and edit.
import { API_BASE_URL, getHeaders } from './apiBase';

export type MemoryKind = 'loves' | 'not_keen' | 'cuisine' | 'eat_out_night' | 'order_day' | 'rhythm' | 'style' | 'craving';
export interface MemoryFact {
  id: string;
  kind: MemoryKind | string;
  statement: string;
  scope: 'personal' | 'household';
  corrected: boolean;
  /** Where it came from, in words ("ordered 3×"); written by code, never the model. */
  why: string;
  first_seen: string | null;
  last_seen: string | null;
  /** false = the person keeps this one out of the household chat. */
  household_ok: boolean;
}

export interface MemoryState { facts: MemoryFact[]; paused: boolean }

export type ConsentScope = 'orders' | 'home_meals' | 'mood' | 'share_tastes_household';
/** `null` = not asked yet, which the memory treats as "no". */
export type Consents = Record<ConsentScope, boolean | null>;

async function call<T>(path: string, init: RequestInit = {}): Promise<T | null> {
  try {
    const res = await fetch(`${API_BASE_URL}${path}`, { ...init, headers: await getHeaders() });
    return res.ok ? ((await res.json()) as T) : null;
  } catch {
    return null;
  }
}

export async function fetchMemory(refresh = false): Promise<MemoryFact[] | null> {
  return (await fetchMemoryState(refresh))?.facts ?? null;
}

export const fetchMemoryState = (refresh = false) => call<MemoryState>(`/memory${refresh ? '?refresh=true' : ''}`);

/** Keep one memory out of the household chat, or let it back in. */
export const setHousehold = (id: string, ok: boolean) =>
  call<MemoryState>(`/memory/facts/${encodeURIComponent(id)}/household`, { method: 'POST', body: JSON.stringify({ ok }) });

/** Pause memory (nothing used or learned) or resume it. */
export const setPaused = (paused: boolean) => call<MemoryState>('/memory/pause', { method: 'POST', body: JSON.stringify({ paused }) });

/** Forget everything remembered so far, for good. */
export const forgetEverything = () => call<MemoryState>('/memory', { method: 'DELETE' });

/** Everything we keep about you, as JSON (not behind a flag). */
export const exportMyData = () => call<Record<string, unknown>>('/user/me/export');

export async function correctMemory(id: string, statement: string): Promise<MemoryFact[] | null> {
  return (await call<{ facts: MemoryFact[] }>(`/memory/facts/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify({ statement }) }))?.facts ?? null;
}

export async function forgetMemory(id: string): Promise<MemoryFact[] | null> {
  return (await call<{ facts: MemoryFact[] }>(`/memory/facts/${encodeURIComponent(id)}`, { method: 'DELETE' }))?.facts ?? null;
}

export async function fetchConsents(): Promise<Consents | null> {
  return (await call<{ consents: Consents }>('/user/me/consents'))?.consents ?? null;
}

export async function saveConsents(patch: Partial<Record<ConsentScope, boolean>>): Promise<Consents | null> {
  return (await call<{ consents: Consents }>('/user/me/consents', { method: 'PUT', body: JSON.stringify(patch) }))?.consents ?? null;
}

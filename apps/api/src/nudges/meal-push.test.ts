import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Env } from '../config/env.js';
import type { Database } from '../core/tokens.js';
import type { FlagsService } from '../flags/flags.service.js';
import type { IntelligenceService } from '../intelligence/intelligence.service.js';
import type { AnalyticsService } from '../misc/analytics.service.js';
import { DEFAULT_PREFS } from '../notifications/notification-prefs.js';
import type { NotificationsService } from '../notifications/notifications.service.js';
import { decideSlot, MealPushService, type PushMessage } from './meal-push.service.js';

const PICK: PushMessage = { kind: 'meal_morning', title: 'Breakfast idea: Masala Dosa', body: 'Your weekday go-to', route: '/order/choose?dishName=Masala%20Dosa' };
const day = { today: '2026-12-29', yesterday: '2026-12-28' };
const pick = async () => PICK;

test('morning: a check-in reminder when they have not checked in, else the pick', async () => {
  assert.equal((await decideSlot('morning', DEFAULT_PREFS, { streak: 0, lastCheckin: null, ...day }, pick))?.kind, 'checkin_reminder');
  assert.equal((await decideSlot('morning', DEFAULT_PREFS, { streak: 3, lastCheckin: day.today, ...day }, pick))?.kind, 'meal_morning');
  const noReminder = { ...DEFAULT_PREFS, checkinReminder: false };
  assert.equal((await decideSlot('morning', noReminder, { streak: 0, lastCheckin: null, ...day }, pick))?.kind, 'meal_morning');
  const neither = { ...noReminder, morning: { on: false, time: '08:30' } };
  assert.equal(await decideSlot('morning', neither, { streak: 0, lastCheckin: null, ...day }, pick), null);
});

test('streak: only a streak of 2+ that breaks tonight', async () => {
  assert.equal((await decideSlot('streak', DEFAULT_PREFS, { streak: 4, lastCheckin: day.yesterday, ...day }, pick))?.title, 'Keep your 4-day streak');
  assert.equal(await decideSlot('streak', DEFAULT_PREFS, { streak: 4, lastCheckin: day.today, ...day }, pick), null);    // already in
  assert.equal(await decideSlot('streak', DEFAULT_PREFS, { streak: 1, lastCheckin: day.yesterday, ...day }, pick), null); // not worth it
  assert.equal(await decideSlot('streak', DEFAULT_PREFS, { streak: 6, lastCheckin: '2026-12-20', ...day }, pick), null);  // already broken
  assert.equal(await decideSlot('streak', { ...DEFAULT_PREFS, streak: false }, { streak: 4, lastCheckin: day.yesterday, ...day }, pick), null);
});

/** A fake Drizzle chain resolving every select to `rows`. */
function db(rows: unknown[]) {
  const chain: Record<string, unknown> = {};
  for (const m of ['from', 'where', 'innerJoin', 'leftJoin', 'limit']) chain[m] = () => chain;
  chain.then = (ok: (v: unknown) => unknown) => Promise.resolve(rows).then(ok);
  return { select: () => chain, selectDistinct: () => chain } as unknown as Database;
}

function make(opts: { on?: boolean; nudge?: PushMessage | null } = {}) {
  const store = new Map<string, string>();
  const pushed: Array<Record<string, unknown>> = [];
  const asked: unknown[] = [];
  const service = new MealPushService(
    db([{ streak: 3, progress: { lastCheckinDate: '2026-12-29' }, diets: ['vegetarian'], allergies: [], cuisines: [] }]),
    { NODE_ENV: 'test' } as Env,
    {
      get: async (k: string) => store.get(k) ?? null,
      set: async (k: string, v: string, ...args: unknown[]) => { if (args.includes('NX') && store.has(k)) return null; store.set(k, v); return 'OK'; },
    } as never,
    { isOn: async () => opts.on ?? true } as unknown as FlagsService,
    { json: async (_m: string, _p: string, o: { body: unknown }) => { asked.push(o.body); return { nudge: opts.nudge === undefined ? { ...PICK, kind: 'meal_evening' } : opts.nudge }; } } as unknown as IntelligenceService,
    { pushOnly: async (n: Record<string, unknown>) => { pushed.push(n); return 'sent'; } } as unknown as NotificationsService,
    { track: async () => true } as unknown as AnalyticsService,
  );
  return { service, store, pushed, asked };
}

const EVENING = new Date('2026-12-29T19:35:00+05:30');

test('the evening pick is pushed once (push only, meal channel), with their limits sent for the pick', async () => {
  const { service, pushed, asked } = make();
  assert.equal(await service.forUser('u1', null, EVENING), 1);
  assert.equal(await service.forUser('u1', null, new Date(EVENING.getTime() + 15 * 60_000)), 0); // next tick: already sent
  assert.equal(pushed.length, 1);
  assert.equal(pushed[0].channelId, 'meal_picks');
  assert.deepEqual(pushed[0].data, { route: PICK.route, kind: 'meal_evening', slot: 'evening' });
  assert.deepEqual(asked[0], { which: 'evening', preferences: { dietary_restrictions: ['vegetarian'], allergies: [], cuisine_types: [] } });
});

test('no flag, not due, switched off, or Haldi already nudged this evening: nothing', async () => {
  assert.equal(await make({ on: false }).service.forUser('u1', null, EVENING), 0);
  assert.equal(await make().service.forUser('u1', null, new Date('2026-12-29T15:00:00+05:30')), 0);
  assert.equal(await make().service.forUser('u1', { evening: { on: false, time: '19:30' } }, EVENING), 0);
  const nudged = make();
  nudged.store.set('nudge:u1:2026-12-29', 'tonight_plan');
  assert.equal(await nudged.service.forUser('u1', null, EVENING), 0);
  const nothing = make({ nudge: null });
  assert.equal(await nothing.service.forUser('u1', null, EVENING), 0);
  assert.equal(nothing.store.get('push:u1:2026-12-29:evening'), 'none'); // not asked again this evening
});

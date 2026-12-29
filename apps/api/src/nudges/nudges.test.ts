import assert from 'node:assert/strict';
import { test } from 'node:test';
import { requestContext } from '../common/request-context.js';
import type { Env } from '../config/env.js';
import type { Database } from '../core/tokens.js';
import type { FlagsService } from '../flags/flags.service.js';
import type { IntelligenceService } from '../intelligence/intelligence.service.js';
import type { AnalyticsService } from '../misc/analytics.service.js';
import type { NotificationsService } from '../notifications/notifications.service.js';
import { istDay, NudgesService, type Nudge } from './nudges.service.js';

const NOW = new Date('2026-12-09T12:30:00Z'); // 6 pm IST, Wednesday

/** A fake Drizzle chain that resolves every select to `rows`. */
function db(rows: unknown[]) {
  const chain: Record<string, unknown> = {};
  for (const m of ['from', 'where', 'innerJoin', 'leftJoin', 'limit']) chain[m] = () => chain;
  chain.then = (ok: (v: unknown) => unknown) => Promise.resolve(rows).then(ok);
  return { select: () => chain, selectDistinct: () => chain } as unknown as Database;
}

function make(opts: { nudge?: Nudge | null; on?: string[] } = {}) {
  const store = new Map<string, string>();
  const created: Array<Record<string, unknown>> = [];
  const asked: Array<{ path: string; body: unknown; flags?: string[] }> = [];
  const service = new NudgesService(
    db([{ title: 'Kosha Mangsho', prep: 20, cook: 70, userId: 'u1' }]),
    { NODE_ENV: 'test' } as Env,
    {
      get: async (k: string) => store.get(k) ?? null,
      set: async (k: string, v: string, ...args: unknown[]) => { if (args.includes('NX') && store.has(k)) return null; store.set(k, v); return 'OK'; },
    } as never,
    { isOn: async (key: string) => (opts.on ?? ['nudges']).includes(key) } as unknown as FlagsService,
    { json: async (_m: string, path: string, o: { body: unknown }) => { asked.push({ path, body: o.body, flags: requestContext()?.flags }); return { nudge: opts.nudge === undefined ? { kind: 'tonight_plan', title: "Tonight's plan is Kosha Mangsho", body: 'Still on?', route: '/kitchen-circle' } : opts.nudge }; } } as unknown as IntelligenceService,
    { pushOnly: async (n: Record<string, unknown>) => { created.push(n); return 'sent'; } } as unknown as NotificationsService,
    { track: async () => true } as unknown as AnalyticsService,
  );
  return { service, created, asked };
}

test('a due nudge is delivered once per IST day, with tonight and the forwarded flags', async () => {
  const { service, created, asked } = make({ on: ['nudges', 'cross_mode_memory'] });
  assert.equal(await service.nudgeOne('u1', NOW), true);
  assert.equal(await service.nudgeOne('u1', NOW), false);  // already nudged today
  assert.equal(created.length, 1);
  assert.deepEqual(created[0].data, { route: '/kitchen-circle', kind: 'tonight_plan' });
  assert.equal(created[0].channelId, 'meal_picks'); // push only, on the app's meal channel
  assert.deepEqual(asked[0].body, { tonight: { title: 'Kosha Mangsho', minutes: 90, weekday: 2 } });
  assert.deepEqual(asked[0].flags, ['cross_mode_memory']);
});

test('no flag, or nothing due, sends nothing', async () => {
  assert.equal(await make({ on: [] }).service.nudgeOne('u1', NOW), false);
  const quiet = make({ nudge: null });
  assert.equal(await quiet.service.nudgeOne('u1', NOW), false);
  assert.equal(quiet.created.length, 0);
});

test('a tick goes through active people', async () => {
  assert.deepEqual(await make().service.tick({ now: NOW, force: true }), { sent: 1 });
});

test('istDay is the IST date and Monday-first weekday', () => {
  assert.deepEqual(istDay(new Date('2026-12-06T19:00:00Z')), { date: '2026-12-07', weekday: 0 }); // 00:30 Monday IST
});

test('an evening meal pick already sent today means no Haldi nudge as well', async () => {
  const { service, created } = make();
  await (service as unknown as { redis: { set: (k: string, v: string) => Promise<unknown> } }).redis.set('push:u1:2026-12-09:evening', 'meal_evening');
  assert.equal(await service.nudgeOne('u1', NOW), false);
  assert.equal(created.length, 0);
});

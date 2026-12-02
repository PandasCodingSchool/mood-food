import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { FlagsService } from '../flags/flags.service.js';
import { type IntelligenceService, UpstreamError } from '../intelligence/intelligence.service.js';
import type { AnalyticsService } from '../misc/analytics.service.js';
import type { IncomingSignal, SignalsService } from '../signals/signals.service.js';
import { YourFoodController } from './your-food.controller.js';

const user = { id: 'u1' } as never;

function make(opts: { on?: string[]; down?: boolean } = {}) {
  const appended: IncomingSignal[] = [];
  const deleted: (string | undefined)[] = [];
  const tracked: string[] = [];
  const paths: string[] = [];
  const controller = new YourFoodController(
    { isOn: async (flag: string) => (opts.on ?? ['your_food', 'mood_journal']).includes(flag) } as unknown as FlagsService,
    { json: async (_m: string, path: string) => { paths.push(path); if (opts.down) throw new UpstreamError('down'); return { month: '2026-12', days: [], patterns: [] }; } } as unknown as IntelligenceService,
    {
      append: async (_u: string, batch: IncomingSignal[]) => { appended.push(...batch); return { stored: batch.length, profile: null }; },
      deleteMoodCheckins: async (_u: string, day?: string) => { deleted.push(day); return 2; },
    } as unknown as SignalsService,
    { track: async (event: string) => { tracked.push(event); return true; } } as unknown as AnalyticsService,
  );
  return { controller, appended, deleted, tracked, paths };
}

const status = async (p: Promise<unknown>) => {
  try { await p; return 200; } catch (err) { return (err as { getStatus?: () => number }).getStatus?.() ?? 500; }
};

test('each surface is hidden until its own flag is on', async () => {
  const { controller, paths } = make({ on: ['your_food'] });
  assert.equal(await status(controller.summary(user)), 200);
  assert.equal(await status(controller.journal(user)), 404);
  assert.equal(await status(controller.deleteAll(user)), 404);
  assert.deepEqual(paths, ['/api/your-food/u1']);
});

test('reads pass the month through for this user and count the view', async () => {
  const { controller, paths, tracked } = make();
  await controller.summary(user, '2026-11');
  await controller.journal(user, '2026-12');
  assert.deepEqual(paths, ['/api/your-food/u1?month=2026-11', '/api/your-food/u1/journal?month=2026-12']);
  assert.deepEqual(tracked, ['your_food_viewed', 'journal_viewed']);
});

test('deleting a day erases its check-ins, then tells the learner with no mood data', async () => {
  const { controller, appended, deleted, paths } = make();
  await controller.deleteDay(user, '2026-12-01');
  await controller.deleteAll(user);
  assert.deepEqual(deleted, ['2026-12-01', undefined]);
  assert.deepEqual(appended.map((s) => [s.type, s.payload]), [['mood_delete', { day: '2026-12-01' }], ['mood_delete', { all: true }]]);
  assert.deepEqual(paths, ['/api/your-food/u1/journal?month=2026-12', '/api/your-food/u1/journal']);
});

test('an intelligence outage is a clean 503', async () => {
  assert.equal(await status(make({ down: true }).controller.summary(user)), 503);
});

test('spend is only asked for when the person opted in', async () => {
  const { controller, paths } = make();
  await controller.summary(user, '2026-12', 'true');
  await controller.summary(user, undefined, 'nope');
  assert.deepEqual(paths, ['/api/your-food/u1?month=2026-12&spend=true', '/api/your-food/u1']);
});

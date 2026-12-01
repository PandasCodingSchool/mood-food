import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { FlagsService } from '../flags/flags.service.js';
import { type IntelligenceService, UpstreamError } from '../intelligence/intelligence.service.js';
import type { AnalyticsService } from '../misc/analytics.service.js';
import type { IncomingSignal, SignalsService } from '../signals/signals.service.js';
import { MemoryController } from './memory.controller.js';

const user = { id: 'u1' } as never;

function make(opts: { on?: boolean; down?: boolean } = {}) {
  const appended: IncomingSignal[] = [];
  const tracked: string[] = [];
  const paths: string[] = [];
  const controller = new MemoryController(
    { isOn: async () => opts.on ?? true } as unknown as FlagsService,
    { json: async (_m: string, path: string) => { paths.push(path); if (opts.down) throw new UpstreamError('down'); return { facts: [{ id: 'loves:rajma chawal' }] }; } } as unknown as IntelligenceService,
    { append: async (_u: string, batch: IncomingSignal[]) => { appended.push(...batch); return { stored: batch.length, profile: null }; } } as unknown as SignalsService,
    { track: async (event: string) => { tracked.push(event); return true; } } as unknown as AnalyticsService,
  );
  return { controller, appended, tracked, paths };
}

const status = async (p: Promise<unknown>) => {
  try { await p; return 200; } catch (err) { return (err as { getStatus?: () => number }).getStatus?.() ?? 500; }
};

test('memory is hidden until the memory_facts flag is on for the user', async () => {
  const { controller, paths } = make({ on: false });
  assert.equal(await status(controller.get(user)), 404);
  assert.equal(await status(controller.forget(user, 'loves:x')), 404);
  assert.deepEqual(paths, []); // never reaches intelligence
});

test('reading the memory asks intelligence for this user and counts the view', async () => {
  const { controller, paths, tracked } = make();
  assert.deepEqual(await controller.get(user, 'true'), { facts: [{ id: 'loves:rajma chawal' }], paused: false });
  assert.deepEqual(paths, ['/api/memory/u1?refresh=true']);
  assert.deepEqual(tracked, ['memory_viewed']);
});

test('edits are memory_edit signals, then the fresh memory is returned', async () => {
  const { controller, appended, tracked } = make();
  await controller.correct(user, 'loves:rajma chawal', { statement: 'Rajma on Sundays only' });
  await controller.forget(user, 'loves:paneer butter masala');
  assert.deepEqual(appended.map((s) => s.payload), [
    { fact_id: 'loves:rajma chawal', action: 'correct', statement: 'Rajma on Sundays only' },
    { fact_id: 'loves:paneer butter masala', action: 'delete' },
  ]);
  assert.ok(appended.every((s) => s.type === 'memory_edit'));
  assert.deepEqual(tracked, ['memory_fact_corrected', 'memory_fact_deleted']);
});

test('an intelligence outage is a clean 503', async () => {
  assert.equal(await status(make({ down: true }).controller.get(user)), 503);
});

test('household, pause and forget-everything are memory_edit signals', async () => {
  const { controller, appended, tracked } = make();
  await controller.household(user, 'loves:rajma chawal', { ok: false });
  await controller.pause(user, { paused: true });
  await controller.pause(user, { paused: false });
  await controller.forgetAll(user);
  assert.deepEqual(appended.map((s) => s.payload), [
    { fact_id: 'loves:rajma chawal', action: 'household_off' },
    { action: 'pause' },
    { action: 'resume' },
    { action: 'forget_all' },
  ]);
  assert.deepEqual(tracked, ['memory_household_changed', 'memory_paused', 'memory_resumed', 'memory_forgotten_all']);
});

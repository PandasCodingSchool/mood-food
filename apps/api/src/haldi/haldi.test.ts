import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { FlagsService } from '../flags/flags.service.js';
import { type IntelligenceService, UpstreamError } from '../intelligence/intelligence.service.js';
import type { AnalyticsService } from '../misc/analytics.service.js';
import { HaldiController } from './haldi.controller.js';

const user = { id: 'u1' } as never;
function make(opts: { on?: boolean; down?: boolean } = {}) {
  const calls: Array<{ path: string; body: unknown }> = [];
  const tracked: Array<{ event: string; props: unknown }> = [];
  const controller = new HaldiController(
    { isOn: async () => opts.on ?? true } as unknown as FlagsService,
    { json: async (_m: string, path: string, o: { body: unknown }) => { calls.push({ path, body: o.body }); if (opts.down) throw new UpstreamError('down'); return { reply: 'Rajma tonight.', recommendations: [{}], game: null, method: 'agent' }; } } as unknown as IntelligenceService,
    { track: async (event: string, _u: string, props: unknown) => { tracked.push({ event, props }); return true; } } as unknown as AnalyticsService,
  );
  return { controller, calls, tracked };
}
const status = async (p: Promise<unknown>) => { try { await p; return 200; } catch (err) { return (err as { getStatus?: () => number }).getStatus?.() ?? 500; } };

test('hidden until haldi_personal is on for the user', async () => {
  const { controller, calls } = make({ on: false });
  assert.equal(await status(controller.chat(user, { message: 'hi', recent: [] })), 404);
  assert.equal(calls.length, 0);
});

test('asks intelligence as this user and counts the message without its text', async () => {
  const { controller, calls, tracked } = make();
  const out = await controller.chat(user, { message: 'dinner?', recent: [{ role: 'user', text: 'hi' }] });
  assert.equal((out as { reply: string }).reply, 'Rajma tonight.');
  assert.deepEqual(calls, [{ path: '/api/haldi/personal', body: { user_id: 'u1', message: 'dinner?', recent: [{ role: 'user', text: 'hi' }] } }]);
  assert.deepEqual(tracked, [{ event: 'haldi_message_sent', props: { surface: 'personal', method: 'agent', picks: 1, game: false } }]);
  assert.ok(!JSON.stringify(tracked).includes('dinner?'));
});

test('an intelligence outage is a clean 503', async () => {
  assert.equal(await status(make({ down: true }).controller.chat(user, { message: 'x', recent: [] })), 503);
});

import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Database } from '../core/tokens.js';
import type { FlagsService } from '../flags/flags.service.js';
import { type IntelligenceService, UpstreamError } from '../intelligence/intelligence.service.js';
import type { AnalyticsService } from '../misc/analytics.service.js';
import type { IncomingSignal, SignalsService } from '../signals/signals.service.js';
import { HaldiController, recentDays } from './haldi.controller.js';

const user = { id: 'u1' } as never;
function make(opts: { on?: boolean; down?: boolean; heard?: string } = {}) {
  const appended: IncomingSignal[] = [];
  const calls: Array<{ path: string; body: unknown }> = [];
  const tracked: Array<{ event: string; props: unknown }> = [];
  const chain: Record<string, unknown> = {};
  for (const m of ['from', 'where']) chain[m] = () => chain;
  chain.then = (ok: (v: unknown) => unknown) => Promise.resolve([{ diets: ['vegetarian'], allergies: ['nuts'] }]).then(ok);
  const controller = new HaldiController(
    { select: () => chain } as unknown as Database,
    { isOn: async () => opts.on ?? true } as unknown as FlagsService,
    { json: async (_m: string, path: string, o: { body: unknown }) => {
      calls.push({ path, body: o.body });
      if (opts.down) throw new UpstreamError('down');
      if (path.endsWith('/transcribe')) return { text: opts.heard ?? 'something light and middle eastern' };
      return { reply: 'Rajma tonight.', recommendations: [{}], game: null, method: 'agent' };
    } } as unknown as IntelligenceService,
    { track: async (event: string, _u: string, props: unknown) => { tracked.push({ event, props }); return true; } } as unknown as AnalyticsService,
    { append: async (_u: string, batch: IncomingSignal[]) => { appended.push(...batch); return { stored: batch.length, profile: null }; } } as unknown as SignalsService,
  );
  return { controller, calls, tracked, appended };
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
  assert.deepEqual(calls, [{ path: '/api/haldi/personal', body: { user_id: 'u1', message: 'dinner?', recent: [{ role: 'user', text: 'hi' }],
    preferences: { dietary_restrictions: ['vegetarian'], allergies: ['nuts'] } } }]);
  assert.deepEqual(tracked, [{ event: 'haldi_message_sent', props: { surface: 'personal', via: 'text', method: 'agent', picks: 1, game: false, searched: 0 } }]);
  assert.ok(!JSON.stringify(tracked).includes('dinner?'));
});

test('an intelligence outage is a clean 503', async () => {
  assert.equal(await status(make({ down: true }).controller.chat(user, { message: 'x', recent: [] })), 503);
});

test('confirmed actions become memory edits or a meal_logged signal', async () => {
  const { controller, appended, tracked } = make();
  const [today] = recentDays();
  await controller.act(user, { type: 'remember', statement: 'Vegetarian on Tuesdays' });
  await controller.act(user, { type: 'forget', fact_id: 'loves:paneer tikka' });
  await controller.act(user, { type: 'log_meal', dish: 'Pav Bhaji', day: today, where: 'out' });
  assert.deepEqual(appended.map((s) => [s.type, s.payload]), [
    ['memory_edit', { action: 'remember', statement: 'Vegetarian on Tuesdays' }],
    ['memory_edit', { action: 'delete', fact_id: 'loves:paneer tikka' }],
    ['meal_logged', { dish: 'Pav Bhaji', day: today, where: 'out' }],
  ]);
  assert.deepEqual(tracked.map((t) => t.event), ['haldi_action_applied', 'haldi_action_applied', 'haldi_action_applied']);
});

test('only meals from today or yesterday can be logged, and only with the flag on', async () => {
  const { controller, appended } = make();
  assert.equal(await status(controller.act(user, { type: 'log_meal', dish: 'Dosa', day: '2020-01-01', where: 'home' })), 400);
  assert.equal(await status(make({ on: false }).controller.act(user, { type: 'remember', statement: 'x y' })), 404);
  assert.deepEqual(appended, []);
});

test('recentDays is today and yesterday in IST', () => {
  assert.deepEqual(recentDays(new Date('2026-12-01T20:00:00Z')), ['2026-12-02', '2026-12-01']);   // 01:30 IST on the 2nd
});

test('the chat sends the person\'s diet limits so search never shows what they can\'t eat', async () => {
  const { controller, calls } = make();
  await controller.chat(user, { message: 'hummus?', recent: [] });
  assert.deepEqual((calls[0].body as { preferences: unknown }).preferences, { dietary_restrictions: ['vegetarian'], allergies: ['nuts'] });
});

test('voice is transcribed with food hints, then answered like a typed message', async () => {
  const { controller, calls, tracked } = make();
  const out = await controller.voice(user, { audio: 'AAAAAAAAAAAAAAAAAAAA', mimeType: 'audio/m4a', seconds: 3, recent: [] });
  assert.equal(out.transcript, 'something light and middle eastern');
  assert.equal(calls[0].path, '/api/kitchen-circle/chat/transcribe');
  assert.ok(((calls[0].body as { hints: string[] }).hints).includes('shawarma'));
  assert.equal((calls[1].body as { message: string }).message, 'something light and middle eastern');
  assert.equal((tracked.at(-1)!.props as { via: string }).via, 'voice');
});

test('silence is a clean 422, and voice needs the flag', async () => {
  assert.equal(await status(make({ heard: '  ' }).controller.voice(user, { audio: 'AAAAAAAAAAAAAAAAAAAA', mimeType: 'audio/m4a', recent: [] })), 422);
  assert.equal(await status(make({ on: false }).controller.voice(user, { audio: 'AAAAAAAAAAAAAAAAAAAA', mimeType: 'audio/m4a', recent: [] })), 404);
});

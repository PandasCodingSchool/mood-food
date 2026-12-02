import assert from 'node:assert/strict';
import { test } from 'node:test';
import { coarseIp } from './analytics.controller.js';

test('analytics keeps only the network part of an IP address', () => {
  assert.equal(coarseIp('203.0.113.77'), '203.0.113.0');
  assert.equal(coarseIp('::ffff:198.51.100.9'), '198.51.100.0');
  assert.equal(coarseIp('2001:db8:85a3:8d3:1319:8a2e:370:7348'), '2001:db8:85a3::');
  assert.equal(coarseIp('2001:db8::1'), '2001:db8::');
  assert.equal(coarseIp('::1'), null);
  assert.equal(coarseIp(undefined), null);
  assert.equal(coarseIp('not-an-ip'), null);
});

test('event names must be object_action snake_case', async () => {
  const { EVENT_NAME } = await import('./analytics.service.js');
  for (const ok of ['mood_checkin_saved', 'game_completed', 'haldi_action_applied', 'd7_reminder_sent']) assert.ok(EVENT_NAME.test(ok), ok);
  for (const bad of ['MoodCheckin', 'click', 'mood-checkin', 'mood checkin', '_x', 'x_', 'Mood_saved']) assert.ok(!EVENT_NAME.test(bad), bad);
});

test('analytics drops personal-data keys and caps oversized properties', async () => {
  const { cleanProperties } = await import('./analytics.service.js');
  assert.deepEqual(
    cleanProperties({ dish_id: 'in_004', dish_name: 'Dal Tadka', email: 'a@b.c', user_name: 'Riya', name: 'Riya', phone: '9', delivery_address: 'x', lat: 1, game: 'wheel' }),
    { dish_id: 'in_004', dish_name: 'Dal Tadka', game: 'wheel' },
  );
  const big = cleanProperties({ game: 'wheel', blob: { rows: 'x'.repeat(5_000) }, note: 'y'.repeat(5_000) });
  assert.deepEqual(Object.keys(big).sort(), ['game', 'note', 'truncated']);
  assert.equal((big.note as string).length, 200);
});

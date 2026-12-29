import assert from 'node:assert/strict';
import { test } from 'node:test';
import { applyPatch, DEFAULT_PREFS, dueSlots, prefsPatchSchema, readPrefs } from './notification-prefs.js';

const ist = (hhmm: string) => new Date(`2026-12-29T${hhmm}:00+05:30`);

test('stored prefs: null, partial or broken values come back complete; out-of-range times fall back', () => {
  assert.deepEqual(readPrefs(null), DEFAULT_PREFS);
  assert.deepEqual(readPrefs({ evening: { on: false } }).evening, { on: false, time: '19:30' });
  assert.deepEqual(readPrefs({ morning: { on: true, time: '03:00' } }).morning, { on: true, time: '08:30' });
  assert.deepEqual(readPrefs({ enabled: 'yes' }), DEFAULT_PREFS);
});

test('a patch changes only what it names, and only to allowed times', () => {
  const next = applyPatch(DEFAULT_PREFS, prefsPatchSchema.parse({ morning: { time: '07:45' }, streak: false }));
  assert.deepEqual(next, { ...DEFAULT_PREFS, morning: { on: true, time: '07:45' }, streak: false });
  assert.equal(prefsPatchSchema.safeParse({ evening: { time: '23:00' } }).success, false);
  assert.equal(prefsPatchSchema.safeParse({ morning: { time: '08:10' } }).success, false); // quarter hours only
});

test('slots are due from their time for 45 minutes, never after 9:30 pm, nothing when switched off', () => {
  assert.deepEqual(dueSlots(DEFAULT_PREFS, ist('08:29')), []);
  assert.deepEqual(dueSlots(DEFAULT_PREFS, ist('08:30')), ['morning']);
  assert.deepEqual(dueSlots(DEFAULT_PREFS, ist('09:14')), ['morning']);
  assert.deepEqual(dueSlots(DEFAULT_PREFS, ist('09:15')), []);
  assert.deepEqual(dueSlots(DEFAULT_PREFS, ist('19:40')), ['evening']);
  assert.deepEqual(dueSlots(DEFAULT_PREFS, ist('20:35')), ['streak']);
  assert.deepEqual(dueSlots({ ...DEFAULT_PREFS, evening: { on: true, time: '21:00' } }, ist('21:30')), []);
  assert.deepEqual(dueSlots({ ...DEFAULT_PREFS, enabled: false }, ist('08:30')), []);
  // Morning pick off but the check-in reminder on: the morning slot still runs (it may remind).
  assert.deepEqual(dueSlots({ ...DEFAULT_PREFS, morning: { on: false, time: '08:30' } }, ist('08:30')), ['morning']);
});

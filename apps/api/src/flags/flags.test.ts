import assert from 'node:assert/strict';
import { test } from 'node:test';
import { bucket, evaluate, type Flag } from './flags.service.js';

const flag = (over: Partial<Flag> = {}): Flag => ({
  key: 'memory_facts', description: '', enabled: true, rolloutPercent: 0, allowUserIds: [], clientVisible: true, updatedAt: new Date(), ...over,
});
const users = Array.from({ length: 2_000 }, (_, i) => `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`);

test('missing, disabled and killed flags are off', () => {
  assert.equal(evaluate(undefined, 'u1'), false);
  assert.equal(evaluate(flag({ enabled: false, rolloutPercent: 100 }), 'u1'), false);
  assert.equal(evaluate(flag({ rolloutPercent: 100 }), 'u1', new Set(['memory_facts'])), false);
});

test('allow-listed users get the flag before any rollout; signed-out users only at 100%', () => {
  assert.equal(evaluate(flag({ allowUserIds: ['u1'] }), 'u1'), true);
  assert.equal(evaluate(flag({ allowUserIds: ['u1'] }), 'u2'), false);
  assert.equal(evaluate(flag({ rolloutPercent: 50 }), null), false);
  assert.equal(evaluate(flag({ rolloutPercent: 100 }), null), true);
});

test('rollout is stable per user, roughly the right share, and grows monotonically', () => {
  const on = (pct: number) => new Set(users.filter((u) => evaluate(flag({ rolloutPercent: pct }), u)));
  const ten = on(10);
  const fifty = on(50);
  assert.ok(ten.size > 140 && ten.size < 260, `10% gave ${ten.size}/2000`);
  assert.ok([...ten].every((u) => fifty.has(u)), 'raising the rollout never turns a user off');
  assert.deepEqual(on(10), ten, 'same users every time');
});

test('different flags roll out to different users', () => {
  const a = users.filter((u) => bucket('memory_facts', u) < 10);
  const b = users.filter((u) => bucket('nudges', u) < 10);
  assert.notDeepEqual(a, b);
});

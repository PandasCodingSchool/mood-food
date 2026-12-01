import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Redis } from 'ioredis';
import type { Env } from '../config/env.js';
import type { IntelligenceService } from '../intelligence/intelligence.service.js';
import { PENDING_KEY, UserPurgeService } from './user-purge.service.js';

function fakes(up: { value: boolean }) {
  const sets = new Map<string, Set<string>>();
  const locks = new Set<string>();
  const set = (key: string) => sets.get(key) ?? sets.set(key, new Set()).get(key)!;
  const redis = {
    sadd: async (key: string, member: string) => (set(key).add(member), 1),
    srem: async (key: string, member: string) => (set(key).delete(member) ? 1 : 0),
    smembers: async (key: string) => [...set(key)],
    set: async (key: string) => (locks.has(key) ? null : (locks.add(key), 'OK')),
  } as unknown as Redis;
  const calls: unknown[] = [];
  const intelligence = {
    tryJson: async (_method: string, path: string, body: unknown) => {
      calls.push({ path, body });
      return up.value ? { success: true } : null;
    },
  } as unknown as IntelligenceService;
  const service = new UserPurgeService({ NODE_ENV: 'test' } as Env, redis, intelligence);
  return { service, pending: () => [...set(PENDING_KEY)], calls, unlock: () => locks.clear() };
}

test('purge calls intelligence for the user and queues nothing on success', async () => {
  const { service, pending, calls } = fakes({ value: true });
  assert.equal(await service.purge('u1'), true);
  assert.deepEqual(calls, [{ path: '/api/learn/purge', body: { user_id: 'u1' } }]);
  assert.deepEqual(pending(), []);
});

test('a failed purge is queued, and the retry drains the queue once intelligence is back', async () => {
  const up = { value: false };
  const { service, pending, unlock } = fakes(up);
  assert.equal(await service.purge('u1'), false);
  assert.deepEqual(pending(), ['u1']);

  assert.equal(await service.retryPending(), 0); // still down: stays queued
  assert.deepEqual(pending(), ['u1']);

  up.value = true;
  unlock();
  assert.equal(await service.retryPending(), 1);
  assert.deepEqual(pending(), []);
});

test('only one instance retries at a time', async () => {
  const up = { value: false };
  const { service, calls } = fakes(up);
  await service.purge('u1');
  await service.retryPending();
  const before = calls.length;
  assert.equal(await service.retryPending(), 0); // lock held
  assert.equal(calls.length, before);
});

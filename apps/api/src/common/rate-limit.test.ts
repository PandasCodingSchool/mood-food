import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { AuthUser } from '../auth/auth.types.js';
import type { SessionsService } from '../auth/sessions.service.js';
import type { Env } from '../config/env.js';
import { RateLimitGuard } from './rate-limit.js';

/** Just enough Redis for the fixed-window limiter. */
const fakeRedis = () => {
  const counts = new Map<string, number>();
  return {
    counts,
    multi() {
      let key = '';
      const chain = {
        incr(k: string) { key = k; counts.set(k, (counts.get(k) ?? 0) + 1); return chain; },
        expire() { return chain; },
        async exec() { return [[null, counts.get(key)]]; },
      };
      return chain;
    },
  };
};

const USER: AuthUser = { id: 'user-1', sessionId: 's1', role: 'user', isGuest: false };
/** Only `mfs_valid` is a live session; everything else resolves to nothing. */
const sessions = { resolve: async (t: string) => (t === 'mfs_valid' ? USER : null) } as unknown as SessionsService;
const env = { RATE_LIMIT_GENERAL: 3, RATE_LIMIT_IP: 1000, RATE_LIMIT_AI: 2, RATE_LIMIT_SIGNALS: 100, RATE_LIMIT_SIGNUP: 20 } as Env;

function setup() {
  const redis = fakeRedis();
  const guard = new RateLimitGuard(new Reflector(), redis as never, sessions, env);
  const call = async (headers: Record<string, string> = {}, ip = '1.2.3.4') => {
    const req = { headers, ip, body: {} };
    const reply = { header: () => reply };
    const ctx = {
      getType: () => 'http',
      getHandler: () => () => undefined,
      getClass: () => class {},
      switchToHttp: () => ({ getRequest: () => req, getResponse: () => reply }),
    } as unknown as ExecutionContext;
    return guard.canActivate(ctx);
  };
  return { call, redis };
}

test('a client cannot get fresh buckets by inventing a new bearer token each request', async () => {
  const { call } = setup();
  for (let i = 0; i < 3; i++) await call({ authorization: `Bearer mfs_made_up_${i}` });
  // Same IP, a different made-up token: still the IP's bucket, so the 4th request is refused.
  await assert.rejects(() => call({ authorization: 'Bearer mfs_made_up_999' }), (e: { getStatus(): number }) => e.getStatus() === 429);
});

test('requests with no token or a junk x-session-id share the IP bucket too', async () => {
  const { call } = setup();
  await call();
  await call({ 'x-session-id': 'junk-1' });
  await call({ 'x-session-id': 'junk-2' });
  await assert.rejects(() => call({ 'x-session-id': 'junk-3' }), (e: { getStatus(): number }) => e.getStatus() === 429);
});

test('a real session is counted per user, whatever IP it arrives from', async () => {
  const { call, redis } = setup();
  const auth = { authorization: 'Bearer mfs_valid' };
  await call(auth, '10.0.0.1');
  await call(auth, '10.0.0.2');
  await call(auth, '10.0.0.3');
  await assert.rejects(() => call(auth, '10.0.0.4'), (e: { getStatus(): number }) => e.getStatus() === 429);
  assert.ok([...redis.counts.keys()].some((k) => k.startsWith('rl:general:u:user-1:')));
});

test('one signed-in user hitting the limit does not block another user on the same IP', async () => {
  const { call } = setup();
  const auth = { authorization: 'Bearer mfs_valid' };
  for (let i = 0; i < 3; i++) await call(auth, '9.9.9.9');
  await assert.rejects(() => call(auth, '9.9.9.9'));
  await call({}, '9.9.9.9'); // an anonymous client on that IP has its own (IP) bucket
});

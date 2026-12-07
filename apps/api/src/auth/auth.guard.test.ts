import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Env } from '../config/env.js';
import { ADMIN_MAX_FAILURES, AdminOnly, AuthGuard } from './auth.guard.js';
import type { SessionsService } from './sessions.service.js';

const env = { ADMIN_USERNAME: 'admin', ADMIN_PASSWORD: 'correct-horse-battery' } as Env;
const basic = (user: string, pass: string) => `Basic ${Buffer.from(`${user}:${pass}`).toString('base64')}`;

const fakeRedis = (opts: { broken?: boolean } = {}) => {
  const counts = new Map<string, number>();
  const boom = () => { if (opts.broken) throw new Error('redis down'); };
  return {
    counts,
    async get(k: string) { boom(); return counts.has(k) ? String(counts.get(k)) : null; },
    multi() {
      const chain = {
        incr(k: string) { boom(); counts.set(k, (counts.get(k) ?? 0) + 1); return chain; },
        expire() { return chain; },
        async exec() { return []; },
      };
      return chain;
    },
  };
};

class AdminRoute { @AdminOnly() handler() { return 1; } }

function setup(redisOpts?: { broken?: boolean }) {
  const redis = fakeRedis(redisOpts);
  const sessions = { resolve: async () => null } as unknown as SessionsService;
  const guard = new AuthGuard(new Reflector(), sessions, env, redis as never);
  const attempt = (authorization: string | undefined, ip = '5.5.5.5') => {
    const req = { headers: { authorization }, ip };
    const ctx = {
      getType: () => 'http',
      getHandler: () => AdminRoute.prototype.handler,
      getClass: () => AdminRoute,
      switchToHttp: () => ({ getRequest: () => req }),
    } as unknown as ExecutionContext;
    return guard.canActivate(ctx);
  };
  return { attempt, redis };
}
const status = (e: unknown) => (e as { getStatus(): number }).getStatus();

test('the right admin credentials work', async () => {
  const { attempt } = setup();
  assert.equal(await attempt(basic('admin', 'correct-horse-battery')), true);
});

test('wrong passwords are refused, then the IP is locked out even for the right password', async () => {
  const { attempt } = setup();
  for (let i = 0; i < ADMIN_MAX_FAILURES; i++) {
    await assert.rejects(() => attempt(basic('admin', `guess-${i}`)), (e) => status(e) === 401);
  }
  await assert.rejects(() => attempt(basic('admin', 'correct-horse-battery')), (e) => status(e) === 429);
  await assert.rejects(() => attempt(basic('admin', 'another-guess')), (e) => status(e) === 429);
});

test('the lockout is per IP: someone else can still sign in', async () => {
  const { attempt } = setup();
  for (let i = 0; i < ADMIN_MAX_FAILURES; i++) await assert.rejects(() => attempt(basic('admin', `x${i}`), '6.6.6.6'));
  assert.equal(await attempt(basic('admin', 'correct-horse-battery'), '7.7.7.7'), true);
});

test('requests with no Basic header are 401 but are not counted as failures', async () => {
  const { attempt, redis } = setup();
  for (let i = 0; i < 20; i++) await assert.rejects(() => attempt(undefined), (e) => status(e) === 401);
  assert.equal(redis.counts.size, 0);
  assert.equal(await attempt(basic('admin', 'correct-horse-battery')), true);
});

test('successful sign-ins do not use up the failure budget', async () => {
  const { attempt } = setup();
  for (let i = 0; i < ADMIN_MAX_FAILURES * 3; i++) assert.equal(await attempt(basic('admin', 'correct-horse-battery')), true);
});

test('if Redis is down the correct password still works and wrong ones are still refused', async () => {
  const { attempt } = setup({ broken: true });
  assert.equal(await attempt(basic('admin', 'correct-horse-battery')), true);
  await assert.rejects(() => attempt(basic('admin', 'wrong')), (e) => status(e) === 401);
});

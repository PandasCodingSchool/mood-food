import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { CallHandler, ExecutionContext } from '@nestjs/common';
import { firstValueFrom, from } from 'rxjs';
import type { Env } from '../config/env.js';
import { IntelligenceService } from '../intelligence/intelligence.service.js';
import { RequestContextInterceptor, requestContext, runWithRequestContext } from './request-context.js';

const intelligence = new IntelligenceService({ AI_SERVICE_KEY: '' } as Env);

test('intelligence calls carry the current request id and user', () => {
  runWithRequestContext({ requestId: 'req-1', userId: 'user-1' }, () => {
    const h = intelligence.headers();
    assert.equal(h['X-Request-Id'], 'req-1');
    assert.equal(h['X-User-Id'], 'user-1');
    assert.equal(intelligence.headers({ requestId: 'explicit' })['X-Request-Id'], 'explicit'); // an explicit id wins
  });
});

test('outside a request (background jobs) nothing is added; signed-out requests send no user', () => {
  const h = intelligence.headers();
  assert.equal(h['X-Request-Id'], undefined);
  assert.equal(h['X-User-Id'], undefined);
  runWithRequestContext({ requestId: 'req-2', userId: null }, () => assert.equal(intelligence.headers()['X-User-Id'], undefined));
});

test('the interceptor binds the request for the whole handler, across awaits', async () => {
  const context = {
    getType: () => 'http',
    switchToHttp: () => ({ getRequest: () => ({ id: 'req-3', user: { id: 'user-3' } }) }),
  } as unknown as ExecutionContext;
  const handler: CallHandler = {
    handle: () => from((async () => {
      await new Promise((r) => setTimeout(r, 5));
      return requestContext();
    })()),
  };
  const seen = await firstValueFrom(new RequestContextInterceptor().intercept(context, handler));
  assert.deepEqual(seen, { requestId: 'req-3', userId: 'user-3' });
  assert.equal(requestContext(), undefined);
});

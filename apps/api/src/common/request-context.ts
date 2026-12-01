import { AsyncLocalStorage } from 'node:async_hooks';
import { type CallHandler, type ExecutionContext, Injectable, type NestInterceptor } from '@nestjs/common';
import { Observable } from 'rxjs';
import type { AppRequest } from '../auth/auth.types.js';

/** The HTTP request a piece of work belongs to; background jobs have none. */
export interface RequestContext {
  requestId: string;
  userId: string | null;
}

const storage = new AsyncLocalStorage<RequestContext>();

export function requestContext(): RequestContext | undefined {
  return storage.getStore();
}

export function runWithRequestContext<T>(ctx: RequestContext, run: () => T): T {
  return storage.run(ctx, run);
}

/**
 * Binds each request's id and signed-in user for everything it calls, so calls to the intelligence service carry
 * them (log correlation and per-user model-call cost) without threading them through every service. Runs after the
 * guards, so the user is known.
 */
@Injectable()
export class RequestContextInterceptor implements NestInterceptor {
  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    if (context.getType() !== 'http') return next.handle();
    const req = context.switchToHttp().getRequest<AppRequest>();
    const ctx = { requestId: String(req.id), userId: req.user?.id ?? null };
    return new Observable((subscriber) => runWithRequestContext(ctx, () => next.handle().subscribe(subscriber)));
  }
}

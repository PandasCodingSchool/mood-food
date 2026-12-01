import { AsyncLocalStorage } from 'node:async_hooks';
import { type CallHandler, type ExecutionContext, Injectable, type NestInterceptor, Optional } from '@nestjs/common';
import { Observable, type Subscription } from 'rxjs';
import type { AppRequest } from '../auth/auth.types.js';
import { FlagsService } from '../flags/flags.service.js';

/** Flags the intelligence service needs to know about (sent as X-Flags when on for the user). */
export const FORWARDED_FLAGS = ['cross_mode_memory'] as const;

/** FORWARDED_FLAGS on for this user; a lookup failure just means none (those features stay off). */
export async function forwardedFlags(flags: Pick<FlagsService, 'isOn'> | undefined, userId: string | null): Promise<string[]> {
  if (!userId || !flags) return [];
  try {
    const on = await Promise.all(FORWARDED_FLAGS.map(async (f) => ((await flags.isOn(f, userId)) ? f : null)));
    return on.filter((f): f is (typeof FORWARDED_FLAGS)[number] => f !== null);
  } catch {
    return [];
  }
}

/** The HTTP request a piece of work belongs to; background jobs have none. */
export interface RequestContext {
  requestId: string;
  userId: string | null;
  /** FORWARDED_FLAGS that are on for this user. */
  flags?: string[];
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
  constructor(@Optional() private readonly flagsService?: FlagsService) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    if (context.getType() !== 'http') return next.handle();
    const req = context.switchToHttp().getRequest<AppRequest>();
    const ctx = { requestId: String(req.id), userId: req.user?.id ?? null };
    return new Observable((subscriber) => {
      let inner: Subscription | undefined;
      let closed = false;
      void forwardedFlags(this.flagsService, ctx.userId).then((flags) => {
        if (!closed) runWithRequestContext({ ...ctx, flags }, () => { inner = next.handle().subscribe(subscriber); });
      });
      return () => {
        closed = true;
        inner?.unsubscribe();
      };
    });
  }
}

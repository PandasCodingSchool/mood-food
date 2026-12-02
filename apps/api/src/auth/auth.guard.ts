import {
  type CanActivate,
  createParamDecorator,
  type ExecutionContext,
  HttpException,
  Inject,
  Injectable,
  SetMetadata,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { timingSafeEqual } from 'node:crypto';
import type { Redis } from 'ioredis';
import type { Env } from '../config/env.js';
import { ENV, REDIS } from '../core/tokens.js';
import { fail } from '../common/http.js';
import type { AppRequest, AuthUser } from './auth.types.js';
import { SessionsService } from './sessions.service.js';

type Access = 'user' | 'optional' | 'admin' | 'internal';
const ACCESS = Symbol('ACCESS');

/** No session needed; `req.user` is still attached when a valid token is sent. */
export const Public = () => SetMetadata(ACCESS, 'optional' satisfies Access);
/** Admin role session, or the admin panel's HTTP Basic credentials. */
export const AdminOnly = () => SetMetadata(ACCESS, 'admin' satisfies Access);
/** Service-to-service calls carrying `x-sync-key: $INTELLIGENCE_SYNC_KEY`. */
export const InternalOnly = () => SetMetadata(ACCESS, 'internal' satisfies Access);

/** The signed-in user (non-null on default, session-required routes). */
export const CurrentUser = createParamDecorator((_: unknown, ctx: ExecutionContext) => {
  return ctx.switchToHttp().getRequest<AppRequest>().user;
});

const safeEqual = (a: string, b: string) => {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
};

export function readToken(req: AppRequest): string | null {
  const auth = req.headers.authorization;
  if (auth?.startsWith('Bearer ')) return auth.slice(7).trim();
  const legacy = req.headers['x-session-id'];
  return typeof legacy === 'string' && legacy ? legacy.trim() : null;
}

const resolved = new WeakMap<object, AuthUser | null>();

/**
 * The signed-in user for this request, or null (no token, or a token that isn't a live session).
 * Resolved once per request: the rate limiter (which must know the *real* user, not just a token string
 * the client chose) and the auth guard share the answer.
 */
export async function resolveRequestUser(sessions: SessionsService, req: AppRequest): Promise<AuthUser | null> {
  if (resolved.has(req)) return resolved.get(req) ?? null;
  const token = readToken(req);
  const user = token ? await sessions.resolve(token) : null;
  resolved.set(req, user);
  return user;
}

/** Failed admin Basic-auth attempts allowed per client IP per window; further attempts are refused, right or wrong. */
export const ADMIN_MAX_FAILURES = 5;
export const ADMIN_FAILURE_WINDOW_SEC = 15 * 60;
const adminFailKey = (ip: string) => `admin-fail:${ip || 'unknown'}`;

/**
 * Global guard: every route needs a session unless marked @Public,
 * @AdminOnly or @InternalOnly.
 */
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly sessions: SessionsService,
    @Inject(ENV) private readonly env: Env,
    @Inject(REDIS) private readonly redis: Redis,
  ) {}

  async canActivate(ctx: ExecutionContext) {
    if (ctx.getType() !== 'http') return true;
    const req = ctx.switchToHttp().getRequest<AppRequest>();
    const access =
      this.reflector.getAllAndOverride<Access | undefined>(ACCESS, [ctx.getHandler(), ctx.getClass()]) ?? 'user';

    if (access === 'internal') {
      const key = req.headers['x-sync-key'];
      if (!this.env.INTELLIGENCE_SYNC_KEY || typeof key !== 'string' || !safeEqual(key, this.env.INTELLIGENCE_SYNC_KEY)) {
        fail(403, 'Forbidden');
      }
      return true;
    }

    const token = readToken(req);
    const user: AuthUser | null = await resolveRequestUser(this.sessions, req);
    if (user) req.user = user;

    if (access === 'admin') {
      if (user?.role === 'admin') return true;
      if (await this.basicAuthAllowed(req)) return true;
      fail(401, 'Unauthorized');
    }
    if (access === 'user' && !user) fail(401, token ? 'Session expired. Please log in again.' : 'No session');
    return true;
  }

  /**
   * The admin panel's shared Basic credentials are a brute-force target, so failures are counted per client IP.
   * Past the limit the IP is refused even with the right password until the window passes. Requests without a Basic
   * header (scanners, the sign-in redirect) don't count. Redis trouble fails open: admin stays reachable, and the
   * global rate limits still apply.
   */
  private async basicAuthAllowed(req: AppRequest) {
    if (!req.headers.authorization?.startsWith('Basic ')) return false;
    const key = adminFailKey(req.ip);
    try {
      const failures = Number((await this.redis.get(key)) ?? 0);
      if (failures >= ADMIN_MAX_FAILURES) fail(429, 'Too many failed sign-in attempts. Try again later.');
      if (this.basicAuthOk(req)) return true;
      await this.redis.multi().incr(key).expire(key, ADMIN_FAILURE_WINDOW_SEC, 'NX').exec();
      return false;
    } catch (err) {
      if (err instanceof HttpException) throw err;
      return this.basicAuthOk(req);
    }
  }

  private basicAuthOk(req: AppRequest) {
    const header = req.headers.authorization;
    if (!header?.startsWith('Basic ')) return false;
    const expected = Buffer.from(`${this.env.ADMIN_USERNAME}:${this.env.ADMIN_PASSWORD}`).toString('base64');
    return safeEqual(header.slice(6), expected);
  }
}

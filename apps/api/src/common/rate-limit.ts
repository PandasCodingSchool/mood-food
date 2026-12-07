import {
  type CanActivate,
  type ExecutionContext,
  Inject,
  Injectable,
  Logger,
  SetMetadata,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { FastifyReply, FastifyRequest } from 'fastify';
import type { Redis } from 'ioredis';
import type { Env } from '../config/env.js';
import { resolveRequestUser } from '../auth/auth.guard.js';
import type { AppRequest } from '../auth/auth.types.js';
import { SessionsService } from '../auth/sessions.service.js';
import { ENV, REDIS } from '../core/tokens.js';
import { fail } from './http.js';

export type LimitName = 'general' | 'ip' | 'ai' | 'signals' | 'otpSend' | 'otpVerify' | 'login' | 'signup' | 'emailSend';

interface LimitSpec {
  max: number;
  windowSec: number;
  message: string;
  /** Bucket key; defaults to the client IP. */
  key?: (req: FastifyRequest) => string | undefined;
}

const WINDOW = 15 * 60;
const TOO_MANY = 'Too many requests, please try again later.';
const bodyPhone = (req: FastifyRequest) => {
  const phone = (req.body as { phone?: unknown } | undefined)?.phone;
  return typeof phone === 'string' ? phone.replace(/[^\d+]/g, '') : undefined;
};

/** Login attempts are counted per account (email or phone) so one shared carrier IP doesn't lock everyone out. */
const bodyAccount = (req: FastifyRequest) => {
  const email = (req.body as { email?: unknown } | undefined)?.email;
  return typeof email === 'string' && email.trim() ? `e:${email.trim().toLowerCase()}` : bodyPhone(req);
};

/**
 * Users the guard has verified, by request. Buckets are keyed on a *verified* session, never on a token string the
 * client supplied: otherwise a fresh random `Authorization` header per request would mean a fresh bucket each time.
 * Anyone without a live session shares their IP's bucket.
 */
const verifiedUser = new WeakMap<object, string>();
const userOrIp = (req: FastifyRequest) => {
  const id = verifiedUser.get(req);
  return id ? `u:${id}` : undefined;
};

const RATE_LIMITS = Symbol('RATE_LIMITS');

/** Extra fixed-window limits for a route, on top of the global `general` + `ip` limits. */
export const RateLimit = (...names: LimitName[]) => SetMetadata(RATE_LIMITS, names);
/** Exempt from all limits (health checks). */
export const NoRateLimit = () => SetMetadata(RATE_LIMITS, 'none');

/**
 * Redis fixed-window rate limiter shared by every API replica (replaces v1's
 * in-memory express-rate-limit). Fails open if Redis is unreachable.
 */
@Injectable()
export class RateLimitGuard implements CanActivate {
  private readonly log = new Logger('RateLimit');
  private readonly specs: Record<LimitName, LimitSpec>;

  constructor(
    private readonly reflector: Reflector,
    @Inject(REDIS) private readonly redis: Redis,
    private readonly sessions: SessionsService,
    @Inject(ENV) env: Env,
  ) {
    this.specs = {
      general: { max: env.RATE_LIMIT_GENERAL, windowSec: WINDOW, message: TOO_MANY, key: userOrIp },
      ip: { max: env.RATE_LIMIT_IP, windowSec: WINDOW, message: TOO_MANY },
      ai: {
        max: env.RATE_LIMIT_AI,
        windowSec: WINDOW,
        message: 'Too many recommendation requests. Please wait a few minutes before trying again.',
        key: userOrIp,
      },
      signals: { max: env.RATE_LIMIT_SIGNALS, windowSec: WINDOW, message: TOO_MANY, key: userOrIp },
      otpSend: { max: 5, windowSec: WINDOW, message: 'Too many OTP requests. Please try again later.', key: bodyPhone },
      otpVerify: {
        max: 10,
        windowSec: WINDOW,
        message: 'Too many verification attempts. Please try again later.',
        // Phone or email being reset; for /auth/email/verify (no body account) the signed-in device.
        key: (req) => bodyAccount(req) || userOrIp(req),
      },
      login: { max: 10, windowSec: WINDOW, message: 'Too many login attempts. Please try again later.', key: bodyAccount },
      // Verification / reset emails: per address (forgot password) or per signed-in device (verify).
      emailSend: { max: 5, windowSec: WINDOW, message: 'Too many emails requested. Please try again later.', key: (req) => bodyAccount(req) || userOrIp(req) },
      // Sign-up has no OTP gate when email is used, so cap account creation per IP.
      signup: { max: env.RATE_LIMIT_SIGNUP, windowSec: WINDOW, message: 'Too many sign-ups from this network. Please try again later.' },
    };
  }

  async canActivate(ctx: ExecutionContext) {
    if (ctx.getType() !== 'http') return true;
    const req = ctx.switchToHttp().getRequest<FastifyRequest>();
    const reply = ctx.switchToHttp().getResponse<FastifyReply>();
    const extra = this.reflector.getAllAndOverride<LimitName[] | 'none' | undefined>(RATE_LIMITS, [
      ctx.getHandler(),
      ctx.getClass(),
    ]);
    if (extra === 'none') return true;
    // Per-IP first, so floods (including garbage tokens) are cut off before any session lookup.
    await this.hit('ip', req, reply);
    const user = await resolveRequestUser(this.sessions, req as AppRequest);
    if (user) verifiedUser.set(req, user.id);
    for (const name of ['general', ...(extra ?? [])] as LimitName[]) {
      await this.hit(name, req, reply);
    }
    return true;
  }

  private async hit(name: LimitName, req: FastifyRequest, reply: FastifyReply) {
    const spec = this.specs[name];
    const subject = spec.key?.(req) || req.ip || 'unknown';
    const windowStart = Math.floor(Date.now() / 1000 / spec.windowSec);
    const key = `rl:${name}:${subject}:${windowStart}`;
    let count: number;
    try {
      const res = await this.redis.multi().incr(key).expire(key, spec.windowSec, 'NX').exec();
      count = Number(res?.[0]?.[1] ?? 0);
    } catch (err) {
      this.log.warn(`rate limiter unavailable: ${(err as Error).message}`);
      return;
    }
    if (name === 'general') {
      reply.header('RateLimit-Limit', spec.max);
      reply.header('RateLimit-Remaining', Math.max(0, spec.max - count));
    }
    if (count > spec.max) {
      if (name === 'ai') this.log.warn(`AI rate limit hit from ${req.ip}`);
      reply.header('Retry-After', spec.windowSec - (Math.floor(Date.now() / 1000) % spec.windowSec));
      fail(429, spec.message);
    }
  }
}

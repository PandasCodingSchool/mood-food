import { Inject, Injectable, Logger, type OnApplicationBootstrap, type OnModuleDestroy } from '@nestjs/common';
import type { Redis } from 'ioredis';
import type { Env } from '../config/env.js';
import { ENV, REDIS } from '../core/tokens.js';
import { IntelligenceService } from '../intelligence/intelligence.service.js';

/** Users whose intelligence-side state still has to be deleted. */
export const PENDING_KEY = 'intelligence:purge-pending';
const RETRY_LOCK = 'intelligence:purge-retry:lock';
const RETRY_EVERY_MS = 10 * 60_000;

/**
 * Account deletion for the intelligence service, which keeps its own learned
 * state per user (moods, personas, usage stats, game and recommendation logs).
 * Runs after the user's rows (and so their signals) are gone, so nothing can
 * replay them back. A failed purge is kept in Redis and retried until it lands.
 */
@Injectable()
export class UserPurgeService implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly log = new Logger('UserPurge');
  private timer: NodeJS.Timeout | null = null;

  constructor(
    @Inject(ENV) private readonly env: Env,
    @Inject(REDIS) private readonly redis: Redis,
    private readonly intelligence: IntelligenceService,
  ) {}

  onApplicationBootstrap() {
    if (this.env.NODE_ENV === 'test') return;
    this.timer = setInterval(() => void this.retryPending(), RETRY_EVERY_MS);
    this.timer.unref();
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  /** Never throws: account deletion must succeed even when intelligence is down. */
  async purge(userId: string): Promise<boolean> {
    const done = (await this.intelligence.tryJson('POST', '/api/learn/purge', { user_id: userId })) !== null;
    if (done) {
      await this.redis.srem(PENDING_KEY, userId).catch(() => 0);
    } else {
      this.log.warn(`intelligence purge for ${userId} failed; queued for retry`);
      await this.redis.sadd(PENDING_KEY, userId).catch((err: Error) => this.log.error(`could not queue purge for ${userId}: ${err.message}`));
    }
    return done;
  }

  /** One instance at a time (Redis lock). Returns how many queued purges landed. */
  async retryPending(): Promise<number> {
    const locked = await this.redis.set(RETRY_LOCK, '1', 'PX', RETRY_EVERY_MS - 60_000, 'NX').catch(() => null);
    if (locked !== 'OK') return 0;
    const pending = await this.redis.smembers(PENDING_KEY).catch(() => [] as string[]);
    let done = 0;
    for (const userId of pending) if (await this.purge(userId)) done += 1;
    if (done) this.log.log(`retried intelligence purge: ${done}/${pending.length} user(s)`);
    return done;
  }
}

import { Inject, Injectable, Logger, type OnApplicationBootstrap, type OnModuleDestroy } from '@nestjs/common';
import { and, eq, gt, sql } from 'drizzle-orm';
import type { Redis } from 'ioredis';
import { forwardedFlags, runWithRequestContext } from '../common/request-context.js';
import type { Env } from '../config/env.js';
import { DB, ENV, REDIS, type Database } from '../core/tokens.js';
import { householdMembers, mealPlans, mealSlots, recipeVersions, signals } from '../db/schema.js';
import { FlagsService } from '../flags/flags.service.js';
import { IntelligenceService } from '../intelligence/intelligence.service.js';
import { AnalyticsService } from '../misc/analytics.service.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { CHANNEL, slotKey } from './meal-push.service.js';

const TICK_MS = 15 * 60_000;
const LOCK = 'nudges:lock';
/** People active in the last two weeks are the ones a nudge can help. */
const ACTIVE_DAYS = 14;
const NUDGE_TIMEOUT_MS = 5_000;

export interface Nudge { kind: string; title: string; body: string; route: string }

/** YYYY-MM-DD in IST, and the IST weekday (0 = Monday). */
export function istDay(now: Date): { date: string; weekday: number } {
  const ist = new Date(now.getTime() + 5.5 * 3600_000);
  return { date: ist.toISOString().slice(0, 10), weekday: (ist.getUTCDay() + 6) % 7 };
}

/**
 * Nudges (food-memory PRD §5.4, D6): every 15 minutes, for active people with the `nudges` flag, ask the
 * intelligence service whether one useful nudge is due (it decides, from templates, and knows mutes and hours) and
 * deliver it as a push notification (not in the in-app list). At most one per person per IST day (Redis), one instance at a time.
 */
@Injectable()
export class NudgesService implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly log = new Logger('Nudges');
  private timer: NodeJS.Timeout | null = null;

  constructor(
    @Inject(DB) private readonly db: Database,
    @Inject(ENV) private readonly env: Env,
    @Inject(REDIS) private readonly redis: Redis,
    private readonly flags: FlagsService,
    private readonly intelligence: IntelligenceService,
    private readonly notifications: NotificationsService,
    private readonly analytics: AnalyticsService,
  ) {}

  onApplicationBootstrap() {
    if (this.env.NODE_ENV === 'test') return;
    this.timer = setInterval(() => void this.tick().catch((err) => this.log.warn(`tick failed: ${(err as Error).message}`)), TICK_MS);
    this.timer.unref();
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  async tick(opts: { now?: Date; force?: boolean } = {}) {
    if (!opts.force) {
      const locked = await this.redis.set(LOCK, '1', 'PX', TICK_MS - 10_000, 'NX').catch(() => null);
      if (locked !== 'OK') return { sent: 0 };
    }
    const now = opts.now ?? new Date();
    let sent = 0;
    for (const userId of await this.activeUsers(now)) {
      if (await this.nudgeOne(userId, now)) sent += 1;
    }
    return { sent };
  }

  /** One person: flag, daily limit, ask, deliver. Never throws. */
  async nudgeOne(userId: string, now: Date): Promise<boolean> {
    try {
      if (!(await this.flags.isOn('nudges', userId))) return false;
      const key = `nudge:${userId}:${istDay(now).date}`;
      if (await this.redis.get(key)) return false;
      // The evening meal pick already went today: one evening message is enough.
      const sentPick = await this.redis.get(slotKey(userId, istDay(now).date, 'evening'));
      if (sentPick && sentPick !== 'none') return false;
      const flags = await forwardedFlags(this.flags, userId);
      const tonight = await this.tonightSlot(userId, now);
      const out = await runWithRequestContext({ requestId: `nudge-${userId}-${now.getTime()}`, userId, flags }, () =>
        this.intelligence.json<{ nudge: Nudge | null }>('POST', `/api/nudges/${encodeURIComponent(userId)}`, {
          body: { tonight }, timeoutMs: NUDGE_TIMEOUT_MS, sync: true }));
      if (!out.nudge) return false;
      // Claim the day before delivering, so a slow push never doubles up.
      if ((await this.redis.set(key, out.nudge.kind, 'EX', 36 * 3600, 'NX')) !== 'OK') return false;
      // Push only (automatic messages stay out of the in-app list).
      await this.notifications.pushOnly({ userId, type: 'nudge', title: out.nudge.title, body: out.nudge.body, channelId: CHANNEL,
        data: { route: out.nudge.route, kind: out.nudge.kind } });
      await this.analytics.track('nudge_sent', userId, { kind: out.nudge.kind });
      return true;
    } catch (err) {
      this.log.warn(`nudge for ${userId} failed: ${(err as Error).message}`);
      return false;
    }
  }

  private async activeUsers(now: Date): Promise<string[]> {
    const since = new Date(now.getTime() - ACTIVE_DAYS * 86_400_000);
    const rows = await this.db.selectDistinct({ userId: signals.userId }).from(signals).where(gt(signals.createdAt, since));
    return rows.map((r) => r.userId);
  }

  /** Tonight's KitchenCircle meal in any of their households, with how long it takes (for X6). */
  private async tonightSlot(userId: string, now: Date) {
    const { date, weekday } = istDay(now);
    const [row] = await this.db
      .select({ title: mealSlots.mealTitle, prep: recipeVersions.prepMinutes, cook: recipeVersions.cookMinutes })
      .from(householdMembers)
      .innerJoin(mealPlans, eq(mealPlans.householdId, householdMembers.householdId))
      .innerJoin(mealSlots, and(eq(mealSlots.planId, mealPlans.id), eq(mealSlots.plannedFor, date)))
      .leftJoin(recipeVersions, eq(recipeVersions.id, mealSlots.recipeVersionId))
      .where(and(eq(householdMembers.userId, userId), sql`${mealSlots.mealTitle} is not null`))
      .limit(1);
    if (!row) return null;
    const minutes = (row.prep ?? 0) + (row.cook ?? 0) || null;
    return { title: row.title, minutes, weekday };
  }
}

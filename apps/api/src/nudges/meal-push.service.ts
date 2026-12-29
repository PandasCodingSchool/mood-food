import { Inject, Injectable, Logger, type OnApplicationBootstrap, type OnModuleDestroy } from '@nestjs/common';
import { and, eq, gt, isNotNull } from 'drizzle-orm';
import type { Redis } from 'ioredis';
import { runWithRequestContext } from '../common/request-context.js';
import type { Env } from '../config/env.js';
import { DB, ENV, REDIS, type Database } from '../core/tokens.js';
import { quests, signals, userPreferences, userQuests, users } from '../db/schema.js';
import { FlagsService } from '../flags/flags.service.js';
import { IntelligenceService } from '../intelligence/intelligence.service.js';
import { AnalyticsService } from '../misc/analytics.service.js';
import { dueSlots, istClock, readPrefs, type NotificationPrefs, type PushSlot } from '../notifications/notification-prefs.js';
import { NotificationsService } from '../notifications/notifications.service.js';

const TICK_MS = 15 * 60_000;
const LOCK = 'meal_push:lock';
const ACTIVE_DAYS = 14;
const PICK_TIMEOUT_MS = 20_000;
/** Android channel the app creates for these (high importance: shown as a banner). */
export const CHANNEL = 'meal_picks';

export interface PushMessage { kind: string; title: string; body: string; route: string }

/** Once per person, IST day and slot. Shared with NudgesService so an evening gets one of the two, not both. */
export const slotKey = (userId: string, date: string, slot: PushSlot) => `push:${userId}:${date}:${slot}`;

/** Fixed copy (no mood or health words, as the nudge rules require). */
export function checkinReminder(): PushMessage {
  return { kind: 'checkin_reminder', title: 'Quick check-in?', body: 'Ten seconds, and your picks for today fit how your day is going.', route: '/mood-checkin' };
}

export function streakAlert(days: number): PushMessage {
  return { kind: 'streak_at_risk', title: `Keep your ${days}-day streak`, body: "You haven't checked in today. One tap keeps it going.", route: '/mood-checkin' };
}

/** Pure: what a slot sends, given today's state. `pick` asks the intelligence service for the meal pick. */
export async function decideSlot(
  slot: PushSlot,
  prefs: NotificationPrefs,
  state: { streak: number; lastCheckin: string | null; today: string; yesterday: string },
  pick: (which: 'morning' | 'evening') => Promise<PushMessage | null>,
): Promise<PushMessage | null> {
  const checkedIn = state.lastCheckin === state.today;
  if (slot === 'morning') {
    if (prefs.checkinReminder && !checkedIn) return checkinReminder();
    return prefs.morning.on ? pick('morning') : null;
  }
  if (slot === 'evening') return prefs.evening.on ? pick('evening') : null;
  // Streak: alive until tonight (checked in yesterday, not yet today) and worth keeping.
  return prefs.streak && !checkedIn && state.lastCheckin === state.yesterday && state.streak >= 2 ? streakAlert(state.streak) : null;
}

/**
 * Automatic push (flag `meal_push`, the person's notification prefs): a morning and an evening meal pick at the
 * times they chose, a check-in reminder in place of the morning pick when they haven't checked in, and a streak alert.
 * Push only: nothing goes in the in-app list. Every 15 minutes, one instance at a time; each slot at most once a day.
 */
@Injectable()
export class MealPushService implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly log = new Logger('MealPush');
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
    for (const p of await this.candidates(now)) sent += await this.forUser(p.id, p.prefs, now);
    return { sent };
  }

  /** One person: flag, due slots, decide, claim, push. Never throws; returns how many were sent. */
  async forUser(userId: string, stored: unknown, now: Date): Promise<number> {
    try {
      const prefs = readPrefs(stored);
      const slots = dueSlots(prefs, now);
      if (!slots.length || !(await this.flags.isOn('meal_push', userId))) return 0;
      const { date, yesterday } = istClock(now);
      const state = { ...(await this.streak(userId)), today: date, yesterday };
      let sent = 0;
      for (const slot of slots) {
        const key = slotKey(userId, date, slot);
        if (await this.redis.get(key)) continue;
        // Haldi's evening nudge already went today: one evening message is enough.
        if (slot === 'evening' && (await this.redis.get(`nudge:${userId}:${date}`))) continue;
        const msg = await decideSlot(slot, prefs, state, (which) => this.pick(userId, which));
        // Claim the slot either way (nothing to say now won't change in the next ticks), before a slow push can double up.
        if ((await this.redis.set(key, msg?.kind ?? 'none', 'EX', 36 * 3600, 'NX')) !== 'OK' || !msg) continue;
        const result = await this.notifications.pushOnly({
          userId, type: 'nudge', title: msg.title, body: msg.body, channelId: CHANNEL,
          data: { route: msg.route, kind: msg.kind, slot },
        });
        await this.analytics.track('push_sent', userId, { slot, kind: msg.kind, result });
        if (result === 'sent') sent += 1;
      }
      return sent;
    } catch (err) {
      this.log.warn(`meal push for ${userId} failed: ${(err as Error).message}`);
      return 0;
    }
  }

  private async pick(userId: string, which: 'morning' | 'evening'): Promise<PushMessage | null> {
    const [prefs] = await this.db.select({ diets: userPreferences.diets, allergies: userPreferences.allergies, cuisines: userPreferences.cuisines })
      .from(userPreferences).where(eq(userPreferences.userId, userId));
    const out = await runWithRequestContext({ requestId: `meal-push-${userId}-${which}`, userId, flags: [] }, () =>
      this.intelligence.json<{ nudge: PushMessage | null }>('POST', `/api/nudges/${encodeURIComponent(userId)}/meal`, {
        body: { which, preferences: { dietary_restrictions: prefs?.diets ?? [], allergies: prefs?.allergies ?? [], cuisine_types: prefs?.cuisines ?? [] } },
        timeoutMs: PICK_TIMEOUT_MS, sync: true,
      }));
    return out.nudge;
  }

  /** Mood streak (the 7-day quest keeps it) and the day of their last check-in. */
  private async streak(userId: string): Promise<{ streak: number; lastCheckin: string | null }> {
    const [row] = await this.db
      .select({ streak: userQuests.streakCount, progress: userQuests.progress })
      .from(userQuests)
      .innerJoin(quests, eq(quests.id, userQuests.questId))
      .where(and(eq(userQuests.userId, userId), eq(quests.key, 'mood_streak_7')))
      .limit(1);
    return { streak: row?.streak ?? 0, lastCheckin: row?.progress?.lastCheckinDate ?? null };
  }

  /** People with a push token who used the app in the last two weeks. */
  private async candidates(now: Date): Promise<Array<{ id: string; prefs: unknown }>> {
    const since = new Date(now.getTime() - ACTIVE_DAYS * 86_400_000);
    return this.db
      .selectDistinct({ id: users.id, prefs: users.notificationPrefs })
      .from(users)
      .innerJoin(signals, eq(signals.userId, users.id))
      .where(and(isNotNull(users.pushToken), gt(signals.createdAt, since)));
  }
}

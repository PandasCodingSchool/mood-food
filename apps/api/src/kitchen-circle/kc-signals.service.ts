import { Inject, Injectable, Logger, type OnApplicationBootstrap, type OnModuleDestroy } from '@nestjs/common';
import { and, asc, gt, inArray, lt } from 'drizzle-orm';
import type { Redis } from 'ioredis';
import type { Env } from '../config/env.js';
import { DB, type Database, ENV, REDIS } from '../core/tokens.js';
import { mealSlots, plannerActivities } from '../db/schema.js';
import { type IncomingSignal, SignalsService } from '../signals/signals.service.js';

const TICK_MS = 60_000;
const LOCK = 'kc:signals:lock';
const CURSOR = 'kc:signals:cursor';
const BATCH = 500;
/** Rows younger than this may still have an open transaction with a lower id; wait for them to settle. */
const SETTLE_MS = 30_000;

type Activity = typeof plannerActivities.$inferSelect;
type Slot = Pick<typeof mealSlots.$inferSelect, 'id' | 'plannedFor' | 'mealTitle' | 'recipeVersionId' | 'state'>;

const PLAN_SOURCES: Record<string, string> = { slot_recipe_selected: 'manual', autofill_applied: 'autofill', slot_updated: 'edit' };

/**
 * One planner activity → the acting member's personalisation signal, or null for events that say nothing about
 * what they eat. Only what the shared memory needs: no free-text notes or reasons, prices or payment details.
 */
export function activitySignal(a: Activity, slot?: Slot): { userId: string; signal: IncomingSignal } | null {
  if (!a.actorUserId) return null;
  const after = a.after ?? {};
  const day = slot ? { slot_date: slot.plannedFor, meal_title: (after.mealTitle as string | undefined) ?? slot.mealTitle, recipe_version_id: (after.recipeVersionId as string | undefined) ?? slot.recipeVersionId } : {};
  const base = { household_id: a.householdId, occurred_at: a.createdAt.toISOString() };
  let type: string;
  let payload: Record<string, unknown>;
  switch (a.eventType) {
    case 'meal_feedback':
      [type, payload] = ['kc_meal_feedback', { ...base, ...day, outcome: after.outcome }];
      break;
    case 'slot_reacted':
      [type, payload] = ['kc_slot_reaction', { ...base, ...day, reaction: after.reaction }];
      break;
    case 'attendance_updated':
      [type, payload] = ['kc_attendance', { ...base, slot_date: slot?.plannedFor ?? null, status: after.status }];
      break;
    case 'slot_recipe_selected':
    case 'autofill_applied':
    case 'slot_updated':
      [type, payload] = ['kc_plan_changed', { ...base, ...day, state: (after.state as string | undefined) ?? slot?.state ?? 'planned', source: PLAN_SOURCES[a.eventType] }];
      break;
    case 'grocery_snapshot_created':
      [type, payload] = ['kc_grocery_list', { ...base, days: Array.isArray(after.days) ? after.days.length : 0, scope: after.scope ?? null }];
      break;
    case 'order_placed':
      [type, payload] = ['kc_grocery_ordered', { ...base, provider: 'instamart' }];
      break;
    case 'pantry_updated':
      [type, payload] = ['kc_pantry', { ...base, item: after.canonicalName, in_pantry: after.inPantry }];
      break;
    default:
      return null;
  }
  return {
    userId: a.actorUserId,
    // The activity id makes the signal idempotent: a lost cursor or a re-run never double-counts.
    signal: { type, payload, clientEventId: `kc:${a.id}`, context: { mode: 'kitchencircle', source: 'planner_activity', household_id: a.householdId } },
  };
}

/**
 * Feeds KitchenCircle into the shared personalisation log (`signals`), derived from the planner activity log like the
 * notifier, so no planner write path is touched. First run backfills from the start; dedupe keys make that safe.
 */
@Injectable()
export class KitchenCircleSignalsService implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly log = new Logger('KitchenCircleSignals');
  private timer: NodeJS.Timeout | null = null;

  constructor(
    @Inject(DB) private readonly db: Database,
    @Inject(ENV) private readonly env: Env,
    @Inject(REDIS) private readonly redis: Redis,
    private readonly signals: SignalsService,
  ) {}

  onApplicationBootstrap() {
    if (this.env.NODE_ENV === 'test') return;
    this.timer = setInterval(() => void this.tick().catch((err) => this.log.warn(`tick failed: ${(err as Error).message}`)), TICK_MS);
    this.timer.unref();
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  /** One pass over activities since the cursor. Returns how many signals were stored. */
  async tick(opts: { now?: Date; force?: boolean } = {}): Promise<number> {
    if (!this.env.KITCHEN_CIRCLE_ENABLED) return 0;
    if (!opts.force) {
      const locked = await this.redis.set(LOCK, '1', 'PX', TICK_MS - 5_000, 'NX').catch(() => null);
      if (locked !== 'OK') return 0;
    }
    const cursor = Number(await this.redis.get(CURSOR).catch(() => null)) || 0;
    const settled = new Date((opts.now ?? new Date()).getTime() - SETTLE_MS);
    const events = await this.db.select().from(plannerActivities)
      .where(and(gt(plannerActivities.id, cursor), lt(plannerActivities.createdAt, settled)))
      .orderBy(asc(plannerActivities.id)).limit(BATCH);
    if (!events.length) return 0;
    const stored = await this.emit(events);
    await this.redis.set(CURSOR, String(events.at(-1)!.id));
    if (stored) this.log.log(`stored ${stored} KitchenCircle signal(s)`);
    return stored;
  }

  private async emit(events: Activity[]): Promise<number> {
    const slotIds = [...new Set(events.flatMap((e) => (e.slotId ? [e.slotId] : [])))];
    const slots = slotIds.length
      ? await this.db.select({ id: mealSlots.id, plannedFor: mealSlots.plannedFor, mealTitle: mealSlots.mealTitle, recipeVersionId: mealSlots.recipeVersionId, state: mealSlots.state })
        .from(mealSlots).where(inArray(mealSlots.id, slotIds))
      : [];
    const byUser = new Map<string, IncomingSignal[]>();
    for (const e of events) {
      const out = activitySignal(e, slots.find((s) => s.id === e.slotId));
      if (out) byUser.set(out.userId, [...(byUser.get(out.userId) ?? []), out.signal]);
    }
    let stored = 0;
    for (const [userId, batch] of byUser) {
      for (let i = 0; i < batch.length; i += 50) stored += (await this.signals.append(userId, batch.slice(i, i + 50))).stored;
    }
    return stored;
  }
}
